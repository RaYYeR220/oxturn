"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLobby } from "@/hooks/house";
import { usd } from "@/lib/format";
import { Empty, Num, Spinner } from "@/components/ui";

export function HowVerifyWorks() {
  return (
    <ol className="howto">
      <li>
        <b>Seed → pack.</b> When the eighth seat sells, MagicBlock VRF writes a 32-byte seed into the table inside the private rollup. The pack (which token each card holds, how much, which six are slabs), the seat order and a salt are all computed from that seed and the oracle prices at the deal, with the same code you run here.
      </li>
      <li>
        <b>Commitment before the first pick.</b> At the deal the table posts sha256 of the salt, the seat order and every card (mint, amount, tier, sealed), and commits that table to Solana before anyone picks. The slab contents stay inside the enclave.
      </li>
      <li>
        <b>Seed published at the close.</b> When the night closes the seed and salt are written to the table on Solana. This page reads them, re-derives the pack and the order, recomputes the commitment, and checks every pick against the snake.
      </li>
    </ol>
  );
}

export function VerifyIndex() {
  const { data: lobby } = useLobby(5000);
  const [id, setId] = useState("");
  const router = useRouter();
  return (
    <div className="wrap">
      <header className="page-head">
        <h1 className="h1">Verify a night</h1>
        <p className="lede">Every closed night publishes its seed on Solana. Re-derive the whole pack from it, in your browser, from public data only.</p>
      </header>
      <form
        className="verify-form"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(id);
          if (Number.isInteger(n) && n >= 0) router.push(`/verify/${n}`);
        }}
      >
        <label htmlFor="table-id" className="small muted">
          Table number
        </label>
        <div className="row gap-xs">
          <input id="table-id" className="input num" inputMode="numeric" pattern="[0-9]*" value={id} onChange={(e) => setId(e.target.value.replace(/\D/g, ""))} placeholder="2" />
          <button type="submit" className="btn btn-accent" disabled={!id}>
            Verify
          </button>
        </div>
      </form>

      <section className="section">
        <div className="section-title">
          <h2>Recently closed</h2>
        </div>
        {!lobby ? (
          <Empty>
            <Spinner /> Reading the tables…
          </Empty>
        ) : lobby.recent.length ? (
          <ol className="closed">
            {lobby.recent.map((t) => (
              <li key={t.id} className="closed-row">
                <Link href={`/verify/${t.id}`} className="closed-id">
                  Table {t.id}
                </Link>
                <span className="closed-pack">
                  pack <Num>{t.packValue ? usd(t.packValue) : "·"}</Num>
                </span>
                <span className="closed-best small muted">{t.seed ? <Num>seed {t.seed.slice(0, 16)}…</Num> : "seed not published yet"}</span>
                <span />
                <Link href={`/verify/${t.id}`} className="closed-verify small">
                  Verify
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <Empty>No night has closed yet.</Empty>
        )}
      </section>

      <section className="section">
        <div className="section-title">
          <h2>How this works</h2>
        </div>
        <HowVerifyWorks />
      </section>
    </div>
  );
}
