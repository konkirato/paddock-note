import type { FinishPosition, Result } from "@/types";

// 人気と比べてどれだけ走ったか。差 = 単勝人気 - 着順(プラスほど人気より上の着順)。
export type Performance = "激走" | "好走" | "人気通り" | "凡走";

export const PERFORMANCES: Performance[] = ["激走", "好走", "人気通り", "凡走"];

// 人気よりこの数以上、上の着順なら「激走」とする。
export const BIG_RUN_MARGIN = 5;

export function finishCategory(position: number): FinishPosition {
  if (position === 1) return "1着";
  if (position === 2) return "2着";
  if (position === 3) return "3着";
  return "着外";
}

// 着順と人気の両方があるとき(=JRAの確定データで自動判定された結果)だけ判定する。
// 手入力レース、競走中止・失格(着順なし)は null。
export function classifyPerformance(result: Result): Performance | null {
  if (result.finishPosition == null || result.popularity == null) return null;
  const margin = result.popularity - result.finishPosition;
  if (margin >= BIG_RUN_MARGIN) return "激走";
  if (margin > 0) return "好走";
  if (margin === 0) return "人気通り";
  return "凡走";
}
