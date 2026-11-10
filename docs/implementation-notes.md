# Implementation notes

## 2026-11-09 — explicit sessions

- Added numbered session creation and selection through the coordinator and
  dashboard. Both require a paused session, so an in-flight provider turn cannot
  be redirected into a different session. Pause still cancels pending work and
  ignores late results.
- Persist the selected session in `active_sessions`. The migration preserves the
  previous session and its IDs, transcript, and events, assigns it number 1, and
  selects it. Resume and restart recovery use this reference rather than choosing
  the newest session implicitly.
- Sessions share campaign state, characters, HP, facts, and assignments. Selecting
  old history does not rewind the world. Each session owns its transcript/events.
  New sessions start paused; starting with no session still creates the first one.
- Connected dashboards follow session changes and reset their history cursors.
  Creation, selection, and the new-session transcript entry commit atomically.
- Verification: `mix precommit` passes 41 tests. Coverage includes migrating a
  populated original-schema database with foreign-key checks, recovery of an
  explicitly selected older session, transcript/event isolation, shared campaign
  progress, cross-dashboard switching, stale provider replies, rejection of
  foreign/missing sessions, and rollback when new-session logging fails.
  Asset build and formatting checks also pass.
- Next: hosted DM adapter, bounded history/context, and offline HTTP contract
  tests, followed by STT/TTS contracts and the Discord spike. Multi-campaign
  management and world snapshots/rewind remain outside the current feature.

## 2026-11-09 — transcript hardening

- Added ID-cursor transcript pagination: Older, Newer, and Back to latest.
  Each page contains at most 100 entries. Historical pages retain their cursor
  during PubSub updates; latest mode follows incoming entries. No retention or
  deletion policy is introduced.
- New mechanical transcript entries use names, dice, DC/AC, outcomes, damage,
  and committed HP instead of raw JSON. Structured event inputs/results and the
  atomic state/event/transcript transaction are preserved. Existing transcript
  rows are untouched; older JSON entries still display as stored.
- Added coverage for complete pagination without gaps/duplicates, empty history,
  history stability during live updates, navigation back to the latest entries,
  readable outcomes, and persistence across recovery. Summary tests cover all
  supported tools, including critical hits, misses, failed saves, and negative
  damage clamping.
- Verification: `mix precommit` passes all 35 tests with application warnings
  treated as errors. `mix assets.build` and `mix format --check-formatted` pass.
- Next: explicit session creation/selection with a persisted active-session
  reference, preserving campaign state while keeping transcripts/events scoped
  to their original session. This needs a schema migration; simply removing the
  current unique campaign/session index would make resume ambiguous.
- Then: hosted DM adapter and bounded context, followed by STT/TTS contracts and
  the Discord transport spike. The application remains offline and text only.

## 2026-11-06 — first Phoenix slice

### Decisions

- Use Phoenix LiveView, Ecto, and plain OTP. Defer Ash; the current complexity is
  runtime coordination, cancellation, and voice integration. Revisit Ash if shared
  action APIs or substantial authorization requirements justify it.
- Put the replacement in `phoenix/`. Keep the TypeScript harness runnable as the
  behavior and voice reference. Keep a separate database throughout migration.
- Use one lazily started, supervised coordinator for the one supported campaign.
  All UI/operator/model mutations enter that process. Provider tasks only return
  decisions; they never write gameplay state.
- Keep characters, sessions, transcript entries, and events in their own tables.
  Keep small campaign metadata (locations/NPCs/quests/facts) in a campaign JSON
  field for this milestone. Normalize it when campaign editing requires it.
- Use strict string-key tool envelopes, bounded dice, and server-owned outcomes.
  Model attacks/checks/saves require the invoking player's assigned PC. Explicit
  operator calls may act on any valid combatant. Demo identities are trusted input.
- Commit each tool independently, matching the reference behavior: a rejected
  tool does not undo earlier successful tools. Within one tool, state, event, and
  rules transcript commit atomically. A cancelled results pass keeps those commits.
- Use one SQLite connection. Initial multi-connection test startup reported a
  database lock; serial DB tests and one connection avoid that local contention.
- Limit the pending queue to 16 and provider calls to 30 seconds. Pause/interrupt
  kills active work, clears queued work, and ignores late task messages. Text chatter
  is logged without interruption. Future receive adapters must signal speech onset.

### Implemented

Phoenix scaffold, SQLite migration, idempotent demo seed, session lifecycle and
recovery, player assignments, attributed transcript, journal, travel, dice,
checks/saves, advantage/disadvantage, initiative, attack/critical damage, HP bounds,
DM behaviour/mock, two-pass tool orchestration, task timeout/cancellation, and a
LiveView dashboard with PubSub updates and streamed collections.

Development and production HTTP defaults bind to loopback. LiveView has an origin
allowlist in development; ordinary browser forms use CSRF protection. There is no
remote authentication or authorization system. A Windows/Linux Phoenix CI workflow
is added alongside the existing TypeScript workflow; remote CI is not yet verified.

### Verification record

- `mix precommit`: 28 tests passed, including warnings-as-errors
  compilation, formatting, rules, runtime, persistence, and LiveView checks.
- An SQLite trigger intentionally rejects event inserts: the test confirms that
  HP and the rules transcript roll back with the failed event.
- Controlled providers confirm that pause drops a late decision and interruption
  after a mechanical commit preserves HP/events while suppressing narration.
- Recovery test recreates the worker over the same persisted state, confirms it is
  paused, then resumes the same session with assignments/HP/history intact.
- `mix format --check-formatted` and `mix assets.build` passed on Windows.
- The TypeScript reference still passes `npm run build` and all 22 `npm test` cases.
- Browser verified start, both demo assignments, a directed mock reply, travel,
  journal updates, attack outcomes before narration, attributed chatter, and pause.
  A message-input hook clears successful submissions while retaining failed input.
- Code review caught a repeated-assignment changeset issue: reloading after clearing
  the prior assignment keeps repeated assignment idempotent. A regression test also
  checks moving a player between characters and rejecting missing character IDs.

### Next steps, in order

1. Improve mechanical event presentation, add transcript pagination, and expose
   explicit campaign/session selection without silently changing resume behavior.
2. Add hosted DM requests with Req, strict response parsing, bounded history/context,
   request timeout/retry rules, and fixture-based HTTP tests. Keep mocks selectable.
3. Define STT/TTS behaviours before moving audio. Preserve attribution and explicitly
   test interruption at speech onset. Measure latency rather than assuming parity.
4. Spike Discord voice libraries against the checklist in `voice-research.md`.
   Verify current encryption and receive support on Windows and Linux. Choose native
   transport or a narrowly scoped Node sidecar based on measured compatibility.
5. Port the mixer/asset workflow and implement a validated legacy snapshot importer
   into a separate database. Verify every identity and event before cutover.

### Concerns and unresolved questions

| Concern | Current handling / required follow-up |
| --- | --- |
| Discord receive/encryption compatibility | No Elixir transport selected; this is the largest integration uncertainty. Keep the Node reference until a live two-person test passes. |
| Provider quality and latency | Only a scripted mock exists; no paid-provider calls, streaming, retry behavior, or real latency measurements. |
| Sudden failure after commit | Recovery pauses and retains events. An interrupted narration is not replayed. Add forced VM/worker-crash and full application restart checks before hosted use. |
| One campaign/session | Fixed demo IDs and one session per campaign are intentional. Multi-campaign/session management requires schema/API work. |
| Local trust boundary | Demo identities and local operator tools are unauthenticated. Add accounts, permission checks, and deployment protections before remote/multi-user hosting. |
| Transcript growth | Browser reads are bounded to 100 entries, but SQLite retention is unbounded. Add pagination/export/retention controls. |
| Memory/context | The mock receives current world/text/results; hosted context/history budgets and summaries are not implemented. |
| SQLite capacity | One connection suits the current single writer. Reassess transactions, pool strategy, and PostgreSQL if concurrency/scope expands. |
| Windows reload | Phoenix reports unavailable symlinks and watcher overflow during large builds. Asset build succeeds; restart/reload when config or watched output changes. Do not assume every hot reload succeeds. |
| Native dependencies/toolchain | SQLite and test HTML parsing use precompiled native packages. Windows works locally; Linux CI and release packaging remain to be verified. |
| Framework dependency warnings | Fresh builds on Elixir 1.20 emitted warnings in DNSCluster, Phoenix Ecto, and LiveDashboard. App warnings-as-errors compilation passes. Track upstream compatibility rather than editing downloaded dependencies. |
| Feature parity | No hosted providers, Discord, STT/TTS, mixer, imports, personality settings, legacy-data migration, or complete D&D rules in Phoenix yet. |

### Build notes

The root `package.json` declares ESM. Phoenix's generated CommonJS topbar file was
therefore misclassified by esbuild. It is explicitly named `topbar.cjs` and imported
with that extension. No root Node dependency changes were necessary.

The generated dashboard shell was replaced with a local campaign table. The asset
pipeline remains the standard Phoenix Tailwind/esbuild setup; custom dashboard
components use local CSS and system fonts.
