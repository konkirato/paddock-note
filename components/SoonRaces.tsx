"use client";

import Link from "next/link";

import { formatRaceDate, jstDate, jstTime } from "@/lib/jst";
import {
  PADDOCK_START_BEFORE_POST,
  paddockPhase,
  raceDetail,
  splitRaceName,
  useMasterRaces,
  usePickRace,
  type MasterRaceRow,
} from "@/lib/masterRaces";

// ホームに出す件数。3場開催で発走が10分おきのとき、パドック中〜次の1周ぶんにあたる。
const SOON_LIMIT = 3;

// パドック中のレースと、これからパドックが始まるレースを発走が早い順に数件だけ出す。
// 騎乗合図(発走約10分前)を過ぎたレースは出さない。
function pickSoonRaces(rows: MasterRaceRow[], now: Date): MasterRaceRow[] {
  return rows
    .filter(
      (r) =>
        r.status !== "final" &&
        r.post_time != null &&
        paddockPhase(r.post_time, now).kind !== "after"
    )
    .sort((a, b) => a.post_time!.localeCompare(b.post_time!))
    .slice(0, SOON_LIMIT);
}

export function SoonRaces() {
  const { rows, failed, now } = useMasterRaces();
  const { pick, isLinked } = usePickRace();

  if (!rows) {
    return (
      <Section>
        <Notice>{failed ? "レース情報を読み込めませんでした。" : "読み込み中..."}</Notice>
      </Section>
    );
  }

  const soon = pickSoonRaces(rows, now);
  if (soon.length === 0) {
    return (
      <Section>
        <Notice>
          {rows.some((r) => r.date === jstDate(now))
            ? "今日のパドックはすべて終わりました。"
            : "予定されているレースはまだありません。"}
        </Notice>
      </Section>
    );
  }

  const date = soon[0].date;
  const dateLabel = date === jstDate(now) ? "今日" : `次の開催 ${formatRaceDate(date)}`;

  return (
    <Section dateLabel={dateLabel}>
      <div className="flex flex-col gap-2">
        {soon.map((row) => (
          <SoonRaceRow
            key={row.id}
            row={row}
            now={now}
            linked={isLinked(row)}
            onPick={() => pick(row)}
          />
        ))}
      </div>
    </Section>
  );
}

function SoonRaceRow({
  row,
  now,
  linked,
  onPick,
}: {
  row: MasterRaceRow;
  now: Date;
  linked: boolean;
  onPick: () => void;
}) {
  const { title, sub } = splitRaceName(row.name);
  const phase = paddockPhase(row.post_time!, now);
  const disabled = !linked && row.heads == null;

  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled}
      className={`flex min-h-14 w-full items-center gap-3 rounded-xl border bg-card px-3.5 py-2.5 text-left active:opacity-70 disabled:active:opacity-100 ${
        phase.kind === "now" ? "border-accent" : "border-border"
      }`}
    >
      <span className="w-[72px] shrink-0 whitespace-nowrap">
        <span className="block text-[15px] font-bold text-foreground">
          {row.track}
          {row.race_no}R
        </span>
        <span className="block text-xs tabular-nums text-muted">
          {jstTime(row.post_time!)}発走
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">{title}</span>
        <span className="block truncate text-xs text-muted">
          {linked ? <span className="font-semibold text-[#1a7a33]">観察中 ・ </span> : null}
          {raceDetail(row, sub)}
        </span>
      </span>
      <PhaseBadge row={row} now={now} undrawn={row.heads == null} />
    </button>
  );
}

function PhaseBadge({ row, now, undrawn }: { row: MasterRaceRow; now: Date; undrawn: boolean }) {
  if (undrawn) return <span className="shrink-0 text-xs text-muted">枠順未確定</span>;

  const phase = paddockPhase(row.post_time!, now);
  if (phase.kind === "now") {
    return (
      <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">
        パドック中
      </span>
    );
  }
  if (phase.kind === "before" && phase.minutesUntil <= 60) {
    return (
      <span className="shrink-0 text-right text-xs leading-tight text-muted">
        パドックまで
        <br />
        <span className="font-semibold text-foreground">あと{phase.minutesUntil}分</span>
      </span>
    );
  }
  // 1時間以上先(開催前日・朝など)は、パドックが始まる目安の時刻を出す。
  const paddockStart = new Date(new Date(row.post_time!).getTime() - PADDOCK_START_BEFORE_POST);
  return (
    <span className="shrink-0 text-right text-xs leading-tight text-muted">
      パドック
      <br />
      <span className="font-semibold text-foreground">{jstTime(paddockStart)}ごろ</span>
    </span>
  );
}

function Section({ dateLabel, children }: { dateLabel?: string; children: React.ReactNode }) {
  return (
    <section className="mb-4">
      <div className="mb-2 flex items-baseline justify-between px-1.5">
        <p className="text-[13px] font-semibold text-muted">
          もうすぐのレース
          {dateLabel && <span className="ml-1.5 text-xs font-normal">{dateLabel}</span>}
        </p>
        <Link href="/races/pick" className="text-xs text-muted underline">
          すべてのレース
        </Link>
      </div>
      {children}
    </section>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-[14px] border border-border bg-card px-3 py-5 text-center text-sm text-muted">
      {children}
    </p>
  );
}
