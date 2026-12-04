// components/exec/member-manager.tsx
"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, UserMinus, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SELECT_CLASS } from "@/components/fields/field-select";
import { supabase } from "@/hooks/use-work-session";
import { FIELDS, FIELD_LABELS, ROLE_LABELS } from "@/lib/types";
import type { MemberRole, ResearchField, UserProfile } from "@/lib/types";

export function MemberManager({ currentUserId, onChanged }: { currentUserId: string; onChanged: () => void }) {
  const [members, setMembers] = useState<UserProfile[]>([]);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("users").select("*").order("full_name");
    if (error) toast.error(error.message);
    const rows = (data ?? []) as UserProfile[];
    // active members first, role requests on top of those, resigned members at the bottom
    rows.sort(
      (a, b) =>
        Number(b.is_active) - Number(a.is_active) ||
        Number(!!b.requested_role) - Number(!!a.requested_role),
    );
    setMembers(rows);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function refresh() {
    load();
    onChanged();
  }

  const active = members.filter((m) => m.is_active);
  const principals = active.filter((m) => m.role === "RP");
  const pending = active.filter((m) => m.requested_role && m.requested_role !== m.role).length;

  return (
    <div className="space-y-4">
      <div className="rounded-md border p-4 text-sm">
        <h2 className="mb-2 text-lg font-semibold">Principal researchers</h2>
        <ul className="space-y-1">
          {FIELDS.map((f) => (
            <li key={f}>
              <strong>{FIELD_LABELS[f]}:</strong>{" "}
              {principals.find((p) => p.primary_field === f)?.full_name ?? "Not assigned"}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex items-center gap-2">
        <h2 className="text-lg font-semibold">Members</h2>
        {pending > 0 && <Badge variant="secondary">{pending} role request{pending > 1 ? "s" : ""}</Badge>}
      </div>

      <p className="text-xs text-muted-foreground">
        For a principal, the first field is the one they lead. Each field can have only one principal.
        Deactivating a member keeps their history and frees their field; you can reactivate them later.
      </p>

      {members.map((m) => (
        <MemberRow
          key={`${m.id}-${m.role}-${m.primary_field}-${m.secondary_field}-${m.is_active}-${m.requested_role}`}
          member={m}
          isSelf={m.id === currentUserId}
          onSaved={refresh}
        />
      ))}
    </div>
  );
}

function MemberRow({ member, isSelf, onSaved }: { member: UserProfile; isSelf: boolean; onSaved: () => void }) {
  const [role, setRole] = useState<MemberRole>(member.role);
  const [primary, setPrimary] = useState<ResearchField | "">(member.primary_field ?? "");
  const [secondary, setSecondary] = useState<ResearchField | "">(member.secondary_field ?? "");
  const [busy, setBusy] = useState(false);

  const inactive = !member.is_active;
  const hasRequest = !!member.requested_role && member.requested_role !== member.role && !inactive;

  async function run(action: PromiseLike<{ error: { message: string } | null }>, success: string) {
    setBusy(true);
    const { error } = await action;
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(success);
    onSaved();
  }

  const save = () =>
    run(
      supabase.rpc("admin_update_member", {
        p_user_id: member.id,
        p_role: role,
        p_primary: primary,
        p_secondary: secondary || null,
      }),
      `${member.full_name} updated.`,
    );

  const decideRequest = (decision: "approve" | "reject") =>
    run(
      supabase.rpc("review_role_request", { p_user_id: member.id, p_decision: decision }),
      decision === "approve" ? "Role request approved." : "Role request rejected.",
    );

  function toggleActive() {
    if (
      member.is_active &&
      !window.confirm(`Deactivate ${member.full_name}? They will lose access. Their history is kept.`)
    ) {
      return;
    }
    return run(
      supabase.rpc("set_member_active", { p_user_id: member.id, p_active: !member.is_active }),
      member.is_active ? `${member.full_name} deactivated.` : `${member.full_name} reactivated.`,
    );
  }

  return (
    <div className={`space-y-2 rounded-md border p-3 text-sm ${inactive ? "opacity-60" : ""}`}>
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-center">
        <div className="min-w-0">
          <p className="font-medium">
            {member.full_name} {isSelf && <Badge variant="secondary">You</Badge>}{" "}
            {inactive && <Badge variant="outline">Deactivated</Badge>}
          </p>
          <p className="truncate text-xs text-muted-foreground">{member.email}</p>
        </div>
        <select
          aria-label="Role"
          className={SELECT_CLASS}
          disabled={inactive}
          value={role}
          onChange={(e) => setRole(e.target.value as MemberRole)}
        >
          {(Object.keys(ROLE_LABELS) as MemberRole[]).map((r) => (
            <option key={r} value={r}>{ROLE_LABELS[r]}</option>
          ))}
        </select>
        <select
          aria-label="First field"
          className={SELECT_CLASS}
          disabled={inactive}
          value={primary}
          onChange={(e) => {
            const p = e.target.value as ResearchField | "";
            setPrimary(p);
            if (p === secondary) setSecondary("");
          }}
        >
          <option value="">Choose field…</option>
          {FIELDS.map((f) => <option key={f} value={f}>{FIELD_LABELS[f]}</option>)}
        </select>
        <select
          aria-label="Second field"
          className={SELECT_CLASS}
          disabled={inactive}
          value={secondary}
          onChange={(e) => setSecondary(e.target.value as ResearchField | "")}
        >
          <option value="">No second field</option>
          {FIELDS.filter((f) => f !== primary).map((f) => <option key={f} value={f}>{FIELD_LABELS[f]}</option>)}
        </select>
        <div className="flex gap-2">
          {!inactive && (
            <Button size="sm" disabled={busy || !primary} onClick={save}>Save</Button>
          )}
          {!isSelf && (
            <Button size="sm" variant={inactive ? "secondary" : "outline"} disabled={busy} onClick={toggleActive}>
              {inactive ? <UserPlus /> : <UserMinus />}
              {inactive ? "Reactivate" : "Deactivate"}
            </Button>
          )}
        </div>
      </div>

      {hasRequest && member.requested_role && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Requested role:</span>
          <Badge variant="secondary">{ROLE_LABELS[member.requested_role]}</Badge>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => decideRequest("approve")}>
            <Check /> Approve
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => decideRequest("reject")}>
            <X /> Reject
          </Button>
        </div>
      )}
    </div>
  );
}
