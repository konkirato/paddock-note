"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { formatRaceDate, jstDate, jstTime } from "@/lib/jst";
import {
  paddockPhase,
  raceDetail,
  splitRaceName,
  useMasterRaces,
  usePickRace,
  type MasterRaceRow,
} from "@/lib/masterRaces";
import { TRACKS } from "@/lib/raceOptions";

// 一覧に出す開催日を選ぶ。まだ着順が確定していないレースがある最も早い日。
function pickMeetingDate(rows: MasterRaceRow[]): string | null {
  return rows.find((r) => r.status !== "final")?.date ?? null;
}

// 開催日のレースを競馬場ごとに全部出す。ホームの「もうすぐのレース」に出ないレースを選ぶ用。
export function RacePickerScreen() {
  const { rows, failed, now } = useMasterRaces();
  const { pick, isLinked } = usePickRace();
  const [selectedTrack, setSelectedTrack] = useState<string | null>(null);

  const meetingDate = rows ? pickMeetingDate(rows) : null;
  const meetingRows = useMemo(
    () => (rows ?? []).filter((r) => r.date === meetingDate && r.status !== "final"),
    [rows, meetingDate]
  );
  const tracks = useMemo(
    () => TRACKS.filter((track) => meetingRows.some((r) => r.track === track)),
    [meetingRows]
  );

  // 最初に開くのは、次に発走するレースがある競馬場。
  const defaultTrack = useMemo(() => {
    const next = meetingRows
      .filter((r) => r.post_time && new Date(r.post_time) > now)
      .sort((a, b) => a.post_time!.localeCompare(b.post_time!))[0];
    return next?.track ?? tracks[0] ?? null;
  }, [meetingRows, tracks, now]);

  const track = selectedTrack && tracks.includes(selectedTrack) ? selectedTrack : defaultTrack;
  const trackRows = meetingRows
    .filter((r) => r.track === track)
    .sort((a, b) => a.race_no - b.race_no);

  let body: React.ReactNode;
  if (!rows) {
    body = <Notice>{failed ? "レース情報を読み込めませんでした。" : "読み込み中..."}</Notice>;
  } else if (!meetingDate) {
    body = <Notice>予定されているレースはまだありません。</Notice>;
  } else {
    body = (
      <>
        <p className="mb-2 px-1.5 text-xs text-muted">
          {meetingDate === jstDate(now) ? "今日 " : ""}
          {formatRaceDate(meetingDate)}
        </p>
        {tracks.length > 1 && (
          <div className="mb-2 flex gap-1.5">
            {tracks.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setSelectedTrack(t)}
                className={`h-9 flex-1 rounded-full border text-sm font-semibold ${
                  t === track
                    ? "border-accent bg-accent text-accent-foreground"
                    : "border-border bg-card text-muted"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        )}
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          {trackRows.map((row) => (
            <PickerRow
              key={row.id}
              row={row}
              now={now}
              linked={isLinked(row)}
              onPick={() => pick(row)}
            />
          ))}
        </div>
      </>
    );
  }

  return (
    <main className="mx-auto max-w-[380px] p-3">
      <header className="mb-3 rounded-[14px] border border-border bg-card px-3 py-3">
        <Link href="/" className="text-xs text-muted underline">
          ← ホームに戻る
        </Link>
        <p className="mt-0.5 text-base font-bold text-foreground">レースを選ぶ</p>
      </header>
      {body}
    </main>
  );
}

function PickerRow({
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
  const phase = row.post_time ? paddockPhase(row.post_time, now).kind : null;
  const started = row.post_time != null && new Date(row.post_time) <= now;
  const undrawn = row.heads == null;

  let badge: React.ReactNode;
  if (linked) {
    badge = (
      <span className="shrink-0 rounded-full bg-[#d7f0dd] px-2 py-0.5 text-xs font-semibold text-[#1a7a33]">
        観察中
      </span>
    );
  } else if (started) {
    badge = <span className="shrink-0 text-xs text-muted">発走済</span>;
  } else if (undrawn) {
    badge = <span className="shrink-0 text-xs text-muted">枠順未確定</span>;
  } else if (phase === "now") {
    badge = (
      <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">
        パドック中
      </span>
    );
  } else {
    badge = <span className="shrink-0 text-lg text-border">›</span>;
  }

  return (
    <button
      type="button"
      onClick={onPick}
      disabled={!linked && undrawn}
      className={`flex min-h-12 w-full items-center gap-3 border-b border-border px-3.5 py-2 text-left last:border-b-0 active:bg-background disabled:active:bg-transparent ${
        started && !linked ? "opacity-50" : ""
      }`}
    >
      <span className="w-9 shrink-0 text-[15px] font-bold text-foreground">{row.race_no}R</span>
      <span className="w-11 shrink-0 text-sm tabular-nums text-muted">
        {row.post_time ? jstTime(row.post_time) : "--:--"}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">{title}</span>
        <span className="block truncate text-xs text-muted">{raceDetail(row, sub)}</span>
      </span>
      {badge}
    </button>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-[14px] border border-border bg-card px-3 py-5 text-center text-sm text-muted">
      {children}
    </p>
  );
}
