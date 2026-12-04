import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { IngestStore, MasterRace } from "./ingest";

// 取り込み処理専用。secret key(service role)を使うため RLS を通らずに共通テーブルへ書ける。
// サーバー側でだけ使い、クライアントへ渡さないこと。
export function createAdminClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SECRET_KEY が必要です");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function check<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

export function createSupabaseIngestStore(supabase: SupabaseClient): IngestStore {
  return {
    async getFetchedAt(key) {
      const row = check(
        await supabase.from("ingest_state").select("fetched_at").eq("key", key).maybeSingle()
      );
      return row ? new Date(row.fetched_at) : null;
    },

    async setFetchedAt(key, at) {
      check(
        await supabase
          .from("ingest_state")
          .upsert({ key, fetched_at: at.toISOString() }, { onConflict: "key" })
      );
    },

    async upsertRaces(races) {
      if (races.length === 0) return;
      // status は含めない(既存のレースの状態は変えず、新しいレースは既定の entries になる)。
      check(await supabase.from("race_master").upsert(races, { onConflict: "track,date,race_no" }));
    },

    async listRaces(fromDate, toDate) {
      const rows = check(
        await supabase
          .from("race_master")
          .select(
            "id, track, date, race_no, status, post_time, card_cname, odds_cname, card_fetched_at, odds_fetched_at, result_checked_at"
          )
          .gte("date", fromDate)
          .lte("date", toDate)
          .neq("status", "cancelled")
      );
      return rows as MasterRace[];
    },

    async updateRace(id, patch) {
      check(await supabase.from("race_master").update(patch).eq("id", id));
    },

    async upsertEntries(raceId, rows) {
      if (rows.length === 0) return;
      // kind は列の組み合わせを型で区別するためのもので、DBには送らない。
      const payload = rows.map((entry) => {
        const row: Record<string, unknown> = { ...entry, race_id: raceId };
        delete row.kind;
        return row;
      });
      check(
        await supabase
          .from("race_entries")
          .upsert(payload, { onConflict: "race_id,jra_horse_id" })
      );
    },

    async deleteUnnumberedEntries(raceId) {
      check(
        await supabase.from("race_entries").delete().eq("race_id", raceId).is("horse_no", null)
      );
    },
  };
}
