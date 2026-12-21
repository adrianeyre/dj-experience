# Sound sources and licences

Every sound the app plays, other than the player's own Tracks, with where it comes from and its licence (ADR-0001: CC0 or licensed for web redistribution).

| Sound | Where it plays | Source | Licence |
|---|---|---|---|
| Crowd chatter, cheering, whistles and murmurs (continuous layers following Crowd Energy) | `apps/web/src/app/audio/crowd-audio.ts` | Synthesised in the browser from seeded noise and oscillators (`voices.ts`). No recordings | MIT (this repository's own code) |
| Boos (Trainwreck), cheers (clean Transition) and roars (Drop at high energy) | `apps/web/src/app/audio/crowd-audio.ts` | Synthesised: sawtooth voices through vowel formant filters, plus noise | MIT (this repository's own code) |
| Ambience: room tone, bar chatter, glasses | `apps/web/src/app/audio/ambience.ts` | Synthesised from seeded noise and sine pings | MIT (this repository's own code) |
| Room reverb | `packages/audio-engine/src/mixer/room.ts` | Impulse response generated from each Venue's settings (ADR-0035) | MIT (this repository's own code) |
| Sample Pads: airhorn, riser, downlifter and impact | `packages/audio-engine/src/sampler/pads.ts` | Synthesised in the engine from oscillators and seeded noise through state-variable filters. No recordings | MIT (this repository's own code) |
| Drum Machine voices: kick, clap, closed and open hi-hats | `packages/audio-engine/src/sampler/drums.ts` | Synthesised: a pitch-swept sine for the kick, filtered seeded noise for the rest. No recordings | MIT (this repository's own code) |
| MC shouts ("Hey!", "Yeah!", "Ho! Ho!") | `packages/audio-engine/src/sampler/mc.ts` | Synthesised: a sawtooth voice through three vowel formant filters, doubled and driven like a PA. No recordings | MIT (this repository's own code) |
| Sampler Kit sounds (#174): snare, rim, three toms, shaker, crash, ride, cowbell, clave, sub kick and conga (Drums); siren, laser, sweep up and down, reverse cymbal, sub drop, zap, whoosh, scratch, snare roll, alarm and bleep (FX); vocal chops ("ah", "oh", "ee", "woo") and minor, major, seventh, organ, brass, hoover, bass and pluck stabs (Hype) | `packages/audio-engine/src/sampler/sounds.ts`, gathered into kits in `kits.ts` | Synthesised in the engine: pitched sines and seeded noise for the drums, inharmonic square waves for the cymbals and cowbell, noise sweeps and pitch dives for the FX, the MC's formant voice for the chops, and detuned oscillators through a filter envelope for the stabs. No recordings | MIT (this repository's own code) |
| Effects section reverb | `packages/audio-engine/src/mixer/graph.ts` | Impulse response generated from the beat-synced decay (`roomImpulse`, ADR-0049) | MIT (this repository's own code) |
| Test fixtures | `fixtures/` | Script-generated clicks and tones (`pnpm fixtures:generate`) | MIT (this repository's own code) |

When a recorded sound replaces one of these (for example a CC0 crowd recording in Phase 6), add a row with the original URL, the author, the licence and the date it was checked, and keep the file in the assets repo (ADR-0024).
