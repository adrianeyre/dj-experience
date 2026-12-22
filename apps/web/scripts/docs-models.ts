// Writes the docs that list what's in the game, from the game's own data, so
// they can't drift from it: `docs/3d-models.md` and `docs/keyboard-shortcuts.md`.
// `docs-models.test.ts` fails when either is out of date. Run it with
// `pnpm --filter @dj-experience/web docs:pages`; the pictures come from
// `docs:images`.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ACHIEVEMENTS, COSMETIC_SLOT_LABELS, COSMETICS, cosmeticRequirement, cosmeticsUnlockedBy, RANDOM_EVENTS, UNLOCKS, VENUE_LADDER } from '@dj-experience/game';
import { achievementTier, TIER_LABELS } from '../src/app/achievements/achievement-art.ts';
import { GEAR_BUDGETS } from '../src/app/gear/budgets.ts';
import type { GearManifest } from '../src/app/gear/manifest.ts';
import { SHORTCUTS } from '../src/app/input/keyboard.ts';
import { CLUB_LIGHT_KINDS, CLUB_LIGHTS } from '../src/app/lighting/club-lights.ts';
import { VENUE_BLURBS, VENUE_NAMES, type VenueId } from '../src/app/venue/venues.ts';

/** A moment when the Seasonal Venue is open, for its picture. */
export const SEASONAL_DATE = '2026-12-31T21:00:00';

const repo = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const read = <T>(folder: string): T[] =>
  readdirSync(repo(folder))
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(repo(`${folder}/${file}`), 'utf8')) as T);

type Capabilities = Partial<Record<'keyLock' | 'vinylMode' | 'sync' | 'beatJump' | 'quantize' | 'reverse' | 'slip' | 'filter' | 'headphoneCue' | 'effects', boolean>> & {
  hotCues?: number;
  tempoRanges?: (number | 'wide')[];
  platterSpeeds?: number[];
  eqBands?: number;
  pads?: number;
  steps?: number;
};
interface VenueData {
  id: VenueId;
  crowd: { audience?: string };
  genreFit: { favouredGenres: string[] };
  lightShow: { clubLights?: { kind: string }[] };
}

const number = new Intl.NumberFormat('en-GB');
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const table = (head: string[], rows: string[][]) => [`| ${head.join(' | ')} |`, `|${head.map(() => ' --- |').join('')}`, ...rows.map((row) => `| ${row.join(' | ')} |`)].join('\n');
const picture = (path: string, alt: string, width: number) => `<img src="${path}" alt="${alt}" width="${width}">`;

function unlockedAt(id: string): string {
  const xp = UNLOCKS.find((unlock) => unlock.id === id)?.xp ?? 0;
  return xp > 0 ? `${number.format(xp)} XP` : 'From the start';
}

const FEATURES: [keyof Capabilities, string][] = [
  ['keyLock', 'Key Lock'],
  ['vinylMode', 'Vinyl Mode'],
  ['sync', 'Sync'],
  ['beatJump', 'Beat Jump'],
  ['quantize', 'Quantise'],
  ['reverse', 'Reverse'],
  ['slip', 'Slip'],
  ['filter', 'filter'],
  ['headphoneCue', 'headphone cue'],
  ['effects', 'effects section'],
];

function features(model: GearManifest): string {
  const can = model.capabilities as Capabilities;
  const list = FEATURES.filter(([key]) => can[key] === true).map(([, name]) => name);
  if (can.eqBands) list.unshift(`${can.eqBands}-band EQ`);
  if (can.hotCues) list.push(`${can.hotCues} Hot Cues`);
  if (can.platterSpeeds) list.push(`${can.platterSpeeds.join(' and ')} RPM`);
  if (can.tempoRanges) list.push(`tempo ${can.tempoRanges.map((range) => (range === 'wide' ? 'wide' : `±${range}%`)).join(', ')}`);
  if (can.pads) list.push(`${can.pads} Sample Pads`);
  if (can.steps) list.push(`${can.steps}-step Step Sequencer`);
  return sentence(list.join(', '));
}

function gearTable(models: GearManifest[]): string {
  return table(
    ['Model', 'What it has', 'Size', 'Controls', 'Unlocks'],
    models
      .toSorted((a, b) => (UNLOCKS.find((unlock) => unlock.id === a.id)?.xp ?? 0) - (UNLOCKS.find((unlock) => unlock.id === b.id)?.xp ?? 0) || a.name.localeCompare(b.name))
      .map((model) => {
        const [width, height, depth] = model.body.size.map((metres) => Math.round(metres * 1000));
        return [
          `${picture(`images/gear/${model.id}.webp`, model.name, 240)}<br>**${model.name}**`,
          features(model),
          `${width} × ${depth} × ${height} mm`,
          String(model.controls.length),
          unlockedAt(model.id),
        ];
      }),
  );
}

/** The XP that unlocks something, with New Year's Eve, which comes by date, last. */
const xp = (id: string) => (id === 'new-years-eve' ? Number.POSITIVE_INFINITY : (UNLOCKS.find((unlock) => unlock.id === id)?.xp ?? 0));
const achievementName = (id: string) => ACHIEVEMENTS.find((achievement) => achievement.id === id)?.name ?? null;

export function modelsPage(): string {
  const gear = read<GearManifest>('apps/web/src/app/gear/models');
  const decks = gear.filter((model) => model.kind === 'deck');
  const venues = read<VenueData>('apps/web/src/app/venue/venues');
  const hungIn = (kind: string) => venues.filter((venue) => venue.lightShow.clubLights?.some((light) => light.kind === kind)).length;

  return `<!-- Written by apps/web/scripts/docs-models.ts from the game's data. Don't edit it by hand: run \`pnpm --filter @dj-experience/web docs:pages\`. -->

# 3D models

Every 3D model in DJ Experience, with what it does and how to unlock it. Capitalised words are defined in the [glossary](../GLOSSARY.md).

- [Deck Models](#deck-models): ${decks.length}
- [Mixer Models](#mixer-models): ${gear.filter((model) => model.kind === 'mixer').length}
- [Sampler Models](#sampler-models): ${gear.filter((model) => model.kind === 'sampler').length}
- [Venues](#venues): ${venues.length}
- [The crowd](#the-crowd)
- [Club Lights](#club-lights): ${CLUB_LIGHT_KINDS.length}
- [Cosmetics](#cosmetics): ${COSMETICS.length}
- [Random Event props](#random-event-props)
- [Achievement medals](#achievement-medals): ${ACHIEVEMENTS.length}

## How the models are made

- **Gear** is data: a Gear Manifest lists a model's body, controls and features, and the app builds it from shared parts ([ADR-0011](architectural-decision-record/0011-gear-models-as-data-manifests.md), [ADR-0045](architectural-decision-record/0045-production-gear-from-parametric-parts-with-budgets.md)). ${gear.filter((model) => model.asset).map((model) => model.name).join(', ').replace(/, ([^,]*)$/, ' and $1')} are drawn from detailed models made with Blender scripts ([ADR-0047](architectural-decision-record/0047-gear-assets-from-procedural-blender-scripts.md)), and fall back to the shared parts if those can't load.
- **Venues** are data too, each with its own room, light show, crowd and sound ([ADR-0036](architectural-decision-record/0036-venues-as-data-configurations.md)).
- Every design is original. The gear is inspired by real equipment, with its own names and logos ([ADR-0023](architectural-decision-record/0023-inspired-by-gear-designs.md)).

Each piece of gear must stay within a budget, which the browser tests check:

${table(['Style', 'Triangles', 'Draw calls', 'Texture pixels'], Object.entries(GEAR_BUDGETS).map(([style, budget]) => [sentence(style), number.format(budget.triangles), String(budget.drawCalls), number.format(budget.texturePixels)]))}

## Deck Models

Any two go in the Booth, in any combination.

### Digital

${gearTable(decks.filter((model) => model.style === 'digital'))}

### Vinyl

${gearTable(decks.filter((model) => model.style === 'vinyl'))}

## Mixer Models

${gearTable(gear.filter((model) => model.kind === 'mixer'))}

## Sampler Models

One goes in each sampler slot, outside the Decks.

${gearTable(gear.filter((model) => model.kind === 'sampler'))}

## Venues

Free Play opens every Venue, except that the Seasonal Venue opens only in its season.

${table(
  ['Venue', 'What it is', 'Genres it loves', 'Unlocks'],
  venues
    .toSorted((a, b) => xp(a.id) - xp(b.id) || a.id.localeCompare(b.id))
    .map((venue) => [
      `${picture(`images/venues/${venue.id}.webp`, sentence(VENUE_NAMES[venue.id]), 300)}<br>**${sentence(VENUE_NAMES[venue.id])}**`,
      VENUE_BLURBS[venue.id] ?? VENUE_LADDER.find((rung) => rung.id === venue.id)?.blurb ?? '',
      venue.genreFit.favouredGenres.join(', ') || 'Any',
      venue.id === 'new-years-eve' ? '27 December to 1 January' : unlockedAt(venue.id),
    ]),
)}

## The crowd

![People dancing with their hands up in the Club](images/props/crowd.webp)

The crowd is rigged people on one shared skeleton: 16 bodies (12 adults, 2 older people and 2 children) with interchangeable outfits and hair. They dance to the Track's beat from motion-captured moves, and react to how you play ([ADR-0054](architectural-decision-record/0054-crowd-is-rigged-people-playing-baked-dance-animations.md)). On the Low Graphics Preset, and until the people have loaded, simpler mannequins stand in for them.

## Club Lights

![The Arena's light show, seen from the stage](images/props/club-lights.webp)

The ${CLUB_LIGHT_KINDS.length} kinds of fixture that Venues hang, each with its own body, lenses, beams and movement ([ADR-0061](architectural-decision-record/0061-club-lights-are-fifty-fixture-kinds-as-data.md)).

${table(
  ['Fixture', 'Venues with it', 'Fixture', 'Venues with it'],
  Array.from({ length: Math.ceil(CLUB_LIGHT_KINDS.length / 2) }, (_, row) =>
    [CLUB_LIGHT_KINDS[row * 2], CLUB_LIGHT_KINDS[row * 2 + 1]].flatMap((kind) => (kind ? [CLUB_LIGHTS[kind].name, String(hungIn(kind))] : ['', ''])),
  ),
)}

## Cosmetics

Extras for the Booth and the Venue, one in each slot at a time. They change how things look, never how the game plays, and Free Play doesn't unlock them.

| Trim | Tape | Headphones |
| --- | --- | --- |
| ${picture('images/cosmetics/neon-booth-trim.webp', 'Neon Booth trim', 240)} | ${picture('images/cosmetics/crowd-control-tape.webp', 'Crowd control tape', 240)} | ${picture('images/cosmetics/gold-headphones.webp', 'Gold headphones', 240)} |

${table(['Cosmetic', 'Slot', 'What it looks like', 'How to unlock it'], COSMETICS.map((cosmetic) => [`**${cosmetic.name}**`, COSMETIC_SLOT_LABELS[cosmetic.slot], cosmetic.description, cosmeticRequirement(cosmetic, achievementName).replace(/ to unlock$/, '')]))}

## Random Event props

| Stage invader | Drink spilled on the Mixer |
| --- | --- |
| ${picture('images/props/stage-invader.webp', 'The stage invader, arms in the air', 240)} | ${picture('images/props/drink-spill.webp', 'A spilled drink and its cup on the Mixer', 240)} |

${table(['Random Event', 'What happens', 'How to recover'], RANDOM_EVENTS.map((event) => [`**${event.name}**`, event.description, event.recoverLabel]))}

## Achievement medals

Each Achievement has its own 3D medal, in bronze, silver or gold. Achievements for finishing a Set or for your career don't count in Free Play. Some also unlock a Cosmetic.

${table(
  ['Medal', 'Achievement', 'Tier', 'How to earn it', 'Also unlocks'],
  ACHIEVEMENTS.map((achievement) => [
    picture(`../apps/web/public/images/achievements/${achievement.id}-512.webp`, `${achievement.name} medal`, 96),
    `**${achievement.name}**`,
    TIER_LABELS[achievementTier(achievement.id)],
    achievement.description,
    cosmeticsUnlockedBy([achievement.id])
      .map((cosmetic) => cosmetic.name)
      .join(', ') || '–',
  ]),
)}
`;
}

const GROUPS = { Deck: 'The Deck with Deck Focus', Mixer: 'The Mixer', Sampler: 'The Sampler Model on the Deck Focus side', Booth: 'The Booth' } as const;
const key = (text: string) => `<kbd>${text === '|' ? '&#124;' : text.replaceAll('<', '&lt;')}</kbd>`;
const keys = (shortcut: string) => (shortcut === '+' ? key('+') : shortcut.split('+').map(key).join('+'));

export function shortcutsPage(): string {
  return `<!-- Written by apps/web/scripts/docs-models.ts from the game's data. Don't edit it by hand: run \`pnpm --filter @dj-experience/web docs:pages\`. -->

# Keyboard shortcuts

Shortcuts work while a Set is playing. Press ${key('?')} in the game to see them there.

Deck shortcuts work on the Deck with Deck Focus: press ${key('1')} for the Left Deck or ${key('2')} for the Right Deck. A shortcut for a control your gear doesn't have does nothing.

${Object.entries(GROUPS)
  .map(([group, heading]) => `## ${heading}\n\n${table(['Keys', 'What it does'], SHORTCUTS.filter((shortcut) => shortcut.group === group).map((shortcut) => [keys(shortcut.keys), shortcut.description]))}`)
  .join('\n\n')}
`;
}

/** Each page, by its path in the repo. */
export const PAGES: Readonly<Record<string, () => string>> = { 'docs/3d-models.md': modelsPage, 'docs/keyboard-shortcuts.md': shortcutsPage };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [path, page] of Object.entries(PAGES)) {
    writeFileSync(repo(path), page());
    console.log(`  ${path}`);
  }
}
