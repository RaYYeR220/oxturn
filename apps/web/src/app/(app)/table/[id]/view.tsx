"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CARDS, CATALOGUE, NONE, PLATFORM_FEE_BPS, SEATS, STATUS, seatForPick, type TableView } from "@oxturn/sdk";
import { usePrices, useRollupSlot, useTable } from "@/hooks/chain";
import { useNow, useTableEvents, useWho, type Who } from "@/hooks/house";
import { rememberNight, tokenAmount, usd } from "@/lib/format";
import { Refused, pick, takeSeat, type SeatStep } from "@/lib/play";
import { usePlayer } from "@/components/player";
import { CardTile, ClockFace, EventFeed, Hauls, OddsLine, SeatRail, SnakeBoard, VerifyLink, hidden, refereePicks, slabMath, slabNumbers } from "@/components/table-parts";
import { AddrLink, Empty, Num, SigLink, Spinner } from "@/components/ui";

interface SeatFlow {
  stage: "idle" | "starting" | SeatStep | "error";
  seen: SeatStep[];
  depositSig?: string;
  seatSig?: string;
  arriveMs?: number;
  error?: string;
}

type PickState =
  | { stage: "idle" }
  | { stage: "pending"; card: number }
  | { stage: "done"; card: number; sig: string; ms: number; k: number }
  | { stage: "refused"; card: number; code: string; msg: string; sig?: string }
  | { stage: "error"; card: number; msg: string };

const STEPS: { key: Exclude<SeatStep, "seated">; now: string; done: string }[] = [
  { key: "welcome", now: "Test USDC on Solana, opening your private balance…", done: "Private balance opened" },
  { key: "payment", now: "Private payment on Solana…", done: "Private payment on Solana" },
  { key: "arriving", now: "Arriving in your private balance…", done: "In your private balance" },
  { key: "seating", now: "Taking the seat inside the rollup…", done: "Seated" },
];
const ORDER: SeatStep[] = ["welcome", "payment", "arriving", "seating", "seated"];

function statusLine(t: TableView, who: (seat: number) => Who | null): string {
  switch (t.status) {
    case STATUS.OPEN:
      return `${t.seatsTaken} of 8 seats sold · the pack rips when the eighth sells`;
    case STATUS.RIPPING:
    case STATUS.SHUFFLED:
      return "VRF in the enclave… the pack is being drawn inside the private rollup";
    case STATUS.DRAFTING: {
      const seat = seatForPick(t.order, t.picksMade);
      const w = who(seat);
      return `Pick ${t.picksMade + 1} of 24 · round ${Math.floor(t.picksMade / SEATS) + 1} · ${w?.kind === "you" ? "you are" : `${w?.label} is`} on the clock`;
    }
    case STATUS.DRAFTED:
      return `Drafted · delivering ${t.delivered} of 24 cards into private balances`;
    case STATUS.CLOSED:
      return "Closed · the seed is published and the night is back on Solana";
    case STATUS.CANCELLED:
      return "Cancelled · every seat was refunded into its player's private balance";
    default:
      return "";
  }
}

export function TableRoom({ id }: { id: number }) {
  const { table: t, missing, source } = useTable(id);
  const events = useTableEvents(id);
  const prices = usePrices();
  const slot = useRollupSlot(t?.status === STATUS.DRAFTING);
  const now = useNow(1000);
  const p = usePlayer();
  const whoAddr = useWho(p.me);
  const who = useCallback((seat: number) => (t && seat !== NONE && t.seats[seat] ? whoAddr(t.seats[seat].toBase58()) : null), [t, whoAddr]);
  const [flow, setFlow] = useState<SeatFlow>({ stage: "idle", seen: [] });
  const [pk, setPk] = useState<PickState>({ stage: "idle" });
  const [opened, setOpened] = useState<Set<number>>(new Set());
  const prevRevealed = useRef<Set<number> | null>(null);

  const mySeat = t && p.me ? t.seats.findIndex((s) => s.toBase58() === p.me) : -1;
  useEffect(() => {
    if (mySeat >= 0 && p.me) rememberNight(p.me, id);
  }, [mySeat, p.me, id]);

  // Slabs that turn over while we watch get the flip.
  useEffect(() => {
    if (!t) return;
    const now = new Set(t.cards.map((c, i) => (c.sealed && c.revealed ? i : -1)).filter((i) => i >= 0));
    if (prevRevealed.current) {
      const fresh = [...now].filter((i) => !prevRevealed.current!.has(i));
      if (fresh.length) {
        setOpened((s) => new Set([...s, ...fresh]));
        setTimeout(() => setOpened((s) => new Set([...s].filter((i) => !fresh.includes(i)))), 1800);
      }
    }
    prevRevealed.current = now;
  }, [t]);

  const slabNo = useMemo(() => (t ? slabNumbers(t) : new Map<number, number>()), [t]);
  const referee = useMemo(() => refereePicks(events), [events]);
  const haul = useMemo(() => (t ? Array.from({ length: SEATS }, (_, s) => t.cards.filter((c) => c.pickedBy === s).reduce((a, c) => a + c.value, 0n)) : undefined), [t]);

  const sit = async () => {
    if (!t) return;
    setFlow({ stage: "starting", seen: [] });
    try {
      await takeSeat(id, (stage, info) =>
        setFlow((f) => ({
          ...f,
          stage,
          seen: f.seen.includes(stage) ? f.seen : [...f.seen, stage],
          depositSig: typeof info?.depositSig === "string" ? info.depositSig : f.depositSig,
          seatSig: typeof info?.seatSig === "string" ? info.seatSig : f.seatSig,
          arriveMs: typeof info?.arriveMs === "number" ? info.arriveMs : f.arriveMs,
        })),
      );
      void p.refresh();
    } catch (e) {
      setFlow((f) => ({ ...f, stage: "error", error: (e as Error).message.split("\n")[0].slice(0, 240) }));
    }
  };

  const take = async (card: number) => {
    if (!t || pk.stage === "pending") return;
    const k = t.picksMade;
    setPk({ stage: "pending", card });
    try {
      const r = await pick(t, card);
      setPk({ stage: "done", card, sig: r.sig, ms: r.ms, k });
    } catch (e) {
      if (e instanceof Refused) setPk({ stage: "refused", card, code: e.code, msg: e.message, sig: e.signature });
      else setPk({ stage: "error", card, msg: (e as Error).message.split("\n")[0].slice(0, 200) });
    }
  };

  if (missing && !t)
    return (
      <div className="wrap">
        <p className="eyebrow">
          <Link href="/lobby">Lobby</Link> / Table {id}
        </p>
        <h1 className="h1">Table {id}</h1>
        <Empty>There is no table {id} in the private rollup or on Solana.</Empty>
      </div>
    );
  if (!t)
    return (
      <div className="wrap">
        <p className="eyebrow">
          <Link href="/lobby">Lobby</Link> / Table {id}
        </p>
        <h1 className="h1">Table {id}</h1>
        <Empty>
          <Spinner /> Reading the table from the private rollup…
        </Empty>
      </div>
    );

  const fee = (t.seatPrice * PLATFORM_FEE_BPS) / 10_000n;
  const target = (t.seatPrice * BigInt(SEATS) * BigInt(t.rtpBps)) / 10_000n;
  const dealt = t.status >= STATUS.DRAFTING && t.status !== STATUS.CANCELLED;
  const onClock = t.status === STATUS.DRAFTING && t.picksMade < CARDS ? seatForPick(t.order, t.picksMade) : null;
  const myTurn = onClock !== null && onClock === mySeat;
  const pendingCard = pk.stage === "pending" ? pk.card : null;
  const m = dealt ? slabMath(t) : null;
  const firstSlab = t.cards.findIndex((c) => hidden(c) && c.pickedBy === NONE);

  return (
    <div className="wrap">
      <header className="room-head">
        <div>
          <p className="eyebrow">
            <Link href="/lobby">Lobby</Link> / Table {id}
          </p>
          <h1 className="h1">Table {id}</h1>
          <p className="room-status">
            <span className={`status-dot status-${t.status}`} aria-hidden="true" />
            {statusLine(t, who)}
          </p>
        </div>
        <dl className="facts">
          <div>
            <dt>Seat</dt>
            <dd>
              <Num>{usd(t.seatPrice)}</Num> <span className="muted">+ {usd(fee)} fee</span>
            </dd>
          </div>
          <div>
            <dt>Pack</dt>
            <dd>
              <Num>{usd(dealt ? t.packValue : target)}</Num> <span className="muted">{dealt ? "at the deal" : "target"}</span>
            </dd>
          </div>
          {dealt ? (
            <div>
              <dt>Six slabs</dt>
              <dd>
                <Num>{usd(t.slabsValue)}</Num> <span className="muted">between them</span>
              </dd>
            </div>
          ) : null}
          <div>
            <dt>Seed</dt>
            <dd>{t.status === STATUS.CLOSED ? <span>published</span> : dealt ? <span>sealed · committed</span> : <span className="muted">not drawn</span>}</dd>
          </div>
          <div>
            <dt>Account</dt>
            <dd>
              <AddrLink address={t.address.toBase58()} layer={source === "solana" ? "solana" : "rollup"} /> <span className="muted">{source === "solana" ? "on Solana" : "in the rollup"}</span>
            </dd>
          </div>
        </dl>
      </header>

      {t.status === STATUS.OPEN ? (
        <OpenRoom t={t} who={who} mySeat={mySeat} flow={flow} onSit={sit} fee={fee} target={target} />
      ) : t.status === STATUS.RIPPING || t.status === STATUS.SHUFFLED ? (
        <div className="room">
          <section className="room-main">
            <SeatRail t={t} slot={slot} who={who} />
            <div className="spread spread-ripping" aria-label="The pack, being drawn">
              {Array.from({ length: CARDS }, (_, i) => (
                <div key={i} className="card card-slab card-ghost" />
              ))}
            </div>
          </section>
          <aside className="room-side">
            <div className="panel">
              <p className="eyebrow">The rip</p>
              <p className="panel-title">
                <Spinner /> VRF in the enclave…
              </p>
              <p className="small muted">The eighth seat sold. MagicBlock VRF is drawing the seed inside the private rollup; the pack, the seat order and the six slabs all come from it. Nobody, the House included, sees the pack before the deal.</p>
            </div>
          </aside>
        </div>
      ) : t.status === STATUS.CANCELLED ? (
        <Empty>This table never filled. Every seat was refunded into its player&apos;s private balance.</Empty>
      ) : (
        <>
          <div className="room">
            <section className="room-main">
              <SeatRail t={t} slot={slot} who={who} haul={haul} />
              <div className="spread" aria-label="The pack: 24 cards">
                {t.cards.map((c, i) => (
                  <CardTile
                    key={i}
                    c={c}
                    index={i}
                    slabNo={slabNo.get(i)}
                    price={c.slot !== NONE ? prices?.[c.slot] : undefined}
                    picker={c.pickedBy !== NONE ? who(c.pickedBy) : null}
                    referee={c.pickNo !== NONE && referee.has(c.pickNo)}
                    pickable={myTurn && c.pickedBy === NONE}
                    pending={pendingCard === i}
                    justOpened={opened.has(i)}
                    onTake={() => void take(i)}
                  />
                ))}
              </div>
              <OddsLine t={t} who={who} />
            </section>
            <aside className="room-side">
              {t.status === STATUS.DRAFTING ? (
                <div className={`panel ${myTurn ? "panel-turn" : ""}`}>
                  <ClockFace t={t} slot={slot} who={who} />
                  {myTurn && m ? (
                    <div className="turn">
                      <p className="small">Take the card you can see, or gamble on a slab. Any card in the spread works too.</p>
                      <div className="turn-actions">
                        {firstSlab >= 0 ? (
                          <button type="button" className="btn btn-accent btn-block" onClick={() => void take(firstSlab)} disabled={pendingCard !== null}>
                            {pendingCard === firstSlab ? <Spinner /> : null}
                            Take a slab · <Num>{m.left}</Num> left
                          </button>
                        ) : null}
                        {m.best ? (
                          <button type="button" className="btn btn-block" onClick={() => void take(m.best!.i)} disabled={pendingCard !== null}>
                            {pendingCard === m.best.i ? <Spinner /> : null}
                            Take{" "}
                            <Num>
                              {tokenAmount(m.best.c.amount, CATALOGUE[m.best.c.slot].decimals)} {CATALOGUE[m.best.c.slot].symbol}
                            </Num>{" "}
                            · <Num>{usd(m.best.c.value)}</Num>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : mySeat >= 0 ? (
                    <p className="small muted">You are seat {t.order.indexOf(mySeat) + 1}. Your next pick: {nextPickOf(t, mySeat)}.</p>
                  ) : (
                    <p className="small muted">You are watching. Every pick lands inside the private rollup in under half a second.</p>
                  )}
                  <PickNote pk={pk} t={t} />
                </div>
              ) : t.status === STATUS.DRAFTED ? (
                <div className="panel">
                  <p className="eyebrow">Delivering</p>
                  <p className="panel-title">
                    <Num>{t.delivered}</Num> of 24 cards delivered
                  </p>
                  <p className="small muted">Each picked card moves from the House&apos;s pool into its picker&apos;s private balance inside the rollup. Then the night closes on Solana with its seed published.</p>
                  <PickNote pk={pk} t={t} />
                </div>
              ) : (
                <div className="panel">
                  <p className="eyebrow">Seal open</p>
                  <p className="panel-title">Every pick is verifiable</p>
                  <p className="small muted">The seed is published on Solana. Anyone can re-derive the pack, the seat order and the commitment posted before the first pick.</p>
                  <div className="row gap-xs flex-wrap">
                    <VerifyLink id={id} />
                    {mySeat >= 0 ? (
                      <Link className="btn" href="/collection">
                        Your collection
                      </Link>
                    ) : null}
                  </div>
                  {mySeat >= 0 && haul ? (
                    <p className="small">
                      Your haul <Num>{usd(haul[mySeat])}</Num> is in your private balance.
                    </p>
                  ) : null}
                </div>
              )}
            </aside>
          </div>

          {t.status === STATUS.CLOSED || t.status === STATUS.DRAFTED ? (
            <section className="section">
              <div className="section-title">
                <h2>Hauls</h2>
                <span className="small muted">each seat paid {usd(t.seatPrice + fee)} · values at the deal prices</span>
              </div>
              <Hauls t={t} who={who} slabNo={slabNo} paid={t.seatPrice + fee} />
            </section>
          ) : null}

          <section className="section">
            <div className="section-title">
              <h2>The snake</h2>
              <span className="small muted">1 → 8, turn, 8 → 1, turn, 1 → 8 · seat 8 and seat 1 pick twice at the turns</span>
            </div>
            <SnakeBoard t={t} who={who} referee={referee} slabNo={slabNo} />
          </section>
        </>
      )}

      <section className="section">
        <div className="section-title">
          <h2>The night, transaction by transaction</h2>
          <span className="small muted">Solana links open on devnet; private rollup transactions may be redacted to outsiders</span>
        </div>
        {events.length ? <EventFeed events={events} now={now} me={p.me} /> : <Empty>No events yet.</Empty>}
      </section>
    </div>
  );
}

function nextPickOf(t: TableView, seat: number): string {
  for (let k = t.picksMade; k < CARDS; k++) if (seatForPick(t.order, k) === seat) return k === t.picksMade ? "now" : `pick ${k + 1}, ${k - t.picksMade} pick${k - t.picksMade === 1 ? "" : "s"} away`;
  return "none left";
}

function PickNote({ pk, t }: { pk: PickState; t: TableView }) {
  if (pk.stage === "done") {
    const c = t.cards[pk.card];
    const spec = c && c.revealed && c.slot !== NONE ? CATALOGUE[c.slot] : null;
    return (
      <p className="note note-ok small">
        Pick {pk.k + 1} confirmed in <Num>{pk.ms} ms</Num>
        {spec ? (
          <>
            : <Num>{tokenAmount(c.amount, spec.decimals)}</Num> {spec.symbol} · <Num>{usd(c.value)}</Num>
            {c.sealed ? " (opened from a slab)" : ""}
          </>
        ) : null}{" "}
        <SigLink sig={pk.sig} layer="rollup" />
      </p>
    );
  }
  if (pk.stage === "refused")
    return (
      <p className="note note-fail small">
        Refused by the program: <b>{pk.code}</b> · {pk.msg}
        {pk.sig ? (
          <>
            {" "}
            <SigLink sig={pk.sig} layer="rollup" />
          </>
        ) : null}
      </p>
    );
  if (pk.stage === "error") return <p className="note note-fail small">{pk.msg}</p>;
  return null;
}

function OpenRoom({ t, who, mySeat, flow, onSit, fee, target }: { t: TableView; who: (seat: number) => Who | null; mySeat: number; flow: SeatFlow; onSit: () => void; fee: bigint; target: bigint }) {
  const busy = flow.stage !== "idle" && flow.stage !== "error" && flow.stage !== "seated";
  const last = flow.seen[flow.seen.length - 1];
  const cur = flow.stage === "error" ? ORDER.indexOf(last) : ORDER.indexOf(flow.stage as SeatStep);
  const stepState = (key: SeatStep): "done" | "now" | "fail" | "todo" | null => {
    const idx = ORDER.indexOf(key);
    const seen = flow.seen.includes(key);
    if (flow.stage === "error" && key === last) return "fail";
    if (flow.stage === "seated") return seen ? "done" : null;
    if (key === flow.stage) return "now";
    if (seen) return "done";
    if (idx < cur) return null; // skipped: the money was already in the private balance
    return "todo";
  };
  const seated = mySeat >= 0 || flow.stage === "seated";
  const full = t.seatsTaken >= SEATS;
  return (
    <div className="room">
      <section className="room-main">
        <div className="section-title">
          <h2>
            Seats · <Num>{t.seatsTaken}</Num> of 8
          </h2>
          <span className="small muted">{SEATS - t.seatsTaken} left</span>
        </div>
        <ol className="seat-grid">
          {Array.from({ length: SEATS }, (_, i) => {
            const w = i < t.seatsTaken ? who(i) : null;
            return (
              <li key={i} className={`seat-slot ${w ? "is-taken" : ""} ${w?.kind === "you" ? "is-you" : ""}`}>
                <Num className="seat-slot-n">{i + 1}</Num>
                <span className="seat-slot-name">{w ? w.label : "open seat"}</span>
                {w?.kind === "regular" ? <span className="small muted">{w.style}</span> : w?.kind === "you" ? <span className="small accent">your seat</span> : null}
              </li>
            );
          })}
        </ol>
        <div className="explain">
          <p>
            When the eighth seat sells, MagicBlock VRF draws a seed <b>inside the private rollup</b>. The seed fills a pack of 24 cards worth about <Num>{usd(target)}</Num> of real tokens at live oracle prices: one Chase worth about 30% of the pack, five Rares, eighteen Commons. Six of them, the Chase always among them, stay sealed as slabs until someone picks one.
          </p>
          <p className="muted">The seed also draws the seat order. Then the snake: 1 → 8, 8 → 1, 1 → 8, ten seconds a pick. If your clock runs out, the referee crank picks the best face-up card for you.</p>
        </div>
      </section>
      <aside className="room-side">
        <div className="panel">
          <p className="eyebrow">Your seat</p>
          <p className="panel-title">
            <Num>{usd(t.seatPrice)}</Num> <span className="muted small">+ {usd(fee)} platform fee</span>
          </p>
          {seated ? (
            <p className="note note-ok small">You hold a seat. The regulars fill the rest of the table; the pack rips the moment the eighth seat sells.</p>
          ) : full ? (
            <p className="small muted">Every seat is sold.</p>
          ) : (
            <button type="button" className="btn btn-accent btn-block" onClick={onSit} disabled={busy}>
              {busy ? <Spinner /> : null}
              Take a seat · <Num>{usd(t.seatPrice, 0)}</Num>
            </button>
          )}
          {flow.stage !== "idle" && flow.stage !== "starting" ? (
            <ol className="steps">
              {STEPS.map((s) => {
                const state = s.key === "seating" && flow.stage === "seated" ? "done" : stepState(s.key);
                if (!state) return null;
                return (
                  <li key={s.key} className={`step step-${state}`}>
                    <span className="step-mark" aria-hidden="true">
                      {state === "done" ? "✓" : state === "now" ? <Spinner /> : state === "fail" ? "✗" : "·"}
                    </span>
                    <span>
                      {state === "done" ? s.done : s.now}
                      {s.key === "payment" && flow.depositSig ? (
                        <>
                          {" "}
                          <SigLink sig={flow.depositSig} />
                        </>
                      ) : null}
                      {s.key === "arriving" && flow.arriveMs ? <span className="muted"> · {(flow.arriveMs / 1000).toFixed(1)} s after Solana confirmed</span> : null}
                      {s.key === "seating" && flow.seatSig ? (
                        <>
                          {" "}
                          <SigLink sig={flow.seatSig} layer="rollup" />
                        </>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ol>
          ) : null}
          {flow.stage === "error" ? <p className="note note-fail small">{flow.error}</p> : null}
          <p className="small muted">
            Paid as a MagicBlock private payment: your test USDC moves from Solana into your own private balance inside the rollup, the {usd(fee)} fee goes to the fee vault, and the House covers the network fee. Then you take the seat with it inside the rollup.
          </p>
        </div>
      </aside>
    </div>
  );
}
