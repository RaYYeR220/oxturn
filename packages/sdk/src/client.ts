import * as anchorNs from "@coral-xyz/anchor";
import type { Idl } from "@coral-xyz/anchor";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  type AccountMeta,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  ensureMagicAtaDestinationIx,
  permissionPdaFromAccount,
  PERMISSION_PROGRAM_ID,
  EPHEMERAL_VAULT_ID,
  MAGIC_PROGRAM_ID,
} from "@magicblock-labs/ephemeral-rollups-sdk";
import idlJson from "./idl/oxturn.json" with { type: "json" };
import { CATALOGUE, CARDS, MAGICBLOCK, NETWORKS, NONE, PROGRAM_ID, SEATS, SEEDS, SLOTS, feedAddress, type NetworkConfig, type NetworkName } from "./constants";
import { seatForPick } from "./pack";

// Bundlers load anchor's ESM build (named exports); Node loads its CJS build
// (everything under `default`). Accept either.
const anchor: typeof anchorNs = (anchorNs as { BN?: unknown }).BN ? anchorNs : (anchorNs as unknown as { default: typeof anchorNs }).default;
const { AnchorProvider, BN, BorshAccountsCoder, Program } = anchor;
type BN = InstanceType<typeof anchor.BN>;
type Program = InstanceType<typeof anchor.Program>;

export const IDL = idlJson as Idl;
const accountsCoder = new BorshAccountsCoder(IDL);

export interface Deployment {
  network: NetworkName;
  programId: string;
  houseAuthority: string;
  house: string;
  usdcMint: string;
  /** Catalogue mints in slot order. */
  mints: string[];
  /** Wallet that owns the platform-fee token account. */
  feeVaultOwner: string;
  /** The platform-fee token account (USDC) every seat deposit pays into. */
  feeVault: string;
}

export interface CardView {
  slot: number;
  tier: number;
  sealed: boolean;
  revealed: boolean;
  pickedBy: number;
  pickNo: number;
  delivered: boolean;
  amount: bigint;
  value: bigint;
}

export interface TableView {
  address: PublicKey;
  house: PublicKey;
  id: number;
  status: number;
  seatPrice: bigint;
  rtpBps: number;
  pickSlots: bigint;
  seats: PublicKey[];
  seatsTaken: number;
  order: number[];
  picksMade: number;
  clockStart: bigint;
  deadline: bigint;
  cards: CardView[];
  packValue: bigint;
  slabsValue: bigint;
  dealPrices: bigint[];
  dealSlot: bigint;
  commitment: Uint8Array;
  seed: Uint8Array;
  salt: Uint8Array;
  delivered: number;
  autoPicks: number;
  /** The Hydra crank refereeing the pick clock (default key until armed). */
  crank: PublicKey;
  createdAt: number;
  closedSlot: bigint;
}

const big = (x: BN | number | bigint) => BigInt(x.toString());

export function decodeTable(address: PublicKey, data: Buffer): TableView {
  const r = accountsCoder.decode("Table", data);
  const seatsTaken: number = r.seats_taken;
  return {
    address,
    house: r.house,
    id: Number(r.id.toString()),
    status: r.status,
    seatPrice: big(r.seat_price),
    rtpBps: r.rtp_bps,
    pickSlots: big(r.pick_slots),
    seats: (r.seats as PublicKey[]).slice(0, seatsTaken),
    seatsTaken,
    order: Array.from(r.order as number[]),
    picksMade: r.picks_made,
    clockStart: big(r.clock_start),
    deadline: big(r.deadline),
    cards: r.cards.map((c: any) => ({
      slot: c.slot,
      tier: c.tier,
      sealed: c.sealed,
      revealed: c.revealed,
      pickedBy: c.picked_by,
      pickNo: c.pick_no,
      delivered: c.delivered,
      amount: big(c.amount),
      value: big(c.value),
    })),
    packValue: big(r.pack_value),
    slabsValue: big(r.slabs_value),
    dealPrices: r.deal_prices.map(big),
    dealSlot: big(r.deal_slot),
    commitment: Uint8Array.from(r.commitment),
    seed: Uint8Array.from(r.seed),
    salt: Uint8Array.from(r.salt),
    delivered: r.delivered,
    autoPicks: r.auto_picks,
    crank: r.crank,
    createdAt: Number(r.created_at.toString()),
    closedSlot: big(r.closed_slot),
  };
}

/** Seat index on the clock, or null when nobody is. */
export function seatOnClock(t: TableView): number | null {
  if (t.status !== 3 || t.picksMade >= CARDS) return null;
  return seatForPick(t.order, t.picksMade);
}

/** Cards each seat has drafted so far, in pick order. */
export function hauls(t: TableView): CardView[][] {
  const out: CardView[][] = Array.from({ length: SEATS }, () => []);
  [...t.cards].filter((c) => c.pickedBy !== NONE).sort((a, b) => a.pickNo - b.pickNo).forEach((c) => out[c.pickedBy].push(c));
  return out;
}

const ro = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: false });
const rw = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: true });

/** Instruction builder and reader for one Oxturn deployment. */
export class Oxturn {
  readonly programId: PublicKey;
  readonly house: PublicKey;
  readonly houseAuthority: PublicKey;
  readonly usdcMint: PublicKey;
  readonly mints: PublicKey[];
  readonly feeds: PublicKey[];
  readonly feeVault: PublicKey;
  readonly net: NetworkConfig;
  readonly program: Program;

  constructor(readonly deployment: Deployment, readonly base: Connection = new Connection(NETWORKS[deployment.network].baseRpc, "confirmed")) {
    this.programId = new PublicKey(deployment.programId);
    if (!this.programId.equals(PROGRAM_ID)) throw new Error("deployment does not match the bundled IDL");
    this.net = NETWORKS[deployment.network];
    this.house = new PublicKey(deployment.house);
    this.houseAuthority = new PublicKey(deployment.houseAuthority);
    this.usdcMint = new PublicKey(deployment.usdcMint);
    this.mints = deployment.mints.map((m) => new PublicKey(m));
    this.feeds = CATALOGUE.map((c) => feedAddress(c.lazerId));
    this.feeVault = new PublicKey(deployment.feeVault);
    const wallet = { publicKey: Keypair.generate().publicKey, signTransaction: async (t: any) => t, signAllTransactions: async (t: any) => t };
    this.program = new Program(IDL, new AnchorProvider(base, wallet as any, {}));
  }

  // ── addresses ──
  tableAddress(id: number | bigint): PublicKey {
    const idb = Buffer.alloc(8);
    idb.writeBigUInt64LE(BigInt(id));
    return PublicKey.findProgramAddressSync([SEEDS.table, this.house.toBuffer(), idb], this.programId)[0];
  }
  sealAddress(table: PublicKey): PublicKey {
    return PublicKey.findProgramAddressSync([SEEDS.seal, table.toBuffer()], this.programId)[0];
  }
  poolAddress(): PublicKey {
    return PublicKey.findProgramAddressSync([SEEDS.pool, this.house.toBuffer()], this.programId)[0];
  }
  static houseAddress(authority: PublicKey, programId: PublicKey = PROGRAM_ID): PublicKey {
    return PublicKey.findProgramAddressSync([SEEDS.house, authority.toBuffer()], programId)[0];
  }
  ata(owner: PublicKey, mint: PublicKey): PublicKey {
    return getAssociatedTokenAddressSync(mint, owner, true);
  }
  usdcAta(owner: PublicKey): PublicKey {
    return this.ata(owner, this.usdcMint);
  }
  /** The table's referee crank: Hydra PDA [b"crank", table, 32 zero bytes]. */
  crankAddress(table: PublicKey): PublicKey {
    return PublicKey.findProgramAddressSync([Buffer.from("crank"), table.toBuffer(), Buffer.alloc(32)], MAGICBLOCK.hydraEphemeral)[0];
  }
  permissionPda(account: PublicKey): PublicKey {
    return permissionPdaFromAccount(account);
  }

  // ── reads ──
  async houseState(): Promise<{ tablesCreated: number; authority: PublicKey }> {
    const acc = await this.base.getAccountInfo(this.house);
    if (!acc) throw new Error("house not found");
    const h = accountsCoder.decode("House", acc.data);
    return { tablesCreated: Number(h.tables_created.toString()), authority: h.authority };
  }

  async fetchTable(conn: Connection, address: PublicKey): Promise<TableView | null> {
    const acc = await conn.getAccountInfo(address, "confirmed");
    if (!acc || !acc.owner.equals(this.programId)) return null;
    return decodeTable(address, acc.data);
  }

  async fetchTables(conn: Connection, ids: number[]): Promise<(TableView | null)[]> {
    const out: (TableView | null)[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const addrs = chunk.map((id) => this.tableAddress(id));
      const infos = await conn.getMultipleAccountsInfo(addrs, "confirmed");
      infos.forEach((acc, j) => out.push(acc && acc.owner.equals(this.programId) ? decodeTable(addrs[j], acc.data) : null));
    }
    return out;
  }

  // ── base layer ──
  async initHouseIx(authority: PublicKey, usdcMint: PublicKey, mints: (PublicKey | null)[]): Promise<TransactionInstruction> {
    return this.program.methods
      .initHouse(usdcMint, this.net.teeValidator, this.catalogueArg(mints))
      .accountsPartial({ authority, house: Oxturn.houseAddress(authority, this.programId), systemProgram: SystemProgram.programId })
      .instruction();
  }

  catalogueArg(mints: (PublicKey | null)[]) {
    return CATALOGUE.map((c, i) => ({
      mint: mints[i] ?? PublicKey.default,
      feed: mints[i] ? feedAddress(c.lazerId) : PublicKey.default,
      decimals: mints[i] ? c.decimals : 0,
      expo: mints[i] ? c.expo : 0,
      kind: c.kind,
      active: !!mints[i],
      symbol: Array.from(Buffer.from(c.symbol.padEnd(8, "\0").slice(0, 8))),
    }));
  }

  async delegatePoolIx(authority: PublicKey) {
    return this.program.methods.delegatePool().accountsPartial({ authority, house: this.house, pool: this.poolAddress(), validator: this.net.teeValidator }).instruction();
  }

  async openTableIx(p: { authority: PublicKey; id: number; seatPrice: bigint; rtpBps: number; pickSlots: number }) {
    const table = this.tableAddress(p.id);
    return this.program.methods
      .openTable(new BN(p.seatPrice.toString()), p.rtpBps, new BN(p.pickSlots))
      .accountsPartial({ authority: p.authority, house: this.house, table, seal: this.sealAddress(table), systemProgram: SystemProgram.programId })
      .instruction();
  }

  async delegateTableIx(payer: PublicKey, id: number) {
    const table = this.tableAddress(id);
    return this.program.methods
      .delegateTable(new BN(id))
      .accountsPartial({ payer, house: this.house, table, seal: this.sealAddress(table), validator: this.net.teeValidator })
      .instruction();
  }

  async chipInIx(player: PublicKey, tableId: number, amount: bigint) {
    return this.program.methods.chipIn(new BN(tableId), new BN(amount.toString())).accountsPartial({ player, house: this.house }).instruction();
  }

  // ── private rollup ──
  async poolPermissionIx(payer: PublicKey) {
    const pool = this.poolAddress();
    return this.program.methods
      .poolPermission()
      .accountsPartial({ payer, pool, permission: this.permissionPda(pool), permissionProgram: PERMISSION_PROGRAM_ID, ephemeralVault: EPHEMERAL_VAULT_ID, magicProgram: MAGIC_PROGRAM_ID })
      .instruction();
  }

  async sealPermissionIx(payer: PublicKey, table: PublicKey) {
    const seal = this.sealAddress(table);
    return this.program.methods
      .sealPermission()
      .accountsPartial({ payer, table, seal, permission: this.permissionPda(seal), permissionProgram: PERMISSION_PROGRAM_ID, ephemeralVault: EPHEMERAL_VAULT_ID, magicProgram: MAGIC_PROGRAM_ID })
      .instruction();
  }

  /**
   * Takes a seat from the player's private USDC balance. The table's own
   * rollup token account is created and funded in this same transaction (the
   * rollup closes empty ones).
   */
  async takeSeatIxs(player: PublicKey, table: PublicKey, clientSeed = Math.floor(Math.random() * 255)): Promise<TransactionInstruction[]> {
    const seal = this.sealAddress(table);
    const ix = await this.program.methods
      .takeSeat(clientSeed)
      .accountsPartial({
        player,
        house: this.house,
        table,
        seal,
        sealPermission: this.permissionPda(seal),
        playerUsdc: this.usdcAta(player),
        tableUsdc: this.usdcAta(table),
        oracleQueue: MAGICBLOCK.ephemeralQueue,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
    return [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ensureMagicAtaDestinationIx(player, table, this.usdcMint), ix];
  }

  async leaveSeatIx(player: PublicKey, table: PublicKey) {
    return this.program.methods
      .leaveSeat()
      .accountsPartial({ player, house: this.house, table, playerUsdc: this.usdcAta(player), tableUsdc: this.usdcAta(table), tokenProgram: TOKEN_PROGRAM_ID })
      .instruction();
  }

  async dealIxs(payer: PublicKey, table: PublicKey): Promise<TransactionInstruction[]> {
    const pool = this.poolAddress();
    const rem: AccountMeta[] = [...this.feeds.map(ro), ...this.mints.map((m) => ro(this.ata(pool, m)))];
    const ix = await this.program.methods
      .deal()
      .accountsPartial({
        payer,
        house: this.house,
        table,
        seal: this.sealAddress(table),
        pool,
        tableUsdc: this.usdcAta(table),
        houseUsdc: this.usdcAta(this.houseAuthority),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts(rem)
      .instruction();
    return [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }), ix];
  }

  async postSealIx(payer: PublicKey, table: PublicKey) {
    return this.program.methods.postSeal().accountsPartial({ payer, table }).instruction();
  }

  async armRefereeIx(payer: PublicKey, table: PublicKey) {
    return this.program.methods
      .armReferee()
      .accountsPartial({
        payer,
        table,
        seal: this.sealAddress(table),
        crank: this.crankAddress(table),
        vault: EPHEMERAL_VAULT_ID,
        magicProgram: MAGIC_PROGRAM_ID,
        hydraProgram: MAGICBLOCK.hydraEphemeral,
      })
      .instruction();
  }

  /** Only the table's crank may run this; exposed so tests can prove a direct call is refused. */
  async refereeIx(table: PublicKey) {
    return this.program.methods
      .referee()
      .accountsPartial({ table, seal: this.sealAddress(table), instructionsSysvar: new PublicKey("Sysvar1nstructions1111111111111111111111111") })
      .instruction();
  }

  async withdrawStockIx(authority: PublicKey, slot: number, amount: bigint) {
    const pool = this.poolAddress();
    const mint = this.mints[slot];
    return this.program.methods
      .withdrawStock(slot, new BN(amount.toString()))
      .accountsPartial({ authority, house: this.house, pool, poolAta: this.ata(pool, mint), authorityAta: this.ata(authority, mint), tokenProgram: TOKEN_PROGRAM_ID })
      .instruction();
  }

  async pickIx(player: PublicKey, table: PublicKey, card: number) {
    return this.program.methods.pick(card).accountsPartial({ player, table, seal: this.sealAddress(table) }).instruction();
  }

  async autoPickIx(payer: PublicKey, table: PublicKey) {
    return this.program.methods.autoPick().accountsPartial({ payer, table, seal: this.sealAddress(table) }).instruction();
  }

  /**
   * Opens a picked slab: its contents move from the seal to the table. Anyone
   * can send it, from the slot after the pick on (the referee crank also opens
   * every picked slab on its next tick); an open slab makes it a no-op.
   */
  async openSlabIx(payer: PublicKey, table: PublicKey, card: number) {
    return this.program.methods.openSlab(card).accountsPartial({ payer, table, seal: this.sealAddress(table) }).instruction();
  }

  /** Moves one picked card's tokens to its owner; their rollup account is created in the same transaction. */
  async deliverIxs(payer: PublicKey, t: TableView, card: number): Promise<TransactionInstruction[]> {
    const c = t.cards[card];
    if (c.pickedBy === NONE) throw new Error("card not picked");
    if (c.sealed && !c.revealed) throw new Error("slab not opened yet");
    const mint = this.mints[c.slot];
    const owner = t.seats[c.pickedBy];
    const pool = this.poolAddress();
    const ix = await this.program.methods
      .deliver(card)
      .accountsPartial({ payer, house: this.house, table: t.address, pool, poolAta: this.ata(pool, mint), playerAta: this.ata(owner, mint), tokenProgram: TOKEN_PROGRAM_ID })
      .instruction();
    return [ensureMagicAtaDestinationIx(payer, owner, mint), ix];
  }

  async closeNightIx(payer: PublicKey, table: PublicKey) {
    return this.program.methods.closeNight().accountsPartial({ payer, table, seal: this.sealAddress(table) }).instruction();
  }

  async cancelTableIx(payer: PublicKey, t: TableView) {
    return this.program.methods
      .cancelTable()
      .accountsPartial({ payer, house: this.house, table: t.address, tableUsdc: this.usdcAta(t.address), tokenProgram: TOKEN_PROGRAM_ID })
      .remainingAccounts(t.seats.map((s) => rw(this.usdcAta(s))))
      .instruction();
  }

  /** Refunds every seat of a full table that was never dealt, `STUCK_SLOTS` rollup blocks after its eighth seat. Permissionless. */
  async refundStuckIx(payer: PublicKey, t: TableView) {
    return this.program.methods
      .refundStuck()
      .accountsPartial({ payer, house: this.house, table: t.address, tableUsdc: this.usdcAta(t.address), tokenProgram: TOKEN_PROGRAM_ID })
      .remainingAccounts(t.seats.map((s) => rw(this.usdcAta(s))))
      .instruction();
  }
}

export { SLOTS };
