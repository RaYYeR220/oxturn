"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { deployment, explorerAddress } from "@/lib/chain";
import { exportPlayerKey } from "@/lib/chain";
import { short, usd } from "@/lib/format";
import { Mark } from "./mark";
import { usePlayer } from "./player";
import { Num, Spinner } from "./ui";

const LINKS = [
  { href: "/lobby", label: "Lobby" },
  { href: "/how", label: "How it works" },
  { href: "/verify", label: "Verify" },
  { href: "/collection", label: "Collection" },
];

function Identity() {
  const p = usePlayer();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  if (!p.me) return <span className="chip chip-ghost">Guest</span>;
  const b = p.balances;
  const copy = async (what: string, text: string) => {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  };
  const busy = p.welcome.stage === "minting" || p.welcome.stage === "opening";
  return (
    <div className="identity" ref={ref}>
      {p.welcomed === false ? (
        <button type="button" className="btn btn-sm btn-accent" onClick={() => void p.getWelcome()} disabled={busy}>
          {busy ? <Spinner /> : null}
          {p.welcome.stage === "minting" ? "Minting on Solana" : p.welcome.stage === "opening" ? "Opening your private balance" : "Get $100 test USDC"}
        </button>
      ) : null}
      <button type="button" className="chip" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="chip-dot" aria-hidden="true" />
        <Num>{short(p.me)}</Num>
        {b && b.usdc !== null ? (
          <span className="chip-bal">
            <Num>{usd(b.usdc)}</Num> private
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="menu" role="dialog" aria-label="Your player">
          <p className="menu-title">Guest player</p>
          <p className="small muted">A key made in this browser. It signs your seats and picks; nobody else holds it.</p>
          <dl className="kv">
            <dt>Address</dt>
            <dd>
              <a href={explorerAddress(p.me)} target="_blank" rel="noreferrer">
                <Num>{short(p.me, 6)}</Num>
              </a>
            </dd>
            <dt>Private balance</dt>
            <dd>{b ? b.usdc !== null ? <Num>{usd(b.usdc)}</Num> : <span className="muted">not opened yet</span> : <Spinner />}</dd>
            <dt>On Solana</dt>
            <dd>{b ? <Num>{usd(b.solanaUsdc)}</Num> : <Spinner />} test USDC</dd>
          </dl>
          {p.welcome.stage === "error" ? <p className="small fail">{p.welcome.error}</p> : null}
          <div className="row gap-xs flex-wrap">
            <button type="button" className="btn btn-sm" onClick={() => void copy("address", p.me!)}>
              {copied === "address" ? "Copied" : "Copy address"}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void copy("key", exportPlayerKey())}>
              {copied === "key" ? "Copied" : "Export key"}
            </button>
            <Link className="btn btn-sm" href="/collection" onClick={() => setOpen(false)}>
              Collection
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function Nav() {
  const path = usePathname();
  return (
    <header className="nav">
      <div className="nav-inner">
        <Link href="/" className="wordmark" aria-label="Oxturn home">
          <Mark /> Oxturn
        </Link>
        <nav className="nav-links" aria-label="Main">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={`nav-link ${path === l.href || path.startsWith(`${l.href}/`) ? "is-active" : ""}`}>
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="nav-right">
          <span className="net-badge" title="Solana devnet, MagicBlock private ephemeral rollup (Intel TDX)">
            <span className="net-dot" aria-hidden="true" />
            devnet · private rollup
          </span>
          <Identity />
        </div>
      </div>
    </header>
  );
}

const REPO = "https://github.com/RaYYeR220/oxturn";

export function Footer() {
  return (
    <footer className="footer">
      <div className="footer-inner">
        <span className="footer-brand">
          <span className="wordmark">
            <Mark size={18} /> Oxturn
          </span>
          <span className="small muted">Draft night on Solana, sealed by MagicBlock VRF in a private rollup.</span>
        </span>
        <span className="footer-links small">
          <a href={REPO} target="_blank" rel="noreferrer">
            GitHub
          </a>
          <a href={`${REPO}/blob/main/JUDGES.md`} target="_blank" rel="noreferrer">
            For judges
          </a>
          <a href={explorerAddress(deployment.programId)} target="_blank" rel="noreferrer" title={deployment.programId}>
            Program <Num>{short(deployment.programId)}</Num>
          </a>
          <a href={explorerAddress(deployment.feeVault)} target="_blank" rel="noreferrer" title={deployment.feeVault}>
            Fee vault <Num>{short(deployment.feeVault)}</Num>
          </a>
          <span className="net-badge" title="Solana devnet, MagicBlock private ephemeral rollup (Intel TDX)">
            <span className="net-dot" aria-hidden="true" />
            devnet
          </span>
        </span>
      </div>
    </footer>
  );
}
