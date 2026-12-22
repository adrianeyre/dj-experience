/**
 * Canvas textures for a turntable (PRD §3.3): the record's grooves and label,
 * and the strobe dots round the platter's rim. Each is drawn once per colour
 * and shared.
 */
import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { TWELVE_INCH_GROOVES } from '@dj-experience/audio-engine';

const RECORD_PIXELS = 1024;
/** The label's radius as a fraction of the record's: 50 mm on a 152 mm record. */
export const LABEL_RADIUS = 50 / 152;

const textures = new Map<string, Texture>();

function cached(key: string, draw: () => Texture): Texture {
  let texture = textures.get(key);
  if (!texture) {
    texture = draw();
    textures.set(key, texture);
  }
  return texture;
}

/**
 * The top of a record: fine grooves between the lead-in and the run-out, a
 * smooth band between Tracks' worth of grooves, and the printed label.
 * Mapped onto a circle, so the canvas's centre is the spindle.
 */
export function recordTexture(recordColor: string, labelColor: string, brand: string): Texture {
  return cached(`record:${recordColor}:${labelColor}:${brand}`, () => {
    const canvas = document.createElement('canvas');
    canvas.width = RECORD_PIXELS;
    canvas.height = RECORD_PIXELS;
    const context = canvas.getContext('2d')!;
    const c = RECORD_PIXELS / 2;
    context.fillStyle = recordColor;
    context.fillRect(0, 0, RECORD_PIXELS, RECORD_PIXELS);
    // Grooves: rings of slightly varying shade, a groove every 2 px.
    const outer = TWELVE_INCH_GROOVES.startRadius * c;
    const inner = TWELVE_INCH_GROOVES.endRadius * c;
    for (let r = inner; r < outer; r += 2) {
      const shade = 18 + ((r * 37) % 11);
      context.strokeStyle = `rgb(${shade}, ${shade}, ${shade + 2})`;
      context.lineWidth = 1;
      context.beginPath();
      context.arc(c, c, r, 0, Math.PI * 2);
      context.stroke();
    }
    // A smooth band between "tracks" on the record, as on a real pressing.
    for (const fraction of [0.38, 0.66]) {
      const r = inner + (outer - inner) * fraction;
      context.strokeStyle = recordColor;
      context.lineWidth = 4;
      context.beginPath();
      context.arc(c, c, r, 0, Math.PI * 2);
      context.stroke();
    }
    // The label.
    const label = LABEL_RADIUS * c;
    context.fillStyle = labelColor;
    context.beginPath();
    context.arc(c, c, label, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = 'rgba(0, 0, 0, 0.55)';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = `800 ${Math.round(label * 0.26)}px system-ui, sans-serif`;
    context.fillText(brand.toUpperCase(), c, c - label * 0.45);
    context.font = `600 ${Math.round(label * 0.14)}px system-ui, sans-serif`;
    context.fillText('DIGITAL VINYL · 33⅓', c, c + label * 0.5);
    // The marker a DJ watches to count rotations.
    context.fillStyle = 'rgba(255, 255, 255, 0.85)';
    context.fillRect(c + label * 0.55, c - label * 0.04, label * 0.4, label * 0.08);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  });
}

/** Rows of strobe dots for the platter's rim, wrapped round it. */
export function strobeTexture(rimColor: string): Texture {
  return cached(`strobe:${rimColor}`, () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 64;
    const context = canvas.getContext('2d')!;
    context.fillStyle = rimColor;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = 'rgba(235, 235, 240, 0.9)';
    // Four rows, with slightly different spacings, as a real strobe ring has for each speed and pitch.
    [44, 46, 48, 50].forEach((count, row) => {
      const y = 8 + row * 15;
      const step = canvas.width / count;
      for (let i = 0; i < count; i += 1) context.fillRect(i * step + step * 0.25, y, step * 0.5, 7);
    });
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = RepeatWrapping;
    return texture;
  });
}
