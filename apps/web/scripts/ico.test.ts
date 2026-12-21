import { describe, expect, it } from 'vitest';
import { packIco } from './ico.ts';

describe('packIco', () => {
  it('writes the header, one directory entry per image and the PNGs after them', () => {
    const a = new Uint8Array([1, 2, 3]);
    const b = new Uint8Array([4, 5]);
    const ico = packIco([
      { size: 16, png: a },
      { size: 256, png: b },
    ]);
    const view = new DataView(ico.buffer);
    expect([view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true)]).toEqual([0, 1, 2]);
    // First entry: 16 by 16, 32 bits, 3 bytes at offset 6 + 2 * 16.
    expect([ico[6], ico[7], view.getUint16(12, true), view.getUint32(14, true), view.getUint32(18, true)]).toEqual([16, 16, 32, 3, 38]);
    // 256 is written as 0.
    expect([ico[22], ico[23], view.getUint32(34, true)]).toEqual([0, 0, 41]);
    expect(Array.from(ico.subarray(38))).toEqual([1, 2, 3, 4, 5]);
  });

  it('refuses no images and images over 256 pixels', () => {
    expect(() => packIco([])).toThrow();
    expect(() => packIco([{ size: 512, png: new Uint8Array(1) }])).toThrow();
  });
});
