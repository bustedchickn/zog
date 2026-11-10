# Discord receive research and verification

**Migration note (November 6, 2026):** This research and its local evidence apply
to the TypeScript reference harness. The new Phoenix implementation is text-only.
Recheck native Elixir voice receive, encryption, and Windows/Linux compatibility
before choosing its transport. See [implementation notes](implementation-notes.md).

Inspected before writing the voice adapter on October 22, 2026 (client local date).

## Sources

- [discord.js voice package documentation](https://discordjs.dev/docs/packages/voice/main): explicitly describes sending/receiving audio but warns that Discord does not document audio receive and stable support is not guaranteed. The `main` documentation tracks development and its runtime requirement may differ from a released npm package.
- [discord.js voice installation guide](https://discordjs.guide/voice): explains Opus dependencies, dependency reporting and DAVE support.
- [Discord's DAVE rollout](https://discord.com/blog/bringing-dave-to-all-discord-platforms) and [E2EE completion announcement](https://discord.com/blog/every-voice-and-video-call-on-discord-is-now-end-to-end-encrypted): voice clients need DAVE; a playback-only historical example is insufficient evidence of current receive compatibility.
- [Discord voice protocol source documentation](https://github.com/discord/discord-api-docs/blob/main/developers/topics/voice-connections.mdx): transport encryption and DAVE operate at different layers; voice uses Opus.
- [OpenAI speech-to-text](https://developers.openai.com/api/docs/guides/speech-to-text), [speech output formats](https://developers.openai.com/api/docs/guides/text-to-speech), and [JSON decisions](https://developers.openai.com/api/docs/guides/structured-outputs): the optional hosted adapter sends WAV and expects mono 24 kHz s16le PCM from TTS, converted to 48 kHz stereo for the mixer. Model lifecycle and availability should be checked when configuring deployment.

## Local evidence

Installed npm `@discordjs/voice` **0.19.2** declares Node >=22.12.0 and depends on `@snazzah/davey`. The lockfile currently resolves Davey **0.1.12**. The project uses Node >=22.13.0 for built-in SQLite. This avoids confusing the unreleased `main` docs' Node requirement with the installed artifact.

`voice:doctor` found native AES-256-GCM, Davey, prism-media and OpusScript. Local Opus encode/decode passed. The dependency reporter prints the nested OpusScript 0.0.8 resolved by prism-media for output encoding; the project's direct receive decoder uses npm OpusScript 0.1.1. No FFmpeg or native Discord Opus addon is installed; this slice uses raw PCM and WASM OpusScript.

Implementation joins with `selfDeaf=false` and DAVE explicitly enabled; subscribes to each non-bot Discord user ID; decodes Opus to PCM; ends an utterance after silence; checks RMS and length; then sends its PCM to STT while retaining the Discord identity outside the model. The output path mixes all buses before the voice player's Opus encoder. It never routes the bot's own output stream into STT.

Tests cover a simulated receiver transport (real Opus packets and actual decode/VAD/session code) and local codec/mixer operation. **They do not prove DAVE negotiation, UDP transport, Discord user/SSRC mapping or real microphone transcription.**

## Live acceptance checklist — not executed here

1. Configure a bot and hosted speech providers. Run doctor and register guild commands.
2. Join two distinct Discord accounts to one regular voice channel. Assign PCs in the dashboard.
3. `/zog join`: observe a Ready connection and both player identities.
4. Each says “Zog, describe the tavern.” Confirm correct attribution and intelligible bot speech heard by both people.
5. Discuss plans without a wake word. Confirm transcript capture without unsolicited replies.
6. Ask about the bell. Confirm effect is mixed with narration; start tavern/rain tracks, change music, and verify fades and ducking by ear.
7. Interrupt narration. Confirm prompt stop and no stale reply; verify no bot-account transcript entry. Repeat with headphones and with intentional acoustic echo to characterize the limitation.
8. Trigger a check/attack; compare stored event dice/totals and resulting HP with spoken narration.
9. Pause during STT, model inference and TTS separately; verify no output commits after the pause (earlier committed tool results should remain).
10. Leave, restart, rejoin and resume. Confirm facts, assignments, location, transcript and HP persist; recap reflects the journal.
11. Disconnect the network and rejoin/move the bot. Confirm recovery or a safe paused disconnect with a useful error.
12. Measure median/tail latency from end of utterance to first audible response, with/without tools and overlapping speakers. Record OS, Node/package versions, provider/models, guild region and test date.
