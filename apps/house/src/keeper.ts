/**
 * The keeper walks every table through its night: deal once the seed lands,
 * post the dealt table to Solana, make the pick for a seat whose clock ran out,
 * deliver every card, close. Each of these steps is permissionless on-chain;
 * the keeper just makes sure none of them waits for someone to click.
 */
import { PublicKey } from "@solana/web3.js";
import { CARDS, FALLBACK_GRACE_SLOTS, NONE, STATUS, decodeTable, seatOnClock, type TableView } from "@oxturn/sdk";
import { base, errorName, house, houseRollup, log, ox, send } from "./context.ts";
import { autoMade, knowSig, ledger } from "./ledger.ts";
import { regularOf } from "./roster.ts";
import { store } from "./store.ts";
import { scheduleRegularPick } from "./regulars.ts";

const inFlight = new Set<string>();
const done = new Set<string>();
const backoff = new Map<string, { n: number; until: number }>();

/**
 * Runs `fn` once at a time per key. A failure waits 0.5 s, 1 s, 2 s … (max 20 s)
 * before the key may run again. Never throws.
 */
export async function act<T>(key: string, fn: () => Promise<T>, opts: { once?: boolean } = {}): Promise<T | undefined> {
  if (inFlight.has(key) || done.has(key)) return;
  const b = backoff.get(key);
  if (b && Date.now() < b.until) return;
  inFlight.add(key);
  try {
    const r = await fn();
    backoff.delete(key);
    if (opts.once) done.add(key);
    return r;
  } catch (e) {
    const n = (b?.n ?? 0) + 1;
    backoff.set(key, { n, until: Date.now() + Math.min(20_000, 500 * 2 ** (n - 1)) });
    if (n <= 3 || n % 10 === 0) log(`${key} failed (${n}):`, errorName(e));
  } finally {
    inFlight.delete(key);
  }
}

export function busy(key: string) {
  return inFlight.has(key);
}

export async function keeperTick() {
  for (const [id, t] of ledger.tables) {
    if (ledger.final.has(id) || ledger.source.get(id) !== "rollup") continue;
    switch (t.status) {
      case STATUS.SHUFFLED:
        void act(`deal:${id}`, () => dealAndPost(t));
        break;
      case STATUS.DRAFTING:
        drafting(id, t);
        break;
      case STATUS.DRAFTED:
        drafted(id, t);
        break;
    }
  }
}

async function dealAndPost(t: TableView) {
  const er = await houseRollup.get();
  const r = await send(er, await ox.dealIxs(house.publicKey, t.address), [house], { label: "deal", onSigned: (s) => knowSig(`deal:${t.id}`, s) });
  store.timing("dealMs", r.ms);
  log(`table ${t.id} dealt (${r.ms} ms)`);
  await postSeal(t.id);
}

async function postSeal(id: number) {
  const er = await houseRollup.get();
  const table = ox.tableAddress(id);
  const r = await send(er, [await ox.postSealIx(house.publicKey, table)], [house], { label: "post_seal", onSigned: (s) => knowSig(`post:${id}`, s) });
  store.setMeta(id, { posted: true, postSig: r.signature });
  store.emit({ kind: "sealed", table: id, layer: "rollup", sig: r.signature, text: `Table ${id}: the dealt table and its commitment to the pack were committed to Solana before the first pick`, data: {} });
  log(`table ${id} sealed to Solana (${r.ms} ms)`);
  await armReferee(id);
}

/** Hands the pick clock to the table's own MagicBlock Hydra crank. */
async function armReferee(id: number) {
  const er = await houseRollup.get();
  const table = ox.tableAddress(id);
  const live = await ox.fetchTable(er, table);
  if (!live || live.status !== STATUS.DRAFTING || !live.crank.equals(PublicKey.default)) return;
  const r = await send(er, [await ox.armRefereeIx(house.publicKey, table)], [house], { label: "arm_referee", onSigned: (s) => knowSig(`referee:${id}`, s) });
  store.setMeta(id, { refereeSig: r.signature });
  store.emit({
    kind: "referee",
    table: id,
    layer: "rollup",
    sig: r.signature,
    text: `Table ${id}: a MagicBlock Hydra crank now referees the pick clock and picks for any seat that runs out of time`,
    data: { crank: ox.crankAddress(table).toBase58() },
  });
  log(`table ${id} referee armed (${r.ms} ms)`);
}

function drafting(id: number, t: TableView) {
  const meta = store.meta(id);
  // The deal step posts right after dealing; only pick it up here if that didn't happen.
  if (!meta.posted && !busy(`deal:${id}`)) {
    void act(`post:${id}`, async () => {
      // After a restart: the dealt table may already be on Solana.
      const info = await base.getAccountInfo(t.address, "confirmed");
      if (info && info.data.length > 8) {
        try {
          if (decodeTable(t.address, info.data).status >= STATUS.DRAFTING) {
            store.setMeta(id, { posted: true });
            return;
          }
        } catch {
          /* fall through and post */
        }
      }
      await postSeal(id);
    });
  }
  if (meta.posted && t.crank.equals(PublicKey.default) && !busy(`post:${id}`)) {
    void act(`referee:${id}`, () => armReferee(id), { once: true });
  }
  const seat = seatOnClock(t);
  if (seat === null) return;
  const k = t.picksMade;
  // The referee crank makes timed-out picks; the House steps in only if no
  // cranker showed up within the grace period (or the referee isn't armed).
  const grace = t.crank.equals(PublicKey.default) ? 0 : FALLBACK_GRACE_SLOTS;
  if (ledger.slot > Number(t.deadline) + grace) {
    void act(`auto:${id}:${k}`, async () => {
      const er = await houseRollup.get();
      const r = await send(er, [await ox.autoPickIx(house.publicKey, t.address)], [house], {
        label: "auto_pick",
        onSigned: (s) => {
          knowSig(`pick:${id}:${k}`, s);
          autoMade.add(`${id}:${k}`);
        },
      });
      store.timing("autoPickMs", r.ms);
    }, { once: true });
    return;
  }
  const reg = regularOf(t.seats[seat].toBase58());
  if (reg) scheduleRegularPick(reg, id, k);
}

function drafted(id: number, t: TableView) {
  const pending = t.cards.map((c, i) => ({ c, i })).filter(({ c }) => c.pickedBy !== NONE && !c.delivered);
  for (const { i } of pending) {
    void act(`deliver:${id}:${i}`, async () => {
      const er = await houseRollup.get();
      const fresh = ledger.tables.get(id) ?? t;
      if (fresh.cards[i].delivered) return;
      try {
        const r = await send(er, await ox.deliverIxs(house.publicKey, fresh, i), [house], { label: "deliver", onSigned: (s) => knowSig(`deliver:${id}:${i}`, s) });
        store.timing("deliverMs", r.ms);
      } catch (e) {
        if (errorName(e) !== "AlreadyDelivered") throw e;
      }
    }, { once: true });
  }
  if (t.delivered === CARDS) {
    void act(`close:${id}`, async () => {
      const er = await houseRollup.get();
      const r = await send(er, [await ox.closeNightIx(house.publicKey, t.address)], [house], { label: "close_night", onSigned: (s) => knowSig(`close:${id}`, s) });
      store.setMeta(id, { closedAt: Date.now() });
      log(`table ${id} closed (${r.ms} ms)`);
    }, { once: true });
  }
}
