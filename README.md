# Zog

**Implementation direction:** Zog is moving to **Elixir + Phoenix LiveView + Ecto**.
The first persisted offline text slice is implemented in [`phoenix/`](phoenix/README.md).
Ash is deferred. See [the migration plan](PLAN.md) and
[implementation notes, next steps, and concerns](docs/implementation-notes.md).

To try the new app: `cd phoenix`, `mix setup`, then `mix phx.server`; open
[the Phoenix dashboard](http://127.0.0.1:4000). The remaining documentation below
describes the **TypeScript reference implementation**, including Discord/audio
features that have not yet been migrated.

A first vertical slice of a Discord dungeon master for **D&D 5e 2014 / SRD 5.1**. One local process hosts the Discord bot, rules engine, SQLite campaign store, server-side audio mixer and React dashboard.

**Status:** the offline flow works and is tested. Discord receive/send adapters and optional OpenAI providers are implemented. A real two-person Discord call and paid-provider requests have **not** been tested in this workspace; credentials are required. This is not a complete autonomous DM or complete 5e implementation.

## Run locally without credentials

Node.js 22.13+ (tested on Windows with Node 24.9.0), npm, and a modern browser are required. SQLite uses Node's built-in `node:sqlite`; this Node version emits an experimental-feature warning.

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
```

Open [the dashboard](http://127.0.0.1:5173). If you change `PORT`, update the proxy in `vite.config.ts` as well.

1. Click **Start / resume**.
2. Select Demo · Rowan and assign Rowan. Select Demo · Pip and assign Pip.
3. Send `We should make a plan.` — it appears in the transcript without a reply.
4. Send `Zog, tell me about the tavern.` then `Zog, ask Mara about the bell.`
5. Send `Zog, we follow the map to the tower.` The saved location changes and a giant rat appears in the narration.
6. Send `Zog, attack the rat.` The assigned character's stored weapon is used. Dice, AC, damage and HP are committed by the engine and displayed in the transcript.
7. Try `Zog, remember we promised Mara to return.` Then pause, restart the server, resume and request a recap.

Mock AI is deliberately scripted. Mock speech produces a short **tone**, not spoken words. Mock STT returns no text from real audio; use the text form. Audio previews play locally through Web Audio; mixed narration/music/effects are delivered only through Discord. When disconnected, the dashboard identifies output as queued.

For a single production-style local server:

```powershell
npm run build
npm start
```

Open [the built dashboard](http://127.0.0.1:3001). The API binds to loopback only. It checks Host, Origin and mutation content type; it has no remote authentication. Do not expose it through a proxy or tunnel without adding authentication and access controls.

## Configure a real Discord conversation

1. Create an application and bot in the [Discord developer portal](https://discord.com/developers/applications). Put the bot token, application/client ID and test server ID in `.env` as `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`.
2. Install it in your server with the `bot` and `applications.commands` scopes. Grant View Channels, Connect and Speak in the intended regular voice channel. The code requests Guilds and GuildVoiceStates intents; no privileged Message Content intent is needed. Stage channels are excluded.
3. Set `AI_PROVIDER=openai`, `STT_PROVIDER=openai`, `TTS_PROVIDER=openai`, and `OPENAI_API_KEY` for actual speech. Models and voice are configurable in `.env`; check that your provider account supports them. Defaults are examples, not a guarantee of account availability. Restart after changing provider configuration. Never put keys in the browser or commit `.env`.
4. Run `npm run discord:register`, then `npm run voice:doctor`, then `npm run dev` (or build/start).
5. Two consenting players join the same voice channel, preferably using headphones. Run `/zog join` in that server. The invoker must be in the voice channel; controls from a different channel are rejected. Zog joins with `selfDeaf: false`, DAVE encryption enabled, and starts/resumes the session.
6. Assign connected Discord identities to Rowan and Pip in the dashboard. Each player says, for example, **“Zog, describe the tavern.”** The transcript should retain their distinct names and Discord IDs. The bot replies through the channel.
7. `/zog pause` suspends receiving and cancels in-flight output; `/zog start` resumes. `/zog recap` provides a factual journal/recent-action recap and speaks it while running. `/zog leave` cancels receive/TTS, destroys the voice connection, stops audio and saves a paused session.

All channel participants can control the bot from that same channel. There is no DM-role permission system yet. The dashboard operator can invoke rules and simulate player text directly; treat that local dashboard as trusted operator access.

## Implemented modules

| Module | Responsibility |
| --- | --- |
| `server/discord.ts` | Slash commands, one voice connection, per-user Opus subscriptions, decode, bounded utterances and attribution |
| `server/voice.ts` | Provider interfaces, energy VAD, WAV transcription uploads, hosted PCM speech conversion, mocks |
| `server/ai.ts` | Replaceable DM interface, scripted demo and hosted Responses JSON decisions |
| `server/session.ts` | Directed turn queue, interruption/cancellation, validated tools, visible mechanical events |
| `server/rules.ts` | Dice, checks, saves, initiative, AC attacks, critical damage, bounded HP |
| `server/domain.ts`, `server/store.ts` | Campaign/session/character/NPC/location/quest/event structures and SQLite snapshots |
| `server/audio.ts` | Four PCM buses, looping, one-second track crossfades, narration ducking and tagged imports |
| `server/http.ts`, `web/` | Local API, live SSE updates, transcript, party, dice, journal, soundboard and settings |

Providers implement `DMProvider`, `Transcriber` or `Speaker`; a local model can replace any interface. `OPENAI_BASE_URL` supports services implementing these same HTTP contracts; it is not a generic adapter for every local model server. The AI requests tool envelopes, which Zod validates. These are application-level tools, not native Responses function-call items. Mechanical results are fed back in a second model pass before any DM narration. Rejected tools are visible; rules do not accept AI-provided totals or HP values. Narrative truthfulness still depends partly on the model following its prompt.

Campaign facts, current location, transcript, events, assignments, HP, initiative, tone and personality survive restarts. One campaign snapshot is written atomically per commit in SQLite WAL mode. A running session reloads paused. Disconnect and resume continue the same session record; creation/selection of multiple campaigns or new numbered sessions is not exposed yet. Use the dashboard export for a readable full snapshot; import/restore of that JSON is not implemented. Back up the SQLite database with SQLite's backup tooling or stop the process before copying the database and any remaining WAL/SHM files together.

## Audio assets

`tavern` is a synthesized harmonic loop, `rain` a filtered-volume noise loop, and `bell` a synthesized effect. They are generated locally at startup and dedicated to CC0; see [NOTICE.md](NOTICE.md). There are no downloaded recordings. Imported assets persist under `data/assets` (or beside `DATABASE_PATH`) with a tag manifest. Import requires **48 kHz, stereo, signed 16-bit PCM WAV**, up to 24 MB per HTTP request. All assets are available by semantic tag, including imports. Uploaded assets default to the effects bus; an operator or AI tool can select music/ambience to loop them.

Four logical buses are mixed into a single 48 kHz stereo PCM output for Discord. Music and ambience crossfade for one second and duck to 25% of their selected volume under narration. SFX are capped at eight simultaneous tracks. “Stop all audio” leaves the Discord connection open. Preview plays the original asset in this browser, independent of Discord and server bus volumes. FFmpeg is not needed for this PCM/WAV-only slice. Compressed audio imports and production-quality resampling/limiting are future work.

## Voice limitations and research

See [docs/voice-research.md](docs/voice-research.md) for the sources consulted before implementation and the live verification checklist. Receiving is a different path from playback: separate per-user receiver streams are decoded, gated, uploaded to STT, and only then routed to the DM. Discord's speaking notifications are supplemented by RMS energy gating, not a neural VAD.

- An 850 ms receive-silence boundary plus complete STT, model and TTS requests adds noticeable latency; a mechanical action uses a second model pass. There is no streaming TTS or measured live latency yet.
- Speech is capped at 15 seconds, eight active captures and four in-flight transcriptions. Extremely long utterances are truncated with a transcript notice. At capacity, additional audio is dropped. Simultaneous speakers may finish transcription out of order; Discord user attribution is retained, but their real speech order is not reconstructed.
- The explicit `Zog` / `DM` wake phrase at the start is the intent filter. It does not understand general casual-vs-directed conversation or offer a follow-up listening window.
- Any new player speech while Zog is thinking or narrating interrupts it, even chatter. Stale queued turns are cancelled. Already committed rules events remain committed and visible. Unfinished narration is not replayed automatically.
- Bot accounts, including Zog, are excluded from receiver subscriptions. Acoustic echo returning through a player's microphone can still be misattributed; use headphones. There is no acoustic echo canceller or reliable speaker separation for people sharing one Discord account/microphone.
- No reconnect guarantee, packet-loss concealment at the application layer or production reliability claim. A disconnected voice connection gets a short rejoin window, then saves and disconnects safely.
- Audio buffers are transient; transcript/gameplay is stored locally without retention limits. Hosted STT receives player audio, hosted reasoning receives campaign context and text, and hosted TTS receives narration. Obtain group agreement before play. API key settings are never sent to the dashboard.

## Rules scope

Dice use `crypto.randomInt` with bounded expressions. Advantage/disadvantage roll two d20s. Checks and saves use the stored ability modifier only; **no proficiency/expertise** yet. A natural 20/1 does not automatically pass/fail checks or saves. Attacks use stored attack bonus versus AC, natural 1 misses, natural 20 hits and doubles weapon dice (not the modifier), and damage is floored at zero. HP stops at zero; zero HP is not modeled as death. Initiative ties retain request order for operator resolution.

Not implemented: spellcasting, movement/range/cover, action economy, conditions, resistances, healing, unconscious-target attacks, death saves, concentration, skill/save proficiencies, leveling, full character creation, monster AI, quest completion automation, encounter balance or the full SRD. The demo encounter is illustrative. Do not treat it as a complete combat simulator.

## Validation and next priorities

```powershell
npm run build
npm test
npm run voice:doctor
```

Automated coverage includes session lifecycle/restart, two player identities and chatter routing, tool validation and rollback on errors, dice/critical/advantage/HP mechanics, stale-turn cancellation, PCM/WAV/VAD/Opus, a simulated Discord receive transport, mocked hosted API contracts and the HTTP flow. GitHub Actions runs build/tests/doctor on Windows and Linux; that workflow has not been run remotely here. Browser verification exercised Start, assignment, text input, the live transcript and a mock reply. No live Discord/paid-provider test is claimed.

Next: run the two-person live checklist; profile utterance-to-speech latency and encryption/reconnect behavior; replace RMS with a proper VAD and add streaming speech/echo handling; expand deterministic proficiency/action-economy rules; then introduce bounded memory summaries, normalized persistence and campaign/session management.

![Verified local dashboard](docs/dashboard.png)
