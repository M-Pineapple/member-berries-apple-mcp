# Changelog

All notable changes to Member Berries Apple MCP will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.2.0] - 2026-12-30

### Added
- One-click Claude Desktop Extension (`.mcpb`) packaging: root `manifest.json`, `.mcpbignore`, `bun run build:mcpb` standalone Node bundle, CI validation, and automatic `.mcpb` asset upload to GitHub Releases in `publish.yml` (#25).
- `briefing` now surfaces overdue incomplete reminders alongside due-today reminders and includes 24-hour Member Berries local day-memory highlights (#25).
- Fast read-only query paths for large Apple libraries: bulk JXA property projections in Calendar and Notes (with graceful per-item fallback), folder-scoped Notes JXA queries, bounded `limit`/`offset` pagination and `modifiedAfter` date-window filtering on `notes` `list`/`search`, lightweight title-only note fetching for `briefing`, O(1) `whose` lookup in `getNoteById`, and an opt-in read-only EventKit helper adapter (`MEMBER_BERRIES_EVENTKIT_HELPER`) with automatic fallback to JXA (#24).

### Fixed
- Calendar date-range queries now use interval overlap (`endDate >= start` and `startDate <= end` in JXA `whose` plus exact overlap filtering) instead of strict containment, so all-day, ongoing, multi-day, boundary-aligned, and recently completed events are no longer dropped (#26).
- `CallToolRequestSchema` defaults omitted `arguments` to `{}` so zero-argument `briefing` calls succeed, and wraps Calendar reads in `try/catch` so Calendar permission or runtime errors return a partial briefing instead of aborting (#27).

## [2.1.6] - 2026-11-30

### Added

- Official MCP Registry metadata. `server.json` names the server `io.github.M-Pineapple/member-berries-apple-mcp`, and the npm package includes `mcpName` so this release can be published to the registry.

## [2.1.5] - 2026-11-10

### Added
- README install docs for npm, beside the existing Bun steps. Global install is `npm install -g member-berries-apple-mcp`. The MCP client snippet runs `npx -y member-berries-apple-mcp`, which starts the `member-berries-mcp` bin. Checked against the published 2.1.4 release.

### Security
- `zod` from 3.25.76 to 4.6.7 (GHSA-mrhx-c7xc-m3w5, memory exhaustion on large arrays) and `@modelcontextprotocol/sdk` floor raised to 1.32.2
- Lockfile resolves `body-parser` 2.4.0 (GHSA-27r3-jxmh-p828) and `fast-uri` 3.1.9 (GHSA-w74x-v6f9-j3xg, GHSA-xhq7-xmqj-769h, GHSA-wjr9-j795-jxcr, GHSA-333x-w4r6-6crp). `qs` stays at 6.16.1, above GHSA-6pq8-jhm2-2vcw. `bun audit` reports no vulnerabilities
- CI and publish workflows pin Bun to 1.4.4 and npm to 12.2.2 instead of `latest`, and `@types/bun` is pinned to 1.4.3
- Tests fail if a workflow goes back to `latest` or a dependency drops below its advisory floor

## [2.1.4] - 2026-10-17

### Added
- npm packaging: `bun run build` compiles `index.ts` to `dist/index.js` for Node 18+, and `bin`, `main`, `files`, `engines` and `publishConfig` are set so the package can be published as `member-berries-apple-mcp`
- `.github/workflows/publish.yml`: publishes to npm with GitHub Actions OIDC (Trusted Publishing, `--provenance`) when a `v*` tag matching `package.json` is pushed

### Changed
- Entry point shebang is `node`, so the published `member-berries-mcp` binary runs without Bun (`bun run index.ts` still works for development)
- CI also builds the package and checks the tarball contents with `npm pack --dry-run`
- Keywords add `mcp-server` and `model-context-protocol`

## [2.1.3] - 2026-10-15

### Security
- Raised the MCP SDK floor to `^1.32.1` and refreshed `bun.lock`, clearing known advisories in transitive dependencies. Details are in a private advisory.

### Fixed
- Restored the original author's copyright line in both LICENSE files, as the MIT licence requires (#9)

### Changed
- CI: workflow token limited to `contents: read` and actions pinned to commit SHAs (#10)

## [2.1.2] - 2026-10-14

### Changed
- README states that Member Berries is macOS-only (it installs elsewhere, but its tools need macOS automation)
- Root LICENSE is now the standard MIT text (copyright holder Pineapple, no emoji) so GitHub can detect it
- README adds a badge row, a Usage section, and a More MCP servers by M-Pineapple block
- README conversion pass: one-line value hook, scripted demo GIF (`docs/demo.gif`), 3-step quick start, and a gentle star ask. GIF is a simulated two-session Notes loop, not a live Mac capture. Regenerator: `docs/render-demo.py`. Hook and surrounding copy name any MCP client (Claude, ChatGPT, Cursor), not a single host.

## [2.1.1] - 2026-08-02

### Fixed
- README logo now uses `assets/logo.png` so GitHub renders it reliably (SVG source kept)

### Changed
- README restores the fun Member Berries personality and notes the South Park homage (no affiliation)

## [2.1.0] - 2026-08-02

### Added
- Product logo (`assets/logo.svg` / `assets/logo.png`) and CPC-style README packaging
- `briefing` tool (`today`) — calendar, due reminders, note titles, starters
- Reminders `complete` and `delete` operations
- Notes `get` operation, `includeBody` flag, folder scoping on list/search
- Built-in conversation starters (custom host prompt now optional)
- Bun unit tests and GitHub Actions CI
- Root `LICENSE`, `AGENTS.md`, `CLAUDE.md`

### Fixed
- Clone / package URLs now point at `M-Pineapple/member-berries-apple-mcp`
- Version pin: package and server both **2.1.0** (was 1.2.0 vs 2.0.0)
- `listById` now filters by list ID (no longer returns every reminder)
- Notes list/search default to title + snippet (no full-body dump)
- Memory file written with mode `0o600`
- Access failures surface clear errors instead of silent empty arrays
- Input length limits on tool string arguments
- Removed personal calendar name from priority list
- `rememberReminder` records `reminder_created` (not completed)

### Changed
- Slimmed calendar module (shared event walker, stderr-only diagnostics)
- Dropped unused dependencies (`mcp-proxy`, `@hono/node-server`, `run-applescript`, …)
- Removed tracked `.DS_Store` and `calendar.ts.original-backup`

## [1.2.0] - 2025-06-05

### Fixed
- **Critical: Reminders restart loop** - Fixed issue where accessing Reminders would cause infinite app restart cycles
- **Reminders performance** - Operations timing out with large numbers of reminders (70+)
- **Memory efficiency** - Replaced slow JXA filtering with fast JavaScript filtering

### Added
- App state checking - `isRemindersRunning()` prevents operations when app is closed
- Smart caching system - 30-second cache dramatically improves performance
- Bulk property access - Retrieves all reminder properties in one operation

### Changed
- Removed all `Reminders.activate()` calls that were forcing app to stay open
- Search operations now use JavaScript filtering (instant) instead of JXA `.whose()` (100+ seconds)
- All operations return empty arrays on failure instead of throwing errors
- Increased timeout from 5s to handle large reminder lists

## [1.1.0] - 2025-06-05

### Fixed
- Calendar read operations timing out when processing large numbers of events
- Calendar module not returning any events despite having proper permissions
- Performance issues when checking calendars with extensive historical data

### Added
- Time-window filtering for calendar operations
- Priority calendar processing for main calendars first
- Configurable time window settings in CONFIG object

## [1.0.0] - 2025-06-04

### Initial Release
- Fork of apple-mcp focused on Calendar, Notes, and Reminders
- Added Member Berries memory layer for natural conversations
- Secure implementation with only essential Apple app access
- Custom prompt for Claude Desktop integration
