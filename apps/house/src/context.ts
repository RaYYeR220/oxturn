import { Connection, Keypair, PublicKey, Transaction, type Signer, type TransactionInstruction } from "@solana/web3.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NETWORKS, Oxturn, keypairSigner, sendSignedAndConfirm, teeConnection, type Deployment, type SentTx } from "@oxturn/sdk";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const env = (k: string, d: string) => (process.env[k] === undefined || process.env[k] === "" ? d : (process.env[k] as string));
const resolve = (p: string) => (path.isAbsolute(p) ? p : path.join(ROOT, p));

export const config = {
  port: Number(env("PORT", "8787")),
  houseKey: resolve(env("HOUSE_KEY", "keys/house.json")),
  botDir: resolve(env("BOT_DIR", "keys/bots")),
  dataDir: resolve(env("DATA_DIR", ".house-data")),
  deploymentFile: resolve(env("DEPLOYMENT", "packages/sdk/src/deployment.devnet.json")),
  baseRpc: env("BASE_RPC", "https://rpc.magicblock.app/devnet"),
  /** Open tables kept ready for players. */
  targetOpen: Number(env("TARGET_OPEN", "2")),
  seatPrice: BigInt(env("SEAT_PRICE", "20000000")),
  rtpBps: Number(env("RTP_BPS", "9200")),
  pickSlots: Number(env("PICK_SLOTS", "1000")),
  /** An all-regulars night runs this often while nobody is in the room; 0 turns it off. */
  botNightEveryMin: Number(env("BOT_NIGHT_EVERY_MIN", "20")),
  /** Below this much SOL the House stops starting background nights. */
  minHouseSol: Number(env("MIN_HOUSE_SOL", "1")),
  presenceTtlMs: Number(env("PRESENCE_TTL_MS", "120000")),
  /** A part-filled table with no new seat for this long is cancelled and refunded. */
  staleOpenMin: Number(env("STALE_OPEN_MIN", "10")),
  welcomeUsdc: BigInt(env("WELCOME_USDC", "100000000")),
  /** Opens the player's private balance inside the rollup. */
  welcomeRollupUsdc: BigInt(env("WELCOME_ROLLUP_USDC", "1000000")),
  welcomePerIpHour: Number(env("WELCOME_PER_IP_HOUR", "5")),
  welcomeGlobalHour: Number(env("WELCOME_GLOBAL_HOUR", "120")),
  relayPerPlayerHour: Number(env("RELAY_PER_PLAYER_HOUR", "12")),
  relayPerIpHour: Number(env("RELAY_PER_IP_HOUR", "60")),
  relayGlobalHour: Number(env("RELAY_GLOBAL_HOUR", "600")),
  botTopUpBelow: BigInt(env("BOT_TOPUP_BELOW", "60000000")),
  botTopUp: BigInt(env("BOT_TOPUP", "100000000")),
  bots: env("BOTS", "on") !== "off",
};

export function loadKeypair(p: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
}

export function loadOrCreateKeypair(p: string): Keypair {
  if (fs.existsSync(p)) return loadKeypair(p);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const k = Keypair.generate();
  fs.writeFileSync(p, JSON.stringify(Array.from(k.secretKey)));
  return k;
}

export const deployment: Deployment = JSON.parse(fs.readFileSync(config.deploymentFile, "utf8"));
export const net = NETWORKS[deployment.network];
export const base = new Connection(config.baseRpc, { commitment: "confirmed" });
export const ox = new Oxturn(deployment, base);
export const house = loadKeypair(config.houseKey);
if (!house.publicKey.equals(ox.houseAuthority)) throw new Error("the House key does not match the deployment's House authority");

/** A rollup connection authenticated as one key; the token is renewed before it lapses. */
export class RollupSession {
  private conn: Connection | null = null;
  private expiresAt = 0;
  private pending: Promise<Connection> | null = null;
  constructor(readonly key: Keypair) {}
  async get(): Promise<Connection> {
    if (this.conn && Date.now() < this.expiresAt - 5 * 60_000) return this.conn;
    if (!this.pending) {
      this.pending = (async () => {
        const s = await teeConnection(this.key.publicKey, keypairSigner(this.key), net.teeRpc, net.teeWs);
        this.conn = s.conn;
        this.expiresAt = s.expiresAt && s.expiresAt > Date.now() ? s.expiresAt : Date.now() + 15 * 60_000;
        return s.conn;
      })().finally(() => (this.pending = null));
    }
    return this.pending;
  }
}

export const houseRollup = new RollupSession(house);

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function base58(bytes: Uint8Array): string {
  const digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "";
  for (let k = 0; k < bytes.length && bytes[k] === 0; k++) out += "1";
  for (let q = digits.length - 1; q >= 0; q--) out += B58[digits[q]];
  return out;
}

/**
 * Signs `ixs`, hands the signature to `onSigned` before anything is sent (so the
 * event feed can tag the transaction the moment its effect shows up), then sends
 * and polls to confirmation.
 */
export async function send(
  conn: Connection,
  ixs: TransactionInstruction[],
  signers: Signer[],
  opts: { label: string; timeoutMs?: number; pollMs?: number; onSigned?: (sig: string) => void },
): Promise<SentTx> {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = signers[0].publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  tx.sign(...signers);
  opts.onSigned?.(base58(tx.signature!));
  return sendSignedAndConfirm(conn, tx, { label: opts.label, timeoutMs: opts.timeoutMs ?? 30_000, pollMs: opts.pollMs ?? 40 });
}

/** Base-layer send: slower blocks, so poll less often and wait longer. */
export function sendBase(ixs: TransactionInstruction[], signers: Signer[], label: string) {
  return send(base, ixs, signers, { label, timeoutMs: 75_000, pollMs: 400 });
}

/** Program error name from a failed transaction, when there is one. */
const ERRORS: Record<number, string> = Object.fromEntries(
  ((ox.program.idl as { errors?: { code: number; name: string }[] }).errors ?? []).map((e) => [e.code, e.name.charAt(0).toUpperCase() + e.name.slice(1)]),
);
export function errorName(e: unknown): string {
  const m = String((e as Error)?.message ?? e);
  const code = /"Custom":(\d+)/.exec(m)?.[1];
  if (code && ERRORS[Number(code)]) return ERRORS[Number(code)];
  const logs = ((e as { logs?: string[] })?.logs ?? []).join(" ");
  const named = /Error Code: (\w+)/.exec(logs)?.[1];
  return named ?? m.slice(0, 160);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
export const short = (k: PublicKey | string) => {
  const s = typeof k === "string" ? k : k.toBase58();
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
};
export const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 23), ...a);
export const usd = (micros: bigint | number) => `$${(Number(micros) / 1e6).toFixed(2)}`;
