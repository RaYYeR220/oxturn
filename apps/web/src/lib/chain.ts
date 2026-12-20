"use client";
import "@/lib/polyfill";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import nacl from "tweetnacl";
import { getAuthToken } from "@magicblock-labs/ephemeral-rollups-sdk";
import { NETWORKS, Oxturn, type Deployment } from "@oxturn/sdk";
import deploymentJson from "@oxturn/sdk/deployment.devnet.json";

export const deployment = deploymentJson as Deployment;
export const NET = NETWORKS[deployment.network];

let _ox: Oxturn | null = null;
/** Instruction builder and reader for the deployment, reading Solana through MagicBlock's RPC. */
export function ox(): Oxturn {
  if (!_ox) _ox = new Oxturn(deployment, new Connection(NET.baseRpc, "confirmed"));
  return _ox;
}

let _pub: Connection | null = null;
/** The private rollup as an outsider sees it: tables, clocks and oracle feeds are public accounts. */
export function rollupPublic(): Connection {
  if (!_pub) _pub = new Connection(NET.teeRpc, { commitment: "confirmed", wsEndpoint: NET.teeWs });
  return _pub;
}

// ── the in-browser player key ──
const KEY = "oxturn.player.v1";

export function playerKey(): Keypair {
  if (typeof window === "undefined") throw new Error("browser only");
  const raw = window.localStorage.getItem(KEY);
  if (raw) {
    try {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
    } catch {
      /* unreadable: make a new one below */
    }
  }
  const k = Keypair.generate();
  window.localStorage.setItem(KEY, JSON.stringify(Array.from(k.secretKey)));
  return k;
}

export function exportPlayerKey(): string {
  return JSON.stringify(Array.from(playerKey().secretKey));
}

let _auth: { conn: Connection; expiresAt: number; owner: string } | null = null;
let _authPending: Promise<Connection> | null = null;
/**
 * The private rollup as the player. Private balances are readable, and rollup
 * transactions accepted, only through a connection carrying the player's token.
 */
export async function rollupAsPlayer(): Promise<Connection> {
  const k = playerKey();
  const owner = k.publicKey.toBase58();
  if (_auth && _auth.owner === owner && Date.now() < _auth.expiresAt - 60_000) return _auth.conn;
  if (!_authPending) {
    _authPending = (async () => {
      const { token, expiresAt } = await getAuthToken(NET.teeRpc, k.publicKey, async (m: Uint8Array) => nacl.sign.detached(m, k.secretKey));
      const conn = new Connection(`${NET.teeRpc}?token=${token}`, { commitment: "confirmed", wsEndpoint: `${NET.teeWs}?token=${token}` });
      _auth = { conn, expiresAt: expiresAt && expiresAt > Date.now() ? expiresAt : Date.now() + 10 * 60_000, owner };
      return conn;
    })().finally(() => (_authPending = null));
  }
  return _authPending;
}

// ── explorer links ──
const ROLLUP_CLUSTER = `?cluster=custom&customUrl=${encodeURIComponent(NET.teeRpc)}`;
const SOLANA_CLUSTER = NET.explorerCluster;

export const explorerTx = (sig: string, layer: "solana" | "rollup" = "solana") =>
  `https://explorer.solana.com/tx/${sig}${layer === "rollup" ? ROLLUP_CLUSTER : SOLANA_CLUSTER}`;
export const explorerAddress = (a: string | PublicKey, layer: "solana" | "rollup" = "solana") =>
  `https://explorer.solana.com/address/${a.toString()}${layer === "rollup" ? ROLLUP_CLUSTER : SOLANA_CLUSTER}`;

// ── oracle feeds ──
/** Raw price (i64, little-endian) in a MagicBlock oracle feed account; scale by the catalogue's expo. */
export function feedPrice(data: Uint8Array): bigint | null {
  if (data.length < 81) return null;
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getBigInt64(73, true);
}

/** fetch that gives up after `ms`, so one slow RPC method cannot stall a page. */
export function timedFetch(ms: number): typeof fetch {
  return (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(ms) });
}

let _vox: Oxturn | null = null;
/** A reader for the verifier: every Solana read is time-boxed. */
export function verifierOx(): Oxturn {
  if (!_vox) _vox = new Oxturn(deployment, new Connection(NET.baseRpc, { commitment: "confirmed", fetch: timedFetch(8000) }));
  return _vox;
}

/** Solana's own devnet RPC: a second source for account history. */
export const PUBLIC_DEVNET_RPC = "https://api.devnet.solana.com";
