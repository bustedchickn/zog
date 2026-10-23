# First playable slice

1. Bootstrap TypeScript server and React dashboard in this empty repository.
2. Persist a tiny adventure, characters, sessions, facts, transcript and mechanical events in SQLite.
3. Implement bounded dice, checks, saves, initiative, attacks and damage behind validated tools.
4. Add replaceable mock/hosted AI, STT and TTS. Serialize turns, cancel interrupted output, and gate player chatter with an explicit wake word.
5. Join Discord with selfDeaf=false; receive separate Opus streams per user, decode PCM, gate silence, cap utterances, transcribe with identity. Mix four logical output buses into one PCM stream.
6. Add dashboard controls, asset imports, dependency diagnostics and operational documentation.
7. Validate typecheck, build, meaningful automated tests and local HTTP flow. Real Discord/two-human/paid-provider tests require operator credentials and are explicitly unverified here.

Scope: one campaign and one active voice channel per process. Full autonomous campaign planning, complete SRD and semantic intent classification remain follow-up work.

## Outcome

Steps 1–7 implemented. Validation: production build/typecheck passed; automated tests cover both receive decoding and the actual Discord raw-output encoder; voice dependency diagnostic and local Opus roundtrip passed. Browser verified session start, assignment, live transcript and mock response. Real Discord/hosted-provider validation remains unexecuted; see the checklist in `docs/voice-research.md`.
