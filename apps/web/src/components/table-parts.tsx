"use client";
import Link from "next/link";
import { CARDS, CATALOGUE, NONE, ROUNDS, SEATS, TIER, chaseOdds, seatForPick, type CardView, type TableView } from "@oxturn/sdk";
import type { Who } from "@/hooks/house";
import type { HouseEvent } from "@/lib/house";
import { ago, tokenAmount, usd, usdSigned, valueOf } from "@/lib/format";
import { Num, Ring, SigLink, TokenDot } from "./ui";

export const hidden = (c: CardView) => c.sealed && !c.revealed;

/** "Slab n" numbers, in table order. */
export function slabNumbers(t: TableView): Map<number, number> {
  const m = new Map<number, number>();
  let n = 0;
  t.cards.forEach((c, i) => {
    if (c.sealed) m.set(i, ++n);
  });
  return m;
}

/** Pick numbers the referee crank made, from the House's feed. */
export function refereePicks(events: HouseEvent[]): Set<number> {
  const s = new Set<number>();
  for (const e of events) if (e.kind === "pick" && e.data?.auto && typeof e.data.k === "number") s.add(e.data.k as number);
  return s;
}

/** What the table shows about its slabs: the Chase odds and the average value of an unopened slab. */
export function slabMath(t: TableView) {
  const odds = chaseOdds(t.cards);
  const opened = t.cards.filter((c) => c.sealed && c.revealed);
  const openedValue = opened.reduce((a, c) => a + c.value, 0n);
  const left = t.cards.filter((c) => hidden(c) && c.pickedBy === NONE).length;
  const avgSlab = left > 0 ? (t.slabsValue - openedValue) / BigInt(left) : 0n;
  const faces = t.cards.map((c, i) => ({ c, i })).filter(({ c }) => !hidden(c) && c.pickedBy === NONE);
  const best = faces.sort((a, b) => (b.c.value > a.c.value ? 1 : b.c.value < a.c.value ? -1 : 0))[0] ?? null;
  const chase = t.cards.find((c) => c.tier === TIER.CHASE && c.revealed) ?? null;
  return { odds, left, avgSlab, best, chase, slabFavoured: left > 0 && (!best || avgSlab > best.c.value) };
}

export function TierMark({ tier }: { tier: number }) {
  if (tier === TIER.CHASE) return <span className="tier tier-chase">Chase</span>;
  if (tier === TIER.RARE)
    return (
      <span className="tier tier-rare">
        <span className="tier-dot" aria-hidden="true" />
        Rare
      </span>
    );
  return null;
}

interface CardProps {
  c: CardView;
  index: number;
  slabNo?: number;
  price?: bigint;
  picker?: Who | null;
  referee?: boolean;
  pickable?: boolean;
  pending?: boolean;
  justOpened?: boolean;
  onTake?: () => void;
}

/** One card of the pack: a face-up token amount, or a sealed slab until someone picks it. */
export function CardTile({ c, index, slabNo, price, picker, referee, pickable, pending, justOpened, onTake }: CardProps) {
  const picked = c.pickedBy !== NONE;
  const isHidden = hidden(c);
  const spec = !isHidden && c.slot !== NONE ? CATALOGUE[c.slot] : null;
  const live = spec && price ? valueOf(c.slot, c.amount, price) : null;
  const cls = [
    "card",
    isHidden ? "card-slab" : "",
    picked ? "card-picked" : "",
    pickable ? "card-pickable" : "",
    pending ? "card-pending" : "",
    c.tier === TIER.CHASE && c.revealed ? "card-chase" : "",
    justOpened ? "card-flip" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const body = (
    <>
      <span className="card-top">
        {isHidden ? (
          <span className="card-sym">Slab {slabNo}</span>
        ) : (
          <span className="card-sym">
            <TokenDot symbol={spec?.symbol} />
            {spec?.symbol}
          </span>
        )}
        {!isHidden ? <TierMark tier={c.tier} /> : null}
      </span>
      {isHidden ? (
        <span className="card-sealed-note">{picked ? "opens in the next block" : "sealed in the private rollup"}</span>
      ) : (
        <span className="card-mid">
          <Num className="card-amt">{spec ? tokenAmount(c.amount, spec.decimals) : ""}</Num>
          <span className="card-vals">
            <Num className="card-val">{usd(c.value)}</Num>
            {live !== null ? (
              <Num className="card-live" title="live oracle value">
                now {usd(live)}
              </Num>
            ) : null}
          </span>
        </span>
      )}
      {picked ? (
        <span className="card-foot">
          <Num>#{c.pickNo + 1}</Num> {picker?.label ?? `seat ${c.pickedBy + 1}`}
          {c.sealed ? <span className="card-was"> · was slab {slabNo}</span> : null}
          {referee ? <span className="card-ref"> · referee</span> : null}
        </span>
      ) : pickable ? (
        <span className="card-take">{pending ? "Taking…" : isHidden ? "Take a slab" : "Take"}</span>
      ) : null}
    </>
  );
  if (pickable && !picked)
    return (
      <button type="button" className={cls} onClick={onTake} disabled={pending} aria-label={isHidden ? `Take slab ${slabNo}` : `Take ${spec?.symbol} worth ${usd(c.value)}`} data-index={index}>
        {body}
      </button>
    );
  return (
    <div className={cls} data-index={index}>
      {body}
    </div>
  );
}

/** The odds line: where the Chase can still be, and what an unopened slab is worth on average. */
export function OddsLine({ t, who }: { t: TableView; who: (seat: number) => Who | null }) {
  const m = slabMath(t);
  return (
    <div className="odds">
      <p className="odds-main">
        {m.odds.found && m.chase ? (
          <>
            The <span className="accent">Chase</span> is out: {who(m.chase.pickedBy)?.label ?? "a seat"} pulled{" "}
            <Num>
              {tokenAmount(m.chase.amount, CATALOGUE[m.chase.slot].decimals)} {CATALOGUE[m.chase.slot].symbol}
            </Num>{" "}
            · <Num>{usd(m.chase.value)}</Num>
          </>
        ) : m.left > 0 ? (
          <>
            <span className="accent">Chase</span> sealed in 1 of <Num>{m.left}</Num> slab{m.left === 1 ? "" : "s"} · <Num>{Math.round(m.odds.perSlab * 100)}%</Num>
          </>
        ) : (
          <>All slabs open</>
        )}
      </p>
      {m.left > 0 ? (
        <p className="odds-ev small">
          <span className="muted">ev rule:</span> average open slab <Num>{usd(m.avgSlab)}</Num> {m.best ? <>vs best face-up card <Num>{usd(m.best.c.value)}</Num></> : null}
          <span className="muted"> → {m.slabFavoured ? "a slab is worth more on average" : "the face-up card is worth more"}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Seat on the clock, the draining ring, and who picks twice at the turn. */
export function ClockFace({ t, slot, who }: { t: TableView; slot: number; who: (seat: number) => Who | null }) {
  const seat = seatForPick(t.order, t.picksMade);
  const total = Math.max(1, Number(t.deadline - t.clockStart));
  const left = slot > 0 ? Math.max(0, Number(t.deadline) - slot) : total;
  const secs = (left * 10) / 1000;
  const twice = t.picksMade + 1 < CARDS && seatForPick(t.order, t.picksMade + 1) === seat;
  const pos = t.order.indexOf(seat) + 1;
  const w = who(seat);
  return (
    <div className="clock">
      <Ring frac={left / total} size={84} stroke={3} tone={w?.kind === "you" ? "accent" : "ink"}>
        <Num className="clock-secs">{left === 0 ? "0.0" : secs.toFixed(1)}</Num>
        <span className="clock-unit">s</span>
      </Ring>
      <div className="clock-who">
        <p className="eyebrow">On the clock · pick {t.picksMade + 1} of 24</p>
        <p className="clock-name">{w?.kind === "you" ? "Your pick" : w?.label}</p>
        <p className="small muted">
          seat {pos}
          {twice ? " · picks twice at the turn" : ""}
          {left === 0 ? " · out of time, the referee crank picks" : ""}
        </p>
      </div>
    </div>
  );
}

/** Seats in draft order (after the rip) or in the order they sold. */
export function SeatRail({ t, slot, who, haul }: { t: TableView; slot: number; who: (seat: number) => Who | null; haul?: bigint[] }) {
  const dealt = t.status >= 3 && t.status !== 6;
  const onClock = t.status === 3 && t.picksMade < CARDS ? seatForPick(t.order, t.picksMade) : null;
  const seats = dealt ? t.order : Array.from({ length: SEATS }, (_, i) => i);
  return (
    <ol className="seat-rail">
      {seats.map((seat, i) => {
        const taken = seat < t.seatsTaken;
        const w = taken ? who(seat) : null;
        const total = Math.max(1, Number(t.deadline - t.clockStart));
        const left = slot > 0 ? Math.max(0, Number(t.deadline) - slot) : total;
        return (
          <li key={i} className={`seat ${taken ? "" : "seat-empty"} ${onClock === seat ? "seat-on" : ""} ${w?.kind === "you" ? "seat-you" : ""}`}>
            <span className="seat-pos">{dealt ? i + 1 : taken ? i + 1 : ""}</span>
            <span className="seat-name">{w ? w.label : "open"}</span>
            {onClock === seat ? <Ring frac={left / total} size={16} stroke={2} tone={w?.kind === "you" ? "accent" : "ink"} /> : null}
            {haul && taken ? <Num className="seat-haul">{usd(haul[seat])}</Num> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Every pick in order on the 8×3 snake: down the row, turn at seat 8, back, turn at seat 1. */
export function SnakeBoard({ t, who, referee, slabNo }: { t: TableView; who: (seat: number) => Who | null; referee: Set<number>; slabNo: Map<number, number> }) {
  const byPick = new Map<number, { c: CardView; i: number }>();
  t.cards.forEach((c, i) => {
    if (c.pickNo !== NONE) byPick.set(c.pickNo, { c, i });
  });
  const current = t.status === 3 ? t.picksMade : -1;
  // Path length up to pick k: 100 units per cell along a row, half a circle (r = 50) per turn.
  const turn = Math.PI * 50;
  const at = (k: number) => Math.floor(k / SEATS) * (700 + turn) + (k % SEATS) * 100;
  const total = at(CARDS - 1);
  const reached = t.picksMade === 0 ? 0 : at(Math.min(CARDS - 1, t.status === 3 ? t.picksMade : t.picksMade - 1));
  return (
    <div className="snake-wrap">
      <div className="snake">
        <div className="snake-head">
          {t.order.map((seat, pos) => (
            <span key={pos} className={`snake-seat ${who(seat)?.kind === "you" ? "is-you" : ""}`}>
              <Num className="snake-pos">{pos + 1}</Num> {who(seat)?.label ?? ""}
            </span>
          ))}
        </div>
        <div className="snake-grid">
          <svg className="snake-path" viewBox="0 0 800 300" preserveAspectRatio="none" aria-hidden="true">
            <path d="M50 50H750A50 50 0 0 1 750 150H50A50 50 0 0 0 50 250H750" pathLength={total} className="snake-line" />
            <path d="M50 50H750A50 50 0 0 1 750 150H50A50 50 0 0 0 50 250H750" pathLength={total} className="snake-line-done" strokeDasharray={`${reached} ${total}`} />
          </svg>
          {Array.from({ length: ROUNDS }, (_, r) =>
            Array.from({ length: SEATS }, (_, pos) => {
              const k = r * SEATS + (r % 2 === 0 ? pos : SEATS - 1 - pos);
              const p = byPick.get(k);
              const spec = p && p.c.slot !== NONE ? CATALOGUE[p.c.slot] : null;
              return (
                <div key={k} className={`snake-cell ${k === current ? "is-current" : ""} ${p ? "is-done" : ""} ${p && p.c.tier === TIER.CHASE ? "is-chase" : ""}`} style={{ gridColumn: pos + 1, gridRow: r + 1 }}>
                  <Num className="snake-k">{k + 1}</Num>
                  {p && spec ? (
                    <>
                      {p.c.sealed ? <span className="snake-slab">Slab {slabNo.get(p.i)} →</span> : null}
                      <span className="snake-card">
                        <TokenDot symbol={spec.symbol} />
                        <Num>{tokenAmount(p.c.amount, spec.decimals)}</Num> <span className="snake-sym">{spec.symbol}</span>
                      </span>
                      <span className="snake-val">
                        <Num>{usd(p.c.value)}</Num>
                        {p.c.tier === TIER.CHASE ? <span className="accent"> Chase</span> : p.c.tier === TIER.RARE ? <span className="muted"> Rare</span> : null}
                        {referee.has(k) ? <span className="snake-ref"> · referee</span> : null}
                      </span>
                    </>
                  ) : k === current ? (
                    <span className="snake-now">on the clock</span>
                  ) : null}
                </div>
              );
            }),
          )}
        </div>
      </div>
    </div>
  );
}

const KIND: Record<string, string> = {
  opened: "Opened",
  payment: "Private payment",
  seat: "Seat",
  ripped: "VRF rip",
  dealt: "Dealt",
  sealed: "Seal posted",
  referee: "Referee armed",
  pick: "Pick",
  delivered: "Delivered",
  closed: "Closed",
  cancelled: "Cancelled",
  welcome: "Welcome",
};

/** The House's account of the night, each line with the transaction behind it. */
export function EventFeed({ events, now, me }: { events: HouseEvent[]; now: number; me: string | null }) {
  const list = [...events].reverse();
  return (
    <ol className="feed">
      {list.map((e) => {
        const auto = e.kind === "pick" && !!e.data?.auto;
        return (
          <li key={e.id} className={`feed-row ${e.player && e.player === me ? "is-you" : ""}`}>
            <span className="feed-kind">{auto ? "Referee pick" : KIND[e.kind] ?? e.kind}</span>
            <span className="feed-text">
              {e.player && me && e.player === me ? e.text.replace(/^[1-9A-HJ-NP-Za-km-z]{4}…[1-9A-HJ-NP-Za-km-z]{4}/, "you") : e.text}
              {auto ? <span className="muted"> · picked by the referee crank</span> : null}
            </span>
            <span className="feed-meta">
              {e.sig ? <SigLink sig={e.sig} layer={e.layer ?? "rollup"} /> : null}
              {typeof e.data?.rollupSig === "string" ? <SigLink sig={e.data.rollupSig as string} layer="rollup" /> : null}
              <span className="feed-ago small muted">{ago(e.at, now)}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** What every seat drafted, against what it paid. */
export function Hauls({ t, who, slabNo, paid }: { t: TableView; who: (seat: number) => Who | null; slabNo: Map<number, number>; paid: bigint }) {
  const rows = Array.from({ length: t.seatsTaken }, (_, seat) => {
    const cards = t.cards.map((c, i) => ({ c, i })).filter(({ c }) => c.pickedBy === seat).sort((a, b) => a.c.pickNo - b.c.pickNo);
    return { seat, cards, value: cards.reduce((a, { c }) => a + c.value, 0n) };
  }).sort((a, b) => (b.value > a.value ? 1 : b.value < a.value ? -1 : 0));
  return (
    <ol className="hauls">
      {rows.map((r) => {
        const w = who(r.seat);
        return (
          <li key={r.seat} className={`haul ${w?.kind === "you" ? "is-you" : ""}`}>
            <span className="haul-who">
              <span className="haul-name">{w?.label}</span>
              <span className="small muted">seat {t.order.indexOf(r.seat) + 1}</span>
            </span>
            <span className="haul-cards">
              {r.cards.map(({ c, i }) => {
                const spec = CATALOGUE[c.slot];
                return (
                  <span key={i} className="haul-card">
                    <TokenDot symbol={spec?.symbol} />
                    <Num>{spec ? tokenAmount(c.amount, spec.decimals) : ""}</Num> {spec?.symbol} <Num className="muted">{usd(c.value)}</Num>
                    {c.tier === TIER.CHASE ? <span className="accent"> Chase</span> : c.tier === TIER.RARE ? <span className="muted"> Rare</span> : null}
                    {c.sealed ? <span className="muted"> · was slab {slabNo.get(i)}</span> : null}
                  </span>
                );
              })}
            </span>
            <span className="haul-total">
              <Num>{usd(r.value)}</Num>
              <Num className={`small ${r.value >= paid ? "pos" : "neg"}`}>{usdSigned(r.value - paid)}</Num>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function VerifyLink({ id }: { id: number }) {
  return (
    <Link className="btn" href={`/verify/${id}`}>
      Verify this night
    </Link>
  );
}
