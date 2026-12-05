"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { useStore } from "@/lib/store";
import type { FinishPosition, OddsBand } from "@/types";

interface ResultScreenProps {
  raceId: string;
}

const FINISH_OPTIONS: FinishPosition[] = ["1着", "2着", "3着", "着外"];
const ODDS_OPTIONS: OddsBand[] = ["~2.0", "~5.0", "~10.0", "~20.0", "20.0~"];

interface PendingResult {
  finish: FinishPosition | null;
  oddsBand: OddsBand | null;
}

export function ResultScreen({ raceId }: ResultScreenProps) {
  const router = useRouter();
  const { getRace, getObservationsForRace, getResult, setResult } = useStore();

  const race = getRace(raceId);
  const targets = getObservationsForRace(raceId)
    .filter((o) => o.overall === "◎" || o.overall === "○" || o.overall === "△")
    .sort((a, b) => a.horseNo - b.horseNo);

  const [pending, setPendingState] = useState<Record<number, PendingResult>>(() => {
    const initial: Record<number, PendingResult> = {};
    for (const o of targets) {
      const existing = getResult(raceId, o.horseNo);
      initial[o.horseNo] = {
        finish: existing?.finish ?? null,
        oddsBand: existing?.oddsBand ?? null,
      };
    }
    return initial;
  });
  // 着順→オッズ帯のように連続してボタンを押すと、setPending の直後に読む
  // pending がまだ前回の更新を反映していないことがある(Reactの再描画待ち)。
  // ref に最新値を持たせ、更新は常に ref を起点に計算することで、
  // 呼び出し直後から確実に最新値を参照できるようにする。
  const pendingRef = useRef(pending);
  function setPending(
    updater: (prev: Record<number, PendingResult>) => Record<number, PendingResult>
  ) {
    const next = updater(pendingRef.current);
    pendingRef.current = next;
    setPendingState(next);
  }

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

  // 画面を開いたあとに自動判定の結果が届いた馬は、まだ手で選んでいなければその結果を出す。
  function shownFrom(source: Record<number, PendingResult>, horseNo: number): PendingResult {
    const own = source[horseNo];
    if (own?.finish) return own;
    const stored = getResult(raceId, horseNo);
    if (stored) return { finish: stored.finish, oddsBand: stored.oddsBand };
    return own ?? { finish: null, oddsBand: null };
  }

  function updateField(horseNo: number, patch: Partial<PendingResult>) {
    let next: PendingResult;
    setPending((prev) => {
      next = { ...shownFrom(prev, horseNo), ...patch };
      return { ...prev, [horseNo]: next };
    });
    // オッズ帯が未選択でも着順が決まっていれば保存する(的中率の集計には使うが、
    // 回収率などオッズが必要な集計からは除外される)。
    if (next!.finish) {
      setResult(raceId, horseNo, next!.finish, next!.oddsBand);
    }
  }

  function handleFinish() {
    // JRAから選んだレースは、着順が確定すると自動で結果が入る。ここで「着外」を
    // 手入力として保存すると自動判定で上書きされなくなるため、何もせずに戻る。
    if (race!.masterRaceId) {
      router.push("/");
      return;
    }
    // 着順が未入力の馬は「着外」として確定させ、全頭入力していなくても完了できるようにする。
    for (const o of targets) {
      if (!shownFrom(pendingRef.current, o.horseNo).finish) {
        setResult(raceId, o.horseNo, "着外", null);
      }
    }
    router.push("/");
  }

  const doneCount = targets.filter((o) => shownFrom(pending, o.horseNo).finish).length;

  return (
    <main className="mx-auto max-w-[380px] p-3 pb-28">
      <header className="mb-3 rounded-[14px] border border-border bg-card px-3 py-3">
        <Link href={`/races/${raceId}/observe`} className="text-xs text-muted underline">
          ← 観察入力に戻る
        </Link>
        <p className="mt-0.5 text-xs text-muted">
          {race.track} ・ {race.date}
        </p>
        <p className="text-base font-bold text-foreground">{race.raceNo}R 結果</p>
      </header>

      {targets.length === 0 ? (
        <p className="rounded-[14px] border border-border bg-card px-3 py-6 text-center text-sm text-muted">
          ◎○△をつけた馬がいません。先に観察入力をおこなってください。
        </p>
      ) : (
        <>
          <p className="mb-2 px-1.5 text-xs text-muted">
            {race.masterRaceId
              ? "JRAの着順が確定すると自動で入ります。ここで直した結果は自動では上書きされません"
              : "◎○△をつけた馬の結果を入力します"}
          </p>
          <div className="flex flex-col gap-2">
            {targets.map((o) => (
              <div key={o.horseNo} className="rounded-[14px] border border-border bg-card p-3.5">
                <div className="mb-3 flex items-center gap-2">
                  <span className="flex h-[30px] w-[30px] items-center justify-center rounded-md border border-border text-sm font-bold text-foreground">
                    {o.horseNo}
                  </span>
                  <span className="text-xl font-bold text-foreground">{o.overall}</span>
                  <span className="text-xs text-muted">自分の評価</span>
                </div>

                <p className="mb-1.5 text-[11px] text-muted">着順</p>
                <div className="mb-3 flex gap-1.5">
                  {FINISH_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => updateField(o.horseNo, { finish: opt })}
                      className={`h-10 flex-1 rounded-lg border text-sm tabular-nums ${
                        shownFrom(pending, o.horseNo).finish === opt
                          ? "border-accent bg-accent text-accent-foreground"
                          : "border-border bg-card text-foreground"
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>

                <p className="mb-1.5 text-[11px] text-muted">単勝オッズ帯</p>
                <div className="flex gap-1.5">
                  {ODDS_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => updateField(o.horseNo, { oddsBand: opt })}
                      className={`h-10 flex-1 rounded-lg border text-xs ${
                        shownFrom(pending, o.horseNo).oddsBand === opt
                          ? "border-accent bg-accent text-accent-foreground"
                          : "border-border bg-card text-foreground"
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {targets.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-background px-3 py-3">
          <div className="mx-auto max-w-[380px]">
            <p className="mb-2 text-center text-xs text-muted">
              {doneCount < targets.length
                ? `${doneCount} / ${targets.length} 頭 入力済み(残りは着外として保存されます)`
                : `${doneCount} / ${targets.length} 頭 入力済み`}
            </p>
            <button
              type="button"
              onClick={handleFinish}
              className="h-12 w-full rounded-[11px] bg-accent text-base font-semibold text-accent-foreground"
            >
              結果を保存
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
