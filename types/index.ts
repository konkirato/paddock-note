// 印(マーク)の値。◎○△×の4段階。
export type MarkValue = "◎" | "○" | "△" | "×";

export interface Race {
  id: string;
  track: string; // 競馬場
  date: string; // ISO日付、例: "2026-07-24"
  raceNo: number; // レース番号(1〜12)
  heads: number; // 頭数(5〜18)
  // JRAから取り込んだレース(race_master)を選んだときの紐付け。手入力のレースは null。
  // 紐付いたレースは、着順が確定すると結果が自動で入る。
  masterRaceId?: string | null;
}

// 総合の印をつけるとき、どこに注目して評価したか(任意・複数可)。
export type FocusPoint = "body" | "demeanor" | "movement"; // 馬体・気配・動き

// 1頭ぶんの観察。馬は馬番と枠番(帽子色)で識別する(馬名はJRAから選んだレースでだけ表示)。
export interface Observation {
  id: string; // `${raceId}:${horseNo}`
  raceId: string;
  horseNo: number; // 馬番
  waku: number; // 枠番(1〜8)。lib/waku.ts の getWakuNumber で算出。
  overall: MarkValue | null; // 総合
  focus: FocusPoint[]; // 注目ポイント
  memo?: string; // ひとことメモ(任意)
}

// 着順は単勝・複勝の的中判定に使うため、1〜3着とそれ以外(着外)のみを区別する。
export type FinishPosition = "1着" | "2着" | "3着" | "着外";

// 単勝オッズ帯。的中率を帯ごとに集計する用途を想定。
export type OddsBand = "~2.0" | "~5.0" | "~10.0" | "~20.0" | "20.0~";

// 1頭ぶんの結果。オッズ帯は未入力のまま結果を確定できるため null を許容する
// (的中率の計算には使うが、オッズ関連の集計からは除外する)。
export interface Result {
  id: string; // `${raceId}:${horseNo}`
  raceId: string;
  horseNo: number;
  finish: FinishPosition;
  oddsBand: OddsBand | null;
  // JRAの確定データから自動判定したときだけ入る(手入力レースでは null)。人気との比較に使う。
  finishPosition: number | null; // 確定着順。競走中止・失格は null
  popularity: number | null; // 単勝人気
}
