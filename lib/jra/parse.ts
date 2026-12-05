// JRA公式サイト(JRADB)のページの解析。ネットワークにもDBにも依存しない。
// ページはそれぞれ1回ずつ実物で構造を確認したもの。表記が変わったら、ここだけ直せばよい。
import * as cheerio from "cheerio";

import { parseHorseId, parseMeetingCname, parseRaceCname, type MeetingKey } from "./codes";

export type EntryStatus = "running" | "scratched" | "excluded";
export type Surface = "芝" | "ダ" | "障";

export interface MeetingLink extends MeetingKey {
  cname: string;
}

export interface RaceListItem {
  raceNo: number;
  postTime: string | null; // "HH:MM"(日本時間)
  name: string;
  surface: Surface | null;
  distance: number | null;
  heads: number | null; // 登録頭数(枠順確定前は確定頭数ではない)
  cardCname: string;
  oddsCname: string | null;
}

export interface CardEntry {
  jraHorseId: string;
  horseName: string;
  waku: number | null; // 枠順確定前は null
  horseNo: number | null;
  status: EntryStatus;
}

export interface OddsEntry {
  jraHorseId: string;
  horseName: string;
  waku: number | null;
  horseNo: number;
  winOdds: number | null;
  status: EntryStatus;
  bodyWeight: number | null;
  bodyWeightDiff: number | null;
}

export interface ResultListItem {
  raceNo: number;
  resultCname: string;
  finalOddsCname: string | null;
}

export interface ResultEntry {
  jraHorseId: string;
  horseName: string;
  waku: number | null;
  horseNo: number;
  finishPosition: number | null; // 競走中止・失格・取消・除外は null
  finishNote: string | null; // 着順欄が数字でないときの表記
  status: EntryStatus;
  popularity: number | null;
  bodyWeight: number | null;
  bodyWeightDiff: number | null;
}

export interface RaceResult {
  // 払戻金が出ていて、かつ出走した全頭に着順(または「中止」などの表記)がある。
  // 払戻金が出た直後のページは5着までしか載っておらず、6着以下は後から追加されるため、
  // 払戻金だけで確定と判断すると6着以下の着順が欠ける。
  confirmed: boolean;
  entries: ResultEntry[];
}

const DO_ACTION = /doAction\(\s*'[^']*'\s*,\s*'([^']+)'\s*\)/;
const HREF_CNAME = /CNAME=([^&"'\s]+)/;

function cnameFromOnclick(onclick: string | undefined): string | null {
  const m = onclick ? DO_ACTION.exec(onclick) : null;
  return m ? m[1] : null;
}

function cnameFromHref(href: string | undefined): string | null {
  const m = href ? HREF_CNAME.exec(href) : null;
  return m ? m[1] : null;
}

function text(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function toInt(s: string): number | null {
  const m = /-?\d[\d,]*/.exec(s);
  return m ? Number(m[0].replace(/,/g, "")) : null;
}

function toOdds(s: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*$/.exec(s);
  return m ? Number(m[1]) : null;
}

// 「枠1白」→ 1
function wakuFromAlt(alt: string | undefined): number | null {
  const m = alt ? /枠(\d)/.exec(alt) : null;
  return m ? Number(m[1]) : null;
}

// 取消・除外の表記から出走状態を判定する。
function statusFromText(s: string): EntryStatus | null {
  if (s.includes("取消")) return "scratched";
  if (s.includes("除外")) return "excluded";
  return null;
}

// 「518(+9)」「478(0)」「計不」など → 馬体重と増減
export function parseBodyWeight(s: string): { weight: number | null; diff: number | null } {
  const m = /(\d{3})\s*(?:\(\s*([+-]?\d+)\s*\))?/.exec(s);
  if (!m) return { weight: null, diff: null };
  return { weight: Number(m[1]), diff: m[2] != null ? Number(m[2]) : null };
}

function surfaceOf(s: string): Surface | null {
  if (s.includes("障")) return "障";
  if (s.includes("ダ")) return "ダ";
  if (s.includes("芝")) return "芝";
  return null;
}

// 出馬表 開催選択(pw01dli00) → 開催日ごとのレース一覧へのリンク
export function parseCardMenu(html: string): MeetingLink[] {
  return uniqueMeetings(html, /pw01drl00\d+\/[0-9A-F]{2}/g);
}

// レース結果 開催選択(pw01sli00) → 開催日ごとの結果一覧へのリンク
// (開催当日の分は pw01srl00…、過去の分は pw01srl10…)
export function parseResultMenu(html: string): MeetingLink[] {
  return uniqueMeetings(html, /pw01srl\d+\/[0-9A-F]{2}/g);
}

function uniqueMeetings(html: string, pattern: RegExp): MeetingLink[] {
  const seen = new Map<string, MeetingLink>();
  for (const [cname] of html.matchAll(pattern)) {
    const key = parseMeetingCname(cname);
    if (key && !seen.has(cname)) seen.set(cname, { ...key, cname });
  }
  return [...seen.values()];
}

// 出馬表 レース選択(pw01drl00…)
export function parseRaceList(html: string): RaceListItem[] {
  const $ = cheerio.load(html);
  const items: RaceListItem[] = [];
  $("#race_list tbody tr").each((_, tr) => {
    const row = $(tr);
    const cardCname = cnameFromHref(row.find("th.race_num a").attr("href"));
    const key = cardCname ? parseRaceCname(cardCname) : null;
    if (!cardCname || !key) return;

    const time = /(\d{1,2})時(\d{2})分/.exec(row.find("td.time").text());
    items.push({
      raceNo: key.raceNo,
      postTime: time ? `${time[1].padStart(2, "0")}:${time[2]}` : null,
      name: text(row.find("td.race_name").text()),
      surface: surfaceOf(row.find("td.dist .course").text()),
      distance: toInt(row.find("td.dist span.dist").first().text()),
      heads: toInt(row.find("td.dist span.num").text()),
      cardCname,
      oddsCname: cnameFromOnclick(row.find("td.odds a").attr("onclick")),
    });
  });
  return items;
}

// 出馬表(pw01dde01…)の出走馬。過去の成績欄にも馬名や「番」があるので、行の直下のセルだけを見る。
export function parseCard(html: string): CardEntry[] {
  const $ = cheerio.load(html);
  const entries: CardEntry[] = [];
  $("tbody tr").each((_, tr) => {
    const row = $(tr);
    const link = row.children("td.horse").find(".name_line .name a").first();
    const jraHorseId = parseHorseId(link.attr("href") ?? "");
    if (!jraHorseId) return;

    const numText = text(row.children("td.num").text());
    entries.push({
      jraHorseId,
      horseName: text(link.text()),
      waku: wakuFromAlt(row.children("td.waku").find("img").attr("alt")),
      horseNo: /^\d+$/.test(numText) ? Number(numText) : null,
      status: statusFromText(text(row.children("td.horse").text())) ?? "running",
    });
  });
  return entries;
}

// 単勝・複勝オッズ(pw151ou…)。前売り・当日・確定後のどれでも同じ形。
// 枠番のセルは同じ枠の馬で rowspan されるので、直前の枠番を引き継ぐ。
export function parseOdds(html: string): OddsEntry[] {
  const $ = cheerio.load(html);
  const entries: OddsEntry[] = [];
  let waku: number | null = null;
  $("tr").each((_, tr) => {
    const row = $(tr);
    const oddsCell = row.children("td.odds_tan");
    if (oddsCell.length === 0) return;

    const wakuCell = row.children("td.waku");
    if (wakuCell.length > 0) waku = wakuFromAlt(wakuCell.find("img").attr("alt"));

    const link = row.children("td.horse").find("a").first();
    const jraHorseId = parseHorseId(link.attr("href") ?? "");
    const horseNo = toInt(row.children("td.num").text());
    if (!jraHorseId || horseNo == null) return;

    const oddsText = text(oddsCell.text());
    const weight = parseBodyWeight(text(row.children("td.h_weight").text()));
    entries.push({
      jraHorseId,
      horseName: text(link.text()),
      waku,
      horseNo,
      winOdds: toOdds(oddsText),
      status: statusFromText(oddsText) ?? "running",
      bodyWeight: weight.weight,
      bodyWeightDiff: weight.diff,
    });
  });
  return entries;
}

// レース結果 レース選択(pw01srl10…)
export function parseResultList(html: string): ResultListItem[] {
  const $ = cheerio.load(html);
  const items: ResultListItem[] = [];
  $("tbody tr").each((_, tr) => {
    const row = $(tr);
    const resultCname = cnameFromHref(row.find("th.race_num a").attr("href"));
    const key = resultCname ? parseRaceCname(resultCname) : null;
    if (!resultCname || !key) return;
    items.push({
      raceNo: key.raceNo,
      resultCname,
      finalOddsCname: cnameFromOnclick(row.find("td.odds a").attr("onclick")),
    });
  });
  return items;
}

// レース結果(pw01sde10…)。「単勝」列は人気の順位(オッズではない)。
export function parseResult(html: string): RaceResult {
  const $ = cheerio.load(html);
  const entries: ResultEntry[] = [];
  $("tbody tr").each((_, tr) => {
    const row = $(tr);
    const placeCell = row.children("td.place");
    if (placeCell.length === 0) return;

    const link = row.children("td.horse").find("a").first();
    const jraHorseId = parseHorseId(link.attr("href") ?? "");
    const horseNo = toInt(row.children("td.num").text());
    if (!jraHorseId || horseNo == null) return;

    const placeText = text(placeCell.text());
    const position = /^\d+$/.test(placeText) ? Number(placeText) : null;
    const weight = parseBodyWeight(text(row.children("td.h_weight").text()));
    entries.push({
      jraHorseId,
      horseName: text(link.text()),
      waku: wakuFromAlt(row.children("td.waku").find("img").attr("alt")),
      horseNo,
      finishPosition: position,
      finishNote: position == null && placeText !== "" ? placeText : null,
      status: statusFromText(placeText) ?? "running",
      popularity: toInt(row.children("td.pop").text()),
      bodyWeight: weight.weight,
      bodyWeightDiff: weight.diff,
    });
  });
  const hasRefund = $(".refund_area").length > 0;
  const allPlaced = entries.every(
    (e) => e.status !== "running" || e.finishPosition != null || e.finishNote != null
  );
  return { confirmed: hasRefund && allPlaced && entries.length > 0, entries };
}

// 単勝オッズから人気の順位を出す(同じオッズは同じ順位)。発売中は人気がページにないため。
export function rankByOdds(odds: { horseNo: number; winOdds: number | null }[]): Map<number, number> {
  const valid = odds.filter((o): o is { horseNo: number; winOdds: number } => o.winOdds != null);
  const ranks = new Map<number, number>();
  for (const o of valid) {
    ranks.set(o.horseNo, 1 + valid.filter((other) => other.winOdds < o.winOdds).length);
  }
  return ranks;
}
