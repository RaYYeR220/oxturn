"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { AccountLayout, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { CATALOGUE } from "@oxturn/sdk";
import { usePrices } from "@/hooks/chain";
import { useLeaderboard } from "@/hooks/house";
import { deployment, ox, playerKey } from "@/lib/chain";
import { myNights, tokenAmount, usd, usdSigned, valueOf } from "@/lib/format";
import { house, type ApiTable } from "@/lib/house";
import { NeedsSol, withdraw } from "@/lib/play";
import { usePlayer } from "@/components/player";
import { AddrLink, Empty, Num, SigLink, Spinner, TokenDot } from "@/components/ui";

type W =
  | { stage: "idle" }
  | { stage: "signing" }
  | { stage: "landing" }
  | { stage: "done"; sig: string; ata: string; amount: bigint | null }
  | { stage: "error"; error: string; needsSol?: boolean };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const USDC = { symbol: "USDC", label: "tUSDC", decimals: 6 };

/** The player's ordinary Solana token accounts: where withdrawals land. */
function useOnSolana(owner: string | null, bump: number) {
  const [rows, setRows] = useState<{ key: number; ata: string; amount: bigint }[] | null>(null);
  useEffect(() => {
    if (!owner) return;
    let alive = true;
    const load = async () => {
      const o = ox();
      const me = new PublicKey(owner);
      const mints = [o.usdcMint, ...o.mints];
      const atas = mints.map((m) => getAssociatedTokenAddressSync(m, me));
      const infos = await o.base.getMultipleAccountsInfo(atas, "confirmed").catch(() => null);
      if (!alive || !infos) return;
      setRows(
        infos
          .map((info, i) => ({ key: i - 1, ata: atas[i].toBase58(), amount: info && info.data.length >= 165 ? AccountLayout.decode(info.data).amount : 0n }))
          .filter((r) => r.amount > 0n),
      );
    };
    void load();
    const t = setInterval(load, 15_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [owner, bump]);
  return rows;
}

/** Nights this player sat at: what this browser remembers plus what the House lists. */
function useMyNights(me: string | null) {
  const [rows, setRows] = useState<ApiTable[] | null>(null);
  useEffect(() => {
    if (!me) return;
    let alive = true;
    const load = async () => {
      const lobby = await house.tables().catch(() => null);
      const listed = lobby ? [...lobby.open, ...lobby.live, ...lobby.recent].filter((t) => t.seats.some((s) => s.player === me)).map((t) => t.id) : [];
      const ids = [...new Set([...myNights(me), ...listed])].sort((a, b) => b - a).slice(0, 30);
      const tables = await Promise.all(ids.map((id) => house.table(id).then((r) => r.table).catch(() => null)));
      if (alive) setRows(tables.filter((t): t is ApiTable => !!t && t.seats.some((s) => s.player === me)));
    };
    void load();
    const t = setInterval(load, 10_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [me]);
  return rows;
}

function WithdrawButton({ mint, amount, decimals, w, setW, onDone }: { mint: PublicKey; amount: bigint; decimals: number; w: W; setW: (w: W) => void; onDone: () => void }) {
  const run = async () => {
    try {
      const { sig } = await withdraw(mint, amount, (s) => setW({ stage: s }));
      const dest = getAssociatedTokenAddressSync(mint, playerKey().publicKey);
      for (let i = 0; i < 30; i++) {
        const b = await ox().base.getTokenAccountBalance(dest, "confirmed").catch(() => null);
        if (b && b.value.amount !== "0") {
          setW({ stage: "done", sig, ata: dest.toBase58(), amount: BigInt(b.value.amount) });
          onDone();
          return;
        }
        await sleep(1000);
      }
      setW({ stage: "done", sig, ata: dest.toBase58(), amount: null });
      onDone();
    } catch (e) {
      setW({ stage: "error", error: (e as Error).message.split("\n")[0].slice(0, 240), needsSol: e instanceof NeedsSol });
    }
  };
  const busy = w.stage === "signing" || w.stage === "landing";
  return (
    <div className="withdraw">
      {w.stage === "done" ? null : (
        <button type="button" className="btn btn-sm" disabled={busy || amount === 0n} onClick={() => void run()}>
          {busy ? <Spinner /> : null}
          {w.stage === "signing" ? "Signing" : w.stage === "landing" ? "Landing on Solana" : w.stage === "error" ? "Try again" : "Withdraw to Solana"}
        </button>
      )}
      {w.stage === "done" ? (
        <span className="small">
          On Solana ✓ {w.amount !== null ? <Num>{tokenAmount(w.amount, decimals)}</Num> : null} <SigLink sig={w.sig} />
        </span>
      ) : null}
      {w.stage === "error" ? <span className="small fail">{w.error}</span> : null}
    </div>
  );
}

export function CollectionView() {
  const p = usePlayer();
  const prices = usePrices();
  const [ws, setWs] = useState<Record<number, W>>({});
  const [bump, setBump] = useState(0);
  const onSolana = useOnSolana(p.me, bump);
  const nights = useMyNights(p.me);
  const board = useLeaderboard();
  const mine = board?.find((r) => r.player === p.me) ?? null;
  const b = p.balances;
  const o = ox();
  const setW = (k: number) => (w: W) => setWs((s) => ({ ...s, [k]: w }));
  const done = () => {
    setBump((x) => x + 1);
    void p.refresh();
  };

  const held = b ? CATALOGUE.map((c, i) => ({ c, i, amount: b.tokens[i] ?? 0n })).filter((r) => r.amount > 0n || (ws[r.i] && ws[r.i].stage !== "idle")) : [];
  const worth = b && prices ? held.reduce((a, r) => a + valueOf(r.i, r.amount, prices[r.i] ?? 0n), 0n) : null;
  const solShort = b !== null && b.sol < 6_000_000;

  return (
    <div className="wrap">
      <header className="page-head">
        <h1 className="h1">Collection</h1>
        <p className="lede">What you drafted sits in your private balance inside the rollup: readable only with your key, valued here at live oracle prices. Withdraw any of it to your own Solana account.</p>
      </header>

      <section className="section">
        <div className="section-title">
          <h2>Private balance</h2>
          <span className="small muted">{worth !== null ? <>tokens worth <Num>{usd(worth)}</Num> at live prices</> : "inside the private rollup"}</span>
        </div>
        {!p.me || !b ? (
          <Empty>
            <Spinner /> Opening your rollup session…
          </Empty>
        ) : (
          <div className="ledger">
            <div className="lrow lhead" aria-hidden="true">
              <span>Token</span>
              <span className="r">Amount</span>
              <span className="r">Price now</span>
              <span className="r">Value now</span>
              <span className="r">Move</span>
            </div>
            <div className="lrow">
              <span className="tok">
                <TokenDot symbol="usdc" /> {USDC.label} <span className="small muted">test USDC</span>
              </span>
              <span className="r">{b.usdc !== null ? <Num>{tokenAmount(b.usdc, 6)}</Num> : <span className="muted small">not opened</span>}</span>
              <span className="r">
                <Num>$1.00</Num>
              </span>
              <span className="r">{b.usdc !== null ? <Num>{usd(b.usdc)}</Num> : "·"}</span>
              <span className="r">
                {b.usdc === null ? (
                  p.welcomed === false ? (
                    <button type="button" className="btn btn-sm btn-accent" onClick={() => void p.getWelcome()} disabled={p.welcome.stage === "minting" || p.welcome.stage === "opening"}>
                      Get $100 test USDC
                    </button>
                  ) : (
                    <span className="small muted">opens with your first seat</span>
                  )
                ) : b.usdc > 0n || (ws[-1] && ws[-1].stage !== "idle") ? (
                  <WithdrawButton mint={o.usdcMint} amount={b.usdc} decimals={6} w={ws[-1] ?? { stage: "idle" }} setW={setW(-1)} onDone={done} />
                ) : (
                  <span className="small muted">pays for seats</span>
                )}
              </span>
            </div>
            {held.map(({ c, i, amount }) => {
              const price = prices?.[i] ?? 0n;
              return (
                <div className="lrow" key={c.symbol}>
                  <span className="tok">
                    <TokenDot symbol={c.symbol} /> {c.symbol} <span className="small muted">{c.name}</span>
                  </span>
                  <span className="r">
                    <Num>{tokenAmount(amount, c.decimals)}</Num>
                  </span>
                  <span className="r">{price > 0n ? <Num>{unit(price, c.expo)}</Num> : "·"}</span>
                  <span className="r">{price > 0n ? <Num>{usd(valueOf(i, amount, price))}</Num> : "·"}</span>
                  <span className="r">
                    <WithdrawButton mint={o.mints[i]} amount={amount} decimals={c.decimals} w={ws[i] ?? { stage: "idle" }} setW={setW(i)} onDone={done} />
                  </span>
                </div>
              );
            })}
            {held.length === 0 ? <p className="lrow-empty small muted">No tokens yet. Draft a night and every card you pick lands here.</p> : null}
          </div>
        )}
        {solShort && held.length ? (
          <p className="small muted note">
            Withdrawing is a Solana transaction, paid in devnet SOL (about 0.006 per token, most of it the rent of your Solana token account). This player holds <Num>{((b?.sol ?? 0) / 1e9).toFixed(4)}</Num> SOL; send a little to <AddrLink address={p.me ?? ""} /> to withdraw.
          </p>
        ) : null}
      </section>

      {onSolana && onSolana.length ? (
        <section className="section">
          <div className="section-title">
            <h2>On Solana</h2>
            <span className="small muted">ordinary token accounts in your name</span>
          </div>
          <div className="ledger">
            {onSolana.map((r) => {
              const spec = r.key < 0 ? { symbol: "USDC", name: "test USDC", decimals: 6 } : CATALOGUE[r.key];
              return (
                <div className="lrow lrow-3" key={r.ata}>
                  <span className="tok">
                    <TokenDot symbol={spec.symbol} /> {r.key < 0 ? "tUSDC" : spec.symbol}
                  </span>
                  <span className="r">
                    <Num>{tokenAmount(r.amount, spec.decimals)}</Num>
                  </span>
                  <span className="r">
                    <AddrLink address={r.ata} />
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="section">
        <div className="section-title">
          <h2>Your nights</h2>
          {mine ? (
            <span className="small muted">
              <Num>{mine.nights}</Num> night{mine.nights === 1 ? "" : "s"} · paid <Num>{usd(mine.paid)}</Num> · drafted <Num>{usd(mine.haul)}</Num> · <Num>{usdSigned(mine.net)}</Num> at the deal prices
            </span>
          ) : null}
        </div>
        {!nights ? (
          <Empty>
            <Spinner /> Looking up your nights…
          </Empty>
        ) : nights.length === 0 ? (
          <Empty>
            You have not taken a seat yet. <Link href="/lobby">Pick a table</Link>.
          </Empty>
        ) : (
          <ol className="closed">
            {nights.map((t) => {
              const seat = t.seats.find((s) => s.player === p.me)!;
              const paid = BigInt(t.seatPrice) + BigInt(t.seatFee);
              const haul = seat.haulValue ? BigInt(seat.haulValue) : null;
              const cards = (t.cards ?? []).filter((c) => c.pickedBy === seat.seat).sort((a, b2) => (a.pickNo ?? 0) - (b2.pickNo ?? 0));
              return (
                <li key={t.id} className="closed-row">
                  <Link href={`/table/${t.id}`} className="closed-id">
                    Table {t.id}
                  </Link>
                  <span className="closed-pack small muted">{t.status}</span>
                  <span className="closed-best">
                    {cards.map((c) => (
                      <span key={c.index} className="haul-card">
                        <TokenDot symbol={c.symbol} />
                        <Num>{c.slot !== null && c.amount ? tokenAmount(BigInt(c.amount), CATALOGUE[c.slot].decimals) : ""}</Num> {c.symbol}
                        {c.sealed ? <span className="muted"> · slab</span> : null}
                      </span>
                    ))}
                  </span>
                  <span className="closed-ago">
                    {haul !== null ? (
                      <>
                        <Num>{usd(haul)}</Num> <Num className={`small ${haul >= paid ? "pos" : "neg"}`}>{usdSigned(haul - paid)}</Num>
                      </>
                    ) : (
                      <span className="small muted">paid {usd(paid)}</span>
                    )}
                  </span>
                  {t.statusCode === 5 ? (
                    <Link href={`/verify/${t.id}`} className="closed-verify small">
                      Verify
                    </Link>
                  ) : (
                    <span />
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>
      <p className="small muted">
        Seat money and fees: the fee vault <AddrLink address={deployment.feeVault} /> receives the 2.5% platform fee of every seat.
      </p>
    </div>
  );
}

function unit(priceRaw: bigint, expo: number): string {
  const n = Number(priceRaw) / 10 ** expo;
  if (n >= 1) return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `$${n.toLocaleString("en-US", { maximumSignificantDigits: 4 })}`;
}
