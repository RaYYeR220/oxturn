"use client";
import "@/lib/polyfill";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AccountLayout } from "@solana/spl-token";
import { isMagicAtaTokenAccount } from "@magicblock-labs/ephemeral-rollups-sdk";
import { ox, playerKey, rollupAsPlayer } from "@/lib/chain";
import { house } from "@/lib/house";
import { usePresence } from "@/hooks/house";

export interface Balances {
  /** Private test USDC inside the rollup (null: no private balance yet). */
  usdc: bigint | null;
  /** Private balance per catalogue token (0 when none). */
  tokens: bigint[];
  /** Test USDC in the player's ordinary Solana token account. */
  solanaUsdc: bigint;
  /** Lamports on Solana. */
  sol: number;
}

export type WelcomeState = { stage: "idle" | "minting" | "opening" | "done" } | { stage: "error"; error: string };

interface Ctx {
  me: string | null;
  balances: Balances | null;
  /** The House has minted test USDC and opened the private balance. */
  welcomed: boolean | null;
  welcome: WelcomeState;
  getWelcome: () => Promise<void>;
  refresh: () => Promise<void>;
}

const PlayerCtx = createContext<Ctx | null>(null);

async function readBalances(): Promise<Balances> {
  const o = ox();
  const owner = playerKey().publicKey;
  const mints = [o.usdcMint, ...o.mints];
  const atas = mints.map((m) => o.ata(owner, m));
  const er = await rollupAsPlayer();
  const [infos, baseUsdc, sol] = await Promise.all([
    er.getMultipleAccountsInfo(atas, "confirmed"),
    o.base.getAccountInfo(o.usdcAta(owner), "confirmed").catch(() => null),
    o.base.getBalance(owner, "confirmed").catch(() => 0),
  ]);
  // A private balance is a Magic token account; anything else at that address is the rollup's copy of Solana.
  const priv = infos.map((a) => (a && isMagicAtaTokenAccount(a.data) ? AccountLayout.decode(a.data).amount : null));
  return {
    usdc: priv[0],
    tokens: priv.slice(1).map((x) => x ?? 0n),
    solanaUsdc: baseUsdc && baseUsdc.data.length >= 165 ? AccountLayout.decode(baseUsdc.data).amount : 0n,
    sol,
  };
}

/** One in-browser player for the whole app: one key, one balance poll, one welcome. */
export function PlayerProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<string | null>(null);
  const [balances, setBalances] = useState<Balances | null>(null);
  const [welcome, setWelcome] = useState<WelcomeState>({ stage: "idle" });
  const busy = useRef(false);

  useEffect(() => {
    setMe(playerKey().publicKey.toBase58());
  }, []);
  usePresence(me);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      setBalances(await readBalances());
    } catch {
      /* the rollup session could not be opened; keep the last reading */
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (!me) return;
    void refresh();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [me, refresh]);

  const getWelcome = useCallback(async () => {
    if (!me) return;
    setWelcome({ stage: "minting" });
    try {
      await house.welcome(me);
      setWelcome({ stage: "opening" });
      for (let i = 0; i < 40; i++) {
        const b = await readBalances().catch(() => null);
        if (b) setBalances(b);
        if (b && b.usdc !== null) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
      setWelcome({ stage: "done" });
    } catch (e) {
      setWelcome({ stage: "error", error: (e as Error).message });
    }
  }, [me]);

  const welcomed = balances ? balances.usdc !== null || balances.solanaUsdc > 0n : null;

  return <PlayerCtx.Provider value={{ me, balances, welcomed, welcome, getWelcome, refresh }}>{children}</PlayerCtx.Provider>;
}

export function usePlayer(): Ctx {
  const c = useContext(PlayerCtx);
  if (!c) throw new Error("usePlayer outside PlayerProvider");
  return c;
}
