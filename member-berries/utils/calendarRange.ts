/**
 * Pure calendar date-range overlap helpers (unit-tested without Calendar.app).
 *
 * Interval semantics:
 * - Positive-duration events (including all-day events whose endDate is midnight
 *   the next day) overlap a non-empty window [windowStart, windowEnd] iff
 *   eventEnd > windowStart && eventStart < windowEnd. This keeps all-day,
 *   multi-day, ongoing, and exact-window events while excluding an event that
 *   ended right at windowStart (such as yesterday's all-day event) or starts
 *   right at windowEnd.
 * - Zero-duration events (eventStart === eventEnd) match iff they fall inside
 *   the closed window [windowStart, windowEnd].
 * - Point-in-time windows (windowStart === windowEnd) match any event active at
 *   that instant (eventStart <= windowStart && eventEnd >= windowStart).
 */

export interface CalendarWhoseFilter {
  _and: [
    { endDate: { _greaterThanEquals: Date } },
    { startDate: { _lessThanEquals: Date } },
  ];
}

export function buildCalendarWhoseFilter(
  startDate: Date,
  endDate: Date
): CalendarWhoseFilter {
  return {
    _and: [
      { endDate: { _greaterThanEquals: startDate } },
      { startDate: { _lessThanEquals: endDate } },
    ],
  };
}

export function eventOverlapsWindow(
  eventStart: Date,
  eventEnd: Date,
  windowStart: Date,
  windowEnd: Date
): boolean {
  const eStart = eventStart.getTime();
  const eEnd = eventEnd.getTime();
  const wStart = windowStart.getTime();
  const wEnd = windowEnd.getTime();

  if (
    Number.isNaN(eStart) ||
    Number.isNaN(eEnd) ||
    Number.isNaN(wStart) ||
    Number.isNaN(wEnd)
  ) {
    return false;
  }

  if (wStart === wEnd) {
    return eStart <= wStart && eEnd >= wStart;
  }

  if (eEnd <= eStart) {
    return eStart >= wStart && eStart <= wEnd;
  }

  return eEnd > wStart && eStart < wEnd;
}

export function resolveDateWindow(
  fromDate: string | undefined,
  toDate: string | undefined,
  pastDays: number,
  futureDays: number,
  now = new Date()
): { startDate: Date; endDate: Date } {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const defaultStart = new Date(today);
  defaultStart.setDate(today.getDate() - pastDays);
  const defaultEnd = new Date(today);
  defaultEnd.setDate(today.getDate() + futureDays);

  return {
    startDate: fromDate ? new Date(fromDate) : defaultStart,
    endDate: toDate ? new Date(toDate) : defaultEnd,
  };
}

export function matchesCalendarSearch(
  event: { title: string; location: string | null; notes: string | null },
  searchText?: string
): boolean {
  if (!searchText) return true;
  const needle = searchText.toLowerCase();
  const hay = `${event.title} ${event.location || ""} ${event.notes || ""}`.toLowerCase();
  return hay.includes(needle);
}
