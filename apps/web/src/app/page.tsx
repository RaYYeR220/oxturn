import Link from "next/link";
import { Mark } from "@/components/mark";

export default function Home() {
  return (
    <main className="splash">
      <div className="splash-inner">
        <p className="wordmark">
          <Mark /> Oxturn
        </p>
        <h1 className="splash-title">Eight seats. One pack. You pick.</h1>
        <p className="lede">
          Eight players chip in $20 each to open one pack of real tokens. Draft in snake order, ten seconds a pick. Six cards stay sealed until someone gambles on them.
        </p>
        <div className="row gap-sm">
          <Link className="btn btn-accent" href="/lobby">
            Take a seat
          </Link>
          <Link className="btn" href="/how">
            How it works
          </Link>
        </div>
        <p className="small muted">Live on Solana devnet · sealed by MagicBlock VRF in a private rollup</p>
      </div>
    </main>
  );
}
