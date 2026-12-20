import { PublicKey } from "@solana/web3.js";
import idl from "./idl/oxturn.json" with { type: "json" };

export const PROGRAM_ID = new PublicKey((idl as { address: string }).address);

export const SEATS = 8;
export const ROUNDS = 3;
export const CARDS = SEATS * ROUNDS;
export const SLOTS = 10;
export const RARES = 5;
export const COMMONS = CARDS - 1 - RARES;
export const SEALED_RARES = 2;
export const SEALED_COMMONS = 3;
export const SLABS = 1 + SEALED_RARES + SEALED_COMMONS;
export const CHASE_BPS = 3000n;
export const RARES_BPS = 3000n;
export const COMMONS_BPS = 4000n;
export const JITTER_MIN = 700n;
export const JITTER_MAX = 1300n;
export const USD_DECIMALS = 6;
export const NONE = 255;

/** Seat money pays this platform fee (bps) on its way into the rollup. */
export const PLATFORM_FEE_BPS = 250n;
/** The referee crank wakes this often (rollup blocks); a manual timed-out pick waits this much longer. */
export const REFEREE_INTERVAL_SLOTS = 50;
export const FALLBACK_GRACE_SLOTS = 1000;
/** A full table that isn't dealt this many rollup blocks after its eighth seat can be refunded by anyone. */
export const STUCK_SLOTS = 60_000;

export const TIER = { COMMON: 0, RARE: 1, CHASE: 2 } as const;
export const TIER_NAME: Record<number, string> = { 0: "Common", 1: "Rare", 2: "Chase" };

export const SEEDS = {
  house: Buffer.from("house"),
  pool: Buffer.from("pool"),
  table: Buffer.from("table"),
  seal: Buffer.from("seal"),
} as const;

export const NETWORKS = {
  devnet: {
    name: "devnet",
    baseRpc: "https://rpc.magicblock.app/devnet",
    baseWs: "wss://rpc.magicblock.app/devnet",
    teeRpc: "https://devnet-tee.magicblock.app",
    teeWs: "wss://devnet-tee.magicblock.app",
    teeValidator: new PublicKey("MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo"),
    paymentsCluster: "devnet-private",
    lookupTable: new PublicKey("E26JGdRsdKkGe6oRU4Un24agZjBF2Bg9z1ctfZByETRo"),
    explorerCluster: "?cluster=devnet",
  },
  mainnet: {
    name: "mainnet",
    baseRpc: "https://api.mainnet-beta.solana.com",
    baseWs: "wss://api.mainnet-beta.solana.com",
    teeRpc: "https://mainnet-tee.magicblock.app",
    teeWs: "wss://mainnet-tee.magicblock.app",
    teeValidator: new PublicKey("MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo"),
    paymentsCluster: "mainnet-private",
    lookupTable: new PublicKey("54M1BrqVSg1UGTmhH44gQPsPVyuMpmcVBkaY2wYNSVZB"),
    explorerCluster: "",
  },
} as const;
export type NetworkName = keyof typeof NETWORKS;
export type NetworkConfig = (typeof NETWORKS)[NetworkName];
/** Kept for code that only ever talks to devnet. */
export const NETWORK = NETWORKS.devnet;

export const MAGICBLOCK = {
  ephemeralQueue: new PublicKey("5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc"),
  oracleProgram: new PublicKey("PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd"),
  delegationProgram: new PublicKey("DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh"),
  vrfProgram: new PublicKey("Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz"),
  esplProgram: new PublicKey("SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2"),
  hydraEphemeral: new PublicKey("eHyd5BU8QffvHi4GnXwxrK4WpS7pM2x9UGKHBWii7mf"),
} as const;

export const KIND_MAJOR = 0;
export const KIND_MEME = 1;
export const KIND_DEFI = 2;

export interface CatalogueSpec {
  symbol: string;
  name: string;
  decimals: number;
  /** Magnitude of the Pyth Lazer feed exponent (price = raw / 10^expo). */
  expo: number;
  lazerId: number;
  kind: number;
}

/** The ten tokens a pack can deal, in slot order. */
export const CATALOGUE: CatalogueSpec[] = [
  { symbol: "SOL", name: "Solana", decimals: 9, expo: 8, lazerId: 6, kind: KIND_MAJOR },
  { symbol: "BTC", name: "Bitcoin", decimals: 8, expo: 8, lazerId: 1, kind: KIND_MAJOR },
  { symbol: "ETH", name: "Ether", decimals: 8, expo: 8, lazerId: 2, kind: KIND_MAJOR },
  { symbol: "BONK", name: "Bonk", decimals: 5, expo: 10, lazerId: 9, kind: KIND_MEME },
  { symbol: "WIF", name: "dogwifhat", decimals: 6, expo: 8, lazerId: 10, kind: KIND_MEME },
  { symbol: "JUP", name: "Jupiter", decimals: 6, expo: 8, lazerId: 92, kind: KIND_DEFI },
  { symbol: "JTO", name: "Jito", decimals: 9, expo: 8, lazerId: 91, kind: KIND_DEFI },
  { symbol: "PYTH", name: "Pyth Network", decimals: 6, expo: 8, lazerId: 3, kind: KIND_DEFI },
  { symbol: "RAY", name: "Raydium", decimals: 6, expo: 8, lazerId: 54, kind: KIND_DEFI },
  { symbol: "POPCAT", name: "Popcat", decimals: 9, expo: 8, lazerId: 130, kind: KIND_MEME },
];

/** MagicBlock oracle feed account for a Pyth Lazer id. */
export function feedAddress(lazerId: number): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("price_feed"), Buffer.from("pyth-lazer"), Buffer.from(String(lazerId))],
    MAGICBLOCK.oracleProgram,
  )[0];
}

export const STATUS = { OPEN: 0, RIPPING: 1, SHUFFLED: 2, DRAFTING: 3, DRAFTED: 4, CLOSED: 5, CANCELLED: 6 } as const;
export const STATUS_NAME: Record<number, string> = {
  0: "open",
  1: "ripping",
  2: "shuffled",
  3: "drafting",
  4: "drafted",
  5: "closed",
  6: "cancelled",
};
