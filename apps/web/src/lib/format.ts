import { CATALOGUE, valueMicros } from "@oxturn/sdk";

export const usd = (micros: bigint | number | string, digits = 2) => {
  const n = Number(micros) / 1e6;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

/** "+$5.05" / "−$3.50" */
export function usdSigned(micros: bigint | number | string, digits = 2): string {
  const v = BigInt(micros);
  const sign = v > 0n ? "+" : v < 0n ? "−" : "";
  return `${sign}${usd(v < 0n ? -v : v, digits)}`;
}

export const short = (a: string | { toBase58(): string }, n = 4) => {
  const s = typeof a === "string" ? a : a.toBase58();
  return `${s.slice(0, n)}…${s.slice(-n)}`;
};

export function tokenAmount(amount: bigint, decimals: number): string {
  const n = Number(amount) / 10 ** decimals;
  if (n === 0) return "0";
  if (n >= 100_000) return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (n >= 1_000) return n.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (n >= 10) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 3 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 3 });
}

/** Dollar price of one whole token from a raw oracle price. */
export function unitPrice(slot: number, priceRaw: bigint): string {
  const n = Number(priceRaw) / 10 ** CATALOGUE[slot].expo;
  if (n >= 1) return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `$${n.toLocaleString("en-US", { maximumSignificantDigits: 4 })}`;
}

/** Value in USD micros of `amount` of catalogue slot `slot` at a raw oracle price. */
export const valueOf = (slot: number, amount: bigint, priceRaw: bigint) =>
  amount > 0n && priceRaw > 0n ? valueMicros(amount, CATALOGUE[slot].decimals, priceRaw, CATALOGUE[slot].expo) : 0n;

export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export const pct = (x: number, digits = 0) => `${(x * 100).toFixed(digits)}%`;

export function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 5) return "now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export const tokVar = (symbol: string | null | undefined) => (symbol ? `var(--tok-${symbol.toLowerCase()})` : "var(--muted)");

/** Short name for a program error, from a failed transaction's message. */
export function refusal(e: unknown, errors: { code: number; name: string; msg: string }[]): { name: string; msg: string } | null {
  const text = String((e as Error)?.message ?? e);
  const m = /"Custom":\s*(\d+)/.exec(text) ?? /custom program error: 0x([0-9a-f]+)/i.exec(text);
  if (!m) return null;
  const code = m[0].includes("0x") ? parseInt(m[1], 16) : Number(m[1]);
  const err = errors.find((x) => x.code === code);
  return err ? { name: err.name, msg: err.msg } : { name: `Error ${code}`, msg: "The program refused this transaction" };
}

// ── nights this browser's player sat at, so the history outlives the House's memory ──
const NIGHTS_KEY = "oxturn.nights.v1";

export function myNights(owner: string): number[] {
  try {
    const all = JSON.parse(localStorage.getItem(NIGHTS_KEY) ?? "{}") as Record<string, number[]>;
    return Array.isArray(all[owner]) ? all[owner] : [];
  } catch {
    return [];
  }
}

export function rememberNight(owner: string, id: number) {
  try {
    const all = JSON.parse(localStorage.getItem(NIGHTS_KEY) ?? "{}") as Record<string, number[]>;
    const ids = new Set(all[owner] ?? []);
    ids.add(id);
    all[owner] = [...ids].sort((a, b) => b - a).slice(0, 200);
    localStorage.setItem(NIGHTS_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}
