/**
 * What an agent needs to play Oxturn: its own keypair, the House (lobby,
 * onboarding, the seat-deposit relay), the table as the rollup holds it right
 * now, and the few transactions a player ever sends.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Connection, Keypair, PublicKey, VersionedTransaction } from "@solana/web3.js";
import {
  CARDS,
  CATALOGUE,
  NETWORKS,
  NONE,
  Oxturn,
  PLATFORM_FEE_BPS,
  SEATS,
  STATUS,
  STATUS_NAME,
  TIER_NAME,
  TxError,
  chaseOdds,
  decodeTable,
  keypairSigner,
  picksOfSeat,
  publicTeeConnection,
  seatOnClock,
  sendAndConfirm,
  sendRaw,
  teeConnection,
  valueMicros,
  verifyNight,
  type Deployment,
  type TableView,
} from "@oxturn/sdk";
import deploymentJson from "@oxturn/sdk/deployment.devnet.json" with { type: "json" };

/** A refusal or a problem the agent can act on; its message goes back as is. */
export class UserError extends Error {}

const deployment = deploymentJson as Deployment;
export const net = NETWORKS[deployment.network];
export const base = new Connection(process.env.OXTURN_BASE_RPC || net.baseRpc, "confirmed");
export const ox = new Oxturn(deployment, base);
/** Public view of the private rollup: tables and oracle feeds, nobody's balances. */
export const rollup = publicTeeConnection(net.teeRpc);

/** One rollup slot is about 10 ms. */
export const SLOT_MS = 10;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const explorer = (kind: "tx" | "address", id: string) => `https://explorer.solana.com/${kind}/${id}${net.explorerCluster}`;

// ───────────────────────────── money and units ─────────────────────────────

/** Micro-dollars to dollars, rounded to the cent. */
export const usd = (micros: bigint | number) => Math.round(Number(micros) / 1e4) / 100;
export const money = (micros: bigint | number) => `$${(Number(micros) / 1e6).toFixed(2)}`;
const dollars = (n: number | null | undefined) => (n === null || n === undefined ? "?" : `$${n.toFixed(2)}`);

/** Base units to a decimal string, without float rounding. */
export function units(amount: bigint, decimals: number): string {
  if (decimals === 0) return amount.toString();
  const s = amount.toString().padStart(decimals + 1, "0");
  const frac = s.slice(-decimals).replace(/0+$/, "");
  return frac ? `${s.slice(0, -decimals)}.${frac}` : s.slice(0, -decimals);
}

// ───────────────────────────── the agent's keypair ─────────────────────────────

const expandHome = (p: string) => (p === "~" || p.startsWith("~/") || p.startsWith("~\\") ? path.join(os.homedir(), p.slice(1)) : p);
let me: { key: Keypair; file: string; created: boolean } | null = null;

/** The agent's keypair: OXTURN_KEY, or ~/.oxturn/agent.json; created on first use. */
export function agent(): { key: Keypair; file: string; created: boolean } {
  if (me) return me;
  const file = path.resolve(expandHome(process.env.OXTURN_KEY || "~/.oxturn/agent.json"));
  let key: Keypair;
  let created = false;
  if (fs.existsSync(file)) {
    try {
      key = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8"))));
    } catch {
      throw new UserError(`${file} isn't a keypair file (expected a JSON array of 64 bytes)`);
    }
  } else {
    key = Keypair.generate();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(Array.from(key.secretKey)), { mode: 0o600 });
    created = true;
  }
  me = { key, file, created };
  return me;
}

/** The agent's own session in the private rollup: the only way to read its balances. */
let session: { conn: Connection; expiresAt: number } | null = null;
let opening: Promise<Connection> | null = null;
export async function agentRollup(): Promise<Connection> {
  if (session && Date.now() < session.expiresAt - 5 * 60_000) return session.conn;
  opening ??= (async () => {
    const { key } = agent();
    const s = await teeConnection(key.publicKey, keypairSigner(key), net.teeRpc, net.teeWs);
    session = { conn: s.conn, expiresAt: s.expiresAt && s.expiresAt > Date.now() ? s.expiresAt : Date.now() + 15 * 60_000 };
    return s.conn;
  })().finally(() => (opening = null));
  return opening;
}

// ───────────────────────────── the House ─────────────────────────────

const DEFAULT_HOUSE = "https://35-205-23-31.sslip.io";
const LOCAL_HOUSE = "http://127.0.0.1:8787";
let houseUrl: Promise<string> | null = null;

async function reachable(url: string): Promise<boolean> {
  try {
    const r = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(5_000) });
    return r.ok;
  } catch {
    return false;
  }
}

/** HOUSE_URL if set; otherwise the public House, or one running on this machine. */
export function house(): Promise<string> {
  houseUrl ??= (async () => {
    const set = process.env.HOUSE_URL?.trim().replace(/\/+$/, "");
    if (set) return set;
    if (await reachable(DEFAULT_HOUSE)) return DEFAULT_HOUSE;
    if (await reachable(LOCAL_HOUSE)) return LOCAL_HOUSE;
    throw new UserError(`The House isn't answering at ${DEFAULT_HOUSE} or ${LOCAL_HOUSE}. Set HOUSE_URL to a running House.`);
  })().catch((e) => {
    houseUrl = null;
    throw e;
  });
  return houseUrl;
}

export async function api<T = any>(p: string, body?: unknown, timeoutMs = 30_000): Promise<T> {
  const url = `${await house()}${p}`;
  let r: Response;
  try {
    r = await fetch(url, {
      ...(body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new UserError(`The House didn't answer ${p}: ${(e as Error).message}`);
  }
  const j = (await r.json().catch(() => ({}))) as any;
  if (!r.ok) throw new UserError(`The House refused ${p}: ${j.error ?? r.status}`);
  return j as T;
}

let lastPresence = 0;
/** Tells the House a player is in the room (it holds back background nights while anyone is). */
export function presence() {
  if (Date.now() - lastPresence < 30_000) return;
  lastPresence = Date.now();
  void api("/api/presence", { player: agent().key.publicKey.toBase58() }).catch(() => {});
}

// ───────────────────────────── reading a table ─────────────────────────────

export interface Located {
  view: TableView;
  /** Where the record came from: live in the rollup, or settled back on Solana. */
  where: "rollup" | "solana";
  /** Current rollup slot (null if the rollup didn't answer). */
  slot: number | null;
}

/** The table as it stands now: the rollup while it is live there, Solana once the night has closed. */
export async function locate(id: number): Promise<Located> {
  const address = ox.tableAddress(id);
  for (let attempt = 0; ; attempt++) {
    const [live, slot] = await Promise.all([readTable(rollup, address), rollup.getSlot("confirmed").catch(() => null)]);
    if (live && live.view.status !== STATUS.CLOSED && live.view.status !== STATUS.CANCELLED) return { view: live.view, where: "rollup", slot };
    const onBase = await readTable(base, address);
    if (onBase?.owner.equals(ox.programId)) return { view: onBase.view, where: "solana", slot };
    if (live) return { view: live.view, where: "rollup", slot };
    // While a closed night is handed back to Solana the rollup copy goes away first; the
    // delegation program then holds the committed record on Solana for a moment.
    if (onBase && onBase.view.status === STATUS.CLOSED) return { view: onBase.view, where: "rollup", slot };
    if (attempt >= 5) {
      if (onBase) throw new UserError(`Table ${id} is between the rollup and Solana right now; ask again in a few seconds.`);
      throw new UserError(`There is no table ${id}. list_tables shows the open, live and recent ones.`);
    }
    await sleep(500);
  }
}

/** Reads and decodes a table account whoever owns it at the moment (the program, or the delegation program mid-handover). */
async function readTable(conn: Connection, address: PublicKey): Promise<{ view: TableView; owner: PublicKey } | null> {
  const info = await conn.getAccountInfo(address, "confirmed").catch(() => null);
  if (!info) return null;
  try {
    return { view: decodeTable(address, info.data), owner: info.owner };
  } catch {
    return null;
  }
}

const names = new Map<number, { seats: number; names: (string | null)[] }>();
/** Seat names from the House (its regulars have names; everyone else is an address). */
async function seatNames(t: TableView): Promise<(string | null)[]> {
  const c = names.get(t.id);
  if (c && c.seats === t.seatsTaken) return c.names;
  try {
    const j = await api(`/api/tables/${t.id}`, undefined, 5_000);
    const listed: any[] = j.table?.seats ?? [];
    const n = t.seats.map((s) => listed.find((x) => x.player === s.toBase58())?.name ?? null);
    // The House may not have seen the newest seats yet: only remember a complete answer.
    if (listed.length >= t.seatsTaken) names.set(t.id, { seats: t.seatsTaken, names: n });
    return n;
  } catch {
    return t.seats.map(() => null);
  }
}

export const mySeatAt = (t: TableView) => t.seats.findIndex((s) => s.equals(agent().key.publicKey));
const symbolOf = (slot: number) => CATALOGUE[slot]?.symbol ?? "?";

/** The ev rule from the project's eval: take a slab iff the average unopened slab beats the best face-up card. */
export function slabMath(t: TableView) {
  let left = 0;
  let opened = 0n;
  let best = -1;
  let firstSlab = -1;
  t.cards.forEach((c, i) => {
    const taken = c.pickedBy !== NONE;
    if (c.sealed) {
      if (taken) opened += c.value;
      else {
        left++;
        if (firstSlab < 0) firstSlab = i;
      }
    } else if (!taken && (best < 0 || c.value > t.cards[best].value)) best = i;
  });
  const remaining = t.slabsValue - opened;
  return { left, remaining, avg: left > 0 ? Number(remaining) / left : null, best, firstSlab };
}

export interface Suggestion {
  card: number;
  take: "slab" | "face-up card";
  symbol: string | null;
  usd: number | null;
  reason: string;
}

export function suggest(t: TableView): Suggestion | null {
  if (t.status !== STATUS.DRAFTING) return null;
  const s = slabMath(t);
  const face = (why: string): Suggestion => {
    const c = t.cards[s.best];
    return { card: s.best, take: "face-up card", symbol: symbolOf(c.slot), usd: usd(c.value), reason: why };
  };
  const slab = (why: string): Suggestion => ({ card: s.firstSlab, take: "slab", symbol: null, usd: s.avg === null ? null : usd(s.avg), reason: why });
  if (s.best < 0 && s.firstSlab < 0) return null;
  if (s.firstSlab < 0) return face("no slabs left, so the most valuable face-up card");
  if (s.best < 0) return slab("no face-up cards left");
  const b = t.cards[s.best];
  const avg = s.avg ?? 0;
  if (avg > Number(b.value)) return slab(`the average unopened slab (${money(avg)}) beats the best face-up card (${symbolOf(b.slot)} ${money(b.value)})`);
  return face(`the best face-up card (${symbolOf(b.slot)} ${money(b.value)}) is worth at least the average unopened slab (${money(avg)})`);
}

/** Chance the Chase is under each unopened slab (it is always dealt face down). */
export function chaseOddsOf(t: TableView) {
  const o = chaseOdds(t.cards);
  return { found: o.found, slabs_left: o.slabsLeft, per_slab: Math.round(o.perSlab * 1000) / 1000 };
}

const secondsLeft = (t: TableView, slot: number | null) =>
  t.status === STATUS.DRAFTING && slot !== null ? Math.max(0, Math.round(((Number(t.deadline) - slot) * SLOT_MS) / 100) / 10) : null;

/** Everything public about one table, from the agent's chair. */
export async function tableView(loc: Located) {
  const t = loc.view;
  const seatName = await seatNames(t);
  const mine = mySeatAt(t);
  const dealt = t.status >= STATUS.DRAFTING && t.status !== STATUS.CANCELLED;
  const onClock = seatOnClock(t);
  const s = dealt ? slabMath(t) : null;
  const myPicks = mine >= 0 && dealt ? picksOfSeat(t.order, mine) : [];
  const nextMine = myPicks.find((k) => k >= t.picksMade);
  const who = (seat: number) => (seat === mine ? "you" : seatName[seat] ?? `seat ${seat}`);
  type CardOut = { card: number; slab?: boolean; symbol?: string; amount?: string; usd?: number; tier?: string };
  const cardOut = (i: number): CardOut => {
    const c = t.cards[i];
    if (c.sealed && c.pickedBy === NONE) return { card: i, slab: true };
    return { card: i, ...(c.sealed ? { slab: true } : {}), symbol: symbolOf(c.slot), amount: units(c.amount, CATALOGUE[c.slot]?.decimals ?? 0), usd: usd(c.value), tier: TIER_NAME[c.tier] };
  };
  const picks = dealt
    ? t.cards
        .map((c, i) => ({ c, i }))
        .filter(({ c }) => c.pickedBy !== NONE)
        .sort((a, b) => a.c.pickNo - b.c.pickNo)
        .map(({ c, i }) => ({ pick: c.pickNo + 1, seat: c.pickedBy, by: who(c.pickedBy), ...cardOut(i), delivered: c.delivered }))
    : [];
  const haul = (seat: number) => t.cards.filter((c) => c.pickedBy === seat).reduce((a, c) => a + c.value, 0n);
  return {
    id: t.id,
    address: t.address.toBase58(),
    status: STATUS_NAME[t.status] ?? String(t.status),
    read_from: loc.where,
    seat_price_usd: usd(t.seatPrice),
    seat_fee_usd: usd((t.seatPrice * PLATFORM_FEE_BPS) / 10_000n),
    seats_taken: t.seatsTaken,
    seats: t.seats.map((p, i) => ({ seat: i, name: i === mine ? "you" : seatName[i], player: p.toBase58(), ...(dealt ? { haul_usd: usd(haul(i)) } : {}) })),
    my_seat: mine >= 0 ? mine : null,
    my_turn: mine >= 0 && onClock === mine,
    seconds_left: onClock === null ? null : secondsLeft(t, loc.slot),
    on_clock: onClock === null ? null : { seat: onClock, by: who(onClock) },
    picks_made: t.picksMade,
    my_picks: myPicks.map((k) => k + 1),
    my_next_pick: nextMine === undefined ? null : nextMine + 1,
    picks_until_my_turn: nextMine === undefined ? null : nextMine - t.picksMade,
    order: dealt ? t.order : null,
    pack_usd: dealt ? usd(t.packValue) : null,
    slabs_usd: dealt ? usd(t.slabsValue) : null,
    chase_odds: dealt ? chaseOddsOf(t) : null,
    avg_open_slab_usd: s && s.avg !== null ? usd(s.avg) : null,
    best_face_up: s && s.best >= 0 ? { card: s.best, symbol: symbolOf(t.cards[s.best].slot), usd: usd(t.cards[s.best].value) } : null,
    cards: dealt ? t.cards.map((c, i) => ({ c, i })).filter(({ c }) => c.pickedBy === NONE).map(({ i }) => cardOut(i)) : [],
    picks,
    auto_picks: t.autoPicks,
    delivered: t.delivered,
    ...(t.status === STATUS.CLOSED ? { seed: Buffer.from(t.seed).toString("hex") } : {}),
  };
}

export type TableJson = Awaited<ReturnType<typeof tableView>>;

export function tableLine(v: TableJson): string {
  const head = `Table ${v.id} · ${v.status}`;
  if (v.status === "open") return `${head} · ${v.seats_taken}/8 seated · seat ${dollars(v.seat_price_usd)} + ${dollars(v.seat_fee_usd)} fee${v.my_seat !== null ? ` · you hold seat ${v.my_seat}` : ""}`;
  if (v.status === "ripping" || v.status === "shuffled") return `${head} · table full, the pack is being dealt${v.my_seat !== null ? ` · you hold seat ${v.my_seat}` : ""}`;
  if (v.status === "cancelled") return `${head} · seats refunded`;
  const parts = [head, `pick ${Math.min(v.picks_made + 1, CARDS)}/${CARDS}`];
  if (v.on_clock) parts.push(v.my_turn ? `YOUR TURN, ${v.seconds_left ?? "?"} s left` : `on the clock: ${v.on_clock.by}${v.seconds_left !== null ? ` (${v.seconds_left} s left)` : ""}`);
  if (v.status !== "drafting") parts[1] = `${v.picks_made}/${CARDS} picked, ${v.delivered}/${CARDS} delivered${v.read_from === "solana" ? ", settled on Solana" : ""}`;
  if (v.my_seat !== null) {
    const mine = v.picks.filter((p) => p.seat === v.my_seat);
    parts.push(`your haul ${mine.length ? mine.map((p) => `${p.symbol} ${dollars(p.usd)}`).join(", ") : "empty"}${!v.my_turn && v.my_next_pick ? `, next pick #${v.my_next_pick}` : ""}`);
  }
  if (v.status === "drafting" && v.avg_open_slab_usd !== null) parts.push(`slab avg ${dollars(v.avg_open_slab_usd)} vs best face-up ${v.best_face_up ? `${v.best_face_up.symbol} ${dollars(v.best_face_up.usd)}` : "none"}`);
  return parts.join(" · ");
}

// ───────────────────────────── the lobby ─────────────────────────────

export async function lobby() {
  const l = await api("/api/tables", undefined, 10_000);
  const meKey = agent().key.publicKey.toBase58();
  const row = (t: any) => {
    const mine = (t.seats ?? []).findIndex((s: any) => s.player === meKey);
    return {
      id: t.id,
      status: t.status,
      seats_taken: t.seatsTaken,
      seats_left: SEATS - t.seatsTaken,
      seat_price_usd: usd(BigInt(t.seatPrice)),
      seat_fee_usd: usd(BigInt(t.seatFee ?? 0)),
      ...(t.statusCode >= STATUS.DRAFTING ? { picks_made: t.picksMade, pack_usd: t.packValue === null ? null : usd(BigInt(t.packValue)) } : {}),
      ...(t.clock ? { on_clock: { seat: t.clock.seat, by: t.clock.player === meKey ? "you" : t.clock.name ?? `seat ${t.clock.seat}`, seconds_left: t.clock.msLeft === null ? null : Math.round(t.clock.msLeft / 100) / 10 } } : {}),
      my_seat: mine >= 0 ? mine : null,
    };
  };
  const rows = (x: unknown) => ((x ?? []) as any[]).map(row);
  return { open: rows(l.open), live: rows(l.live), recent: rows(l.recent), raw: l };
}

// ───────────────────────────── taking a seat ─────────────────────────────

async function privateUsdc(conn: Connection, owner: PublicKey): Promise<bigint> {
  return conn
    .getTokenAccountBalance(ox.usdcAta(owner), "confirmed")
    .then((b) => BigInt(b.value.amount))
    .catch(() => 0n);
}

async function solanaUsdc(owner: PublicKey): Promise<bigint> {
  return base
    .getTokenAccountBalance(ox.usdcAta(owner), "confirmed")
    .then((b) => BigInt(b.value.amount))
    .catch(() => 0n);
}

/**
 * welcome (once per wallet) → the House relays a private payment for the seat,
 * which the agent signs and sends to Solana → the money shows up in the agent's
 * private rollup balance → take_seat inside the rollup.
 */
export async function join(id?: number) {
  const { key, file, created } = agent();
  const player = key.publicKey;
  const T: Record<string, number> = {};
  const t0 = Date.now();

  let tableId = id;
  if (tableId === undefined) {
    const l = await lobby();
    // Without an id, a seat the agent already holds at an unfinished night counts: never pay twice by accident.
    const already = [...l.open, ...l.live].find((t: any) => t.my_seat !== null);
    if (already) tableId = already.id;
    else {
      const open = [...l.open].filter((t: any) => t.seats_left > 0).sort((a: any, b: any) => b.seats_taken - a.seats_taken || a.id - b.id);
      if (!open.length) throw new UserError("No table is selling seats right now. The House opens new ones every few minutes; try list_tables again shortly.");
      tableId = open[0].id as number;
    }
  }
  const loc = await locate(tableId as number);
  const t = loc.view;
  const seated = mySeatAt(t);
  if (seated >= 0) {
    presence();
    return { already: true, table: t.id, seat: seated, seats_taken: t.seatsTaken, status: STATUS_NAME[t.status], player: player.toBase58() };
  }
  if (t.status !== STATUS.OPEN) throw new UserError(`Table ${t.id} is ${STATUS_NAME[t.status]}, not selling seats. Call join_table without an id to take the next open one.`);
  if (t.seatsTaken >= SEATS) throw new UserError(`Table ${t.id} is full.`);

  let s = Date.now();
  const welcome = await api("/api/welcome", { player: player.toBase58() }, 120_000);
  T.welcome_ms = Date.now() - s;
  presence();

  const fee = (t.seatPrice * PLATFORM_FEE_BPS) / 10_000n;
  const read = await solanaUsdc(player);
  const onSolana = read > 0n ? read : BigInt(welcome.baseUsdc ?? 0);
  if (onSolana < t.seatPrice + fee) {
    throw new UserError(
      `The agent has ${money(onSolana)} test USDC on Solana and a seat costs ${money(t.seatPrice + fee)} (fee included). The House's welcome grant is once per wallet; set OXTURN_KEY to a funded keypair.`,
    );
  }

  const er = await agentRollup();
  const before = await privateUsdc(er, player);

  s = Date.now();
  const relay = await api("/api/relay/seat", { player: player.toBase58(), tableId: t.id }, 60_000);
  T.relay_ms = Date.now() - s;
  const tx = VersionedTransaction.deserialize(Buffer.from(relay.tx, "base64"));
  if (!tx.message.staticAccountKeys.some((k) => k.equals(player))) throw new UserError("The House relayed a deposit that doesn't involve this agent; not signing it.");
  tx.sign([key]);
  const deposit = await sendRaw(base, tx.serialize(), 75_000);
  T.deposit_confirm_ms = deposit.ms;

  s = Date.now();
  const amount = BigInt(relay.amount);
  for (;;) {
    if ((await privateUsdc(er, player)) >= before + amount) break;
    if (Date.now() - s > 90_000) throw new UserError(`The deposit ${deposit.signature} confirmed on Solana but hasn't reached the private balance after 90 s. Call join_table again in a minute.`);
    await sleep(150);
  }
  T.deposit_arrive_ms = Date.now() - s;

  let seat;
  try {
    seat = await sendAndConfirm(er, await ox.takeSeatIxs(player, t.address), [key], { label: "take_seat" });
  } catch (e) {
    const now = await locate(t.id).catch(() => null);
    const why = now && now.view.status !== STATUS.OPEN ? `the table filled and moved on (${STATUS_NAME[now.view.status]})` : (e as Error).message;
    throw new UserError(`The deposit landed in the agent's private balance but take_seat failed: ${why}. The money stays in the private balance; try join_table again.`);
  }
  T.take_seat_ms = seat.ms;
  T.total_ms = Date.now() - t0;

  const after = await locate(t.id);
  return {
    already: false,
    table: t.id,
    seat: mySeatAt(after.view),
    seats_taken: after.view.seatsTaken,
    status: STATUS_NAME[after.view.status],
    player: player.toBase58(),
    keypair_file: file,
    keypair_created: created,
    welcomed_now: !welcome.already,
    paid_usd: usd(amount),
    fee_usd: usd(BigInt(relay.fee)),
    deposit: { signature: deposit.signature, explorer: explorer("tx", deposit.signature) },
    take_seat_signature: seat.signature,
    timings: T,
  };
}

// ───────────────────────────── picking ─────────────────────────────

/** Signs `pick` in the rollup. Without a card, takes the ev suggestion. */
export async function pick(id: number, card?: number) {
  const { key } = agent();
  const loc = await locate(id);
  const t = loc.view;
  const mine = mySeatAt(t);
  if (mine < 0) throw new UserError(`The agent has no seat at table ${id}.`);
  if (t.status !== STATUS.DRAFTING) throw new UserError(`Table ${id} is ${STATUS_NAME[t.status]}; picks happen while it is drafting.`);
  const onClock = seatOnClock(t);
  if (onClock !== mine) {
    const next = picksOfSeat(t.order, mine).find((k) => k >= t.picksMade);
    throw new UserError(`Not your turn: seat ${onClock} is on the clock (pick ${t.picksMade + 1}/${CARDS}).${next === undefined ? " You have made all your picks." : ` Your next pick is #${next + 1}.`}`);
  }
  let choice = card;
  let suggested: Suggestion | null = null;
  if (choice === undefined) {
    suggested = suggest(t);
    if (!suggested) throw new UserError("Nothing left to pick.");
    choice = suggested.card;
  }
  if (!Number.isInteger(choice) || choice < 0 || choice >= CARDS) throw new UserError(`card must be a card number from 0 to ${CARDS - 1}.`);
  if (t.cards[choice].pickedBy !== NONE) throw new UserError(`Card ${choice} is already taken. get_table lists the cards still on the table.`);

  const k = t.picksMade;
  const er = await agentRollup();
  let sent;
  try {
    sent = await sendAndConfirm(er, [await ox.pickIx(key.publicKey, t.address, choice)], [key], { label: "pick" });
  } catch (e) {
    // The clock may have run out between the read and the send: the crank picks for the seat.
    const now = await locate(id).catch(() => null);
    const auto = now?.view.cards.findIndex((c) => c.pickNo === k && c.pickedBy === mine) ?? -1;
    if (now && auto >= 0) {
      const c = now.view.cards[auto];
      throw new UserError(
        `Too late: the clock ran out and the crank picked card ${auto} for you (${symbolOf(c.slot)} ${money(c.value)}, ${TIER_NAME[c.tier]}${c.sealed ? ", from a slab" : ""}).`,
      );
    }
    throw new UserError(`pick failed: ${(e as Error).message}${e instanceof TxError && e.logs ? ` (${e.logs.slice(-2).join(" | ")})` : ""}`);
  }
  let after = (await ox.fetchTable(er, t.address).catch(() => null)) ?? (await locate(id)).view;
  // A slab opens in a later block than its pick (so nobody can peek and undo):
  // ask for it, then wait until the table shows what was inside.
  if (after.cards[choice].sealed && !after.cards[choice].revealed) {
    const until = Date.now() + 5_000;
    let asked = false;
    while (Date.now() < until && !after.cards[choice].revealed) {
      await new Promise((r) => setTimeout(r, 80));
      if (!asked) {
        asked = true;
        await sendAndConfirm(er, [await ox.openSlabIx(key.publicKey, t.address, choice)], [key], { label: "open slab" }).catch(() => null);
      }
      after = (await ox.fetchTable(er, t.address).catch(() => null)) ?? after;
    }
  }
  const c = after.cards[choice];
  const got = c.pickedBy === mine && c.pickNo === k;
  return {
    table: id,
    pick: k + 1,
    card: choice,
    got: got
      ? {
          symbol: symbolOf(c.slot),
          amount: units(c.amount, CATALOGUE[c.slot]?.decimals ?? 0),
          usd: usd(c.value),
          tier: TIER_NAME[c.tier],
          from_slab: c.sealed,
          chase: c.tier === 2,
        }
      : null,
    ...(suggested ? { took_suggestion: suggested } : {}),
    signature: sent.signature,
    ms: sent.ms,
    next_on_clock: seatOnClock(after),
    note: "The card is delivered to the agent's private balance when the draft ends.",
  };
}

/** Polls the table until it is the agent's turn, the draft is over, or the timeout passes. */
export async function waitForTurn(id: number, timeoutS: number) {
  const end = Date.now() + timeoutS * 1000;
  let loc = await locate(id);
  if (mySeatAt(loc.view) < 0) throw new UserError(`The agent has no seat at table ${id}; join_table first.`);
  for (;;) {
    presence();
    const t = loc.view;
    const mine = seatOnClock(t) === mySeatAt(t);
    const over = t.status >= STATUS.DRAFTED;
    if (mine || over || Date.now() > end) {
      const v = await tableView(loc);
      return { reason: mine ? "your turn" : over ? "draft over" : "timed out", table: v, suggestion: mine ? suggest(t) : null };
    }
    await sleep(t.status === STATUS.DRAFTING ? 200 : 600);
    loc = await locate(id).catch(() => loc);
  }
}

// ───────────────────────────── holdings ─────────────────────────────

/** Live oracle prices from the rollup's feed accounts (raw i64 at byte 73), by catalogue slot. */
async function oraclePrices(): Promise<(bigint | null)[]> {
  const infos = await rollup.getMultipleAccountsInfo(ox.feeds, "confirmed").catch(() => ox.feeds.map(() => null));
  return infos.map((a) => {
    if (!a || a.data.length < 81) return null;
    const raw = a.data.readBigInt64LE(73);
    return raw > 0n ? raw : null;
  });
}

export async function holdings() {
  const { key, file } = agent();
  const player = key.publicKey;
  const er = await agentRollup();
  const mints = [ox.usdcMint, ...ox.mints];
  const [balances, live, onSolana, l] = await Promise.all([
    Promise.all(mints.map((m) => er.getTokenAccountBalance(ox.ata(player, m), "confirmed").then((b) => BigInt(b.value.amount)).catch(() => 0n))),
    oraclePrices(),
    solanaUsdc(player),
    lobby().catch(() => null),
  ]);

  // The agent's nights the House still lists, newest first.
  const meKey = player.toBase58();
  const nights = l ? [...l.raw.live, ...l.raw.recent].filter((t: any) => (t.seats ?? []).some((s: any) => s.player === meKey)).sort((a: any, b: any) => b.id - a.id) : [];
  const dealPrices: (bigint | null)[] = (nights.find((t: any) => t.dealPrices)?.dealPrices ?? []).map((p: string) => (BigInt(p) > 0n ? BigInt(p) : null));

  const rows = [];
  let total = 0n;
  rows.push({ symbol: "USDC", amount: units(balances[0], 6), usd: usd(balances[0]) });
  total += balances[0];
  CATALOGUE.forEach((spec, i) => {
    const amount = balances[i + 1];
    if (amount === 0n) return;
    const price = live[i] ?? dealPrices[i] ?? null;
    const value = price === null ? null : valueMicros(amount, spec.decimals, price, spec.expo);
    if (value !== null) total += value;
    rows.push({
      symbol: spec.symbol,
      amount: units(amount, spec.decimals),
      usd: value === null ? null : usd(value),
      price_usd: price === null ? null : Number(price) / 10 ** spec.expo,
      priced_by: live[i] !== null ? "live oracle" : price !== null ? "deal price" : "unpriced",
    });
  });

  const myNights = nights.map((t: any) => {
    const seat = t.seats.findIndex((s: any) => s.player === meKey);
    const cards = (t.cards ?? []).filter((c: any) => c.pickedBy === seat);
    return {
      table: t.id,
      status: t.status,
      seat,
      paid_usd: usd(BigInt(t.seatPrice) + BigInt(t.seatFee ?? 0)),
      drafted: cards.map((c: any) => ({ symbol: c.symbol, amount: c.uiAmount, usd_at_deal: c.value === null ? null : usd(BigInt(c.value)), tier: c.tierName, from_slab: c.sealed, delivered: c.delivered })),
      haul_usd_at_deal: usd(cards.reduce((a: bigint, c: any) => a + BigInt(c.value ?? 0), 0n)),
    };
  });

  return { player: meKey, keypair_file: file, private: rows, private_total_usd: usd(total), solana_usdc: units(onSolana, 6), nights: myNights };
}

// ───────────────────────────── verification ─────────────────────────────

export async function verify(id: number) {
  const r = await verifyNight(ox, id, rollup).catch((e) => {
    throw new UserError((e as Error).message);
  });
  const last = r.solanaHistory.at(-1);
  return {
    id: r.id,
    table: r.table.toBase58(),
    read_from: r.source,
    ok: r.ok,
    passed: `${r.checks.filter((c) => c.ok).length}/${r.checks.length}`,
    checks: r.checks,
    seed: r.view.status === STATUS.CLOSED ? Buffer.from(r.view.seed).toString("hex") : null,
    solana: { transactions: r.solanaHistory.length, latest: last?.signature ?? null, explorer: explorer("address", r.table.toBase58()) },
  };
}
