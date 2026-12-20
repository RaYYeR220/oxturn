/**
 * The regulars. Seven house-run players fill the seats around anyone who sits
 * down, and an eighth joins them for the background nights that keep the room
 * warm. Each seat they take is paid exactly like a player's: a private payment
 * from Solana into their own rollup balance, platform fee included, then
 * `take_seat`. They pick from what the table shows, nothing more: the slabs are
 * as closed to them as to anyone.
 */
import path from "node:path";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction } from "@solana/spl-token";
import { CATALOGUE, KIND_MAJOR, NONE, STATUS, chaseOdds, seatDepositTx, sendRaw, type TableView } from "@oxturn/sdk";
import { RollupSession, base, config, errorName, house, houseRollup, loadOrCreateKeypair, log, ox, rand, send, sendBase, sleep, usd } from "./context.ts";
import { knowSig, ledger, noteRip } from "./ledger.ts";
import { welcome } from "./onboarding.ts";
import { isRegular, roster, type Regular, type Style } from "./roster.ts";
import { store } from "./store.ts";

const CAST: { name: string; style: Style; eighth?: boolean }[] = [
  { name: "ines", style: "greedy" },
  { name: "oswin", style: "slab hunter" },
  { name: "koa", style: "ev" },
  { name: "fern", style: "collector" },
  { name: "dre", style: "ev" },
  { name: "mika", style: "greedy" },
  { name: "pell", style: "slab hunter" },
  { name: "tanuki", style: "greedy", eighth: true },
];

export const regulars: Regular[] = [];

export function initRegulars() {
  for (const c of CAST) {
    const key = loadOrCreateKeypair(path.join(config.botDir, `${c.name}.json`));
    const r: Regular = { name: c.name, style: c.style, eighth: !!c.eighth, key, address: key.publicKey.toBase58(), session: new RollupSession(key), queue: Promise.resolve() };
    regulars.push(r);
    roster.set(r.address, r);
  }
}

/** Runs `fn` after everything this regular already has queued. */
function queued<T>(r: Regular, fn: () => Promise<T>): Promise<T> {
  const p = r.queue.then(fn, fn);
  r.queue = p.catch(() => {});
  return p;
}

/** Welcome every regular once and keep their Solana tUSDC topped up. */
export async function prepareRegulars() {
  for (const r of regulars) {
    try {
      await welcome(r.key.publicKey, { regular: true });
    } catch (e) {
      log(`welcome ${r.name} failed:`, errorName(e));
    }
  }
  await topUpRegulars();
}

export async function topUpRegulars() {
  const ixs = [];
  for (const r of regulars) {
    const ata = ox.usdcAta(r.key.publicKey);
    const bal = await base
      .getTokenAccountBalance(ata, "confirmed")
      .then((b) => BigInt(b.value.amount))
      .catch(() => 0n);
    if (bal >= config.botTopUpBelow) continue;
    ixs.push(createAssociatedTokenAccountIdempotentInstruction(house.publicKey, ata, r.key.publicKey, ox.usdcMint), createMintToInstruction(ox.usdcMint, ata, house.publicKey, config.botTopUp));
  }
  for (let i = 0; i < ixs.length; i += 8) {
    await sendBase(ixs.slice(i, i + 8), [house], "top up regulars");
  }
  if (ixs.length) log(`topped up ${ixs.length / 2} regulars`);
}

async function rollupUsdc(r: Regular): Promise<bigint> {
  const er = await r.session.get();
  return er
    .getTokenAccountBalance(ox.usdcAta(r.key.publicKey), "confirmed")
    .then((b) => BigInt(b.value.amount))
    .catch(() => 0n);
}

/** Makes sure the regular's private balance can pay for a seat, depositing from Solana if not. */
async function ensureSeatMoney(r: Regular, t: TableView) {
  const before = await rollupUsdc(r);
  if (before >= t.seatPrice) return;
  const { tx, amount, fee } = await seatDepositTx(ox, { player: r.key.publicKey, payer: house.publicKey, amount: t.seatPrice, tableId: t.id });
  tx.sign([house, r.key]);
  const d = await sendRaw(base, tx.serialize(), 75_000);
  const landed = Date.now();
  const er = await r.session.get();
  const end = Date.now() + 90_000;
  for (;;) {
    const b = await er
      .getTokenAccountBalance(ox.usdcAta(r.key.publicKey), "confirmed")
      .then((x) => BigInt(x.value.amount))
      .catch(() => 0n);
    if (b >= before + amount) break;
    if (Date.now() > end) throw new Error("deposit did not reach the rollup in time");
    await sleep(200);
  }
  const arrive = Date.now() - landed;
  store.timing("depositConfirmMs", d.ms);
  store.timing("depositArriveMs", arrive);
  store.bump("payments");
  store.emit({
    kind: "payment",
    table: t.id,
    layer: "solana",
    sig: d.signature,
    player: r.address,
    name: r.name,
    text: `${r.name} paid ${usd(amount)} + ${usd(fee)} fee by private payment; it reached their rollup balance ${(arrive / 1000).toFixed(1)} s after Solana confirmed`,
    data: { amount: amount.toString(), fee: fee.toString(), confirmMs: d.ms, arriveMs: arrive },
  });
}

async function takeSeat(r: Regular, id: number) {
  const t = ledger.tables.get(id);
  if (!t || t.status !== STATUS.OPEN || t.seatsTaken >= 8 || t.seats.some((s) => s.equals(r.key.publicKey))) return false;
  const er = await r.session.get();
  const res = await send(er, await ox.takeSeatIxs(r.key.publicKey, t.address), [r.key], { label: "take_seat", onSigned: (s) => knowSig(`seat:${id}:${r.address}`, s) });
  store.timing("takeSeatMs", res.ms);
  if (t.seatsTaken === 7) void timeRip(id);
  return true;
}

/** The eighth seat asked the VRF oracle for a seed: time how long until it is in. */
async function timeRip(id: number) {
  const er = await houseRollup.get();
  const address = ox.tableAddress(id);
  const t0 = Date.now();
  while (Date.now() - t0 < 30_000) {
    const v = await ox.fetchTable(er, address).catch(() => null);
    if (v && v.status >= STATUS.SHUFFLED) {
      noteRip(id, Date.now() - t0);
      return;
    }
    await sleep(20);
  }
}

const filling = new Set<number>();
const failedAt = new Map<string, number>();

/** Fills a table, one regular at a time, a few seconds apart. */
async function fill(id: number, nightOfRegulars: boolean) {
  filling.add(id);
  const sat = new Set<string>();
  try {
    for (;;) {
      const t = ledger.tables.get(id);
      if (!t || t.status !== STATUS.OPEN || t.seatsTaken >= 8) return;
      const humans = t.seats.filter((s) => !isRegular(s.toBase58())).length;
      if (!nightOfRegulars && humans === 0) return;
      const pool = regulars.filter(
        (r) =>
          (nightOfRegulars || !r.eighth) &&
          !sat.has(r.address) &&
          !t.seats.some((s) => s.equals(r.key.publicKey)) &&
          Date.now() - (failedAt.get(`${id}:${r.address}`) ?? 0) > 30_000,
      );
      if (!pool.length) {
        await sleep(2000);
        continue;
      }
      const r = pool[Math.floor(Math.random() * pool.length)];
      const wait = sleep(rand(2000, 6000));
      try {
        const seated = await queued(r, async () => {
          await ensureSeatMoney(r, t);
          await wait;
          return takeSeat(r, id);
        });
        if (seated) {
          sat.add(r.address);
          // Let the table view catch up before choosing the next regular.
          const end = Date.now() + 3000;
          while (Date.now() < end && (ledger.tables.get(id)?.seatsTaken ?? 8) <= t.seatsTaken) await sleep(100);
        }
      } catch (e) {
        failedAt.set(`${id}:${r.address}`, Date.now());
        log(`${r.name} could not sit at table ${id}:`, errorName(e));
        await sleep(1000);
      }
    }
  } finally {
    filling.delete(id);
  }
}

/** Starts filling any open table where a player has sat down. */
export function regularsTick() {
  if (!config.bots) return;
  for (const [id, t] of ledger.tables) {
    if (t.status !== STATUS.OPEN || ledger.source.get(id) !== "rollup" || filling.has(id) || t.seatsTaken >= 8) continue;
    if (!store.meta(id).ready) continue;
    const night = !!store.meta(id).botNight;
    const humans = t.seats.some((s) => !isRegular(s.toBase58()));
    if (humans || night) void fill(id, night && !humans);
  }
}

// ── picks ──

const scheduled = new Set<string>();

export function scheduleRegularPick(r: Regular, id: number, k: number) {
  const key = `${id}:${k}`;
  if (scheduled.has(key)) return;
  scheduled.add(key);
  setTimeout(() => void pickNow(r, id, k, key), rand(1200, 3500));
}

async function pickNow(r: Regular, id: number, k: number, key: string) {
  const t = ledger.tables.get(id);
  if (!t || t.status !== STATUS.DRAFTING || t.picksMade !== k) return;
  const card = choose(t, r.style);
  if (card === null) return;
  try {
    const er = await r.session.get();
    const res = await send(er, [await ox.pickIx(r.key.publicKey, t.address, card)], [r.key], { label: "pick", onSigned: (s) => knowSig(`pick:${id}:${k}`, s) });
    store.timing("pickMs", res.ms);
  } catch (e) {
    log(`${r.name} pick ${k} at table ${id} failed:`, errorName(e));
    // Let the keeper offer the pick again on a fresh view; the clock still guards it.
    setTimeout(() => scheduled.delete(key), 400);
  }
}

/** The card a style takes from what the table shows. */
export function choose(t: TableView, style: Style): number | null {
  const open = t.cards.map((c, i) => ({ c, i })).filter(({ c }) => c.pickedBy === NONE);
  if (!open.length) return null;
  const slabs = open.filter(({ c }) => c.sealed && !c.revealed);
  const faces = open.filter(({ c }) => !(c.sealed && !c.revealed)).sort((a, b) => (b.c.value > a.c.value ? 1 : b.c.value < a.c.value ? -1 : 0));
  const anySlab = () => slabs[Math.floor(Math.random() * slabs.length)].i;
  const greedy = () => (faces.length ? faces[0].i : anySlab());
  switch (style) {
    case "greedy":
      return greedy();
    case "slab hunter":
      return slabs.length && !chaseOdds(t.cards).found ? anySlab() : greedy();
    case "ev": {
      if (!slabs.length) return greedy();
      const opened = t.cards.filter((c) => c.sealed && c.revealed).reduce((s, c) => s + c.value, 0n);
      const slabEv = (t.slabsValue - opened) / BigInt(slabs.length);
      return !faces.length || slabEv > faces[0].c.value ? anySlab() : faces[0].i;
    }
    case "collector": {
      const majors = faces.filter(({ c }) => CATALOGUE[c.slot]?.kind === KIND_MAJOR);
      return majors.length ? majors[0].i : greedy();
    }
  }
}

// ── nights of regulars ──

let houseSol = Infinity;
export async function readHouseSol() {
  houseSol = (await base.getBalance(house.publicKey, "confirmed")) / 1e9;
  return houseSol;
}
export const houseSolNow = () => houseSol;

/** While nobody is in the room, the regulars play a night every so often so the lobby stays alive. */
export function nightsTick() {
  if (!config.bots || config.botNightEveryMin <= 0) return;
  if (!store.lastBotNightAt) {
    store.lastBotNightAt = Date.now();
    store.touch();
    return;
  }
  if (Date.now() - store.lastBotNightAt < config.botNightEveryMin * 60_000) return;
  if (store.present() > 0 || houseSol < config.minHouseSol) return;
  const live = [...ledger.tables.entries()].filter(([id]) => !ledger.final.has(id));
  if (live.some(([, t]) => t.status !== STATUS.OPEN)) return; // a night is already running
  if (live.some(([, t]) => t.seatsTaken > 0)) return;
  const pick = live.find(([id, t]) => store.meta(id).ready && ledger.source.get(id) === "rollup" && t.seatPrice === config.seatPrice && Number(t.pickSlots) === config.pickSlots);
  if (!pick) return;
  store.setMeta(pick[0], { botNight: true });
  store.lastBotNightAt = Date.now();
  store.touch();
  log(`the regulars sit down at table ${pick[0]}`);
}
