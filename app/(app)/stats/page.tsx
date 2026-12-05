"use client";

import { Donut } from "@/components/Donut";
import { FOCUS_POINTS } from "@/lib/observationFields";
import { BIG_RUN_MARGIN, PERFORMANCES, type Performance } from "@/lib/performance";
import { useStore, type FocusStat } from "@/lib/store";

const PERFORMANCE_NOTES: Record<Performance, string> = {
  激走: `人気より${BIG_RUN_MARGIN}つ以上上`,
  好走: "人気より上",
  人気通り: "人気と同じ",
  凡走: "人気より下",
};

const FINISH_COLORS = {
  first: "#1c1c1e",
  second: "#5a5a5f",
  third: "#9a9aa0",
  outOfPlace: "#d1d1d6",
};

export default function StatsPage() {
  const {
    getOverallStats,
    getFinishBreakdown,
    getOddsBandBreakdown,
    getPerformanceStats,
    getFocusStats,
  } = useStore();
  const stats = getOverallStats();
  const finish = getFinishBreakdown();
  const oddsBands = getOddsBandBreakdown();
  const performance = getPerformanceStats();
  const focusStats = getFocusStats();

  const segments = [
    { label: "1着", value: finish.first, color: FINISH_COLORS.first },
    { label: "2着", value: finish.second, color: FINISH_COLORS.second },
    { label: "3着", value: finish.third, color: FINISH_COLORS.third },
    { label: "着外", value: finish.outOfPlace, color: FINISH_COLORS.outOfPlace },
  ];

  return (
    <main className="mx-auto max-w-[380px] p-3 pb-6">
      <h1 className="mb-4 px-1.5 text-xl font-bold text-foreground">観察成績</h1>

      <div className="mb-3.5 rounded-[14px] border border-border bg-card p-4">
        <p className="mb-2 text-xs text-muted">
          評価◎の成績(結果入力済み{stats.resultedRaceCount}レース)
        </p>
        <div className="py-1 text-center">
          <div className="text-[52px] font-bold leading-none tabular-nums text-foreground">
            {Math.round(stats.placeRate)}
            <small className="text-[22px] font-semibold">%</small>
          </div>
          <p className="mt-1.5 text-[13px] text-muted">複勝率(3着以内)</p>
          <div className="mt-4 flex justify-center gap-6 border-t border-border pt-4">
            <SubStat value={`${Math.round(stats.winRate)}%`} label="単勝率" />
            <SubStat
              value={
                stats.estimatedReturnRate == null
                  ? "-"
                  : `${Math.round(stats.estimatedReturnRate)}%`
              }
              label="単勝回収率(概算)"
            />
          </div>
        </div>
      </div>

      <div className="mb-3.5 rounded-[14px] border border-border bg-card p-4">
        <p className="mb-3 text-xs text-muted">◎の着順内訳</p>
        {finish.total === 0 ? (
          <p className="text-sm text-muted">まだ結果が入力されたレースがありません。</p>
        ) : (
          <div className="flex items-center gap-4">
            <Donut
              segments={segments}
              centerValue={`${Math.round(stats.placeRate)}%`}
              centerLabel="複勝内"
            />
            <div className="flex-1">
              {segments.map((seg) => (
                <div key={seg.label} className="flex items-center gap-2 py-1 text-[13px]">
                  <span
                    className="h-3 w-3 shrink-0 rounded-[3px]"
                    style={{
                      backgroundColor: seg.color,
                      border: seg.color === "#d1d1d6" ? "1px solid var(--border)" : undefined,
                    }}
                  />
                  <span className="flex-1 text-foreground">{seg.label}</span>
                  <span className="font-semibold tabular-nums text-foreground/70">
                    {Math.round((seg.value / finish.total) * 100)}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="mb-3.5 rounded-[14px] border border-border bg-card p-4">
        <p className="mb-2 text-xs text-muted">
          ◎の人気と着順の比較(JRAの確定データで判定した{performance.total}レース)
        </p>
        {performance.total === 0 ? (
          <p className="text-sm text-muted">
            JRAのレースを選んで観察すると、結果の確定後に人気と比べた走りが集計されます。
          </p>
        ) : (
          <>
            <div className="flex justify-center gap-6 pb-3">
              <SubStat
                value={`${Math.round(performance.outperformRate)}%`}
                label="人気より上の着順"
              />
              <SubStat
                value={`${performance.counts["激走"]}`}
                label="激走"
              />
            </div>
            <div className="border-t border-border pt-2">
              {PERFORMANCES.map((p) => (
                <div key={p} className="flex items-center gap-2 py-1 text-[13px]">
                  <span className="flex-1 text-foreground">
                    {p}
                    <span className="ml-1.5 text-[11px] text-muted">{PERFORMANCE_NOTES[p]}</span>
                  </span>
                  <span className="w-8 text-right tabular-nums text-muted">
                    {performance.counts[p]}
                  </span>
                  <span className="w-10 text-right font-semibold tabular-nums text-foreground/70">
                    {Math.round((performance.counts[p] / performance.total) * 100)}%
                  </span>
                </div>
              ))}
            </div>
            {performance.counts["激走"] > 0 && (
              <p className="mt-2 text-[11px] text-muted">
                激走{performance.counts["激走"]}回のうち、3着以内(馬券圏内)は
                {performance.bigRunPlaceCount}回
              </p>
            )}
          </>
        )}
      </div>

      <FocusStatsCard stats={focusStats} />

      <div className="rounded-[14px] border border-border bg-card p-4">
        <p className="mb-2.5 text-xs text-muted">オッズ帯別の複勝率(◎)</p>
        {oddsBands.every((b) => b.count === 0) ? (
          <p className="text-sm text-muted">まだ結果が入力されたレースがありません。</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {oddsBands.map((b) => {
              // バーが短いと数値が収まらないので、半分未満のときはバーの右外に出す。
              const labelInside = b.placeRate >= 50;
              const label = `${Math.round(b.placeRate)}%`;
              return (
                <div key={b.band} className="flex items-center gap-2.5">
                  <span className="w-14 shrink-0 text-xs tabular-nums text-foreground/70">
                    {b.band}
                  </span>
                  <div className="flex h-[22px] flex-1 items-center overflow-hidden rounded-md bg-background">
                    {b.count > 0 && (
                      <>
                        <div
                          className={`flex h-full items-center justify-end rounded-md bg-accent ${
                            labelInside ? "px-1.5" : ""
                          }`}
                          style={{ width: `${b.placeRate}%` }}
                        >
                          {labelInside && (
                            <span className="text-[11px] font-semibold text-accent-foreground">
                              {label}
                            </span>
                          )}
                        </div>
                        {!labelInside && (
                          <span className="ml-1.5 text-[11px] font-semibold text-foreground/70">
                            {label}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  <span className="w-8 shrink-0 text-right text-xs text-muted">{b.count}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}

function SubStat({ value, label }: { value: string; label: string }) {
  return (
    <div className="text-center">
      <div className="text-[22px] font-bold tabular-nums text-foreground">{value}</div>
      <div className="mt-0.5 text-[11px] text-muted">{label}</div>
    </div>
  );
}

const FOCUS_LABELS: Record<FocusStat["key"], string> = {
  ...(Object.fromEntries(FOCUS_POINTS.map((p) => [p.key, p.label])) as Record<
    (typeof FOCUS_POINTS)[number]["key"],
    string
  >),
  none: "指定なし",
  all: "◎全体",
};

// 一番よい注目ポイントを言葉で出すのに必要な最低頭数(少ないと偶然の差が大きい)。
const INSIGHT_MIN_COUNT = 3;

function FocusStatsCard({ stats }: { stats: FocusStat[] }) {
  const all = stats.find((s) => s.key === "all")!;
  const rows = stats.filter((s) => s.key !== "all");
  const best = rows
    .filter((s) => s.key !== "none" && s.count >= INSIGHT_MIN_COUNT)
    .sort((a, b) => b.placeRate - a.placeRate)[0];

  return (
    <div className="mb-3.5 rounded-[14px] border border-border bg-card p-4">
      <p className="mb-2 text-xs text-muted">注目ポイント別の成績(◎をつけた{all.count}頭)</p>
      {all.count === 0 ? (
        <p className="text-sm text-muted">
          観察画面で◎に「馬体・気配・動き」をつけると、どこに注目したときに当たるかが集計されます。
        </p>
      ) : (
        <>
          {best && best.placeRate > all.placeRate && (
            <p className="mb-3 text-[13px] text-foreground">
              「{FOCUS_LABELS[best.key]}」に注目した◎の複勝率は
              <span className="mx-0.5 font-bold">{Math.round(best.placeRate)}%</span>
              (◎全体 {Math.round(all.placeRate)}%)
            </p>
          )}
          <div className="flex items-center gap-1 pb-1 text-[11px] text-muted">
            <span className="flex-1" />
            <span className="w-8 text-right">頭数</span>
            <span className="w-11 text-right">単勝率</span>
            <span className="w-11 text-right">複勝率</span>
            <span className="w-14 text-right">人気より上</span>
          </div>
          {rows.map((s) => (
            <FocusStatRow key={s.key} stat={s} baseline={all} />
          ))}
          <div className="mt-1 border-t border-border pt-1">
            <FocusStatRow stat={all} />
          </div>
          <p className="mt-2 text-[11px] text-muted">
            注目ポイントは複数選べるため、1頭が複数の行に入ります。「人気より上」はJRAの確定データがある馬だけで計算します。
          </p>
        </>
      )}
    </div>
  );
}

// baseline(◎全体)より複勝率が高い行は太字にする。
function FocusStatRow({ stat, baseline }: { stat: FocusStat; baseline?: FocusStat }) {
  const empty = stat.count === 0;
  const better = baseline != null && !empty && stat.placeRate > baseline.placeRate;
  const pct = (v: number | null) => (empty || v == null ? "-" : `${Math.round(v)}%`);
  return (
    <div
      className={`flex items-center gap-1 py-1 text-[13px] tabular-nums ${
        empty ? "text-muted" : "text-foreground"
      }`}
    >
      <span className={`flex-1 ${stat.key === "all" ? "text-muted" : ""}`}>
        {FOCUS_LABELS[stat.key]}
      </span>
      <span className="w-8 text-right text-muted">{stat.count}</span>
      <span className="w-11 text-right">{pct(stat.winRate)}</span>
      <span className={`w-11 text-right ${better ? "font-bold" : ""}`}>{pct(stat.placeRate)}</span>
      <span className="w-14 text-right">{pct(stat.outperformRate)}</span>
    </div>
  );
}
