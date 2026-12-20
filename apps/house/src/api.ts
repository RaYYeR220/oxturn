/**
 * The House's HTTP face: lobby reads, the live event stream, onboarding and the
 * seat-deposit relay. Plain node:http, JSON in and out, CORS open.
 */
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { CATALOGUE, CARDS, NONE, PLATFORM_FEE_BPS, SEATS, STATUS, STATUS_NAME, TIER, TIER_NAME, chaseOdds, hauls, seatOnClock, type TableView } from "@oxturn/sdk";
import { base, config, deployment, house, net, ox } from "./context.ts";
import { ledger } from "./ledger.ts";
import { Refusal, parsePlayer, relaySeat, relayWithdraw, welcome } from "./onboarding.ts";
import { houseSolNow, regulars } from "./regulars.ts";
import { nameOf, regularOf } from "./roster.ts";
import { store } from "./store.ts";

const started = Date.now();
const s = (x: bigint) => x.toString();
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const zero = (b: Uint8Array) => b.every((x) => x === 0);

function cardJson(t: TableView, i: number) {
  const c = t.cards[i];
  const hidden = c.sealed && !c.revealed;
  const spec = !hidden && c.slot !== NONE ? CATALOGUE[c.slot] : null;
  return {
    index: i,
    hidden,
    sealed: c.sealed,
    revealed: c.revealed,
    slot: hidden ? null : c.slot,
    symbol: spec?.symbol ?? null,
    tokenName: spec?.name ?? null,
    mint: spec ? deployment.mints[c.slot] : null,
    tier: hidden ? null : c.tier,
    tierName: hidden ? null : TIER_NAME[c.tier] ?? null,
    amount: hidden ? null : s(c.amount),
    uiAmount: spec ? (Number(c.amount) / 10 ** spec.decimals).toString() : null,
    value: hidden ? null : s(c.value),
    pickedBy: c.pickedBy === NONE ? null : c.pickedBy,
    pickNo: c.pickNo === NONE ? null : c.pickNo,
    delivered: c.delivered,
  };
}

export function tableJson(t: TableView, full = true) {
  const meta = store.meta(t.id);
  const onClock = seatOnClock(t);
  const slotsLeft = onClock === null ? null : Math.max(0, Number(t.deadline) - ledger.slot);
  const dealt = t.status >= STATUS.DRAFTING && t.status !== STATUS.CANCELLED;
  const closed = t.status === STATUS.CLOSED;
  const h = dealt ? hauls(t) : null;
  return {
    id: t.id,
    address: t.address.toBase58(),
    seal: ox.sealAddress(t.address).toBase58(),
    status: STATUS_NAME[t.status] ?? String(t.status),
    statusCode: t.status,
    ready: !!meta.ready,
    nightOfRegulars: !!meta.botNight,
    onSolana: ledger.source.get(t.id) === "solana",
    seatPrice: s(t.seatPrice),
    seatFee: s((t.seatPrice * PLATFORM_FEE_BPS) / 10_000n),
    rtpBps: t.rtpBps,
    pickSlots: s(t.pickSlots),
    seatsTaken: t.seatsTaken,
    seats: t.seats.map((p, i) => {
      const a = p.toBase58();
      const r = regularOf(a);
      return {
        seat: i,
        player: a,
        name: r?.name ?? null,
        regular: !!r,
        style: r?.style ?? null,
        haulValue: h ? s(h[i].reduce((acc, c) => acc + c.value, 0n)) : null,
      };
    }),
    order: dealt ? t.order : null,
    picksMade: t.picksMade,
    clock:
      onClock === null
        ? null
        : {
            seat: onClock,
            player: t.seats[onClock].toBase58(),
            name: nameOf(t.seats[onClock].toBase58()),
            clockStart: s(t.clockStart),
            deadline: s(t.deadline),
            slot: ledger.slot,
            slotsLeft,
            msLeft: slotsLeft === null ? null : Math.round(slotsLeft * ledger.slotMs),
          },
    chase: dealt ? chaseOdds(t.cards) : null,
    packValue: dealt ? s(t.packValue) : null,
    slabsValue: dealt ? s(t.slabsValue) : null,
    dealPrices: dealt ? t.dealPrices.map(s) : null,
    dealSlot: dealt ? s(t.dealSlot) : null,
    commitment: dealt && !zero(t.commitment) ? hex(t.commitment) : null,
    seed: closed ? hex(t.seed) : null,
    salt: closed ? hex(t.salt) : null,
    delivered: t.delivered,
    autoPicks: t.autoPicks,
    createdAt: t.createdAt,
    closedSlot: closed ? s(t.closedSlot) : null,
    times: { openedAt: meta.openedAt ?? null, rippedAt: meta.rippedAt ?? null, dealtAt: meta.dealtAt ?? null, closedAt: meta.closedAt ?? null },
    cards: full && dealt ? Array.from({ length: CARDS }, (_, i) => cardJson(t, i)) : null,
  };
}

function lobby() {
  const all = [...ledger.tables.values()].sort((a, b) => a.id - b.id);
  const open = all.filter((t) => t.status === STATUS.OPEN && ledger.source.get(t.id) === "rollup" && store.meta(t.id).ready && !ledger.final.has(t.id));
  const live = all.filter((t) => t.status >= STATUS.RIPPING && t.status <= STATUS.DRAFTED);
  const recent = all
    .filter((t) => t.status === STATUS.CLOSED)
    .sort((a, b) => b.id - a.id)
    .slice(0, 12);
  return { slot: ledger.slot, slotMs: Number(ledger.slotMs.toFixed(2)), open: open.map((t) => tableJson(t)), live: live.map((t) => tableJson(t)), recent: recent.map((t) => tableJson(t)) };
}

let feeCache = { at: 0, value: "0" };
async function feesCollected() {
  if (Date.now() - feeCache.at > 15_000) {
    try {
      feeCache = { at: Date.now(), value: (await base.getTokenAccountBalance(ox.feeVault, "confirmed")).value.amount };
    } catch {
      /* keep the last reading */
    }
  }
  return feeCache.value;
}

async function stats() {
  const all = [...ledger.tables.values()];
  const filled = all.filter((t) => t.status >= STATUS.RIPPING && t.status <= STATUS.CLOSED);
  const sum = (f: (t: TableView) => number) => all.reduce((a, t) => a + f(t), 0);
  return {
    nightsClosed: all.filter((t) => t.status === STATUS.CLOSED).length,
    nightsLive: all.filter((t) => t.status >= STATUS.RIPPING && t.status <= STATUS.DRAFTED).length,
    tablesOpen: all.filter((t) => t.status === STATUS.OPEN && !ledger.final.has(t.id)).length,
    tablesCreated: ledger.created,
    seatsSold: filled.reduce((a, t) => a + t.seatsTaken, 0),
    seatVolume: s(filled.reduce((a, t) => a + t.seatPrice * BigInt(t.seatsTaken), 0n)),
    packValueDealt: s(all.filter((t) => t.status >= STATUS.DRAFTING && t.status !== STATUS.CANCELLED).reduce((a, t) => a + t.packValue, 0n)),
    privatePaymentsRelayed: store.counters.payments ?? 0,
    relaysIssued: store.counters.relaysIssued ?? 0,
    welcomes: store.counters.welcomes ?? 0,
    feesCollected: await feesCollected(),
    feeVault: ox.feeVault.toBase58(),
    vrfRequests: filled.length,
    picks: sum((t) => t.picksMade),
    autoPicks: sum((t) => t.autoPicks),
    cardsDelivered: sum((t) => t.delivered),
    present: store.present(),
    latencyMs: {
      pick: store.median("pickMs"),
      autoPick: store.median("autoPickMs"),
      takeSeat: store.median("takeSeatMs"),
      depositConfirm: store.median("depositConfirmMs"),
      depositArrive: store.median("depositArriveMs"),
      deal: store.median("dealMs"),
      deliver: store.median("deliverMs"),
      rip: store.median("ripMs"),
    },
  };
}

function leaderboard() {
  interface Row {
    player: string;
    name: string | null;
    regular: boolean;
    nights: number;
    paid: bigint;
    haul: bigint;
    best: { value: bigint; symbol: string; tier: string; table: number } | null;
    chases: number;
    slabs: number;
  }
  const rows = new Map<string, Row>();
  for (const t of ledger.tables.values()) {
    if (t.status !== STATUS.CLOSED) continue;
    const h = hauls(t);
    t.seats.forEach((p, seat) => {
      const a = p.toBase58();
      const r = rows.get(a) ?? { player: a, name: nameOf(a), regular: !!regularOf(a), nights: 0, paid: 0n, haul: 0n, best: null, chases: 0, slabs: 0 };
      r.nights++;
      r.paid += t.seatPrice + (t.seatPrice * PLATFORM_FEE_BPS) / 10_000n;
      for (const c of h[seat]) {
        r.haul += c.value;
        if (c.tier === TIER.CHASE) r.chases++;
        if (c.sealed) r.slabs++;
        if (!r.best || c.value > r.best.value) r.best = { value: c.value, symbol: CATALOGUE[c.slot]?.symbol ?? "?", tier: TIER_NAME[c.tier], table: t.id };
      }
      rows.set(a, r);
    });
  }
  return [...rows.values()]
    .sort((a, b) => (b.haul - b.paid > a.haul - a.paid ? 1 : b.haul - b.paid < a.haul - a.paid ? -1 : 0))
    .map((r) => ({ ...r, paid: s(r.paid), haul: s(r.haul), net: s(r.haul - r.paid), best: r.best && { ...r.best, value: s(r.best.value) } }));
}

// ── plumbing ──

const clientIp = (req: IncomingMessage) => {
  // Behind a proxy the real client address is the last hop it appended.
  const fwd = req.headers["x-forwarded-for"];
  const last = (Array.isArray(fwd) ? fwd.join(",") : fwd ?? "").split(",").pop()?.trim();
  return last || req.socket.remoteAddress || "local";
};

function send(res: ServerResponse, status: number, body: unknown) {
  const data = JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v));
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(data);
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > 4096) {
        reject(new Refusal(413, "request too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(v && typeof v === "object" ? v : {});
      } catch {
        reject(new Refusal(400, "body must be JSON"));
      }
    });
    req.on("error", reject);
  });
}

async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://house");
  const p = url.pathname.replace(/\/+$/, "") || "/";
  const m = req.method ?? "GET";

  if (m === "GET" && p === "/api/health") {
    return send(res, 200, { ok: true, ready: ledger.ready, uptimeS: Math.round((Date.now() - started) / 1000), slot: ledger.slot, present: store.present(), listeners: store.listeners, houseSol: Number.isFinite(houseSolNow()) ? houseSolNow() : null });
  }
  if (m === "GET" && p === "/api/deployment") {
    return send(res, 200, {
      network: deployment.network,
      programId: deployment.programId,
      houseAuthority: house.publicKey.toBase58(),
      house: deployment.house,
      pool: ox.poolAddress().toBase58(),
      feeVault: deployment.feeVault,
      feeVaultOwner: deployment.feeVaultOwner,
      usdcMint: deployment.usdcMint,
      catalogue: CATALOGUE.map((c, i) => ({ slot: i, symbol: c.symbol, name: c.name, decimals: c.decimals, kind: c.kind, mint: deployment.mints[i], feed: ox.feeds[i].toBase58() })),
      validator: net.teeValidator.toBase58(),
      baseRpc: net.baseRpc,
      teeRpc: net.teeRpc,
      lookupTable: net.lookupTable.toBase58(),
      seatPrice: s(config.seatPrice),
      platformFeeBps: Number(PLATFORM_FEE_BPS),
      rtpBps: config.rtpBps,
      pickSlots: config.pickSlots,
      seats: SEATS,
      cards: CARDS,
      regulars: regulars.map((r) => ({ name: r.name, style: r.style, address: r.address, nightsOnly: r.eighth })),
    });
  }
  if (m === "GET" && p === "/api/tables") return send(res, 200, lobby());
  const one = /^\/api\/tables\/(\d+)$/.exec(p);
  if (m === "GET" && one) {
    const id = Number(one[1]);
    const t = ledger.tables.get(id);
    if (!t) return send(res, 404, { error: "no such table" });
    return send(res, 200, { table: tableJson(t), events: store.events.filter((e) => e.table === id) });
  }
  if (m === "GET" && p === "/api/stats") return send(res, 200, await stats());
  if (m === "GET" && p === "/api/leaderboard") return send(res, 200, leaderboard());
  if (m === "GET" && p === "/api/events") {
    const since = Number(url.searchParams.get("since") ?? req.headers["last-event-id"] ?? 0) || 0;
    if (url.searchParams.get("format") === "json") {
      const table = url.searchParams.get("table");
      const list = store.events.filter((e) => e.id > since && (table === null || e.table === Number(table)));
      return send(res, 200, list.slice(-200));
    }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
    res.write("retry: 2000\n\n");
    store.subscribe(res, since || (store.events.length ? store.events[Math.max(0, store.events.length - 50)].id - 1 : 0));
    return;
  }
  if (m === "POST" && p === "/api/presence") {
    const body = await readBody(req);
    const player = String(body.player ?? "").slice(0, 64);
    if (!player) throw new Refusal(400, "player required");
    store.presence.set(player, Date.now());
    return send(res, 200, { ok: true, present: store.present() });
  }
  if (m === "POST" && p === "/api/welcome") {
    const body = await readBody(req);
    const player = parsePlayer(body.player);
    return send(res, 200, await welcome(player, { ip: clientIp(req) }));
  }
  if (m === "POST" && p === "/api/relay/seat") {
    const body = await readBody(req);
    const player = parsePlayer(body.player);
    return send(res, 200, await relaySeat(player, Number(body.tableId), clientIp(req)));
  }
  if (m === "POST" && p === "/api/relay/withdraw") {
    const body = await readBody(req);
    return send(res, 200, await relayWithdraw(parsePlayer(body.player), body.mint, body.amount));
  }
  return send(res, 404, { error: "not found" });
}

export function startApi() {
  const server = http.createServer((req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
    res.setHeader("access-control-allow-headers", "content-type, last-event-id");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    route(req, res).catch((e) => {
      if (res.headersSent) return res.end();
      if (e instanceof Refusal) return send(res, e.status, { error: e.message, ...e.extra });
      send(res, 502, { error: String((e as Error)?.message ?? e).slice(0, 200) });
    });
  });
  server.keepAliveTimeout = 65_000;
  server.listen(config.port);
  setInterval(() => store.heartbeat(), 15_000).unref();
  return server;
}
