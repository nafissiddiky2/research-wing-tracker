// supabase/functions/send-notification-email/index.ts
// Sends the "new notice" / "new task" emails through the CAR Gmail account (SMTP, port 465).
// Called by the database (pg_net) from supabase/migrations/006_email_notifications.sql.
// Secrets needed (Edge Functions > Secrets): GMAIL_USER, GMAIL_APP_PASSWORD, MAIL_SECRET.
import nodemailer from "npm:nodemailer@6.9.16";

const MAIL_SECRET = Deno.env.get("MAIL_SECRET") ?? "";
const GMAIL_USER = Deno.env.get("GMAIL_USER") ?? "";
const GMAIL_APP_PASSWORD = Deno.env.get("GMAIL_APP_PASSWORD") ?? "";
const SENDER_NAME = Deno.env.get("SENDER_NAME") ?? "CAR Research Wing";
const BATCH = 40; // recipients per message (hidden in BCC)

interface Payload {
  secret?: string;
  subject?: string;
  heading?: string;
  body?: string;
  meta?: [string, string][];
  site_url?: string;
  recipients?: string[];
}

const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sameSecret(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function buildText(d: Payload): string {
  const meta = (d.meta ?? []).map((m) => `${m[0]}: ${m[1]}`).join("\n");
  const link = d.site_url ? `\n\nOpen the platform: ${d.site_url}/dashboard` : "";
  return `${d.heading ?? ""}\n\n${meta}\n\n${d.body ?? ""}${link}\n\n-- ${SENDER_NAME}`;
}

function buildHtml(d: Payload): string {
  const rows = (d.meta ?? [])
    .map((m) => `<tr><td style="color:#666;padding:2px 12px 2px 0">${esc(m[0])}</td><td>${esc(m[1])}</td></tr>`)
    .join("");
  const button = d.site_url
    ? `<p style="margin-top:20px"><a href="${esc(d.site_url)}/dashboard" style="background:#111;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Open the platform</a></p>`
    : "";
  return (
    `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;max-width:560px">` +
    `<h2 style="margin:0 0 12px">${esc(d.heading)}</h2>` +
    `<table style="font-size:13px;margin-bottom:12px">${rows}</table>` +
    `<div style="white-space:pre-wrap">${esc(d.body)}</div>${button}` +
    `<p style="color:#888;font-size:12px;margin-top:24px">${esc(SENDER_NAME)}</p></div>`
  );
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") return new Response("CAR mail service is running.");
  if (req.method !== "POST") return json({ ok: false, error: "method not allowed" }, 405);

  let d: Payload;
  try {
    d = await req.json();
  } catch {
    return json({ ok: false, error: "bad json" }, 400);
  }
  if (!sameSecret(MAIL_SECRET, String(d?.secret ?? ""))) return json({ ok: false, error: "unauthorized" }, 401);
  if (!GMAIL_USER || !GMAIL_APP_PASSWORD) return json({ ok: false, error: "GMAIL_USER / GMAIL_APP_PASSWORD not set" }, 500);

  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  const emails = Array.from(new Set((d.recipients ?? []).map((s) => String(s).trim()).filter((s) => valid.test(s))));
  if (emails.length === 0) return json({ ok: true, sent: 0 });

  const subject = String(d.subject ?? "Notice").slice(0, 200);
  const text = buildText(d);
  const html = buildHtml(d);

  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465, // Edge Functions block ports 25 and 587
    secure: true,
    auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
  });

  let sent = 0;
  let lastError = "";
  for (let i = 0; i < emails.length; i += BATCH) {
    const chunk = emails.slice(i, i + BATCH);
    try {
      await transporter.sendMail({
        from: `"${SENDER_NAME}" <${GMAIL_USER}>`,
        to: GMAIL_USER,
        bcc: chunk,
        subject,
        text,
        html,
      });
      sent += chunk.length;
    } catch (err) {
      lastError = String((err as Error)?.message ?? err);
      console.error("send failed:", lastError);
    }
  }
  return json({ ok: sent > 0, sent, failed: emails.length - sent, error: lastError || undefined });
});
