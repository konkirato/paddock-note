"use client";

import { useLongPress } from "@/hooks/useLongPress";
import type { MarkValue } from "@/types";

interface ObservationCellProps {
  mark: MarkValue | null;
  isOpen: boolean;
  onOpen: () => void;
  onClear: () => void;
}

// 評価の印のボタン。タップで印の選択を開き、長押しで印を消す。
export function ObservationCell({ mark, isOpen, onOpen, onClear }: ObservationCellProps) {
  const longPress = useLongPress({
    onLongPress: onClear,
    onClick: onOpen,
  });

  const classes =
    mark !== null
      ? "border-accent bg-accent text-accent-foreground"
      : isOpen
        ? "border-accent bg-card text-foreground"
        : "border-border bg-card text-foreground";

  return (
    <button
      type="button"
      {...longPress}
      aria-label="評価"
      className={`h-12 w-12 shrink-0 touch-manipulation select-none rounded-lg border-2 text-xl font-bold ${classes}`}
    >
      {mark ?? ""}
    </button>
  );
}
