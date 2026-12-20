"use client";
import { useCallback, useEffect, useState } from "react";
import { deployment } from "@/lib/chain";
import { short } from "@/lib/format";
import { house, type HouseEvent, type LeaderRow, type Lobby, type Regular, type Stats } from "@/lib/house";

function usePoll<T>(load: () => Promise<T>, everyMs: number): { data: T | null; error: string | null } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const run = () =>
      load()
        .then((x) => {
          if (!alive) return;
          setData(x);
          setError(null);
        })
        .catch((e) => alive && setError((e as Error).message));
    run();
    const t = setInterval(run, everyMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [load, everyMs]);
  return { data, error };
}

const loadLobby = () => house.tables();
const loadStats = () => house.stats();
const loadBoard = () => house.leaderboard();

export const useLobby = (everyMs = 2000) => usePoll<Lobby>(loadLobby, everyMs);
export const useStats = (everyMs = 5000) => usePoll<Stats>(loadStats, everyMs).data;
export const useLeaderboard = (everyMs = 8000) => usePoll<LeaderRow[]>(loadBoard, everyMs).data;

/** The table's event feed from the House, newest last, fetched incrementally. */
export function useTableEvents(id: number | null, everyMs = 1500): HouseEvent[] {
  const [events, setEvents] = useState<HouseEvent[]>([]);
  useEffect(() => {
    if (id === null || Number.isNaN(id)) return;
    let alive = true;
    let since = 0;
    setEvents([]);
    const run = async () => {
      try {
        const list = await house.events({ since, table: id });
        if (!alive || !list.length) return;
        since = list[list.length - 1].id;
        setEvents((prev) => {
          const byId = new Map(prev.map((e) => [e.id, e]));
          for (const e of list) byId.set(e.id, e);
          return [...byId.values()].sort((a, b) => a.id - b.id);
        });
      } catch {
        /* the House is unreachable for a moment; the chain view keeps going */
      }
    };
    void run();
    const t = setInterval(run, everyMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [id, everyMs]);
  return events;
}

/** Tells the House someone is in the room. */
export function usePresence(player: string | null) {
  useEffect(() => {
    if (!player) return;
    const ping = () => house.presence(player).catch(() => {});
    ping();
    const t = setInterval(ping, 30_000);
    return () => clearInterval(t);
  }, [player]);
}

// ── the House's regulars, by address ──
let regularsPromise: Promise<Regular[]> | null = null;
function loadRegulars() {
  if (!regularsPromise)
    regularsPromise = house
      .deployment()
      .then((d) => d.regulars)
      .catch(() => {
        regularsPromise = null;
        return [];
      });
  return regularsPromise;
}

export function useRegulars(): Regular[] {
  const [list, setList] = useState<Regular[]>([]);
  useEffect(() => {
    let alive = true;
    void loadRegulars().then((r) => alive && setList(r));
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

export interface Who {
  label: string;
  kind: "you" | "regular" | "player" | "house";
  style?: string;
  address: string;
}

/** Names an address: you, one of the House's regulars, the House, or a short key. */
export function useWho(me: string | null) {
  const regulars = useRegulars();
  return useCallback(
    (address: string | null | undefined): Who | null => {
      if (!address) return null;
      if (me && address === me) return { label: "you", kind: "you", address };
      const r = regulars.find((x) => x.address === address);
      if (r) return { label: r.name, kind: "regular", style: r.style, address };
      if (address === deployment.houseAuthority) return { label: "the House", kind: "house", address };
      return { label: short(address), kind: "player", address };
    },
    [regulars, me],
  );
}

/** Wall-clock time, re-rendered every `everyMs`. */
export function useNow(everyMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
