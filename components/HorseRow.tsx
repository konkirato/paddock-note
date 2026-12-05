import { ObservationCell } from "@/components/ObservationCell";
import { FOCUS_POINTS } from "@/lib/observationFields";
import type { WakuColorTokens } from "@/lib/theme";
import type { FocusPoint, MarkValue } from "@/types";

interface HorseRowProps {
  horseNo: number;
  wakuColor: WakuColorTokens;
  horseName: string | null; // 手入力のレースは null
  finishLabel: string | null; // 結果があるときの着順
  scratched: boolean;
  // 表示中のときだけ渡す(隠しているときは null)
  odds: { winOdds: number | null; popularity: number | null } | null;
  overall: MarkValue | null;
  focus: FocusPoint[];
  isOpen: boolean;
  onOpenOverall: () => void;
  onClearOverall: () => void;
  onToggleFocus: (point: FocusPoint) => void;
}

export function HorseRow({
  horseNo,
  wakuColor,
  horseName,
  finishLabel,
  scratched,
  odds,
  overall,
  focus,
  isOpen,
  onOpenOverall,
  onClearOverall,
  onToggleFocus,
}: HorseRowProps) {
  return (
    <div className={`flex items-center gap-2.5 px-3 py-2 ${scratched ? "opacity-45" : ""}`}>
      <div
        className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-md text-sm font-bold"
        style={{
          backgroundColor: wakuColor.bg,
          color: wakuColor.text,
          border: `1px solid ${wakuColor.border}`,
        }}
      >
        {horseNo}
      </div>

      <div className="min-w-0 flex-1">
        {horseName && (
          <div className="flex items-baseline gap-2">
            <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-foreground">
              {horseName}
              {scratched && <span className="ml-1.5 text-xs font-normal text-muted">取消</span>}
            </p>
            {odds && !scratched && <OddsLabel {...odds} />}
          </div>
        )}
        {!scratched && (
          <div className={`flex gap-1 ${horseName ? "mt-1" : ""}`}>
            {FOCUS_POINTS.map((point) => {
              const on = focus.includes(point.key);
              return (
                <button
                  key={point.key}
                  type="button"
                  onClick={() => onToggleFocus(point.key)}
                  aria-pressed={on}
                  className={`h-8 touch-manipulation rounded-full border px-3 text-xs ${
                    on
                      ? "border-accent bg-accent font-semibold text-accent-foreground"
                      : "border-border text-muted"
                  }`}
                >
                  {point.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {finishLabel && !scratched && <FinishBadge label={finishLabel} />}

      {scratched ? (
        <span className="w-12 shrink-0 text-center text-xs text-muted">取消</span>
      ) : (
        <ObservationCell
          mark={overall}
          isOpen={isOpen}
          onOpen={onOpenOverall}
          onClear={onClearOverall}
        />
      )}
    </div>
  );
}

// 「3.4倍 2人気」。上位人気(1〜3番人気)は目立たせる。
function OddsLabel({ winOdds, popularity }: { winOdds: number | null; popularity: number | null }) {
  if (winOdds == null && popularity == null) {
    return <span className="shrink-0 text-xs text-muted">-</span>;
  }
  const top = popularity != null && popularity <= 3;
  return (
    <span className="shrink-0 text-xs tabular-nums text-muted">
      {winOdds != null && <span>{winOdds.toFixed(1)}倍</span>}
      {popularity != null && (
        <span className={`ml-1 ${top ? "font-bold text-foreground" : ""}`}>{popularity}人気</span>
      )}
    </span>
  );
}

// 着順。3着以内は的中の色で目立たせる。
function FinishBadge({ label }: { label: string }) {
  const placed = ["1着", "2着", "3着"].includes(label);
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
        placed ? "bg-[#d7f0dd] text-[#1a7a33]" : "bg-[#f0f0f2] text-muted"
      }`}
    >
      {label}
    </span>
  );
}
