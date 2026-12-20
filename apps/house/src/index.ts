/**
 * The Oxturn House, always on: keeps tables ready, walks every night through
 * its steps, relays seat deposits, welcomes new players and seats the regulars.
 *
 *   npx tsx apps/house/src/index.ts
 */
import { startApi } from "./api.ts";
import { config, deployment, errorName, house, log } from "./context.ts";
import { keeperTick } from "./keeper.ts";
import { backfill, ledger, refresh } from "./ledger.ts";
import { initRegulars, nightsTick, prepareRegulars, readHouseSol, regularsTick, topUpRegulars } from "./regulars.ts";
import { schedulerTick } from "./scheduler.ts";
import { store } from "./store.ts";

/** Runs `fn` every `everyMs`, never overlapping itself, never letting an error out. */
function loop(name: string, everyMs: number, fn: () => unknown) {
  let running = false;
  let fails = 0;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await fn();
      fails = 0;
    } catch (e) {
      fails++;
      if (fails <= 3 || fails % 50 === 0) log(`${name}:`, errorName(e));
    } finally {
      running = false;
    }
  }, everyMs);
}

process.on("unhandledRejection", (e) => log("unhandled:", errorName(e)));
process.on("uncaughtException", (e) => log("uncaught:", errorName(e)));
const shutdown = () => {
  store.flush();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

store.load();
initRegulars();
log(`house ${house.publicKey.toBase58()} · program ${deployment.programId} · ${deployment.network}`);
log(`tables: ${config.targetOpen} kept open · seat $${Number(config.seatPrice) / 1e6} · return ${config.rtpBps / 100}% · clock ${config.pickSlots} slots`);
startApi();
log(`api on :${config.port}`);

for (;;) {
  try {
    await backfill();
    break;
  } catch (e) {
    log("backfill:", errorName(e));
    await new Promise((r) => setTimeout(r, 3000));
  }
}

loop("ledger", 300, async () => {
  await refresh();
  await keeperTick();
});
loop("scheduler", 2000, schedulerTick);
loop("regulars", 500, regularsTick);
loop("nights", 15_000, nightsTick);
loop("house sol", 60_000, readHouseSol);
loop("top up", 120_000, topUpRegulars);
void readHouseSol().catch(() => {});
if (config.bots) void prepareRegulars().catch((e) => log("regulars:", errorName(e)));
log(`ledger ready: ${ledger.created} tables`);
