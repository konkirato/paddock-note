// JRA公式サイトへのリクエスト。サーバーに負荷をかけないよう、間隔をあけて1件ずつ送り、
// 1回の取り込みで送る件数にも上限を設ける。

export type JraPath = "accessD.html" | "accessO.html" | "accessS.html";

export interface JraFetcher {
  // ページ内のリンク(href の ?CNAME=)から得た cname は GET、doAction(…) から得た cname は POST で開く。
  // サイト自身の開き方に合わせている。
  fetch(path: JraPath, cname: string, method: "GET" | "POST"): Promise<string>;
  remaining(): number;
}

export class RequestBudgetExceeded extends Error {
  constructor() {
    super("この回の取り込みで送れるリクエスト数の上限に達しました");
  }
}

const BASE_URL = "https://www.jra.go.jp/JRADB/";
const DEFAULT_USER_AGENT = "Mozilla/5.0 (compatible; paddock-note/1.0)";

export function createJraFetcher(options: {
  maxRequests: number;
  minIntervalMs?: number;
  userAgent?: string;
}): JraFetcher {
  const minIntervalMs = options.minIntervalMs ?? 2000;
  const userAgent = options.userAgent || DEFAULT_USER_AGENT;
  let sent = 0;
  let lastSentAt = 0;

  return {
    remaining: () => options.maxRequests - sent,
    async fetch(path, cname, method) {
      if (sent >= options.maxRequests) throw new RequestBudgetExceeded();
      const wait = lastSentAt + minIntervalMs - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      sent += 1;
      lastSentAt = Date.now();

      const headers = { "User-Agent": userAgent };
      const res =
        method === "GET"
          ? await fetch(`${BASE_URL}${path}?CNAME=${cname}`, { headers, cache: "no-store" })
          : await fetch(`${BASE_URL}${path}`, {
              method: "POST",
              headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({ cname }).toString(),
              cache: "no-store",
            });
      if (!res.ok) throw new Error(`JRA ${path} ${cname}: HTTP ${res.status}`);
      // ページは Shift_JIS
      return new TextDecoder("shift_jis").decode(await res.arrayBuffer());
    },
  };
}
