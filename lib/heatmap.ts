// lib/heatmap.ts
// Pure date/grid logic for the yearly work heatmap (no React, easy to test).

export type Level = 0 | 1 | 2 | 3 | 4;

export interface Cell {
  key: string; // local date, YYYY-MM-DD
  date: Date;
  minutes: number;
  level: Level;
  future: boolean;
}

export interface Summary {
  totalMinutes: number;
  activeDays: number;
  longestStreak: number;
  currentStreak: number;
}

const pad = (n: number) => n.toString().padStart(2, "0");

/** Local calendar day as YYYY-MM-DD (not UTC, so a 1 AM session counts for the right day). */
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Darkness of a day: <1h, 1-2h, 2-4h, 4h+ of approved work. */
export function levelFor(minutes: number): Level {
  if (minutes <= 0) return 0;
  if (minutes < 60) return 1;
  if (minutes < 120) return 2;
  if (minutes < 240) return 3;
  return 4;
}

/** Weeks start on Saturday (Bangladesh). Days since the most recent Saturday: Sat=0, Sun=1 … Fri=6. */
export const daysSinceSaturday = (d: Date) => (d.getDay() + 1) % 7;

/** First Saturday shown in the grid: the Saturday `weeks` weeks before this week's Saturday. */
export function gridStart(today: Date, weeks = 52): Date {
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysSinceSaturday(today) - weeks * 7);
}

/** Add up approved minutes per local day. */
export function totalsFromSessions(
  rows: { start_time: string; duration_minutes: number | null }[],
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const r of rows) {
    const minutes = r.duration_minutes ?? 0;
    if (minutes <= 0) continue;
    const key = dayKey(new Date(r.start_time));
    totals.set(key, (totals.get(key) ?? 0) + minutes);
  }
  return totals;
}

/** weeks + 1 columns (oldest first), each with 7 cells Saturday..Friday. */
export function buildWeeks(today: Date, totals: Map<string, number>, weeks = 52): Cell[][] {
  const start = gridStart(today, weeks);
  const todayKey = dayKey(today);
  const columns: Cell[][] = [];
  for (let w = 0; w <= weeks; w++) {
    const column: Cell[] = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d);
      const key = dayKey(date);
      const future = key > todayKey;
      const minutes = future ? 0 : (totals.get(key) ?? 0);
      column.push({ key, date, minutes, level: levelFor(minutes), future });
    }
    columns.push(column);
  }
  return columns;
}

/** Month name above the column that contains the 1st of a month (first column too, if it fits). */
export function monthLabels(columns: Cell[][], locale?: string): (string | null)[] {
  const name = (d: Date) => d.toLocaleDateString(locale, { month: "short" });
  const labels = columns.map((col) => {
    const first = col.find((c) => c.date.getDate() === 1);
    return first ? name(first.date) : null;
  });
  if (columns.length > 0 && !labels[1] && !labels[2]) labels[0] = name(columns[0][0].date);
  return labels;
}

export function summarize(columns: Cell[][]): Summary {
  const days = columns.flat().filter((c) => !c.future);
  let totalMinutes = 0;
  let activeDays = 0;
  let longest = 0;
  let run = 0;
  for (const c of days) {
    totalMinutes += c.minutes;
    if (c.minutes > 0) {
      activeDays++;
      run++;
      longest = Math.max(longest, run);
    } else {
      run = 0;
    }
  }
  // current streak: consecutive active days ending today (or yesterday, if today has no work yet)
  let current = 0;
  let i = days.length - 1;
  if (i >= 0 && days[i].minutes === 0) i--;
  while (i >= 0 && days[i].minutes > 0) {
    current++;
    i--;
  }
  return { totalMinutes, activeDays, longestStreak: longest, currentStreak: current };
}
