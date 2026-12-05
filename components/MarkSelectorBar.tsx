import type { MarkValue } from "@/types";

const MARK_VALUES: MarkValue[] = ["◎", "○", "△", "×"];

interface MarkSelectorBarProps {
  horseNo: number;
  currentMark: MarkValue | null;
  onSelect: (mark: MarkValue) => void;
  onClear: () => void;
}

export function MarkSelectorBar({ horseNo, currentMark, onSelect, onClear }: MarkSelectorBarProps) {
  return (
    <div className="flex flex-col gap-2 border-y border-border bg-background px-3 py-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted">{horseNo}番・評価</p>
        {currentMark && (
          <button type="button" onClick={onClear} className="text-xs text-muted underline">
            印を消す
          </button>
        )}
      </div>
      <div className="flex gap-1.5">
        {MARK_VALUES.map((mark) => {
          const isSelected = mark === currentMark;
          return (
            <button
              key={mark}
              type="button"
              onClick={() => onSelect(mark)}
              className={`h-11 flex-1 rounded-lg border text-lg font-bold ${
                isSelected
                  ? "border-accent bg-accent text-accent-foreground"
                  : "border-border bg-card text-foreground"
              }`}
            >
              {mark}
            </button>
          );
        })}
      </div>
    </div>
  );
}
