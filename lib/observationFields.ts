import type { FocusPoint } from "@/types";

// 注目ポイントの表示順とラベル。
export const FOCUS_POINTS: { key: FocusPoint; label: string }[] = [
  { key: "body", label: "馬体" },
  { key: "demeanor", label: "気配" },
  { key: "movement", label: "動き" },
];
