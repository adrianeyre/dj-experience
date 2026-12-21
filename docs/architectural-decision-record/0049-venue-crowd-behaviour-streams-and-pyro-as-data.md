# Venue crowd behaviour, Streams, shouted Requests and pyro are configuration, not code

ADR-0036 made each Venue one JSON configuration. Phase 6 adds ten more (#95, #106, #107), and the PRD asks for each to behave differently (§6.4, §7.1): a festival crowd jumps, sings along, surfs and holds up phones and lighters; a warehouse sways; a wedding has mixed ages, a dance floor that fills with the right tune, and shouted Requests; a silent disco wears glowing headphones; pirate radio has no crowd at all, only a webcam and a chat; the arena fires pyrotechnics. We extended the configuration so every one of these is data the existing code plays, rather than a component per Venue.

What the format gained, every field optional so the Club's file is unchanged:

- **`crowd.behaviour`**: how much the crowd jumps, sways, nods and raises its hands; the share holding up phones and lighters; how many surf the crowd at full energy; how much it sings along; the share of children and older guests; a **Floor Fill** (the share dancing without and with a Favoured Genre on the Lead Deck, the rest standing at the side); and headphone colours. Crowd Energy still decides how lively a crowd is (PRD §6.4). The behaviour decides how that looks and sounds there. The maths is pure (`crowd-pose.ts`) and the defaults are the Club's crowd, so its poses didn't change.
- **`crowd.audience`**: `room`, or `stream` for a **Stream**. A Stream draws no crowd. Its audience is a chat in the HUD, with a viewer count that follows Crowd Energy, reacting to the same game events the crowd does. The simulation doesn't know the difference: Crowd Energy, Requests and Score work the same.
- **`requests`**: whether Requests are **Shouted Requests** (a named guest walks up to the Booth and shouts, louder and longer, in the Venue's own words) and the words and guests to use.
- **`lightShow.pyro`** and **`program.pyro`**: flame jets fired when a Drop lands at high Crowd Energy. Pyro channels are large-area channels in the same flash group as the strobes and blinders, so the flash limiter (ADR-0016) covers them like any light.
- **`audio.ambience`**: waves, wind, traffic, a hum and the neighbour banging on the wall, alongside room tone, chatter and glasses. All are synthesised (ADR-0001).
- **`parts[].shape`**: `cylinder` and `sphere` as well as boxes, stretched to the part's size. Domes, columns, palm trees, planets and the sun need them. They're baked and merged into the one environment mesh like boxes.

The Venues off the Career's Venue ladder unlock with XP like the rest. The house party, where the Career starts (PRD §8.1), opens from the start now that it's built, and so does pirate radio, the practice Venue. The Club stays open as the Tutorial's and Daily Challenge's Venue.

## Consequences

- A new Venue that only recombines these is still a new JSON file plus a line in `venues.ts`.
- A behaviour that the format can't express needs a change to the format, its parser and its tests, not a one-off component.
- Re-entering a Venue loaded earlier now re-applies its sound, its Venue Priorities and its Favoured Genres. Before, only the first load applied them, which didn't matter while there was one Venue.
- The sky colour and fog are now attached to the scene. As children of the Venue's group they had attached to the group, so no Venue had its background or fog. The Club's near-black colour hid this until the beach bar's sunset.
- The Venues are still placeholder geometry with baked vertex lighting. The asset pipeline (ADR-0047, ADR-0048) covers gear only. Venue models and lightmaps from it are later work.

## Considered Options

- **A React component per Venue for its special behaviour** (a `WeddingCrowd`, a `StreamRoom`): rejected because of ADR-0036's reasons. Behaviour couldn't be validated or reused, and the crowd's maths would split into copies.
- **Crowd behaviour as a few named presets** (`"style": "festival"`): rejected because the Venues mix traits (the arena surfs and sings like the festival but holds more phones). Separate numbers cost no more to read.
- **Pirate radio as a room with a tiny crowd**: rejected because the PRD says "just you, a webcam and chat". A crowd of three would be the wrong game.
