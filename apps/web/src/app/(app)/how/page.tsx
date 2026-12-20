import Link from "next/link";
import evalDraft from "@results/eval-draft.json";
import smoke from "@results/smoke-house-latest.json";
import e2e from "@results/e2e-latest.json";

export const metadata = { title: "How it works" };

const money = (n: number) => `$${n.toFixed(2)}`;
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

export default function HowPage() {
  const mixed = evalDraft.headToHead.mixed.strategies;
  const ev = mixed.ev;
  const greedy = mixed.greedy;
  const hunter = mixed["slab-hunter"];
  const solo = evalDraft.solo;
  const nights = evalDraft.config.nights;
  const T = smoke.timings;
  const pickMs = median(e2e.picks.filter((p) => !p.auto && p.ms).map((p) => p.ms as number));
  const seatMs = median(e2e.seats.map((s) => s.seat));
  const arriveMs = median(e2e.seats.map((s) => s.arrive));
  const depositMs = median(e2e.seats.map((s) => s.deposit));
  const refusals = e2e.refusals;

  const steps = [
    {
      n: "01",
      title: "Chip in",
      body: (
        <>
          Eight players each put $20 into one pack none of them would buy alone. Your seat is a MagicBlock private payment: test USDC moves from your Solana account into your own private balance inside the rollup, with a 2.5% platform fee ($0.50) to the fee vault. Then you take the seat from that balance, inside the rollup.
        </>
      ),
      fact: `Measured: confirmed on Solana in ${secs(depositMs)}, in the private balance ${secs(arriveMs)} later, seated in ${secs(seatMs)}.`,
    },
    {
      n: "02",
      title: "The pack rips",
      body: (
        <>
          When the eighth seat sells, MagicBlock VRF draws a seed inside the Private Ephemeral Rollup, an Intel TDX enclave. The seed fills a pack of 24 cards of real tokens (devnet twins priced live by MagicBlock&apos;s in-rollup oracle) worth 92% of the $160: one Chase worth about 30% of the pack, five Rares, eighteen Commons. It also draws the seat order.
        </>
      ),
      fact: `Measured: the pack was dealt ${secs(T.dealMs)} after the seed landed; a commitment to it was on Solana before the first pick.`,
    },
    {
      n: "03",
      title: "Snake draft",
      body: (
        <>
          Seats pick in snake order: 1 → 8, then 8 → 1, then 1 → 8, three cards each. Seat 8 picks twice at the first turn, seat 1 at the second. Every pick has ten seconds, counted in rollup blocks (1,000 blocks of about 10 ms). If yours runs out, a MagicBlock Hydra crank acting as referee picks the best face-up card for you.
        </>
      ),
      fact: `Measured: a pick confirms in about ${pickMs} ms; the referee picked for a seat that let its clock run, ${secs(T.autoPickAfterMs)} after the clock started.`,
    },
    {
      n: "04",
      title: "Six slabs",
      body: (
        <>
          Six of the 24 cards stay sealed until someone picks them. Their contents live only inside the enclave; the table shows a slab and nothing else. The Chase is always one of them. The table does tell everyone what all six are worth together, so the odds are public: &ldquo;Chase sealed in 1 of 4 slabs · 25%&rdquo;, and the average value of an unopened slab against the best face-up card.
        </>
      ),
      fact: `In ${nights.toLocaleString("en-US")} simulated nights, reading those odds (take a slab only when the average open slab beats the best face-up card) returned ${money(ev.mean)} on a $20 seat, ${money(ev.vsGreedy.meanDiff)} more than always grabbing the best face-up card (${money(greedy.mean)}).`,
    },
    {
      n: "05",
      title: "Own it",
      body: (
        <>
          Every card you pick is delivered as tokens into your private balance inside the rollup, readable only with your key. Withdraw any of it to your own Solana account from your collection.
        </>
      ),
      fact: `Measured: all 24 cards delivered and the night closed on Solana ${secs(T.deliverAndCloseMs + (T.onSolanaMs ?? 0))} after the last pick.`,
    },
    {
      n: "06",
      title: "Verify",
      body: (
        <>
          The night closes on Solana with its seed and salt published. Anyone can re-derive the pack, the seat order and the commitment, and check that every pick was made by the seat on the clock. The verifier runs in your browser.
        </>
      ),
      fact: `The program refused all ${refusals.length} out-of-bounds moves we tried: ${refusals.map((r) => r.expected).filter((x, i, a) => a.indexOf(x) === i).join(", ")}.`,
    },
  ];

  return (
    <div className="wrap wrap-narrow">
      <header className="page-head">
        <h1 className="h1">How it works</h1>
        <p className="lede">Oxturn is MagicBlock&apos;s &ldquo;Draft night&rdquo;, built: eight players chip in for one pack of real tokens, take turns picking in snake order, and keep what they draft. In a card break you trust the breaker not to see the box first. Here nobody sees the pack before it rips, the House included.</p>
      </header>
      <ol className="how">
        {steps.map((s) => (
          <li key={s.n} className="how-step">
            <span className="how-n num">{s.n}</span>
            <div>
              <h2 className="how-title">{s.title}</h2>
              <p>{s.body}</p>
              <p className="how-fact small">{s.fact}</p>
            </div>
          </li>
        ))}
      </ol>

      <section className="section">
        <div className="section-title">
          <h2>What a seat is worth</h2>
          <span className="small muted">
            {nights.toLocaleString("en-US")} nights, every one dealt by the program&apos;s own pack code; values at the deal prices
          </span>
        </div>
        <div className="ledger">
          <div className="lrow lrow-4 lhead" aria-hidden="true">
            <span>How you pick</span>
            <span className="r">Average haul</span>
            <span className="r">Pulls the Chase</span>
            <span className="r">vs best face-up</span>
          </div>
          {(
            [
              ["Read the slab odds (ev rule)", ev],
              ["Hunt slabs while the Chase is sealed", hunter],
              ["Always the best face-up card", greedy],
              ["Any card at random", mixed.random],
            ] as const
          ).map(([label, x]) => (
            <div className="lrow lrow-4" key={label}>
              <span>{label}</span>
              <span className="r num">{money(x.mean)}</span>
              <span className="r num">{(x.chaseRate * 100).toFixed(1)}%</span>
              <span className="r num">{x.vsGreedy.meanDiff === 0 ? "·" : `${x.vsGreedy.meanDiff > 0 ? "+" : "−"}${money(Math.abs(x.vsGreedy.meanDiff))}`}</span>
            </div>
          ))}
          <div className="lrow lrow-4">
            <span className="muted">A $20 pack bought alone (no draft)</span>
            <span className="r num muted">{money(solo.mean)}</span>
            <span className="r num muted">{(solo.chaseRate * 100).toFixed(1)}%</span>
            <span className="r muted">·</span>
          </div>
        </div>
        <p className="small muted">
          Against a mixed table (two greedy, two ev, two slab hunters, one random). The ev rule&apos;s edge over greedy: {money(ev.vsGreedy.meanDiff)} (95% CI {money(ev.vsGreedy.ci95[0])} to {money(ev.vsGreedy.ci95[1])}). The draft does not raise the average seat above 92% of what it paid; it rewards the choice. Where you sit matters too, which is why VRF draws the order.
        </p>
      </section>

      <div className="row gap-sm cta-row">
        <Link className="btn btn-accent" href="/lobby">
          Take a seat
        </Link>
        <Link className="btn" href="/verify">
          Verify a night
        </Link>
      </div>
    </div>
  );
}
