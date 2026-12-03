// src/lib/validators.ts

/** Must be https://github.com/<owner>/<repo>[/...] — mirrors the DB CHECK constraint. */
const GITHUB_RE = /^https:\/\/(www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\/.*)?$/i;

export function validateGithubUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return "GitHub link is required.";
  if (!GITHUB_RE.test(value)) {
    return "Use a full GitHub URL like https://github.com/owner/repo/commit/abc123";
  }
  try {
    new URL(value);
  } catch {
    return "That doesn't look like a valid URL.";
  }
  return null;
}

/** Optional external links: any https URL. Blocks javascript:/data: schemes. */
export function validateExternalUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return "Enter a URL or remove this row.";
  try {
    const u = new URL(value);
    if (u.protocol !== "https:") return "Only https:// links are allowed.";
  } catch {
    return "That doesn't look like a valid URL.";
  }
  return null;
}

export function validateSummary(raw: string): string | null {
  const len = raw.trim().length;
  if (len < 20) return `Summary is too short (${len}/20 characters minimum).`;
  if (len > 10000) return "Summary is too long (10,000 characters maximum).";
  return null;
}
