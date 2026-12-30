/** Pure helpers for note privacy defaults (unit-tested without Notes.app) */

export type NoteRecord = {
  id: string;
  name: string;
  content: string;
  folderName?: string;
  modificationDate?: string | null;
};

export type NoteSummary = {
  id: string;
  name: string;
  snippet: string;
  folderName?: string;
  content?: string;
  modificationDate?: string | null;
};

export type NotesQueryOptions = {
  limit?: number;
  offset?: number;
  modifiedAfter?: string;
};

export const DEFAULT_NOTES_LIMIT = 50;
export const MAX_NOTES_LIMIT = 200;

const SNIPPET_LEN = 160;

export function makeSnippet(content: string, max = SNIPPET_LEN): string {
  const flat = content.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1)}…`;
}

export function toNoteSummary(note: NoteRecord, includeBody = false): NoteSummary {
  const summary: NoteSummary = {
    id: note.id,
    name: note.name,
    snippet: makeSnippet(note.content || ""),
  };
  if (note.folderName) summary.folderName = note.folderName;
  if (note.modificationDate) summary.modificationDate = note.modificationDate;
  if (includeBody) summary.content = note.content;
  return summary;
}

export function formatNoteLine(summary: NoteSummary): string {
  const folder = summary.folderName ? ` [${summary.folderName}]` : "";
  const body = summary.content !== undefined
    ? `\n${summary.content}`
    : summary.snippet
      ? `\n${summary.snippet}`
      : "";
  return `${summary.name}${folder} (id: ${summary.id})${body}`;
}

export function filterNotesByFolder(notes: NoteRecord[], folderName?: string): NoteRecord[] {
  if (!folderName) return notes;
  const needle = folderName.toLowerCase();
  return notes.filter((n) => (n.folderName || "").toLowerCase() === needle);
}

export function normalizeNotesQuery(options?: NotesQueryOptions): {
  limit: number;
  offset: number;
  modifiedAfterMs: number | null;
} {
  const rawLimit = options?.limit;
  const limit =
    typeof rawLimit === "number" && Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(Math.floor(rawLimit), MAX_NOTES_LIMIT))
      : DEFAULT_NOTES_LIMIT;

  const rawOffset = options?.offset;
  const offset =
    typeof rawOffset === "number" && Number.isFinite(rawOffset)
      ? Math.max(0, Math.floor(rawOffset))
      : 0;

  let modifiedAfterMs: number | null = null;
  if (options?.modifiedAfter) {
    const parsed = new Date(options.modifiedAfter).getTime();
    if (!Number.isNaN(parsed)) {
      modifiedAfterMs = parsed;
    }
  }

  return { limit, offset, modifiedAfterMs };
}

export function applyNoteQueryOptions<T extends { modificationDate?: string | null }>(
  notes: T[],
  options?: NotesQueryOptions
): T[] {
  const { limit, offset, modifiedAfterMs } = normalizeNotesQuery(options);

  let filtered = notes;
  if (modifiedAfterMs !== null) {
    filtered = filtered.filter((note) => {
      if (!note.modificationDate) return false;
      const ts = new Date(note.modificationDate).getTime();
      return !Number.isNaN(ts) && ts >= modifiedAfterMs;
    });
  }

  return filtered.slice(offset, offset + limit);
}
