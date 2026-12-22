# DJ Experience

A first-person 3D DJ game: the player mixes their own music on realistic gear in front of a crowd that reacts to how well they play.

## Booth and gear

**Booth**:
The player's setup for a Set: two Decks and one Mixer, and optionally a Sampler Model in a sampler slot either side, outside its Deck.
_Avoid_: Rig, setup, decks (for the whole booth)

**Deck**:
One playback slot (left or right) in the Booth, holding one Deck Model.
_Avoid_: Player, deck unit, channel

**Deck Model**:
A specific piece of playback gear, either digital (CDJ-style) or vinyl (turntable).
_Avoid_: Deck type, CDJ (as a generic term), turntable (as a generic term)

**Mixer Model**:
A specific mixer the player can put in the Booth, either club-style or battle-style.
_Avoid_: Mixer type

**Sampler Model**:
A specific sampler the player can put in a sampler slot either side of the Decks: 16 Sample Pads playing a Sampler Kit, a Step Sequencer, a screen, a Sync Source switch, a Touch Strip and a Sampler Effect. Each one plays its own engine unit, keyed by side (`left` or `right`) like a Deck (ADR-0056, ADR-0057).
_Avoid_: Sampler unit (in UI text), DJS, drum machine (for the gear)

**Gear Manifest**:
The data that defines a Deck Model, Mixer Model or Sampler Model: its controls (type, range, behaviour, mesh), capability flags and layout (ADR-0011).
_Avoid_: Gear config, model definition

**Asset Version**:
A numbered, never-changed release of the 3D assets on the assets site, with a manifest listing its models. The app pins one; a Gear Manifest's `asset` names a model in it (ADR-0048).
_Avoid_: Asset release, asset build

**Platter**:
A vinyl Deck Model's turning plate, with its slipmat and record. It drives the Playhead like a jog: touch the record to hold or Scratch it.
_Avoid_: Turntable (for the platter itself), wheel

**Tonearm**:
The arm on a vinyl Deck Model that carries the needle across the record as the Track plays. The player lifts it and makes a Needle Drop.
_Avoid_: Arm, stylus (that's the tip)

**Needle Drop**:
Lowering the Tonearm onto the record to start the Playhead from that point: the outer grooves are the start of the Track, the run-out the end.
_Avoid_: Seek (in player-facing text), drop (that's a Drop)

**Platter Speed**:
A vinyl Deck Model's 33 or 45 RPM setting. 45 plays the Track 1.35 times as fast.
_Avoid_: RPM (on its own), speed

**Brake**:
How long a vinyl Deck Model's Platter takes to stop when the player presses start/stop, set in its Gear Manifest. The start-up time is the same idea the other way.
_Avoid_: Spin-down, stop time

**Effects Section**:
A club Mixer Model's effects: an echo, reverb, flanger or sweep filter, synced to the music's beats and sent from a Channel or the master (ADR-0046, ADR-0049).
_Avoid_: FX unit, Beat FX (except on a model's label)

**Sampler**:
The Sample Pads, played into the master (ADR-0049): a Sampler Model's in the Booth, or, when none is placed, the HUD Sampler beside it with four Sample Pads, the Drum Machine and the MC button.
_Avoid_: Sample bank, FX pads

**Sample Pad**:
A button on the Sampler that plays a one-off sound: on the HUD Sampler an airhorn, a riser, a downlifter or an impact; on a Sampler Model one of its Sampler Kit's 16 sounds. A synced sound (a riser, a sweep, a snare roll) lasts a set number of beats at its Sampler's tempo, and each sound has a moment the game judges.
_Avoid_: Sound effect button, SFX, one-shot (in UI text)

**Sampler Kit**:
The 16 synthesised sounds a Sampler Model's pads play: Drums, FX or Hype (ADR-0056).
_Avoid_: Bank, sound set

**Step Sequencer**:
A Sampler Model's one-bar pattern: 16 steps for each pad, scheduled on the beat of its Sync Source. The Drum Machine's patterns are its presets on the Drums kit. Like the Drum Machine, it doesn't affect Crowd Energy.
_Avoid_: Drum Machine (for a Sampler Model's pattern), loop, arpeggiator

**Touch Strip**:
A Sampler Model's ribbon control: hold a finger on it and the selected pad repeats as a Pad Roll, faster further along the strip; let go and it stops (ADR-0057).
_Avoid_: Ribbon, slider, fader (for the strip)

**Pad Roll**:
A pad repeating on its Sampler Model's beat, in quarter, eighth, sixteenth or thirty-second notes, for as long as the Touch Strip (or its Input Action) is held. Like the Step Sequencer, it doesn't affect Crowd Energy.
_Avoid_: Stutter, repeat, beat repeat

**Sampler Effect**:
A Sampler Model's own tempo-synced effect on its pads, before the master: Echo, Ping Pong or Trans, with a beat length and a depth (ADR-0057). It's apart from the Mixer Model's effects section.
_Avoid_: FX (in prose), Mixer effect (that's the effects section), filter

**Own sample**:
The player's own audio file on a Sampler Model's pad, in place of its Sampler Kit sound. It's decoded and kept on their device, like a Library Track's audio; if the file goes missing, the pad plays its kit sound (ADR-0057).
_Avoid_: Custom sound, upload, user sample

**Sync Source**:
What a Sampler Model's tempo follows: Auto (the playing Deck heard loudest), the Left Deck, the Right Deck, or Free (its last tempo, else 120 BPM). A Deck that stops leaves it carrying on at its last tempo.
_Avoid_: Clock source, master tempo

**Drum Machine**:
The HUD Sampler's one-bar drum pattern, locked to the Beat Grid of the Deck heard loudest, or running free at the last tempo when no Deck is playing. Its patterns are the Step Sequencer's presets on the Drums kit.
_Avoid_: Beat box, sequencer (that's a Sampler Model's Step Sequencer)

**MC button**:
The Sampler's button that makes the hype man shout to the crowd.
_Avoid_: Mic button, hype button

**Curve Control**:
A battle Mixer Model's knob that sets how sharp the crossfader's cut is, from a smooth blend to a cut right at the edge.
_Avoid_: Crossfader shape (in prose), contour

**Channel**:
One Deck's strip on the Mixer: trim, EQ, filter, cue button and channel fader, feeding the crossfader. The left Deck plays through the left Channel and the right Deck through the right.
_Avoid_: Channel (as a word for a Deck), line, strip

## Input

**Input Action**:
A job a keyboard shortcut or MIDI mapping can do in the Booth, such as Play/pause or the crossfader. It works the control on the gear that does that job, so it sends the same engine commands as the 3D control (ADR-0051).
_Avoid_: Command (that's an engine command), binding (that's a MIDI Mapping's entry)

**Deck Focus**:
The Deck that Deck keyboard shortcuts work on. The player moves it with 1 and 2. Sampler shortcuts and MIDI mappings work the Sampler Model on the same side, or the only one placed (ADR-0056).
_Avoid_: Active Deck, selected Deck

**Keyboard Shortcut**:
A key, or a key with Shift or Alt, that works an Input Action. Listed in the keyboard shortcuts overlay (press ?).
_Avoid_: Hotkey, key binding

**MIDI Mapping**:
Which Input Action each control on a MIDI controller works. Saved per controller, by its name.
_Avoid_: MIDI map, controller profile

**Learn Mode**:
On the MIDI mapping screen: the next control moved on the controller is mapped to the Input Action waiting to be learned.
_Avoid_: MIDI learn (as a noun), auto-map

## Playback

**Playhead**:
The one variable-rate reader that plays a Deck's Track. Every control that moves playback (play, cue, tempo, pitch bend, jog, loops) goes through it.
_Avoid_: Player, transport

**Cue Point**:
The position a Deck's cue button sets when paused and returns to when pressed during playback.
_Avoid_: Cue marker

**Hot Cue**:
One of eight stored positions per Deck; triggering it jumps the Playhead there and plays.
_Avoid_: Memory cue, marker

**Loop**:
A section of a Track, from loop-in to loop-out, that plays over and over until the player exits it.
_Avoid_: Repeat

**Sync**:
Matching a Deck's tempo and beat phase to the other Deck's Beat Grid in one press.
_Avoid_: Auto-sync, beat sync

**Beat Jump**:
Moving the Playhead forwards or backwards by a whole number of beats, keeping its place in the bar.
_Avoid_: Skip, seek

**Quantise**:
The Deck setting that snaps loop-in and loop-out to the Beat Grid.
_Avoid_: Snap, quantize (in prose)

**Pitch Bend**:
Briefly speeding up or slowing down a Deck while a control is held, to line up beats.
_Avoid_: Pitch nudge

**Nudge**:
A Pitch Bend made by turning the jog edge, or the jog when Vinyl Mode is off.
_Avoid_: Jog bend

**Scratch**:
Moving the Playhead by hand, forwards or backwards, from the top of the jog in Vinyl Mode or from the platter.
_Avoid_: Scrub

**Vinyl Mode**:
The jog setting in which touching the top of the jog holds the Playhead and moving it scratches.
_Avoid_: Jog mode

**Reverse**:
Playing a Deck's Track backwards. Only Deck Models with a reverse switch have it.
_Avoid_: Rewind, backspin (that's a Scratch)

**Slip**:
The Deck setting in which a silent Playhead keeps running while the player Scratches, loops or plays in Reverse, and the Deck jumps back to it on release, so the mix stays on the beat. Only Deck Models with a slip button have it.
_Avoid_: Slip mode (in prose), censor

**Key Lock**:
Keeps a Track's pitch steady when its tempo changes. It's bypassed while the jog or platter is touched.
_Avoid_: Master tempo (except on a Deck Model's label), time-stretch

## Music

**Track**:
One audio file the player has loaded, identified by its exact contents, so a renamed copy is the same Track and a re-encoded one is not.
_Avoid_: Song, file, tune

**Bundled Track**:
One of the Tracks that ship with the game. Each is an original composition with a known Genre, Key and BPM, which any player can load without supplying files (ADR-0035).
_Avoid_: Demo track, sample track, built-in song

**TrackId**:
A Track's identity: the SHA-256 hash of its file's bytes (ADR-0018). Its analysis and its place in the Library are kept by TrackId.
_Avoid_: Track hash, file id

**Track picker**:
The list that a Deck's LOAD button opens: the Library and the Bundled Tracks, with each one's title, BPM, Key and Genre, to search, sort, edit and load. The player can also choose a new file of their own from it. It credits each Bundled Track.
_Avoid_: Browser, file picker, track list

**Music Folder**:
A folder of the player's own audio files, shown as a tree in the Tracks in this Set panel. Dragging a file onto the left or right half of the Booth loads it onto that Deck, and its L and R buttons do the same. On Chromium the folder is remembered for next time, and the browser asks before the game reads it again. Nothing in it is uploaded.
_Avoid_: File browser, crate, music library

**Library**:
The Tracks the player has loaded before, kept on their device by TrackId with each Track's analysis and their saved Genre, Key, Drop markers and Music Moments, so they load again without being analysed (ADR-0019, ADR-0043).
_Avoid_: Collection, playlist, crate

**Key**:
A Track's musical key, taken from its file tag or set by the player.
_Avoid_: Tonality, harmonic key

**Beat Grid**:
A Track's tempo and the position of its first downbeat, from which every beat is placed at a constant interval. Analysis gives it a confidence; a low one asks the player to check it.
_Avoid_: Grid, beatmap

**Tap Tempo**:
Setting a Deck's BPM by tapping along with at least four beats.
_Avoid_: Tap BPM

**Waveform**:
A Track's loudness and low, mid and high frequency content over time, summarised at several zoom levels plus a whole-Track overview.
_Avoid_: Wave, scope

**Music Moment**:
A point in a Track where the music changes in a way the crowd reacts to: a Breakdown, a Build, a Drop, a Lead In or Bass Back. Each Track has a timeline of them, authored for Bundled Tracks and detected for the player's own Tracks, each on a bar line. The player can add, move, change and remove them in the Track editor, saved in the Library in place of the authored or detected ones; a Drop stays a Drop marker (#221). Only the Lead Deck's timeline counts, and the Mixer can make or break them (ADR-0060). They change how the crowd moves, never Crowd Energy.
_Avoid_: Section, cue, event (for the moment itself), song part

**Breakdown**:
A Music Moment where the kick drops out and the Track thins down. The crowd sways with loose arms, and holds up phones and lighters where its Crowd Behaviour has them. Killing the Lead Deck's low EQ, or filtering out its bass, makes one too.
_Avoid_: Break, bass kill (that's the player's action), quiet part

**Build**:
A Music Moment where the energy rises towards a Drop, often with a snare roll or a riser. The crowd claps above their heads on the beat, faster as a roll quickens, and some crouch, ready to spring up on the Drop.
_Avoid_: Buildup, riser (that's a Sampler sound), rise

**Lead In**:
A Music Moment where a melodic lead or hook comes in over a steady groove. The crowd puts its hands in the air and waves them.
_Avoid_: Melody drop, hook, lead (alone)

**Bass Back**:
A Music Moment where the kick and bass return without a Drop, after a Breakdown in the Track or one the player made with the Mixer. The crowd nods back into its Energy Group.
_Avoid_: Bass return, re-entry, Drop (that's a marked point)

**Cue Mix**:
The blend of cue (pre-listen) and master audio that the player hears in their headphones. Cue comes from the Channels whose cue buttons are on, taken before their faders (ADR-0033).
_Avoid_: Headphone mix, monitor mix

**Split Cue**:
A headphone mode that puts master in one ear and cue in the other.
_Avoid_: Split mode

## Performance

**Set**:
One continuous performance at a Venue, from "Start the night" until the player ends it.
_Avoid_: Session, gig, night, run

**Venue**:
A place the player performs, with its own look, lighting, crowd and room sound.
_Avoid_: Scene, level, stage

**Seasonal Venue**:
A Venue, or a variant of one, that can be picked only between two dates each year in the player's own calendar, such as New Year's Eve, open from 27 December to 1 January. Out of season the menu says when it opens (ADR-0050).
_Avoid_: Event venue, limited-time venue

**Crowd Behaviour**:
How a Venue's crowd moves and what it holds up, from its configuration: how much it jumps, sways and sings along, who holds up phones and lighters, crowd surfers, mixed ages, its Floor Fill and glowing headphones. Crowd Energy decides how lively the crowd is; Crowd Behaviour decides how that looks there (ADR-0049), including how many react to a Music Moment (ADR-0060).
_Avoid_: Crowd type, crowd style

**Floor Fill**:
The share of a Venue's crowd dancing, which rises when a Favoured Genre is on the Lead Deck: the rest stand at the side. The wedding's floor fills with the right tune.
_Avoid_: Dance-floor density

**Dance Loop**:
A clip of one crowd member dancing, a whole number of beats long at the tempo it was recorded at, that loops seamlessly. The crowd plays it sped up or slowed down to the Lead Deck's BPM, from the Dance Clock, each person starting it on a whole beat of their own. Each loop has a half-time version, danced to very fast Tracks, and a double-time version, danced to very slow ones (ADR-0054).
_Avoid_: Animation (for the loop), dance move, emote

**Dance Clock**:
The beat the realistic crowd dances to: it runs at the Lead Deck's tempo and eases on to its Beat Grid, so Dance Loops keep the Track's tempo and their steps land on its beats without anyone snapping to a new pose when the Track changes. With nothing playing on the Lead Deck it keeps a steady 120 BPM pulse (ADR-0054).
_Avoid_: Crowd beat, animation time

**Energy Group**:
The Dance Loops for one band of Crowd Energy: idle sway, nodding and two-stepping, full dancing, or jumping with hands up. People blend from one group to the next as Crowd Energy rises.
_Avoid_: Energy level (that's Crowd Energy), dance tier, intensity

**Dance Style**:
How the realistic crowd dances, picked by the Lead Deck's Genre: the drum and bass skank, house footwork, techno stomping, the wedding conga for disco, or the general club style for every other Genre and for no Genre. Each style has its own Dance Loops in the nodding, dancing and jumping Energy Groups; people move into a new style over a few beats (ADR-0054).
_Avoid_: Genre dance, dance mode, animation set

**Mannequin Crowd**:
The simple crowd of capsule bodies and sphere heads drawn before Phase 8. It is still drawn on the Low Graphics Preset, until the realistic crowd's assets load, and if they fail (ADR-0054).
_Avoid_: Placeholder crowd (in new text), fallback crowd, low-poly crowd

**Stream**:
A Venue with nobody in the room, where the audience is a live chat and a viewer count that follow Crowd Energy (pirate radio). Requests come in the chat.
_Avoid_: Broadcast, online crowd

**Shouted Request**:
A Request made by a named guest who walks up to the Booth and shouts it, in the Venue's own words (the wedding).
_Avoid_: Heckle, booth request

**Pyro**:
Flame jets on the stage, fired when a Drop lands at high Crowd Energy. Part of the Light Show, so the flash limiter covers it.
_Avoid_: Pyrotechnics (in code), fire effect

**Room Effect**:
The Venue's reverb on the master and the crowd on the way to the speakers. The cue, the master bus and recordings never get it.
_Avoid_: FX, venue reverb (as a mixer effect)

**Set Recording**:
A recording of the master during a Set, made in the browser and downloaded by the player with its Tracklist. It's compressed in the browser's own format by default, or lossless WAV. Like the master, it has no Room Effect, cue or crowd.
_Avoid_: Mix, mixtape, capture (for the file)

**Tracklist**:
The Tracks played in a Set Recording, in order, each with the time it took over the master. A Track counts once it's on the Lead Deck.
_Avoid_: Playlist, setlist

**Highlight Clip**:
A short video of the 3D view with the master, kept when a Drop lands at high Crowd Energy: the last few seconds up to just after the Drop. Downloaded from the Set Summary.
_Avoid_: Replay, highlight reel (for one clip), moment

**Photo Mode**:
A way to take a picture of the 3D view: the player freezes the moment, frames the shot by looking around and zooming, hides the HUD and saves it.
_Avoid_: Screenshot mode, camera mode

**Ambience**:
The sound of the Venue itself under the music: room tone, chat at the bar and the clink of glasses, and where a Venue has them, waves, wind, traffic, a hum or the neighbour banging on the wall.
_Avoid_: Background noise, atmos

**Graphics Preset**:
Low, Medium or High: how much the 3D view draws (beams, haze, shadows, crowd density and resolution).
_Avoid_: Quality level, detail setting

**Drop Camera**:
The setting, on by default, that cuts the view away from the Booth for a few seconds when a Drop lands, to the crowd or a cinematic sweep past the Booth, then back to where the player was looking. Any click brings it back early.
_Avoid_: Cinematic mode, replay camera

**Master Volume**:
The player's setting for how loud everything they hear is, applied after the Mixer, the cue and the room's sounds, just before the speakers.
_Avoid_: Master level (that's the Mixer's control), output gain

**Light Show**:
A Venue's lighting as data: its fixtures (moving heads, lasers, strobes, blinders, LED walls and pixel bars) and its program, which the lighting system plays timed from the Beat Grid and scaled by Crowd Energy (ADR-0015, ADR-0036).
_Avoid_: Light rig (for the program), lighting script

**Club Light**:
One of fifty kinds of real club fixture (moving heads, PARs, blinders, strobes, lasers, a mirror ball, CO2 jets and more) that a Venue hangs in its Light Show, as data. The lighting system plays each on the beat, scaled by Crowd Energy, through the flash limits (ADR-0016, ADR-0061).
_Avoid_: Fixture type, lamp

**Laser Show**:
What the player turns on with the Laser Show button or Shift+L while a Set plays: the room's own light, the moving heads, LED walls, strobes and every Club Light but the lasers fade to dark, the haze stays up, and every laser in the Venue fires whatever the Crowd Energy, each at a Laser Angle of its own. It fades back when turned off, and ends with the Set.
_Avoid_: Blackout, laser mode

**Laser Angle**:
Where one laser points in a Laser Show, turned from its normal aim. Every bar the lasers move together to a new scene (fanned, crossed, up at the ceiling, down over the crowd, a zigzag or a spiral), and no two lasers share an angle.
_Avoid_: Laser position

**Lighting Cue**:
A beat, bar, Phrase or Drop that the lighting system fires at the moment it's heard, from the Beat Grid of the Deck the lights follow (ADR-0038).
_Avoid_: Cue (alone, which is pre-listening), trigger, light event

**Phrase**:
Eight bars (32 beats) from the Beat Grid's first downbeat: the unit after which the Light Show changes look.
_Avoid_: Section, block

**Blacklight**:
UV tubes in a Venue's rig, part of its Light Show: on in the wash and on one Phrase in every few, pulsing gently on the beat as the show builds. Its level is a light channel, so the Flash Limiter covers it and every glow it causes (ADR-0058).
_Avoid_: UV light (in code), black light, UV cue (for the fixture)

**UV-Reactive Clothing**:
A Venue's crowd clothing that glows under its Blacklight: whites, pale colours and neon dyes, and any fluorescent colours the Venue adds to what people wear. Dark clothes don't glow (ADR-0058).
_Avoid_: Glow clothes, neon outfits, UV clothes (in UI text)

**Flash Limiter**:
The one output stage every light and full-screen effect passes through, which enforces Reduced-Flash Mode so no Light Show can get around it (ADR-0016).
_Avoid_: Strobe filter, safety filter

**Reduced-Flash Mode**:
A setting that keeps the lights but caps every light source at 3 flashes per second and limits how fast large areas of the screen change brightness (ADR-0016). It's on until the player acknowledges the Photosensitivity Warning.
_Avoid_: Safe mode, epilepsy mode

**Photosensitivity Warning**:
The warning about flashing lights on the "Start the night" screen, shown until the player acknowledges it.
_Avoid_: Seizure warning, epilepsy warning

**Mode**:
The rules a Set is played under: Career, Challenge, Free Play, Daily Challenge or Tutorial.
_Avoid_: Game type

**Career**:
The Mode that earns XP, Unlocks and Reputation, played up the Venue ladder. It's the default.
_Avoid_: Story mode, campaign

**Venue ladder**:
The Career's Venues in order, from a house party to the festival headline. The other Venues follow it in the menu, off the ladder, in the order they unlock. Any Venue that isn't built yet shows as coming soon, with the XP it'll need.
_Avoid_: Venue list, map

**Challenge**:
A Mode where the Set has a goal to reach before a failure condition ends it, such as "keep Crowd Energy at 70 or more for 20 minutes, with no Dead Air" or "three clean Transitions without a Clash". Challenges are data (ADR-0041).
_Avoid_: Mission, quest, level

**Challenge goal**:
What a Challenge asks for: held Crowd Energy, clean Transitions, Requests met, Drops landed, a Combo or a Score. Progress towards it shows during the Set.
_Avoid_: Objective, target

**Failure condition**:
What ends a Challenge early: a Trainwreck, a Clash, Dead Air, missed Requests, running out of time or Crowd Energy falling too low.
_Avoid_: Lose condition

**Free Play**:
The sandbox Mode: no Score, XP or Reputation, but Crowd Energy still runs so the crowd and lights react, and every built Deck Model, Mixer Model and Venue is unlocked.
_Avoid_: Practice, sandbox mode

**Tutorial**:
The Mode that teaches beat matching step by step, with two bundled Tracks: load, play, cue the second Track in the headphones, match the tempo, nudge into phase and blend with EQ and the crossfader. Each step checks the engine and game state before it moves on. It's offered on first launch and from the menu (ADR-0041).
_Avoid_: Onboarding, walkthrough, lesson

**Booth builder**:
The part of the menu where the player picks a Deck Model for each Deck, a Mixer Model and a Venue before a Set. Locked choices say how to unlock them.
_Avoid_: Loadout, gear picker

**Daily Challenge**:
A Challenge that is the same for every player on a given date: the date picks two bundled Tracks and a Challenge goal, and the Set is always in the Club on Normal (ADR-0022, ADR-0042).
_Avoid_: Daily, daily mix

**Daily best**:
The player's best Score in the Daily Challenge for one date, saved in this browser only. There's no global ranking.
_Avoid_: High score, leaderboard

**Genre**:
One of a small fixed list of music styles assigned to a Track, read from its file's tag or chosen by the player for the current Set (ADR-0021).
_Avoid_: Style, vibe, tag

**Request**:
A crowd member asking for a Genre, met when a Track of that Genre becomes the Lead Deck's Track in time. Only Genres in the Tracks loaded for the Set are asked for (ADR-0021, ADR-0039).
_Avoid_: Shout-out, ask

**Favoured Genre**:
A Genre a Venue's crowd rewards: while one is on the Lead Deck, Crowd Energy rises. A Track with no Genre gets no bonus and no penalty. Each Venue lists its own.
_Avoid_: Venue genre, preferred style

**Genre fit**:
How well the Lead Deck's Genre suits the Venue: whether it's one of the Venue's Favoured Genres.
_Avoid_: Vibe match

## Mixing quality

**Transition**:
A period when both Decks are audible on the master.
_Avoid_: Blend (as a term for the period), mix

**Clash**:
Beat drift between the two Decks during a Transition, beyond a small tolerance.
_Avoid_: Drift, off-beat

**Audible Gain**:
How loud a Deck is on the master, as one number per Channel from 0 (silent) upwards: trim × channel fader × crossfader × EQ loudness (ADR-0030).
_Avoid_: Volume, level (for this number)

**Lead Deck**:
The Deck with the highest Audible Gain on the master at a given moment, among the Decks playing a Track (a stopped Deck makes no sound) (ADR-0039).
_Avoid_: Main deck, live deck, playing deck

**Drop**:
A marked point in a Track where the energy jumps after a Build or Breakdown, landing when the Lead Deck plays through it. It's also a Music Moment: the crowd springs up and jumps, but only if the Lead Deck's bass is in when it lands (ADR-0060).
_Avoid_: Peak, hit, climax

**Trainwreck**:
A Clash that lasts past the grace period.
_Avoid_: Bad mix, fail

**Dead Air**:
The master silent for more than 2 seconds during a Set, once the music has started.
_Avoid_: Silence, gap, dead time

**Random Event**:
A surprise during a Set (a power cut, a drink spilled on the Mixer or a stage invader) that lowers Crowd Energy until the player recovers from it with its button. When one happens is drawn from the Set's seed, so a replay has the same ones. Never in the Tutorial (ADR-0050).
_Avoid_: Incident, mishap, disaster

## Progress

**Crowd Energy**:
How lively the crowd is right now, from 0 to 100, existing only during a Set.
_Avoid_: Hype, mood, energy meter (for the value itself)

**Extra**:
An effect, a Sample Pad or the MC button, as the crowd judges it. Good use lifts Crowd Energy: an effect heard for a while and switched off before it wears thin, or a pad or shout that lands on a boundary every 16 beats of the Lead Deck's Beat Grid. Overuse lowers it: an effect left on too long, or pads or shouts too close together (ADR-0049).
_Avoid_: Gimmick, bonus

**Score**:
Points earned during one Set for mixing quality: beat-match accuracy during Transitions, clean Transitions, smooth EQ blends, landed Drops and good use of Extras, multiplied by the Combo and by Crowd Energy.
_Avoid_: Points, rating

**Combo**:
The run of consecutive clean Transitions in a Set. Each one raises the multiplier on the Score; a Trainwreck, or a Transition with a Clash in it, resets it.
_Avoid_: Streak, chain

**Difficulty**:
How tough the crowd is, chosen before a Set: Forgiving (the default), Normal or Tough crowd. It sets the Clash tolerance, the Trainwreck grace period, how fast Crowd Energy falls and how long Requests stay open (ADR-0038).
_Avoid_: Level, mode (that's a Mode)

**Set Summary**:
The screen that shows how a Set went once the player ends it: the Score, best Combo, Trainwrecks, Crowd Energy over the Set, XP earned, any Unlocks, the change in the Venue's Reputation, any Achievements and, in a Challenge, whether it was completed. After a Daily Challenge it shows the Daily best for the date. In Free Play it shows no Score or XP. From it the player plays again or goes back to the menu, the "Start the night" screen.
_Avoid_: Results screen, scoreboard

**XP**:
Career-wide progress earned from Scores at the end of a Set, one point per ten of Score, but not in Free Play. Reaching thresholds gives Unlocks.
_Avoid_: Level, experience

**Unlock**:
A Deck Model, Mixer Model, Venue or Cosmetic the player gets for reaching an XP threshold. Thresholds are data, and an Unlock is never taken away (ADR-0040).
_Avoid_: Reward, prize, level-up

**Cosmetic**:
Something that changes how the Booth or Venue looks, not how the game plays, unlocked at an XP threshold (an Unlock) or by an Achievement. The player wears one per slot, picked on the menu (ADR-0050).
_Avoid_: Skin, item

**Reputation**:
The player's standing with one Venue's crowd, from 0 to 100. It moves at the end of each Set played there, by how well the Set suited the Venue's Priorities, and more for a longer Set. Free Play never changes it.
_Avoid_: Fame, following

**Venue Priorities**:
What one Venue's crowd cares about, as weights in its configuration: a lively crowd, clean Transitions, long Combos, landed Drops, no Trainwrecks, no Dead Air, its favoured Genres and meeting Requests.
_Avoid_: Preferences, crowd tastes

**Achievement**:
A named milestone, such as "First scratch" or "Perfect blend", defined as data with a condition on game events. It unlocks once, with a notification, and is saved with progress.
_Avoid_: Trophy, badge, award

**Progress**:
Everything the player builds up across Sets: XP, Unlocks, Reputation with each Venue and Achievements. It's saved in the browser, so clearing the browser's data resets it (ADR-0020). The Booth is saved beside it, with each Sampler Model's kit, Step Sequencer pattern and Own samples, and restored next Set (ADR-0057).
_Avoid_: Save, profile, career (that's a Mode)

**Progress file**:
A JSON file holding the player's Progress and the `schemaVersion` it was written with, made by Export progress. Importing it in another browser, after the player confirms, replaces the Progress there; a file from an older version is migrated first, and one from a newer version is refused (ADR-0044). From schema 3 it holds the saved Booth too, with the Own samples' names but not their audio (ADR-0057). Settings and the Library aren't in it.
_Avoid_: Save file, backup, profile
