/**
 * The landing's hero object: one drafted night, replayed as the pack's dollars.
 * One dot is $0.10 of a real token. The pack rips into a disc of face-up cards around six
 * identical slabs; pick by pick in snake order each card's dots pour into its picker's pile,
 * a slab fills before it pours, and the Chase holds a mint outline for a beat.
 */
import { oddsText, slabView, type Night, type NightPick, type Tier } from "./night";

export interface ReplayEls {
  root: HTMLElement;
  nav: HTMLElement;
  copy: HTMLElement;
  band: HTMLElement;
  frame: HTMLElement;
  canvas: HTMLCanvasElement;
  tip: HTMLElement;
  replay: HTMLButtonElement;
  caps: { tbl: HTMLElement; seated: HTMLElement; odds: HTMLElement; pk1: HTMLElement; pk2: HTMLElement };
  ticks: HTMLElement[];
}

// token identity on oxblood (tokens.css --tok-*), the mint accent, and the ink scale as rgb triplets
const TOKC: Record<string, string> = {
  SOL: "#b2a6ec",
  BTC: "#ebb171",
  ETH: "#b0bedc",
  BONK: "#e4d590",
  WIF: "#c09c84",
  JUP: "#68ae9e",
  JTO: "#7ba8dc",
  PYTH: "#cb95ce",
  RAY: "#90d0e2",
  POPCAT: "#e69686",
};
const ACC = "#9ff2c8";
const ACC_RGB = "159,242,200";
const INK = "246,236,228";
const INK2 = "231,214,204";
const MUT = "201,169,163";
const CHIP_BG = "rgba(58,16,24,.97)";

const GA = Math.PI * (3 - Math.sqrt(5));
const VR = 4.6;
const VM = 0.8;
const VPOS: [number, number][] = [
  [160, 0.7],
  [235, 0.52],
  [335, 0.72],
  [20, 0.42],
  [95, 0.62],
  [175, 0.18],
];

interface Card {
  i: number;
  pos: number;
  token: string;
  amountText: string;
  usd: number;
  tier: Tier;
  slab: number | null;
  n: number;
  cents: number;
  col: string;
  dots: Dot[];
  cx: number;
  cy: number;
  devR: number;
}
interface Dot {
  c: Card;
  x: number;
  y: number;
  k: number;
  seat: number;
  slot: number;
  t0: number;
  dur: number;
  jx: number;
  jy: number;
  ph: number;
  w: number;
  rd: number;
}
interface Geo {
  mob: boolean;
  vw: number;
  bH: number;
  W: number;
  x0: number;
  c: number;
  ch: number;
  R: number;
  cx: number;
  cy: number;
  rd: number;
  seatXY: (i: number) => { x: number; y: number };
  labY: (i: number) => number;
  slot: (i: number) => number;
  chipMaxY?: number;
  snake?: { y0: number; gap: number; xa: number; xb: number; turn: number; run: number; total: number };
}
interface Cap {
  tbl: string;
  seated: string;
  odds: string;
  pk1: string;
  pk2: string;
  ticks: number;
}
interface State {
  seated: number;
  joinT: (number | null)[];
  ripT: number | null;
  orderT: number | null;
  pick: NightPick | null;
  marker: { from: number; to: number; t: number } | null;
  devT: Record<number, number>;
  revT: Record<number, number>;
  streamT: Record<number, number>;
  streams: { c: Card; seat: number; t: number; end: number }[];
  heapN: number[];
  heapC: number[];
  show: { a: number; b: number; t: number }[];
  got: Card[][];
  sealT: number | null;
  fadeT: number | null;
  chaseT: number | null;
  cap: Cap;
}
type Hover = { type: "heap" | "void" | "card"; id: number } | null;

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const eOut = (t: number) => 1 - Math.pow(1 - t, 3);
const eExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const eIO = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const money = (c: number) => "$" + (c / 100).toFixed(2);
const signed = (c: number) => (c >= 0 ? "+" : "\u2212") + "$" + (Math.abs(c) / 100).toFixed(2);
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

function hil(n: number, x: number, y: number) {
  let d = 0;
  for (let s = n >> 1; s > 0; s >>= 1) {
    const rx = (x & s) > 0 ? 1 : 0;
    const ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) {
        x = n - 1 - x;
        y = n - 1 - y;
      }
      const t = x;
      x = y;
      y = t;
    }
  }
  return d;
}

export function startReplay(els: ReplayEls, D: Night): { destroy: () => void } {
  const { root: hero, nav, copy, band, frame, canvas: cv, tip } = els;
  const ctx = cv.getContext("2d")!;
  const css = getComputedStyle(document.documentElement);
  const FS = css.getPropertyValue("--font-sans").trim() || "Inter, sans-serif";
  const FM = css.getPropertyValue("--font-mono").trim() || "ui-monospace, monospace";
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const seatCents = Math.round(D.seatUsd * 100);

  let seed = 117 + (D.id ?? 0);
  const rnd = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  /* ---------- data ---------- */
  const cards: Card[] = D.pack.map((c, i) => ({
    ...c,
    i,
    n: Math.max(1, Math.round(c.usd * 10 + 1e-6)),
    cents: Math.round(c.usd * 100),
    col: c.tier === "Chase" ? ACC : TOKC[c.token] ?? `rgb(${MUT})`,
    dots: [],
    cx: 0,
    cy: 0,
    devR: 0,
  }));
  const players = D.seatOrder.map((h, si) => ({ handle: h, seat: si + 1, join: D.joinOrder.findIndex((j) => j.seat === si + 1) }));
  const bySeat = (s: number) => players[s - 1];
  const picks = D.picks;
  const chaseSeat = picks.find((p) => p.tier === "Chase")?.seat ?? -1;

  /* ---------- disc layout (unit space, c = 1) ---------- */
  const mkDot = (c: Card, x: number, y: number): Dot => ({ c, x, y, k: 0, seat: -1, slot: 0, t0: 1e9, dur: 0.6, jx: rnd() * 2 - 1, jy: rnd() * 2 - 1, ph: rnd() * 6.283, w: 0.6 + rnd() * 0.8, rd: rnd() });
  const faceUp = cards.filter((c) => !c.slab);
  const slabCards = cards.filter((c) => c.slab).sort((a, b) => a.slab! - b.slab!);
  const F = faceUp.reduce((s, c) => s + c.n, 0);
  const Rest = Math.sqrt(F + 6 * (VR + VM) * (VR + VM));
  const voids = VPOS.map(([a, f], i) => ({ slab: i + 1, x: Math.cos((a * Math.PI) / 180) * f * Rest, y: Math.sin((a * Math.PI) / 180) * f * Rest }));
  const pts: { x: number; y: number; h: number }[] = [];
  let kk = 0;
  while (pts.length < F) {
    const r = Math.sqrt(kk + 0.5);
    const th = kk * GA;
    const x = r * Math.cos(th);
    const y = r * Math.sin(th);
    kk++;
    if (voids.some((v) => Math.hypot(x - v.x, y - v.y) < VR + VM)) continue;
    pts.push({ x, y, h: 0 });
  }
  const RU = Math.sqrt(kk) + 0.4;
  pts.forEach((p) => {
    const gx = Math.min(255, Math.floor(((p.x + RU) / (2 * RU)) * 256));
    const gy = Math.min(255, Math.floor(((p.y + RU) / (2 * RU)) * 256));
    p.h = hil(256, gx, gy);
  });
  pts.sort((a, b) => a.h - b.h);
  const dots: Dot[] = [];
  let off = 0;
  faceUp.forEach((c) => {
    const run = pts.slice(off, off + c.n);
    off += c.n;
    const cx = run.reduce((s, p) => s + p.x, 0) / run.length;
    const cy = run.reduce((s, p) => s + p.y, 0) / run.length;
    c.cx = cx;
    c.cy = cy;
    run.forEach((p) => {
      const d = mkDot(c, p.x + (cx - p.x) * 0.16, p.y + (cy - p.y) * 0.16);
      dots.push(d);
      c.dots.push(d);
    });
  });
  slabCards.forEach((c) => {
    const v = voids[c.slab! - 1];
    c.cx = v.x;
    c.cy = v.y;
    const cd = 0.74;
    const a0 = rnd() * 6.28;
    for (let k = 0; k < c.n; k++) {
      const r = cd * Math.sqrt(k + 0.5);
      const th = a0 + k * GA;
      const d = mkDot(c, v.x + r * Math.cos(th), v.y + r * Math.sin(th));
      d.k = k;
      dots.push(d);
      c.dots.push(d);
    }
    c.devR = cd * Math.sqrt(c.n) + 0.6;
  });

  /* ---------- timeline ---------- */
  const EV: { t: number; fn: (t: number) => void }[] = [];
  const at = (t: number, fn: (t: number) => void) => EV.push({ t, fn });
  const oddsHTML = (txt: string, pct: number | null) => esc(txt) + (pct != null ? ` · <span class="m">${pct}%</span>` : "");
  const cardTxt = (c: Card) => `${esc(c.amountText)} ${esc(c.token)} · $${c.usd.toFixed(2)}`;
  const ripView = slabView(D.pack, new Set());
  let S!: State;
  const resetState = () => {
    S = {
      seated: 0,
      joinT: Array(8).fill(null),
      ripT: null,
      orderT: null,
      pick: null,
      marker: null,
      devT: {},
      revT: {},
      streamT: {},
      streams: [],
      heapN: Array(9).fill(0),
      heapC: Array(9).fill(0),
      show: Array.from({ length: 9 }, () => ({ a: 0, b: 0, t: -9 })),
      got: Array.from({ length: 9 }, () => []),
      sealT: null,
      fadeT: null,
      chaseT: null,
      cap: { tbl: esc(D.title), seated: "0 of 8", odds: "Rips when the 8th seat sells", pk1: "\u00a0", pk2: "\u00a0", ticks: 0 },
    };
    dots.forEach((d) => {
      d.seat = -1;
      d.t0 = 1e9;
    });
  };

  D.joinOrder.forEach((j, i) =>
    at(0.6 + i * 0.5, (t) => {
      S.joinT[i] = t;
      S.seated = i + 1;
      S.cap.seated = `${i + 1} of 8`;
      S.cap.ticks = i + 1;
      S.cap.pk1 = `${esc(j.handle)} took a seat`;
      S.cap.pk2 = "private payment · fee to vault";
    }),
  );
  at(4.6, (t) => {
    S.ripT = t;
    S.cap.odds = oddsHTML(oddsText(ripView), ripView.pct);
    S.cap.pk1 = "pack drawn by VRF";
    S.cap.pk2 = "24 cards · 6 sealed as slabs";
  });
  at(5.8, (t) => {
    S.orderT = t;
    S.cap.pk1 = "seat order drawn by VRF";
    S.cap.pk2 = "snake: 1→8, 8→1, 1→8";
  });

  let G: Geo | null = null;
  const heapPos = (s: number) => G!.seatXY(s - 1);
  const discPt = (d: Dot) => ({ x: G!.cx + d.x * G!.c, y: G!.cy + d.y * G!.c });

  const secsTxt = (p: NightPick) => (p.secsUsed != null ? ` · ${p.secsUsed.toFixed(1)} s` : "");
  function startPick(p: NightPick, c: Card, t: number) {
    S.pick = p;
    const prevL = S.marker ? S.marker.to : 0;
    S.marker = { from: prevL, to: p.n - 1, t };
    const turn = p.turn ? " · at the turn" : "";
    S.cap.pk1 = `pick <span class="m">${p.n}</span> of 24 · ${esc(p.handle)}, seat <span class="m">${p.seat}</span>${turn}`;
    if (p.fromSlab) {
      S.devT[p.fromSlab] = t;
      S.cap.pk2 = `opens Slab ${p.fromSlab}${secsTxt(p)}`;
    } else if (p.auto) S.cap.pk2 = `clock ran out · referee picks ${cardTxt(c)}`;
    else if (p.lastCard) S.cap.pk2 = `last card → ${cardTxt(c)}`;
    else S.cap.pk2 = `${cardTxt(c)}${secsTxt(p)}`;
  }
  function reveal(p: NightPick, c: Card, t: number) {
    S.revT[p.fromSlab!] = t;
    const tier = p.tier === "Chase" ? ' · <span class="chase">Chase</span>' : p.tier === "Rare" ? " · Rare" : "";
    S.cap.pk2 = `Slab ${p.fromSlab} → ${cardTxt(c)}${tier}`;
    S.cap.odds = oddsHTML(p.oddsAfter, p.oddsPctAfter);
    if (p.tier === "Chase") S.chaseT = t;
  }
  function stream(p: NightPick, c: Card, t: number, sdur: number, stag: number) {
    const s = p.seat;
    S.streamT[c.i] = t;
    S.streams.push({ c, seat: s, t, end: t + stag + sdur });
    const hp = G ? heapPos(s) : { x: 0, y: 0 };
    const ord = c.dots.slice().sort((a, b) => {
      if (!G) return 0;
      const pa = discPt(a);
      const pb = discPt(b);
      return Math.hypot(pa.x - hp.x, pa.y - hp.y) - Math.hypot(pb.x - hp.x, pb.y - hp.y);
    });
    ord.forEach((d, r) => {
      d.seat = s;
      d.slot = S.heapN[s]++;
      d.t0 = t + stag * (r / ord.length) + d.rd * 0.05;
      d.dur = sdur;
    });
  }
  function landed(p: NightPick, c: Card, t: number) {
    const s = p.seat;
    const prev = S.heapC[s];
    S.heapC[s] += c.cents;
    S.got[s].push(c);
    S.show[s] = { a: prev, b: S.heapC[s], t };
    if (!p.fromSlab) S.cap.odds = oddsHTML(p.oddsAfter, p.oddsPctAfter);
  }

  let tp = 6.8;
  const pickTimes: { n: number; t0: number; st: number; land: number; rev: number }[] = [];
  picks.forEach((p) => {
    const c = cards[p.pos - 1];
    const slab = !!p.fromSlab;
    const chase = p.tier === "Chase";
    let dev = 0;
    let hold = 0;
    let sdur = 0.62;
    let stag = 0.26;
    let next: number;
    if (chase) {
      dev = 0.6;
      hold = 1.45;
      sdur = 0.95;
      stag = 0.62;
    } else if (slab) {
      dev = 0.4;
      hold = p.round === 1 ? 0.38 : 0.22;
    }
    const t0 = tp;
    const st = tp + dev + hold;
    const land = st + stag + sdur;
    pickTimes.push({ n: p.n, t0, st, land, rev: tp + dev });
    at(t0, (t) => startPick(p, c, t));
    if (slab) at(t0 + dev, (t) => reveal(p, c, t));
    at(st, (t) => stream(p, c, t, sdur, stag));
    at(land, (t) => landed(p, c, t));
    if (chase) next = land + 0.4;
    else if (slab) next = t0 + dev + hold + 0.45;
    else if (p.auto) next = t0 + 0.9;
    else next = t0 + (p.round === 1 ? 0.7 : 0.55);
    if (p.n === 8) next += 0.3; // the turn: seat 8 picks again
    tp = next;
  });
  const T_SEAL = pickTimes[23].land + 0.3;
  const T_FADE = Math.max(31.4, T_SEAL + 2.6);
  const LOOP = T_FADE + 1.6;
  at(T_SEAL, (t) => {
    S.sealT = t;
    S.cap.odds = "All slabs open";
    S.cap.pk1 = `24 of 24 picked · pack <span class="m">$${D.packUsd.toFixed(2)}</span>`;
    S.cap.pk2 = "8 hauls, each one owned";
  });
  at(T_FADE, (t) => {
    S.fadeT = t;
  });
  EV.sort((a, b) => a.t - b.t);
  const chaseIdx = picks.findIndex((p) => p.tier === "Chase");
  const T_FREEZE = chaseIdx >= 0 ? pickTimes[chaseIdx].rev + 1.0 : T_SEAL + 1;

  /* ---------- geometry ---------- */
  let DPR = 1;
  let frozen = false;
  let frozenT = 0;
  let playOnce = false;
  let loopStart = performance.now() - 3700;
  const curT = () => (frozen ? frozenT : (performance.now() - loopStart) / 1000);
  let hover: Hover = null;
  let chipOn = false;

  function layout() {
    const vw = document.documentElement.clientWidth;
    const vh = innerHeight;
    const mob = vw < 720;
    const navB = nav.getBoundingClientRect().bottom + scrollY;
    const ch = copy.offsetHeight;
    const hTop = hero.getBoundingClientRect().top + scrollY;
    const top = Math.max(navB + (mob ? 56 : 96), vh * (mob ? 0.385 : 0.395) - ch / 2);
    copy.style.top = top - hTop + "px";
    const bTop = top + ch + (mob ? 24 : 34);
    let bH = vh - bTop - (mob ? 6 : 10);
    bH = Math.max(bH, mob ? 310 : 220);
    hero.style.height = Math.max(vh, bTop + bH + 8) - hTop + "px";
    band.style.top = bTop - hTop + "px";
    band.style.height = bH + "px";
    const W = Math.min(1280, vw - (mob ? 28 : 96));
    const x0 = (vw - W) / 2;
    frame.style.width = W + "px";
    DPR = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(vw * DPR);
    cv.height = Math.round(bH * DPR);
    const HRt = Math.sqrt(508);
    let g: Geo;
    if (!mob) {
      // the disc in the middle, four seat piles either side, labels and the snake path along the foot
      const FOOT = 58;
      const avail = bH - FOOT - 10;
      const c = Math.max(2, Math.min(avail / 2 / RU, 5.2));
      const R = RU * c;
      const gapD = 34;
      const side = (W - 2 * R - 2 * gapD) / 2;
      const slotW = side / 4;
      const ch_ = Math.min(c * 0.6, (slotW / 2 - 6) / HRt);
      const HR = ch_ * HRt;
      const cy = 4 + avail / 2;
      const heapY = Math.max(cy, bH - FOOT - HR - 6);
      const xs = (i: number) => (i < 4 ? x0 + slotW * (i + 0.5) : vw / 2 + R + gapD + slotW * (i - 4 + 0.5));
      g = { mob, vw, bH, W, x0, c, ch: ch_, R, cx: vw / 2, cy, rd: clamp(0.34 * c, 1, 1.7), seatXY: (i) => ({ x: xs(i), y: heapY }), labY: () => heapY + HR + 10, slot: xs, chipMaxY: heapY - HR - 8 };
      const y0 = heapY + HR + 10 + 37;
      const gap = 5;
      const xa = xs(0);
      const xb = xs(7);
      const turn = (Math.PI * gap) / 2;
      const run = xb - xa;
      g.snake = { y0, gap, xa, xb, turn, run, total: 3 * run + 2 * turn };
    } else {
      const FT = 42;
      const km = 0.5;
      const H1 = km * Math.sqrt(224);
      const H2 = km * HRt;
      let c = (bH - 2 - 12 - 8 - FT - 6 - 8 - FT - 2) / (2 * RU + 2 * H1 + 2 * H2);
      c = Math.max(1.5, Math.min(c, (W / 4 - 10) / (2 * H2), 3));
      const ch_ = km * c;
      const R = RU * c;
      const r1 = 2 + 2 * R + 12 + H1 * c;
      const l1 = r1 + H1 * c + 8;
      const r2 = l1 + FT + 6 + H2 * c;
      const l2 = r2 + H2 * c + 8;
      const xs = (i: number) => x0 + (W * ((i % 4) + 0.5)) / 4;
      g = { mob, vw, bH, W, x0, c, ch: ch_, R, cx: vw / 2, cy: 2 + R, rd: clamp(0.4 * c, 0.8, 1.2), seatXY: (i) => ({ x: xs(i), y: i < 4 ? r1 : r2 }), labY: (i) => (i < 4 ? l1 : l2), slot: xs };
    }
    G = g;
    if (!RM || frozen) draw(curT());
  }

  function snakeXY(L: number) {
    const s = G!.snake!;
    L = clamp(L, 0, s.total);
    if (L <= s.run) return { x: s.xa + L, y: s.y0 };
    L -= s.run;
    if (L <= s.turn) {
      const a = -Math.PI / 2 + (L / s.turn) * Math.PI;
      return { x: s.xb + (Math.cos(a) * s.gap) / 2, y: s.y0 + s.gap / 2 + (Math.sin(a) * s.gap) / 2 };
    }
    L -= s.turn;
    if (L <= s.run) return { x: s.xb - L, y: s.y0 + s.gap };
    L -= s.run;
    if (L <= s.turn) {
      const a = -Math.PI / 2 - (L / s.turn) * Math.PI;
      return { x: s.xa + (Math.cos(a) * s.gap) / 2, y: s.y0 + s.gap * 1.5 + (Math.sin(a) * s.gap) / 2 };
    }
    L -= s.turn;
    return { x: s.xa + L, y: s.y0 + 2 * s.gap };
  }
  function pickL(n: number) {
    const p = picks[n];
    const s = G!.snake!;
    const x = G!.slot(p.seat - 1);
    if (p.round === 1) return x - s.xa;
    if (p.round === 2) return s.run + s.turn + (s.xb - x);
    return 2 * s.run + 2 * s.turn + (x - s.xa);
  }
  function strokeSnake(L0: number, L1: number, style: string) {
    if (L1 <= L0) return;
    ctx.strokeStyle = style;
    ctx.lineWidth = 1;
    ctx.beginPath();
    let p = snakeXY(L0);
    ctx.moveTo(p.x, p.y);
    for (let L = L0 + 3; L < L1; L += 3) {
      p = snakeXY(L);
      ctx.lineTo(p.x, p.y);
    }
    p = snakeXY(L1);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  /* ---------- render ---------- */
  function draw(t: number) {
    const g = G;
    if (!g) return;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, g.vw, g.bH);
    chipOn = false;
    const A = S.fadeT != null ? 1 - clamp((t - S.fadeT) / 1.2) : 1;
    if (A <= 0) return;
    const drift = frozen ? 0 : 1;
    const R = g.R;

    // the pack's outline: before the rip, and again once the seal opens
    const preA = S.ripT == null ? clamp(t / 0.5) : 1 - clamp((t - S.ripT) / 0.45);
    const postA = S.sealT != null ? clamp((t - S.sealT) / 0.6) : 0;
    const oA = Math.max(preA, postA, S.ripT != null ? 0.55 : 0) * A;
    if (oA > 0.01) {
      ctx.strokeStyle = `rgba(${INK},${0.18 * oA})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(g.cx, g.cy, R, 0, Math.PI * 2);
      ctx.stroke();
      if (preA > 0) {
        for (let i = 0; i < 8; i++) {
          const on = S.joinT[i] != null ? clamp((t - S.joinT[i]!) / 0.3) : 0;
          const a = -Math.PI / 2 + (i * Math.PI) / 4;
          const L = g.mob ? 4 : 6;
          ctx.strokeStyle = `rgba(${INK},${(0.2 + 0.62 * on) * preA * A})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(g.cx + Math.cos(a) * (R + 3), g.cy + Math.sin(a) * (R + 3));
          ctx.lineTo(g.cx + Math.cos(a) * (R + 3 + L), g.cy + Math.sin(a) * (R + 3 + L));
          ctx.stroke();
        }
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = `rgba(${INK},${0.86 * preA * A})`;
        ctx.font = `400 ${g.mob ? 17 : Math.round(R * 0.2)}px ${FM}`;
        ctx.fillText(`${S.seated} of 8`, g.cx, g.cy - (g.mob ? 8 : R * 0.1));
        ctx.fillStyle = `rgba(${MUT},${preA * A})`;
        ctx.font = `400 ${g.mob ? 10.5 : 12}px ${FS}`;
        ctx.fillText("rips when the 8th seat sells", g.cx, g.cy + (g.mob ? 12 : R * 0.14));
      }
      if (postA > 0) {
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = `rgba(${INK},${0.95 * postA * A})`;
        ctx.font = `500 ${g.mob ? 12.5 : 14}px ${FS}`;
        ctx.fillText("Seal open", g.cx, g.cy - 9);
        ctx.fillStyle = `rgba(${MUT},${postA * A})`;
        ctx.font = `400 ${g.mob ? 10.5 : 12.5}px ${FS}`;
        ctx.fillText("every pick verifiable", g.cx, g.cy + 10);
      }
    }
    // the rip: one short pulse
    if (S.ripT != null && t - S.ripT < 0.5) {
      const q = clamp((t - S.ripT) / 0.5);
      ctx.strokeStyle = `rgba(${INK},${0.55 * (1 - q) * A})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(g.cx, g.cy, R * (1 + 0.1 * eOut(q)), 0, Math.PI * 2);
      ctx.stroke();
    }

    // while a slab fills, the rest of the pack steps back
    let focus = 0;
    let focusCard = -1;
    if (S.pick && S.pick.fromSlab) {
      const dt = S.devT[S.pick.fromSlab];
      const c = cards[S.pick.pos - 1];
      if (dt != null) {
        const st = S.streamT[c.i];
        const endF = st != null ? st + 0.35 : 1e9;
        focus = clamp((t - dt) / 0.3) * (1 - clamp((t - endF) / 0.4));
        focusCard = c.i;
      }
    }

    // the six slabs: identical hatched circles until one is taken
    if (S.ripT != null) {
      const vA = clamp((t - S.ripT - 0.25) / 0.5);
      voids.forEach((v) => {
        const dt = S.devT[v.slab];
        const gone = dt != null ? clamp((t - dt) / 0.3) : 0;
        const a = vA * (1 - gone) * A * (1 - 0.6 * focus * (focusCard >= 0 && cards[focusCard].slab !== v.slab ? 1 : 0));
        if (a <= 0.01) return;
        const x = g.cx + v.x * g.c;
        const y = g.cy + v.y * g.c;
        const r = (VR - 0.4) * g.c;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = `rgba(58,16,24,${0.6 * a})`;
        ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
        ctx.strokeStyle = `rgba(${INK},${0.26 * a})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let k = -r * 2; k <= r * 2; k += 5) {
          ctx.moveTo(x + k - r, y + r);
          ctx.lineTo(x + k + r, y - r);
        }
        ctx.stroke();
        ctx.restore();
        ctx.strokeStyle = `rgba(${INK},${0.38 * a})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        if (hover && hover.type === "void" && hover.id === v.slab) {
          ctx.strokeStyle = `rgba(${INK},${0.6 * a})`;
          ctx.beginPath();
          ctx.arc(x, y, r + 3, 0, Math.PI * 2);
          ctx.stroke();
        }
      });
    }

    // a hairline from the card to its picker while its dollars pour
    S.streams.forEach((s) => {
      const a = clamp((t - s.t) / 0.2) * (1 - clamp((t - s.end) / 0.45)) * A;
      if (a <= 0.01) return;
      const p0 = { x: g.cx + s.c.cx * g.c, y: g.cy + s.c.cy * g.c };
      const p2 = heapPos(s.seat);
      const p1 = { x: p0.x + (p2.x - p0.x) * 0.86, y: p0.y + (p2.y - p0.y) * 0.12 };
      ctx.strokeStyle = s.c.tier === "Chase" ? `rgba(${ACC_RGB},${0.55 * a})` : `rgba(${INK},${0.22 * a})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
      ctx.stroke();
    });

    // the dots
    const hs = hover && hover.type === "heap" ? hover.id : -1;
    const hc = hover && hover.type === "card" ? hover.id : -1;
    let lastCol = "";
    for (let i = 0; i < dots.length; i++) {
      const d = dots[i];
      const c = d.c;
      let x: number;
      let y: number;
      let a = 1;
      if (!c.slab) {
        if (S.ripT == null || t < S.ripT) continue;
        const rr = Math.hypot(d.x, d.y) / RU;
        const q = eExpo(clamp((t - S.ripT - rr * 0.32) / 0.8));
        x = g.cx + lerp(d.jx * 1.5, d.x, q) * g.c;
        y = g.cy + lerp(d.jy * 1.5, d.y, q) * g.c;
        a = clamp(q * 3);
      } else {
        const dt = S.devT[c.slab];
        if (dt == null) continue;
        const lt = t - dt - 0.55 * (d.k / c.n) * (c.tier === "Chase" ? 1 : 0.7);
        if (lt < 0) continue;
        const q = eOut(clamp(lt / 0.32));
        const v = voids[c.slab - 1];
        x = g.cx + lerp(v.x, d.x, q) * g.c;
        y = g.cy + lerp(v.y, d.y, q) * g.c;
        a = clamp(lt / 0.12);
      }
      const dw = drift * g.c * 0.22;
      x += Math.sin(t * d.w + d.ph) * dw;
      y += Math.cos(t * d.w * 0.8 + d.ph) * dw;
      if (focus > 0 && c.i !== focusCard && (d.seat < 0 || t < d.t0)) a *= 1 - 0.5 * focus;
      if (hc >= 0 && c.i !== hc && (d.seat < 0 || t < d.t0)) a *= 0.4;
      if (d.seat >= 0 && t >= d.t0) {
        const hp = heapPos(d.seat);
        const r = g.ch * Math.sqrt(d.slot + 0.5);
        const th = d.slot * GA;
        let ex = hp.x + r * Math.cos(th) + d.jx * g.ch * 0.42;
        let ey = hp.y + r * Math.sin(th) + d.jy * g.ch * 0.42;
        ex += Math.sin(t * d.w * 0.6 + d.ph) * drift * 0.35;
        ey += Math.cos(t * d.w * 0.5 + d.ph) * drift * 0.35;
        const q = clamp((t - d.t0) / d.dur);
        if (q < 1) {
          const e = eIO(q);
          const dist = Math.hypot(ex - x, ey - y);
          const p1x = x + (ex - x) * 0.86 + d.jx * dist * 0.035;
          const p1y = y + (ey - y) * 0.12 + d.jy * dist * 0.04;
          const u = 1 - e;
          x = u * u * x + 2 * u * e * p1x + e * e * ex;
          y = u * u * y + 2 * u * e * p1y + e * e * ey;
          a = Math.max(a, 0.9);
        } else {
          x = ex;
          y = ey;
          a = 1;
        }
        if (hs >= 0 && d.seat !== hs) a *= 0.32;
      } else if (hs >= 0) a *= 0.5;
      a *= A * (c.tier === "Chase" ? 1 : 0.9);
      if (a <= 0.01) continue;
      if (c.col !== lastCol) {
        ctx.fillStyle = c.col;
        lastCol = c.col;
      }
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(x, y, c.tier === "Chase" ? g.rd * 1.1 : g.rd, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // the Chase: a 1px mint outline holds for a beat after the flip
    if (S.chaseT != null) {
      const c = cards.find((k) => k.tier === "Chase")!;
      const st = S.streamT[c.i];
      const a = clamp((t - S.chaseT - 0.35) / 0.25) * (1 - clamp((t - Math.min(S.chaseT + 1.6, st != null ? st : 1e9)) / 0.3)) * A;
      if (a > 0.01) {
        ctx.strokeStyle = `rgba(${ACC_RGB},${0.9 * a})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(g.cx + c.cx * g.c, g.cy + c.cy * g.c, c.devR * g.c + 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // a pinned chip for the slab being opened
    if (S.pick && S.pick.fromSlab && S.revT[S.pick.fromSlab] != null) {
      const p = S.pick;
      const c = cards[p.pos - 1];
      const rt = S.revT[p.fromSlab!];
      const st = S.streamT[c.i];
      const a = clamp((t - rt) / 0.18) * (1 - clamp((t - (st != null ? st + 0.3 : 1e9)) / 0.3)) * A;
      if (a > 0.01) chip(c, p, a);
    }

    // seat piles: labels, running value, the snake and its marker
    for (let s = 1; s <= 8; s++) {
      const pl = bySeat(s);
      const j = pl.join;
      const jt = S.joinT[j];
      if (jt == null) continue;
      const la = clamp((t - jt) / 0.35) * A * (hs >= 0 && hs !== s ? 0.45 : 1);
      const ot = S.orderT != null ? eIO(clamp((t - S.orderT) / 0.6)) : 0;
      const from = g.seatXY(j);
      const to = g.seatXY(s - 1);
      const lx = lerp(from.x, to.x, ot);
      const ly = lerp(g.labY(j), g.labY(s - 1), ot) + (1 - clamp((t - jt) / 0.35)) * 6;
      const active = S.pick && S.pick.seat === s && S.sealT == null;
      {
        const hx = lerp(from.x, to.x, ot);
        const hy = lerp(from.y, to.y, ot) + (1 - clamp((t - jt) / 0.35)) * 6;
        const ringR = g.mob ? 7 : Math.max(9, g.ch * 4.2);
        const hr = S.heapN[s] ? g.ch * Math.sqrt(S.heapN[s]) : 0;
        const ra = la * 0.5 * (1 - clamp((hr - ringR * 0.7) / (ringR * 0.5)));
        if (ra > 0.01) {
          ctx.strokeStyle = `rgba(${INK},${0.36 * ra})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(hx, hy, ringR, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.font = `500 ${g.mob ? 11.5 : 13}px ${FS}`;
      const hw = ctx.measureText(pl.handle).width;
      if (ot > 0) {
        ctx.font = `400 ${g.mob ? 10 : 11}px ${FM}`;
        const nw = ctx.measureText(String(s)).width + 6;
        ctx.fillStyle = `rgba(${MUT},${la * ot})`;
        ctx.textAlign = "left";
        ctx.fillText(String(s), lx - (hw + nw) / 2, ly + 11);
        ctx.font = `500 ${g.mob ? 11.5 : 13}px ${FS}`;
        ctx.fillStyle = active ? `rgba(${INK},${la})` : `rgba(${INK2},${la})`;
        ctx.fillText(pl.handle, lx - (hw + nw) / 2 + nw * ot, ly + 11);
        ctx.textAlign = "center";
      } else {
        ctx.fillStyle = `rgba(${INK2},${la})`;
        ctx.fillText(pl.handle, lx, ly + 11);
      }
      // line 2: before the rip "paid privately", then the running haul
      if (S.ripT == null || t < S.ripT) {
        ctx.font = `400 ${g.mob ? 10 : 11.5}px ${FS}`;
        ctx.fillStyle = `rgba(${MUT},${la * 0.95})`;
        ctx.fillText("paid privately", lx, ly + 27);
      } else {
        ctx.font = `400 ${g.mob ? 10.5 : 12}px ${FM}`;
        const sh = S.show[s];
        const v = Math.round(lerp(sh.a, sh.b, eOut(clamp((t - sh.t) / 0.45))));
        ctx.fillStyle = `rgba(${INK},${la * (v > 0 ? 0.95 : 0.5)})`;
        ctx.fillText(money(v), lx, ly + 27);
        if (S.sealT != null) {
          const sa = clamp((t - S.sealT - 0.3) / 0.5) * la;
          const vs = S.heapC[s] - seatCents;
          ctx.fillStyle = s === chaseSeat ? `rgba(${ACC_RGB},${sa})` : vs >= 0 ? `rgba(${INK},${sa * 0.92})` : `rgba(${MUT},${sa})`;
          ctx.fillText(signed(vs) + (g.mob ? "" : ` vs $${D.seatUsd.toFixed(0)}`), lx, ly + (g.mob ? 39 : 44));
        }
      }
    }
    if (S.orderT != null && t >= S.orderT) {
      const sa = clamp((t - S.orderT - 0.15) / 0.9);
      const sealOut = S.sealT != null ? 1 - clamp((t - S.sealT) / 0.4) : 1;
      let mL = 0;
      const mOn = S.marker != null;
      if (mOn) {
        const m = S.marker!;
        const q = eIO(clamp((t - m.t) / 0.32));
        mL = lerp(m.from, m.to, q);
      }
      const chase = !!S.pick && S.pick.tier === "Chase";
      if (!g.mob) {
        const sn = g.snake!;
        const drawn = sn.total * eIO(sa);
        const LA = mOn ? lerp(pickL(Math.floor(mL)), pickL(Math.ceil(mL)), mL - Math.floor(mL)) : 0;
        strokeSnake(0, drawn, `rgba(${INK},${0.13 * A * sealOut})`);
        if (mOn) strokeSnake(0, Math.min(LA, drawn), `rgba(${INK},${0.42 * A * sealOut})`);
        if (mOn && sealOut > 0) {
          const mp = snakeXY(LA);
          ctx.fillStyle = chase ? ACC : `rgba(${INK},.95)`;
          ctx.globalAlpha = A * sealOut;
          ctx.beginPath();
          ctx.arc(mp.x, mp.y, 2.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      } else if (mOn && sealOut > 0) {
        const a = Math.floor(mL);
        const b = Math.ceil(mL);
        const f = mL - a;
        const pa = g.seatXY(picks[a].seat - 1);
        const pb = g.seatXY(picks[b].seat - 1);
        const la = g.labY(picks[a].seat - 1);
        const lb = g.labY(picks[b].seat - 1);
        ctx.fillStyle = chase ? ACC : `rgba(${INK},.95)`;
        ctx.globalAlpha = A * sealOut;
        ctx.beginPath();
        ctx.arc(lerp(pa.x, pb.x, f), lerp(la, lb, f) + 34, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }

  function chip(c: Card, p: NightPick, a: number) {
    const g = G!;
    const x = g.cx + c.cx * g.c;
    const y = g.cy + c.cy * g.c;
    const rr = c.devR * g.c + 6;
    const mob = g.mob;
    const tierTxt = c.tier === "Common" ? "" : c.tier;
    const L: [string, "s" | "m"][] = mob
      ? [
          [`Slab ${p.fromSlab} · ${p.handle}`, "s"],
          [`${c.amountText} ${c.token}`, "m"],
          [`$${c.usd.toFixed(2)}`, "m"],
        ]
      : [
          [`Slab ${p.fromSlab} · ${p.handle}, seat ${p.seat}`, "s"],
          [`${c.amountText} ${c.token} · $${c.usd.toFixed(2)}`, "m"],
        ];
    const fs = mob ? { s: 10.5, m: 11 } : { s: 11.5, m: 12.5 };
    const lh = mob ? 15 : 16;
    const font = (k: "s" | "m") => (k === "m" ? `400 ${fs.m}px ${FM}` : `400 ${fs.s}px ${FS}`);
    let w = 0;
    L.forEach(([txt, k]) => {
      ctx.font = font(k);
      w = Math.max(w, ctx.measureText(txt).width);
    });
    if (mob && tierTxt) {
      ctx.font = font("m");
      w = Math.max(w, ctx.measureText(L[2][0]).width + 48);
    }
    w += mob ? 16 : 20;
    const rows = L.length + (!mob && tierTxt ? 1 : 0);
    const h = 10 + rows * lh;
    const right = mob ? true : c.cx >= 0;
    let bx: number;
    let by: number;
    if (mob) {
      bx = g.x0 + g.W - w;
      by = 2;
    } else {
      bx = right ? g.cx + g.R + 22 : g.cx - g.R - 22 - w;
      bx = clamp(bx, g.x0, g.x0 + g.W - w);
      by = clamp(y - h / 2, 4, Math.max(4, (g.chipMaxY ?? 1e9) - h));
    }
    ctx.globalAlpha = a;
    const chase = c.tier === "Chase";
    ctx.strokeStyle = chase ? `rgba(${ACC_RGB},.75)` : `rgba(${INK},.36)`;
    ctx.lineWidth = 1;
    const ex = mob ? bx : right ? bx : bx + w;
    const ey = mob ? by + h : by + h / 2;
    const ang = Math.atan2(ey - y, ex - x);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.fillStyle = CHIP_BG;
    ctx.fillRect(bx, by, w, h);
    ctx.strokeStyle = chase ? `rgba(${ACC_RGB},.6)` : `rgba(${INK},.2)`;
    ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, h - 1);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    const px = bx + (mob ? 8 : 10);
    L.forEach(([txt, k], i) => {
      ctx.font = font(k);
      ctx.fillStyle = k === "s" ? `rgb(${MUT})` : `rgb(${INK})`;
      ctx.fillText(txt, px, by + 5 + lh * (i + 1) - 3);
    });
    if (tierTxt) {
      const ty = by + 5 + lh * 3 - 3;
      ctx.font = font("m");
      const tx = mob ? px + ctx.measureText(L[2][0]).width + 8 : px;
      if (chase) {
        ctx.fillStyle = ACC;
        ctx.font = `500 ${fs.s}px ${FS}`;
        ctx.fillText("Chase", tx, ty);
      } else {
        ctx.fillStyle = `rgba(${INK},.88)`;
        ctx.beginPath();
        ctx.arc(tx + 2.5, ty - 3.5, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgb(${INK2})`;
        ctx.font = `400 ${fs.s}px ${FS}`;
        ctx.fillText("Rare", tx + 9, ty);
      }
    }
    ctx.globalAlpha = 1;
    chipOn = true;
  }

  /* ---------- captions (DOM only on change) ---------- */
  const last: Partial<Cap> = {};
  function syncCaps(t: number) {
    const cap = S.cap;
    const fading = S.fadeT != null && t >= S.fadeT + 0.6;
    const vals: Cap = fading ? { ...cap, odds: `${esc(D.title)} · from the top`, pk1: "\u00a0", pk2: "\u00a0" } : cap;
    for (const k of ["tbl", "seated", "odds", "pk1", "pk2"] as const) {
      if (last[k] !== vals[k]) {
        els.caps[k].innerHTML = vals[k];
        last[k] = vals[k];
      }
    }
    if (last.ticks !== vals.ticks) {
      els.ticks.forEach((e, i) => e.classList.toggle("on", i < vals.ticks));
      last.ticks = vals.ticks;
    }
  }

  /* ---------- loop ---------- */
  let evI = 0;
  const advance = (t: number) => {
    while (evI < EV.length && EV[evI].t <= t) {
      const e = EV[evI++];
      e.fn(e.t);
    }
  };
  const restart = () => {
    resetState();
    evI = 0;
    loopStart = performance.now();
  };
  let visible = true;
  let raf = 0;
  function tick() {
    if (!frozen && visible) {
      let t = (performance.now() - loopStart) / 1000;
      if (t >= LOOP) {
        if (playOnce) {
          playOnce = false;
          freezeAt(T_FREEZE);
        } else {
          loopStart += LOOP * 1000;
          resetState();
          evI = 0;
          t -= LOOP;
        }
      }
      if (!frozen) {
        advance(t);
        draw(t);
        syncCaps(t);
        frame.classList.toggle("chipping", chipOn);
      }
    }
    raf = requestAnimationFrame(tick);
  }
  function freezeAt(T: number) {
    resetState();
    evI = 0;
    advance(T);
    frozen = true;
    frozenT = T;
    draw(T);
    syncCaps(T);
    frame.classList.toggle("chipping", chipOn);
    els.replay.hidden = false;
  }

  /* ---------- hover / tap ---------- */
  function tipHTML(h: NonNullable<Hover>) {
    if (h.type === "heap") {
      const s = h.id;
      const pl = bySeat(s);
      const got = S.got[s];
      const rows = got
        .map(
          (c) =>
            `<div class="row"><b>${esc(c.amountText)} ${esc(c.token)}</b><span class="m">$${c.usd.toFixed(2)}${c.tier === "Chase" ? ' <span class="c">Chase</span>' : c.tier === "Rare" ? ' <span class="r">Rare</span>' : ""}</span></div>`,
        )
        .join("");
      const done = got.length === 3;
      const foot = got.length
        ? `<div class="ft"><span>${done ? "haul" : "so far"}</span><span class="m">${money(S.heapC[s])}${done ? ` · ${signed(S.heapC[s] - seatCents)} vs $${D.seatUsd.toFixed(0)}` : ""}</span></div>`
        : '<div class="row"><span>no picks yet</span></div>';
      return `<div class="h">${esc(pl.handle)}<span>seat ${s}</span></div>${rows}${foot}`;
    }
    if (h.type === "void") return `<div class="h">Slab ${h.id}<span>face down</span></div><div class="row"><span>${S.cap.odds}</span></div>`;
    const c = cards[h.id];
    return `<div class="h">${esc(c.amountText)} ${esc(c.token)}<span>face up</span></div><div class="row"><span>value at the deal</span><b class="m">$${c.usd.toFixed(2)}</b></div><div class="row"><span>${c.tier}</span><span class="m">${c.n} dots</span></div>`;
  }
  function onMove(ev: PointerEvent) {
    if (!G) return;
    const r = cv.getBoundingClientRect();
    const mx = ev.clientX - r.left;
    const my = ev.clientY - r.top;
    const t = curT();
    let hit: Hover = null;
    for (let s = 1; s <= 8 && !hit; s++) {
      const pl = bySeat(s);
      if (S.joinT[pl.join] == null || S.orderT == null) continue;
      const hp = heapPos(s);
      const rad = Math.max(G.ch * Math.sqrt(S.heapN[s] + 0.5), 16) + 8;
      if (Math.hypot(mx - hp.x, my - hp.y) < rad || (Math.abs(mx - hp.x) < 42 && my > G.labY(s - 1) - 2 && my < G.labY(s - 1) + 40)) hit = { type: "heap", id: s };
    }
    if (!hit && S.ripT != null) {
      for (const v of voids) {
        if (!hit && S.devT[v.slab] == null && Math.hypot(mx - (G.cx + v.x * G.c), my - (G.cy + v.y * G.c)) < VR * G.c + 4) hit = { type: "void", id: v.slab };
      }
    }
    if (!hit && S.ripT != null && Math.hypot(mx - G.cx, my - G.cy) < G.R + 6) {
      let best = 1e9;
      let bc = -1;
      for (const d of dots) {
        if (d.c.slab || (d.seat >= 0 && t >= d.t0)) continue;
        const dd = Math.hypot(mx - (G.cx + d.x * G.c), my - (G.cy + d.y * G.c));
        if (dd < best) {
          best = dd;
          bc = d.c.i;
        }
      }
      if (best < 9) hit = { type: "card", id: bc };
    }
    hover = hit;
    if (!hit) {
      tip.classList.remove("on");
      if (frozen) draw(frozenT);
      return;
    }
    tip.innerHTML = tipHTML(hit);
    const fr = frame.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let x = ev.clientX - fr.left + 16;
    let y = ev.clientY - fr.top - th - 14;
    if (x + tw > fr.width) x = ev.clientX - fr.left - tw - 16;
    x = clamp(x, 0, Math.max(0, fr.width - tw));
    if (y < 0) y = ev.clientY - fr.top + 18;
    tip.style.left = x + "px";
    tip.style.top = y + "px";
    tip.classList.add("on");
    if (frozen) draw(frozenT);
  }
  const onLeave = () => {
    hover = null;
    tip.classList.remove("on");
    if (frozen) draw(frozenT);
  };
  const onReplay = () => {
    frozen = false;
    els.replay.hidden = true;
    playOnce = true;
    restart();
  };
  cv.addEventListener("pointermove", onMove);
  cv.addEventListener("pointerdown", onMove);
  cv.addEventListener("pointerleave", onLeave);
  els.replay.addEventListener("click", onReplay);

  /* ---------- boot ---------- */
  resetState();
  layout();
  addEventListener("resize", layout);
  let dead = false;
  const relayout = () => !dead && layout();
  if (document.fonts) {
    void document.fonts.ready.then(relayout);
    [`400 100px ${css.getPropertyValue("--font-serif").trim() || "serif"}`, `500 13px ${FS}`, `400 12px ${FS}`, `400 12px ${FM}`].forEach((f) => void document.fonts.load(f).then(relayout, () => {}));
  }
  let lastH = 0;
  const ro = new ResizeObserver(() => {
    const h = copy.offsetHeight;
    if (h !== lastH) {
      lastH = h;
      layout();
    }
  });
  ro.observe(copy);
  let pausedAt = 0;
  const io = new IntersectionObserver(([e]) => {
    const was = visible;
    visible = e.isIntersecting;
    // keep the replay's clock where it was while it is off screen
    if (!was && visible && !frozen) loopStart = performance.now() - pausedAt * 1000;
    if (was && !visible) pausedAt = curT();
  });
  io.observe(band);
  if (RM) freezeAt(T_FREEZE);
  const qs = new URLSearchParams(location.search);
  const qt = parseFloat(qs.get("t") ?? "");
  if (!isNaN(qt)) {
    if (qs.has("freeze")) freezeAt(qt);
    else loopStart = performance.now() - qt * 1000;
  }
  raf = requestAnimationFrame(tick);

  return {
    destroy() {
      dead = true;
      cancelAnimationFrame(raf);
      removeEventListener("resize", layout);
      ro.disconnect();
      io.disconnect();
      cv.removeEventListener("pointermove", onMove);
      cv.removeEventListener("pointerdown", onMove);
      cv.removeEventListener("pointerleave", onLeave);
      els.replay.removeEventListener("click", onReplay);
    },
  };
}
