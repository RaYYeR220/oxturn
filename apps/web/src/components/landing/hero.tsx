"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { Mark } from "@/components/mark";
import { useNight } from "./night";
import { startReplay } from "./replay";

export function Hero() {
  const { ready, night, watchHref } = useNight();
  const nav = useRef<HTMLElement>(null);
  const hero = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = hero.current;
    if (!ready || !root || !nav.current) return;
    const q = <T extends Element>(k: string) => root.querySelector<T>(`[data-r="${k}"]`)!;
    const r = startReplay(
      {
        root,
        nav: nav.current,
        copy: q<HTMLElement>("copy"),
        band: q<HTMLElement>("band"),
        frame: q<HTMLElement>("frame"),
        canvas: q<HTMLCanvasElement>("cv"),
        tip: q<HTMLElement>("tip"),
        replay: q<HTMLButtonElement>("replay"),
        caps: { tbl: q("tbl"), seated: q("seated"), odds: q("odds"), pk1: q("pk1"), pk2: q("pk2") },
        ticks: [...root.querySelectorAll<HTMLElement>('[data-r="ticks"] i')],
      },
      night,
    );
    return () => r.destroy();
  }, [ready, night]);

  const chase = night.picks.find((p) => p.tier === "Chase");
  const top = [...night.picks].reduce<Record<string, number>>((m, p) => ((m[p.handle] = (m[p.handle] ?? 0) + p.usd), m), {});
  const best = Object.entries(top).sort((a, b) => b[1] - a[1])[0];

  return (
    <>
      <header className="lp-nav" ref={nav}>
        <Link className="lp-brand" href="/" aria-label="Oxturn home">
          <Mark /> Oxturn
        </Link>
        <nav className="lp-links" aria-label="Primary">
          <Link href="/lobby">Lobby</Link>
          <Link href="/how">How it works</Link>
          <Link href="/verify">Verify</Link>
        </nav>
        <Link className="lp-btn-o" href="/lobby">
          Open app
        </Link>
      </header>

      <main className="lp-hero" ref={hero}>
        <div className="lp-copy" data-r="copy">
          <h1>Own every card you&nbsp;draft.</h1>
          <p className="lp-sub">Every card is an amount of a real token, priced live. Draft yours in snake order, then withdraw it to your own Solana wallet when the night ends.</p>
          <div className="lp-ctas">
            <Link className="lp-btn lp-btn-p" href="/lobby">
              Take a seat
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M2 7h10M8 3l4 4-4 4" />
              </svg>
            </Link>
            <Link className="lp-btn lp-btn-s" href={watchHref}>
              Watch a night
            </Link>
          </div>
          <p className="lp-proof">
            <i aria-hidden="true" />
            Live on Solana devnet and mainnet · sealed by MagicBlock VRF in a private rollup
          </p>
        </div>

        <section className={`lp-band ${ready ? "is-on" : ""}`} data-r="band" aria-label={`${night.title} replayed: the pack's dollars flowing to eight players, pick by pick`}>
          <canvas data-r="cv" aria-hidden="true" />
          <div className="lp-frame" data-r="frame">
            <div className="lp-cap lp-cap-l">
              <div className="t">
                <span data-r="tbl">{night.title}</span>
                <span className="sep"> · </span>
                <span className="sl">
                  <span className="m" data-r="seated">
                    0 of 8
                  </span>{" "}
                  seated
                </span>
              </div>
              <div className="s">
                fee vault
                <span className="ticks" data-r="ticks">
                  {Array.from({ length: 8 }, (_, i) => (
                    <i key={i} />
                  ))}
                </span>
              </div>
              <div className="s legend">
                <i />
                one dot = <span className="m">$0.10</span> of a real token
              </div>
              <div className="n">
                {night.real && night.id !== null ? (
                  <Link href={`/table/${night.id}`}>
                    {night.title} · last night drafted <span aria-hidden="true">→</span>
                  </Link>
                ) : (
                  "Example night · prices illustrative"
                )}
              </div>
            </div>
            <div className="lp-cap lp-cap-r" aria-live="off">
              <div className="t" data-r="odds">
                Rips when the 8th seat sells
              </div>
              <div className="s pk1" data-r="pk1">
                &nbsp;
              </div>
              <div className="s pk2 m" data-r="pk2">
                &nbsp;
              </div>
            </div>
            <div className="lp-tip" data-r="tip" role="tooltip" />
            <button className="lp-replay" data-r="replay" type="button" hidden>
              Replay
            </button>
          </div>
          <p className="sr">
            {night.real ? `The last night drafted on devnet, ${night.title}: ` : "An example night: "}
            eight players take seats by private payment; the 24-card pack rips with six cards sealed as slabs; in snake order each pick pours that card&apos;s value into the picker&apos;s pile.
            {chase ? ` At pick ${chase.n}, ${chase.handle} opens Slab ${chase.fromSlab}: the Chase, ${chase.amountText} ${chase.token} worth $${chase.usd.toFixed(2)}.` : ""}
            {best ? ` ${best[0]} leaves with the biggest haul, $${best[1].toFixed(2)}.` : ""}
          </p>
        </section>
      </main>
    </>
  );
}
