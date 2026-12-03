// Times and texts of the daily push notifications (pure logic). See openwiki/notifications.md.

export const SUMMARY_LEAD_MIN = 15; // daily summary: this many minutes before the first timed item
export const SUMMARY_FALLBACK = "08:30"; // daily summary when the day has no timed item
export const UNMARKED_AFTER_MIN = 30; // "did you do it?" this many minutes after a timed item ends
export const EVENING_LEAD_MIN = 30; // evening review: this many minutes before bedtime
export const IDLE_HOURS = 6; // "open the app" after this many hours without a visit
export const IDLE_FROM = "10:00"; // idle nudges only between these times
export const IDLE_UNTIL = "21:00";

export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Daily summary time: SUMMARY_LEAD_MIN before the first timed item (not before 00:00), else SUMMARY_FALLBACK. */
export function summaryTime(starts: (string | null)[]): string {
  const timed = starts.filter((s): s is string => !!s).map(toMin);
  if (!timed.length) return SUMMARY_FALLBACK;
  return fromMin(Math.max(0, Math.min(...timed) - SUMMARY_LEAD_MIN));
}

/** Evening review time: EVENING_LEAD_MIN before bedtime (HH:MM). */
export function eveningTime(bedtime: string): string {
  return fromMin(Math.max(0, toMin(bedtime) - EVENING_LEAD_MIN));
}

/** True when the user last opened the app IDLE_HOURS or more ago (never seen: false). */
export function isIdle(lastSeenAt: string | null, nowMs: number): boolean {
  if (!lastSeenAt) return false;
  return nowMs - Date.parse(lastSeenAt) >= IDLE_HOURS * 3_600_000;
}

export interface DayCounts {
  open: number; // planned items today (task parts and events)
  unmarked: number; // of them: timed items that already ended
  done: number; // done task parts and events today
}

/** Evening review text. */
export function eveningText(c: DayCounts): { title: string; body: string } {
  if (c.open + c.done === 0) return { title: "Bugün ne yaptın?", body: "Günün boş görünüyor. Yaptıklarını yatmadan ekle." };
  if (c.open > 0) return { title: "Günü kapat", body: `${c.open} iş işaretlenmedi. Yapıldı mı, yapılmadı mı?` };
  return { title: "Günü kapattın", body: `Bugün ${c.done} iş yapıldı. Yarına bir göz at.` };
}

/** Idle nudge text. */
export function idleText(c: DayCounts): { title: string; body: string } {
  if (c.unmarked > 0) return { title: "İşaretlenmemiş işler var", body: `${c.unmarked} iş bitti ama işaretlenmedi.` };
  if (c.open > 0) return { title: "Bugün seni bekleyenler", body: `${c.open} iş bugün planlı.` };
  return { title: "Bugün boş görünüyor", body: "Bugün sayfasından bir görev al." };
}
