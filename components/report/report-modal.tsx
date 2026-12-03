// src/components/report/report-modal.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/hooks/use-work-session";
import { validateExternalUrl, validateGithubUrl, validateSummary } from "@/lib/validators";
import { formatMinutes } from "@/lib/types";
import type { ExternalLink, SessionReport, WorkSession } from "@/lib/types";

interface Props {
  session: WorkSession | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmitted: () => void;
}

const DRAFT_KEY = (id: string) => `pow-draft-${id}`;

export function ReportModal({ session, open, onOpenChange, onSubmitted }: Props) {
  const [summary, setSummary] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [links, setLinks] = useState<ExternalLink[]>([]);
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [tab, setTab] = useState<"write" | "preview">("write");

  // Block closing while a report is mandatory (auto_paused / draft).
  const mandatory = session?.status === "auto_paused" || session?.status === "draft";

  // Load: existing report (revision) → else local draft (survives accidental reload).
  useEffect(() => {
    if (!session || !open) return;
    let cancelled = false;

    (async () => {
      if (session.status === "revision_required") {
        const { data } = await supabase
          .from("session_reports")
          .select("*")
          .eq("session_id", session.id)
          .maybeSingle();
        const r = data as SessionReport | null;
        if (!cancelled && r) {
          setSummary(r.work_summary);
          setGithubUrl(r.github_url);
          setLinks(r.external_links);
          return;
        }
      }
      try {
        const raw = localStorage.getItem(DRAFT_KEY(session.id));
        if (raw && !cancelled) {
          const d = JSON.parse(raw);
          setSummary(d.summary ?? "");
          setGithubUrl(d.githubUrl ?? "");
          setLinks(d.links ?? []);
        }
      } catch {
        /* ignore */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [session?.id, session?.status, open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Autosave draft locally (text only, tiny).
  useEffect(() => {
    if (!session || !open) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY(session.id), JSON.stringify({ summary, githubUrl, links }));
      } catch {
        /* storage may be unavailable */
      }
    }, 500);
    return () => clearTimeout(t);
  }, [summary, githubUrl, links, session, open]);

  const errors = useMemo(
    () => ({
      summary: validateSummary(summary),
      github: validateGithubUrl(githubUrl),
      links: links.map((l) => validateExternalUrl(l.url)),
    }),
    [summary, githubUrl, links],
  );
  const hasErrors = !!errors.summary || !!errors.github || errors.links.some(Boolean);

  async function handleSubmit() {
    if (!session) return;
    setTouched(true);
    if (hasErrors) {
      toast.error("Please fix the highlighted fields.");
      return;
    }
    if (!navigator.onLine) {
      toast.error("You're offline. Your draft is saved locally — submit once you reconnect.");
      return;
    }
    setSubmitting(true);
    const { error } = await supabase.rpc("submit_report", {
      p_session_id: session.id,
      p_work_summary: summary.trim(),
      p_github_url: githubUrl.trim(),
      p_external_links: links.map((l) => ({ label: l.label.trim(), url: l.url.trim() })),
    });
    setSubmitting(false);

    if (error) {
      toast.error(error.message);
      return;
    }
    try {
      localStorage.removeItem(DRAFT_KEY(session.id));
    } catch {
      /* ignore */
    }
    toast.success("Report submitted for executive review.");
    setSummary("");
    setGithubUrl("");
    setLinks([]);
    setTouched(false);
    onOpenChange(false);
    onSubmitted();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && mandatory) {
          toast.info("A Proof-of-Work report is required before you can start a new session.");
          return; // cannot dismiss while mandatory
        }
        onOpenChange(v);
      }}
    >
      <DialogContent
        className="max-h-[90vh] max-w-2xl overflow-y-auto"
        onEscapeKeyDown={(e) => mandatory && e.preventDefault()}
        onInteractOutside={(e) => mandatory && e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Proof-of-Work Report</DialogTitle>
          <DialogDescription>
            {session
              ? `${session.task_title} · ${formatMinutes(session.duration_minutes ?? 0)} logged`
              : ""}
            {" "}Push your work to GitHub first, then link it below.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Summary */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="summary">Work summary (Markdown supported)</Label>
              <div className="flex gap-1 text-xs">
                {(["write", "preview"] as const).map((t) => (
                  <Button
                    key={t}
                    type="button"
                    size="sm"
                    variant={tab === t ? "secondary" : "ghost"}
                    onClick={() => setTab(t)}
                  >
                    {t === "write" ? "Write" : "Preview"}
                  </Button>
                ))}
              </div>
            </div>
            {tab === "write" ? (
              <Textarea
                id="summary"
                rows={8}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder={"- Implemented data loader for dataset X\n- Fixed bug in evaluation script\n- Next: run ablation study"}
                aria-invalid={touched && !!errors.summary}
              />
            ) : (
              <div className="prose prose-sm min-h-[12rem] max-w-none rounded-md border p-3 dark:prose-invert">
                {summary.trim() ? (
                  <ReactMarkdown>{summary}</ReactMarkdown>
                ) : (
                  <p className="text-muted-foreground">Nothing to preview yet.</p>
                )}
              </div>
            )}
            <div className="flex justify-between text-xs">
              <span className="text-destructive">{touched && errors.summary}</span>
              <span className="text-muted-foreground">{summary.trim().length}/10000</span>
            </div>
          </div>

          {/* GitHub link */}
          <div className="space-y-2">
            <Label htmlFor="github">Primary GitHub link (required)</Label>
            <Input
              id="github"
              type="url"
              inputMode="url"
              autoComplete="off"
              value={githubUrl}
              onChange={(e) => setGithubUrl(e.target.value)}
              placeholder="https://github.com/owner/repo/commit/abc1234"
              aria-invalid={touched && !!errors.github}
            />
            {(touched || githubUrl) && errors.github && (
              <p className="text-xs text-destructive">{errors.github}</p>
            )}
            <p className="text-xs text-muted-foreground">
              Commit, pull request, markdown report, or repository folder.
            </p>
          </div>

          {/* External links */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Additional links (optional)</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={links.length >= 10}
                onClick={() => setLinks((l) => [...l, { label: "", url: "" }])}
              >
                <Plus className="mr-1 h-4 w-4" /> Add link
              </Button>
            </div>
            {links.map((l, i) => (
              <div key={i} className="space-y-1">
                <div className="flex gap-2">
                  <Input
                    className="w-1/3"
                    placeholder="Label (e.g. Overleaf)"
                    value={l.label}
                    maxLength={60}
                    onChange={(e) =>
                      setLinks((arr) => arr.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))
                    }
                  />
                  <Input
                    placeholder="https://…"
                    type="url"
                    value={l.url}
                    onChange={(e) =>
                      setLinks((arr) => arr.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))
                    }
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Remove link"
                    onClick={() => setLinks((arr) => arr.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                {(touched || l.url) && errors.links[i] && (
                  <p className="text-xs text-destructive">{errors.links[i]}</p>
                )}
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            {!mandatory && (
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
                Close
              </Button>
            )}
            <Button onClick={handleSubmit} disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {session?.status === "revision_required" ? "Resubmit report" : "Submit report"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
