# Requests and Venue Genre fit in the simulation, with Genres as recorded input

Requests (PRD §6.5) and Venue Genre fit (PRD §6.6) are worked out inside the deterministic simulation (ADR-0014), like the Score (ADR-0038). The simulation can't read tags or Venue files, so the app gives it what it needs as recorded input: every tick carries each Deck's Track's Genre for this Set and the Genres of every Track loaded for the Set (`GameTickInput.genres`), and the Set starts with the Venue's favoured Genres (`favouredGenres`, also a command for when the Venue's configuration arrives after the Set has started). A recorded Set therefore replays to the same Requests and the same Crowd Energy.

A Request is drawn from the seed a random 45 to 90 seconds of music after the last one closed (or after the music starts), only while some Genre is loaded, and only one is open at a time. It asks for a loaded Genre other than the one on the Lead Deck when the Set has one, otherwise the same Genre. It's met when a Track of that Genre becomes the Lead Deck's Track (the Lead Deck changes to it, or the Lead Deck gets a new Track) before the window ends; the window comes from the Difficulty. If the player changes Genres so that no loaded Track has the Request's Genre any more, the Request is withdrawn with no penalty, so every open Request can be met. A missed Request is a fall in Crowd Energy, so the Difficulty's energy decay multiplies it.

Genre fit is a steady rise in Crowd Energy while the Lead Deck, audible on the master, plays a Track of one of the Venue's favoured Genres. A Track with no Genre is never favoured and never penalised.

Genre and Key come from the file's tags, read by the engine as it loads a Track (ID3v2/v1, and Vorbis comments in Ogg Vorbis, Opus and FLAC), or from the bundled Tracks' manifest. The player's changes last for the current Set and are kept by the Track's name on the Deck; saving them in the Library, by TrackId, comes with Phase 5.

The Lead Deck now ignores a Deck with no Track or one that isn't playing. With both faders up and the crossfader in the middle, the two Channels' Audible Gains are level, so one Track playing alone had no Lead Deck: its Genre couldn't meet a Request or fit the Venue, and its Drops didn't land.

## Considered Options

- **Requests and Genre fit worked out in the app from game events**: rejected for the same reason as the Score: they wouldn't replay, and the Daily Challenge needs the same result from the same seed and input.
- **The simulation collecting Genres it has seen on the Decks**: rejected. A Track loaded but not yet played would never be asked for, and a Genre the player has changed away from would still be asked for.
- **Keeping a Request whose Genre is no longer loaded**: rejected, because the player couldn't meet it.
- **Saving Genre and Key changes now, keyed by file name**: rejected. A file name isn't a Track's identity (ADR-0018), and the Library is Phase 5.
