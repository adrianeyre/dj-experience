# The Sampler is synthesised in the engine, scheduled ahead on the audio clock, and the game judges Extras from engine state

Phase 6's effects and extras (#96: #103, #104, #105, PRD §4.4) add two effects to the club Mixer Model's effects section, a Sampler with Sample Pads and a Drum Machine, and an MC button. PRD §6.1 says good use of effects and sample pads raises Crowd Energy, and #105 adds that well-timed shouts raise it and overuse lowers it. Several of the choices below go against what ADR-0046 set up or what a reader would expect, so they are recorded here.

**The reverb and the sweep filter join the effects section (#103).** Both sit beside the echo and flanger in the Mixer graph, fed by the same sends, and sync to the same tempo (the target Deck's BPM, or the loudest Deck's for the master, falling back to 120):

- The **reverb**'s decay (RT60) is the beat length, from 0.2 to 8 seconds, built with the room effect's impulse response generator (ADR-0035). The decay moves in steps of an eighth of an octave, so dragging a tempo fader with the reverb on doesn't rebuild the impulse response on every move. The impulse response is built the first time the reverb is heard, so a Set that never uses it never pays for an 8-second convolver.
- The **sweep filter** is a resonant low-pass whose cutoff an LFO sweeps from 200 Hz to 8 kHz and back, evenly in octaves (the LFO drives the filter's detune), once every beat length. ADR-0046 says the effects never touch the dry signal, and the echo, reverb and flanger still don't. A filter can't work that way: added on top of the dry signal, it only colours it. So each Channel, and the master bus, now pass through a **dry gain**, which is 1 except for the sweep filter's target, where the Level/Depth knob's share of the dry signal is replaced by the filtered one. The LFO restarts each time the sweep is switched on, so every sweep starts from the middle and rises, instead of wherever a free-running oscillator happened to be.

**The Sampler is synthesised in the engine (#104, #105).** The Sample Pads (an airhorn, a riser, a downlifter and an impact), the Drum Machine's voices (kick, clap, closed and open hi-hats) and the MC's shouts ("Hey!", "Yeah!", "Ho! Ho!") are rendered by pure TypeScript kernels in `packages/audio-engine/src/sampler/`, from oscillators, seeded noise and state-variable filters. The shouts are a sawtooth voice with a pitch contour through three vowel formants, doubled and driven like a mic through a PA. There are no recordings, so nothing needs licensing (ADR-0001, `docs/sound-sources.md`), and Vitest checks what the sounds contain (ADR-0025): the airhorn's pitch, the riser getting louder and brighter, the kick's low end. A sound is rendered once and reused; the riser (8 beats) and downlifter (4 beats) are rendered again for a new tempo, so a riser started on a downbeat peaks on the downbeat two bars later.

They play through one new backend seam, `SamplerVoice.play(sound, when, gain)`, into the Mixer's master bus. They are in the master, the meters and recordings, and an effect on the master reaches them, but they skip the Channels: no fader, EQ or crossfader. Like every other input they are engine commands (`sampler.trigger`, `sampler.setLevel`, `drumMachine.setOn`, `drumMachine.setPattern`, `drumMachine.setLevel`, `mc.shout`, `mc.setLevel`, ADR-0010), so MIDI, the keyboard and scripts can use them. Pads and shouts need the night to have started; the settings don't.

**The Drum Machine is scheduled ahead on the audio clock, from the main thread.** Every 25 ms it schedules the steps of the next 150 ms at their exact audio-clock times. The clock is locked to the Beat Grid of the playing Deck heard loudest on the master (the motor's rate stands in while it's scratched): step 0 is the grid's first downbeat, so every hit falls on a sixteenth of the grid and every bar starts on one of its downbeats. With no Deck to lock to, it carries on at the last tempo and phase, or at 120 BPM. `drumHits` is pure: a step must come at least half a step after the last one scheduled, so a clock that moves slightly with each new playhead estimate never plays a step twice, and a step already past is skipped rather than played late. Tests drive the scheduler by hand through the engine's `repeat` option.

**The game judges Extras from engine state and events (ADR-0013, ADR-0014).** The simulation reads the effects section from the snapshot (`mixer.effects`) and the `SamplePadTriggered` and `McShouted` events, which are recorded input, so a replay stays exact. Every threshold is a game parameter (`extras` in `params.ts`), and the Difficulty scales the overuse penalties like every other fall in Crowd Energy:

- **An effect** is a good use when it's heard on the master (its level at least 0.2, its target audible) for 2 to 32 seconds and then switched off or changed: Crowd Energy +3, at most once every 15 seconds. Left on past 32 seconds, it costs 0.4 a second until it's switched off.
- **A Sample Pad or shout** is well-timed when its moment lands near a boundary every 16 beats on the Lead Deck's Beat Grid (half a Phrase, where Drops and new sections fall). A riser's moment is its peak, 8 beats after it's pressed. A pad must land within a beat either side (+2); a shout may come in the 4 beats before the boundary, the run-up, or a beat after (+4, and the crowd cheers). Overuse is more than 2 pads in 8 seconds, or more than 1 shout in 20 seconds: −2 or −3, and the crowd murmurs. A riser into an impact on the drop counts as two good pads, not overuse. Anything else is neutral.
- Each good use adds Score (40 points, before the multipliers) and counts as variation against boredom.
- The Drum Machine has no effect on Crowd Energy: the PRD gives it none.

## Consequences

- The Sampler sounds like a synthesiser rather than recordings. Recorded CC0 samples can replace any sound later behind the same `RenderedSound`, recorded in `docs/sound-sources.md` as that page asks.
- The Drum Machine depends on the main thread's timer. A slow frame is absorbed by the 150 ms lookahead; a backgrounded tab (timers throttled to 1 s) drops steps rather than playing them late.
- Rendering a pad for the first time, or a riser at a new tempo, takes a few tens of milliseconds on the main thread.
- The sweep filter changes the dry path, so the Channel meters (read after the crossfader, before the dry gain) show the Channel as sent, not as heard after the filter.
- The pads and shouts don't count as music for Dead Air: Dead Air still comes from the Decks alone (ADR-0013).

## Considered Options

- **Recorded CC0 samples from the assets repo**: rejected for now. Each sound needs a licence check, a download and loading. Synthesis needs none of that, and its tests can say what each sound contains.
- **The Drum Machine in an AudioWorklet**: rejected. Sample-accurate steps already come from `AudioBufferSourceNode.start(when)`, and a worklet would need the Beat Grid and playhead estimates posted to it.
- **The Drum Machine quantised to the playhead's reports**: rejected. Reports arrive about 60 times a second, so hits would jitter by up to 16 ms.
- **The sweep filter as wet signal on top of the dry**: rejected; it doesn't sound like a filter sweep.
- **A fixed cooldown after every pad**: rejected. It punished a riser followed by an impact on the drop, which is good use.
