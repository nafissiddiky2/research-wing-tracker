// components/tasks/assigned-tasks.tsx
"use client";

import { useCallback, useEffect, useState } from "react";
import { Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/hooks/use-work-session";
import { FIELD_LABELS, userFields } from "@/lib/types";
import type { Task, UserProfile } from "@/lib/types";

type Row = Task & { users: { full_name: string } | null };

interface Props {
  profile: UserProfile;
  /** true while a timer is running or a report is outstanding */
  blocked: boolean;
  onStart: (task: Task) => Promise<void>;
}

export function AssignedTasks({ profile, blocked, onStart }: Props) {
  const [tasks, setTasks] = useState<Row[]>([]);
  const [starting, setStarting] = useState<string | null>(null);
  const fieldKey = userFields(profile).join(",");

  const load = useCallback(async () => {
    if (!fieldKey) return;
    const { data, error } = await supabase
      .from("tasks")
      .select("*, users!tasks_created_by_fkey(full_name)")
      .in("field", fieldKey.split(","))
      .eq("status", "open")
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    setTasks((data ?? []) as unknown as Row[]);
  }, [fieldKey]);

  useEffect(() => {
    load();
    const ch = supabase
      .channel(`tasks-${profile.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load, profile.id]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Assigned tasks</CardTitle>
        <CardDescription>From the principal researcher of your field</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {tasks.length === 0 && <p className="text-sm text-muted-foreground">No open tasks.</p>}
        {tasks.map((t) => (
          <div key={t.id} className="space-y-2 rounded-md border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{t.title}</p>
              <Badge variant="secondary">{FIELD_LABELS[t.field]}</Badge>
            </div>
            {t.description && <p className="whitespace-pre-wrap">{t.description}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {t.users?.full_name}{t.due_date ? ` · due ${t.due_date}` : ""}
              </span>
              <Button
                size="sm"
                disabled={blocked || starting !== null}
                onClick={async () => {
                  setStarting(t.id);
                  await onStart(t);
                  setStarting(null);
                }}
              >
                <Play className="mr-2 h-4 w-4" /> Start working
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
