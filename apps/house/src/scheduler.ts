/**
 * Keeps tables ready: opened on Solana, handed to the private rollup, their
 * seal locked with no reader. Also clears tables that will never fill.
 */
import { ensureMagicAtaDestinationIx } from "@magicblock-labs/ephemeral-rollups-sdk";
import { STATUS, type TableView } from "@oxturn/sdk";
import { base, config, errorName, house, houseRollup, log, ox, send, sendBase, sleep } from "./context.ts";
import { act } from "./keeper.ts";
import { knowSig, ledger } from "./ledger.ts";
import { store } from "./store.ts";

const matches = (t: TableView) => t.seatPrice === config.seatPrice && t.rtpBps === config.rtpBps && Number(t.pickSlots) === config.pickSlots;

let opening = false;

export async function schedulerTick() {
  if (!ledger.ready) return;
  let ready = 0;
  for (const [id, t] of ledger.tables) {
    if (ledger.final.has(id) || t.status !== STATUS.OPEN) continue;
    const src = ledger.source.get(id);
    const meta = store.meta(id);
    if (src === "solana") {
      // Opened but never handed to the rollup (a restart mid-way): finish the job.
      void act(`delegate:${id}`, () => handOver(id));
      continue;
    }
    if (!matches(t) && t.seatsTaken === 0) {
      void act(`cancel:${id}`, () => cancel(t, "old terms"), { once: true });
      continue;
    }
    if (t.seatsTaken > 0 && Date.now() - (meta.seatChangedAt ?? Date.now()) > config.staleOpenMin * 60_000) {
      void act(`cancel:${id}`, () => cancel(t, "never filled"), { once: true });
      continue;
    }
    if (!meta.ready) {
      void act(`ready:${id}`, () => lockSeal(id));
      continue;
    }
    if (matches(t) && t.seatsTaken < 8) ready++;
  }
  if (ready < config.targetOpen && !opening) {
    opening = true;
    openTable()
      .catch((e) => log("open table failed:", errorName(e)))
      .finally(() => (opening = false));
  }
}

async function openTable() {
  const { tablesCreated: id } = await ox.houseState();
  const r = await sendBase([await ox.openTableIx({ authority: house.publicKey, id, seatPrice: config.seatPrice, rtpBps: config.rtpBps, pickSlots: config.pickSlots })], [house], "open_table");
  store.setMeta(id, { openedAt: Date.now() });
  ledger.created = Math.max(ledger.created, id + 1);
  log(`table ${id} opened on Solana`);
  await act(`delegate:${id}`, () => handOver(id, r.signature));
}

/** delegate_table on Solana, wait for the rollup to see it, lock the seal. */
async function handOver(id: number, openSig?: string) {
  const t0 = Date.now();
  const address = ox.tableAddress(id);
  const onBase = await base.getAccountInfo(address, "confirmed");
  if (onBase?.owner.equals(ox.programId)) await sendBase([await ox.delegateTableIx(house.publicKey, id)], [house], "delegate_table");
  const er = await houseRollup.get();
  const end = Date.now() + 45_000;
  while (!(await ox.fetchTable(er, address).catch(() => null))) {
    if (Date.now() > end) throw new Error(`table ${id} not visible in the rollup yet`);
    await sleep(400);
  }
  await lockSeal(id);
  store.emit({
    kind: "opened",
    table: id,
    layer: "solana",
    sig: openSig ?? null,
    text: `Table ${id} is open: opened on Solana, handed to the private rollup, its pack sealed with no reader`,
    data: { seatPrice: config.seatPrice.toString(), rtpBps: config.rtpBps, pickSlots: config.pickSlots, readyMs: Date.now() - t0 },
  });
  log(`table ${id} ready in the rollup (${Date.now() - t0} ms)`);
}

async function lockSeal(id: number) {
  const er = await houseRollup.get();
  await send(er, [await ox.sealPermissionIx(house.publicKey, ox.tableAddress(id))], [house], { label: "seal_permission" });
  store.setMeta(id, { ready: true });
}

/** Refunds every seat (into each player's private balance) and retires the table. */
async function cancel(t: TableView, why: string) {
  const er = await houseRollup.get();
  const ensure = [t.address, ...t.seats].map((owner) => ensureMagicAtaDestinationIx(house.publicKey, owner, ox.usdcMint));
  await send(er, [...ensure, await ox.cancelTableIx(house.publicKey, t)], [house], { label: "cancel_table", onSigned: (s) => knowSig(`cancel:${t.id}`, s) });
  log(`table ${t.id} cancelled (${why}), ${t.seatsTaken} seats refunded`);
}
