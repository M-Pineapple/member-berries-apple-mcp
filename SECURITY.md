# Security

Member Berries runs locally over stdio on macOS and talks to Apple Calendar, Notes, and Reminders through JavaScript for Automation (JXA). It makes no outbound network requests.

## Data handling

- Local day-memory is stored at `~/.member-berries-memory.json` with `0600` file permissions. Never commit it.
- macOS Automation (TCC) prompts control which host applications can access Calendar, Notes, and Reminders. Grant access only to trusted MCP clients.
- Diagnostics are written to `stderr` only so the `stdout` MCP wire stays clean.

## Reporting a vulnerability

Use GitHub's private advisory form:

https://github.com/M-Pineapple/member-berries-apple-mcp/security/advisories/new

Do not open a public issue for a vulnerability.
