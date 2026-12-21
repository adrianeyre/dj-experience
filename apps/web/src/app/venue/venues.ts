/**
 * The Venues there are, without loading any of them: the app shell can name
 * a Venue on its loading screen, and the menu can list them, without pulling
 * in Three.js or any Venue's configuration.
 */

/** Every Venue, each loaded on demand as its own chunk. */
export const VENUES = {
  club: () => import('./venues/club.json').then((module) => module.default as unknown),
  'house-party': () => import('./venues/house-party.json').then((module) => module.default as unknown),
  warehouse: () => import('./venues/warehouse.json').then((module) => module.default as unknown),
  festival: () => import('./venues/festival.json').then((module) => module.default as unknown),
  'beach-bar': () => import('./venues/beach-bar.json').then((module) => module.default as unknown),
  rooftop: () => import('./venues/rooftop.json').then((module) => module.default as unknown),
  arena: () => import('./venues/arena.json').then((module) => module.default as unknown),
  wedding: () => import('./venues/wedding.json').then((module) => module.default as unknown),
  'pirate-radio': () => import('./venues/pirate-radio.json').then((module) => module.default as unknown),
  'silent-disco': () => import('./venues/silent-disco.json').then((module) => module.default as unknown),
  'space-station': () => import('./venues/space-station.json').then((module) => module.default as unknown),
  'jazz-cellar': () => import('./venues/jazz-cellar.json').then((module) => module.default as unknown),
  'roller-disco': () => import('./venues/roller-disco.json').then((module) => module.default as unknown),
  'river-boat': () => import('./venues/river-boat.json').then((module) => module.default as unknown),
  'casino-lounge': () => import('./venues/casino-lounge.json').then((module) => module.default as unknown),
  'car-park': () => import('./venues/car-park.json').then((module) => module.default as unknown),
  'forest-rave': () => import('./venues/forest-rave.json').then((module) => module.default as unknown),
  'aquarium': () => import('./venues/aquarium.json').then((module) => module.default as unknown),
  'ski-lodge': () => import('./venues/ski-lodge.json').then((module) => module.default as unknown),
  'desert-rave': () => import('./venues/desert-rave.json').then((module) => module.default as unknown),
  /** A Seasonal Venue (#119): open only in its season, in `SEASONAL_VENUES`. */
  'new-years-eve': () => import('./venues/new-years-eve.json').then((module) => module.default as unknown),
} as const;

export type VenueId = keyof typeof VENUES;

export const DEFAULT_VENUE: VenueId = 'club';

/** Each Venue's name, known before its configuration has loaded, for the loading screen and the menu. It matches the configuration's `name`. */
export const VENUE_NAMES: Record<VenueId, string> = {
  club: 'the Club',
  'house-party': 'the House Party',
  warehouse: 'the Warehouse',
  festival: 'the Festival main stage',
  'beach-bar': 'the Beach Bar',
  rooftop: 'the Rooftop',
  arena: 'the Arena',
  wedding: 'the Wedding',
  'pirate-radio': 'the Pirate Radio stream',
  'silent-disco': 'the Silent Disco',
  'space-station': 'the Space Station',
  'new-years-eve': "the New Year's Eve party",
  'jazz-cellar': 'the Jazz Cellar',
  'roller-disco': 'the Roller Disco',
  'river-boat': 'the River Boat',
  'casino-lounge': 'the Casino Lounge',
  'car-park': 'the Multi-Storey Car Park',
  'forest-rave': 'the Forest Rave',
  'aquarium': 'the Aquarium',
  'ski-lodge': 'the Ski Lodge',
  'desert-rave': 'the Desert Rave',
};

/** One line about each Venue that isn't on the Career's ladder (the ladder has its own), for the menu. */
export const VENUE_BLURBS: Partial<Record<VenueId, string>> = {
  'pirate-radio': 'Just you, a webcam and the chat. A relaxed place to practise.',
  'beach-bar': 'A sunset terrace: golden light, string lights and a chilled crowd.',
  'silent-disco': 'Everyone in glowing headphones, singing along to what only they can hear.',
  wedding: 'Mixed ages, shouted Requests, and a dance floor that fills with the right tune.',
  rooftop: 'A city skyline at night and a small, stylish crowd.',
  'space-station': 'A club in orbit, with the planet turning below.',
  arena: 'A huge crowd, giant LED screens and pyrotechnics.',
  'new-years-eve': 'The Club dressed for the countdown: gold balloons, streamers and the biggest night of the year.',
  'jazz-cellar': 'A vaulted brick basement: candlelit tables, a velvet curtain and a crowd that sways.',
  'roller-disco': 'A neon-ringed rink under mirror balls, skaters circling the floor.',
  'river-boat': 'The top deck of a party boat on the river at night, the bridges lit up as it passes.',
  'casino-lounge': 'Chandeliers, card tables and slot machines glowing gold and red.',
  'car-park': 'A rave on a bare concrete deck under sodium lights, the bass ringing off the pillars.',
  'forest-rave': 'A clearing in the woods strung with fairy lights, glowing mushrooms under UV.',
  'aquarium': 'A glass tunnel under the sea: sharks, jellyfish and blue light all round.',
  'ski-lodge': 'Après-ski in a timber lodge, a roaring fire and the moonlit peaks through the glass.',
  'desert-rave': 'Out on the dunes under a sky full of stars, searchlights sweeping the night.',
};
