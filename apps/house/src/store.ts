/**
 * The House's own memory: who has been welcomed, the event feed, counters and
 * per-table bookkeeping. Everything that matters for money lives on-chain; this
 * is what the House needs to resume after a restart and to tell the story.
 */
import fs from "node:fs";
import path from "node:path";
import type { ServerResponse } from "node:http";
import { config, log } from "./context.ts";

export type EventKind =
  | "opened"
  | "seat"
  | "ripped"
  | "dealt"
  | "sealed"
  | "referee"
  | "opened"
  | "pick"
  | "delivered"
  | "closed"
  | "cancelled"
  | "welcome"
  | "payment";

export interface HouseEvent {
  id: number;
  at: number;
  kind: EventKind;
  table?: number;
  /** Where the transaction lives: "solana" (base layer) or "rollup" (private ephemeral rollup). */
  layer?: "solana" | "rollup";
  sig?: string | null;
  player?: string;
  name?: string | null;
  seat?: number;
  text: string;
  data?: Record<string, unknown>;
}

export interface Welcome {
  at: number;
  mintSig?: string;
  welcomeSig?: string;
}

export interface TableMeta {
  /** Seal permission in place; seats can be sold. */
  ready?: boolean;
  /** Dealt table committed to Solana. */
  posted?: boolean;
  postSig?: string;
  /** The referee crank was armed by this transaction. */
  refereeSig?: string;
  seatChangedAt?: number;
  botNight?: boolean;
  openedAt?: number;
  rippedAt?: number;
  dealtAt?: number;
  closedAt?: number;
  /** The closed night is back on Solana. */
  onSolana?: boolean;
}

interface Persisted {
  welcomed: Record<string, Welcome>;
  tables: Record<string, TableMeta>;
  counters: Record<string, number>;
  timings: Record<string, number[]>;
  lastBotNightAt: number;
  nextEventId: number;
}

const EVENTS_KEPT = 4000;

class Store {
  welcomed: Record<string, Welcome> = {};
  tables: Record<string, TableMeta> = {};
  counters: Record<string, number> = {};
  /** Recent measured latencies, by what was measured. */
  timings: Record<string, number[]> = {};
  lastBotNightAt = 0;
  events: HouseEvent[] = [];
  presence = new Map<string, number>();
  private nextEventId = 1;
  private subscribers = new Set<ServerResponse>();
  private dirty = false;
  private eventsDirty = false;
  private stateFile = path.join(config.dataDir, "state.json");
  private eventsFile = path.join(config.dataDir, "events.json");

  load() {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const s = readJson<Partial<Persisted>>(this.stateFile);
    if (s) {
      this.welcomed = s.welcomed ?? {};
      this.tables = s.tables ?? {};
      this.counters = s.counters ?? {};
      this.timings = s.timings ?? {};
      this.lastBotNightAt = s.lastBotNightAt ?? 0;
      this.nextEventId = s.nextEventId ?? 1;
    }
    this.events = readJson<HouseEvent[]>(this.eventsFile) ?? [];
    if (this.events.length) this.nextEventId = Math.max(this.nextEventId, this.events[this.events.length - 1].id + 1);
    setInterval(() => this.flush(), 1000).unref();
  }

  meta(id: number): TableMeta {
    return (this.tables[id] ??= {});
  }
  setMeta(id: number, patch: Partial<TableMeta>) {
    Object.assign(this.meta(id), patch);
    this.dirty = true;
  }
  bump(counter: string, by = 1) {
    this.counters[counter] = (this.counters[counter] ?? 0) + by;
    this.dirty = true;
  }
  touch() {
    this.dirty = true;
  }
  timing(name: string, ms: number) {
    const arr = (this.timings[name] ??= []);
    arr.push(Math.round(ms));
    if (arr.length > 300) arr.splice(0, arr.length - 300);
    this.dirty = true;
  }
  median(name: string): number | null {
    const arr = this.timings[name];
    if (!arr?.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }

  emit(e: Omit<HouseEvent, "id" | "at">): HouseEvent {
    const ev: HouseEvent = { id: this.nextEventId++, at: Date.now(), ...e };
    this.events.push(ev);
    if (this.events.length > EVENTS_KEPT) this.events.splice(0, this.events.length - EVENTS_KEPT);
    this.eventsDirty = true;
    this.dirty = true;
    const frame = `id: ${ev.id}\ndata: ${JSON.stringify(ev)}\n\n`;
    for (const res of this.subscribers) {
      try {
        res.write(frame);
      } catch {
        this.subscribers.delete(res);
      }
    }
    return ev;
  }

  /** Re-sends an event whose details were filled in after it went out. */
  patch(ev: HouseEvent) {
    this.eventsDirty = true;
    const frame = `id: ${ev.id}\ndata: ${JSON.stringify({ ...ev, patch: true })}\n\n`;
    for (const res of this.subscribers) {
      try {
        res.write(frame);
      } catch {
        this.subscribers.delete(res);
      }
    }
  }

  subscribe(res: ServerResponse, since: number) {
    for (const ev of this.events.filter((e) => e.id > since).slice(-200)) res.write(`id: ${ev.id}\ndata: ${JSON.stringify(ev)}\n\n`);
    this.subscribers.add(res);
    res.on("close", () => this.subscribers.delete(res));
  }
  heartbeat() {
    for (const res of this.subscribers) {
      try {
        res.write(`: ${Date.now()}\n\n`);
      } catch {
        this.subscribers.delete(res);
      }
    }
  }
  get listeners() {
    return this.subscribers.size;
  }

  /** People in the room right now (browsers ping /api/presence). */
  present(): number {
    const now = Date.now();
    for (const [k, t] of this.presence) if (now - t > config.presenceTtlMs) this.presence.delete(k);
    return this.presence.size;
  }

  flush() {
    try {
      if (this.dirty) {
        this.dirty = false;
        const s: Persisted = { welcomed: this.welcomed, tables: this.tables, counters: this.counters, timings: this.timings, lastBotNightAt: this.lastBotNightAt, nextEventId: this.nextEventId };
        writeJsonAtomic(this.stateFile, s);
      }
      if (this.eventsDirty) {
        this.eventsDirty = false;
        writeJsonAtomic(this.eventsFile, this.events);
      }
    } catch (e) {
      this.dirty = this.eventsDirty = true;
      log("store: write failed,", (e as Error).message);
    }
  }
}

function readJson<T>(file: string): T | null {
  for (const f of [file, `${file}.tmp`]) {
    try {
      return JSON.parse(fs.readFileSync(f, "utf8")) as T;
    } catch {
      /* missing or torn: try the next copy */
    }
  }
  return null;
}

/** Write to a temp file, then rename over the real one, so a crash never leaves a torn file. */
function writeJsonAtomic(file: string, value: unknown) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  try {
    fs.renameSync(tmp, file);
  } catch {
    // Windows can refuse a rename over a file another process holds open for a moment.
    fs.copyFileSync(tmp, file);
  }
}

export const store = new Store();
