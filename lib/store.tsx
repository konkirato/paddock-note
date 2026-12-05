"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  observationFromRow,
  observationToRow,
  raceFromRow,
  raceToRow,
  resultFromRow,
  resultToRow,
  type ObservationRow,
  type RaceRow,
  type ResultRow,
} from "@/lib/supabase/mappers";
import { createClient } from "@/lib/supabase/client";
import { randomId } from "@/lib/id";
import {
  PERFORMANCES,
  classifyPerformance,
  finishCategory,
  type Performance,
} from "@/lib/performance";
import { getWakuNumber } from "@/lib/waku";
import type {
  FinishPosition,
  FocusPoint,
  MarkValue,
  Observation,
  OddsBand,
  Race,
  Result,
} from "@/types";

interface RaceProgress {
  done: number;
  total: number;
}

export interface RaceSummary {
  primaryHorseNo: number | null; // ◎をつけた馬
  waku: number | null;
  status: "none" | "wait" | "hit" | "miss";
  hitLabel: string | null; // 例: "◎単勝" / "○複勝"
}

export interface FinishBreakdown {
  first: number;
  second: number;
  third: number;
  outOfPlace: number;
  total: number;
}

export interface OddsBandStat {
  band: OddsBand;
  count: number;
  placeCount: number;
  placeRate: number; // 0-100
}

// ◎の馬が人気と比べてどれだけ走ったか。着順と人気がわかる結果(自動判定)だけが対象。
export interface PerformanceStats {
  counts: Record<Performance, number>;
  total: number;
  outperformRate: number; // 人気より上の着順(激走+好走)の割合 0-100
  bigRunPlaceCount: number; // 激走のうち3着以内に入った数(馬券になった激走)
}

// 注目ポイント別の成績。◎をつけた全頭(結果あり)が対象。注目ポイントは複数選べるため、
// 1頭が複数の行に数えられる。"all" は比較用の◎全体、"none" は注目ポイントなし。
export interface FocusStat {
  key: FocusPoint | "none" | "all";
  count: number;
  winRate: number; // 0-100
  placeRate: number; // 0-100
  // 人気より上の着順(激走+好走)の割合。JRAの確定データがある馬だけで計算し、無ければ null
  outperformRate: number | null;
}

export interface OverallStats {
  observedRaceCount: number; // ◎を1頭以上つけたレース数
  resultedRaceCount: number; // うち結果入力済みのレース数
  winRate: number; // 単勝率 0-100
  placeRate: number; // 複勝率 0-100
  observedHorseCount: number; // 評価の印をつけた頭数の合計
  estimatedReturnRate: number | null; // 概算単勝回収率 0-100、対象レースが無ければnull
}

const ODDS_BANDS: OddsBand[] = ["~2.0", "~5.0", "~10.0", "~20.0", "20.0~"];

// 回収率概算用の代表オッズ(帯の中央値相当)。実オッズが無いための近似値。
const REPRESENTATIVE_ODDS: Record<OddsBand, number> = {
  "~2.0": 1.5,
  "~5.0": 3.5,
  "~10.0": 7.5,
  "~20.0": 15,
  "20.0~": 25,
};

interface StoreContextValue {
  races: Race[];
  getRace: (raceId: string) => Race | undefined;
  addRace: (input: Omit<Race, "id">) => string;
  // 頭数を減らした場合、範囲外になった馬の観察・結果データは削除する。
  updateRace: (raceId: string, patch: Partial<Omit<Race, "id">>) => void;
  // レース本体と、そのレースの観察・結果データをすべて削除する。
  deleteRace: (raceId: string) => void;

  getObservation: (raceId: string, horseNo: number) => Observation | undefined;
  // 評価の印をつける(null で消す)。
  setOverall: (raceId: string, horseNo: number, mark: MarkValue | null) => void;
  // 注目ポイントを付け外しする。
  toggleFocus: (raceId: string, horseNo: number, point: FocusPoint) => void;
  getRaceProgress: (raceId: string) => RaceProgress;
  getObservationsForRace: (raceId: string) => Observation[];

  getResult: (raceId: string, horseNo: number) => Result | undefined;
  setResult: (
    raceId: string,
    horseNo: number,
    finish: FinishPosition,
    oddsBand: OddsBand | null
  ) => void;

  getRaceSummary: (raceId: string) => RaceSummary;
  getOverallStats: () => OverallStats;
  getFinishBreakdown: () => FinishBreakdown;
  getOddsBandBreakdown: () => OddsBandStat[];
  getPerformanceStats: () => PerformanceStats;
  getFocusStats: () => FocusStat[];
}

const StoreContext = createContext<StoreContextValue | null>(null);

function observationId(raceId: string, horseNo: number) {
  return `${raceId}:${horseNo}`;
}

function resultId(raceId: string, horseNo: number) {
  return `${raceId}:${horseNo}`;
}

// レースの本命(統計の対象)。◎は何頭でもつけられるため、馬番がいちばん小さい◎の馬にする。
function findPrimary(observations: Observation[], raceId: string): Observation | undefined {
  return observations
    .filter((o) => o.raceId === raceId && o.overall === "◎")
    .sort((a, b) => a.horseNo - b.horseNo)[0];
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const supabase = useMemo(() => createClient(), []);
  const [races, setRacesState] = useState<Race[]>([]);
  const [observations, setObservationsState] = useState<Observation[]>([]);
  const [results, setResultsState] = useState<Result[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  // React の setState は更新関数を必ず同期的に評価するとは限らないため、
  // 同一イベント内で連続して同じ馬を更新する(印と注目ポイントを素早く押す)場合に前の
  // 更新結果を見落とすことがある。ref に最新値を持たせ、更新関数は常に
  // ref を起点に計算することで、呼び出し直後から確実に最新値を参照できる。
  const racesRef = useRef<Race[]>([]);
  const observationsRef = useRef<Observation[]>([]);
  const resultsRef = useRef<Result[]>([]);

  const setRaces = useCallback((updater: (prev: Race[]) => Race[]) => {
    const next = updater(racesRef.current);
    racesRef.current = next;
    setRacesState(next);
  }, []);

  const setObservations = useCallback((updater: (prev: Observation[]) => Observation[]) => {
    const next = updater(observationsRef.current);
    observationsRef.current = next;
    setObservationsState(next);
  }, []);

  const setResults = useCallback((updater: (prev: Result[]) => Result[]) => {
    const next = updater(resultsRef.current);
    resultsRef.current = next;
    setResultsState(next);
  }, []);

  // 同じ行への書き込みは、前の書き込みが終わってから送る。並行して送ると、
  // 後から送ったリクエストより先に送ったリクエストが遅れてDBに届いた場合に
  // 古い内容で上書きされ、画面には出ているのにリロードすると消える。
  // waitFor には先に終わっている必要がある行のキー(観察・結果ならレース行)を渡す。
  const writeQueuesRef = useRef(new Map<string, Promise<void>>());
  const enqueueWrite = useCallback(
    (key: string, write: () => Promise<void>, waitFor: string[] = []) => {
      const queues = writeQueuesRef.current;
      const pending = [key, ...waitFor]
        .map((k) => queues.get(k))
        .filter((p): p is Promise<void> => p !== undefined);
      const task = Promise.all(pending)
        .then(write)
        .catch((error) => console.error(error));
      queues.set(key, task);
      void task.then(() => {
        if (queues.get(key) === task) queues.delete(key);
      });
    },
    []
  );

  // 書き込みに失敗したとき、その行をDBの内容に戻す(DBに無ければローカルからも消す)。
  const restoreObservation = useCallback(
    async (id: string) => {
      const { data } = await supabase.from("observations").select("*").eq("id", id).maybeSingle();
      const row = data as ObservationRow | null;
      const heads = row ? racesRef.current.find((r) => r.id === row.race_id)?.heads : undefined;
      setObservations((prev) => {
        const rest = prev.filter((o) => o.id !== id);
        return row && heads ? [...rest, observationFromRow(row, heads)] : rest;
      });
    },
    [supabase, setObservations]
  );

  const restoreResult = useCallback(
    async (id: string) => {
      const { data } = await supabase.from("results").select("*").eq("id", id).maybeSingle();
      const row = data as ResultRow | null;
      setResults((prev) => {
        const rest = prev.filter((r) => r.id !== id);
        return row ? [...rest, resultFromRow(row)] : rest;
      });
    },
    [supabase, setResults]
  );

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const [racesRes, observationsRes, resultsRes] = await Promise.all([
        supabase.from("races").select("*"),
        supabase.from("observations").select("*"),
        supabase.from("results").select("*"),
      ]);
      if (cancelled) return;

      const error = racesRes.error ?? observationsRes.error ?? resultsRes.error;
      if (error) {
        console.error(error);
        setStatus("error");
        return;
      }

      const loadedRaces = ((racesRes.data ?? []) as RaceRow[]).map(raceFromRow);
      const headsByRaceId = new Map(loadedRaces.map((race) => [race.id, race.heads]));
      const loadedObservations = ((observationsRes.data ?? []) as ObservationRow[])
        .filter((row) => headsByRaceId.has(row.race_id))
        .map((row) => observationFromRow(row, headsByRaceId.get(row.race_id)!));
      const loadedResults = ((resultsRes.data ?? []) as ResultRow[]).map(resultFromRow);

      setRaces(() => loadedRaces);
      setObservations(() => loadedObservations);
      setResults(() => loadedResults);
      setStatus("ready");
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [supabase, setRaces, setObservations, setResults]);

  // DBから結果を読み直して手元に反映する。JRAから選んだレースは、着順が確定するとDB側の
  // トリガーが結果を書き込むため、画面にはこれで取り込む。送信待ちの手入力がある行は上書きしない。
  const reloadResults = useCallback(
    async (raceIds: string[]) => {
      if (raceIds.length === 0) return;
      const { data, error } = await supabase.from("results").select("*").in("race_id", raceIds);
      if (error) {
        console.error(error);
        return;
      }
      const fetched = (data as ResultRow[]).map(resultFromRow);
      if (fetched.length === 0) return;
      const pendingWrites = writeQueuesRef.current;
      setResults((prev) => {
        const byId = new Map(prev.map((r) => [r.id, r]));
        for (const result of fetched) {
          if (!pendingWrites.has(result.id)) byId.set(result.id, result);
        }
        return [...byId.values()];
      });
    },
    [supabase, setResults]
  );

  // 着順の確定を受け取って結果を反映する。
  // ・開いている間: Realtime で race_master が final になった通知を受け、そのレースを読み直す
  // ・バックグラウンドから戻ったとき: 通知が途切れている可能性があるので、
  //   JRAから選んだレースのうち結果がまだないものをまとめて読み直す
  useEffect(() => {
    if (status !== "ready") return;

    const channel = supabase
      .channel("race-master-final")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "race_master", filter: "status=eq.final" },
        (payload) => {
          const masterRaceId = (payload.new as { id?: string }).id;
          if (!masterRaceId) return;
          const raceIds = racesRef.current
            .filter((r) => r.masterRaceId === masterRaceId)
            .map((r) => r.id);
          void reloadResults(raceIds);
        }
      )
      .subscribe();

    function handleVisible() {
      if (document.visibilityState !== "visible") return;
      const resulted = new Set(resultsRef.current.map((r) => r.raceId));
      const waiting = racesRef.current
        .filter((r) => r.masterRaceId && !resulted.has(r.id))
        .map((r) => r.id);
      void reloadResults(waiting);
    }
    document.addEventListener("visibilitychange", handleVisible);

    return () => {
      document.removeEventListener("visibilitychange", handleVisible);
      void supabase.removeChannel(channel);
    };
  }, [status, supabase, reloadResults]);

  const getRace = useCallback((raceId: string) => races.find((r) => r.id === raceId), [races]);

  const addRace = useCallback(
    (input: Omit<Race, "id">) => {
      const id = randomId();
      const race: Race = { ...input, id };
      setRaces((prev) => [...prev, race]);
      enqueueWrite(id, async () => {
        const { error } = await supabase.from("races").insert(raceToRow(race));
        if (error) {
          console.error(error);
          setRaces((prev) => prev.filter((r) => r.id !== id));
        }
      });
      return id;
    },
    [supabase, setRaces, enqueueWrite]
  );

  const updateRace = useCallback(
    (raceId: string, patch: Partial<Omit<Race, "id">>) => {
      const previousRace = races.find((r) => r.id === raceId);
      if (!previousRace) return;
      const nextRace: Race = { ...previousRace, ...patch };

      setRaces((prev) => prev.map((r) => (r.id === raceId ? nextRace : r)));

      enqueueWrite(raceId, async () => {
        const { error } = await supabase.from("races").update(raceToRow(nextRace)).eq("id", raceId);
        if (error) {
          console.error(error);
          setRaces((prev) => prev.map((r) => (r.id === raceId ? previousRace : r)));
        }
      });

      // 頭数を減らした場合、範囲外(元の頭数以内だが新しい頭数を超える馬番)の
      // 観察・結果データはローカル/DB双方から削除して整合性を保つ。
      if (nextRace.heads < previousRace.heads) {
        const newHeads = nextRace.heads;
        let removedObservations: Observation[] = [];
        setObservations((prev) => {
          removedObservations = prev.filter((o) => o.raceId === raceId && o.horseNo > newHeads);
          return prev.filter((o) => !(o.raceId === raceId && o.horseNo > newHeads));
        });
        if (removedObservations.length > 0) {
          void supabase
            .from("observations")
            .delete()
            .eq("race_id", raceId)
            .gt("horse_no", newHeads)
            .then(({ error }) => {
              if (error) {
                console.error(error);
                setObservations((prev) => [...prev, ...removedObservations]);
              }
            });
        }

        let removedResults: Result[] = [];
        setResults((prev) => {
          removedResults = prev.filter((r) => r.raceId === raceId && r.horseNo > newHeads);
          return prev.filter((r) => !(r.raceId === raceId && r.horseNo > newHeads));
        });
        if (removedResults.length > 0) {
          void supabase
            .from("results")
            .delete()
            .eq("race_id", raceId)
            .gt("horse_no", newHeads)
            .then(({ error }) => {
              if (error) {
                console.error(error);
                setResults((prev) => [...prev, ...removedResults]);
              }
            });
        }
      }
    },
    [races, supabase, setRaces, setObservations, setResults, enqueueWrite]
  );

  const deleteRace = useCallback(
    (raceId: string) => {
      const previousRace = races.find((r) => r.id === raceId);
      if (!previousRace) return;

      // observations/results は races への外部キーに ON DELETE CASCADE が
      // 設定されているため、レース本体をDBから削除すればDB側は自動で消える。
      // ローカル state は自分で取り除く。
      let removedObservations: Observation[] = [];
      setObservations((prev) => {
        removedObservations = prev.filter((o) => o.raceId === raceId);
        return prev.filter((o) => o.raceId !== raceId);
      });

      let removedResults: Result[] = [];
      setResults((prev) => {
        removedResults = prev.filter((r) => r.raceId === raceId);
        return prev.filter((r) => r.raceId !== raceId);
      });

      setRaces((prev) => prev.filter((r) => r.id !== raceId));

      enqueueWrite(raceId, async () => {
        const { error } = await supabase.from("races").delete().eq("id", raceId);
        if (error) {
          console.error(error);
          setRaces((prev) => [...prev, previousRace]);
          setObservations((prev) => [...prev, ...removedObservations]);
          setResults((prev) => [...prev, ...removedResults]);
        }
      });
    },
    [races, supabase, setRaces, setObservations, setResults, enqueueWrite]
  );

  const getObservationsForRace = useCallback(
    (raceId: string) => observations.filter((o) => o.raceId === raceId),
    [observations]
  );

  const getObservation = useCallback(
    (raceId: string, horseNo: number) =>
      observations.find((o) => o.id === observationId(raceId, horseNo)),
    [observations]
  );

  // 1頭ぶんの観察を書き換えて保存する。update は ref の最新値を受け取る
  // (同じ馬を素早く続けて操作しても、前の操作の結果を見落とさない)。
  const updateObservation = useCallback(
    (raceId: string, horseNo: number, update: (current: Observation) => Observation) => {
      const race = races.find((r) => r.id === raceId);
      if (!race) return;
      const id = observationId(raceId, horseNo);

      setObservations((prev) => {
        const previous = prev.find((o) => o.id === id);
        const next = update(
          previous ?? {
            id,
            raceId,
            horseNo,
            waku: getWakuNumber(horseNo, race.heads),
            overall: null,
            focus: [],
          }
        );
        return previous ? prev.map((o) => (o.id === id ? next : o)) : [...prev, next];
      });

      // 送信時点の最新の行を送る(キュー待ちの間に入力が進んでいても最新が保存される)。
      enqueueWrite(
        id,
        async () => {
          const latest = observationsRef.current.find((o) => o.id === id);
          if (!latest) return;
          const { error } = await supabase
            .from("observations")
            .upsert(observationToRow(latest), { onConflict: "id" });
          if (error) {
            console.error(error);
            await restoreObservation(id);
          }
        },
        [raceId]
      );
    },
    [races, supabase, setObservations, enqueueWrite, restoreObservation]
  );

  const setOverall = useCallback(
    (raceId: string, horseNo: number, mark: MarkValue | null) =>
      updateObservation(raceId, horseNo, (o) => ({ ...o, overall: mark })),
    [updateObservation]
  );

  const toggleFocus = useCallback(
    (raceId: string, horseNo: number, point: FocusPoint) =>
      updateObservation(raceId, horseNo, (o) => ({
        ...o,
        focus: o.focus.includes(point)
          ? o.focus.filter((p) => p !== point)
          : [...o.focus, point],
      })),
    [updateObservation]
  );

  const getRaceProgress = useCallback(
    (raceId: string): RaceProgress => {
      const race = races.find((r) => r.id === raceId);
      const total = race?.heads ?? 0;
      const done = observations.filter((o) => o.raceId === raceId && o.overall != null).length;
      return { done, total };
    },
    [races, observations]
  );

  const getResult = useCallback(
    (raceId: string, horseNo: number) => results.find((r) => r.id === resultId(raceId, horseNo)),
    [results]
  );

  const setResult = useCallback(
    (raceId: string, horseNo: number, finish: FinishPosition, oddsBand: OddsBand | null) => {
      const id = resultId(raceId, horseNo);

      // 自動判定で入った人気・確定着順は引き継ぐ。ただし着順の区分を変えたら確定着順は
      // 食い違うので消す(DBのトリガー results_set_source と同じ扱い)。
      setResults((prev) => {
        const current = prev.find((r) => r.id === id);
        const keepPosition =
          current?.finishPosition != null && finishCategory(current.finishPosition) === finish;
        const next: Result = {
          id,
          raceId,
          horseNo,
          finish,
          oddsBand,
          finishPosition: keepPosition ? current!.finishPosition : null,
          popularity: current?.popularity ?? null,
        };
        return current ? prev.map((r) => (r.id === id ? next : r)) : [...prev, next];
      });

      enqueueWrite(
        id,
        async () => {
          const latest = resultsRef.current.find((r) => r.id === id);
          if (!latest) return;
          const { error } = await supabase
            .from("results")
            .upsert(resultToRow(latest), { onConflict: "id" });
          if (error) {
            console.error(error);
            await restoreResult(id);
          }
        },
        [raceId]
      );
    },
    [supabase, setResults, enqueueWrite, restoreResult]
  );

  const getRaceSummary = useCallback(
    (raceId: string): RaceSummary => {
      const race = races.find((r) => r.id === raceId);
      const primary = findPrimary(observations, raceId);
      if (!race || !primary) {
        return { primaryHorseNo: null, waku: null, status: "none", hitLabel: null };
      }
      const waku = getWakuNumber(primary.horseNo, race.heads);
      const result = results.find(
        (r) => r.raceId === raceId && r.horseNo === primary.horseNo
      );
      if (!result) {
        return { primaryHorseNo: primary.horseNo, waku, status: "wait", hitLabel: null };
      }
      if (result.finish === "1着") {
        return { primaryHorseNo: primary.horseNo, waku, status: "hit", hitLabel: "◎単勝" };
      }
      if (result.finish === "2着" || result.finish === "3着") {
        return { primaryHorseNo: primary.horseNo, waku, status: "hit", hitLabel: "○複勝" };
      }
      return { primaryHorseNo: primary.horseNo, waku, status: "miss", hitLabel: null };
    },
    [races, observations, results]
  );

  // ◎をつけた馬のうち、結果が入力済みのものだけを集計対象にする。
  const getPrimaryPicksWithResults = useCallback(() => {
    return races
      .map((race) => {
        const primary = findPrimary(observations, race.id);
        if (!primary) return null;
        const result = results.find(
          (r) => r.raceId === race.id && r.horseNo === primary.horseNo
        );
        if (!result) return null;
        return { race, result };
      })
      .filter((v): v is { race: Race; result: Result } => v !== null);
  }, [races, observations, results]);

  const getOverallStats = useCallback((): OverallStats => {
    const observedRaceCount = races.filter((race) =>
      observations.some((o) => o.raceId === race.id && o.overall === "◎")
    ).length;
    const picks = getPrimaryPicksWithResults();
    const resultedRaceCount = picks.length;
    const winCount = picks.filter((p) => p.result.finish === "1着").length;
    const placeCount = picks.filter((p) =>
      ["1着", "2着", "3着"].includes(p.result.finish)
    ).length;
    const observedHorseCount = observations.filter((o) => o.overall != null).length;

    // オッズ帯が未入力の結果は回収率の計算対象から除外する(的中率には含める)。
    const picksWithOdds = picks.filter((p) => p.result.oddsBand !== null);
    const estimatedReturnRate =
      picksWithOdds.length === 0
        ? null
        : (picksWithOdds.reduce((sum, p) => {
            if (p.result.finish !== "1着") return sum;
            return sum + REPRESENTATIVE_ODDS[p.result.oddsBand!] * 100;
          }, 0) /
            (picksWithOdds.length * 100)) *
          100;

    return {
      observedRaceCount,
      resultedRaceCount,
      winRate: resultedRaceCount === 0 ? 0 : (winCount / resultedRaceCount) * 100,
      placeRate: resultedRaceCount === 0 ? 0 : (placeCount / resultedRaceCount) * 100,
      observedHorseCount,
      estimatedReturnRate,
    };
  }, [races, observations, getPrimaryPicksWithResults]);

  const getFinishBreakdown = useCallback((): FinishBreakdown => {
    const picks = getPrimaryPicksWithResults();
    return {
      first: picks.filter((p) => p.result.finish === "1着").length,
      second: picks.filter((p) => p.result.finish === "2着").length,
      third: picks.filter((p) => p.result.finish === "3着").length,
      outOfPlace: picks.filter((p) => p.result.finish === "着外").length,
      total: picks.length,
    };
  }, [getPrimaryPicksWithResults]);

  const getOddsBandBreakdown = useCallback((): OddsBandStat[] => {
    const picks = getPrimaryPicksWithResults();
    return ODDS_BANDS.map((band) => {
      const inBand = picks.filter((p) => p.result.oddsBand === band);
      const placeCount = inBand.filter((p) =>
        ["1着", "2着", "3着"].includes(p.result.finish)
      ).length;
      return {
        band,
        count: inBand.length,
        placeCount,
        placeRate: inBand.length === 0 ? 0 : (placeCount / inBand.length) * 100,
      };
    });
  }, [getPrimaryPicksWithResults]);

  const getPerformanceStats = useCallback((): PerformanceStats => {
    const counts = Object.fromEntries(PERFORMANCES.map((p) => [p, 0])) as Record<
      Performance,
      number
    >;
    let bigRunPlaceCount = 0;
    for (const { result } of getPrimaryPicksWithResults()) {
      const performance = classifyPerformance(result);
      if (!performance) continue;
      counts[performance] += 1;
      if (performance === "激走" && result.finishPosition! <= 3) bigRunPlaceCount += 1;
    }
    const total = PERFORMANCES.reduce((sum, p) => sum + counts[p], 0);
    return {
      counts,
      total,
      outperformRate: total === 0 ? 0 : ((counts["激走"] + counts["好走"]) / total) * 100,
      bigRunPlaceCount,
    };
  }, [getPrimaryPicksWithResults]);

  const getFocusStats = useCallback((): FocusStat[] => {
    const resultById = new Map(results.map((r) => [r.id, r]));
    const picks = observations
      .filter((o) => o.overall === "◎")
      .map((o) => ({ focus: o.focus, result: resultById.get(resultId(o.raceId, o.horseNo)) }))
      .filter((p): p is { focus: FocusPoint[]; result: Result } => p.result !== undefined);

    function summarize(key: FocusStat["key"], group: typeof picks): FocusStat {
      const count = group.length;
      const rate = (n: number) => (count === 0 ? 0 : (n / count) * 100);
      const performances = group
        .map((p) => classifyPerformance(p.result))
        .filter((p): p is Performance => p !== null);
      const outperform = performances.filter((p) => p === "激走" || p === "好走").length;
      return {
        key,
        count,
        winRate: rate(group.filter((p) => p.result.finish === "1着").length),
        placeRate: rate(group.filter((p) => p.result.finish !== "着外").length),
        outperformRate:
          performances.length === 0 ? null : (outperform / performances.length) * 100,
      };
    }

    const points: FocusPoint[] = ["body", "demeanor", "movement"];
    return [
      ...points.map((point) =>
        summarize(point, picks.filter((p) => p.focus.includes(point)))
      ),
      summarize("none", picks.filter((p) => p.focus.length === 0)),
      summarize("all", picks),
    ];
  }, [observations, results]);

  const value = useMemo<StoreContextValue>(
    () => ({
      races,
      getRace,
      addRace,
      updateRace,
      deleteRace,
      getObservation,
      setOverall,
      toggleFocus,
      getRaceProgress,
      getObservationsForRace,
      getResult,
      setResult,
      getRaceSummary,
      getOverallStats,
      getFinishBreakdown,
      getOddsBandBreakdown,
      getPerformanceStats,
      getFocusStats,
    }),
    [
      races,
      getRace,
      updateRace,
      deleteRace,
      addRace,
      getObservation,
      setOverall,
      toggleFocus,
      getRaceProgress,
      getObservationsForRace,
      getResult,
      setResult,
      getRaceSummary,
      getOverallStats,
      getFinishBreakdown,
      getOddsBandBreakdown,
      getPerformanceStats,
      getFocusStats,
    ]
  );

  if (status === "loading") {
    return (
      <div className="flex min-h-full items-center justify-center p-6 text-sm text-muted">
        読み込み中...
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex min-h-full items-center justify-center p-6 text-sm text-muted">
        データの読み込みに失敗しました。再読み込みしてください。
      </div>
    );
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreContextValue {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error("useStore must be used within a StoreProvider");
  }
  return context;
}
