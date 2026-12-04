// components/fields/field-select.tsx
"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { supabase } from "@/hooks/use-work-session";
import { FIELDS, FIELD_LABELS } from "@/lib/types";
import type { ResearchField, UserProfile } from "@/lib/types";

export const SELECT_CLASS =
  "h-9 w-full rounded-md border bg-background px-2 text-sm disabled:cursor-not-allowed disabled:opacity-50";

interface PairProps {
  primary: ResearchField | "";
  secondary: ResearchField | "";
  onChange: (primary: ResearchField | "", secondary: ResearchField | "") => void;
  lockPrimary?: boolean;
}

/** One required field + one optional second field. */
export function FieldPair({ primary, secondary, onChange, lockPrimary }: PairProps) {
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="primaryField">Research field (required)</Label>
        <select
          id="primaryField"
          className={SELECT_CLASS}
          required
          disabled={lockPrimary}
          value={primary}
          onChange={(e) => {
            const p = e.target.value as ResearchField | "";
            onChange(p, p === secondary ? "" : secondary);
          }}
        >
          <option value="">Choose a field…</option>
          {FIELDS.map((f) => (
            <option key={f} value={f}>{FIELD_LABELS[f]}</option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="secondaryField">Second field (optional)</Label>
        <select
          id="secondaryField"
          className={SELECT_CLASS}
          value={secondary}
          onChange={(e) => onChange(primary, e.target.value as ResearchField | "")}
        >
          <option value="">None</option>
          {FIELDS.filter((f) => f !== primary).map((f) => (
            <option key={f} value={f}>{FIELD_LABELS[f]}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** Used both for the first-login gate and for "Change fields". */
export function MyFieldsForm({ profile, onSaved }: { profile: UserProfile; onSaved: () => void }) {
  const [primary, setPrimary] = useState<ResearchField | "">(profile.primary_field ?? "");
  const [secondary, setSecondary] = useState<ResearchField | "">(profile.secondary_field ?? "");
  const [busy, setBusy] = useState(false);
  const isPrincipal = profile.role === "RP";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!primary) return;
    setBusy(true);
    const { error } = await supabase.rpc("set_my_fields", {
      p_primary: primary,
      p_secondary: secondary || null,
    });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Research fields saved.");
    onSaved();
  }

  return (
    <form onSubmit={save} className="space-y-4">
      {isPrincipal && (
        <p className="text-xs text-muted-foreground">
          As a Principal Researcher, you lead your first field. Once chosen, only a Research Executive can change it.
        </p>
      )}
      <FieldPair
        primary={primary}
        secondary={secondary}
        lockPrimary={isPrincipal && !!profile.primary_field}
        onChange={(p, s) => {
          setPrimary(p);
          setSecondary(s);
        }}
      />
      <Button type="submit" className="w-full" disabled={!primary || busy}>
        {busy ? "Saving…" : "Save fields"}
      </Button>
    </form>
  );
}
