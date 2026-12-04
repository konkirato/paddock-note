import { timingSafeEqual } from "node:crypto";

import { createJraFetcher } from "@/lib/jra/fetcher";
import { runIngest } from "@/lib/jra/ingest";
import { createAdminClient, createSupabaseIngestStore } from "@/lib/jra/supabaseStore";

// JRA公式サイトからレース情報を取り込む。定期実行(cron など)から数分おきに
//   curl -X POST -H "Authorization: Bearer $INGEST_SECRET" https://<host>/api/ingest
// のように呼ぶ。1回で送るリクエスト数には上限があり、残りは次の回に回る。

// 同じサーバー内で取り込みが重ならないようにする(前の回が終わる前に次の回が呼ばれた場合)。
let running = false;

function authorized(request: Request): boolean {
  const secret = process.env.INGEST_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: Request) {
  if (!authorized(request)) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (running) {
    return Response.json({ ok: false, error: "前の取り込みがまだ実行中です" }, { status: 409 });
  }

  running = true;
  try {
    const report = await runIngest({
      store: createSupabaseIngestStore(createAdminClient()),
      fetcher: createJraFetcher({
        maxRequests: Number(process.env.JRA_MAX_REQUESTS_PER_RUN) || 15,
        userAgent: process.env.JRA_USER_AGENT,
      }),
    });
    return Response.json({ ok: report.errors.length === 0, report });
  } catch (error) {
    console.error(error);
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  } finally {
    running = false;
  }
}
