import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import tools from "../tools";
import {
  applyNoteQueryOptions,
  DEFAULT_NOTES_LIMIT,
  MAX_NOTES_LIMIT,
  normalizeNotesQuery,
} from "../utils/notesFormat";
import {
  filterRemindersDueOrOverdue,
  filterRemindersOverdue,
  type ReminderLike,
} from "../utils/remindersFormat";
import {
  tryFastReadCalendarEvents,
  tryFastReadReminderLists,
  tryFastReadReminders,
} from "../utils/fastReader";

describe("notes bounded pagination and date-window filtering (#24)", () => {
  const sampleNotes = [
    { id: "1", name: "Old", content: "", modificationDate: "2026-01-01T00:00:00.000Z" },
    { id: "2", name: "Mid", content: "", modificationDate: "2026-06-01T00:00:00.000Z" },
    { id: "3", name: "New", content: "", modificationDate: "2026-12-20T00:00:00.000Z" },
    { id: "4", name: "Newest", content: "", modificationDate: "2026-12-29T00:00:00.000Z" },
  ];

  test("normalizes default and clamped bounds", () => {
    expect(normalizeNotesQuery()).toEqual({
      limit: DEFAULT_NOTES_LIMIT,
      offset: 0,
      modifiedAfterMs: null,
    });
    expect(normalizeNotesQuery({ limit: 9999, offset: -5 }).limit).toBe(
      MAX_NOTES_LIMIT
    );
    expect(normalizeNotesQuery({ limit: 0, offset: -5 })).toEqual({
      limit: 1,
      offset: 0,
      modifiedAfterMs: null,
    });
  });

  test("filters by modifiedAfter and slices by offset and limit", () => {
    const filtered = applyNoteQueryOptions(sampleNotes, {
      modifiedAfter: "2026-06-01T00:00:00.000Z",
      offset: 1,
      limit: 2,
    });
    expect(filtered.map((n) => n.id)).toEqual(["3", "4"]);
  });

  test("notes.ts uses bulk JXA property reads and direct whose id lookup", () => {
    const src = readFileSync(
      new URL("../utils/notes.ts", import.meta.url),
      "utf-8"
    );
    expect(src).toContain("notesSpec.id()");
    expect(src).toContain("notesSpec.name()");
    expect(src).toContain("Notes.notes.whose({ id: { _equals: id } })");
    expect(src).toContain("getRecentNoteTitles");
  });
});

describe("reminders overdue filtering (#25)", () => {
  const now = new Date("2026-12-30T12:00:00.000Z");
  const sample: ReminderLike[] = [
    {
      id: "r-old-2",
      name: "Overdue newer",
      body: "",
      completed: false,
      dueDate: "2026-12-29T10:00:00.000Z",
      listName: "Work",
      listId: "w",
    },
    {
      id: "r-old-1",
      name: "Overdue oldest",
      body: "",
      completed: false,
      dueDate: "2026-12-25T10:00:00.000Z",
      listName: "Home",
      listId: "h",
    },
    {
      id: "r-done",
      name: "Completed overdue",
      body: "",
      completed: true,
      dueDate: "2026-12-20T10:00:00.000Z",
      listName: "Home",
      listId: "h",
    },
    {
      id: "r-today",
      name: "Due today",
      body: "",
      completed: false,
      dueDate: "2026-12-30T15:00:00.000Z",
      listName: "Work",
      listId: "w",
    },
    {
      id: "r-future",
      name: "Due tomorrow",
      body: "",
      completed: false,
      dueDate: "2026-12-31T15:00:00.000Z",
      listName: "Work",
      listId: "w",
    },
  ];

  test("returns incomplete overdue reminders sorted oldest-first", () => {
    const overdue = filterRemindersOverdue(sample, now);
    expect(overdue.map((r) => r.id)).toEqual(["r-old-1", "r-old-2"]);
  });

  test("groups overdue and dueToday separately without completed or future items", () => {
    const grouped = filterRemindersDueOrOverdue(sample, now);
    expect(grouped.overdue.map((r) => r.id)).toEqual(["r-old-1", "r-old-2"]);
    expect(grouped.dueToday.map((r) => r.id)).toEqual(["r-today"]);
  });
});

describe("optional EventKit fast-read adapter and JXA fallback (#24)", () => {
  test("returns null (falls back to JXA) when unset or non-darwin", async () => {
    expect(
      await tryFastReadCalendarEvents(
        "2026-12-30T00:00:00.000Z",
        "2026-12-30T23:59:59.999Z",
        10,
        { helperPath: "", platform: "darwin" }
      )
    ).toBeNull();

    expect(
      await tryFastReadCalendarEvents(
        "2026-12-30T00:00:00.000Z",
        "2026-12-30T23:59:59.999Z",
        10,
        {
          helperPath: "/usr/local/bin/fake-helper",
          platform: "linux",
          runner: async () => {
            throw new Error("should not run on linux");
          },
        }
      )
    ).toBeNull();
  });

  test("returns validated data from helper on darwin", async () => {
    const sampleEvent = [
      {
        id: "ev-1",
        title: "Standup",
        location: "Zoom",
        notes: null,
        startDate: "2026-12-30T09:00:00.000Z",
        endDate: "2026-12-30T09:15:00.000Z",
        calendarName: "Work",
        isAllDay: false,
        url: null,
      },
    ];

    const events = await tryFastReadCalendarEvents(
      "2026-12-30T00:00:00.000Z",
      "2026-12-30T23:59:59.999Z",
      10,
      {
        helperPath: "/usr/local/bin/eventkit-reader",
        platform: "darwin",
        runner: async () => ({
          stdout: JSON.stringify(sampleEvent),
          stderr: "",
        }),
      }
    );
    expect(events).toEqual(sampleEvent);

    const lists = await tryFastReadReminderLists({
      helperPath: "/usr/local/bin/eventkit-reader",
      platform: "darwin",
      runner: async () => ({
        stdout: JSON.stringify([{ name: "Work", id: "list-1" }]),
        stderr: "",
      }),
    });
    expect(lists).toEqual([{ name: "Work", id: "list-1" }]);

    const reminders = await tryFastReadReminders({
      helperPath: "/usr/local/bin/eventkit-reader",
      platform: "darwin",
      runner: async () => ({
        stdout: JSON.stringify([
          {
            name: "Ship 2.2.0",
            id: "rem-1",
            body: "",
            completed: false,
            dueDate: null,
            listName: "Work",
            listId: "list-1",
          },
        ]),
        stderr: "",
      }),
    });
    expect(reminders).toHaveLength(1);
    expect(reminders![0].name).toBe("Ship 2.2.0");
  });

  test("falls back cleanly to JXA on helper error, invalid JSON, or bad schema", async () => {
    expect(
      await tryFastReadCalendarEvents(
        "2026-12-30T00:00:00.000Z",
        "2026-12-30T23:59:59.999Z",
        10,
        {
          helperPath: "/usr/local/bin/eventkit-reader",
          platform: "darwin",
          runner: async () => {
            throw new Error("TCC denied");
          },
        }
      )
    ).toBeNull();

    expect(
      await tryFastReadReminderLists({
        helperPath: "/usr/local/bin/eventkit-reader",
        platform: "darwin",
        runner: async () => ({ stdout: "{not json", stderr: "" }),
      })
    ).toBeNull();

    expect(
      await tryFastReadReminders({
        helperPath: "/usr/local/bin/eventkit-reader",
        platform: "darwin",
        runner: async () => ({
          stdout: JSON.stringify([{ wrong: "shape" }]),
          stderr: "",
        }),
      })
    ).toBeNull();
  });
});

describe(".mcpb manifest and packaging metadata (#25)", () => {
  test("manifest.json is valid and declares every registered MCP tool", () => {
    const root = join(import.meta.dir, "../..");
    const manifest = JSON.parse(
      readFileSync(join(root, "manifest.json"), "utf-8")
    );
    expect(manifest.manifest_version).toBe("0.3");
    expect(manifest.name).toBe("member-berries-apple-mcp");
    expect(manifest.compatibility.platforms).toEqual(["darwin"]);
    expect(manifest.server.type).toBe("node");
    expect(manifest.server.entry_point).toBe("build/mcpb/index.mjs");
    expect(existsSync(join(root, manifest.icon))).toBe(true);
    expect(existsSync(join(root, ".mcpbignore"))).toBe(true);

    const manifestTools = manifest.tools.map((t: { name: string }) => t.name).sort();
    const serverTools = tools.map((t) => t.name).sort();
    expect(manifestTools).toEqual(serverTools);
  });
});
