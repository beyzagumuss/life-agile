// UI-only visual day window for calendar hour grids: each day runs from 03:00 to 03:00 the next morning.
// Real dates and times stored on the backend are never shifted.
import { addDays, daysBetween, timeToMinutes } from "./dates";

export const VISUAL_DAY_START_H = 3;
export const VISUAL_DAY_END_H = 27; // 03:00 of the next calendar day
export const VISUAL_DAY_START_MIN = VISUAL_DAY_START_H * 60; // 180
export const VISUAL_DAY_END_MIN = VISUAL_DAY_END_H * 60; // 1620
export const MIDNIGHT_MIN = 24 * 60; // 1440

/** Formats an hour in [0, 27] as a 24-hour clock label ("03:00" .. "23:00", "00:00", "01:00", "02:00"). */
export function formatVisualHour(h: number): string {
  return `${String(((h % 24) + 24) % 24).padStart(2, "0")}:00`;
}

/** Formats a visual minute (0..1620) as a 24-hour clock string ("HH:MM"), wrapping past 24:00. */
export function visualMinToClock(min: number): string {
  const m = ((Math.round(min) % MIDNIGHT_MIN) + MIDNIGHT_MIN) % MIDNIGHT_MIN;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export interface VisualSlice {
  /** Visual column date (YYYY-MM-DD) whose 03:00..03:00 window holds this slice. */
  visualDate: string;
  /** Start minute relative to visualDate 00:00, in [180, 1620). */
  startMin: number;
  /** End minute relative to visualDate 00:00, in (180, 1620]. */
  endMin: number;
  /** True when the real span extends outside this single visual day window. */
  clipped: boolean;
}

/**
 * Projects a real timed span onto the given visual days (each covering visualDate 03:00 to next day 03:00).
 * An overnight item (23:00 -> 01:30) stays one unclipped slice on its start day (1380..1530).
 * A late-night item (next day 00:30 -> 02:00) appears as one unclipped slice on the previous visual day (1470..1560).
 */
export function projectTimedSpan(
  span: { date: string; endDate?: string | null; startTime: string; endTime: string | null },
  visualDays: string[],
  defaultDurationMin = 60,
): VisualSlice[] {
  if (visualDays.length === 0) return [];
  const ref = visualDays[0];
  const startDayOffset = daysBetween(ref, span.date);
  const startM = timeToMinutes(span.startTime);
  const absStart = startDayOffset * MIDNIGHT_MIN + startM;

  let absEnd: number;
  if (span.endDate && span.endDate > span.date) {
    const endDayOffset = daysBetween(ref, span.endDate);
    const endM = span.endTime ? timeToMinutes(span.endTime) : MIDNIGHT_MIN;
    absEnd = endDayOffset * MIDNIGHT_MIN + endM;
  } else {
    const endM = span.endTime ? timeToMinutes(span.endTime) : startM + defaultDurationMin;
    absEnd = startDayOffset * MIDNIGHT_MIN + (endM <= startM ? endM + MIDNIGHT_MIN : endM);
  }
  if (absEnd <= absStart) return [];

  const out: VisualSlice[] = [];
  for (const visualDate of visualDays) {
    const dOffset = daysBetween(ref, visualDate);
    const winStart = dOffset * MIDNIGHT_MIN + VISUAL_DAY_START_MIN;
    const winEnd = dOffset * MIDNIGHT_MIN + VISUAL_DAY_END_MIN;
    const segStart = Math.max(absStart, winStart);
    const segEnd = Math.min(absEnd, winEnd);
    if (segEnd <= segStart) continue;
    out.push({
      visualDate,
      startMin: segStart - dOffset * MIDNIGHT_MIN,
      endMin: segEnd - dOffset * MIDNIGHT_MIN,
      clipped: absStart < winStart || absEnd > winEnd,
    });
  }
  return out;
}

/**
 * Converts a single-column visual slot (visualDate, startMin..endMin in 180..1620) to real backend fields.
 * Set allowOvernight to false for single-day entities (habit logs).
 */
export function visualSlotToReal(
  visualDate: string,
  startMin: number,
  endMin: number,
  allowOvernight = true,
): { date: string; endDate: string | null; startTime: string; endTime: string } {
  const s = Math.max(VISUAL_DAY_START_MIN, Math.min(VISUAL_DAY_END_MIN - 1, Math.round(startMin)));
  const e = Math.max(s + 1, Math.min(VISUAL_DAY_END_MIN, Math.round(endMin)));

  if (s >= MIDNIGHT_MIN) {
    return {
      date: addDays(visualDate, 1),
      endDate: null,
      startTime: visualMinToClock(s),
      endTime: visualMinToClock(e),
    };
  }
  if (e > MIDNIGHT_MIN) {
    if (!allowOvernight) {
      return {
        date: visualDate,
        endDate: null,
        startTime: visualMinToClock(s),
        endTime: "23:59",
      };
    }
    return {
      date: visualDate,
      endDate: addDays(visualDate, 1),
      startTime: visualMinToClock(s),
      endTime: visualMinToClock(e),
    };
  }
  if (e === MIDNIGHT_MIN) {
    return {
      date: visualDate,
      endDate: null,
      startTime: visualMinToClock(s),
      endTime: "23:59",
    };
  }
  return {
    date: visualDate,
    endDate: null,
    startTime: visualMinToClock(s),
    endTime: visualMinToClock(e),
  };
}

/** Converts a multi-column visual drag (fromVisualDate @ fromMin -> toVisualDate @ toMin) to real backend fields. */
export function visualSpanToReal(
  fromVisualDate: string,
  fromMin: number,
  toVisualDate: string,
  toMin: number,
): { date: string; endDate: string | null; startTime: string; endTime: string } {
  if (fromVisualDate === toVisualDate) return visualSlotToReal(fromVisualDate, fromMin, toMin, true);
  const startDate = fromMin >= MIDNIGHT_MIN ? addDays(fromVisualDate, 1) : fromVisualDate;
  const startTime = visualMinToClock(fromMin);
  let endDate: string;
  let endTime: string;
  if (toMin === MIDNIGHT_MIN) {
    endDate = toVisualDate;
    endTime = "23:59";
  } else if (toMin > MIDNIGHT_MIN) {
    endDate = addDays(toVisualDate, 1);
    endTime = visualMinToClock(toMin);
  } else {
    endDate = toVisualDate;
    endTime = visualMinToClock(toMin);
  }
  return {
    date: startDate,
    endDate: endDate > startDate ? endDate : null,
    startTime,
    endTime,
  };
}

/**
 * Maps real (today, nowMin 0..1439) to the visual column date and visual minute (180..1619).
 * Between 00:00 and 02:59, the current time sits at the bottom of yesterday's visual day (24:00..26:59).
 */
export function visualNow(today: string, nowMin: number): { visualDate: string; min: number } {
  if (nowMin < VISUAL_DAY_START_MIN) {
    return { visualDate: addDays(today, -1), min: nowMin + MIDNIGHT_MIN };
  }
  return { visualDate: today, min: nowMin };
}
