// src/components/exec/wing-overview.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { Flag } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/hooks/use-work-session";
import { ROLE_LABELS, formatMinutes } from "@/lib/types";
import type { WeeklyProgress } from "@/lib/types";

/**
 * Red flag rule: expected progress is linear across the week (Mon→Sun, Asia/Dhaka).
 * A member is flagged if they're >15 percentage points behind where they should be,
 * counting only approved time. Tune GRACE_POINTS to taste.
 */
const GRACE_POINTS = 15;

function expectedPct(): number {
  const dhaka = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Dhaka" }));
  const day = (dhaka.getDay() + 6) % 7; // Mon=0 … Sun=6
  const fraction = (day + (dhaka.getHours() * 60 + dhaka.getMinutes()) / 1440) / 7;
  return Math.round(fraction * 100);
}

export function WingOverview() {
  const [rows, setRows] = useState<WeeklyProgress[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase
      .from("weekly_progress")
      .select("*")
      .then(({ data, error }) => {
        if (error) toast.error(error.message);
        setRows((data ?? []) as WeeklyProgress[]);
        setLoading(false);
      });
  }, []);

  const expected = expectedPct();

  const table = useMemo(
    () =>
      rows
        .map((r) => {
          const pct = r.weekly_target_minutes > 0 ? Math.round((r.approved_minutes / r.weekly_target_minutes) * 100) : 100;
          return { ...r, pct, behind: pct + GRACE_POINTS < expected };
        })
        .sort((a, b) => b.pct - a.pct),
    [rows, expected],
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Wing overview — this week</h2>
        <p className="text-xs text-muted-foreground">Expected by now: ~{expected}%</p>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>Member</TableHead>
              <TableHead className="min-w-[10rem]">Progress</TableHead>
              <TableHead>Approved</TableHead>
              <TableHead>Target</TableHead>
              <TableHead>Pending</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-muted-foreground">Loading…</TableCell>
              </TableRow>
            )}
            {table.map((r, i) => (
              <TableRow key={r.user_id}>
                <TableCell>{i + 1}</TableCell>
                <TableCell>
                  <div className="font-medium">{r.full_name}</div>
                  <div className="text-xs text-muted-foreground">{ROLE_LABELS[r.role]}</div>
                </TableCell>
                <TableCell>
                  <Progress value={Math.min(100, r.pct)} />
                  <span className="text-xs text-muted-foreground">{r.pct}%</span>
                </TableCell>
                <TableCell>{formatMinutes(r.approved_minutes)}</TableCell>
                <TableCell>{formatMinutes(r.weekly_target_minutes)}</TableCell>
                <TableCell>
                  {r.pending_count > 0 ? <Badge variant="secondary">{r.pending_count}</Badge> : "—"}
                </TableCell>
                <TableCell>
                  {r.behind && (
                    <Badge variant="destructive" className="gap-1">
                      <Flag className="h-3 w-3" /> Behind
                    </Badge>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------
   Target management (exec): small inline editor, drop into a "Members" tab.
---------------------------------------------------------------------- */
export function TargetEditor({ userId, initialMinutes }: { userId: string; initialMinutes: number }) {
  const [hours, setHours] = useState(String(initialMinutes / 60));
  return (
    <Input
      className="w-20"
      type="number"
      min={0}
      max={40}
      step={0.5}
      value={hours}
      onChange={(e) => setHours(e.target.value)}
      onBlur={async () => {
        const mins = Math.round(Number(hours) * 60);
        if (!Number.isFinite(mins) || mins < 0 || mins === initialMinutes) return;
        const { error } = await supabase.from("users").update({ weekly_target_minutes: mins }).eq("id", userId);
        error ? toast.error(error.message) : toast.success("Target updated.");
      }}
    />
  );
}
