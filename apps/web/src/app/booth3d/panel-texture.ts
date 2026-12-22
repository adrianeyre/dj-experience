/**
 * The printed top panel of a model: section outlines, each control's label,
 * and the model's original brand mark and name (ADR-0023), drawn once onto a
 * canvas used as the panel's texture. A model drawn from its 3D asset has its
 * own panel surface, so only the print is drawn, on a transparent canvas
 * laid over it.
 */
import type { ControlManifest, GearManifest, PanelPrint } from '../gear/manifest.ts';

/** Texture pixels per metre of panel: about 3 px per millimetre, so labels stay crisp at arm's length. */
export const PANEL_PIXELS_PER_METRE = 3200;

/** The largest panel texture a model may have, along either side (the per-model texture budget). */
export const MAX_PANEL_TEXTURE_PIXELS = 2048;

/** A panel's texture size in pixels. */
export function panelTextureSize(model: GearManifest): { width: number; height: number } {
  const [width, , depth] = model.body.size;
  return { width: Math.round(width * PANEL_PIXELS_PER_METRE), height: Math.round(depth * PANEL_PIXELS_PER_METRE) };
}

/** How far behind a control (away from the player) its label is printed, if the manifest doesn't say. */
function defaultLabelAt(control: ControlManifest): [number, number] {
  if (control.type === 'tonearm') return [control.at[0], control.at[1] + 0.03];
  const mesh = control.mesh;
  const depth =
    control.type === 'jog'
      ? control.radius * 2
      : mesh.primitive === 'box' || mesh.primitive === 'roundedBox'
          ? mesh.size[2]
          : mesh.radius * 2 * (mesh.primitive === 'knob' ? 1.18 : 1);
  return [control.at[0], control.at[1] - depth / 2 - 0.0055];
}

function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

/**
 * The brand mark: a ring broken by a stylus-like slash, beside the brand in
 * wide capitals. An original design for the game's fictional gear maker; it
 * imitates no real manufacturer's logo.
 */
export function drawLogo(context: CanvasRenderingContext2D, print: PanelPrint, x: number, y: number, widthPx: number): void {
  const size = widthPx * 0.22;
  const r = size / 2;
  context.save();
  context.lineWidth = Math.max(2, size * 0.14);
  context.strokeStyle = print.accent;
  context.beginPath();
  context.arc(x + r, y, r * 0.78, Math.PI * 0.15, Math.PI * 1.85);
  context.stroke();
  context.lineCap = 'round';
  context.beginPath();
  context.moveTo(x + r * 1.05, y + r * 0.1);
  context.lineTo(x + r * 1.95, y - r * 0.75);
  context.stroke();
  context.fillStyle = print.ink;
  context.font = `800 ${Math.round(size * 0.78)}px system-ui, sans-serif`;
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  context.letterSpacing = `${Math.round(size * 0.16)}px`;
  context.fillText(print.brand.toUpperCase(), x + size * 1.25, y + size * 0.04, widthPx - size * 1.3);
  context.restore();
}

export function drawPanel(model: GearManifest, { printOnly = false }: { printOnly?: boolean } = {}): HTMLCanvasElement {
  const [width, , depth] = model.body.size;
  const size = panelTextureSize(model);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const scale = PANEL_PIXELS_PER_METRE;
  const px = (x: number, z: number): [number, number] => [(x + width / 2) * scale, (z + depth / 2) * scale];
  const print = model.body.print;
  const ink = print?.ink ?? '#9a98a8';

  if (!printOnly) {
    context.fillStyle = model.body.panelColor;
    context.fillRect(0, 0, canvas.width, canvas.height);
    // A fine brushed grain, so large flat panels don't read as plastic sheets.
    context.globalAlpha = 0.035;
    context.fillStyle = '#ffffff';
    for (let row = 0; row < canvas.height; row += 3) {
      if ((row * 7919) % 13 < 5) context.fillRect(0, row, canvas.width, 1);
    }
    context.globalAlpha = 1;
  }

  // Section outlines group the controls, with their names along the top.
  context.lineWidth = Math.max(2, scale * 0.0006);
  for (const section of print?.sections ?? []) {
    const [x, y] = px(section.at[0] - section.size[0] / 2, section.at[1] - section.size[1] / 2);
    context.strokeStyle = ink;
    context.globalAlpha = 0.32;
    roundedRect(context, x, y, section.size[0] * scale, section.size[1] * scale, scale * 0.004);
    context.stroke();
    context.globalAlpha = 1;
    if (section.label) {
      context.fillStyle = print?.accent ?? ink;
      context.font = `700 ${Math.round(scale * 0.0042)}px system-ui, sans-serif`;
      context.textAlign = 'left';
      context.textBaseline = 'top';
      context.fillText(section.label.toUpperCase(), x + scale * 0.003, y + scale * 0.0025);
    }
  }

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = ink;
  context.font = `600 ${Math.round(scale * 0.0045)}px system-ui, sans-serif`;
  for (const control of model.controls) {
    if (!control.label) continue;
    const [x, y] = px(...(control.labelAt ?? defaultLabelAt(control)));
    context.fillText(control.label, x, y);
  }

  if (print) {
    const [x, y] = px(print.logoAt[0] - print.logoWidth / 2, print.logoAt[1]);
    drawLogo(context, print, x, y, print.logoWidth * scale);
    // The model's name, under the brand.
    context.fillStyle = ink;
    context.globalAlpha = 0.8;
    context.font = `600 ${Math.round(scale * 0.0048)}px system-ui, sans-serif`;
    context.textAlign = 'left';
    context.textBaseline = 'top';
    context.fillText(print.model.toUpperCase(), x, y + print.logoWidth * scale * 0.16);
    context.globalAlpha = 1;
  } else {
    // A model without printing still carries its name, along the front edge.
    context.fillStyle = '#6d6b7c';
    context.font = '700 14px system-ui, sans-serif';
    context.textAlign = 'right';
    context.fillText(model.name.toUpperCase(), canvas.width - 18, canvas.height - 14);
  }
  return canvas;
}
