// JRA公式サイトからレース情報を取り込む。定期実行から数分おきに呼ばれ、
// 1回ごとに「いま取りに行くべきページ」だけを、リクエスト数の上限内で取得する。
//
// 優先順:
//   1. 発見     出馬表メニュー → 開催日ごとのレース一覧(1時間ごと、夜間は3時間ごと)
//   2. 結果     発走10分後から、結果メニュー → 結果一覧 → 結果ページ + 確定オッズ(10分ごと)
//   3. 直前情報 発走1時間前から、オッズページ(オッズ・馬体重・取消)(4分ごと)
//   4. 出走馬   枠順確定前の出馬表(6時間ごと)。枠番が入ったら枠順確定とする
//   5. 前売り   枠順確定済みで発走が先のレースのオッズ(2時間ごと、夜間は6時間ごと)
// 結果は直前情報より先に処理するが、更新が必要な直前情報のレース数ぶん(最大6件)は
// 結果に使わずに残す。たまった結果は次の回以降に回る。
import { RequestBudgetExceeded, type JraFetcher } from "./fetcher";
import {
  parseCard,
  parseCardMenu,
  parseOdds,
  parseRaceList,
  parseResult,
  parseResultList,
  parseResultMenu,
  rankByOdds,
  type EntryStatus,
  type MeetingLink,
  type ResultListItem,
  type Surface,
} from "./parse";

// メニューの cname は固定値(検証値も変わらない)。
const CARD_MENU_CNAME = "pw01dli00/F3";
const RESULT_MENU_CNAME = "pw01sli00/AF";

const MINUTE = 60 * 1000;
const DISCOVERY_INTERVAL = 60 * MINUTE;
const RESULT_INTERVAL = 10 * MINUTE;
const RESULT_DELAY = 10 * MINUTE; // 発走からこの時間がたったら結果を見に行く
const RESULT_GIVE_UP_DAYS = 3; // これより前のレースは結果を探さない
const LIVE_WINDOW = 60 * MINUTE; // 発走までこの時間を切ったら直前情報を頻繁に取る
const LIVE_INTERVAL = 4 * MINUTE;
// 結果をまとめて取り込む回(ループを止めていた後など)でも直前情報が止まらないよう、
// 更新が必要な直前情報のレース数ぶん(最大この件数)を、結果より先に取り分けておく。
const LIVE_RESERVE_MAX = 6;
const CARD_INTERVAL = 6 * 60 * MINUTE;
const ADVANCE_ODDS_INTERVAL = 2 * 60 * MINUTE;

// 夜間(日本時間 18時〜翌7時)はレースがなく、前売りオッズもほとんど動かないので間隔を広げる。
// 結果と直前情報は発走時刻で決まるため、夜間には対象がなく影響しない。
const NIGHT_START_HOUR = 18;
const NIGHT_END_HOUR = 7;
const NIGHT_DISCOVERY_INTERVAL = 3 * 60 * MINUTE;
const NIGHT_ADVANCE_ODDS_INTERVAL = 6 * 60 * MINUTE;

export function isNightJst(at: Date): boolean {
  const hour = new Date(at.getTime() + 9 * 60 * MINUTE).getUTCHours();
  return hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR;
}

export type RaceStatus = "entries" | "drawn" | "final" | "cancelled";

export interface MasterRace {
  id: string;
  track: string;
  date: string;
  race_no: number;
  status: RaceStatus;
  post_time: string | null;
  card_cname: string | null;
  odds_cname: string | null;
  card_fetched_at: string | null;
  odds_fetched_at: string | null;
  result_checked_at: string | null;
}

export interface DiscoveredRace {
  track: string;
  date: string;
  race_no: number;
  kai: number;
  nichi: number;
  name: string;
  post_time: string | null;
  distance: number | null;
  surface: Surface | null;
  card_cname: string;
  odds_cname: string | null;
}

export type RacePatch = Partial<
  Pick<
    MasterRace,
    "status" | "card_fetched_at" | "odds_fetched_at" | "result_checked_at"
  > & { heads: number; result_cname: string }
>;

// 1回の書き込みに含める行は、すべて同じ列を持つ(欠けた列が null で上書きされないように)。
export type EntryRow =
  | {
      kind: "card";
      jra_horse_id: string;
      horse_name: string;
      waku: number | null;
      horse_no: number | null;
      status: EntryStatus;
    }
  | {
      kind: "odds";
      jra_horse_id: string;
      horse_name: string;
      waku: number | null;
      horse_no: number;
      status: EntryStatus;
      win_odds: number | null;
      popularity: number | null;
      body_weight: number | null;
      body_weight_diff: number | null;
    }
  | {
      kind: "result";
      jra_horse_id: string;
      horse_name: string;
      waku: number | null;
      horse_no: number;
      status: EntryStatus;
      win_odds: number | null;
      popularity: number | null;
      body_weight: number | null;
      body_weight_diff: number | null;
      finish_position: number | null;
      finish_note: string | null;
    };

export interface IngestStore {
  getFetchedAt(key: string): Promise<Date | null>;
  setFetchedAt(key: string, at: Date): Promise<void>;
  upsertRaces(races: DiscoveredRace[]): Promise<void>;
  listRaces(fromDate: string, toDate: string): Promise<MasterRace[]>;
  updateRace(id: string, patch: RacePatch): Promise<void>;
  upsertEntries(raceId: string, rows: EntryRow[]): Promise<void>;
  // 枠順確定後、馬番の付かなかった馬(回避など)を消す。
  deleteUnnumberedEntries(raceId: string): Promise<void>;
}

export interface IngestReport {
  requests: number;
  discoveredRaces: number;
  finalizedRaces: string[];
  liveOddsRaces: string[];
  cardRaces: string[];
  advanceOddsRaces: string[];
  resultsDeferred: boolean; // 直前情報の枠を残すため、結果の一部を次の回に回した
  stoppedByBudget: boolean;
  errors: string[];
}

// 日本時間の日付(YYYY-MM-DD)。サーバーのタイムゾーンに依存しない。
export function jstDate(at: Date, addDays = 0): string {
  return new Date(at.getTime() + 9 * 60 * MINUTE + addDays * 24 * 60 * MINUTE)
    .toISOString()
    .slice(0, 10);
}

export function jstTimestamp(date: string, hhmm: string): string {
  return `${date}T${hhmm}:00+09:00`;
}

function olderThan(at: string | Date | null, interval: number, now: Date): boolean {
  if (at == null) return true;
  return now.getTime() - new Date(at).getTime() >= interval;
}

function label(race: MasterRace): string {
  return `${race.date} ${race.track}${race.race_no}R`;
}

export async function runIngest({
  store,
  fetcher,
  now = new Date(),
}: {
  store: IngestStore;
  fetcher: JraFetcher;
  now?: Date;
}): Promise<IngestReport> {
  const startBudget = fetcher.remaining();
  const night = isNightJst(now);
  const report: IngestReport = {
    requests: 0,
    discoveredRaces: 0,
    finalizedRaces: [],
    liveOddsRaces: [],
    cardRaces: [],
    advanceOddsRaces: [],
    resultsDeferred: false,
    stoppedByBudget: false,
    errors: [],
  };

  // 1つのレースで失敗しても、ほかのレースの取り込みは続ける。上限に達したら全体を止める。
  async function attempt(what: string, fn: () => Promise<void>): Promise<boolean> {
    try {
      await fn();
      return true;
    } catch (error) {
      if (error instanceof RequestBudgetExceeded) throw error;
      report.errors.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  try {
    await attempt("出馬表メニュー", discover);
    const races = await store.listRaces(jstDate(now, -RESULT_GIVE_UP_DAYS), jstDate(now, 7));
    const liveDue = races.filter(
      (r) => isLive(r) && r.odds_cname && olderThan(r.odds_fetched_at, LIVE_INTERVAL, now)
    );
    await collectResults(races, Math.min(liveDue.length, LIVE_RESERVE_MAX));
    await refreshOdds(races.filter(isLive), LIVE_INTERVAL, report.liveOddsRaces);
    await refreshCards(races);
    await refreshOdds(
      races.filter((r) => r.status === "drawn" && !isLive(r) && !isPast(r)),
      night ? NIGHT_ADVANCE_ODDS_INTERVAL : ADVANCE_ODDS_INTERVAL,
      report.advanceOddsRaces
    );
  } catch (error) {
    if (!(error instanceof RequestBudgetExceeded)) throw error;
    report.stoppedByBudget = true;
  }
  report.requests = startBudget - fetcher.remaining();
  return report;

  function postTimeMs(race: MasterRace): number | null {
    return race.post_time ? new Date(race.post_time).getTime() : null;
  }

  function isPast(race: MasterRace): boolean {
    const t = postTimeMs(race);
    return t != null && t <= now.getTime();
  }

  function isLive(race: MasterRace): boolean {
    const t = postTimeMs(race);
    return (
      race.status === "drawn" &&
      t != null &&
      t - now.getTime() <= LIVE_WINDOW &&
      now.getTime() - t <= RESULT_DELAY
    );
  }

  async function discover() {
    const interval = night ? NIGHT_DISCOVERY_INTERVAL : DISCOVERY_INTERVAL;
    if (!olderThan(await store.getFetchedAt("card_menu"), interval, now)) return;

    const menu = parseCardMenu(await fetcher.fetch("accessD.html", CARD_MENU_CNAME, "POST"));
    const today = jstDate(now);
    for (const meeting of menu.filter((m) => m.date >= today)) {
      await attempt(`レース一覧 ${meeting.date} ${meeting.track}`, async () => {
        const list = parseRaceList(await fetcher.fetch("accessD.html", meeting.cname, "POST"));
        const races: DiscoveredRace[] = list.map((item) => ({
          track: meeting.track,
          date: meeting.date,
          race_no: item.raceNo,
          kai: meeting.kai,
          nichi: meeting.nichi,
          name: item.name,
          post_time: item.postTime ? jstTimestamp(meeting.date, item.postTime) : null,
          distance: item.distance,
          surface: item.surface,
          card_cname: item.cardCname,
          odds_cname: item.oddsCname,
        }));
        await store.upsertRaces(races);
        report.discoveredRaces += races.length;
      });
    }
    await store.setFetchedAt("card_menu", now);
  }

  // reserve: 直前情報のために残しておくリクエスト数。結果はこれに手を付けない。
  async function collectResults(races: MasterRace[], reserve: number) {
    const waiting = races.filter((r) => {
      const t = postTimeMs(r);
      return (
        (r.status === "entries" || r.status === "drawn") &&
        t != null &&
        now.getTime() - t >= RESULT_DELAY &&
        olderThan(r.result_checked_at, RESULT_INTERVAL, now)
      );
    });
    if (waiting.length === 0) return;

    let menu: MeetingLink[] | null = null;
    const lists = new Map<string, ResultListItem[]>(); // key: `${track}|${date}`

    for (const race of waiting) {
      // このレースに要る件数: 結果ページ + 確定オッズ、まだなら結果メニューと結果一覧。
      // 直前情報の枠を残して足りなければ、残りは次の回に回す(全体は止めずに直前情報へ進む)。
      const listKey = `${race.track}|${race.date}`;
      const needed = 2 + (menu ? 0 : 1) + (lists.has(listKey) ? 0 : 1);
      if (fetcher.remaining() - reserve < needed) {
        report.resultsDeferred = true;
        return;
      }

      const ok = await attempt(`結果 ${label(race)}`, async () => {
        menu ??= parseResultMenu(await fetcher.fetch("accessS.html", RESULT_MENU_CNAME, "POST"));
        const meeting = menu.find((m) => m.track === race.track && m.date === race.date);
        if (meeting && !lists.has(listKey)) {
          lists.set(
            listKey,
            parseResultList(await fetcher.fetch("accessS.html", meeting.cname, "POST"))
          );
        }
        const item = lists.get(listKey)?.find((i) => i.raceNo === race.race_no);
        if (!item) {
          await store.updateRace(race.id, { result_checked_at: now.toISOString() });
          return;
        }

        const result = parseResult(await fetcher.fetch("accessS.html", item.resultCname, "GET"));
        if (!result.confirmed || result.entries.length === 0) {
          await store.updateRace(race.id, { result_checked_at: now.toISOString() });
          return;
        }
        const finalOdds = item.finalOddsCname
          ? parseOdds(await fetcher.fetch("accessO.html", item.finalOddsCname, "POST"))
          : [];
        const oddsByNo = new Map(finalOdds.map((o) => [o.horseNo, o.winOdds]));

        await store.upsertEntries(
          race.id,
          result.entries.map((e) => ({
            kind: "result",
            jra_horse_id: e.jraHorseId,
            horse_name: e.horseName,
            waku: e.waku,
            horse_no: e.horseNo,
            status: e.status,
            win_odds: e.status === "running" ? (oddsByNo.get(e.horseNo) ?? null) : null,
            popularity: e.status === "running" ? e.popularity : null,
            body_weight: e.bodyWeight,
            body_weight_diff: e.bodyWeightDiff,
            finish_position: e.finishPosition,
            finish_note: e.finishNote,
          }))
        );
        await store.deleteUnnumberedEntries(race.id);
        // 着順を書いてから final にする(final への変更でユーザーの結果が自動判定される)。
        await store.updateRace(race.id, {
          status: "final",
          heads: Math.max(...result.entries.map((e) => e.horseNo)),
          result_cname: item.resultCname,
          result_checked_at: now.toISOString(),
        });
        report.finalizedRaces.push(label(race));
      });
      if (!ok) await markTried(race, { result_checked_at: now.toISOString() });
    }
  }

  async function refreshOdds(targets: MasterRace[], interval: number, done: string[]) {
    const due = targets
      .filter((r) => r.odds_cname && olderThan(r.odds_fetched_at, interval, now))
      .sort((a, b) => (postTimeMs(a) ?? Infinity) - (postTimeMs(b) ?? Infinity));
    for (const race of due) {
      const ok = await attempt(`オッズ ${label(race)}`, async () => {
        const odds = parseOdds(await fetcher.fetch("accessO.html", race.odds_cname!, "POST"));
        if (odds.length === 0) throw new Error("出走馬が読み取れませんでした");
        const ranks = rankByOdds(odds.filter((o) => o.status === "running"));
        await store.upsertEntries(
          race.id,
          odds.map((o) => ({
            kind: "odds",
            jra_horse_id: o.jraHorseId,
            horse_name: o.horseName,
            waku: o.waku,
            horse_no: o.horseNo,
            status: o.status,
            win_odds: o.status === "running" ? o.winOdds : null,
            popularity: ranks.get(o.horseNo) ?? null,
            body_weight: o.bodyWeight,
            body_weight_diff: o.bodyWeightDiff,
          }))
        );
        await store.updateRace(race.id, { odds_fetched_at: now.toISOString() });
        done.push(label(race));
      });
      // 失敗しても試した時刻を残し、次は間隔をあけてから試す(壊れたページで毎回の上限を使い切らない)。
      if (!ok) await markTried(race, { odds_fetched_at: now.toISOString() });
    }
  }

  async function markTried(race: MasterRace, patch: RacePatch) {
    await attempt(`取得時刻の記録 ${label(race)}`, () => store.updateRace(race.id, patch));
  }

  async function refreshCards(races: MasterRace[]) {
    const due = races.filter(
      (r) =>
        r.status === "entries" &&
        r.card_cname &&
        r.date >= jstDate(now) &&
        olderThan(r.card_fetched_at, CARD_INTERVAL, now)
    );
    for (const race of due) {
      const ok = await attempt(`出馬表 ${label(race)}`, async () => {
        const entries = parseCard(await fetcher.fetch("accessD.html", race.card_cname!, "GET"));
        if (entries.length === 0) throw new Error("出走馬が読み取れませんでした");
        await store.upsertEntries(
          race.id,
          entries.map((e) => ({
            kind: "card",
            jra_horse_id: e.jraHorseId,
            horse_name: e.horseName,
            waku: e.waku,
            horse_no: e.horseNo,
            status: e.status,
          }))
        );
        const numbers = entries.flatMap((e) => (e.horseNo == null ? [] : [e.horseNo]));
        if (numbers.length > 0) {
          await store.deleteUnnumberedEntries(race.id);
          await store.updateRace(race.id, {
            status: "drawn",
            heads: Math.max(...numbers),
            card_fetched_at: now.toISOString(),
          });
          // 同じ回のうちに前売りオッズの対象にする
          race.status = "drawn";
        } else {
          await store.updateRace(race.id, { card_fetched_at: now.toISOString() });
        }
        report.cardRaces.push(label(race));
      });
      if (!ok) await markTried(race, { card_fetched_at: now.toISOString() });
    }
  }
}
