// Gemini quota guard. Google counts every embedded text as one request (a batch of 100 = 100 requests),
// so the app keeps its own minute and day counts and stays under the free-tier limits. When a limit is
// reached, the caller falls back to the local suggester. See openwiki/suggest.md.
import type { DB } from "../db/db.ts";

export type QuotaKind = "text" | "embed";

/** Our limits, a little under the free tier (Flash Lite 15/min, 500/day; Embedding 100/min, 1000/day). */
export const LIMITS: Record<QuotaKind, { perMinute: number; perDay: number }> = {
  text: { perMinute: 12, perDay: 450 },
  embed: { perMinute: 90, perDay: 900 },
};

/** After a 429 from Google, no calls of that kind for this long. */
const COOLDOWN_MS = 65_000;

let db: DB | null = null;
const minute: Record<QuotaKind, number[]> = { text: [], embed: [] };
const memDay: Record<QuotaKind, { day: string; n: number }> = { text: { day: "", n: 0 }, embed: { day: "", n: 0 } };
const blockedUntil: Record<QuotaKind, number> = { text: 0, embed: 0 };

/** Day counts go to the api_usage table, so a restart does not reset them. */
export function setQuotaDb(d: DB | null): void {
  db = d;
}

/** Google resets the daily quota at midnight Pacific time. */
export function quotaDay(at = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

function dayCount(kind: QuotaKind, day: string): number {
  if (db) {
    const r = db.prepare("SELECT count FROM api_usage WHERE day = ? AND kind = ?").get(day, kind) as { count: number } | undefined;
    return r?.count ?? 0;
  }
  return memDay[kind].day === day ? memDay[kind].n : 0;
}

function addDay(kind: QuotaKind, day: string, n: number): void {
  if (db) {
    db.prepare("INSERT INTO api_usage (day, kind, count) VALUES (?, ?, ?) ON CONFLICT(day, kind) DO UPDATE SET count = count + excluded.count").run(day, kind, n);
    db.prepare("DELETE FROM api_usage WHERE day < ?").run(quotaDay(new Date(Date.now() - 31 * 86_400_000)));
  } else {
    memDay[kind] = { day, n: dayCount(kind, day) + n };
  }
}

/** How many calls of this kind are free right now (the smaller of the minute and the day room). */
export function available(kind: QuotaKind, now = Date.now()): number {
  if (now < blockedUntil[kind]) return 0;
  const recent = (minute[kind] = minute[kind].filter((t) => now - t < 60_000));
  const day = quotaDay(new Date(now));
  return Math.max(0, Math.min(LIMITS[kind].perMinute - recent.length, LIMITS[kind].perDay - dayCount(kind, day)));
}

/** Reserves n calls. False (and nothing reserved) when that would pass a limit. */
export function take(kind: QuotaKind, n = 1, now = Date.now()): boolean {
  if (n <= 0) return true;
  if (available(kind, now) < n) return false;
  for (let i = 0; i < n; i++) minute[kind].push(now);
  addDay(kind, quotaDay(new Date(now)), n);
  return true;
}

/** Google answered 429: pause this kind for a while. */
export function rateLimited(kind: QuotaKind, now = Date.now()): void {
  blockedUntil[kind] = now + COOLDOWN_MS;
}

export function usage(now = Date.now()) {
  const day = quotaDay(new Date(now));
  return {
    day,
    text: { used: dayCount("text", day), limit: LIMITS.text.perDay },
    embed: { used: dayCount("embed", day), limit: LIMITS.embed.perDay },
  };
}

/** Tests only. */
export function resetQuota(): void {
  for (const k of ["text", "embed"] as const) {
    minute[k] = [];
    memDay[k] = { day: "", n: 0 };
    blockedUntil[k] = 0;
  }
}
