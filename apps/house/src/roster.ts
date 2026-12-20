/** The regulars: house-run players who fill seats and pick with a style of their own. */
import type { Keypair } from "@solana/web3.js";
import type { RollupSession } from "./context.ts";

export type Style = "greedy" | "slab hunter" | "ev" | "collector";

export interface Regular {
  name: string;
  style: Style;
  /** Only sits in at all-regulars nights. */
  eighth: boolean;
  key: Keypair;
  address: string;
  session: RollupSession;
  /** Serialises this regular's money moves and seat taking. */
  queue: Promise<unknown>;
}

export const roster = new Map<string, Regular>();

export function regularOf(address: string): Regular | undefined {
  return roster.get(address);
}

export function nameOf(address: string): string | null {
  return roster.get(address)?.name ?? null;
}

export function isRegular(address: string): boolean {
  return roster.has(address);
}
