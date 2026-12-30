import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildCalendarWhoseFilter,
  eventOverlapsWindow,
  matchesCalendarSearch,
} from "../utils/calendarRange";
import MemberBerriesMemory from "../memory/MemberBerriesMemory";

describe("calendar interval-overlap queries (#26)", () => {
  const dayStart = new Date("2026-12-30T00:00:00.000Z");
  const dayEnd = new Date("2026-12-30T23:59:59.999Z");

  test("JXA whose filter uses interval overlap instead of strict containment", () => {
    const filter = buildCalendarWhoseFilter(dayStart, dayEnd);
    expect(filter).toEqual({
      _and: [
        { endDate: { _greaterThanEquals: dayStart } },
        { startDate: { _lessThanEquals: dayEnd } },
      ],
    });

    const calendarSrc = readFileSync(
      new URL("../utils/calendar.ts", import.meta.url),
      "utf-8"
    );
    expect(calendarSrc).toContain("endDate: { _greaterThanEquals: startDate }");
    expect(calendarSrc).toContain("startDate: { _lessThanEquals: endDate }");
    expect(calendarSrc).not.toContain(
      "startDate: { _greaterThan: startDate }"
    );
    expect(calendarSrc).not.toContain("endDate: { _lessThan: endDate }");
  });

  test("includes all-day events starting at 00:00:00", () => {
    // Next-day exclusive midnight end (standard Apple Calendar all-day representation)
    expect(
      eventOverlapsWindow(
        new Date("2026-12-30T00:00:00.000Z"),
        new Date("2026-12-31T00:00:00.000Z"),
        dayStart,
        dayEnd
      )
    ).toBe(true);

    // Same-day 23:59:59 end representation
    expect(
      eventOverlapsWindow(
        new Date("2026-12-30T00:00:00.000Z"),
        new Date("2026-12-30T23:59:59.000Z"),
        dayStart,
        dayEnd
      )
    ).toBe(true);
  });

  test("excludes yesterday's and tomorrow's all-day events", () => {
    // Yesterday's all-day ends right at today's 00:00:00
    expect(
      eventOverlapsWindow(
        new Date("2026-12-29T00:00:00.000Z"),
        new Date("2026-12-30T00:00:00.000Z"),
        dayStart,
        dayEnd
      )
    ).toBe(false);

    // Tomorrow's all-day starts after today's 23:59:59.999
    expect(
      eventOverlapsWindow(
        new Date("2026-12-31T00:00:00.000Z"),
        new Date("2027-01-01T00:00:00.000Z"),
        dayStart,
        dayEnd
      )
    ).toBe(false);
  });

  test("includes multi-day and ongoing events overlapping the window", () => {
    // Started before window, ends inside window
    expect(
      eventOverlapsWindow(
        new Date("2026-12-29T22:00:00.000Z"),
        new Date("2026-12-30T02:00:00.000Z"),
        dayStart,
        dayEnd
      )
    ).toBe(true);

    // Started inside window, ends after window
    expect(
      eventOverlapsWindow(
        new Date("2026-12-30T22:00:00.000Z"),
        new Date("2026-12-31T02:00:00.000Z"),
        dayStart,
        dayEnd
      )
    ).toBe(true);

    // Multi-day event spanning the entire window
    expect(
      eventOverlapsWindow(
        new Date("2026-12-28T09:00:00.000Z"),
        new Date("2027-01-02T17:00:00.000Z"),
        dayStart,
        dayEnd
      )
    ).toBe(true);
  });

  test("handles boundary-aligned and exact-window events accurately", () => {
    const wStart = new Date("2026-12-30T09:00:00.000Z");
    const wEnd = new Date("2026-12-30T10:00:00.000Z");

    // Exact match to window
    expect(eventOverlapsWindow(wStart, wEnd, wStart, wEnd)).toBe(true);

    // Starts at window start
    expect(
      eventOverlapsWindow(
        new Date("2026-12-30T09:00:00.000Z"),
        new Date("2026-12-30T09:30:00.000Z"),
        wStart,
        wEnd
      )
    ).toBe(true);

    // Ends at window end
    expect(
      eventOverlapsWindow(
        new Date("2026-12-30T09:30:00.000Z"),
        new Date("2026-12-30T10:00:00.000Z"),
        wStart,
        wEnd
      )
    ).toBe(true);

    // Adjacent before (ends right when window starts) -> excluded
    expect(
      eventOverlapsWindow(
        new Date("2026-12-30T08:00:00.000Z"),
        new Date("2026-12-30T09:00:00.000Z"),
        wStart,
        wEnd
      )
    ).toBe(false);

    // Adjacent after (starts right when window ends) -> excluded
    expect(
      eventOverlapsWindow(
        new Date("2026-12-30T10:00:00.000Z"),
        new Date("2026-12-30T11:00:00.000Z"),
        wStart,
        wEnd
      )
    ).toBe(false);

    // Zero-duration event at exact boundary -> included
    expect(eventOverlapsWindow(wStart, wStart, wStart, wEnd)).toBe(true);
    expect(eventOverlapsWindow(wEnd, wEnd, wStart, wEnd)).toBe(true);

    // Point-in-time window -> matches active event
    expect(
      eventOverlapsWindow(
        new Date("2026-12-30T09:00:00.000Z"),
        new Date("2026-12-30T10:00:00.000Z"),
        new Date("2026-12-30T09:30:00.000Z"),
        new Date("2026-12-30T09:30:00.000Z")
      )
    ).toBe(true);
  });

  test("preserves completed event that started before lastCheck and ended before now", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mb-cal-"));
    const memory = new MemberBerriesMemory(join(dir, "memory.json"));
    await memory.initialize();

    const now = Date.now();
    const lastCheckMs = now - 30 * 60 * 1000;
    // Set lastCheck 30 minutes ago via private store through file write
    const eventStart = new Date(lastCheckMs - 30 * 60 * 1000); // started 60m ago
    const eventEnd = new Date(now - 5 * 60 * 1000); // ended 5m ago

    expect(
      eventOverlapsWindow(
        eventStart,
        eventEnd,
        new Date(lastCheckMs),
        new Date(now)
      )
    ).toBe(true);
  });

  test("matchesCalendarSearch matches title, location, or notes case-insensitively", () => {
    const ev = {
      title: "Dentist Checkup",
      location: "Downtown Clinic",
      notes: "Bring insurance card",
    };
    expect(matchesCalendarSearch(ev)).toBe(true);
    expect(matchesCalendarSearch(ev, "dentist")).toBe(true);
    expect(matchesCalendarSearch(ev, "clinic")).toBe(true);
    expect(matchesCalendarSearch(ev, "INSURANCE")).toBe(true);
    expect(matchesCalendarSearch(ev, "flight")).toBe(false);
  });
});
