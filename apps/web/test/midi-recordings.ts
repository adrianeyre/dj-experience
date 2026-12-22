/**
 * MIDI message streams, byte for byte, in the shapes real DJ controllers send
 * them: a play button's note on and off (some send note on with velocity 0
 * instead of note off), a jog's touch note and its relative turning CCs in
 * both common encodings, absolute faders and knobs, and the clock and
 * active-sensing bytes controllers mix in. Times are milliseconds from the
 * first message.
 *
 * They're written from the MIDI spec and typical controller mapping
 * documents rather than captured from one device, so they cover both
 * encodings and both kinds of note off.
 */
export interface RecordedMessage {
  at: number;
  data: number[];
}

/** Channel 1 is the left Deck's controls, channel 2 the right's, channel 7 the mixer's. */
export const PLAY_LEFT_NOTE = 0x0b;
export const CUE_LEFT_NOTE = 0x0c;
export const JOG_TOUCH_NOTE = 0x36;
export const JOG_TURN_CC = 0x21;
export const CROSSFADER_CC = 0x1f;
export const FADER_CC = 0x13;

/** Play pressed and let go, sent as note off. */
export const PLAY_PRESS: RecordedMessage[] = [
  { at: 0, data: [0x90, PLAY_LEFT_NOTE, 0x7f] },
  { at: 92, data: [0x80, PLAY_LEFT_NOTE, 0x00] },
];

/** Cue held for half a second, let go as note on with velocity 0. Clock and active sensing arrive meanwhile. */
export const CUE_HOLD: RecordedMessage[] = [
  { at: 0, data: [0x90, CUE_LEFT_NOTE, 0x7f] },
  { at: 20, data: [0xf8] },
  { at: 300, data: [0xfe] },
  { at: 500, data: [0x90, CUE_LEFT_NOTE, 0x00] },
];

/** A scratch: the top touched, turned forwards then back (two's complement: 1..63 forwards, 127.. back), then let go. */
export const SCRATCH_TWOS_COMPLEMENT: RecordedMessage[] = [
  { at: 0, data: [0x90, JOG_TOUCH_NOTE, 0x7f] },
  { at: 8, data: [0xb0, JOG_TURN_CC, 0x02] },
  { at: 16, data: [0xb0, JOG_TURN_CC, 0x03] },
  { at: 24, data: [0xb0, JOG_TURN_CC, 0x03] },
  { at: 32, data: [0xb0, JOG_TURN_CC, 0x7e] },
  { at: 40, data: [0xb0, JOG_TURN_CC, 0x7d] },
  { at: 60, data: [0x80, JOG_TOUCH_NOTE, 0x40] },
];

/** A nudge: the jog's edge turned clockwise without touching the top (centred on 64), then left still. */
export const NUDGE_OFFSET_64: RecordedMessage[] = [
  { at: 0, data: [0xb1, JOG_TURN_CC, 0x41] },
  { at: 10, data: [0xb1, JOG_TURN_CC, 0x42] },
  { at: 20, data: [0xb1, JOG_TURN_CC, 0x41] },
];

/** The crossfader swept from left to right (absolute, 0 to 127). */
export const CROSSFADER_SWEEP: RecordedMessage[] = [0, 16, 32, 64, 96, 127].map((value, index) => ({ at: index * 15, data: [0xb6, CROSSFADER_CC, value] }));

/** A channel fader pulled all the way down. */
export const FADER_DOWN: RecordedMessage[] = [
  { at: 0, data: [0xb0, FADER_CC, 0x7f] },
  { at: 10, data: [0xb0, FADER_CC, 0x40] },
  { at: 20, data: [0xb0, FADER_CC, 0x00] },
];
