// Duration-to-SP calculation shared by server and web.
// Scale: 1 SP ≈ 1 hour, 0.5 SP ≈ 30 min, capped at 5 SP.

export const SP_STEPS = [0, 0.5, 1, 2, 3, 4, 5] as const;

function parseMinutes(t: string | null | undefined): number | null {
  if (!t || !/^\d{2}:\d{2}$/.test(t)) return null;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

/** Duration in minutes from start/end times (and optional multi-day dates), or 0 when untimed. */
export function durationMinutes(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
  date?: string | null,
  endDate?: string | null,
): number {
  const s = parseMinutes(startTime);
  const e = parseMinutes(endTime);
  if (date && endDate && endDate > date) {
    const days = Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
    if (s !== null && e !== null) return Math.max(0, days * 1440 + (e - s));
    return days * 1440;
  }
  if (s === null || e === null || e <= s) return 0;
  return e - s;
}

/** Map minutes to an allowed SP step (1–15m: 0.5, 16–45m: 1, 46–90m: 2, 91–150m: 3, 151–210m: 4, >210m: 5). */
export function spFromMinutes(minutes: number): number | null {
  if (minutes <= 0) return null;
  if (minutes <= 15) return 0.5;
  if (minutes <= 45) return 1;
  if (minutes <= 90) return 2;
  if (minutes <= 150) return 3;
  if (minutes <= 210) return 4;
  return 5;
}

/** Suggested SP for a timed item, or null when no valid duration is set. */
export function spFromDuration(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
  date?: string | null,
  endDate?: string | null,
): number | null {
  return spFromMinutes(durationMinutes(startTime, endTime, date, endDate));
}
