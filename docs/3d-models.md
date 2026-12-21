<!-- Written by apps/web/scripts/docs-models.ts from the game's data. Don't edit it by hand: run `pnpm --filter @dj-experience/web docs:pages`. -->

# 3D models

Every 3D model in DJ Experience, with what it does and how to unlock it. Capitalised words are defined in the [glossary](../GLOSSARY.md).

- [Deck Models](#deck-models): 9
- [Mixer Models](#mixer-models): 2
- [Sampler Models](#sampler-models): 1
- [Venues](#venues): 21
- [The crowd](#the-crowd)
- [Club Lights](#club-lights): 50
- [Cosmetics](#cosmetics): 30
- [Random Event props](#random-event-props)
- [Achievement medals](#achievement-medals): 17

## How the models are made

- **Gear** is data: a Gear Manifest lists a model's body, controls and features, and the app builds it from shared parts ([ADR-0011](architectural-decision-record/0011-gear-models-as-data-manifests.md), [ADR-0045](architectural-decision-record/0045-production-gear-from-parametric-parts-with-budgets.md)). Kova Pulse RX, Kova CX-9 Flagship and Kova SP-16 are drawn from detailed models made with Blender scripts ([ADR-0047](architectural-decision-record/0047-gear-assets-from-procedural-blender-scripts.md)), and fall back to the shared parts if those can't load.
- **Venues** are data too, each with its own room, light show, crowd and sound ([ADR-0036](architectural-decision-record/0036-venues-as-data-configurations.md)).
- Every design is original. The gear is inspired by real equipment, with its own names and logos ([ADR-0023](architectural-decision-record/0023-inspired-by-gear-designs.md)).

Each piece of gear must stay within a budget, which the browser tests check:

| Style | Triangles | Draw calls | Texture pixels |
| --- | --- | --- | --- |
| Digital | 30,000 | 64 | 2,500,000 |
| Vinyl | 16,000 | 48 | 3,500,000 |
| Club | 30,000 | 140 | 2,500,000 |
| Battle | 22,000 | 110 | 2,000,000 |
| Sampler | 32,000 | 140 | 2,500,000 |

## Deck Models

Any two go in the Booth, in any combination.

### Digital

| Model | What it has | Size | Controls | Unlocks |
| --- | --- | --- | --- | --- |
| <img src="images/gear/apex-digital.webp" alt="Kova Apex X1" width="240"><br>**Kova Apex X1** | Key Lock, Vinyl Mode, Sync, Beat Jump, Quantise, Reverse, Slip, 8 Hot Cues, tempo ±6%, ±10%, ±16%, wide | 330 × 450 × 75 mm | 28 | From the start |
| <img src="images/gear/club-digital.webp" alt="Kova Nexa 3" width="240"><br>**Kova Nexa 3** | Key Lock, Vinyl Mode, Sync, Beat Jump, Quantise, Reverse, Slip, 8 Hot Cues, tempo ±6%, ±10%, ±16%, wide | 310 × 400 × 65 mm | 28 | From the start |
| <img src="images/gear/compact-digital.webp" alt="Kova Pulse RX" width="240"><br>**Kova Pulse RX** | Key Lock, Vinyl Mode, Sync, Beat Jump, Quantise, Reverse, Slip, 8 Hot Cues, tempo ±6%, ±10%, ±16%, wide | 310 × 400 × 65 mm | 28 | From the start |
| <img src="images/gear/neon-digital.webp" alt="Kova Strata 7 Neon" width="240"><br>**Kova Strata 7 Neon** | Key Lock, Vinyl Mode, Sync, Beat Jump, Quantise, Reverse, 4 Hot Cues, tempo ±6%, ±10%, ±16% | 310 × 400 × 65 mm | 23 | From the start |
| <img src="images/gear/flagship-digital.webp" alt="Kova CX-9 Flagship" width="240"><br>**Kova CX-9 Flagship** | Key Lock, Vinyl Mode, Sync, Beat Jump, Quantise, Reverse, Slip, 8 Hot Cues, tempo ±6%, ±10%, ±16%, wide | 330 × 450 × 75 mm | 28 | 6,000 XP |

### Vinyl

| Model | What it has | Size | Controls | Unlocks |
| --- | --- | --- | --- | --- |
| <img src="images/gear/vintage-turntable.webp" alt="Kova BD-7 Belt Drive" width="240"><br>**Kova BD-7 Belt Drive** | 33 and 45 RPM, tempo ±8% | 453 × 353 × 62 mm | 8 | From the start |
| <img src="images/gear/studio-turntable.webp" alt="Kova DD-15 Studio" width="240"><br>**Kova DD-15 Studio** | 33 and 45 RPM, tempo ±8%, ±16%, ±50% | 453 × 353 × 62 mm | 8 | From the start |
| <img src="images/gear/vinyl-turntable.webp" alt="Kova DD-12 Direct Drive" width="240"><br>**Kova DD-12 Direct Drive** | 33 and 45 RPM, tempo ±8%, ±16% | 453 × 353 × 62 mm | 8 | 1,000 XP |
| <img src="images/gear/battle-turntable.webp" alt="Kova BX-3 Battle" width="240"><br>**Kova BX-3 Battle** | Reverse, 33 and 45 RPM, tempo ±10%, ±16%, ±50% | 450 × 355 × 65 mm | 10 | 3,000 XP |

## Mixer Models

| Model | What it has | Size | Controls | Unlocks |
| --- | --- | --- | --- | --- |
| <img src="images/gear/club-mixer.webp" alt="Kova MX-4 Club" width="240"><br>**Kova MX-4 Club** | 4-band EQ, filter, headphone cue, effects section | 333 × 420 × 95 mm | 32 | From the start |
| <img src="images/gear/battle-mixer.webp" alt="Kova SX-2 Battle" width="240"><br>**Kova SX-2 Battle** | 3-band EQ, filter, headphone cue | 270 × 420 × 95 mm | 19 | 2,500 XP |

## Sampler Models

One goes in each sampler slot, outside the Decks.

| Model | What it has | Size | Controls | Unlocks |
| --- | --- | --- | --- | --- |
| <img src="images/gear/step-sampler.webp" alt="Kova SP-16" width="240"><br>**Kova SP-16** | 16 Sample Pads, 16-step Step Sequencer | 400 × 395 × 90 mm | 41 | 4,500 XP |

## Venues

Free Play opens every Venue, except that the Seasonal Venue opens only in its season.

| Venue | What it is | Genres it loves | Unlocks |
| --- | --- | --- | --- |
| <img src="images/venues/club.webp" alt="The Club" width="300"><br>**The Club** | A classic dance club: moving heads, lasers and a crowd that wants to dance. | House, Tech House, Techno | From the start |
| <img src="images/venues/house-party.webp" alt="The House Party" width="300"><br>**The House Party** | A student flat, fairy lights and a neighbour banging on the wall. | Hip-Hop, UK Garage, Drum & Bass | From the start |
| <img src="images/venues/pirate-radio.webp" alt="The Pirate Radio stream" width="300"><br>**The Pirate Radio stream** | Just you, a webcam and the chat. A relaxed place to practise. | Any | From the start |
| <img src="images/venues/jazz-cellar.webp" alt="The Jazz Cellar" width="300"><br>**The Jazz Cellar** | A vaulted brick basement: candlelit tables, a velvet curtain and a crowd that sways. | Downtempo, Hip-Hop, Disco | 1,200 XP |
| <img src="images/venues/beach-bar.webp" alt="The Beach Bar" width="300"><br>**The Beach Bar** | A sunset terrace: golden light, string lights and a chilled crowd. | Downtempo, Disco, House | 1,500 XP |
| <img src="images/venues/silent-disco.webp" alt="The Silent Disco" width="300"><br>**The Silent Disco** | Everyone in glowing headphones, singing along to what only they can hear. | Disco, House, UK Garage | 2,000 XP |
| <img src="images/venues/roller-disco.webp" alt="The Roller Disco" width="300"><br>**The Roller Disco** | A neon-ringed rink under mirror balls, skaters circling the floor. | Disco, House, Hip-Hop | 2,200 XP |
| <img src="images/venues/river-boat.webp" alt="The River Boat" width="300"><br>**The River Boat** | The top deck of a party boat on the river at night, the bridges lit up as it passes. | House, UK Garage, Disco | 2,800 XP |
| <img src="images/venues/wedding.webp" alt="The Wedding" width="300"><br>**The Wedding** | Mixed ages, shouted Requests, and a dance floor that fills with the right tune. | Disco, House, Hip-Hop | 3,500 XP |
| <img src="images/venues/casino-lounge.webp" alt="The Casino Lounge" width="300"><br>**The Casino Lounge** | Chandeliers, card tables and slot machines glowing gold and red. | Disco, House, Hip-Hop | 3,800 XP |
| <img src="images/venues/warehouse.webp" alt="The Warehouse" width="300"><br>**The Warehouse** | Dark, strobes, smoke, and a packed, sweaty crowd. | Techno, Tech House, Breakbeat | 4,000 XP |
| <img src="images/venues/car-park.webp" alt="The Multi-Storey Car Park" width="300"><br>**The Multi-Storey Car Park** | A rave on a bare concrete deck under sodium lights, the bass ringing off the pillars. | Drum & Bass, Breakbeat, Techno | 4,200 XP |
| <img src="images/venues/rooftop.webp" alt="The Rooftop" width="300"><br>**The Rooftop** | A city skyline at night and a small, stylish crowd. | Tech House, UK Garage, Disco | 5,000 XP |
| <img src="images/venues/forest-rave.webp" alt="The Forest Rave" width="300"><br>**The Forest Rave** | A clearing in the woods strung with fairy lights, glowing mushrooms under UV. | Drum & Bass, Breakbeat, Trance | 5,500 XP |
| <img src="images/venues/aquarium.webp" alt="The Aquarium" width="300"><br>**The Aquarium** | A glass tunnel under the sea: sharks, jellyfish and blue light all round. | Downtempo, Trance, House | 7,000 XP |
| <img src="images/venues/ski-lodge.webp" alt="The Ski Lodge" width="300"><br>**The Ski Lodge** | Après-ski in a timber lodge, a roaring fire and the moonlit peaks through the glass. | House, Tech House, Trance | 8,000 XP |
| <img src="images/venues/desert-rave.webp" alt="The Desert Rave" width="300"><br>**The Desert Rave** | Out on the dunes under a sky full of stars, searchlights sweeping the night. | Trance, Techno, Downtempo | 10,000 XP |
| <img src="images/venues/festival.webp" alt="The Festival main stage" width="300"><br>**The Festival main stage** | The headline slot on the festival’s main stage. | Trance, Drum & Bass, House | 12,000 XP |
| <img src="images/venues/space-station.webp" alt="The Space Station" width="300"><br>**The Space Station** | A club in orbit, with the planet turning below. | Trance, Techno, Drum & Bass | 16,000 XP |
| <img src="images/venues/arena.webp" alt="The Arena" width="300"><br>**The Arena** | A huge crowd, giant LED screens and pyrotechnics. | Trance, House, Drum & Bass | 20,000 XP |
| <img src="images/venues/new-years-eve.webp" alt="The New Year's Eve party" width="300"><br>**The New Year's Eve party** | The Club dressed for the countdown: gold balloons, streamers and the biggest night of the year. | House, Disco, Drum & Bass | 27 December to 1 January |

## The crowd

![People dancing with their hands up in the Club](images/props/crowd.webp)

The crowd is rigged people on one shared skeleton: 16 bodies (12 adults, 2 older people and 2 children) with interchangeable outfits and hair. They dance to the Track's beat from motion-captured moves, and react to how you play ([ADR-0054](architectural-decision-record/0054-crowd-is-rigged-people-playing-baked-dance-animations.md)). On the Low Graphics Preset, and until the people have loaded, simpler mannequins stand in for them.

## Club Lights

![The Arena's light show, seen from the stage](images/props/club-lights.webp)

The 50 kinds of fixture that Venues hang, each with its own body, lenses, beams and movement ([ADR-0061](architectural-decision-record/0061-club-lights-are-fifty-fixture-kinds-as-data.md)).

| Fixture | Venues with it | Fixture | Venues with it |
| --- | --- | --- | --- |
| Beam moving head | 4 | Gobo spot moving head | 3 |
| LED wash moving head | 11 | Hybrid beam-spot-wash head | 4 |
| Sharpy beam | 4 | Mini beam head | 4 |
| LED beam bar | 3 | Spider effect | 2 |
| Kinetic LED ball | 3 | Kinetic LED bar | 1 |
| Mirror scanner | 3 | Barrel scanner | 2 |
| PAR can | 5 | LED PAR | 12 |
| Fresnel | 5 | Profile spot | 3 |
| Rotating gobo projector | 5 | Cyc light | 4 |
| LED batten | 7 | Pixel tube | 7 |
| LED video panel | 3 | Honeycomb hex panel | 4 |
| LED ring | 2 | Matrix blinder | 4 |
| Two-lite blinder | 3 | Four-lite blinder | 4 |
| Eight-lite blinder (Molefay) | 3 | Xenon strobe | 2 |
| RGB LED strobe | 4 | Pixel strobe bar | 4 |
| RGB laser | 5 | Green laser | 4 |
| Fan laser | 5 | Laser curtain | 4 |
| Laser burst | 5 | Mirror ball | 8 |
| Pin spot | 8 | Derby | 2 |
| Moonflower | 6 | LED flower effect | 4 |
| Water effect | 3 | Flame effect light | 4 |
| Rotating beacon | 5 | UV cannon | 4 |
| UV LED bar | 5 | Follow spot | 4 |
| ACL bar | 5 | Skytracker searchlight | 4 |
| CO2 jet | 4 | Cold spark fountain | 4 |

## Cosmetics

Extras for the Booth and the Venue, one in each slot at a time. They change how things look, never how the game plays, and Free Play doesn't unlock them.

| Trim | Tape | Headphones |
| --- | --- | --- |
| <img src="images/cosmetics/neon-booth-trim.webp" alt="Neon Booth trim" width="240"> | <img src="images/cosmetics/crowd-control-tape.webp" alt="Crowd control tape" width="240"> | <img src="images/cosmetics/gold-headphones.webp" alt="Gold headphones" width="240"> |

| Cosmetic | Slot | What it looks like | How to unlock it |
| --- | --- | --- | --- |
| **Neon Booth trim** | Booth front | A pink neon strip along the front of the Booth. | Reach 250 XP |
| **Gold headphones** | Headphones | A pair of gold headphones on the table beside the Mixer. | Reach 1,500 XP |
| **Laser green trim** | Booth front | A laser-green strip along the front of the Booth. | Reach 1,750 XP |
| **Chrome headphones** | Headphones | A pair of mirror-chrome headphones beside the Mixer. | Reach 2,000 XP |
| **Ice blue trim** | Booth front | A cold blue strip along the front of the Booth. | Reach 2,250 XP |
| **Sunset trim** | Booth front | A warm orange strip along the front of the Booth, for the Beach Bar's golden hour. | Reach 2,750 XP |
| **Crowd control tape** | Booth front | Blue and white barrier tape along the front of the Booth. | Reach 3,250 XP |
| **White headphones** | Headphones | A pair of matte white headphones beside the Mixer. | Reach 3,750 XP |
| **Candy stripe tape** | Booth front | Pink and white stripes along the front of the Booth. | Reach 4,250 XP |
| **Tropical tape** | Booth front | Teal and coral stripes along the front of the Booth. | Reach 5,500 XP |
| **Olive headphones** | Headphones | A pair of olive green headphones beside the Mixer. | Reach 6,500 XP |
| **Gold rain** | On a Drop | Gold and silver confetti over the crowd every time a Drop lands. | Reach 7,000 XP |
| **Mirror-ball Booth** | Over the Booth | A mirror ball turning over the Booth. | Reach 8,000 XP |
| **Gold mirror ball** | Over the Booth | A gold mirror ball turning over the Booth. | Reach 9,000 XP |
| **Rose mirror ball** | Over the Booth | A rose-tinted mirror ball turning over the Booth. | Reach 10,000 XP |
| **Ice storm** | On a Drop | Blue and white confetti over the crowd every time a Drop lands. | Reach 11,000 XP |
| **Monochrome confetti** | On a Drop | Black and white confetti over the crowd every time a Drop lands. | Reach 14,000 XP |
| **Confetti cannons** | On a Drop | Confetti over the crowd every time a Drop lands. | Earn the “Hands in the air” Achievement |
| **Hazard tape** | Booth front | Yellow and black tape along the front of the Booth, for a DJ who keeps calm. | Earn the “Keep calm” Achievement |
| **Ultraviolet trim** | Booth front | A deep violet strip along the front of the Booth. | Earn the “Clean sheet” Achievement |
| **Gold trim** | Booth front | A gold strip along the front of the Booth, for a big night. | Earn the “Big night” Achievement |
| **Red alert trim** | Booth front | A red strip along the front of the Booth, for a DJ who's seen a Trainwreck. | Earn the “Trainspotter” Achievement |
| **Chequered flag tape** | Booth front | Black and white stripes along the front of the Booth, for a DJ on a roll. | Earn the “On a roll” Achievement |
| **Neon pink headphones** | Headphones | A pair of hot pink headphones beside the Mixer. | Earn the “First scratch” Achievement |
| **Electric blue headphones** | Headphones | A pair of electric blue headphones beside the Mixer. | Earn the “Perfect blend” Achievement |
| **Rose gold headphones** | Headphones | A pair of rose gold headphones beside the Mixer, for a DJ who maxed out the Combo. | Earn the “Maxed out” Achievement |
| **Blacklight mirror ball** | Over the Booth | A violet mirror ball turning over the Booth. | Earn the “Marathon” Achievement |
| **Emerald mirror ball** | Over the Booth | A green mirror ball turning over the Booth, for a local favourite. | Earn the “Local favourite” Achievement |
| **Heartbreaker confetti** | On a Drop | Red and pink confetti over the crowd every time a Drop lands. | Earn the “Crowd pleaser” Achievement |
| **Laser confetti** | On a Drop | Green, cyan and magenta confetti over the crowd every time a Drop lands. | Earn the “Full house” Achievement |

## Random Event props

| Stage invader | Drink spilled on the Mixer |
| --- | --- |
| <img src="images/props/stage-invader.webp" alt="The stage invader, arms in the air" width="240"> | <img src="images/props/drink-spill.webp" alt="A spilled drink and its cup on the Mixer" width="240"> |

| Random Event | What happens | How to recover |
| --- | --- | --- |
| **Power cut** | The power has gone: the speakers and the lights are off. The Decks keep playing, so reset the breaker and you come back in time. | Reset the breaker |
| **Drink spilled on the Mixer** | Someone has spilled a drink on the Mixer, and that Channel is crackling. Wipe it dry before the crowd notices. | Wipe the Mixer |
| **Stage invader** | Someone from the crowd has climbed into the Booth and is dancing beside you. Call security to walk them off. | Call security |

## Achievement medals

Each Achievement has its own 3D medal, in bronze, silver or gold. Achievements for finishing a Set or for your career don't count in Free Play. Some also unlock a Cosmetic.

| Medal | Achievement | Tier | How to earn it | Also unlocks |
| --- | --- | --- | --- | --- |
| <img src="../apps/web/public/images/achievements/first-scratch-512.webp" alt="First scratch medal" width="96"> | **First scratch** | Bronze | Scratch a Track from the top of the jog in Vinyl Mode. | Neon pink headphones |
| <img src="../apps/web/public/images/achievements/first-transition-512.webp" alt="Into the mix medal" width="96"> | **Into the mix** | Bronze | Finish your first clean Transition. | – |
| <img src="../apps/web/public/images/achievements/perfect-blend-512.webp" alt="Perfect blend medal" width="96"> | **Perfect blend** | Silver | Finish a clean Transition that is also a smooth EQ blend. | Electric blue headphones |
| <img src="../apps/web/public/images/achievements/hands-in-the-air-512.webp" alt="Hands in the air medal" width="96"> | **Hands in the air** | Bronze | Land a Drop with the crowd at high Crowd Energy. | Confetti cannons |
| <img src="../apps/web/public/images/achievements/full-house-512.webp" alt="Full house medal" width="96"> | **Full house** | Silver | Take Crowd Energy all the way to 100. | Laser confetti |
| <img src="../apps/web/public/images/achievements/cleared-the-floor-512.webp" alt="Cleared the floor medal" width="96"> | **Cleared the floor** | Bronze | Let Crowd Energy fall all the way to 0. It happens. | – |
| <img src="../apps/web/public/images/achievements/on-a-roll-512.webp" alt="On a roll medal" width="96"> | **On a roll** | Silver | Build a Combo of 3 clean Transitions in a row. | Chequered flag tape |
| <img src="../apps/web/public/images/achievements/maxed-out-512.webp" alt="Maxed out medal" width="96"> | **Maxed out** | Gold | Build a Combo of 6, the biggest Combo multiplier. | Rose gold headphones |
| <img src="../apps/web/public/images/achievements/crowd-pleaser-512.webp" alt="Crowd pleaser medal" width="96"> | **Crowd pleaser** | Silver | Meet 3 Requests in one Set. | Heartbreaker confetti |
| <img src="../apps/web/public/images/achievements/trainspotter-512.webp" alt="Trainspotter medal" width="96"> | **Trainspotter** | Bronze | Survive your first Trainwreck. | Red alert trim |
| <img src="../apps/web/public/images/achievements/keep-calm-512.webp" alt="Keep calm medal" width="96"> | **Keep calm** | Silver | Recover from a power cut, a spilled drink or a stage invader. | Hazard tape |
| <img src="../apps/web/public/images/achievements/clean-sheet-512.webp" alt="Clean sheet medal" width="96"> | **Clean sheet** | Gold | Play a Set of 10 minutes or more with 3 clean Transitions and no Trainwrecks. | Ultraviolet trim |
| <img src="../apps/web/public/images/achievements/big-night-512.webp" alt="Big night medal" width="96"> | **Big night** | Gold | Score 10,000 or more in one Set. | Gold trim |
| <img src="../apps/web/public/images/achievements/marathon-512.webp" alt="Marathon medal" width="96"> | **Marathon** | Gold | Play a Set of an hour or more. | Blacklight mirror ball |
| <img src="../apps/web/public/images/achievements/regular-512.webp" alt="Regular medal" width="96"> | **Regular** | Silver | Play 10 Sets. | – |
| <img src="../apps/web/public/images/achievements/rising-star-512.webp" alt="Rising star medal" width="96"> | **Rising star** | Gold | Earn 1,000 XP. | – |
| <img src="../apps/web/public/images/achievements/local-favourite-512.webp" alt="Local favourite medal" width="96"> | **Local favourite** | Gold | Reach a Reputation of 50 with any Venue. | Emerald mirror ball |
