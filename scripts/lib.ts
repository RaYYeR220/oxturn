import { Connection, Keypair, PublicKey, Transaction, type Signer, type TransactionInstruction } from "@solana/web3.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NETWORKS, Oxturn, keypairSigner, sendAndConfirm, teeConnection, type Deployment, type NetworkName } from "@oxturn/sdk";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** `NETWORK=mainnet` switches every script to mainnet (deployment file, rollup, base RPC). */
export const NET_NAME = (process.env.NETWORK ?? "devnet") as NetworkName;
export const NET = NETWORKS[NET_NAME];
export const DEPLOYMENT_FILE = path.join(ROOT, `packages/sdk/src/deployment.${NET_NAME}.json`);

export function loadKeypair(file: string): Keypair {
  const p = file.startsWith("~") ? path.join(os.homedir(), file.slice(1)) : path.isAbsolute(file) ? file : path.join(ROOT, file);
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
}

export function loadOrCreateKeypair(file: string): Keypair {
  const p = path.join(ROOT, file);
  if (fs.existsSync(p)) return loadKeypair(file);
  const k = Keypair.generate();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(Array.from(k.secretKey)));
  return k;
}

function baseRpc(): string {
  if (process.env.BASE_RPC) return process.env.BASE_RPC;
  if (NET_NAME === "mainnet" && process.env.HELIUS_API_KEY) return `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`;
  return NET.baseRpc;
}

export function baseConnection(): Connection {
  return new Connection(baseRpc(), { commitment: "confirmed", ...(process.env.BASE_WS ? { wsEndpoint: process.env.BASE_WS } : NET_NAME === "devnet" ? { wsEndpoint: NET.baseWs } : {}) });
}

export function loadDeployment(): Deployment {
  return JSON.parse(fs.readFileSync(DEPLOYMENT_FILE, "utf8"));
}

export async function er(k: Keypair): Promise<Connection> {
  return (await teeConnection(k.publicKey, keypairSigner(k), NET.teeRpc, NET.teeWs)).conn;
}

export function client(base = baseConnection()): Oxturn {
  return new Oxturn(loadDeployment(), base);
}

/** Base-layer send with a fresh blockhash and resends; the public RPC drops a lot. */
export async function sendBase(conn: Connection, ixs: TransactionInstruction[], signers: Signer[], label = "tx") {
  return sendAndConfirm(conn, ixs, signers, { label, timeoutMs: 60_000, pollMs: 300 });
}

const t0 = Date.now();
export const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s]`, ...a);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitFor<T>(label: string, fn: () => Promise<T | null | undefined | false>, timeoutMs = 60_000, everyMs = 250): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v as T;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await sleep(everyMs);
  }
}

export { PublicKey, Transaction };
