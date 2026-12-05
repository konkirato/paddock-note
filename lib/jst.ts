// 日本時間の日付・時刻の扱い。サーバー・ブラウザのタイムゾーンに依存しない。

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

// 日本時間の日付(YYYY-MM-DD)。addDays で前後の日にずらす。
export function jstDate(at: Date, addDays = 0): string {
  return new Date(at.getTime() + JST_OFFSET_MS + addDays * DAY_MS).toISOString().slice(0, 10);
}

// 日本時間の時刻(HH:MM)。
export function jstTime(at: string | Date): string {
  return new Date(new Date(at).getTime() + JST_OFFSET_MS).toISOString().slice(11, 16);
}

// "2026-12-06" → "12/6(日)"
export function formatRaceDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WEEKDAYS[d.getUTCDay()]})`;
}
