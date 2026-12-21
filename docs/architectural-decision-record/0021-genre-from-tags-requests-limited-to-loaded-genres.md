# Genre from file tags; Requests limited to Genres the player has loaded

A Track's Genre is read from its file tag (ID3/Vorbis) when it's loaded, mapped onto a small fixed list of Genres, and can be changed by the player in the Library. There is no automatic genre detection from the audio. Tracks with no Genre get no Venue bonus and no penalty. Requests are drawn only from Genres in the Tracks the player has loaded for the current Set, so a Request is always possible to meet.

## Considered Options

- **Automatic genre classification from the audio**: rejected as unreliable, and it would likely pull in heavy or copyleft libraries (ADR-0001).
