"use client";
import Link from "next/link";
import { CATALOGUE, SEATS } from "@oxturn/sdk";
import { useLobby, useNow, useStats } from "@/hooks/house";
import { ago, short, tokenAmount, usd } from "@/lib/format";
import type { ApiSeat, ApiTable } from "@/lib/house";
import { usePlayer } from "@/components/player";
import { Empty, Num, Spinner, TokenDot } from "@/components/ui";

const seatLabel = (s: ApiSeat, me: string | null) => (me && s.player === me ? "you" : s.name ?? short(s.player));

function StatsStrip() {
  const s = useStats();
  const items: [string, string | number | null][] = [
    ["Nights drafted", s ? s.nightsClosed : null],
    ["Seats paid by private payment", s ? s.seatsSold : null],
    ["Platform fees in the vault", s ? usd(s.feesCollected) : null],
    ["VRF rips in the enclave", s ? s.vrfRequests : null],
    ["Picks", s ? s.picks : null],
    ["Referee picks", s ? s.autoPicks : null],
  ];
  return (
    <dl className="stats">
      {items.map(([k, v]) => (
        <div key={k} className="stat">
          <dt>{k}</dt>
          <dd>{v === null ? <span className="muted">·</span> : <Num>{v}</Num>}</dd>
        </div>
      ))}
    </dl>
  );
}

function SeatDots({ t, me }: { t: ApiTable; me: string | null }) {
  return (
    <ol className="seat-dots" aria-label={`${t.seatsTaken} of 8 seats taken`}>
      {Array.from({ length: SEATS }, (_, i) => {
        const s = t.seats[i];
        return (
          <li key={i} className={`seat-dot ${s ? "is-taken" : ""} ${s && me && s.player === me ? "is-you" : ""}`}>
            <span className="seat-dot-mark" aria-hidden="true" />
            <span className="seat-dot-name">{s ? seatLabel(s, me) : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

function OpenTable({ t, me }: { t: ApiTable; me: string | null }) {
  const left = SEATS - t.seatsTaken;
  const mine = !!me && t.seats.some((s) => s.player === me);
  return (
    <article className="tcard">
      <header className="tcard-head">
        <Link href={`/table/${t.id}`} className="tcard-title">
          Table {t.id}
        </Link>
        <span className="small muted">
          <Num>{left}</Num> seat{left === 1 ? "" : "s"} left
        </span>
      </header>
      <SeatDots t={t} me={me} />
      <p className="small muted">
        Pack target <Num>{usd((BigInt(t.seatPrice) * 8n * BigInt(t.rtpBps)) / 10_000n)}</Num> · 24 cards, 6 sealed · 10 s a pick
      </p>
      <Link href={`/table/${t.id}`} className={`btn btn-block ${mine ? "" : "btn-accent"}`}>
        {mine ? "Your seat · open the table" : <>Take a seat · <Num>{usd(t.seatPrice, 0)}</Num></>}
      </Link>
    </article>
  );
}

function LiveTable({ t, me }: { t: ApiTable; me: string | null }) {
  const onClock = t.clock ? (me && t.clock.player === me ? "you" : t.clock.name ?? short(t.clock.player)) : null;
  const mine = !!me && t.seats.some((s) => s.player === me);
  return (
    <article className="tcard">
      <header className="tcard-head">
        <Link href={`/table/${t.id}`} className="tcard-title">
          Table {t.id}
        </Link>
        <span className="small">
          {t.statusCode === 3 ? (
            <>
              pick <Num>{t.picksMade + 1}</Num> of 24
            </>
          ) : t.statusCode === 4 ? (
            <>
              delivering <Num>{t.delivered}</Num>/24
            </>
          ) : (
            "VRF in the enclave…"
          )}
        </span>
      </header>
      <SeatDots t={t} me={me} />
      <p className="small">
        {onClock ? (
          <>
            On the clock: <b>{onClock}</b>
          </>
        ) : t.statusCode === 4 ? (
          "Drafted, cards on their way into private balances"
        ) : (
          "The eighth seat sold; the pack is ripping"
        )}
        {t.chase && !t.chase.found && t.chase.slabsLeft > 0 ? (
          <span className="muted">
            {" "}
            · Chase sealed in 1 of <Num>{t.chase.slabsLeft}</Num>
          </span>
        ) : t.chase?.found ? (
          <span className="muted"> · the Chase is out</span>
        ) : null}
      </p>
      <Link href={`/table/${t.id}`} className={`btn btn-block ${mine ? "btn-accent" : ""}`}>
        {mine ? "Back to your seat" : "Watch"}
      </Link>
    </article>
  );
}

function ClosedRow({ t, me, now }: { t: ApiTable; me: string | null; now: number }) {
  const best = (t.cards ?? []).filter((c) => c.value).sort((a, b) => Number(b.value) - Number(a.value))[0];
  const bestBy = best && best.pickedBy !== null ? t.seats[best.pickedBy] : null;
  const mine = !!me && t.seats.some((s) => s.player === me);
  return (
    <li className={`closed-row ${mine ? "is-you" : ""}`}>
      <Link href={`/table/${t.id}`} className="closed-id">
        Table {t.id}
      </Link>
      <span className="closed-pack">
        pack <Num>{t.packValue ? usd(t.packValue) : "·"}</Num>
      </span>
      <span className="closed-best">
        {best && best.slot !== null ? (
          <>
            <TokenDot symbol={best.symbol} />
            <Num>{tokenAmount(BigInt(best.amount ?? "0"), CATALOGUE[best.slot].decimals)}</Num> {best.symbol} <Num>{usd(best.value ?? "0")}</Num>
            {best.tierName === "Chase" ? <span className="accent"> Chase</span> : null}
            {bestBy ? <span className="muted"> · {seatLabel(bestBy, me)}</span> : null}
            {best.sealed ? <span className="muted"> · from a slab</span> : null}
          </>
        ) : null}
      </span>
      <span className="closed-ago small muted">{t.times.closedAt ? ago(t.times.closedAt, now) : ""}</span>
      <Link href={`/verify/${t.id}`} className="closed-verify small">
        Verify
      </Link>
    </li>
  );
}

export function LobbyView() {
  const { data: lobby, error } = useLobby(2000);
  const p = usePlayer();
  const now = useNow(5000);
  return (
    <div className="wrap">
      <header className="page-head">
        <h1 className="h1">Lobby</h1>
        <p className="lede">Eight seats a table, $20 a seat. The pack rips the moment the eighth seat sells, and you draft it in snake order inside MagicBlock&apos;s private rollup.</p>
      </header>
      <StatsStrip />

      <section className="section">
        <div className="section-title">
          <h2>Filling now</h2>
          <span className="small muted">the House&apos;s regulars fill the seats around anyone who sits down</span>
        </div>
        {!lobby ? (
          <Empty>{error ? `The House is not answering (${error}).` : <><Spinner /> Reading the tables…</>}</Empty>
        ) : lobby.open.length ? (
          <div className="tgrid">
            {lobby.open.map((t) => (
              <OpenTable key={t.id} t={t} me={p.me} />
            ))}
          </div>
        ) : (
          <Empty>No table is selling seats right now. The House opens a new one within a minute.</Empty>
        )}
      </section>

      <section className="section">
        <div className="section-title">
          <h2>Drafting</h2>
        </div>
        {lobby && lobby.live.length ? (
          <div className="tgrid">
            {lobby.live.map((t) => (
              <LiveTable key={t.id} t={t} me={p.me} />
            ))}
          </div>
        ) : (
          <Empty>{lobby ? "No night is in progress." : "·"}</Empty>
        )}
      </section>

      <section className="section">
        <div className="section-title">
          <h2>Recently closed</h2>
          <span className="small muted">best pull of each night · every night can be re-derived from its published seed</span>
        </div>
        {lobby && lobby.recent.length ? (
          <ol className="closed">
            {lobby.recent.map((t) => (
              <ClosedRow key={t.id} t={t} me={p.me} now={now} />
            ))}
          </ol>
        ) : (
          <Empty>{lobby ? "No night has closed yet." : "·"}</Empty>
        )}
      </section>
    </div>
  );
}
