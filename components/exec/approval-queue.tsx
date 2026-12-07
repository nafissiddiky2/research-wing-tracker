// components/exec/approval-queue.tsx  (used by Research Executives and Research Engineers)
"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SELECT_CLASS } from "@/components/fields/field-select";
import { supabase } from "@/hooks/use-work-session";
import { ReportViewer } from "@/components/report/report-viewer";
import { FIELDS, FIELD_LABELS, ROLE_LABELS, formatMinutes } from "@/lib/types";
import type { ResearchField, SessionReport, UserProfile, WorkSession } from "@/lib/types";

type QueueItem = WorkSession & {
  users: Pick<UserProfile, "full_name" | "email" | "role">;
  session_reports: SessionReport | SessionReport[] | null;
};

const firstReport = (r: QueueItem["session_reports"]) => (Array.isArray(r) ? r[0] : r) ?? null;

export function ApprovalQueue({ reviewerId }: { reviewerId: string }) {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [filter, setFilter] = useState<ResearchField | "">("");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<QueueItem | null>(null);
  const [comment, setComment] = useState("");
  const [minutes, setMinutes] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("work_sessions")
      .select("*, users!work_sessions_user_id_fkey(full_name,email,role), session_reports(*)")
      .eq("status", "pending_approval")
      .neq("user_id", reviewerId) // nobody reviews their own report
      .order("end_time", { ascending: true });
    if (error) toast.error(error.message);
    setItems((data ?? []) as unknown as QueueItem[]);
    setLoading(false);
  }, [reviewerId]);

  useEffect(() => {
    load();
    const ch = supabase
      .channel("review-queue")
      .on("postgres_changes", { event: "*", schema: "public", table: "work_sessions" }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load]);

  function open(item: QueueItem) {
    setSelected(item);
    setComment("");
    setMinutes(String(item.duration_minutes ?? 0));
  }

  async function decide(decision: "approve" | "revise") {
    if (!selected) return;
    const mins = Number(minutes);
    if (!Number.isInteger(mins) || mins < 0 || mins > 120) {
      toast.error("Duration must be a whole number between 0 and 120 minutes.");
      return;
    }
    if (decision === "revise" && comment.trim().length < 5) {
      toast.error("Please write feedback so the member knows what to fix.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc("review_session", {
      p_session_id: selected.id,
      p_decision: decision,
      p_comment: comment.trim() || null,
      p_duration_minutes: mins,
    });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(decision === "approve" ? "Session approved." : "Sent back for revision.");
    setSelected(null);
    load();
  }

  const report = selected ? firstReport(selected.session_reports) : null;
  const shown = filter ? items.filter((i) => i.field === filter) : items;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Approval queue</h2>
        <Badge variant="secondary">{shown.length} pending</Badge>
        <select aria-label="Filter by field" className={`${SELECT_CLASS} ml-auto max-w-56`} value={filter} onChange={(e) => setFilter(e.target.value as ResearchField | "")}>
          <option value="">All fields</option>
          {FIELDS.map((f) => <option key={f} value={f}>{FIELD_LABELS[f]}</option>)}
        </select>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Member</TableHead>
              <TableHead>Task</TableHead>
              <TableHead>Field</TableHead>
              <TableHead>Duration</TableHead>
              <TableHead>Submitted</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground">Loading…</TableCell>
              </TableRow>
            )}
            {!loading && shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground">Nothing waiting for review 🎉</TableCell>
              </TableRow>
            )}
            {shown.map((it) => {
              const r = firstReport(it.session_reports);
              return (
                <TableRow key={it.id} className="cursor-pointer" onClick={() => open(it)}>
                  <TableCell>
                    <div className="font-medium">{it.users.full_name}</div>
                    <div className="text-xs text-muted-foreground">{ROLE_LABELS[it.users.role]}</div>
                  </TableCell>
                  <TableCell className="max-w-[16rem] truncate">{it.task_title}</TableCell>
                  <TableCell>{it.field ? FIELD_LABELS[it.field] : "—"}</TableCell>
                  <TableCell>{formatMinutes(it.duration_minutes ?? 0)}</TableCell>
                  <TableCell>{r ? new Date(r.submitted_at).toLocaleString() : "—"}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline">Review</Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <Sheet open={!!selected} onOpenChange={(v) => !v && setSelected(null)}>
        <SheetContent className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-3xl">
          <SheetHeader>
            <SheetTitle>Review report</SheetTitle>
            <SheetDescription>Open the GitHub link to verify the work before deciding.</SheetDescription>
          </SheetHeader>

          {selected && report && (
            <div className="mt-4 space-y-5">
              <ReportViewer session={selected} report={report} member={selected.users} />
              <div className="space-y-4 rounded-md border p-4">
                <div className="space-y-1">
                  <Label htmlFor="minutes">Adjust duration (minutes)</Label>
                  <Input id="minutes" type="number" min={0} max={120} value={minutes} onChange={(e) => setMinutes(e.target.value)} className="w-32" />
                  <p className="text-xs text-muted-foreground">
                    Logged: {selected.duration_minutes} min. Change only if you spot an anomaly.
                  </p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="comment">Feedback (required for revision)</Label>
                  <Textarea id="comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="e.g. The commit doesn't contain the evaluation script — please push it." />
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" disabled={busy} onClick={() => decide("revise")}>
                    <RotateCcw className="mr-2 h-4 w-4" /> Request revision
                  </Button>
                  <Button disabled={busy} onClick={() => decide("approve")}>
                    {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                    Approve
                  </Button>
                </div>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
