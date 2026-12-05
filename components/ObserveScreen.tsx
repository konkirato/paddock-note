"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import { ObservationList, type HorseListItem } from "@/components/ObservationList";
import { OddsRevealBar } from "@/components/OddsRevealBar";
import { useClickOutside } from "@/hooks/useClickOutside";
import { useRaceEntries } from "@/lib/raceEntries";
import { useStore } from "@/lib/store";
import { getWakuColor, getWakuNumber } from "@/lib/waku";
import type { FocusPoint, MarkValue, Result } from "@/types";

interface ObserveScreenProps {
  raceId: string;
}

export function ObserveScreen({ raceId }: ObserveScreenProps) {
  const router = useRouter();
  const { getRace, getObservation, setOverall, toggleFocus, getResult } = useStore();
  const race = getRace(raceId);
  const entries = useRaceEntries(race?.masterRaceId);
  const [showOdds, setShowOdds] = useShowOdds(raceId);

  const horses: HorseListItem[] = useMemo(() => {
    if (!race) return [];
    return Array.from({ length: race.heads }, (_, i) => {
      const horseNo = i + 1;
      const observation = getObservation(raceId, horseNo);
      const entry = entries.byHorseNo.get(horseNo);
      return {
        horseNo,
        wakuColor: getWakuColor(getWakuNumber(horseNo, race.heads)),
        horseName: entry?.horseName ?? null,
        finishLabel: finishLabel(getResult(raceId, horseNo)),
        scratched: entry?.scratched ?? false,
        odds:
          showOdds && entry
            ? { winOdds: entry.winOdds, popularity: entry.popularity }
            : null,
        overall: observation?.overall ?? null,
        focus: observation?.focus ?? [],
      };
    });
  }, [race, raceId, entries, showOdds, getObservation, getResult]);

  const [openHorseNo, setOpenHorseNo] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useClickOutside(listRef, () => setOpenHorseNo(null), openHorseNo !== null);

  if (!race) {
    return (
      <main className="mx-auto max-w-[380px] p-3">
        <p className="text-sm text-foreground">レースが見つかりません。</p>
        <Link href="/" className="mt-2 inline-block text-sm text-muted underline">
          レース一覧に戻る
        </Link>
      </main>
    );
  }

  // 取消・除外の馬は評価しないので、分母からも外す。
  const runners = horses.filter((h) => !h.scratched);
  const progress = {
    done: runners.filter((h) => h.overall != null).length,
    total: runners.length,
  };

  function handleOpenOverall(horseNo: number) {
    setOpenHorseNo((prev) => (prev === horseNo ? null : horseNo));
  }

  function handleSetOverall(horseNo: number, mark: MarkValue | null) {
    setOpenHorseNo(null);
    setOverall(raceId, horseNo, mark);
  }

  function handleToggleFocus(horseNo: number, point: FocusPoint) {
    toggleFocus(raceId, horseNo, point);
  }

  return (
    <main className="mx-auto max-w-[380px] p-3 pb-28">
      <header className="sticky top-0 z-10 mb-3 flex items-start justify-between gap-2 rounded-[14px] border border-border bg-card px-3 py-3">
        <div>
          <Link
            href="/"
            className="inline-flex h-9 items-center rounded-full border border-border bg-card px-3 text-sm font-medium text-foreground"
          >
            ← レース一覧
          </Link>
          <p className="mt-1.5 text-xs text-muted">
            {race.track} ・ {race.date}
          </p>
          <div className="flex items-center gap-2">
            <p className="text-base font-bold text-foreground">{race.raceNo}R</p>
            <Link href={`/races/${raceId}/edit`} className="text-xs text-muted underline">
              編集
            </Link>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xl font-bold text-foreground">
            {progress.done}/{progress.total}頭
          </p>
          <Link
            href={`/races/${raceId}/result`}
            className="mt-1 inline-flex h-11 items-center justify-center rounded-full bg-accent px-4 text-xs font-semibold text-accent-foreground"
          >
            {horses.some((h) => h.finishLabel) ? "結果を見る" : "結果を入力"}
          </Link>
        </div>
      </header>

      {race.masterRaceId && (
        <OddsRevealBar
          shown={showOdds}
          onToggle={() => setShowOdds(!showOdds)}
          oddsFetchedAt={entries.oddsFetchedAt}
          oddsFinal={entries.oddsFinal}
        />
      )}

      <div ref={listRef}>
        <ObservationList
          horses={horses}
          openHorseNo={openHorseNo}
          onOpenOverall={handleOpenOverall}
          onSetOverall={handleSetOverall}
          onToggleFocus={handleToggleFocus}
        />
      </div>

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-background px-3 py-3">
        <div className="mx-auto max-w-[380px]">
          <button
            type="button"
            onClick={() => router.push("/")}
            className="h-12 w-full rounded-[11px] bg-accent text-base font-semibold text-accent-foreground"
          >
            入力完了
          </button>
        </div>
      </div>
    </main>
  );
}

// オッズ・人気を表示中かどうか。レースごとに端末へ覚えておき、一度見たら開き直しても表示のままにする。
function useShowOdds(raceId: string): [boolean, (shown: boolean) => void] {
  const key = `paddock-note:show-odds:${raceId}`;
  const [shown, setShown] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(key) === "1";
  });
  function update(next: boolean) {
    setShown(next);
    if (next) window.localStorage.setItem(key, "1");
    else window.localStorage.removeItem(key);
  }
  return [shown, update];
}

// 着順の表示。自動判定の結果は確定着順(「5着」)、手入力は区分(「着外」)を出す。
function finishLabel(result: Result | undefined): string | null {
  if (!result) return null;
  return result.finishPosition != null ? `${result.finishPosition}着` : result.finish;
}
