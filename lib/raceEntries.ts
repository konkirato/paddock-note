"use client";

import { useEffect, useMemo, useState } from "react";

import { createClient } from "@/lib/supabase/client";

// 観察画面に出す出走馬の情報(JRAから取り込んだ race_entries)。
export interface EntryInfo {
  horseName: string;
  scratched: boolean; // 出走取消・競走除外
  winOdds: number | null; // 単勝オッズ
  popularity: number | null; // 単勝人気
}

export interface RaceEntries {
  byHorseNo: Map<number, EntryInfo>;
  oddsFetchedAt: string | null; // オッズを取り込んだ時刻
  oddsFinal: boolean; // 着順確定後の確定オッズか
}

interface EntryRow {
  horse_no: number | null;
  horse_name: string;
  status: "running" | "scratched" | "excluded";
  win_odds: number | string | null; // numeric は文字列で返ることがある
  popularity: number | null;
}

interface MasterRow {
  odds_fetched_at: string | null;
  status: string;
}

const EMPTY: RaceEntries = { byHorseNo: new Map(), oddsFetchedAt: null, oddsFinal: false };
// 取り込みは出走馬を1行ずつ更新するので、変更通知が続けて届く。まとめて1回だけ読み直す。
const RELOAD_DEBOUNCE_MS = 1500;

// JRAから選んだレースの出走馬を馬番で引けるようにする。取り込み処理がオッズ・取消などを
// 更新すると Realtime で通知を受けて読み直す。手入力のレース(masterRaceId なし)は空。
export function useRaceEntries(masterRaceId: string | null | undefined): RaceEntries {
  const supabase = useMemo(() => createClient(), []);
  const [entries, setEntries] = useState<RaceEntries>(EMPTY);

  useEffect(() => {
    if (!masterRaceId) return;
    let cancelled = false;
    let reloadTimer: ReturnType<typeof setTimeout> | null = null;

    async function load() {
      const [entriesRes, masterRes] = await Promise.all([
        supabase
          .from("race_entries")
          .select("horse_no, horse_name, status, win_odds, popularity")
          .eq("race_id", masterRaceId)
          .not("horse_no", "is", null),
        supabase
          .from("race_master")
          .select("odds_fetched_at, status")
          .eq("id", masterRaceId)
          .maybeSingle(),
      ]);
      if (cancelled) return;
      if (entriesRes.error) {
        console.error(entriesRes.error);
        return;
      }
      const master = masterRes.data as MasterRow | null;
      setEntries({
        byHorseNo: new Map(
          (entriesRes.data as EntryRow[]).map((row) => [
            row.horse_no!,
            {
              horseName: row.horse_name,
              scratched: row.status !== "running",
              winOdds: row.win_odds == null ? null : Number(row.win_odds),
              popularity: row.popularity,
            },
          ])
        ),
        oddsFetchedAt: master?.odds_fetched_at ?? null,
        oddsFinal: master?.status === "final",
      });
    }

    function scheduleReload() {
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(load, RELOAD_DEBOUNCE_MS);
    }

    load();
    const channel = supabase
      .channel(`race-entries:${masterRaceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "race_entries", filter: `race_id=eq.${masterRaceId}` },
        scheduleReload
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "race_master", filter: `id=eq.${masterRaceId}` },
        scheduleReload
      )
      .subscribe();

    return () => {
      cancelled = true;
      if (reloadTimer) clearTimeout(reloadTimer);
      void supabase.removeChannel(channel);
    };
  }, [supabase, masterRaceId]);

  return masterRaceId ? entries : EMPTY;
}
