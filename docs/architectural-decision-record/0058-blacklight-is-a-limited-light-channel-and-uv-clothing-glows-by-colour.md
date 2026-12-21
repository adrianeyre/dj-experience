# The Blacklight is a limited light channel, and UV-Reactive Clothing glows by its colour

Phase 8's follow-up #165 asks for crowd clothes that glow under blacklight, turned on per Venue. Nothing in the Light Show was a blacklight, so this needed a UV state for the lights as well as the glow, and the glow had to stay safe: a crowd lighting up together fills a large part of the screen, and a glow on the beat is a flash (ADR-0016).

**Decision:**

- **The Blacklight is part of the Light Show, as one more light channel.** `lightShow.blacklight` is optional: `{ colour, inWash, everyPhrases }`, with defaults of a violet, on in the wash, and no Phrases. The light show program asks for its level like any fixture's: on in the wash (no music, or Crowd Energy below `washBelow`) if `inWash`, and on one Phrase in every `everyPhrases` from the first as the show builds, the tubes warming up and dying away over about two thirds of a second. On a Phrase at full chaos it swells gently on each beat, outside Reduced-Flash Mode only. The channel is a large area in the room-flash group, with the strobes, blinders, crowd flash, screen glare and pyro, so in Reduced-Flash Mode it can't change brightness quickly or add to their flicker. The lighting view reports its limited level (`blacklight`).
- **The crowd reads the limited level, never the program.** Once a frame, before anything draws, the lighting system leaves the blacklight's level after the Flash Limiter, and its colour, in `uvLight` (`lighting/blacklight.ts`). Both crowds read it into one shader uniform, so no glow can be brighter, or flash faster, than the limiter allowed. The haze takes on the blacklight's colour by the same level.
- **UV-Reactive Clothing is optional in the crowd, and glows by colour.** `crowd.uvClothing` is `{ fluorescent }`: colours added to what people wear, which glow fully. Every other clothing colour glows by how light it is (whites and pale fabrics, as optical brighteners do) or how vivid and bright it is (neon dyes); dark and dull colours don't (`uvGlow`). This is worked out once, as the crowd is dressed. A Venue's `uvClothing` needs its `blacklight`, or the configuration is rejected. Without both fields a Venue file reads as before.
- **The glow is light the cloth gives off**, added to the material's emitted light: the cloth's own hue at full strength, nudged towards the blacklight's colour, times its glow and the blacklight's level. On the realistic crowd (ADR-0054) each tint texel's spare alpha in the person texture carries that tint's glow, so the top, bottoms and shoes glow separately at both levels of detail with no new texture or draw call. The Mannequin Crowd's bodies and arms carry it as a per-instance attribute.

## Consequences

- The warehouse (with fluorescent greens, pinks and yellows) and the space station (pale clothes) have a Blacklight and UV-Reactive Clothing. Other Venues are unchanged.
- The bone texture's person slots now give each tint's alpha a meaning (0 for skin and hair). Anything packing tints must pass the glows, or leave them at 0.
- Clothes glow only as much as the limited level allows. In Reduced-Flash Mode the blacklight is steady, and when it comes on or goes off it fades no faster than any large area.
- White shoes glow too, as they would.

## Considered Options

- **A beat pulse computed in the crowd's shader**: rejected. It would light up the whole crowd outside the Flash Limiter, which ADR-0016 forbids.
- **A list of which `clothes` colours glow, set per Venue**: rejected as the only way. Most of it follows from the colour, and a list would have to be kept in step with the palette. Fluorescent colours, which can't be told from their sRGB value, are listed instead.
- **A real-time UV light shining on the crowd**: rejected. A coloured light can't make one shirt glow and the next stay dark, and every real-time light costs every crowd material (PRD §7.3).
