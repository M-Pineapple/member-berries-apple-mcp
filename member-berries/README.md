# Member Berries — package docs

Runnable package for the Member Berries Apple MCP server. Install with Bun from a clone, or with npm.

Named in homage to South Park’s Member Berries — a fun, personality-first day-memory layer on Calendar / Notes / Reminders. Not affiliated with South Park or Comedy Central.

## Install

### Bun

```bash
bun install
./install.sh   # prints Claude Desktop config with absolute path
```

Or run directly:

```bash
bun run index.ts
```

### npm

Node.js 18 or later is enough. The package on npm is [`member-berries-apple-mcp`](https://www.npmjs.com/package/member-berries-apple-mcp) (current release 2.2.0). The bin is `member-berries-mcp`.

```bash
npm install -g member-berries-apple-mcp
```

`npx` can fetch and run that same bin. It starts the stdio server, which is what an MCP host does:

```bash
npx -y member-berries-apple-mcp
```

MCP client config (Claude Desktop, and the same `npx` command in ChatGPT, Cursor, Claude Code or any other MCP host):

```json
{
  "mcpServers": {
    "member-berries": {
      "command": "npx",
      "args": ["-y", "member-berries-apple-mcp"]
    }
  }
}
```

`npx -y member-berries-apple-mcp` runs the `member-berries-mcp` bin. Restart the host after saving. When `member-berries-mcp` is on your PATH, set `command` to `member-berries-mcp` and `args` to `[]`.

## Tools

### `briefing`

- `today` (default; `arguments` may be omitted) — today’s calendar, due & overdue reminders, recent note titles, 24h local day-memory highlights, and conversation starters. Partial failures (e.g. Calendar, Reminders, or Notes unavailable) still return the remaining sections.

### `calendar`

- `search`, `list`, `open`, `create`
- Date-range queries use interval overlap so all-day, multi-day, ongoing, and boundary events are preserved

### `notes`

- `search` / `list` — title + snippet by default; set `includeBody: true` for full text; supports bounded `limit` (default 50, max 200), `offset`, and `modifiedAfter` ISO date filtering
- `get` — direct ID lookup returning the full note
- `create` — optional `folderName` (default `Member Berries`)
- `folderName` also scopes list/search inside JXA

### `reminders`

- `list`, `search`, `open`, `create`, `listById`
- `complete` / `delete` — require `reminderId`
- Reminders.app must be running for the JXA path (avoids restart loops)

### `memberberries`

- `get_starters` — built-in starters always available
- `get_memories` — last 24h berries
- `check_events` — refresh from calendar

## Optional fast read-only helper (macOS)

Calendar, Notes, and Reminders reads use bulk JXA property projections and bounded queries by default. For very large libraries on macOS, you can optionally point `MEMBER_BERRIES_EVENTKIT_HELPER` at a local read-only EventKit CLI helper (returning JSON for `calendar-events`, `reminder-lists`, and `reminders`). Writes always stay on JXA, and any helper failure or non-macOS host automatically falls back to JXA.

## Memory file

`~/.member-berries-memory.json` written with mode `0600`. Do not commit it.

## Personality prompt (optional)

See [CLAUDE_PROMPT_SETUP.md](./CLAUDE_PROMPT_SETUP.md). Optional from v2.1.0 — the server ships default starters.

## Development

```bash
bun test
bun run build
bun run build:mcpb
```

Unit tests cover briefing resilience, calendar interval overlap, notes pagination, fast-reader fallback, privacy defaults, listById filtering, version pins, and hygiene greps. They do not require Calendar.app (Linux CI friendly).

## Clone URL

```bash
git clone https://github.com/M-Pineapple/member-berries-apple-mcp.git
```
