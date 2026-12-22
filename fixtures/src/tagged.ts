/**
 * Tagged fixtures: small audio files carrying Genre and Key tags in each format
 * the tag reader supports (ID3v2.2/2.3/2.4, ID3v1, Vorbis comments in Ogg
 * Vorbis, Ogg Opus and FLAC, and ID3 in a WAV chunk). They're written here
 * byte by byte from the formats' specifications, independently of the reader,
 * so the reader is tested against what real taggers write.
 *
 * The WAV ones are real, playable files (a short click track), so the browser
 * tests can load them onto a Deck. The others carry only enough audio framing
 * to be recognised: the tag tests read bytes and never decode them.
 */
import { encodeWav } from './wav.ts';

export type TaggedFormat = 'id3v2.2' | 'id3v2.3' | 'id3v2.4' | 'id3v1' | 'ogg-vorbis' | 'ogg-opus' | 'flac' | 'wav-id3';

export interface TaggedFixtureSpec {
  name: string;
  format: TaggedFormat;
  /** Fields written into the tag, as text. A number-only genre is written as ID3's numbered genre. */
  tags: { title?: string; artist?: string; genre?: string | string[]; key?: string };
  /** What reading the tag should give. */
  expected: { genre: string | null; key: string | null };
  /** For ID3v2: the text encoding byte (0 Latin-1, 1 UTF-16 with BOM, 2 UTF-16BE, 3 UTF-8). */
  encoding?: 0 | 1 | 2 | 3;
  /** For ID3v2.3: apply unsynchronisation to the whole tag. */
  unsynchronised?: boolean;
}

export interface TaggedFixture extends TaggedFixtureSpec {
  /** The file name, with the format's usual extension. */
  fileName: string;
  mimeType: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export const TAGGED_FIXTURE_SPECS: readonly TaggedFixtureSpec[] = [
  { name: 'id3v24-techno', format: 'id3v2.4', encoding: 3, tags: { title: 'Warehouse', artist: 'Test', genre: 'Techno', key: 'Am' }, expected: { genre: 'Techno', key: 'Am' } },
  { name: 'id3v24-multi', format: 'id3v2.4', encoding: 3, tags: { genre: ['Electronic', 'Deep House'], key: 'F#m' }, expected: { genre: 'Electronic; Deep House', key: 'F#m' } },
  { name: 'id3v23-numbered', format: 'id3v2.3', encoding: 1, tags: { title: 'Numbered', genre: '(31)', key: 'C' }, expected: { genre: 'Trance', key: 'C' } },
  { name: 'id3v23-utf16', format: 'id3v2.3', encoding: 1, tags: { title: 'Ça Va', genre: 'Drum & Bass', key: '8A' }, expected: { genre: 'Drum & Bass', key: '8A' } },
  { name: 'id3v23-unsync', format: 'id3v2.3', encoding: 0, unsynchronised: true, tags: { title: 'ÿ Unsync', genre: 'UK Garage' }, expected: { genre: 'UK Garage', key: null } },
  { name: 'id3v22-house', format: 'id3v2.2', encoding: 0, tags: { title: 'Old Tagger', genre: '(35)House', key: 'Gm' }, expected: { genre: 'House', key: 'Gm' } },
  { name: 'id3v1-disco', format: 'id3v1', tags: { title: 'Disco Fever', artist: 'Test', genre: '4' }, expected: { genre: 'Disco', key: null } },
  { name: 'ogg-vorbis-hiphop', format: 'ogg-vorbis', tags: { title: 'Beats', genre: 'Hip Hop', key: 'Dm' }, expected: { genre: 'Hip Hop', key: 'Dm' } },
  { name: 'ogg-opus-dnb', format: 'ogg-opus', tags: { genre: 'Jungle', key: '5A' }, expected: { genre: 'Jungle', key: '5A' } },
  { name: 'flac-downtempo', format: 'flac', tags: { title: 'Slow', genre: 'Chillout', key: 'Eb' }, expected: { genre: 'Chillout', key: 'Eb' } },
  { name: 'flac-no-genre', format: 'flac', tags: { title: 'Untagged Genre' }, expected: { genre: null, key: null } },
  { name: 'wav-id3-tech-house', format: 'wav-id3', encoding: 3, tags: { title: 'Tagged Click', artist: 'DJ Experience', genre: 'Tech House', key: 'A minor' }, expected: { genre: 'Tech House', key: 'A minor' } },
  { name: 'wav-id3-unmapped', format: 'wav-id3', encoding: 3, tags: { title: 'Polka Night', genre: 'Polka' }, expected: { genre: 'Polka', key: null } },
];

const EXTENSIONS: Record<TaggedFormat, [string, string]> = {
  'id3v2.2': ['mp3', 'audio/mpeg'],
  'id3v2.3': ['mp3', 'audio/mpeg'],
  'id3v2.4': ['mp3', 'audio/mpeg'],
  id3v1: ['mp3', 'audio/mpeg'],
  'ogg-vorbis': ['ogg', 'audio/ogg'],
  'ogg-opus': ['opus', 'audio/ogg'],
  flac: ['flac', 'audio/flac'],
  'wav-id3': ['wav', 'audio/wav'],
};

export function taggedFixtures(): TaggedFixture[] {
  return TAGGED_FIXTURE_SPECS.map(buildTaggedFixture);
}

export function taggedFixture(name: string): TaggedFixture {
  const spec = TAGGED_FIXTURE_SPECS.find((candidate) => candidate.name === name);
  if (!spec) throw new Error(`No tagged fixture "${name}"`);
  return buildTaggedFixture(spec);
}

export function buildTaggedFixture(spec: TaggedFixtureSpec): TaggedFixture {
  const [extension, mimeType] = EXTENSIONS[spec.format];
  return { ...spec, fileName: `${spec.name}.${extension}`, mimeType, bytes: build(spec) };
}

function build(spec: TaggedFixtureSpec): Uint8Array<ArrayBuffer> {
  switch (spec.format) {
    case 'id3v2.2':
      return concat([id3v2(spec, 2), MP3_FRAME]);
    case 'id3v2.3':
      return concat([id3v2(spec, 3), MP3_FRAME]);
    case 'id3v2.4':
      return concat([id3v2(spec, 4), MP3_FRAME]);
    case 'id3v1':
      return concat([MP3_FRAME, id3v1(spec)]);
    case 'ogg-vorbis':
      return ogg([concat([bytesOf('\x01vorbis'), new Uint8Array(23)]), concat([bytesOf('\x03vorbis'), vorbisComment(spec), new Uint8Array([1])])]);
    case 'ogg-opus':
      return ogg([concat([bytesOf('OpusHead'), new Uint8Array([1, 2, 0x38, 1, 0x80, 0xbb, 0, 0, 0, 0, 0])]), concat([bytesOf('OpusTags'), vorbisComment(spec)])]);
    case 'flac':
      return flac(spec);
    case 'wav-id3':
      return wavWithId3(spec);
  }
}

// ---------------------------------------------------------------- ID3

/** One silent MPEG-1 Layer III frame header and padding, so the file looks like an MP3 after the tag. */
const MP3_FRAME = concat([new Uint8Array([0xff, 0xfb, 0x90, 0x64]), new Uint8Array(413)]);

function id3Text(text: string, encoding: number): Uint8Array {
  switch (encoding) {
    case 0:
      return Uint8Array.from(text, (char) => char.charCodeAt(0) & 0xff);
    case 1: {
      const out = [0xff, 0xfe];
      for (const char of text) {
        const unit = char.charCodeAt(0);
        out.push(unit & 0xff, unit >> 8);
      }
      return Uint8Array.from(out);
    }
    case 2: {
      const out: number[] = [];
      for (const char of text) {
        const unit = char.charCodeAt(0);
        out.push(unit >> 8, unit & 0xff);
      }
      return Uint8Array.from(out);
    }
    default:
      return new TextEncoder().encode(text);
  }
}

function syncsafe(value: number): Uint8Array {
  return Uint8Array.of((value >> 21) & 0x7f, (value >> 14) & 0x7f, (value >> 7) & 0x7f, value & 0x7f);
}

function uint32BE(value: number): Uint8Array {
  return Uint8Array.of((value >>> 24) & 0xff, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff);
}

function id3v2(spec: TaggedFixtureSpec, major: 2 | 3 | 4): Uint8Array {
  const encoding = spec.encoding ?? 0;
  const ids = major === 2 ? { title: 'TT2', artist: 'TP1', genre: 'TCO', key: 'TKE' } : { title: 'TIT2', artist: 'TPE1', genre: 'TCON', key: 'TKEY' };
  const frames: Uint8Array[] = [];
  for (const field of ['title', 'artist', 'genre', 'key'] as const) {
    const value = spec.tags[field];
    if (value === undefined) continue;
    const values = Array.isArray(value) ? value : [value];
    // v2.4 separates several values with a null; older versions only hold one.
    const text = major === 4 ? values.join('\u0000') : values[0]!;
    const data = concat([Uint8Array.of(encoding), id3Text(text, encoding)]);
    const size = major === 2 ? Uint8Array.of((data.length >> 16) & 0xff, (data.length >> 8) & 0xff, data.length & 0xff) : major === 4 ? syncsafe(data.length) : uint32BE(data.length);
    frames.push(concat([bytesOf(ids[field]), size, major === 2 ? new Uint8Array(0) : new Uint8Array(2), data]));
  }
  // Some padding after the frames, as taggers leave.
  let body = concat([...frames, new Uint8Array(64)]);
  let flags = 0;
  if (spec.unsynchronised) {
    body = unsynchronise(body);
    flags |= 0x80;
  }
  return concat([bytesOf('ID3'), Uint8Array.of(major, 0, flags), syncsafe(body.length), body]);
}

/** ID3 unsynchronisation: a 0x00 after every 0xFF that's followed by 0x00 or a byte with its top three bits set. */
function unsynchronise(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    out.push(bytes[i]!);
    if (bytes[i] === 0xff && (i + 1 >= bytes.length || bytes[i + 1] === 0 || (bytes[i + 1]! & 0xe0) === 0xe0)) out.push(0);
  }
  return Uint8Array.from(out);
}

function id3v1(spec: TaggedFixtureSpec): Uint8Array {
  const out = new Uint8Array(128);
  out.set(bytesOf('TAG'), 0);
  out.set(bytesOf((spec.tags.title ?? '').slice(0, 30)), 3);
  out.set(bytesOf((spec.tags.artist ?? '').slice(0, 30)), 33);
  out[127] = spec.tags.genre === undefined ? 255 : Number(spec.tags.genre);
  return out;
}

// ---------------------------------------------------------------- Vorbis comments

function uint32LE(value: number): Uint8Array {
  return Uint8Array.of(value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff);
}

function vorbisComment(spec: TaggedFixtureSpec): Uint8Array {
  const comments: string[] = [];
  if (spec.tags.title) comments.push(`TITLE=${spec.tags.title}`);
  if (spec.tags.artist) comments.push(`ARTIST=${spec.tags.artist}`);
  const genres = spec.tags.genre === undefined ? [] : Array.isArray(spec.tags.genre) ? spec.tags.genre : [spec.tags.genre];
  for (const genre of genres) comments.push(`genre=${genre}`);
  // Mixxx and Traktor write INITIALKEY; others KEY. Both are read.
  if (spec.tags.key) comments.push(`INITIALKEY=${spec.tags.key}`);
  const vendor = new TextEncoder().encode('DJ Experience fixtures');
  const encoded = comments.map((comment) => new TextEncoder().encode(comment));
  return concat([uint32LE(vendor.length), vendor, uint32LE(encoded.length), ...encoded.flatMap((comment) => [uint32LE(comment.length), comment])]);
}

/** An Ogg stream of the given packets, one page each (the CRC is left zero: readers of tags don't check it). */
function ogg(packets: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const pages = packets.map((packet, index) => {
    const lacing: number[] = [];
    let left = packet.length;
    while (left >= 255) {
      lacing.push(255);
      left -= 255;
    }
    lacing.push(left);
    const header = new Uint8Array(27);
    header.set(bytesOf('OggS'), 0);
    header[5] = index === 0 ? 0x02 : 0;
    header.set(uint32LE(0x4a4b), 14);
    header.set(uint32LE(index), 18);
    header[26] = lacing.length;
    return concat([header, Uint8Array.from(lacing), packet]);
  });
  return concat(pages);
}

function flac(spec: TaggedFixtureSpec): Uint8Array<ArrayBuffer> {
  const streamInfo = new Uint8Array(34);
  const comment = vorbisComment(spec);
  const block = (type: number, last: boolean, data: Uint8Array) =>
    concat([Uint8Array.of((last ? 0x80 : 0) | type, (data.length >> 16) & 0xff, (data.length >> 8) & 0xff, data.length & 0xff), data]);
  // STREAMINFO, then PADDING, then the Vorbis comment last, so the reader has to walk the blocks.
  return concat([bytesOf('fLaC'), block(0, false, streamInfo), block(1, false, new Uint8Array(16)), block(4, true, comment), Uint8Array.of(0xff, 0xf8)]);
}

// ---------------------------------------------------------------- WAV

/** A 16-second kick track at 120 BPM with an ID3v2.4 tag in an `id3 ` chunk: long enough to mix in the browser tests. */
function wavWithId3(spec: TaggedFixtureSpec): Uint8Array<ArrayBuffer> {
  const sampleRate = 22050;
  const samples = new Float32Array(sampleRate * 16);
  for (let beat = 0; beat < 32; beat += 1) {
    const start = Math.round(beat * 0.5 * sampleRate);
    for (let i = 0; i < 400; i += 1) samples[start + i] = Math.sin((2 * Math.PI * 80 * i) / sampleRate) * (1 - i / 400) * 0.8;
  }
  const wav = encodeWav(samples, sampleRate);
  const tag = id3v2(spec, 4);
  const chunk = concat([bytesOf('id3 '), uint32LE(tag.length), tag, tag.length % 2 ? new Uint8Array(1) : new Uint8Array(0)]);
  const out = concat([wav, chunk]);
  // The RIFF size covers everything after its own 8 bytes.
  out.set(uint32LE(out.length - 8), 4);
  return out;
}

// ---------------------------------------------------------------- Bytes

function bytesOf(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
