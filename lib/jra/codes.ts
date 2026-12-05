// JRAのページを開くための cname の読み取り。
// cname は「ページ種別 + 競馬場コード + 年 + 回 + 日 (+ レース番号) + 開催日 / 検証値」の形をしている。
// 末尾の検証値は計算方法が不明なため自分では組み立てず、ページのリンクから得た値をそのまま使う。

export const TRACK_BY_CODE: Record<string, string> = {
  "01": "札幌",
  "02": "函館",
  "03": "福島",
  "04": "新潟",
  "05": "東京",
  "06": "中山",
  "07": "中京",
  "08": "京都",
  "09": "阪神",
  "10": "小倉",
};

export interface MeetingKey {
  track: string; // 競馬場名(例: 中山)
  date: string; // YYYY-MM-DD
  kai: number;
  nichi: number;
}

export interface RaceKey extends MeetingKey {
  raceNo: number;
}

function toIsoDate(yyyymmdd: string): string {
  return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
}

// ページ種別の後ろの2桁は状態で変わる。結果の一覧とページは、開催当日は srl00 / sde01、
// 過去の開催は srl10 / sde10 だった。どれも受け付ける。

// 開催日単位のページ(出馬表のレース一覧 pw01drl00…, 結果のレース一覧 pw01srl00…/pw01srl10…)
const MEETING_CNAME = /^pw01(?:drl|srl)\d{2}(\d{2})\d{4}(\d{2})(\d{2})(\d{8})\/[0-9A-F]{2}$/;

// レース単位のページ(出馬表 pw01dde01…, 結果 pw01sde01…/pw01sde10…)
const RACE_CNAME = /^pw01(?:dde|sde)\d{2}(\d{2})\d{4}(\d{2})(\d{2})(\d{2})(\d{8})\/[0-9A-F]{2}$/;

export function parseMeetingCname(cname: string): MeetingKey | null {
  const m = MEETING_CNAME.exec(cname);
  if (!m) return null;
  const track = TRACK_BY_CODE[m[1]];
  if (!track) return null;
  return { track, kai: Number(m[2]), nichi: Number(m[3]), date: toIsoDate(m[4]) };
}

export function parseRaceCname(cname: string): RaceKey | null {
  const m = RACE_CNAME.exec(cname);
  if (!m) return null;
  const track = TRACK_BY_CODE[m[1]];
  if (!track) return null;
  return {
    track,
    kai: Number(m[2]),
    nichi: Number(m[3]),
    raceNo: Number(m[4]),
    date: toIsoDate(m[5]),
  };
}

// 馬のページへのリンク(例: pw01dud002020106909/1C)の末尾10桁がJRAの馬ID(生年+連番)。
// 先頭2桁はページの種類で変わる(出馬表は 00、結果は 10)ので無視する。
export function parseHorseId(href: string): string | null {
  const m = /pw01dud\d{2}(\d{10})\//.exec(href);
  return m ? m[1] : null;
}
