// app/dashboard/page.tsx
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SiteHeader } from "@/components/site-header";
import { MemberDashboard } from "@/components/dashboard/member-dashboard";
import { ApprovalQueue } from "@/components/exec/approval-queue";
import { WingOverview } from "@/components/exec/wing-overview";
import { MemberManager } from "@/components/exec/member-manager";
import { PrincipalTasks } from "@/components/tasks/principal-tasks";
import { NoticeBoard } from "@/components/notices/notice-board";
import { MyFieldsForm } from "@/components/fields/field-select";
import { supabase } from "@/hooks/use-work-session";
import { FIELD_LABELS, ROLE_LABELS, userFields } from "@/lib/types";
import type { MemberRole, UserProfile } from "@/lib/types";

type TabId = "work" | "tasks" | "review" | "overview" | "members" | "notices";

const TABS: Record<MemberRole, [TabId, string][]> = {
  RA: [["work", "My research"], ["notices", "Notice board"]],
  RE: [["work", "My research"], ["review", "Review reports"], ["notices", "Notice board"]],
  RP: [["tasks", "Assign tasks"], ["work", "My research"], ["notices", "Notice board"]],
  EXEC: [
    ["review", "Review reports"],
    ["overview", "Overview"],
    ["members", "Members"],
    ["notices", "Notice board"],
    ["work", "My research"],
  ],
};

export default function DashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editingFields, setEditingFields] = useState(false);
  const signingOut = useRef(false);

  const load = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      router.replace("/login");
      return;
    }
    const { data: row, error } = await supabase.from("users").select("*").eq("id", data.session.user.id).single();
    if (error || !row) {
      console.error("Profile query failed:", error);
      setLoadError(error ? `${error.code ?? ""} ${error.message}`.trim() : "No profile row");
      return;
    }
    setLoadError(null);
    setProfile(row as UserProfile);
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  // Send people back to the login page when their session has expired
  // (e.g. a tab left open overnight), instead of showing "permission denied" errors.
  useEffect(() => {
    const goToLogin = () => {
      toast.error("Your session ended. Please sign in again.");
      router.replace("/login");
    };

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT" && !signingOut.current) goToLogin();
    });

    // When the tab becomes visible again, check the session (this also refreshes it if needed).
    const check = async () => {
      if (document.visibilityState !== "visible" || signingOut.current) return;
      const { data } = await supabase.auth.getSession();
      if (!data.session) goToLogin();
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);

    return () => {
      sub.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [router]);

  async function signOut() {
    signingOut.current = true;
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const signOutButton = (
    <Button size="sm" variant="ghost" onClick={signOut}>
      <LogOut className="mr-2 h-4 w-4" /> Sign out
    </Button>
  );

  if (loadError) {
    return (
      <>
        <SiteHeader>{signOutButton}</SiteHeader>
        <div className="space-y-2 p-6 text-sm">
          <p className="text-destructive">Profile not found.</p>
          <p className="font-mono text-xs text-muted-foreground">Details: {loadError}</p>
        </div>
      </>
    );
  }

  if (!profile) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;

  if (!profile.is_active) {
    return (
      <>
        <SiteHeader>{signOutButton}</SiteHeader>
        <div className="space-y-1 p-6 text-sm">
          <p className="font-medium">Your account has been deactivated.</p>
          <p className="text-muted-foreground">Contact a Research Executive if you think this is a mistake.</p>
        </div>
      </>
    );
  }

  // Everyone must have at least one research field before using the platform.
  if (!profile.primary_field) {
    return (
      <>
        <SiteHeader>{signOutButton}</SiteHeader>
        <div className="mx-auto max-w-sm space-y-4 p-6">
          <h1 className="text-lg font-semibold">Choose your research field</h1>
          <p className="text-sm text-muted-foreground">Pick at least one. You can pick two.</p>
          <MyFieldsForm profile={profile} onSaved={load} />
        </div>
      </>
    );
  }

  const tabs = TABS[profile.role];

  return (
    <>
      <SiteHeader>
        <Button size="sm" variant="outline" onClick={() => setEditingFields(true)}>Change fields</Button>
        {signOutButton}
      </SiteHeader>

      <main className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{ROLE_LABELS[profile.role]}</span>
          {userFields(profile).map((f) => <Badge key={f} variant="secondary">{FIELD_LABELS[f]}</Badge>)}
        </div>

        {profile.requested_role && profile.requested_role !== profile.role && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            Your request for <strong>{ROLE_LABELS[profile.requested_role]}</strong> is waiting for executive
            approval. You are a {ROLE_LABELS[profile.role]} until then.
          </div>
        )}

        <Tabs key={profile.role} defaultValue={tabs[0][0]}>
          <TabsList>
            {tabs.map(([id, label]) => <TabsTrigger key={id} value={id}>{label}</TabsTrigger>)}
          </TabsList>

          {/* forceMount keeps the work timer and mandatory report popup alive on other tabs */}
          <TabsContent value="work" forceMount className="data-[state=inactive]:hidden">
            <MemberDashboard profile={profile} />
          </TabsContent>
          <TabsContent value="notices"><NoticeBoard profile={profile} /></TabsContent>
          {profile.role === "RP" && (
            <TabsContent value="tasks"><PrincipalTasks profile={profile} /></TabsContent>
          )}
          {(profile.role === "RE" || profile.role === "EXEC") && (
            <TabsContent value="review"><ApprovalQueue reviewerId={profile.id} /></TabsContent>
          )}
          {profile.role === "EXEC" && (
            <>
              <TabsContent value="overview"><WingOverview /></TabsContent>
              <TabsContent value="members">
                <MemberManager currentUserId={profile.id} onChanged={load} />
              </TabsContent>
            </>
          )}
        </Tabs>

        <Dialog open={editingFields} onOpenChange={setEditingFields}>
          <DialogContent>
            <DialogHeader><DialogTitle>Your research fields</DialogTitle></DialogHeader>
            <MyFieldsForm
              profile={profile}
              onSaved={() => {
                setEditingFields(false);
                load();
              }}
            />
          </DialogContent>
        </Dialog>
      </main>
    </>
  );
}
