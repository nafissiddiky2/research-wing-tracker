// components/notices/notice-board.tsx
"use client";

import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import { Megaphone, Pin, PinOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/hooks/use-work-session";
import { FIELDS, FIELD_LABELS } from "@/lib/types";
import type { ResearchField, UserProfile } from "@/lib/types";

interface Notice {
  id: string;
  title: string;
  body: string;
  fields: ResearchField[];
  pinned: boolean;
  created_at: string;
  author: { full_name: string } | null;
}

const NEW_FOR_MS = 3 * 24 * 60 * 60 * 1000;

export function NoticeBoard({ profile }: { profile: UserProfile }) {
  const isExec = profile.role === "EXEC";
  const [notices, setNotices] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from("notices")
      .select("*, author:users!notices_created_by_fkey(full_name)")
      .order("pinned", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(100);
    if (err) setError(err.message);
    else {
      setError(null);
      setNotices((data ?? []) as Notice[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function togglePin(n: Notice) {
    const { error: err } = await supabase.from("notices").update({ pinned: !n.pinned }).eq("id", n.id);
    if (err) return void toast.error(err.message);
    load();
  }

    async function remove(n: Notice) {
    if (!window.confirm(`Delete the notice "${n.title}"?`)) return;
    const { data, error: err } = await supabase
      .from("notices")
      .delete()
      .eq("id", n.id)
      .select("id");
    if (err) return void toast.error(err.message);
    if (!data || data.length === 0) {
      return void toast.error(
        "Not deleted: no permission. Make sure you are logged in as an executive (re-login if your session is old).",
      );
    }
    toast.success("Notice deleted.");
    load();
  }

  return (
    <div className="space-y-6">
      {isExec && <ComposeNotice onPosted={load} />}

      {error && <p className="text-sm text-destructive">Could not load notices: {error}</p>}
      {loading && <p className="text-sm text-muted-foreground">Loading notices…</p>}
      {!loading && !error && notices.length === 0 && (
        <p className="text-sm text-muted-foreground">No notices yet.</p>
      )}

      <div className="space-y-4">
        {notices.map((n) => {
          const isNew = Date.now() - new Date(n.created_at).getTime() < NEW_FOR_MS;
          return (
            <Card key={n.id}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <Megaphone className="h-4 w-4 shrink-0 text-muted-foreground" />
                    {n.title}
                  </CardTitle>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {n.pinned && <Badge variant="secondary">Pinned</Badge>}
                    {isNew && <Badge>New</Badge>}
                    {n.fields.length === 0 ? (
                      <Badge variant="outline">Everyone</Badge>
                    ) : (
                      n.fields.map((f) => (
                        <Badge key={f} variant="outline">{FIELD_LABELS[f]}</Badge>
                      ))
                    )}
                  </div>
                </div>
                <CardDescription>
                  {n.author?.full_name ?? "Executive"} ·{" "}
                  {new Date(n.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="prose prose-sm max-w-none break-words dark:prose-invert">
                  <ReactMarkdown
                    components={{
                      a: ({ href, children }) => (
                        <a href={href} target="_blank" rel="noopener noreferrer">
                          {children}
                        </a>
                      ),
                    }}
                  >
                    {n.body}
                  </ReactMarkdown>
                </div>
                {isExec && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => togglePin(n)}>
                      {n.pinned ? <PinOff /> : <Pin />}
                      {n.pinned ? "Unpin" : "Pin"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(n)}>
                      <Trash2 /> Delete
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function ComposeNotice({ onPosted }: { onPosted: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<"all" | "fields">("all");
  const [selected, setSelected] = useState<ResearchField[]>([]);
  const [pinned, setPinned] = useState(false);
  const [busy, setBusy] = useState(false);

  const toggleField = (f: ResearchField) =>
    setSelected((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]));

  const canPost =
    title.trim().length >= 3 && body.trim().length >= 1 && (audience === "all" || selected.length > 0);

  async function post(e: React.FormEvent) {
    e.preventDefault();
    if (!canPost) return;
    setBusy(true);
    const { error } = await supabase.from("notices").insert({
      title: title.trim(),
      body: body.trim(),
      fields: audience === "all" ? [] : selected,
      pinned,
    });
    setBusy(false);
    if (error) return void toast.error(error.message);
    toast.success("Notice posted.");
    setTitle("");
    setBody("");
    setAudience("all");
    setSelected([]);
    setPinned(false);
    onPosted();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Post a notice</CardTitle>
        <CardDescription>Send it to everyone, or only to members of chosen research fields.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={post} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="notice-title">Title</Label>
            <Input
              id="notice-title"
              value={title}
              maxLength={150}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Weekly meeting moved to Thursday"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="notice-body">Message</Label>
            <Textarea
              id="notice-body"
              rows={5}
              value={body}
              maxLength={5000}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write the notice. You can use **bold**, lists and [links](https://example.com)."
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Who should see it?</legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="audience" checked={audience === "all"} onChange={() => setAudience("all")} />
              Everyone
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="audience"
                checked={audience === "fields"}
                onChange={() => setAudience("fields")}
              />
              Specific research fields
            </label>
            {audience === "fields" && (
              <div className="ml-6 flex flex-wrap gap-x-4 gap-y-2">
                {FIELDS.map((f) => (
                  <label key={f} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={selected.includes(f)} onChange={() => toggleField(f)} />
                    {FIELD_LABELS[f]}
                  </label>
                ))}
              </div>
            )}
            {audience === "fields" && selected.length === 0 && (
              <p className="ml-6 text-xs text-muted-foreground">Choose at least one field.</p>
            )}
          </fieldset>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
            Pin to the top of the board
          </label>

          <Button type="submit" disabled={busy || !canPost}>
            {busy ? "Posting…" : "Post notice"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
