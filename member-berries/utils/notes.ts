import { run } from "@jxa/run";
import { AppleAccessError } from "./errors";
import {
  applyNoteQueryOptions,
  filterNotesByFolder,
  formatNoteLine,
  normalizeNotesQuery,
  toNoteSummary,
  type NoteRecord,
  type NotesQueryOptions,
  type NoteSummary,
} from "./notesFormat";

export type { NoteRecord, NotesQueryOptions, NoteSummary };
export {
  applyNoteQueryOptions,
  DEFAULT_NOTES_LIMIT,
  filterNotesByFolder,
  formatNoteLine,
  makeSnippet,
  MAX_NOTES_LIMIT,
  normalizeNotesQuery,
  toNoteSummary,
} from "./notesFormat";

type CreateNoteResult = {
  success: boolean;
  note?: NoteRecord;
  message?: string;
  folderName?: string;
  usedDefaultFolder?: boolean;
};

type NotesJxaArgs = {
  folderName?: string;
  limit: number;
  offset: number;
  modifiedAfterMs: number | null;
};

async function getAllNotes(
  folderName?: string,
  options?: NotesQueryOptions
): Promise<NoteRecord[]> {
  const { limit, offset, modifiedAfterMs } = normalizeNotesQuery(options);

  try {
    const notes: NoteRecord[] = await run(
      (args: NotesJxaArgs) => {
        const Notes = Application("Notes");

        const resolveScope = (): {
          notesSpec: any;
          fixedFolderName?: string;
        } | null => {
          if (!args.folderName) {
            return { notesSpec: Notes.notes };
          }
          const needle = args.folderName.toLowerCase();
          const folders = Notes.folders();
          for (let i = 0; i < folders.length; i++) {
            try {
              const name = folders[i].name();
              if (typeof name === "string" && name.toLowerCase() === needle) {
                return { notesSpec: folders[i].notes, fixedFolderName: name };
              }
            } catch {
              /* skip inaccessible folder */
            }
          }
          return null;
        };

        const scope = resolveScope();
        if (!scope) return [];

        const { notesSpec, fixedFolderName } = scope;

        // Fast bulk path: project metadata in O(1) Apple Events, filter & paginate
        // before touching plaintext().
        try {
          const ids: string[] = notesSpec.id();
          const names: string[] = notesSpec.name();
          let modDates: any[] = [];
          try {
            modDates = notesSpec.modificationDate();
          } catch {
            modDates = [];
          }

          const indices: number[] = [];
          for (let i = 0; i < ids.length; i++) {
            if (args.modifiedAfterMs !== null) {
              const rawDate = modDates[i];
              const ts = rawDate ? new Date(rawDate).getTime() : NaN;
              if (Number.isNaN(ts) || ts < args.modifiedAfterMs) continue;
            }
            indices.push(i);
          }

          const page = indices.slice(args.offset, args.offset + args.limit);
          if (page.length === 0) return [];

          const noteObjs = notesSpec();
          return page.map((idx) => {
            const note = noteObjs[idx];
            let folder = fixedFolderName || "";
            if (!folder) {
              try {
                folder = note.container().name();
              } catch {
                folder = "";
              }
            }
            let content = "";
            try {
              content = note.plaintext() || "";
            } catch {
              content = "";
            }
            const rawDate = modDates[idx];
            let modificationDate: string | null = null;
            if (rawDate) {
              const d = new Date(rawDate);
              if (!Number.isNaN(d.getTime())) modificationDate = d.toISOString();
            }
            return {
              id: ids[idx] || `note-${idx}`,
              name: names[idx] || "",
              content,
              folderName: folder,
              modificationDate,
            };
          });
        } catch {
          // Graceful fallback to per-note iteration if bulk projection fails
          const allNotes = notesSpec();
          const results: NoteRecord[] = [];
          let matched = 0;
          for (let i = 0; i < allNotes.length; i++) {
            const note = allNotes[i];
            let modificationDate: string | null = null;
            try {
              const rawDate = note.modificationDate();
              if (rawDate) {
                const d = new Date(rawDate);
                if (!Number.isNaN(d.getTime())) {
                  modificationDate = d.toISOString();
                }
              }
            } catch {
              /* null */
            }
            if (args.modifiedAfterMs !== null) {
              const ts = modificationDate
                ? new Date(modificationDate).getTime()
                : NaN;
              if (Number.isNaN(ts) || ts < args.modifiedAfterMs) continue;
            }
            if (matched < args.offset) {
              matched++;
              continue;
            }
            if (results.length >= args.limit) break;
            matched++;

            let folder = fixedFolderName || "";
            if (!folder) {
              try {
                folder = note.container().name();
              } catch {
                folder = "";
              }
            }
            let id = "";
            try {
              id = note.id();
            } catch {
              id = `note-${Math.random().toString(36).slice(2)}`;
            }
            results.push({
              id,
              name: note.name(),
              content: note.plaintext(),
              folderName: folder,
              modificationDate,
            });
          }
          return results;
        }
      },
      { folderName, limit, offset, modifiedAfterMs }
    );

    return filterNotesByFolder(notes, folderName);
  } catch (error) {
    throw new AppleAccessError(
      "Notes",
      error instanceof Error ? error.message : String(error)
    );
  }
}

/**
 * Lightweight title-only read for daily briefings — avoids fetching note bodies.
 */
async function getRecentNoteTitles(limit = 8): Promise<string[]> {
  const bounded = Math.max(1, Math.min(Math.floor(limit), 50));
  try {
    return (await run((maxTitles: number) => {
      const Notes = Application("Notes");
      try {
        const names: string[] = Notes.notes.name();
        let modDates: any[] = [];
        try {
          modDates = Notes.notes.modificationDate();
        } catch {
          modDates = [];
        }
        const items = names.map((name, i) => {
          const raw = modDates[i];
          const ts = raw ? new Date(raw).getTime() : NaN;
          return { name, ts: Number.isNaN(ts) ? -Infinity : ts, idx: i };
        });
        if (items.some((item) => item.ts !== -Infinity)) {
          items.sort((a, b) => b.ts - a.ts || a.idx - b.idx);
        }
        return items
          .slice(0, maxTitles)
          .map((item) => item.name)
          .filter((name) => typeof name === "string" && name.length > 0);
      } catch {
        const all = Notes.notes();
        const titles: string[] = [];
        const count = Math.min(all.length, maxTitles);
        for (let i = 0; i < count; i++) {
          try {
            const name = all[i].name();
            if (name) titles.push(name);
          } catch {
            /* skip */
          }
        }
        return titles;
      }
    }, bounded)) as string[];
  } catch (error) {
    throw new AppleAccessError(
      "Notes",
      error instanceof Error ? error.message : String(error)
    );
  }
}

async function findNote(
  searchText: string,
  folderName?: string,
  options?: NotesQueryOptions
): Promise<NoteRecord[]> {
  const { limit, offset, modifiedAfterMs } = normalizeNotesQuery(options);

  try {
    const notes: NoteRecord[] = await run(
      (args: {
        searchText: string;
        folderName?: string;
        limit: number;
        offset: number;
        modifiedAfterMs: number | null;
      }) => {
        const Notes = Application("Notes");

        let notesSpec: any = Notes.notes;
        let fixedFolderName = "";
        if (args.folderName) {
          const needle = args.folderName.toLowerCase();
          const folders = Notes.folders();
          let found = false;
          for (let i = 0; i < folders.length; i++) {
            try {
              const name = folders[i].name();
              if (typeof name === "string" && name.toLowerCase() === needle) {
                notesSpec = folders[i].notes;
                fixedFolderName = name;
                found = true;
                break;
              }
            } catch {
              /* skip */
            }
          }
          if (!found) return [];
        }

        const matchedSpec = notesSpec.whose({
          _or: [
            { name: { _contains: args.searchText } },
            { plaintext: { _contains: args.searchText } },
          ],
        });

        const matchedNotes = matchedSpec();
        if (matchedNotes.length > 0) {
          const results: NoteRecord[] = [];
          let seen = 0;
          for (let i = 0; i < matchedNotes.length; i++) {
            const note = matchedNotes[i];
            let modificationDate: string | null = null;
            try {
              const raw = note.modificationDate();
              if (raw) {
                const d = new Date(raw);
                if (!Number.isNaN(d.getTime())) modificationDate = d.toISOString();
              }
            } catch {
              /* null */
            }
            if (args.modifiedAfterMs !== null) {
              const ts = modificationDate
                ? new Date(modificationDate).getTime()
                : NaN;
              if (Number.isNaN(ts) || ts < args.modifiedAfterMs) continue;
            }
            if (seen < args.offset) {
              seen++;
              continue;
            }
            if (results.length >= args.limit) break;
            seen++;

            let folder = fixedFolderName;
            if (!folder) {
              try {
                folder = note.container().name();
              } catch {
                folder = "";
              }
            }
            let id = "";
            try {
              id = note.id();
            } catch {
              id = `note-${Math.random().toString(36).slice(2)}`;
            }
            results.push({
              id,
              name: note.name(),
              content: note.plaintext(),
              folderName: folder,
              modificationDate,
            });
          }
          return results;
        }

        // Case-insensitive title fallback without fetching every note's body
        try {
          const lower = args.searchText.toLowerCase();
          const names: string[] = notesSpec.name();
          const idx = names.findIndex(
            (n) => typeof n === "string" && n.toLowerCase().includes(lower)
          );
          if (idx === -1) return [];
          const note = notesSpec()[idx];
          let modificationDate: string | null = null;
          try {
            const raw = note.modificationDate();
            if (raw) {
              const d = new Date(raw);
              if (!Number.isNaN(d.getTime())) modificationDate = d.toISOString();
            }
          } catch {
            /* null */
          }
          if (args.modifiedAfterMs !== null) {
            const ts = modificationDate
              ? new Date(modificationDate).getTime()
              : NaN;
            if (Number.isNaN(ts) || ts < args.modifiedAfterMs) return [];
          }
          if (args.offset > 0) return [];

          let folder = fixedFolderName;
          if (!folder) {
            try {
              folder = note.container().name();
            } catch {
              folder = "";
            }
          }
          let id = "";
          try {
            id = note.id();
          } catch {
            id = `note-${idx}`;
          }
          return [
            {
              id,
              name: note.name(),
              content: note.plaintext(),
              folderName: folder,
              modificationDate,
            },
          ];
        } catch {
          return [];
        }
      },
      { searchText, folderName, limit, offset, modifiedAfterMs }
    );

    return filterNotesByFolder(notes, folderName);
  } catch (error) {
    if (error instanceof AppleAccessError) throw error;
    throw new AppleAccessError(
      "Notes",
      error instanceof Error ? error.message : String(error)
    );
  }
}

async function getNoteById(noteId: string): Promise<NoteRecord | null> {
  try {
    const found = (await run((id: string) => {
      const Notes = Application("Notes");

      const readOne = (note: any): NoteRecord => {
        let folderName = "";
        try {
          folderName = note.container().name();
        } catch {
          folderName = "";
        }
        let modificationDate: string | null = null;
        try {
          const raw = note.modificationDate();
          if (raw) {
            const d = new Date(raw);
            if (!Number.isNaN(d.getTime())) modificationDate = d.toISOString();
          }
        } catch {
          /* null */
        }
        return {
          id: note.id(),
          name: note.name(),
          content: note.plaintext(),
          folderName,
          modificationDate,
        };
      };

      // Fast direct whose lookup
      try {
        const matches = Notes.notes.whose({ id: { _equals: id } })();
        if (matches.length > 0) {
          return readOne(matches[0]);
        }
      } catch {
        /* fall through to bulk id scan */
      }

      // Fallback: bulk id projection so plaintext() is only read for the match
      try {
        const ids: string[] = Notes.notes.id();
        const idx = ids.indexOf(id);
        if (idx !== -1) {
          return readOne(Notes.notes()[idx]);
        }
        return null;
      } catch {
        const all = Notes.notes();
        for (let i = 0; i < all.length; i++) {
          try {
            if (all[i].id() === id) return readOne(all[i]);
          } catch {
            /* skip */
          }
        }
        return null;
      }
    }, noteId)) as NoteRecord | null;

    return found;
  } catch (error) {
    throw new AppleAccessError(
      "Notes",
      error instanceof Error ? error.message : String(error)
    );
  }
}

function summariseNotes(notes: NoteRecord[], includeBody = false): NoteSummary[] {
  return notes.map((n) => toNoteSummary(n, includeBody));
}

async function createNote(
  title: string,
  body: string,
  folderName: string = "Member Berries"
): Promise<CreateNoteResult> {
  try {
    const formattedBody = body
      .replace(/^(#+)\s+(.+)$/gm, "$1 $2\n")
      .replace(/^-\s+(.+)$/gm, "\n- $1")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    const result = await run(
      (title: string, body: string, folderName: string) => {
        const Notes = Application("Notes");

        let targetFolder;
        let usedDefaultFolder = false;
        let actualFolderName = folderName;

        try {
          const folders = Notes.folders();
          for (let i = 0; i < folders.length; i++) {
            if (folders[i].name() === folderName) {
              targetFolder = folders[i];
              break;
            }
          }

          if (!targetFolder) {
            if (folderName === "Member Berries") {
              Notes.make({ new: "folder", withProperties: { name: "Member Berries" } });
              usedDefaultFolder = true;
              const updatedFolders = Notes.folders();
              for (let i = 0; i < updatedFolders.length; i++) {
                if (updatedFolders[i].name() === "Member Berries") {
                  targetFolder = updatedFolders[i];
                  break;
                }
              }
            } else {
              throw new Error(`Folder "${folderName}" not found`);
            }
          }

          let newNote;
          if (targetFolder) {
            newNote = Notes.make({
              new: "note",
              withProperties: { name: title, body: body },
              at: targetFolder,
            });
            actualFolderName = folderName;
          } else {
            newNote = Notes.make({
              new: "note",
              withProperties: { name: title, body: body },
            });
            actualFolderName = "Default";
          }

          let id = "";
          try {
            id = newNote.id();
          } catch {
            id = `note-${Date.now()}`;
          }

          return {
            success: true,
            note: {
              id,
              name: title,
              content: body,
              folderName: actualFolderName,
            },
            folderName: actualFolderName,
            usedDefaultFolder: usedDefaultFolder,
          };
        } catch (scriptError: any) {
          throw new Error(
            `AppleScript error: ${scriptError.message || String(scriptError)}`
          );
        }
      },
      title,
      formattedBody,
      folderName
    );

    return result;
  } catch (error) {
    return {
      success: false,
      message: `Failed to create note: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export default {
  getAllNotes,
  getRecentNoteTitles,
  findNote,
  getNoteById,
  summariseNotes,
  createNote,
};
