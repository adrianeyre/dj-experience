/**
 * The fixed list of Genres (PRD §5, ADR-0021). A Track's Genre comes from its
 * file tag, mapped onto this list, or from the bundled Tracks' manifest, and
 * the player can change it for the current Set. Venue Genre fit and Requests
 * are worked out against these names.
 */
export const GENRES = ['House', 'Tech House', 'Techno', 'Trance', 'Drum & Bass', 'Breakbeat', 'UK Garage', 'Disco', 'Hip-Hop', 'Downtempo'] as const;

export type Genre = (typeof GENRES)[number];

export function isGenre(value: unknown): value is Genre {
  return typeof value === 'string' && (GENRES as readonly string[]).includes(value);
}

/**
 * Tag text that names a Genre, after `simplify`. Matched whole first; then the
 * keyword rules below, in order, so "tech house" is Tech House, not House.
 */
const EXACT: Record<string, Genre> = {
  'house': 'House',
  'tech house': 'Tech House',
  'techhouse': 'Tech House',
  'techno': 'Techno',
  'trance': 'Trance',
  'drum & bass': 'Drum & Bass',
  'drum and bass': 'Drum & Bass',
  'drum n bass': 'Drum & Bass',
  "drum 'n' bass": 'Drum & Bass',
  'dnb': 'Drum & Bass',
  'd&b': 'Drum & Bass',
  'd & b': 'Drum & Bass',
  'jungle': 'Drum & Bass',
  'breakbeat': 'Breakbeat',
  'breaks': 'Breakbeat',
  'big beat': 'Breakbeat',
  'nu breakz': 'Breakbeat',
  'uk garage': 'UK Garage',
  'ukg': 'UK Garage',
  'garage': 'UK Garage',
  '2 step': 'UK Garage',
  '2step': 'UK Garage',
  'speed garage': 'UK Garage',
  'disco': 'Disco',
  'hip hop': 'Hip-Hop',
  'hiphop': 'Hip-Hop',
  'rap': 'Hip-Hop',
  'gangsta': 'Hip-Hop',
  'g funk': 'Hip-Hop',
  'downtempo': 'Downtempo',
  'chillout': 'Downtempo',
  'chill out': 'Downtempo',
  'chill': 'Downtempo',
  'trip hop': 'Downtempo',
  'lounge': 'Downtempo',
};

/** Keyword rules for everything else, most specific first. A tag naming rock, metal or punk never maps (garage rock is not UK Garage). */
const RULES: readonly [RegExp, Genre][] = [
  [/\btech ?house\b/, 'Tech House'],
  [/\btechno\b|\bminimal\b/, 'Techno'],
  [/\btrance\b|\bpsytrance\b|\bpsy\b|\bgoa\b/, 'Trance'],
  [/\bdrum (?:&|and|n|'n') bass\b|\bjungle\b|\bliquid funk\b|\bneurofunk\b/, 'Drum & Bass'],
  [/\bbreakbeat\b|\bbreaks\b/, 'Breakbeat'],
  [/\bgarage\b|\b2 ?step\b/, 'UK Garage'],
  [/\bdisco\b/, 'Disco'],
  [/\bhip hop\b|\bhiphop\b|\brap\b/, 'Hip-Hop'],
  [/\bdowntempo\b|\bchill ?out\b|\btrip hop\b|\blounge\b/, 'Downtempo'],
  [/\bhouse\b/, 'House'],
];

const NEVER = /\b(?:rock|metal|punk)\b/;

/** Lower case, hyphens and underscores as spaces, runs of spaces as one. */
function simplify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[-_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapOne(text: string): Genre | null {
  const simple = simplify(text);
  if (simple === '' || NEVER.test(simple)) return null;
  const exact = EXACT[simple];
  if (exact) return exact;
  for (const [pattern, genre] of RULES) if (pattern.test(simple)) return genre;
  return null;
}

/**
 * Maps a Genre tag onto the fixed list (ADR-0021): "Deep House" is House,
 * "Jungle" is Drum & Bass, "Chillout" is Downtempo. A tag with several values
 * (`Electronic; Deep House`, `Hip-Hop/Rap`) gives the first value that maps.
 * A missing tag, or one that names no Genre on the list (Rock, Pop,
 * Electronic), gives null: no Genre, so no Venue bonus and no penalty.
 */
export function genreFromTag(tag: string | null | undefined): Genre | null {
  if (!tag) return null;
  const whole = mapOne(tag);
  if (whole) return whole;
  for (const part of tag.split(/[;,/|]/)) {
    const genre = mapOne(part);
    if (genre) return genre;
  }
  return null;
}

/** Each Genre once, in the list's order: how a set of Genres is kept so the same Genres always draw the same way. */
export function uniqueGenres(genres: Iterable<Genre | null | undefined>): Genre[] {
  const present = new Set<Genre>();
  for (const genre of genres) if (isGenre(genre)) present.add(genre);
  return GENRES.filter((genre) => present.has(genre));
}
