import { run } from "@jxa/run";
import { AppleAccessError } from "./errors";
import { CONFIG, PRIORITY_NAMES } from "./calendarConfig";
import {
  buildCalendarWhoseFilter,
  eventOverlapsWindow,
  matchesCalendarSearch,
  resolveDateWindow,
} from "./calendarRange";
import { tryFastReadCalendarEvents } from "./fastReader";

export interface CalendarEvent {
  id: string;
  title: string;
  location: string | null;
  notes: string | null;
  startDate: string | null;
  endDate: string | null;
  calendarName: string;
  isAllDay: boolean;
  url: string | null;
}

type EventArgs = {
  limit: number;
  fromDate?: string;
  toDate?: string;
  maxEventsPerCalendar: number;
  maxCalendars: number;
  pastDays: number;
  futureDays: number;
  searchText?: string;
  priorityNames: string[];
};

async function checkCalendarAccess(): Promise<boolean> {
  try {
    const result = (await run(() => {
      try {
        const Calendar = Application("Calendar");
        Calendar.name();
        return true;
      } catch {
        throw new Error("Cannot access Calendar app");
      }
    })) as boolean;
    return result;
  } catch (error) {
    console.error(
      `Cannot access Calendar app: ${error instanceof Error ? error.message : String(error)}`
    );
    return false;
  }
}

async function requireCalendarAccess(): Promise<void> {
  if (!(await checkCalendarAccess())) {
    throw new AppleAccessError("Calendar");
  }
}

/**
 * Shared JXA walker used by getEvents and searchEvents.
 * Priority calendars first, then the rest, up to maxCalendars.
 * Uses interval-overlap whose predicates and bulk property projection
 * with graceful per-event fallback.
 */
async function collectEvents(args: EventArgs): Promise<CalendarEvent[]> {
  return (await run((args: EventArgs) => {
    try {
      const Calendar = Application("Calendar");
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const defaultStart = new Date(today);
      defaultStart.setDate(today.getDate() - args.pastDays);
      const defaultEnd = new Date(today);
      defaultEnd.setDate(today.getDate() + args.futureDays);
      const startDate = args.fromDate ? new Date(args.fromDate) : defaultStart;
      const endDate = args.toDate ? new Date(args.toDate) : defaultEnd;

      const overlaps = (eventStart: Date, eventEnd: Date): boolean => {
        const eStart = eventStart.getTime();
        const eEnd = eventEnd.getTime();
        const wStart = startDate.getTime();
        const wEnd = endDate.getTime();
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
      };

      const matchesSearch = (
        title: string,
        location: string | null,
        notes: string | null
      ): boolean => {
        if (!args.searchText) return true;
        const needle = args.searchText.toLowerCase();
        const hay = `${title} ${location || ""} ${notes || ""}`.toLowerCase();
        return hay.includes(needle);
      };

      const calendars = Calendar.calendars();
      const events: CalendarEvent[] = [];
      let calendarsProcessed = 0;

      const readEvent = (event: any, calName: string): CalendarEvent | null => {
        try {
          const eventStartDate = new Date(event.startDate());
          const eventEndDate = new Date(event.endDate());
          if (!overlaps(eventStartDate, eventEndDate)) return null;

          let title = "Unknown Title";
          let location: string | null = null;
          let notes: string | null = null;
          try {
            title = event.summary();
          } catch {
            /* keep default */
          }
          try {
            location = event.location();
          } catch {
            /* null */
          }
          try {
            notes = event.description();
          } catch {
            /* null */
          }

          if (!matchesSearch(title, location, notes)) return null;

          const eventData: CalendarEvent = {
            id: "",
            title,
            location,
            notes,
            startDate: null,
            endDate: null,
            calendarName: calName,
            isAllDay: false,
            url: null,
          };
          try {
            eventData.id = event.uid();
          } catch {
            eventData.id = `unknown-${Date.now()}-${Math.random()}`;
          }
          try {
            eventData.startDate = eventStartDate.toISOString();
          } catch {
            /* null */
          }
          try {
            eventData.endDate = eventEndDate.toISOString();
          } catch {
            /* null */
          }
          try {
            eventData.isAllDay = event.alldayEvent();
          } catch {
            /* false */
          }
          try {
            eventData.url = event.url();
          } catch {
            /* null */
          }
          return eventData;
        } catch {
          return null;
        }
      };

      const tryReadBulk = (calendarEvents: any, calName: string): boolean => {
        try {
          const startDates = calendarEvents.startDate();
          const endDates = calendarEvents.endDate();
          const summaries = calendarEvents.summary();
          const uids = calendarEvents.uid();

          let locations: any[] = [];
          try {
            locations = calendarEvents.location();
          } catch {
            locations = [];
          }
          let descriptions: any[] = [];
          try {
            descriptions = calendarEvents.description();
          } catch {
            descriptions = [];
          }
          let allDays: any[] = [];
          try {
            allDays = calendarEvents.alldayEvent();
          } catch {
            allDays = [];
          }
          let urls: any[] = [];
          try {
            urls = calendarEvents.url();
          } catch {
            urls = [];
          }

          const count = Math.min(startDates.length, args.maxEventsPerCalendar);
          for (let i = 0; i < count && events.length < args.limit; i++) {
            const eventStartDate = new Date(startDates[i]);
            const eventEndDate = new Date(endDates[i]);
            if (!overlaps(eventStartDate, eventEndDate)) continue;

            const title =
              typeof summaries[i] === "string" && summaries[i]
                ? summaries[i]
                : "Unknown Title";
            const location =
              typeof locations[i] === "string" ? locations[i] : null;
            const notes =
              typeof descriptions[i] === "string" ? descriptions[i] : null;

            if (!matchesSearch(title, location, notes)) continue;

            events.push({
              id:
                typeof uids[i] === "string" && uids[i]
                  ? uids[i]
                  : `unknown-${Date.now()}-${i}`,
              title,
              location,
              notes,
              startDate: Number.isNaN(eventStartDate.getTime())
                ? null
                : eventStartDate.toISOString(),
              endDate: Number.isNaN(eventEndDate.getTime())
                ? null
                : eventEndDate.toISOString(),
              calendarName: calName,
              isAllDay: Boolean(allDays[i]),
              url: typeof urls[i] === "string" ? urls[i] : null,
            });
          }
          return true;
        } catch {
          return false;
        }
      };

      const processCalendar = (calendar: any, onlyPriority: boolean) => {
        if (events.length >= args.limit || calendarsProcessed >= args.maxCalendars) {
          return;
        }
        try {
          const calName = calendar.name();
          const isPriority = args.priorityNames.includes(calName);
          if (onlyPriority && !isPriority) return;
          if (!onlyPriority && isPriority) return;

          calendarsProcessed++;
          const calendarEvents = calendar.events.whose({
            _and: [
              { endDate: { _greaterThanEquals: startDate } },
              { startDate: { _lessThanEquals: endDate } },
            ],
          });

          if (tryReadBulk(calendarEvents, calName)) {
            return;
          }

          const convertedEvents = calendarEvents();
          const eventCount = Math.min(
            convertedEvents.length,
            args.maxEventsPerCalendar
          );

          for (let i = 0; i < eventCount && events.length < args.limit; i++) {
            const eventData = readEvent(convertedEvents[i], calName);
            if (eventData) events.push(eventData);
          }
        } catch {
          /* skip inaccessible calendars */
        }
      };

      for (const calendar of calendars) processCalendar(calendar, true);
      if (events.length < args.limit) {
        for (const calendar of calendars) processCalendar(calendar, false);
      }

      return events;
    } catch {
      return [];
    }
  }, args)) as CalendarEvent[];
}

async function tryFastEvents(
  limit: number,
  fromDate?: string,
  toDate?: string,
  searchText?: string
): Promise<CalendarEvent[] | null> {
  const { startDate, endDate } = resolveDateWindow(
    fromDate,
    toDate,
    CONFIG.PAST_DAYS,
    CONFIG.FUTURE_DAYS
  );
  const fastLimit = searchText ? Math.max(limit * 5, 100) : limit;
  const fast = await tryFastReadCalendarEvents(
    startDate.toISOString(),
    endDate.toISOString(),
    fastLimit
  );
  if (fast === null) return null;

  return fast
    .filter((event) => {
      if (!event.startDate || !event.endDate) return false;
      if (
        !eventOverlapsWindow(
          new Date(event.startDate),
          new Date(event.endDate),
          startDate,
          endDate
        )
      ) {
        return false;
      }
      return matchesCalendarSearch(event, searchText);
    })
    .slice(0, limit);
}

async function getEvents(
  limit = 10,
  fromDate?: string,
  toDate?: string
): Promise<CalendarEvent[]> {
  const fast = await tryFastEvents(limit, fromDate, toDate);
  if (fast !== null) return fast;

  await requireCalendarAccess();
  console.error("getEvents - Starting to fetch calendar events");
  const events = await collectEvents({
    limit,
    fromDate,
    toDate,
    maxEventsPerCalendar: CONFIG.MAX_EVENTS_PER_CALENDAR,
    maxCalendars: CONFIG.MAX_CALENDARS,
    pastDays: CONFIG.PAST_DAYS,
    futureDays: CONFIG.FUTURE_DAYS,
    priorityNames: PRIORITY_NAMES,
  });
  if (events.length === 0) {
    console.error("getEvents - No events found");
  }
  return events;
}

async function searchEvents(
  searchText: string,
  limit = 10,
  fromDate?: string,
  toDate?: string
): Promise<CalendarEvent[]> {
  const fast = await tryFastEvents(limit, fromDate, toDate, searchText);
  if (fast !== null) return fast;

  await requireCalendarAccess();
  console.error(`searchEvents - Processing calendars for search: "${searchText}"`);
  const events = await collectEvents({
    limit,
    fromDate,
    toDate,
    maxEventsPerCalendar: CONFIG.MAX_EVENTS_PER_CALENDAR,
    maxCalendars: CONFIG.MAX_CALENDARS,
    pastDays: CONFIG.PAST_DAYS,
    futureDays: CONFIG.FUTURE_DAYS,
    searchText,
    priorityNames: PRIORITY_NAMES,
  });
  if (events.length === 0) {
    console.error("searchEvents - No events found");
  }
  return events;
}

async function openEvent(
  eventId: string
): Promise<{ success: boolean; message: string }> {
  try {
    await requireCalendarAccess();
    console.error(`openEvent - Attempting to open event with ID: ${eventId}`);

    return (await run(
      (args: { eventId: string }) => {
        try {
          const Calendar = Application("Calendar");
          const allCalendars = Calendar.calendars();
          for (let i = 0; i < allCalendars.length; i++) {
            try {
              const calendar = allCalendars[i];
              const events = calendar.events.whose({
                uid: { _equals: args.eventId },
              });
              const event = events[0];
              if (event.uid() === args.eventId) {
                Calendar.activate();
                event.show();
                return {
                  success: true,
                  message: `Successfully opened event: ${event.summary()}`,
                };
              }
            } catch {
              /* skip */
            }
          }
          return {
            success: false,
            message: `No event found with ID: ${args.eventId}`,
          };
        } catch {
          return { success: false, message: "Error opening event" };
        }
      },
      { eventId }
    )) as { success: boolean; message: string };
  } catch (error) {
    return {
      success: false,
      message: `Error opening event: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

async function createEvent(
  title: string,
  startDate: string,
  endDate: string,
  location?: string,
  notes?: string,
  isAllDay = false,
  calendarName?: string
): Promise<{ success: boolean; message: string; eventId?: string }> {
  try {
    await requireCalendarAccess();
    console.error(`createEvent - Attempting to create event: "${title}"`);

    return (await run(
      (args: {
        title: string;
        startDate: string;
        endDate: string;
        location?: string;
        notes?: string;
        isAllDay: boolean;
        calendarName?: string;
      }) => {
        try {
          const Calendar = Application("Calendar");
          const startDateTime = new Date(args.startDate);
          const endDateTime = new Date(args.endDate);

          let targetCalendar: any;
          if (args.calendarName) {
            const calendars = Calendar.calendars.whose({
              name: { _equals: args.calendarName },
            });
            if (calendars.length > 0) {
              targetCalendar = calendars[0];
            } else {
              return {
                success: false,
                message: `Calendar "${args.calendarName}" not found.`,
              };
            }
          } else {
            const allCalendars = Calendar.calendars();
            if (allCalendars.length === 0) {
              return {
                success: false,
                message: "No calendars found in Calendar app.",
              };
            }
            targetCalendar = allCalendars[0];
          }

          const newEvent = Calendar.Event({
            summary: args.title,
            startDate: startDateTime,
            endDate: endDateTime,
            location: args.location || "",
            description: args.notes || "",
            alldayEvent: args.isAllDay,
          });
          targetCalendar.events.push(newEvent);

          return {
            success: true,
            message: `Event "${args.title}" created successfully.`,
            eventId: newEvent.uid(),
          };
        } catch (e) {
          return {
            success: false,
            message: `Error creating event: ${e instanceof Error ? e.message : String(e)}`,
          };
        }
      },
      {
        title,
        startDate,
        endDate,
        location,
        notes,
        isAllDay,
        calendarName,
      }
    )) as { success: boolean; message: string; eventId?: string };
  } catch (error) {
    return {
      success: false,
      message: `Error creating event: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export { PRIORITY_NAMES, CONFIG } from "./calendarConfig";
export {
  buildCalendarWhoseFilter,
  eventOverlapsWindow,
  matchesCalendarSearch,
  resolveDateWindow,
} from "./calendarRange";

export default {
  searchEvents,
  openEvent,
  getEvents,
  createEvent,
};
