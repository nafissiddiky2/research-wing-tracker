// src/lib/types.ts

export type MemberRole = "RA" | "RE" | "RP" | "EXEC";

export type SessionStatus =
  | "active"
  | "auto_paused"
  | "draft"
  | "pending_approval"
  | "approved"
  | "revision_required";

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: MemberRole;
  requested_role: MemberRole | null;   // <- add
  weekly_target_minutes: number;
  github_username: string | null;
  is_active: boolean;
}

export interface WorkSession {
  id: string;
  user_id: string;
  task_title: string;
  start_time: string; // ISO
  expected_end_time: string; // ISO
  end_time: string | null;
  duration_minutes: number | null;
  status: SessionStatus;
  review_comment: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  adjusted_by_exec: boolean;
  created_at: string;
}

export interface ExternalLink {
  label: string;
  url: string;
}

export interface SessionReport {
  id: string;
  session_id: string;
  work_summary: string;
  github_url: string;
  external_links: ExternalLink[];
  revision_count: number;
  submitted_at: string;
  updated_at: string;
}

export interface WeeklyProgress {
  user_id: string;
  full_name: string;
  email: string;
  role: MemberRole;
  weekly_target_minutes: number;
  approved_minutes: number;
  pending_count: number;
  needs_action_count: number;
}

export const ROLE_LABELS: Record<MemberRole, string> = {
  RA: "Research Assistant",
  RE: "Research Engineer",
  RP: "Principal Researcher",
  EXEC: "Research Executive",
};

export const STATUS_LABELS: Record<SessionStatus, string> = {
  active: "Active",
  auto_paused: "Report Required",
  draft: "Report Required",
  pending_approval: "Pending Approval",
  approved: "Approved",
  revision_required: "Revision Required",
};

export function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h > 0 ? `${h}h ${m.toString().padStart(2, "0")}m` : `${m}m`;
}
