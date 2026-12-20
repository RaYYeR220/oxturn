import Link from "next/link";
import evalDraft from "@results/eval-draft.json";
import smoke from "@results/smoke-house-latest.json";
import e2e from "@results/e2e-latest.json";
import { Footer } from "@/components/nav";
import { Hero } from "@/components/landing/hero";
import { NightProvider } from "@/components/landing/night";
import { Decision, LiveStats, VerifyLink } from "@/components/landing/sections";
import "./landing.css";

const REPO = "https://github.com/RaYYeR220/oxturn";
const SOURCE = "https://www.sportscardradio.com/hits-heists-and-50-pounds-of-weed-the-wild-fall-of-a-whatnot-star/";

const money = (n: number) => `$${n.toFixed(2)}`;
const secs = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

export default function Home() {
  const mixed = evalDraft.headToHead.mixed.strategies;
  const ev = mixed.ev;
  const greedy = mixed.greedy;
  const nights = evalDraft.config.nights.toLocaleString("en-US");
  const T = smoke.timings;
  const pickMs = median(e2e.picks.filter((p) => !p.auto && p.ms).map((p) => p.ms as number));
  const depositMs = median(e2e.seats.map((s) => s.deposit));
  const arriveMs = median(e2e.seats.map((s) => s.arrive));
  const refused = e2e.refusals.filter((r) => r.ok).length;
  const v = e2e.verify;
  const checks: [string, boolean][] = [
    ["cards", v.sameCards],
    ["seat order", v.sameOrder],
    ["salt", v.saltOk],
    ["commitment", v.commitmentOk],
  ];

  const steps = [
    {
      t: "Chip in",
      b: "Take one of eight seats for $20. It moves by MagicBlock private payment into your own private balance; 2.5% goes to the fee vault.",
      f: `${secs(depositMs)} on Solana · in your balance ${secs(arriveMs)} later`,
    },
    {
      t: "The rip",
      b: "The eighth seat sells and VRF draws a seed inside the private rollup: 24 cards of real tokens at live oracle prices, and the seat order.",
      f: `pack dealt in ${T.dealMs} ms`,
    },
    {
      t: "Snake draft",
      b: "1 → 8, 8 → 1, 1 → 8. Ten seconds a pick and no fees. The last seat of a round picks twice at the turn.",
      f: `a pick confirms in ${pickMs} ms`,
    },
    {
      t: "Six slabs",
      b: "Six cards stay face down until someone takes one. The table posts what the six are worth together, so the odds are public.",
      f: "Chase sealed in 1 of 6 · 17%",
    },
    {
      t: "The referee",
      b: "Let your ten seconds run out and your table's Hydra crank picks the best face-up card for you. Nobody else can.",
      f: `within ${e2e.referee.slotsLateAtMost} rollup blocks of the deadline`,
    },
    {
      t: "Own it",
      b: "Every card lands in your private balance, valued live. Withdraw it to your Solana wallet whenever you like.",
      f: `24 cards delivered, night closed in ${secs(T.deliverAndCloseMs + (T.onSolanaMs ?? 0))}`,
    },
  ];

  const pieces = [
    ["Private payments", "Every seat is a private payment from Solana into the player's private balance, with the platform fee paid to the fee vault."],
    ["Private Ephemeral Rollup", "An Intel TDX enclave holds the seal: seed, salt and the six slabs have no reader. 10 ms blocks make 24 picks fee-free."],
    ["VRF in the enclave", "Draws the pack and the seat order the instant the eighth seat sells. The callback writes the seed into the sealed account."],
    ["Hydra crank", "Each table arms its own referee. It wakes every 50 blocks and picks for a seat whose time ran out; direct calls are refused."],
    ["Pricing oracle", "Every card is sized and valued at live Pyth Lazer prices read inside the rollup, posted with the deal."],
    ["Commit and undelegate", "The dealt table and its commitment reach Solana during the draft; the closed night is handed back for good."],
  ];

  return (
    <div className="lp">
      <div className="lp-grain" aria-hidden="true" />
      <NightProvider>
        <Hero />

        <div className="lp-wrap">
          <LiveStats />
        </div>

        <section className="lp-sec lp-wrap lp-why" aria-labelledby="why">
          <p className="lp-label" id="why">
            Why this exists
          </p>
          <div className="lp-why-grid">
            <h2 className="lp-h2">Card breaks run on trust in whoever holds the box.</h2>
            <div className="lp-prose">
              <p>In a break, someone opens an expensive box on a livestream and buyers pay for spots, often split in a snake draft. Nobody but the breaker sees the pack before it opens.</p>
              <figure className="lp-quote">
                <blockquote>&ldquo;The equivalent of insider trading.&rdquo;</blockquote>
                <figcaption>
                  <a href={SOURCE} target="_blank" rel="noreferrer">
                    Sports Card Radio
                  </a>
                  , on a rigged high-end break, Dec 2025: two accounts &ldquo;had allegedly sold the exact cards being opened&rdquo; and bought the spots they knew would hit.
                </figcaption>
              </figure>
              <p className="lp-strong">In every break, someone sees the pack before you do. In Oxturn nobody does, not even us.</p>
              <p>The pack is drawn by verifiable randomness inside a private rollup the moment the last seat sells, a slab opens only for the seat that takes it, and when the night ends anyone can re-derive every card from the published seed.</p>
            </div>
          </div>
        </section>

        <section className="lp-sec lp-wrap" aria-labelledby="night">
          <div className="lp-head">
            <h2 className="lp-h2" id="night">
              A night at the table
            </h2>
            <p className="lp-dim">
              About two minutes from your seat to a closed night: <span className="m">{secs(T.nightMs)}</span> on the last guest run.
            </p>
          </div>
          <ol className="lp-steps">
            {steps.map((s, i) => (
              <li key={s.t}>
                <span className="lp-n">{String(i + 1).padStart(2, "0")}</span>
                <h3>{s.t}</h3>
                <p>{s.b}</p>
                <p className="lp-fact m">{s.f}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="lp-sec lp-wrap lp-decide" aria-labelledby="decide">
          <div className="lp-decide-copy">
            <h2 className="lp-h2" id="decide">
              Take the sure card, or the slab.
            </h2>
            <p>Six cards are dealt face down: the Chase, two Rares and three Commons. While you are on the clock the table shows where the Chase can still be, and what an unopened slab is worth on average against the best card you can see.</p>
            <p>
              Read the slabs and a $20 seat returns <b className="m">{money(ev.mean)}</b> on average, <b className="m">{money(ev.vsGreedy.meanDiff)}</b> more than always grabbing the best face-up card, over {nights} nights dealt by the program&apos;s own draw.
            </p>
          </div>
          <Decision />
        </section>

        <section className="lp-sec lp-wrap" aria-labelledby="numbers">
          <div className="lp-head">
            <h2 className="lp-h2" id="numbers">
              Measured, not promised
            </h2>
            <p className="lp-dim">
              From the end-to-end run on devnet and a {nights}-night eval. Every number is in <a href={`${REPO}/tree/main/results`}>results/</a>.
            </p>
          </div>
          <div className="lp-nums">
            <div>
              <p className="lp-big">{money(ev.mean)}</p>
              <p>
                average haul on a $20 seat reading the slabs, against <span className="m">{money(greedy.mean)}</span> grabbing the best face-up card
              </p>
            </div>
            <div>
              <p className="lp-big">
                {pickMs}
                <small> ms</small>
              </p>
              <p>a pick confirms in the private rollup, on a ten-second clock</p>
            </div>
            <div>
              <p className="lp-big">
                {(depositMs / 1000).toFixed(2)}
                <small> s</small>
              </p>
              <p>
                a seat&apos;s private payment confirms on Solana; in the private balance <span className="m">{secs(arriveMs)}</span> later
              </p>
            </div>
            <div>
              <p className="lp-big">
                {refused}
                <small> / {e2e.refusals.length}</small>
              </p>
              <p>attacks refused: a second seat, an out-of-turn pick, a direct referee call and six more</p>
            </div>
          </div>
          <p className="lp-checks">
            Re-derived from the published seed:{" "}
            {checks.map(([k, ok]) => (
              <span key={k}>
                {k} <span className={ok ? "lp-ok" : "lp-bad"}>{ok ? "✓" : "✗"}</span>
              </span>
            ))}
          </p>
        </section>

        <section className="lp-sec lp-wrap" aria-labelledby="stack">
          <div className="lp-head">
            <h2 className="lp-h2" id="stack">
              Built on MagicBlock
            </h2>
            <p className="lp-dim">Six pieces of the stack, each doing one job a server would otherwise be trusted with.</p>
          </div>
          <ul className="lp-pieces">
            {pieces.map(([t, b]) => (
              <li key={t}>
                <h3>{t}</h3>
                <p>{b}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="lp-sec lp-wrap lp-pair" aria-label="Check a night, or let an agent play">
          <div>
            <h2 className="lp-h3">Check any night.</h2>
            <p>Every closed night publishes its seed on Solana. Re-derive the pack, the seat order and all six slabs in your browser, and check them against the commitment posted before the first pick.</p>
            <VerifyLink />
          </div>
          <div>
            <h2 className="lp-h3">Agents can play.</h2>
            <p>
              An MCP server gives any agent the table: <span className="m">list_tables</span>, <span className="m">join_table</span>, <span className="m">wait_for_turn</span>, <span className="m">suggest_pick</span>, <span className="m">pick</span>, <span className="m">verify_night</span>.
            </p>
            <a className="lp-btn lp-btn-s" href={`${REPO}/tree/main/packages/mcp`} target="_blank" rel="noreferrer">
              packages/mcp on GitHub
            </a>
          </div>
        </section>

        <section className="lp-close lp-wrap" aria-label="Take a seat">
          <h2 className="lp-h2">Eight seats. One pack. You pick.</h2>
          <div className="lp-ctas">
            <Link className="lp-btn lp-btn-p" href="/lobby">
              Take a seat
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M2 7h10M8 3l4 4-4 4" />
              </svg>
            </Link>
            <Link className="lp-btn lp-btn-s" href="/how">
              How it works
            </Link>
          </div>
        </section>
      </NightProvider>
      <Footer />
    </div>
  );
}
