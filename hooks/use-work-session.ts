// src/hooks/use-work-session.ts
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { toast } from "sonner";
import type { WorkSession } from "@/lib/types";

/**
 * Browser singleton. In a real app, put this in src/lib/supabase/client.ts
 * (or use @supabase/ssr's createBrowserClient).
 */
export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
);

const SESSION_MS = 2 * 60 * 60 * 1000; // 120 min
const WARNING_MS = 110 * 60 * 1000; // 110 min

/** Short beep via WebAudio — no audio file needed (keeps the bundle zero-bloat). */
function beep(times = 3) {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx();
    for (let i = 0; i < times; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = 880;
      gain.gain.value = 0.15;
      const t = ctx.currentTime + i * 0.35;
      osc.start(t);
      osc.stop(t + 0.2);
    }
  } catch {
    /* autoplay policy may block; visual alert still shows */
  }
}

function notify(title: string, body: string) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission === "granted") {
    new Notification(title, { body, tag: "work-session" });
  }
}

export interface UseWorkSession {
  loading: boolean;
  /** Session that is running OR awaiting a report (auto_paused / draft). */
  current: WorkSession | null;
  /** All sessions needing a report (blocks starting a new one). */
  reportRequired: boolean;
  /** Needs resubmission after exec feedback. */
  revisionSessions: WorkSession[];
  elapsedMs: number;
  remainingMs: number;
  warned: boolean;
  isRunning: boolean;
  online: boolean;
  /** true when the PoW modal should be open */
  reportModalOpen: boolean;
  setReportModalOpen: (v: boolean) => void;
  start: (taskTitle: string) => Promise<void>;
  pause: () => Promise<void>;
  refresh: () => Promise<void>;
}

export function useWorkSession(userId: string | undefined): UseWorkSession {
  const [loading, setLoading] = useState(true);
  const [current, setCurrent] = useState<WorkSession | null>(null);
  const [revisionSessions, setRevisionSessions] = useState<WorkSession[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [online, setOnline] = useState(true);
  const [warned, setWarned] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  // Guards so effects fire each action exactly once per session.
  const warnedFor = useRef<string | null>(null);
  const pausingFor = useRef<string | null>(null);

  // ------------------------------------------------------------------ load
  const refresh = useCallback(async () => {
    if (!userId) return;

    const { data, error } = await supabase
      .from("work_sessions")
      .select("*")
      .eq("user_id", userId)
      .in("status", ["active", "auto_paused", "draft", "revision_required"])
      .order("start_time", { ascending: false });

    if (error) {
      toast.error("Could not load your session. Retrying when you're back online.");
      setLoading(false);
      return;
    }

    const rows = (data ?? []) as WorkSession[];
    const open = rows.find((r) => ["active", "auto_paused", "draft"].includes(r.status)) ?? null;
    setCurrent(open);
    setRevisionSessions(rows.filter((r) => r.status === "revision_required"));
    setLoading(false);

    // If we load into a session already waiting for a report, open the modal.
    if (open && open.status !== "active") setReportModalOpen(true);
  }, [userId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // ------------------------------------------------------- 1s ticker (visible tab)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    const onVisible = () => {
      setNow(Date.now()); // catch up immediately when tab regains focus (throttled timers)
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  // ------------------------------------------------------- online / offline
  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => {
      setOnline(true);
      toast.success("Back online — syncing your session.");
      refresh();
    };
    const off = () => {
      setOnline(false);
      toast.warning("You're offline. The timer keeps running; we'll sync when you reconnect.");
    };
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [refresh]);

  // ------------------------------------------------------- derived timer values
  const isRunning = current?.status === "active";
  const startMs = current ? new Date(current.start_time).getTime() : 0;
  const endMs = current ? new Date(current.expected_end_time).getTime() : 0;
  // Timer = (client now) - (server-stamped start_time). The server always computes the
  // authoritative duration (capped at 120 min) when pausing, so a skewed laptop clock
  // can only change *when* the UI reacts, never the logged time.
  const correctedNow = now;

  const elapsedMs = !current
    ? 0
    : isRunning
      ? Math.min(SESSION_MS, Math.max(0, correctedNow - startMs))
      : (current.duration_minutes ?? 0) * 60_000;

  const remainingMs = isRunning ? Math.max(0, endMs - correctedNow) : 0;

  // ------------------------------------------------------- pause (manual or auto)
  const pause = useCallback(async () => {
    if (!current || pausingFor.current === current.id) return;
    pausingFor.current = current.id;
    try {
      const { data, error } = await supabase.rpc("pause_session", { p_session_id: current.id });
      if (error) throw error;
      setCurrent(data as WorkSession);
      setReportModalOpen(true);
    } catch (e) {
      pausingFor.current = null; // allow retry
      if (!navigator.onLine) {
        toast.error("Offline: couldn't pause yet. We'll retry as soon as you reconnect.");
      } else {
        toast.error((e as Error).message ?? "Failed to pause session.");
      }
    }
  }, [current]);

  // ------------------------------------------------------- 110-minute warning
  useEffect(() => {
    if (!current || !isRunning) return;
    const elapsed = correctedNow - startMs;
    if (elapsed >= WARNING_MS && elapsed < SESSION_MS && warnedFor.current !== current.id) {
      warnedFor.current = current.id;
      setWarned(true);
      beep();
      notify("Research Wing Timer", "10 minutes remaining before your session auto-pauses.");
      toast.warning("10 minutes remaining before your session auto-pauses.", { duration: 15000 });
    }
  }, [correctedNow, current, isRunning, startMs]);

  // Reset per-session guards whenever a different session becomes current.
  useEffect(() => {
    if (warnedFor.current !== current?.id) setWarned(false);
    if (pausingFor.current !== current?.id) pausingFor.current = null;
  }, [current?.id]);

  // ------------------------------------------------------- 120-minute auto-pause
  useEffect(() => {
    if (!current || !isRunning) return;
    if (correctedNow >= endMs) {
      beep(2);
      notify("Session auto-paused", "Submit your Proof-of-Work report to continue.");
      pause();
    }
  }, [correctedNow, current, endMs, isRunning, pause]);

  // Retry a failed auto-pause when connection returns
  useEffect(() => {
    if (online && current?.status === "active" && correctedNow >= endMs) pause();
  }, [online]); // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------- realtime sync (multi-tab / server cron pause)
  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`sessions-${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "work_sessions", filter: `user_id=eq.${userId}` },
        () => refresh(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, refresh]);

  // ------------------------------------------------------- start
  const start = useCallback(
    async (taskTitle: string) => {
      if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
      }
      const { data, error } = await supabase.rpc("start_session", { p_task_title: taskTitle });
      if (error) {
        if (error.message.includes("REPORT_REQUIRED")) {
          toast.error("Submit your pending report before starting a new session.");
        } else {
          toast.error(error.message);
        }
        await refresh();
        return;
      }
      const row = data as WorkSession;
      warnedFor.current = null;
      pausingFor.current = null;
      setWarned(false);
      setCurrent(row);
      toast.success("Session started. Timer will auto-pause at 2 hours.");
    },
    [refresh],
  );

  const reportRequired =
    !!current && (current.status === "auto_paused" || current.status === "draft");

  return {
    loading,
    current,
    reportRequired,
    revisionSessions,
    elapsedMs,
    remainingMs,
    warned,
    isRunning,
    online,
    reportModalOpen,
    setReportModalOpen,
    start,
    pause,
    refresh,
  };
}
