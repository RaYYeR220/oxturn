"use client";
import type { ReactNode } from "react";
import { explorerAddress, explorerTx } from "@/lib/chain";
import { short, tokVar } from "@/lib/format";

/** A real number: prices, amounts, slots, signatures. */
export function Num({ children, className = "", title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span className={`num ${className}`} title={title}>
      {children}
    </span>
  );
}

export function TokenDot({ symbol }: { symbol: string | null | undefined }) {
  return <span className="tok-dot" style={{ background: tokVar(symbol) }} aria-hidden="true" />;
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

/** A transaction link: Solana devnet, or the private rollup (whose transactions outsiders may see redacted). */
export function SigLink({ sig, layer = "solana", label }: { sig: string; layer?: "solana" | "rollup"; label?: string }) {
  return (
    <a className="sig" href={explorerTx(sig, layer)} target="_blank" rel="noreferrer" title={layer === "rollup" ? "Private rollup transaction" : "Solana devnet transaction"}>
      {label ? <span className="sig-label">{label}</span> : null}
      <Num>{short(sig, 5)}</Num>
      <span className="sig-layer">{layer === "rollup" ? "private rollup" : "Solana"}</span>
    </a>
  );
}

export function AddrLink({ address, layer = "solana", label }: { address: string; layer?: "solana" | "rollup"; label?: string }) {
  return (
    <a className="addr" href={explorerAddress(address, layer)} target="_blank" rel="noreferrer">
      {label ?? <Num>{short(address)}</Num>}
    </a>
  );
}

/** A draining ring: `frac` of the circle left, 1 → 0. */
export function Ring({ frac, size = 64, stroke = 3, children, tone = "ink" }: { frac: number; size?: number; stroke?: number; children?: ReactNode; tone?: "ink" | "accent" }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const f = Math.max(0, Math.min(1, frac));
  return (
    <span className={`ring ring-${tone}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--hairline-strong)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeDasharray={`${c * f} ${c}`}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      {children !== undefined ? <span className="ring-label">{children}</span> : null}
    </span>
  );
}

export function Check({ ok }: { ok: boolean }) {
  return (
    <span className={`check ${ok ? "check-ok" : "check-fail"}`} aria-label={ok ? "passed" : "failed"}>
      {ok ? "✓" : "✗"}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
