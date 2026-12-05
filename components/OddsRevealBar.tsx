import { jstTime } from "@/lib/jst";

interface OddsRevealBarProps {
  shown: boolean;
  onToggle: () => void;
  oddsFetchedAt: string | null;
  oddsFinal: boolean;
}

// オッズ・人気は先入観になるため最初は隠し、見たいときに開く。
export function OddsRevealBar({ shown, onToggle, oddsFetchedAt, oddsFinal }: OddsRevealBarProps) {
  let note: string;
  if (!shown) note = "先入観なしで評価できるよう隠しています";
  else if (!oddsFetchedAt) note = "オッズはまだ発表されていません";
  else if (oddsFinal) note = "確定オッズ";
  else note = `${jstTime(oddsFetchedAt)}時点・自動で更新されます`;

  return (
    <div className="mb-2 flex items-center justify-between gap-2 rounded-[14px] border border-border bg-card px-3 py-2">
      <p className="min-w-0 text-xs text-muted">{note}</p>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={shown}
        className={`h-9 shrink-0 rounded-full border px-3.5 text-xs font-semibold ${
          shown
            ? "border-border bg-card text-foreground"
            : "border-accent bg-accent text-accent-foreground"
        }`}
      >
        {shown ? "オッズ・人気を隠す" : "オッズ・人気を見る"}
      </button>
    </div>
  );
}
