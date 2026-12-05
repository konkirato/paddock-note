import { Fragment } from "react";

import { HorseRow } from "@/components/HorseRow";
import { MarkSelectorBar } from "@/components/MarkSelectorBar";
import type { WakuColorTokens } from "@/lib/theme";
import type { FocusPoint, MarkValue } from "@/types";

export interface HorseListItem {
  horseNo: number;
  wakuColor: WakuColorTokens;
  horseName: string | null;
  finishLabel: string | null; // 結果があるときの着順(「1着」「着外」など)
  scratched: boolean;
  odds: { winOdds: number | null; popularity: number | null } | null; // 隠しているときは null
  overall: MarkValue | null;
  focus: FocusPoint[];
}

interface ObservationListProps {
  horses: HorseListItem[];
  openHorseNo: number | null;
  onOpenOverall: (horseNo: number) => void;
  onSetOverall: (horseNo: number, mark: MarkValue | null) => void;
  onToggleFocus: (horseNo: number, point: FocusPoint) => void;
}

export function ObservationList({
  horses,
  openHorseNo,
  onOpenOverall,
  onSetOverall,
  onToggleFocus,
}: ObservationListProps) {
  return (
    <div className="rounded-[14px] border border-border bg-card">
      <div className="flex items-center gap-2.5 border-b border-border px-3 py-2 text-xs text-muted">
        <span className="w-[30px] shrink-0 text-center">馬番</span>
        <span className="flex-1">注目ポイント(任意)</span>
        <span className="w-12 shrink-0 text-center">評価</span>
      </div>

      {horses.map((horse, index) => {
        const isOpen = openHorseNo === horse.horseNo;
        const isLast = index === horses.length - 1;

        return (
          <Fragment key={horse.horseNo}>
            <div className={!isLast && !isOpen ? "border-b border-border" : undefined}>
              <HorseRow
                horseNo={horse.horseNo}
                wakuColor={horse.wakuColor}
                horseName={horse.horseName}
                finishLabel={horse.finishLabel}
                scratched={horse.scratched}
                odds={horse.odds}
                overall={horse.overall}
                focus={horse.focus}
                isOpen={isOpen}
                onOpenOverall={() => onOpenOverall(horse.horseNo)}
                onClearOverall={() => onSetOverall(horse.horseNo, null)}
                onToggleFocus={(point) => onToggleFocus(horse.horseNo, point)}
              />
            </div>
            {isOpen ? (
              <MarkSelectorBar
                horseNo={horse.horseNo}
                currentMark={horse.overall}
                onSelect={(mark) => onSetOverall(horse.horseNo, mark)}
                onClear={() => onSetOverall(horse.horseNo, null)}
              />
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}
