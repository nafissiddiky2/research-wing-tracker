"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, UserMinus, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/hooks/use-work-session";
import { TargetEditor } from "@/components/exec/wing-overview";
import { ROLE_LABELS } from "@/lib/types";
import type { MemberRole, UserProfile } from "@/lib/types";

export function MembersPanel({ currentUserId }: { currentUserId: string }) {
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("users").select("*").order("full_name", { ascending: true });
    if (error) toast.error(error.message);
    const rows = (data ?? []) as UserProfile[];
    // active first, pending requests on top, resigned members at the bottom
    rows.sort(
      (a, b) =>
        Number(b.is_active) - Number(a.is_active) ||
        Number(!!b.requested_role) - Number(!!a.requested_role),
    );
    setMembers(rows);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function decide(userId: string, decision: "approve" | "reject" | "set", role?: MemberRole) {
    setBusyId(userId);
    const { error } = await supabase.rpc("review_role_request", {
      p_user_id: userId,
      p_decision: decision,
      p_role: role ?? null,
    });
    setBusyId(null);
    if (error) return void toast.error(error.message);
    toast.success(decision === "reject" ? "Request rejected." : "Role updated.");
    load();
  }

  async function toggleActive(m: UserProfile) {
    if (m.is_active && !window.confirm(`Deactivate ${m.full_name}? They will lose access. Their history is kept.`)) {
      return;
    }
    setBusyId(m.id);
    const { error } = await supabase.rpc("set_member_active", { p_user_id: m.id, p_active: !m.is_active });
    setBusyId(null);
    if (error) return void toast.error(error.message);
    toast.success(m.is_active ? "Member deactivated." : "Member reactivated.");
    load();
  }

  const pending = members.filter((m) => m.requested_role && m.is_active).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-semibold">Members</h2>
        {pending > 0 && <Badge variant="secondary">{pending} role request{pending > 1 ? "s" : ""}</Badge>}
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Member</TableHead>
              <TableHead>Current role</TableHead>
              <TableHead>Role request</TableHead>
              <TableHead>Target (hours/week)</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground">Loading…</TableCell>
              </TableRow>
            )}
            {members.map((m) => (
              <TableRow key={m.id} className={m.is_active ? "" : "opacity-60"}>
                <TableCell>
                  <div className="font-medium">{m.full_name}</div>
                  <div className="text-xs text-muted-foreground">{m.email}</div>
                </TableCell>
                <TableCell>
                  <select
                    value={m.role}
                    disabled={busyId === m.id || m.id === currentUserId || !m.is_active}
                    onChange={(e) => decide(m.id, "set", e.target.value as MemberRole)}
                    className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm disabled:opacity-50"
                  >
                    {(Object.keys(ROLE_LABELS) as MemberRole[]).map((r) => (
                      <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                    ))}
                  </select>
                </TableCell>
                <TableCell>
                  {m.requested_role && m.is_active ? (
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{ROLE_LABELS[m.requested_role]}</Badge>
                      <Button size="icon-sm" variant="outline" disabled={busyId === m.id} aria-label="Approve"
                        onClick={() => decide(m.id, "approve")}>
                        <Check />
                      </Button>
                      <Button size="icon-sm" variant="ghost" disabled={busyId === m.id} aria-label="Reject"
                        onClick={() => decide(m.id, "reject")}>
                        <X />
                      </Button>
                    </div>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell>
                  <TargetEditor key={`${m.id}-${m.weekly_target_minutes}`} userId={m.id} initialMinutes={m.weekly_target_minutes} />
                </TableCell>
                <TableCell>
                  {m.id === currentUserId ? (
                    <Badge variant="secondary">You</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant={m.is_active ? "outline" : "secondary"}
                      disabled={busyId === m.id}
                      onClick={() => toggleActive(m)}
                    >
                      {m.is_active ? <UserMinus /> : <UserPlus />}
                      {m.is_active ? "Deactivate" : "Reactivate"}
                    </Button>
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