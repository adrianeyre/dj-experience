/**
 * Reads the tags a player's audio file carries (PRD §3.2, §5, ADR-0021): the
 * Genre and Key text, plus the title and artist. Only tags are read; nothing
 * is worked out from the audio. Pure functions over the file's bytes, so they
 * are unit-tested on tagged fixtures.
 *
 * Supported: ID3v2.2, v2.3 and v2.4 (at the start of an MP3, or in a WAV's
 * `id3 ` chunk), ID3v1 at the end of a file, and Vorbis comments in Ogg Vorbis,
 * Ogg Opus and FLAC files. Anything else gives no tags, never an error: a
 * missing or broken tag must never stop a Track loading.
 *
 * The text comes back as the file has it. Mapping a Genre onto the game's
 * fixed list is the game's job (`genreFromTag` in `@dj-experience/game`).
 */

export interface TrackTags {
  title: string | null;
  artist: string | null;
  /** The Genre text, with ID3's numbered genres such as `(18)` turned into their names. Several values are joined with `; `. */
  genre: string | null;
  /** The Key as written in the tag, such as `Am`, `A minor` or `8A`. `normaliseKey` tidies it for display. */
  key: string | null;
}

export const NO_TAGS: TrackTags = Object.freeze({ title: null, artist: null, genre: null, key: null });

/** Reads whatever tags the file has. Never throws. */
export function readTags(bytes: Uint8Array): TrackTags {
  try {
    return readAny(bytes);
  } catch {
    return NO_TAGS;
  }
}

function readAny(bytes: Uint8Array): TrackTags {
  const found: Partial<Record<keyof TrackTags, string>> = {};
  const merge = (tags: Partial<TrackTags>) => {
    for (const field of ['title', 'artist', 'genre', 'key'] as const) {
      const value = tags[field]?.trim();
      if (value && !found[field]) found[field] = value;
    }
  };

  let offset = 0;
  if (startsWith(bytes, 0, 'ID3')) {
    const tag = readId3v2(bytes, 0);
    merge(tag.tags);
    offset = tag.end;
  }
  if (startsWith(bytes, offset, 'fLaC')) merge(readFlac(bytes, offset));
  else if (startsWith(bytes, offset, 'OggS')) merge(readOgg(bytes, offset));
  else if (startsWith(bytes, 0, 'RIFF') && startsWith(bytes, 8, 'WAVE')) merge(readWavId3(bytes));
  // ID3v1 sits in the last 128 bytes and fills in whatever the rest left out.
  merge(readId3v1(bytes));

  return {
    title: found.title ?? null,
    artist: found.artist ?? null,
    genre: found.genre ?? null,
    key: found.key ?? null,
  };
}

// ---------------------------------------------------------------- ID3v2

/** The standard ID3v1 genres (0 to 79) and Winamp's extensions (80 to 191). ID3v2 refers to them by number too. */
export const ID3_GENRES: readonly string[] = [
  'Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop', 'Jazz', 'Metal',
  'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae', 'Rock', 'Techno', 'Industrial',
  'Alternative', 'Ska', 'Death Metal', 'Pranks', 'Soundtrack', 'Euro-Techno', 'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk',
  'Fusion', 'Trance', 'Classical', 'Instrumental', 'Acid', 'House', 'Game', 'Sound Clip', 'Gospel', 'Noise',
  'Alternative Rock', 'Bass', 'Soul', 'Punk', 'Space', 'Meditative', 'Instrumental Pop', 'Instrumental Rock', 'Ethnic', 'Gothic',
  'Darkwave', 'Techno-Industrial', 'Electronic', 'Pop-Folk', 'Eurodance', 'Dream', 'Southern Rock', 'Comedy', 'Cult', 'Gangsta',
  'Top 40', 'Christian Rap', 'Pop/Funk', 'Jungle', 'Native American', 'Cabaret', 'New Wave', 'Psychedelic', 'Rave', 'Showtunes',
  'Trailer', 'Lo-Fi', 'Tribal', 'Acid Punk', 'Acid Jazz', 'Polka', 'Retro', 'Musical', 'Rock & Roll', 'Hard Rock',
  'Folk', 'Folk-Rock', 'National Folk', 'Swing', 'Fast Fusion', 'Bebop', 'Latin', 'Revival', 'Celtic', 'Bluegrass',
  'Avantgarde', 'Gothic Rock', 'Progressive Rock', 'Psychedelic Rock', 'Symphonic Rock', 'Slow Rock', 'Big Band', 'Chorus', 'Easy Listening', 'Acoustic',
  'Humour', 'Speech', 'Chanson', 'Opera', 'Chamber Music', 'Sonata', 'Symphony', 'Booty Bass', 'Primus', 'Porn Groove',
  'Satire', 'Slow Jam', 'Club', 'Tango', 'Samba', 'Folklore', 'Ballad', 'Power Ballad', 'Rhythmic Soul', 'Freestyle',
  'Duet', 'Punk Rock', 'Drum Solo', 'A Cappella', 'Euro-House', 'Dancehall', 'Goa', 'Drum & Bass', 'Club-House', 'Hardcore',
  'Terror', 'Indie', 'Britpop', 'Afro-Punk', 'Polsk Punk', 'Beat', 'Christian Gangsta Rap', 'Heavy Metal', 'Black Metal', 'Crossover',
  'Contemporary Christian', 'Christian Rock', 'Merengue', 'Salsa', 'Thrash Metal', 'Anime', 'J-Pop', 'Synthpop', 'Abstract', 'Art Rock',
  'Baroque', 'Bhangra', 'Big Beat', 'Breakbeat', 'Chillout', 'Downtempo', 'Dub', 'EBM', 'Eclectic', 'Electro',
  'Electroclash', 'Emo', 'Experimental', 'Garage', 'Global', 'IDM', 'Illbient', 'Industro-Goth', 'Jam Band', 'Krautrock',
  'Leftfield', 'Lounge', 'Math Rock', 'New Romantic', 'Nu-Breakz', 'Post-Punk', 'Post-Rock', 'Psytrance', 'Shoegaze', 'Space Rock',
  'Trop Rock', 'World Music', 'Neoclassical', 'Audiobook', 'Audio Theatre', 'Neue Deutsche Welle', 'Podcast', 'Indie Rock', 'G-Funk', 'Dubstep',
  'Garage Rock', 'Psybient',
];

/** The frames read, by ID3v2.3/2.4 id, with their ID3v2.2 three-letter ids. */
const ID3_FRAMES: Record<string, keyof TrackTags> = {
  TIT2: 'title',
  TT2: 'title',
  TPE1: 'artist',
  TP1: 'artist',
  TCON: 'genre',
  TCO: 'genre',
  TKEY: 'key',
  TKE: 'key',
};

/** Reads an ID3v2 tag starting at `start`. `end` is the first byte after it. */
function readId3v2(bytes: Uint8Array, start: number): { tags: Partial<TrackTags>; end: number } {
  const major = bytes[start + 3]!;
  const flags = bytes[start + 5]!;
  const size = syncsafe(bytes, start + 6);
  const footer = major === 4 && flags & 0x10 ? 10 : 0;
  const end = Math.min(bytes.length, start + 10 + size + footer);
  if (major < 2 || major > 4 || size === 0) return { tags: {}, end };

  let body = bytes.subarray(start + 10, Math.min(bytes.length, start + 10 + size));
  // In v2.2 and v2.3, unsynchronisation applies to the whole tag; in v2.4 to each frame.
  if (major < 4 && flags & 0x80) body = resync(body);

  let position = 0;
  if (major >= 3 && flags & 0x40) {
    // An extended header: in v2.3 its size leaves out its own 4 bytes, in v2.4 it includes them.
    position = major === 3 ? 4 + readUint32BE(body, 0) : syncsafe(body, 0);
  }

  const tags: Partial<TrackTags> = {};
  const idLength = major === 2 ? 3 : 4;
  const headerLength = major === 2 ? 6 : 10;
  while (position + headerLength <= body.length) {
    const id = latin1(body.subarray(position, position + idLength));
    if (!/^[A-Z0-9]+$/.test(id)) break; // Padding, or the end of the frames.
    const frameSize = major === 2 ? readUint24BE(body, position + 3) : major === 4 ? syncsafe(body, position + 4) : readUint32BE(body, position + 4);
    const frameFlags = major === 2 ? 0 : (body[position + 9] ?? 0);
    const dataStart = position + headerLength;
    const dataEnd = dataStart + frameSize;
    if (frameSize === 0 || dataEnd > body.length) break;
    position = dataEnd;

    const field = ID3_FRAMES[id];
    if (!field || tags[field]) continue;
    let data = body.subarray(dataStart, dataEnd);
    if (major === 4) {
      // Compressed or encrypted frames are skipped; a data length indicator comes before the data.
      if (frameFlags & 0x0c) continue;
      if (frameFlags & 0x01) data = data.subarray(4);
      if (frameFlags & 0x02) data = resync(data);
    } else if (major === 3) {
      if (frameFlags & 0xc0) continue;
      if (frameFlags & 0x20) data = data.subarray(1); // A grouping identity byte.
    }
    const values = textFrame(data);
    const value = field === 'genre' ? values.map(id3Genre).filter((text) => text !== '').join('; ') : values[0];
    if (value) tags[field] = value;
  }
  return { tags, end };
}

/** The values in an ID3v2 text frame: an encoding byte, then text, with v2.4 separating several values by nulls. */
function textFrame(data: Uint8Array): string[] {
  if (data.length < 2) return [];
  const encoding = data[0]!;
  const text = decodeText(data.subarray(1), encoding);
  return text
    .split('\u0000')
    .map((value) => value.trim())
    .filter((value) => value !== '');
}

function decodeText(data: Uint8Array, encoding: number): string {
  switch (encoding) {
    case 0:
      return latin1(data);
    case 1: {
      // UTF-16 with a byte order mark; each value in v2.4 may carry its own.
      const littleEndian = !(data[0] === 0xfe && data[1] === 0xff);
      return utf16(data, littleEndian);
    }
    case 2:
      return utf16(data, false);
    case 3:
      return new TextDecoder('utf-8').decode(data);
    default:
      return '';
  }
}

function utf16(data: Uint8Array, littleEndian: boolean): string {
  let text = '';
  let little = littleEndian;
  for (let i = 0; i + 1 < data.length; i += 2) {
    const unit = little ? data[i]! | (data[i + 1]! << 8) : (data[i]! << 8) | data[i + 1]!;
    if (unit === 0xfeff) continue;
    if (unit === 0xfffe) {
      little = !little;
      continue;
    }
    text += String.fromCharCode(unit);
  }
  return text;
}

/**
 * An ID3 genre value as text: `(18)`, `18` and `(18)Techno` all mean genre 18,
 * `(RX)` is a remix and `(CR)` a cover (neither is a genre), and `((` escapes
 * a bracket.
 */
export function id3Genre(value: string): string {
  const trimmed = value.trim();
  if (/^\d{1,3}$/.test(trimmed)) return ID3_GENRES[Number(trimmed)] ?? '';
  const names: string[] = [];
  let rest = trimmed;
  while (rest.startsWith('(') && !rest.startsWith('((')) {
    const close = rest.indexOf(')');
    if (close < 0) break;
    const reference = rest.slice(1, close);
    if (/^\d{1,3}$/.test(reference)) {
      const name = ID3_GENRES[Number(reference)];
      if (name) names.push(name);
    }
    rest = rest.slice(close + 1);
  }
  // Any text after the references refines them, so it wins.
  const refinement = rest.replace(/^\(\(/, '(').trim();
  return refinement !== '' ? refinement : (names[0] ?? '');
}

/** ID3v1: the last 128 bytes, starting `TAG`. */
function readId3v1(bytes: Uint8Array): Partial<TrackTags> {
  if (bytes.length < 128) return {};
  const start = bytes.length - 128;
  if (!startsWith(bytes, start, 'TAG')) return {};
  const field = (offset: number, length: number) => latin1(bytes.subarray(start + offset, start + offset + length)).split('\u0000')[0]!.trim();
  const genre = bytes[start + 127]!;
  return {
    title: field(3, 30),
    artist: field(33, 30),
    ...(genre < ID3_GENRES.length ? { genre: ID3_GENRES[genre]! } : {}),
  };
}

/** A WAV file's ID3v2 tag, in an `id3 ` or `ID3 ` chunk. */
function readWavId3(bytes: Uint8Array): Partial<TrackTags> {
  let position = 12;
  while (position + 8 <= bytes.length) {
    const id = latin1(bytes.subarray(position, position + 4));
    const size = readUint32LE(bytes, position + 4);
    const dataStart = position + 8;
    if ((id === 'id3 ' || id === 'ID3 ') && startsWith(bytes, dataStart, 'ID3')) {
      return readId3v2(bytes.subarray(dataStart, Math.min(bytes.length, dataStart + size)), 0).tags;
    }
    position = dataStart + size + (size % 2);
  }
  return {};
}

// ---------------------------------------------------------------- Vorbis comments

/** The Vorbis comment fields read. Key has two names in the wild. */
const VORBIS_FIELDS: Record<string, keyof TrackTags> = { TITLE: 'title', ARTIST: 'artist', GENRE: 'genre', KEY: 'key', INITIALKEY: 'key' };

/** A Vorbis comment block: the vendor string, then `FIELD=value` comments, all little-endian lengths. */
export function readVorbisComment(data: Uint8Array): Partial<TrackTags> {
  const tags: Partial<Record<keyof TrackTags, string[]>> = {};
  const decoder = new TextDecoder('utf-8');
  const vendorLength = readUint32LE(data, 0);
  let position = 4 + vendorLength;
  const count = readUint32LE(data, position);
  position += 4;
  for (let i = 0; i < count && position + 4 <= data.length; i += 1) {
    const length = readUint32LE(data, position);
    position += 4;
    if (position + length > data.length) break;
    const comment = decoder.decode(data.subarray(position, position + length));
    position += length;
    const equals = comment.indexOf('=');
    if (equals <= 0) continue;
    const field = VORBIS_FIELDS[comment.slice(0, equals).toUpperCase()];
    const value = comment.slice(equals + 1).trim();
    if (field && value) (tags[field] ??= []).push(value);
  }
  return {
    ...(tags.title ? { title: tags.title[0]! } : {}),
    ...(tags.artist ? { artist: tags.artist[0]! } : {}),
    ...(tags.genre ? { genre: tags.genre.join('; ') } : {}),
    ...(tags.key ? { key: tags.key[0]! } : {}),
  };
}

/** FLAC: metadata blocks after `fLaC`; block type 4 is the Vorbis comment. */
function readFlac(bytes: Uint8Array, start: number): Partial<TrackTags> {
  let position = start + 4;
  while (position + 4 <= bytes.length) {
    const header = bytes[position]!;
    const length = readUint24BE(bytes, position + 1);
    const dataStart = position + 4;
    if ((header & 0x7f) === 4) return readVorbisComment(bytes.subarray(dataStart, Math.min(bytes.length, dataStart + length)));
    if (header & 0x80) break; // The last metadata block.
    position = dataStart + length;
  }
  return {};
}

/** The most of an Ogg file read looking for the comment header: it's on the first pages, unless cover art makes it huge. */
const OGG_SCAN_BYTES = 4 * 1024 * 1024;

/**
 * Ogg Vorbis and Ogg Opus: the comment header is the first logical stream's
 * second packet, which may span pages. Vorbis marks it `\x03vorbis` and ends
 * it with a framing bit; Opus marks it `OpusTags`.
 */
function readOgg(bytes: Uint8Array, start: number): Partial<TrackTags> {
  const limit = Math.min(bytes.length, start + OGG_SCAN_BYTES);
  let position = start;
  let serial: number | null = null;
  let packetIndex = 0;
  let packet: Uint8Array[] = [];
  while (position + 27 <= limit && startsWith(bytes, position, 'OggS')) {
    const pageSerial = readUint32LE(bytes, position + 14);
    const segments = bytes[position + 26]!;
    const table = bytes.subarray(position + 27, position + 27 + segments);
    let dataPosition = position + 27 + segments;
    const pageEnd = dataPosition + table.reduce((sum, lace) => sum + lace, 0);
    if (pageEnd > bytes.length) break;
    serial ??= pageSerial;
    if (pageSerial === serial) {
      for (const lace of table) {
        packet.push(bytes.subarray(dataPosition, dataPosition + lace));
        dataPosition += lace;
        if (lace < 255) {
          // A packet ends with a lacing value under 255.
          if (packetIndex === 1) return oggCommentPacket(concat(packet));
          packetIndex += 1;
          packet = [];
        }
      }
    }
    position = pageEnd;
  }
  return {};
}

function oggCommentPacket(packet: Uint8Array): Partial<TrackTags> {
  if (packet[0] === 0x03 && startsWith(packet, 1, 'vorbis')) return readVorbisComment(packet.subarray(7));
  if (startsWith(packet, 0, 'OpusTags')) return readVorbisComment(packet.subarray(8));
  return {};
}

// ---------------------------------------------------------------- Key

const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const NOTE_INDEX: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** Camelot wheel numbers to the minor (A) and major (B) keys' semitones above C. */
const CAMELOT_MINOR = [8, 3, 10, 5, 0, 7, 2, 9, 4, 11, 6, 1];
const CAMELOT_MAJOR = [11, 6, 1, 8, 3, 10, 5, 0, 7, 2, 9, 4];

/**
 * A Key tag as players expect to read it: `Am`, `A min`, `a minor` and the
 * Camelot `8A` all become `A minor`; `F#` becomes `F♯ major`. ID3's `o`
 * (off key) gives no Key. Anything not recognised is shown as written, up to
 * 16 characters, since the tag is the only source of Key.
 */
export function normaliseKey(raw: string | null | undefined): string | null {
  const text = raw?.trim() ?? '';
  if (text === '' || text.toLowerCase() === 'o') return null;
  const camelot = /^(1[0-2]|[1-9])\s*([ab])$/i.exec(text);
  if (camelot) {
    const number = Number(camelot[1]) - 1;
    const minor = camelot[2]!.toLowerCase() === 'a';
    return `${NOTE_NAMES[(minor ? CAMELOT_MINOR : CAMELOT_MAJOR)[number]!]} ${minor ? 'minor' : 'major'}`;
  }
  const named = /^([a-g])\s*(#|♯|b|♭|sharp|flat)?\s*(m|min|minor|maj|major|dur|moll)?$/i.exec(text);
  if (named) {
    const accidental = named[2]?.toLowerCase();
    const shift = accidental === '#' || accidental === '♯' || accidental === 'sharp' ? 1 : accidental === 'b' || accidental === '♭' || accidental === 'flat' ? -1 : 0;
    const mode = named[3]?.toLowerCase();
    // A bare lower-case `m` is minor; with no mode the key is major, as ID3's TKEY says.
    const minor = mode === 'm' || mode === 'min' || mode === 'minor' || mode === 'moll';
    const semitone = (NOTE_INDEX[named[1]!.toUpperCase()]! + shift + 12) % 12;
    return `${NOTE_NAMES[semitone]} ${minor ? 'minor' : 'major'}`;
  }
  return text.slice(0, 16);
}

// ---------------------------------------------------------------- Bytes

function startsWith(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i += 1) if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  return true;
}

function latin1(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
}

function syncsafe(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset]! & 0x7f) << 21) | ((bytes[offset + 1]! & 0x7f) << 14) | ((bytes[offset + 2]! & 0x7f) << 7) | (bytes[offset + 3]! & 0x7f);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset]! << 24) | (bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!) >>> 0;
}

function readUint24BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! << 16) | (bytes[offset + 1]! << 8) | bytes[offset + 2]!;
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.length) throw new RangeError('Past the end of the tag');
  return (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0;
}

/** Undoes ID3 unsynchronisation: every 0xFF 0x00 pair becomes 0xFF. */
function resync(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  let length = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    out[length++] = bytes[i]!;
    if (bytes[i] === 0xff && bytes[i + 1] === 0x00) i += 1;
  }
  return out.subarray(0, length);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
