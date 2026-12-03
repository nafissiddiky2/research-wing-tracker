"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { supabase } from "@/hooks/use-work-session";
import { MemberDashboard } from "@/components/dashboard/member-dashboard";
import { ApprovalQueue } from "@/components/exec/approval-queue";
import { WingOverview } from "@/components/exec/wing-overview";
import { MembersPanel } from "@/components/exec/members-panel";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ROLE_LABELS } from "@/lib/types";
import type { UserProfile } from "@/lib/types";

export default function DashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        router.replace("/login");
        return;
      }

      const { data: me, error: meError } = await supabase
        .from("users")
        .select("*")
        .eq("id", auth.user.id)
        .single();

      if (meError) {
        console.error("Profile query failed:", meError);
        setErrorMsg(`${meError.code ?? ""} ${meError.message}`.trim());
      }

      if (me) setProfile(me as UserProfile);
      setLoading(false);
    })();
  }, [router]);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (loading) {
    return <p className="p-6 text-sm text-muted-foreground">Loading dashboard…</p>;
  }

  if (!profile) {
    return (
      <div className="p-6 text-sm">
        <p className="text-destructive">Profile not found.</p>
        {errorMsg && <p className="mt-2 font-mono text-xs text-muted-foreground">Details: {errorMsg}</p>}
        <Button variant="outline" size="sm" className="mt-4" onClick={handleLogout}>
          Sign out
        </Button>
      </div>
    );
  }
  if (!profile.is_active) {
  return (
    <div className="p-6 text-sm">
      <p className="font-medium">Your account has been deactivated.</p>
      <p className="mt-1 text-muted-foreground">Contact a Research Executive if you think this is a mistake.</p>
      <Button variant="outline" size="sm" className="mt-4" onClick={handleLogout}>
        Sign out
      </Button>
    </div>
  );
}

  return (
    <div className="min-h-screen">
      <div className="mx-auto flex max-w-6xl items-center justify-between border-b px-4 py-3 sm:px-6">
        <span className="text-sm font-semibold">Research Wing Tracker</span>
        <Button variant="ghost" size="sm" onClick={handleLogout}>
          <LogOut className="mr-2 h-4 w-4" /> Sign out
        </Button>
      </div>

      {profile.role === "EXEC" ? (
        <div className="mx-auto max-w-6xl p-4 sm:p-6">
          <Tabs defaultValue="my-work" className="space-y-6">
            <TabsList>
              <TabsTrigger value="my-work">My Work</TabsTrigger>
              <TabsTrigger value="approvals">Approval Queue</TabsTrigger>
              <TabsTrigger value="overview">Wing Overview</TabsTrigger>
              <TabsTrigger value="members">Members</TabsTrigger>
            </TabsList>

            <TabsContent value="my-work">
              <MemberDashboard profile={profile} />
            </TabsContent>
            <TabsContent value="approvals">
              <ApprovalQueue />
            </TabsContent>
            <TabsContent value="overview">
              <WingOverview />
            </TabsContent>
            <TabsContent value="members">
              <MembersPanel currentUserId={profile.id} />
            </TabsContent>
          </Tabs>
        </div>
      ) : (
        <>
          {profile.requested_role && (
            <div className="mx-auto max-w-5xl px-4 pt-4 sm:px-6">
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950">
                Your request for <strong>{ROLE_LABELS[profile.requested_role]}</strong> is waiting for executive
                approval. You are a {ROLE_LABELS[profile.role]} until then.
              </div>
            </div>
          )}
          <MemberDashboard profile={profile} />
        </>
      )}
    </div>
  );
}