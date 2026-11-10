# Phoenix migration plan

Zog is moving to **Elixir + Phoenix LiveView + Ecto**, with OTP for orchestration.
Ash is deferred until a concrete requirement warrants it. The TypeScript harness
remains the behavior and voice reference.

## Implemented foundation (2026-11-06)

The application in `phoenix/` provides an offline text slice:

- LiveView session controls, recap, interruption, two demo identities, character
  assignment, party HP, journal, and a live transcript.
- Ecto/SQLite campaigns, characters, sessions, transcript entries, and mechanical
  events. Locations, NPCs, quests, and facts are currently campaign JSON metadata.
- Pure bounded dice, checks/saves, advantage/disadvantage, initiative, attacks,
  critical damage, HP flooring, travel, and remembered facts.
- Strict tool envelopes rejecting unknown fields and model-supplied outcomes.
- A supervised coordinator, bounded queue, provider tasks, timeouts, and stale-result
  cancellation. Provider calls neither block the coordinator nor hold transactions.
- Atomic state/event/rules-transcript commits and a results pass before narration.
- A scripted DM behind a behaviour, without hosted requests or credentials.
- Recovery to paused with the same session, assignments, HP, facts, and history.

See `phoenix/README.md` for commands and `docs/implementation-notes.md` for
verification, next steps, concerns, and decisions.

## Invariants

1. Rules own outcomes; providers propose bounded inputs.
2. Commit mechanics and their event together, then narrate committed results.
3. Interruption discards pending work, never committed events.
4. SQLite owns durable state; recovery pauses the resumable session.
5. Preserve player attribution. Model attacks/checks/saves require the player's
   assigned character. Local operator tools are trusted explicit overrides.
6. Keep credentials server-side and mocks runnable offline.
7. A future importer writes to a separate database and preserves the original.

## Next milestones

1. **Text hardening:** transcript pagination, readable mechanical summaries,
   numbered session creation/selection, persisted selection, and migration/recovery
   tests are implemented. Full VM-crash and release restart checks remain before cutover.
2. **Providers:** hosted reasoning, STT/TTS behaviours and adapters, isolated HTTP
   contract tests, history/context budgets, retry policy, and cancellation. Use
   Req for HTTP and the TypeScript provider contracts as a reference.
3. **Discord spike:** verify native Elixir receive/send, per-user attribution,
   Opus, encryption, reconnects, and Windows support. If needed, evaluate a narrow
   Node voice sidecar with a tested versioned protocol.
4. **Voice/media:** capture/VAD limits, four buses, ducking, crossfades, imports,
   and interruption. Test the transport separately from gameplay.
5. **Import/cutover:** validate legacy snapshots against identities, HP, facts,
   preferences, transcript, and events. Document backup/rollback. Switch main
   operational instructions after the corresponding parity gates pass.

## Acceptance before cutover

- Offline rules/session/provider behavior has corresponding ExUnit coverage.
- Browser flow works across connected dashboards; restart resumes safely.
- Cancellation/worker failure cannot produce stale mechanics or narration.
- Database failure cannot commit HP without the corresponding event.
- Hosted adapters pass contract tests; credentialed verification is separate.
- Voice passes the two-person checklist in `docs/voice-research.md`; simulated
  transport tests alone do not establish live Discord parity.
- Imports preserve the original data and leave the source database untouched.

## References

- [Phoenix installation](https://phoenix.hexdocs.pm/installation.html)
- [Phoenix and Ecto](https://phoenix.hexdocs.pm/ecto.html)
- [LiveView](https://hexdocs.pm/phoenix_live_view/Phoenix.LiveView.html)
- [Ash alongside Phoenix](https://ash.hexdocs.pm/what-is-ash.html)
