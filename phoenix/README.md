# Zog Phoenix harness

The first Elixir implementation uses Phoenix 1.8, LiveView, Ecto, SQLite, and
supervised OTP processes. Ash is deferred. The root TypeScript app remains the
behavior/voice reference.

## Run locally

Phoenix requires Elixir 1.17+ and OTP 25+. Developed on Windows with Elixir 1.20.4
and OTP 28.4. Native SQLite and HTML parser dependencies use precompiled packages
where available. The offline app needs no Node installation, provider keys, or
external database service.

From the repository root:

```powershell
cd phoenix
mix setup
mix phx.server
```

Open [the campaign table](http://127.0.0.1:4000). Setup fetches dependencies,
migrates/seeds the database, and installs/builds local asset tools. Initial setup
needs network access. Development uses `phoenix/zog_dev.db`; tests use
`phoenix/zog_test.db`. Neither is the legacy Node database. Seeding is idempotent
and does not reset an existing adventure.

1. Start / resume.
2. Assign Demo · Rowan to Rowan and Demo · Pip to Pip.
3. Send `We should make a plan.` It is saved without a DM reply.
4. Send `Zog, tell me about the tavern.`
5. Send `Zog, follow the map to the tower.` The saved location changes.
6. Send `Zog, attack the rat.` Outcomes appear before mock narration.
7. Send `Zog, remember we promised Mara to return.` The journal updates.
8. Pause or restart the server. Resume the same session and request a recap.

To continue on another day, pause and click **New session**, then **Start / resume**.
Use **Saved session → Select session** while paused to revisit an earlier transcript
or resume that session. Session selection is shared across connected dashboards and
survives restart. HP, facts, location, and assignments belong to the campaign:
selecting an older session does not rewind them. Each session retains its own
transcript and mechanical events.

When updating an existing Phoenix installation, stop the server, run
`mix ecto.migrate`, then restart. The session-selection migration preserves the
existing session as Session 1 and selects it. The TypeScript database is untouched.

The server binds to loopback port 4000, with CSRF and LiveView origin protection.
This is trusted local operator access, without accounts or remote authentication.
Demo identities are simulated. Restart after configuration changes. If changing
PORT, update the development origin allowlist in `config/dev.exs` too.

## Validation

```powershell
mix precommit
mix format --check-formatted
mix assets.build
```

Database tests run serially with one SQLite connection; pure rules tests can run
concurrently. Tests cover controls, identity, chatter, connected dashboards,
cancellation before/after commit, timeouts, recovery, authorization, session
selection, legacy-schema migration, and rollback under forced persistence failure.

## Code boundaries

| Path | Purpose |
| --- | --- |
| `lib/zog/harness.ex` | Coordinator, queue, tasks, cancellation, player tool checks |
| `lib/zog/game.ex` | Persistence context, atomic state/event/transcript commits, recovery |
| `lib/zog/game/` | Ecto schemas, demo seed, pure rules, tool validation |
| `lib/zog/providers/` | DM behaviour and scripted mock |
| `lib/zog_web/live/harness_live.ex` | Dashboard and streamed collections |
| `priv/repo/migrations/` | Versioned schema |

Production defaults also bind to loopback. Releases need a separate DATABASE_PATH,
SECRET_KEY_BASE, built assets, and PHX_SERVER=true. Never point DATABASE_PATH at the
Node database. Production deployment is unverified in this milestone.

## Current limits

Text only: no Discord, microphone capture, STT, TTS, mixer, asset import, hosted
reasoning, or legacy-data import. New mechanical entries use readable summaries;
structured tool inputs and results remain in the event table. Existing JSON
transcript entries are preserved. The UI pages through history in groups of up to
100 entries using Older, Newer, and Back to latest. History pages stay stable
while new turns arrive; Back to latest returns to live updates. There is one
campaign with multiple numbered sessions and no campaign reset UI. There are at most 16 pending
turns and a 30-second provider timeout. Interrupt drops pending turns. Text chatter
is logged without interruption; a future speech adapter must interrupt at speech
onset. Rules retain the reference limits: no proficiency, spells, action economy,
conditions, death saves, or full SRD implementation.

See [the plan](../PLAN.md) and [implementation notes](../docs/implementation-notes.md).
Windows reload can warn about unavailable symlinks or watcher overflow. Verify
built assets and reload/restart as needed; these instructions require no elevated
shell or system configuration changes.
