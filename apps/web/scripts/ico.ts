/**
 * Packs PNG images into one `.ico` file. Every browser since IE Vista reads
 * PNG entries, so the PNGs go in as they are, uncompressed by us.
 * https://learn.microsoft.com/en-us/previous-versions/ms997538(v=msdn.10)
 */
export interface IcoImage {
  /** Width and height in pixels, at most 256. */
  size: number;
  png: Uint8Array;
}

const HEADER_BYTES = 6;
const ENTRY_BYTES = 16;

export function packIco(images: readonly IcoImage[]): Uint8Array {
  if (images.length === 0) throw new Error('An .ico needs at least one image');
  const total = HEADER_BYTES + ENTRY_BYTES * images.length + images.reduce((sum, image) => sum + image.png.byteLength, 0);
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0, true); // Reserved.
  view.setUint16(2, 1, true); // 1 = icon.
  view.setUint16(4, images.length, true);

  let offset = HEADER_BYTES + ENTRY_BYTES * images.length;
  images.forEach((image, index) => {
    if (image.size < 1 || image.size > 256) throw new Error(`An .ico image must be 1 to 256 pixels, not ${image.size}`);
    const entry = HEADER_BYTES + ENTRY_BYTES * index;
    // 0 means 256.
    view.setUint8(entry, image.size === 256 ? 0 : image.size);
    view.setUint8(entry + 1, image.size === 256 ? 0 : image.size);
    view.setUint8(entry + 2, 0); // No palette.
    view.setUint8(entry + 3, 0); // Reserved.
    view.setUint16(entry + 4, 1, true); // Colour planes.
    view.setUint16(entry + 6, 32, true); // Bits per pixel.
    view.setUint32(entry + 8, image.png.byteLength, true);
    view.setUint32(entry + 12, offset, true);
    bytes.set(image.png, offset);
    offset += image.png.byteLength;
  });
  return bytes;
}
