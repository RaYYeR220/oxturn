"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useStats } from "@/hooks/house";
import { usd } from "@/lib/format";
import { oddsText, useNight, type NightPick } from "./night";

/** Live counters from the House on devnet. */
export function LiveStats() {
  const s = useStats(15000);
  const items: [string, string | number | null][] = [
    ["Nights drafted", s ? s.nightsClosed : null],
    ["Seats paid privately", s ? s.seatsSold : null],
    ["Fees to the vault", s ? usd(s.feesCollected) : null],
    ["VRF rips in the enclave", s ? s.vrfRequests : null],
    ["Picks in the rollup", s ? s.picks : null],
    ["Referee picks", s ? s.autoPicks : null],
  ];
  return (
    <dl className="lp-stats" aria-label="Live on devnet">
      {items.map(([k, v]) => (
        <div key={k}>
          <dd className="m">{v === null ? <span className="lp-dim">·</span> : v}</dd>
          <dt>{k}</dt>
        </div>
      ))}
    </dl>
  );
}

const money = (n: number) => `$${n.toFixed(2)}`;

/** The decision, stepped through a real night: the odds line and the slab maths at each pick. */
export function Decision() {
  const { night } = useNight();
  const steps = useMemo(() => night.picks.filter((p) => p.before.left > 0), [night]);
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  useEffect(() => setI(0), [steps]);
  useEffect(() => {
    if (!auto || !steps.length) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((x) => (x + 1) % steps.length), 3200);
    return () => clearInterval(t);
  }, [auto, steps.length]);
  if (!steps.length) return null;
  const p: NightPick = steps[Math.min(i, steps.length - 1)];
  const b = p.before;
  const slabBetter = !b.best || b.avgSlab > b.best.usd;
  const go = (d: number) => {
    setAuto(false);
    setI((x) => (x + d + steps.length) % steps.length);
  };
  return (
    <div className="lp-dec" aria-live="polite">
      <div className="lp-dec-head">
        <span>
          {night.real && night.id !== null ? <Link href={`/table/${night.id}`}>{night.title}</Link> : `${night.title} · example`} · pick <span className="m">{p.n}</span> of 24
        </span>
        <span className="lp-dec-nav">
          <button type="button" onClick={() => go(-1)} aria-label="Previous pick">
            ←
          </button>
          <button type="button" onClick={() => go(1)} aria-label="Next pick">
            →
          </button>
        </span>
      </div>
      <p className="lp-dec-who">
        <b>{p.handle}</b> is on the clock <span className="lp-dim">· seat {p.seat}</span>
      </p>
      <p className="lp-dec-odds">
        {b.chaseFound ? (
          oddsText(b)
        ) : (
          <>
            <span className="lp-acc">Chase</span> sealed in 1 of <span className="m">{b.left}</span> slab{b.left === 1 ? "" : "s"} · <span className="m">{b.pct}%</span>
          </>
        )}
      </p>
      <dl className="lp-dec-rows">
        <div className={slabBetter ? "is-more" : ""}>
          <dt>average open slab</dt>
          <dd className="m">{money(b.avgSlab)}</dd>
        </div>
        <div className={!slabBetter ? "is-more" : ""}>
          <dt>
            best face-up card{" "}
            {b.best ? (
              <span className="lp-dim m">
                {b.best.amountText} {b.best.token}
              </span>
            ) : null}
          </dt>
          <dd className="m">{b.best ? money(b.best.usd) : "·"}</dd>
        </div>
      </dl>
      <p className="lp-dec-rule">{slabBetter ? "→ a slab is worth more on average" : "→ the face-up card is worth more"}</p>
      <p className="lp-dec-took">
        {p.auto ? "The clock ran out; the referee took " : "Took "}
        {p.fromSlab ? <>Slab {p.fromSlab} → </> : null}
        <span className="m">
          {p.amountText} {p.token} · {money(p.usd)}
        </span>
        {p.tier === "Chase" ? <span className="lp-acc"> · Chase</span> : p.tier === "Rare" ? <span className="lp-dim"> · Rare</span> : null}
      </p>
    </div>
  );
}

/** Links that follow the night on the hero. */
export function VerifyLink() {
  const { night } = useNight();
  return (
    <Link className="lp-btn lp-btn-s" href={night.real && night.id !== null ? `/verify/${night.id}` : "/verify"}>
      {night.real && night.id !== null ? `Verify ${night.title}` : "Verify a night"}
    </Link>
  );
}
