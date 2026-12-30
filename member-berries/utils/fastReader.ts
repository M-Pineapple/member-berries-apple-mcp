import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CalendarEvent } from "./calendar";
import type { Reminder, ReminderList } from "./reminders";

const execFileAsync = promisify(execFile);

/**
 * Optional read-only fast-path adapter for an external EventKit helper binary.
 *
 * Opt-in via `MEMBER_BERRIES_EVENTKIT_HELPER=/path/to/helper` on macOS.
 * Strictly read-only (Calendar events, Reminder lists, Reminders).
 * All writes stay on JXA, and any failure or non-darwin platform falls back
 * silently to JXA (logging diagnostics to stderr only).
 *
 * Expected helper CLI contract (stdout JSON):
 * - `<helper> calendar-events --from <iso> --to <iso> --limit <n>`
 *   -> JSON array of CalendarEvent objects
 * - `<helper> reminder-lists`
 *   -> JSON array of ReminderList objects
 * - `<helper> reminders`
 *   -> JSON array of Reminder objects
 */

export const EVENTKIT_HELPER_ENV = "MEMBER_BERRIES_EVENTKIT_HELPER";
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_BUFFER_BYTES = 10 * 1024 * 1024;

export interface FastReaderOptions {
  helperPath?: string;
  platform?: NodeJS.Platform;
  timeoutMs?: number;
  runner?: (
    file: string,
    args: string[],
    options: { timeout: number; maxBuffer: number }
  ) => Promise<{ stdout: string; stderr: string }>;
}

function getHelperPath(options?: FastReaderOptions): string | null {
  const platform = options?.platform ?? process.platform;
  if (platform !== "darwin") return null;

  const raw = options?.helperPath ?? process.env[EVENTKIT_HELPER_ENV];
  if (!raw || raw.trim() === "") return null;
  return raw.trim();
}

async function runHelperJson<T>(
  args: string[],
  validate: (value: unknown) => value is T,
  options?: FastReaderOptions
): Promise<T | null> {
  const helperPath = getHelperPath(options);
  if (!helperPath) return null;

  const run =
    options?.runner ??
    ((file, cmdArgs, opts) =>
      execFileAsync(file, cmdArgs, { ...opts, encoding: "utf8" }));

  try {
    const { stdout } = await run(helperPath, args, {
      timeout: options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maxBuffer: MAX_BUFFER_BYTES,
    });
    const parsed: unknown = JSON.parse(stdout);
    if (!validate(parsed)) {
      console.error(
        `fastReader: unexpected JSON shape from helper for "${args[0]}", falling back to JXA`
      );
      return null;
    }
    return parsed;
  } catch (error) {
    console.error(
      `fastReader: helper failed for "${args[0]}", falling back to JXA:`,
      error instanceof Error ? error.message : String(error)
    );
    return null;
  }
}

function isCalendarEvent(value: unknown): value is CalendarEvent {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.title === "string" &&
    (v.location === null || typeof v.location === "string") &&
    (v.notes === null || typeof v.notes === "string") &&
    (v.startDate === null || typeof v.startDate === "string") &&
    (v.endDate === null || typeof v.endDate === "string") &&
    typeof v.calendarName === "string" &&
    typeof v.isAllDay === "boolean" &&
    (v.url === null || typeof v.url === "string")
  );
}

function isCalendarEventArray(value: unknown): value is CalendarEvent[] {
  return Array.isArray(value) && value.every(isCalendarEvent);
}

function isReminderList(value: unknown): value is ReminderList {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.name === "string" && typeof v.id === "string";
}

function isReminderListArray(value: unknown): value is ReminderList[] {
  return Array.isArray(value) && value.every(isReminderList);
}

function isReminder(value: unknown): value is Reminder {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.name === "string" &&
    typeof v.id === "string" &&
    typeof v.body === "string" &&
    typeof v.completed === "boolean" &&
    (v.dueDate === null || typeof v.dueDate === "string") &&
    typeof v.listName === "string" &&
    typeof v.listId === "string"
  );
}

function isReminderArray(value: unknown): value is Reminder[] {
  return Array.isArray(value) && value.every(isReminder);
}

export async function tryFastReadCalendarEvents(
  fromIso: string,
  toIso: string,
  limit: number,
  options?: FastReaderOptions
): Promise<CalendarEvent[] | null> {
  return runHelperJson(
    [
      "calendar-events",
      "--from",
      fromIso,
      "--to",
      toIso,
      "--limit",
      String(limit),
    ],
    isCalendarEventArray,
    options
  );
}

export async function tryFastReadReminderLists(
  options?: FastReaderOptions
): Promise<ReminderList[] | null> {
  return runHelperJson(["reminder-lists"], isReminderListArray, options);
}

export async function tryFastReadReminders(
  options?: FastReaderOptions
): Promise<Reminder[] | null> {
  return runHelperJson(["reminders"], isReminderArray, options);
}
