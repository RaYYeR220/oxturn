"use client";

/** A seat as the House serves it. */
export interface ApiSeat {
  seat: number;
  player: string;
  name: string | null;
  regular: boolean;
  style: string | null;
  haulValue: string | null;
}

export interface ApiCard {
  index: number;
  hidden: boolean;
  sealed: boolean;
  revealed: boolean;
  slot: number | null;
  symbol: string | null;
  tokenName: string | null;
  tier: number | null;
  tierName: string | null;
  amount: string | null;
  uiAmount: string | null;
  value: string | null;
  pickedBy: number | null;
  pickNo: number | null;
  delivered: boolean;
}

/** A table as the House serves it (bigints as strings). */
export interface ApiTable {
  id: number;
  address: string;
  seal: string;
  status: string;
  statusCode: number;
  ready: boolean;
  nightOfRegulars: boolean;
  onSolana: boolean;
  seatPrice: string;
  seatFee: string;
  rtpBps: number;
  pickSlots: string;
  seatsTaken: number;
  seats: ApiSeat[];
  order: number[] | null;
  picksMade: number;
  clock: { seat: number; player: string; name: string | null; slotsLeft: number | null; msLeft: number | null } | null;
  chase: { found: boolean; perSlab: number; slabsLeft: number } | null;
  packValue: string | null;
  slabsValue: string | null;
  commitment: string | null;
  seed: string | null;
  delivered: number;
  autoPicks: number;
  createdAt: number;
  times: { openedAt: number | null; rippedAt: number | null; dealtAt: number | null; closedAt: number | null };
  cards: ApiCard[] | null;
}

export interface Lobby {
  slot: number;
  slotMs: number;
  open: ApiTable[];
  live: ApiTable[];
  recent: ApiTable[];
}

export interface HouseEvent {
  id: number;
  at: number;
  kind: string;
  table?: number;
  layer?: "solana" | "rollup";
  sig?: string | null;
  player?: string;
  name?: string | null;
  seat?: number;
  text: string;
  data?: Record<string, unknown>;
}

export interface Stats {
  nightsClosed: number;
  nightsLive: number;
  tablesOpen: number;
  tablesCreated: number;
  seatsSold: number;
  seatVolume: string;
  packValueDealt: string;
  privatePaymentsRelayed: number;
  relaysIssued: number;
  welcomes: number;
  feesCollected: string;
  feeVault: string;
  vrfRequests: number;
  picks: number;
  autoPicks: number;
  cardsDelivered: number;
  present: number;
  latencyMs: Record<string, number | null>;
}

export interface LeaderRow {
  player: string;
  name: string | null;
  regular: boolean;
  nights: number;
  paid: string;
  haul: string;
  net: string;
  best: { value: string; symbol: string; tier: string; table: number } | null;
  chases: number;
  slabs: number;
}

export interface Regular {
  name: string;
  style: string;
  address: string;
}

export interface HouseDeployment {
  network: string;
  programId: string;
  houseAuthority: string;
  feeVault: string;
  seatPrice: string;
  platformFeeBps: number;
  rtpBps: number;
  pickSlots: number;
  regulars: Regular[];
}

export interface WelcomeResult {
  ok: true;
  already: boolean;
  baseUsdc: string;
  signatures: { mint?: string; welcome?: string };
}

export interface SeatRelay {
  tx: string;
  amount: string;
  fee: string;
  total: string;
  tableId: number;
  table: string;
  feePayer: string;
}

export class HouseError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const BASE = "/api/house";

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${BASE}${path}`, { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new HouseError((j as { error?: string }).error ?? `${path}: ${r.status}`, r.status);
  return j as T;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new HouseError((j as { error?: string }).error ?? `${path}: ${r.status}`, r.status);
  return j as T;
}

export const house = {
  tables: () => get<Lobby>("/tables"),
  table: (id: number) => get<{ table: ApiTable; events: HouseEvent[] }>(`/tables/${id}`),
  events: (opts: { since?: number; table?: number } = {}) =>
    get<HouseEvent[]>(`/events?format=json&since=${opts.since ?? 0}${opts.table !== undefined ? `&table=${opts.table}` : ""}`),
  stats: () => get<Stats>("/stats"),
  leaderboard: () => get<LeaderRow[]>("/leaderboard"),
  deployment: () => get<HouseDeployment>("/deployment"),
  presence: (player: string) => post<{ ok: boolean; present: number }>("/presence", { player }),
  welcome: (player: string) => post<WelcomeResult>("/welcome", { player }),
  relaySeat: (player: string, tableId: number) => post<SeatRelay>("/relay/seat", { player, tableId }),
  /** A withdrawal co-signed by the House as Solana fee payer, for players with no SOL. */
  relayWithdraw: (player: string, mint: string, amount: string) => post<{ tx: string }>("/relay/withdraw", { player, mint, amount }),
};
