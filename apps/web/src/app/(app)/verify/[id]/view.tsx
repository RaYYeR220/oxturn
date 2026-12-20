"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CATALOGUE, NONE, SEATS, STATUS, TIER, deal, verifyNight, type VerifyReport } from "@oxturn/sdk";
import { useWho } from "@/hooks/house";
import { Connection } from "@solana/web3.js";
import { PUBLIC_DEVNET_RPC, explorerTx, rollupPublic, timedFetch, verifierOx } from "@/lib/chain";
import { hex, tokenAmount, usd } from "@/lib/format";
import { usePlayer } from "@/components/player";
import { TierMark } from "@/components/table-parts";
import { AddrLink, Check, Empty, Num, Spinner, TokenDot } from "@/components/ui";
import { HowVerifyWorks } from "../view";

type State = { stage: "running" } | { stage: "done"; report: VerifyReport; ms: number } | { stage: "error"; error: string };
type History = VerifyReport["solanaHistory"];

/** The table's Solana history from a second RPC, for when the first one has none to give. */
async function historyFrom(rpc: string, address: VerifyReport["table"]): Promise<History> {
  const conn = new Connection(rpc, { commitment: "confirmed", fetch: timedFetch(15_000) });
  const sigs = await conn.getSignaturesForAddress(address, { limit: 50 });
  return sigs.reverse().map((s) => ({ signature: s.signature, slot: s.slot, time: s.blockTime ?? null }));
}

export function VerifyNight({ id }: { id: number }) {
  const [s, setS] = useState<State>({ stage: "running" });
  const p = usePlayer();
  const whoAddr = useWho(p.me);
  const [history, setHistory] = useState<History | null>(null);
  const run = useCallback(async () => {
    setS({ stage: "running" });
    setHistory(null);
    const t0 = performance.now();
    try {
      const report = await verifyNight(verifierOx(), id, rollupPublic());
      setS({ stage: "done", report, ms: Math.round(performance.now() - t0) });
      if (report.solanaHistory.length) setHistory(report.solanaHistory);
      else setHistory(await historyFrom(PUBLIC_DEVNET_RPC, report.table).catch(() => []));
    } catch (e) {
      setS({ stage: "error", error: (e as Error).message });
    }
  }, [id]);
  useEffect(() => {
    void run();
  }, [run]);

  const r = s.stage === "done" ? s.report : null;
  const v = r?.view ?? null;
  const re = useMemo(() => {
    if (!v || v.status !== STATUS.CLOSED) return null;
    const slots = CATALOGUE.map((c, i) => ({ decimals: c.decimals, expo: c.expo, kind: c.kind, priceRaw: v.dealPrices[i], active: v.dealPrices[i] > 0n }));
    const target = (v.seatPrice * BigInt(SEATS) * BigInt(v.rtpBps)) / 10_000n;
    try {
      return deal(v.seed, target, slots);
    } catch {
      return null;
    }
  }, [v]);

  return (
    <div className="wrap">
      <header className="page-head">
        <p className="eyebrow">
          <Link href="/verify">Verify</Link> / Table {id}
        </p>
        <h1 className="h1">Table {id}</h1>
        <p className="lede">
          {s.stage === "running" ? (
            <>
              <Spinner /> Reading the table from Solana and re-deriving the pack in this browser…
            </>
          ) : s.stage === "error" ? (
            <span className="fail">{s.error}</span>
          ) : r!.ok ? (
            <>
              <span className="verdict verdict-ok">✓ Verified</span> Every check passed, re-derived in this browser in <Num>{s.ms} ms</Num> from public data.
            </>
          ) : (
            <>
              <span className="verdict verdict-fail">✗ Not verified</span> {v && v.status !== STATUS.CLOSED ? "This night has not closed yet; its seed is still sealed in the private rollup." : "At least one check failed."}
            </>
          )}
        </p>
        <div className="row gap-xs">
          <button type="button" className="btn btn-sm" onClick={() => void run()} disabled={s.stage === "running"}>
            Run again
          </button>
          <Link className="btn btn-sm" href={`/table/${id}`}>
            Open the table
          </Link>
        </div>
      </header>

      {r && v ? (
        <>
          <section className="section">
            <div className="section-title">
              <h2>Checks</h2>
              <span className="small muted">read from {r.source === "solana" ? "Solana" : "the private rollup"}</span>
            </div>
            <ol className="checks">
              {r.checks.map((c) => (
                <li key={c.name} className="check-row">
                  <Check ok={c.ok} />
                  <span className="check-name">{c.name}</span>
                  <Num className="check-detail small muted">{c.detail}</Num>
                </li>
              ))}
            </ol>
          </section>

          <section className="section">
            <div className="section-title">
              <h2>The record</h2>
            </div>
            <dl className="kv kv-wide">
              <dt>Table account</dt>
              <dd>
                <AddrLink address={r.table.toBase58()} label={undefined} />
              </dd>
              <dt>Seed</dt>
              <dd>{v.status === STATUS.CLOSED ? <Num className="break">{hex(v.seed)}</Num> : <span className="muted">sealed until the close</span>}</dd>
              <dt>Salt</dt>
              <dd>{v.status === STATUS.CLOSED ? <Num className="break">{hex(v.salt)}</Num> : <span className="muted">sealed until the close</span>}</dd>
              <dt>Commitment</dt>
              <dd>
                <Num className="break">{hex(v.commitment)}</Num>
              </dd>
              <dt>Seat order</dt>
              <dd>
                {v.order.map((seat, pos) => (
                  <span key={pos} className="order-chip">
                    <Num>{pos + 1}</Num> {whoAddr(v.seats[seat]?.toBase58())?.label ?? `seat ${seat + 1}`}
                  </span>
                ))}
              </dd>
              <dt>Pack</dt>
              <dd>
                <Num>{usd(v.packValue)}</Num> <span className="muted">at the deal prices · slabs</span> <Num>{usd(v.slabsValue)}</Num>
              </dd>
            </dl>
          </section>

          {v.status === STATUS.CLOSED ? (
            <section className="section">
              <div className="section-title">
                <h2>The pack, re-derived from the seed</h2>
                <span className="small muted">table order · each row compared with what the table recorded</span>
              </div>
              <div className="ledger">
                <div className="lrow lrow-6 lhead" aria-hidden="true">
                  <span>#</span>
                  <span>Card</span>
                  <span className="r">Amount</span>
                  <span className="r">Value at the deal</span>
                  <span>Drafted by</span>
                  <span className="r">Match</span>
                </div>
                {v.cards.map((c, i) => {
                  const d = re?.cards[i];
                  const spec = c.slot !== NONE ? CATALOGUE[c.slot] : null;
                  const ok = !!d && d.slot === c.slot && d.amount === c.amount && d.tier === c.tier && d.sealed === c.sealed;
                  return (
                    <div className="lrow lrow-6" key={i}>
                      <Num className="muted">{i + 1}</Num>
                      <span className="tok">
                        <TokenDot symbol={spec?.symbol} /> {spec?.symbol}
                        <TierMark tier={c.tier} />
                        {c.sealed ? <span className="small muted">slab</span> : null}
                      </span>
                      <span className="r">
                        <Num>{spec ? tokenAmount(c.amount, spec.decimals) : ""}</Num>
                      </span>
                      <span className="r">
                        <Num>{usd(c.value)}</Num>
                      </span>
                      <span className="small">
                        {c.pickedBy !== NONE ? (
                          <>
                            <Num>#{c.pickNo + 1}</Num> {whoAddr(v.seats[c.pickedBy]?.toBase58())?.label}
                          </>
                        ) : (
                          "·"
                        )}
                      </span>
                      <span className="r">
                        <Check ok={ok} />
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="small muted">
                Chase: {v.cards.filter((c) => c.tier === TIER.CHASE).map((c) => `${CATALOGUE[c.slot]?.symbol} ${usd(c.value)}`).join(", ")} · deal prices posted on the table: {CATALOGUE.map((c, i) => `${c.symbol} ${(Number(v.dealPrices[i]) / 10 ** c.expo).toPrecision(5)}`).join(" · ")}
              </p>
            </section>
          ) : null}

          <section className="section">
            <div className="section-title">
              <h2>On Solana</h2>
              <span className="small muted">every base-layer transaction that touched the table, oldest first</span>
            </div>
            {history === null ? (
              <Empty>
                <Spinner /> Reading the table&apos;s history on Solana…
              </Empty>
            ) : history.length ? (
              <ol className="history">
                {history.map((h) => (
                  <li key={h.signature}>
                    <a href={explorerTx(h.signature)} target="_blank" rel="noreferrer">
                      <Num>{h.signature.slice(0, 20)}…</Num>
                    </a>
                    <span className="small muted">
                      slot <Num>{h.slot}</Num>
                      {h.time ? ` · ${new Date(h.time * 1000).toLocaleString("en-GB", { hour12: false })}` : ""}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty>No Solana history found for this table.</Empty>
            )}
          </section>
        </>
      ) : null}

      <section className="section">
        <div className="section-title">
          <h2>How this works</h2>
        </div>
        <HowVerifyWorks />
      </section>
    </div>
  );
}
