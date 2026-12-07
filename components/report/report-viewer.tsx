// components/report/report-viewer.tsx
"use client";

import { useRef } from "react";
import ReactMarkdown from "react-markdown";
import { ExternalLink, GitBranch, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ROLE_LABELS, STATUS_LABELS, formatMinutes } from "@/lib/types";
import type { SessionReport, UserProfile, WorkSession } from "@/lib/types";

interface Props {
  session: WorkSession;
  report: SessionReport;
  member: Pick<UserProfile, "full_name" | "email" | "role">;
}

const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "—";

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/**
 * Prints only the report. It is copied into a hidden frame together with the page's styles,
 * so the popup/side panel around it (fixed position, scrolling, transforms) cannot break printing.
 */
function printReport(el: HTMLElement | null, title: string) {
  if (!el) return;

  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .map((n) => n.outerHTML)
    .join("");

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";

  const cleanup = () => {
    window.setTimeout(() => frame.remove(), 500);
  };

  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) {
      frame.remove();
      return;
    }
    win.addEventListener("afterprint", cleanup);
    win.focus();
    win.print();
    // fallback in case the browser never fires afterprint
    window.setTimeout(() => frame.remove(), 120_000);
  };

  frame.srcdoc =
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<title>${escapeHtml(title)}</title>${styles}` +
    `<style>@page{margin:12mm}html,body{background:#fff!important;color:#000}` +
    `.report-print{border:none!important;box-shadow:none!important;background:#fff!important}</style>` +
    `</head><body>${el.outerHTML}</body></html>`;

  document.body.appendChild(frame);
}

export function ReportViewer({ session, report, member }: Props) {
  const articleRef = useRef<HTMLElement>(null);

  return (
    <article
      ref={articleRef}
      className="report-print space-y-6 rounded-lg border bg-card p-6 text-card-foreground"
    >
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            Research Wing · Proof-of-Work Report
          </p>
          <h2 className="mt-1 text-xl font-semibold">{session.task_title}</h2>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          <Badge variant="secondary">{STATUS_LABELS[session.status]}</Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() => printReport(articleRef.current, `${session.task_title} - ${member.full_name}`)}
          >
            <Printer className="mr-2 h-4 w-4" /> Print / PDF
          </Button>
        </div>
      </header>

      <section className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-4 text-sm">
        <Field label="Member" value={member.full_name} />
        <Field label="Role" value={ROLE_LABELS[member.role]} />
        <Field label="Email" value={member.email} />
        <Field
          label="Duration"
          value={
            session.duration_minutes != null
              ? `${formatMinutes(session.duration_minutes)}${session.adjusted_by_exec ? " (adjusted)" : ""}`
              : "—"
          }
        />
        <Field label="Started" value={fmt(session.start_time)} />
        <Field label="Ended" value={fmt(session.end_time)} />
        <Field label="Submitted" value={fmt(report.submitted_at)} />
        <Field label="Revisions" value={String(report.revision_count)} />
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Work Summary</h3>
        {/* react-markdown does not render raw HTML by default → safe against XSS */}
        <div className="prose prose-sm max-w-none dark:prose-invert">
          <ReactMarkdown>{report.work_summary}</ReactMarkdown>
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Verification Links</h3>
        <ul className="space-y-2">
          <li>
            <a
              href={report.github_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium hover:bg-accent"
            >
              <GitBranch className="h-4 w-4" />
              Inspect GitHub work
              <ExternalLink className="h-3 w-3 opacity-60" />
            </a>
            <span className="ml-2 break-all text-xs text-muted-foreground print:inline">
              {report.github_url}
            </span>
          </li>
          {report.external_links.map((l, i) => (
            <li key={`${l.url}-${i}`}>
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent"
              >
                <ExternalLink className="h-4 w-4" />
                {l.label || "External link"}
              </a>
              <span className="ml-2 break-all text-xs text-muted-foreground">{l.url}</span>
            </li>
          ))}
        </ul>
      </section>

      {session.review_comment && (
        <section className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-950">
          <p className="mb-1 font-semibold">Executive feedback</p>
          <p className="whitespace-pre-wrap">{session.review_comment}</p>
        </section>
      )}
    </article>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium [overflow-wrap:anywhere]">{value}</p>
    </div>
  );
}