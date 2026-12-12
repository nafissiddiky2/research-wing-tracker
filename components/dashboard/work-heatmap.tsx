// components/dashboard/work-heatmap.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/hooks/use-work-session";
import { formatMinutes } from "@/lib/types";
import {
  buildWeeks,
  gridStart,
  monthLabels,
  summarize,
  totalsFromSessions,
  type Cell,
  type Level,
} from "@/lib/heatmap";

// literal class names so Tailwind can see them
const LEVEL_CLASS: Record<Level, string> = {
  0: "bg-muted",
  1: "bg-emerald-200 dark:bg-emerald-900",
  2: "bg-emerald-400 dark:bg-emerald-700",
  3: "bg-emerald-500 dark:bg-emerald-500",
  4: "bg-emerald-700 dark:bg-emerald-300",
};

const ROW_LABELS = ["", "Mon", "", "Wed", "", "Fri", ""];

const describe = (c: Cell) => {
  const day = c.date.toLocaleDateString(undefined, { dateStyle: "medium" });
  return c.minutes > 0 ? `${formatMinutes(c.minutes)} approved on ${day}` : `No approved work on ${day}`;
};

/** GitHub-style yearly activity grid of approved (verified) work per day. */
export function WorkHeatmap({ userId, refreshKey }: { userId: string; refreshKey?: unknown }) {
  const [totals, setTotals] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Cell | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error: err } = await supabase
        .from("work_sessions")
        .select("start_time, duration_minutes")
        .eq("user_id", userId)
        .eq("status", "approved")
        .gte("start_time", gridStart(new Date()).toISOString())
        .limit(5000);
      if (cancelled) return;
      if (err) {
        setError(err.message);
      } else {
        setError(null);
        setTotals(totalsFromSessions((data ?? []) as { start_time: string; duration_minutes: number | null }[]));
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, refreshKey]);

  const columns = useMemo(() => buildWeeks(new Date(), totals), [totals]);
  const labels = useMemo(() => monthLabels(columns), [columns]);
  const summary = useMemo(() => summarize(columns), [columns]);

  // on small screens start at the right edge so the latest weeks are visible
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [loading]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {loading ? "Work activity" : `${formatMinutes(summary.totalMinutes)} of approved work in the last year`}
        </CardTitle>
        <CardDescription>
          Each square is a day. Only approved (verified) sessions count.
          {!loading && (
            <>
              {" "}
              {summary.activeDays} active {summary.activeDays === 1 ? "day" : "days"} · longest streak{" "}
              {summary.longestStreak} · current streak {summary.currentStreak}
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {error && <p className="text-sm text-destructive">Could not load activity: {error}</p>}

        <div ref={scrollRef} className="overflow-x-auto pb-2">
          <div className="inline-block min-w-max">
            <div className="ml-8 flex h-4 gap-[3px] text-[10px] leading-4 text-muted-foreground">
              {labels.map((l, i) => (
                <div key={i} className="w-3 whitespace-nowrap">
                  {l}
                </div>
              ))}
            </div>

            <div className="flex gap-[3px]">
              <div className="mr-1 flex w-7 flex-col gap-[3px] text-[10px] leading-3 text-muted-foreground">
                {ROW_LABELS.map((l, i) => (
                  <div key={i} className="h-3">
                    {l}
                  </div>
                ))}
              </div>

              {columns.map((col, w) => (
                <div key={w} className="flex flex-col gap-[3px]">
                  {col.map((c) => (
                    <div
                      key={c.key}
                      title={c.future ? undefined : describe(c)}
                      aria-label={c.future ? undefined : describe(c)}
                      onClick={() => !c.future && setSelected(c)}
                      className={`h-3 w-3 rounded-[2px] ${
                        c.future ? "invisible" : `${LEVEL_CLASS[c.level]} cursor-pointer hover:ring-1 hover:ring-foreground/40`
                      } ${selected?.key === c.key ? "ring-1 ring-foreground" : ""}`}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{selected ? describe(selected) : "Tap or hover a square to see the day."}</span>
          <span className="flex items-center gap-1" title="Less than 1h, 1-2h, 2-4h, 4h or more per day">
            Less
            {([0, 1, 2, 3, 4] as Level[]).map((l) => (
              <span key={l} className={`inline-block h-3 w-3 rounded-[2px] ${LEVEL_CLASS[l]}`} />
            ))}
            More
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
