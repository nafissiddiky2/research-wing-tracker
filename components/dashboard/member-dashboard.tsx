// components/dashboard/member-dashboard.tsx
"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Pause, Play, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase, useWorkSession } from "@/hooks/use-work-session";
import { ReportModal } from "@/components/report/report-modal";
import { ReportViewer } from "@/components/report/report-viewer";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SELECT_CLASS } from "@/components/fields/field-select";
import { AssignedTasks } from "@/components/tasks/assigned-tasks";
import { FIELD_LABELS, STATUS_LABELS, formatMinutes, userFields } from "@/lib/types";
import type { ResearchField, SessionReport, SessionStatus, UserProfile, WorkSession } from "@/lib/types";
import { WorkHeatmap } from "@/components/dashboard/work-heatmap";

const pad = (n: number) => n.toString().padStart(2, "0");
const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
};

const STATUS_STYLE: Record<SessionStatus, string> = {
  active: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  auto_paused: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  draft: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  pending_approval: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  approved: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200",
  revision_required: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200",
};

export function MemberDashboard({ profile }: { profile: UserProfile }) {
  const ws = useWorkSession(profile.id);
  const fields = userFields(profile);
  const hasGoal = profile.role !== "RP";
  const [title, setTitle] = useState("");
  const [chosenField, setChosenField] = useState<ResearchField | null>(null);
  const [starting, setStarting] = useState(false);
  const [history, setHistory] = useState<WorkSession[]>([]);
  const [weekApproved, setWeekApproved] = useState(0);
  const [revisionTarget, setRevisionTarget] = useState<WorkSession | null>(null);
  const [viewing, setViewing] = useState<{ s: WorkSession; r: SessionReport } | null>(null);

  // Fall back to the first field if the chosen one was removed from the profile.
  const field = chosenField && fields.includes(chosenField) ? chosenField : fields[0];

  const loadHistory = useCallback(async () => {
    const { data } = await supabase
      .from("work_sessions")
      .select("*")
      .eq("user_id", profile.id)
      .order("start_time", { ascending: false })
      .limit(50);
    setHistory((data ?? []) as WorkSession[]);

    const { data: wp } = await supabase
      .from("weekly_progress")
      .select("approved_minutes")
      .eq("user_id", profile.id)
      .maybeSingle();
    setWeekApproved(wp?.approved_minutes ?? 0);
  }, [profile.id]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory, ws.current?.status, ws.current?.id, ws.revisionSessions.length]);

  const target = profile.weekly_target_minutes;
  const pct = target > 0 ? Math.min(100, Math.round((weekApproved / target) * 100)) : 0;
  const blocked = ws.loading || ws.reportRequired || ws.isRunning;

  async function startSession(args: { p_task_title?: string; p_task_id?: string; p_field?: ResearchField }) {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
    const { error } = await supabase.rpc("start_session", args);
    if (error) {
      toast.error(
        error.message.includes("REPORT_REQUIRED")
          ? "Submit your pending report before starting a new session."
          : error.message,
      );
    } else {
      toast.success("Session started. Timer will auto-pause at 2 hours.");
    }
    await ws.refresh();
    loadHistory();
    return !error;
  }

  async function handleStart() {
    if (title.trim().length < 3) return;
    setStarting(true);
    const ok = await startSession({ p_task_title: title.trim(), p_field: field });
    setStarting(false);
    if (ok) setTitle("");
  }

  async function openReport(s: WorkSession) {
    const { data } = await supabase.from("session_reports").select("*").eq("session_id", s.id).maybeSingle();
    if (data) setViewing({ s, r: data as SessionReport });
  }

  const reportSession = revisionTarget ?? (ws.reportRequired ? ws.current : null);
  const modalOpen = !!revisionTarget || ws.reportModalOpen;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Welcome, {profile.full_name}</h1>
      </header>

      {!ws.online && (
        <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950">
          <WifiOff className="h-4 w-4" /> You're offline. Your timer is still counting from the server start time.
        </div>
      )}

      {ws.reportRequired && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-md border-2 border-red-500 bg-red-50 p-4 dark:bg-red-950">
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-red-600" />
            <div>
              <p className="font-semibold">Report Required</p>
              <p className="text-sm">Submit your Proof-of-Work report for “{ws.current?.task_title}” to unlock new sessions.</p>
            </div>
          </div>
          <Button variant="destructive" onClick={() => ws.setReportModalOpen(true)}>
            Write report
          </Button>
        </div>
      )}

      {ws.revisionSessions.length > 0 && (
        <div className="rounded-md border border-orange-400 bg-orange-50 p-4 text-sm dark:bg-orange-950">
          <p className="mb-2 font-semibold">Revisions requested</p>
          <ul className="space-y-2">
            {ws.revisionSessions.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3">
                <span>
                  <strong>{s.task_title}</strong> — {s.review_comment}
                </span>
                <Button size="sm" variant="outline" onClick={() => setRevisionTarget(s)}>
                  Update report
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {profile.role !== "RP" && (
        <AssignedTasks
          profile={profile}
          blocked={blocked}
          onStart={async (task) => {
            await startSession({ p_task_id: task.id });
          }}
        />
      )}

      <div className={`grid gap-6 ${hasGoal ? "md:grid-cols-2" : ""}`}>
        {hasGoal && (
          <Card>
            <CardHeader>
              <CardTitle>This week</CardTitle>
              <CardDescription>Verified (approved) hours vs. your target</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-end justify-between">
                <span className="text-3xl font-bold">{formatMinutes(weekApproved)}</span>
                <span className="text-sm text-muted-foreground">of {formatMinutes(target)}</span>
              </div>
              <Progress value={pct} aria-label="Weekly progress" />
              <p className="text-xs text-muted-foreground">{pct}% complete</p>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Work session</CardTitle>
            <CardDescription>Auto-pauses after 2 hours · warning at 1h 50m</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {ws.loading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : ws.isRunning && ws.current ? (
              <>
                <p className="text-sm font-medium">{ws.current.task_title}</p>
                <p className={`font-mono text-4xl tabular-nums ${ws.warned ? "animate-pulse text-red-600" : ""}`} aria-live="off">
                  {clock(ws.elapsedMs)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {ws.warned ? "Less than 10 minutes left!" : `${clock(ws.remainingMs)} remaining`}
                </p>
                <Button variant="outline" onClick={ws.pause} className="w-full">
                  <Pause className="mr-2 h-4 w-4" /> Pause &amp; write report
                </Button>
              </>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleStart();
                }}
              >
                {fields.length > 1 && (
                  <select
                    aria-label="Research field"
                    className={SELECT_CLASS}
                    disabled={blocked}
                    value={field}
                    onChange={(e) => setChosenField(e.target.value as ResearchField)}
                  >
                    {fields.map((f) => <option key={f} value={f}>{FIELD_LABELS[f]}</option>)}
                  </select>
                )}
                <Input
                  placeholder="Task title (e.g. Train baseline model)"
                  value={title}
                  maxLength={200}
                  disabled={blocked}
                  onChange={(e) => setTitle(e.target.value)}
                />
                <Button type="submit" className="w-full" disabled={blocked || starting || title.trim().length < 3}>
                  <Play className="mr-2 h-4 w-4" />
                  {ws.reportRequired ? "Report required" : "Start Work Session"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
            <WorkHeatmap userId={profile.id} refreshKey={history} />
      <Card>
        <CardHeader>
          <CardTitle>Session history</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Task</TableHead>
                <TableHead>Field</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>Status</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground">
                    No sessions yet.
                  </TableCell>
                </TableRow>
              )}
              {history.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="max-w-[16rem] truncate font-medium">{s.task_title}</TableCell>
                  <TableCell>{s.field ? FIELD_LABELS[s.field] : "—"}</TableCell>
                  <TableCell>{new Date(s.start_time).toLocaleDateString()}</TableCell>
                  <TableCell>{s.status === "active" ? "…" : formatMinutes(s.duration_minutes ?? 0)}</TableCell>
                  <TableCell>
                    <Badge className={STATUS_STYLE[s.status]} variant="secondary">
                      {STATUS_LABELS[s.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {["pending_approval", "approved", "revision_required"].includes(s.status) && (
                      <Button size="sm" variant="ghost" onClick={() => openReport(s)}>
                        View report
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <ReportModal
        session={reportSession}
        open={modalOpen}
        onOpenChange={(v) => {
          if (!v) setRevisionTarget(null);
          ws.setReportModalOpen(v);
        }}
        onSubmitted={() => {
          setRevisionTarget(null);
          ws.refresh();
          loadHistory();
        }}
      />

      <Dialog open={!!viewing} onOpenChange={(v) => !v && setViewing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="sr-only">Report</DialogTitle>
          </DialogHeader>
          {viewing && <ReportViewer session={viewing.s} report={viewing.r} member={profile} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
