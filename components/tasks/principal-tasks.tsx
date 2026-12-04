// components/tasks/principal-tasks.tsx
"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ReportViewer } from "@/components/report/report-viewer";
import { supabase } from "@/hooks/use-work-session";
import { FIELD_LABELS, STATUS_LABELS, formatMinutes } from "@/lib/types";
import type { SessionReport, Task, UserProfile, WorkSession } from "@/lib/types";

type Member = Pick<UserProfile, "id" | "full_name" | "email" | "role">;
type TaskSession = WorkSession & {
  users: Member;
  session_reports: SessionReport | SessionReport[] | null;
};
type TaskRow = Task & { work_sessions: TaskSession[] };

const firstReport = (r: TaskSession["session_reports"]) => (Array.isArray(r) ? r[0] : r) ?? null;

export function PrincipalTasks({ profile }: { profile: UserProfile }) {
  const field = profile.primary_field!;
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [team, setTeam] = useState<Member[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<TaskSession | null>(null);

  const load = useCallback(async () => {
    const [t, m] = await Promise.all([
      supabase
        .from("tasks")
        .select("*, work_sessions(*, users!work_sessions_user_id_fkey(id,full_name,email,role), session_reports(*))")
        .eq("field", field)
        .order("created_at", { ascending: false }),
      supabase
        .from("users")
        .select("id,full_name,email,role")
        .eq("role", "RA")
        .eq("is_active", true)
        .or(`primary_field.eq.${field},secondary_field.eq.${field}`)
        .order("full_name"),
    ]);
    const error = t.error ?? m.error;
    if (error) toast.error(error.message);
    setTasks((t.data ?? []) as unknown as TaskRow[]);
    setTeam((m.data ?? []) as Member[]);
  }, [field]);

  useEffect(() => {
    load();
    const ch = supabase
      .channel(`principal-${field}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "work_sessions" }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load, field]);

  async function assign(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc("create_task", {
      p_title: title.trim(),
      p_description: description.trim(),
      p_due_date: due || null,
    });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`Task sent to ${FIELD_LABELS[field]} research assistants.`);
    setTitle("");
    setDescription("");
    setDue("");
    load();
  }

  async function setStatus(task: Task, status: Task["status"]) {
    const { error } = await supabase.rpc("set_task_status", { p_task_id: task.id, p_status: status });
    if (error) toast.error(error.message);
    load();
  }

  const report = viewing ? firstReport(viewing.session_reports) : null;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Assign a task — {FIELD_LABELS[field]}</CardTitle>
          <CardDescription>
            {team.length === 0
              ? "No research assistants have joined this field yet. They will see open tasks when they do."
              : `Goes to ${team.length} research assistant(s): ${team.map((m) => m.full_name).join(", ")}`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={assign} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="taskTitle">Title</Label>
              <Input id="taskTitle" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="taskDescription">Details</Label>
              <Textarea id="taskDescription" rows={4} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="taskDue">Due date (optional)</Label>
              <Input id="taskDue" type="date" className="w-48" value={due} onChange={(e) => setDue(e.target.value)} />
            </div>
            <Button type="submit" disabled={busy || title.trim().length < 3}>
              {busy ? "Assigning…" : "Assign task"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Tasks in your field</h2>
        {tasks.length === 0 && <p className="text-sm text-muted-foreground">No tasks yet.</p>}
        {tasks.map((t) => (
          <Card key={t.id}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>{t.title}</span>
                <span className="flex items-center gap-2">
                  <Badge variant="secondary">{t.status === "open" ? "Open" : "Closed"}</Badge>
                  <Button size="sm" variant="outline" onClick={() => setStatus(t, t.status === "open" ? "closed" : "open")}>
                    {t.status === "open" ? "Close" : "Reopen"}
                  </Button>
                </span>
              </CardTitle>
              <CardDescription>{t.due_date ? `Due ${t.due_date}` : "No due date"}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {t.description && <p className="whitespace-pre-wrap">{t.description}</p>}
              {t.work_sessions.length === 0 ? (
                <p className="text-muted-foreground">Nobody has started this yet.</p>
              ) : (
                <ul className="space-y-2">
                  {t.work_sessions.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {s.users.full_name} · {STATUS_LABELS[s.status]}
                        {s.status !== "active" && ` · ${formatMinutes(s.duration_minutes ?? 0)}`}
                      </span>
                      {firstReport(s.session_reports) && (
                        <Button size="sm" variant="ghost" onClick={() => setViewing(s)}>View report</Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={!!viewing} onOpenChange={(v) => !v && setViewing(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="sr-only">Report</DialogTitle>
          </DialogHeader>
          {viewing && report && <ReportViewer session={viewing} report={report} member={viewing.users} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
