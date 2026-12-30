import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleCallTool, type ModuleMap, type ServerDeps } from "../server";
import MemberBerriesMemory from "../memory/MemberBerriesMemory";
import { AppleAccessError } from "../utils/errors";
import type { CalendarEvent } from "../utils/calendar";
import type { Reminder } from "../utils/reminders";

async function makeMemory(withNote?: string): Promise<MemberBerriesMemory> {
  const dir = await mkdtemp(join(tmpdir(), "mb-brief-"));
  const memory = new MemberBerriesMemory(join(dir, "memory.json"));
  await memory.initialize();
  if (withNote) {
    await memory.rememberNote(withNote, "body");
  }
  return memory;
}

function makeDeps(overrides: {
  events?: CalendarEvent[] | Error;
  reminders?: Reminder[] | Error;
  noteTitles?: string[] | Error;
  memory?: MemberBerriesMemory;
  now?: Date;
}): Required<ServerDeps> {
  const fixedNow = overrides.now ?? new Date("2026-12-30T10:00:00.000Z");

  const calendarMod = {
    getEvents: async () => {
      if (overrides.events instanceof Error) throw overrides.events;
      return overrides.events ?? [];
    },
    searchEvents: async () => [],
    openEvent: async () => ({ success: false, message: "" }),
    createEvent: async () => ({ success: false, message: "" }),
  } as unknown as ModuleMap["calendar"];

  const remindersMod = {
    getAllReminders: async () => {
      if (overrides.reminders instanceof Error) throw overrides.reminders;
      return overrides.reminders ?? [];
    },
    getAllLists: async () => [],
    searchReminders: async () => [],
    createReminder: async () => {
      throw new Error("unused");
    },
    openReminder: async () => ({ success: false, message: "" }),
    getRemindersFromListById: async () => [],
    completeReminder: async () => ({ success: false, message: "" }),
    deleteReminder: async () => ({ success: false, message: "" }),
  } as unknown as ModuleMap["reminders"];

  const notesMod = {
    getRecentNoteTitles: async () => {
      if (overrides.noteTitles instanceof Error) throw overrides.noteTitles;
      return overrides.noteTitles ?? [];
    },
    getAllNotes: async () => {
      throw new Error("briefing should prefer getRecentNoteTitles over getAllNotes");
    },
    findNote: async () => [],
    getNoteById: async () => null,
    summariseNotes: () => [],
    createNote: async () => ({ success: false }),
  } as unknown as ModuleMap["notes"];

  return {
    loadModule: async <T extends keyof ModuleMap>(name: T) => {
      if (name === "calendar") return calendarMod as ModuleMap[T];
      if (name === "reminders") return remindersMod as ModuleMap[T];
      if (name === "notes") return notesMod as ModuleMap[T];
      throw new Error(`Unknown module: ${name}`);
    },
    initializeMemory: async () => overrides.memory ?? makeMemory(),
    now: () => fixedNow,
  };
}

describe("briefing tool resilience and daily highlights (#27, #25)", () => {
  test("succeeds when arguments are omitted (#27)", async () => {
    const memory = await makeMemory("Project Roadmap");
    const deps = makeDeps({
      events: [
        {
          id: "e1",
          title: "Company Holiday",
          location: null,
          notes: null,
          startDate: "2026-12-30T00:00:00.000Z",
          endDate: "2026-12-31T00:00:00.000Z",
          calendarName: "Work",
          isAllDay: true,
          url: null,
        },
      ],
      reminders: [
        {
          id: "r1",
          name: "Pay electricity bill",
          body: "",
          completed: false,
          dueDate: "2026-12-28T12:00:00.000Z",
          listName: "Home",
          listId: "l1",
        },
        {
          id: "r2",
          name: "Call dentist",
          body: "",
          completed: false,
          dueDate: "2026-12-30T15:00:00.000Z",
          listName: "Personal",
          listId: "l2",
        },
      ],
      noteTitles: ["Sprint Plan", "Grocery List"],
      memory,
    });

    // Simulate MCP client omitting `arguments` on zero-argument tool call
    const res = await handleCallTool({ name: "briefing" }, deps);
    expect(res.isError).toBe(false);
    const text = res.content[0].text;
    expect(text).toContain("Company Holiday (All day)");
    expect(text).toContain("Pay electricity bill [Home] (overdue)");
    expect(text).toContain("Call dentist [Personal]");
    expect(text).toContain("- Sprint Plan");
    expect(text).toContain("## Recent memories");
    expect(text).toContain("Created note: Project Roadmap");
    expect(text).toContain("## Conversation starters");
  });

  test("returns partial briefing when Calendar throws (#27)", async () => {
    const memory = await makeMemory("Meeting Prep");
    const deps = makeDeps({
      events: new AppleAccessError("Calendar", "Not authorized"),
      reminders: [
        {
          id: "r1",
          name: "Submit expenses",
          body: "",
          completed: false,
          dueDate: "2026-12-30T16:00:00.000Z",
          listName: "Work",
          listId: "l1",
        },
      ],
      noteTitles: ["Q4 Review"],
      memory,
    });

    const res = await handleCallTool({ name: "briefing", arguments: {} }, deps);
    expect(res.isError).toBe(false);
    const text = res.content[0].text;
    expect(text).toContain("- Calendar unavailable");
    expect(text).toContain("Submit expenses [Work]");
    expect(text).toContain("- Q4 Review");
    expect(text).toContain("Created note: Meeting Prep");
    expect(text).toContain("## Conversation starters");
  });

  test("succeeds with starters even if Calendar, Reminders, and Notes all fail", async () => {
    const memory = await makeMemory();
    const deps = makeDeps({
      events: new Error("Calendar denied"),
      reminders: new Error("Reminders closed"),
      noteTitles: new Error("Notes denied"),
      memory,
    });

    const res = await handleCallTool({ name: "briefing" }, deps);
    expect(res.isError).toBe(false);
    const text = res.content[0].text;
    expect(text).toContain("- Calendar unavailable");
    expect(text).toContain("- Reminders unavailable");
    expect(text).toContain("- Notes unavailable");
    expect(text).toContain("## Conversation starters");
  });

  test("still rejects omitted arguments for tools that require operation", async () => {
    const deps = makeDeps({});
    for (const toolName of ["notes", "calendar", "reminders", "memberberries"]) {
      const res = await handleCallTool({ name: toolName }, deps);
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain(`Invalid arguments for ${toolName} tool`);
    }
  });
});
