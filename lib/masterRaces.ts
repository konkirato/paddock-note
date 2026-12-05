"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { jstDate } from "@/lib/jst";
import { useStore } from "@/lib/store";
import { createClient } from "@/lib/supabase/client";

// JRAから取り込んだレース(race_master)のうち、レースを選ぶ画面で使う列。
export interface MasterRaceRow {
  id: string;
  track: string;
  date: string;
  race_no: number;
  name: string | null;
  post_time: string | null;
  distance: number | null;
  surface: string | null;
  heads: number | null;
  status: "entries" | "drawn" | "final" | "cancelled";
}

const MINUTE = 60 * 1000;
const REFETCH_INTERVAL_MS = 5 * MINUTE;
const CLOCK_INTERVAL_MS = 30 * 1000;
// 3場 × 12R × 3日ぶん。開催日をまたいでも次の開催日まで届く件数。
const FETCH_LIMIT = 108;

// パドックの時間帯(発走時刻から逆算した目安)。周回は発走の約30分前に始まり、
// 約10分前に騎手が騎乗して本馬場へ向かう。
export const PADDOCK_START_BEFORE_POST = 30 * MINUTE;
export const PADDOCK_END_BEFORE_POST = 10 * MINUTE;

export type PaddockPhase =
  | { kind: "before"; minutesUntil: number } // パドック開始まであと何分
  | { kind: "now" } // パドック中
  | { kind: "after" }; // 本馬場入場以降(発走済みを含む)

export function paddockPhase(postTime: string, now: Date): PaddockPhase {
  const untilPost = new Date(postTime).getTime() - now.getTime();
  if (untilPost <= PADDOCK_END_BEFORE_POST) return { kind: "after" };
  if (untilPost <= PADDOCK_START_BEFORE_POST) return { kind: "now" };
  return {
    kind: "before",
    minutesUntil: Math.ceil((untilPost - PADDOCK_START_BEFORE_POST) / MINUTE),
  };
}

// 今日以降のレースを読み込み、定期的に読み直す。now は30秒ごとに進む(残り時間の表示用)。
export function useMasterRaces() {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<MasterRaceRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const { data, error } = await supabase
        .from("race_master")
        .select("id, track, date, race_no, name, post_time, distance, surface, heads, status")
        .gte("date", jstDate(new Date()))
        .neq("status", "cancelled")
        .order("date")
        .order("post_time")
        .limit(FETCH_LIMIT);
      if (cancelled) return;
      if (error) {
        console.error(error);
        setFailed(true);
        return;
      }
      setFailed(false);
      setRows(data as MasterRaceRow[]);
    }

    load();
    const refetch = setInterval(load, REFETCH_INTERVAL_MS);
    const clock = setInterval(() => setNow(new Date()), CLOCK_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(refetch);
      clearInterval(clock);
    };
  }, [supabase]);

  return { rows, failed, now };
}

// レースを選んで観察画面へ進む。選択済みのレースは同じレースを開き直す(二重に作らない)。
export function usePickRace() {
  const router = useRouter();
  const { races, addRace } = useStore();

  const linkedRaceIds = useMemo(
    () => new Map(races.filter((r) => r.masterRaceId).map((r) => [r.masterRaceId!, r.id])),
    [races]
  );

  const pick = useCallback(
    (row: MasterRaceRow) => {
      const existing = linkedRaceIds.get(row.id);
      if (existing) {
        router.push(`/races/${existing}/observe`);
        return;
      }
      if (row.heads == null) return;
      const id = addRace({
        track: row.track,
        date: row.date,
        raceNo: row.race_no,
        heads: row.heads,
        masterRaceId: row.id,
      });
      router.push(`/races/${id}/observe`);
    },
    [linkedRaceIds, router, addRace]
  );

  return { pick, isLinked: (row: MasterRaceRow) => linkedRaceIds.has(row.id) };
}

// JRAのレース名を一覧向けに整える。「（混合）［指定］」などの条件表記は外し、
// 「チャンピオンズカップ 3歳以上オープン」のような特別競走は名前とクラスに分ける。
export function splitRaceName(name: string | null): { title: string; sub: string | null } {
  if (!name) return { title: "-", sub: null };
  const cleaned = name
    .replace(/[（(［\[][^）)］\]]*[）)］\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const space = cleaned.indexOf(" ");
  if (space < 0) return { title: cleaned, sub: null };
  return { title: cleaned.slice(0, space), sub: cleaned.slice(space + 1) };
}

// 「3歳以上オープン ・ ダ1800m ・ 16頭」
export function raceDetail(row: MasterRaceRow, sub: string | null): string {
  return [
    sub,
    row.surface && row.distance ? `${row.surface}${row.distance}m` : null,
    row.heads != null ? `${row.heads}頭` : null,
  ]
    .filter(Boolean)
    .join(" ・ ");
}
