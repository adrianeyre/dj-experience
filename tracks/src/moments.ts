/**
 * The bundled Tracks' authored Music Moments (ADR-0060): each arrangement
 * already knows where its sections start and what plays in them, so it says
 * where the crowd should react, bar by bar, and the Tracks are never
 * analysed for it. These are also the ground truth the detector is tested
 * against.
 *
 * - **Breakdown:** the first bar of a section without the kick, after one with it.
 * - **Build:** the bar a riser starts, `risers.bars` before the end of a section that leads into a Drop.
 * - **Drop:** the first bar of a `drop` section that brings the kick back. A `drop` section over a kick that kept playing
 *   (a hip-hop chorus) has no jump in energy, so it's no Drop (ADR-0027); what it adds can make it a Lead In.
 * - **Bass Back:** the kick and bass coming back after a Breakdown, in a section that isn't a Drop.
 * - **Lead In:** a hook (a lead, an arp or rhythmic chords, not a held pad) coming in over the kick that was already playing.
 */
import { type AuthoredMoment } from '../../packages/audio-engine/src/analysis/moments.ts';
import type { SectionKind } from './compose.ts';
import type { TrackSpec } from './specs.ts';

/** A chord layer held through the whole bar is a pad: atmosphere, not a hook. */
const PAD_RHYTHM = /^X-+$/;

/** The Music Moments in a Track's arrangement, by bar, sorted. */
export function authoredMoments(spec: Pick<TrackSpec, 'sections' | 'style'>): AuthoredMoment[] {
  const { style } = spec;
  const kickIn = (kind: SectionKind) => style.drums.some((layer) => (layer.sound === 'kick' || layer.sound === 'boom') && layer.in.includes(kind));
  const bassIn = (kind: SectionKind) => style.bass.some((layer) => layer.in.includes(kind));
  const hooksIn = (kind: SectionKind) =>
    new Set([
      ...style.leads.flatMap((layer, index) => (layer.in.includes(kind) ? [`lead-${index}`] : [])),
      ...style.arps.flatMap((layer, index) => (layer.in.includes(kind) ? [`arp-${index}`] : [])),
      ...style.chords.flatMap((layer, index) => (layer.in.includes(kind) && !PAD_RHYTHM.test(layer.rhythm.replaceAll(' ', '')) ? [`chords-${index}`] : [])),
    ]);

  const moments: AuthoredMoment[] = [];
  let start = 0;
  let brokenDown = false;
  spec.sections.forEach((section, index) => {
    const previous = spec.sections[index - 1];
    const next = spec.sections[index + 1];
    if (previous) {
      const kick = kickIn(section.kind);
      const kickBefore = kickIn(previous.kind);
      if (kickBefore && !kick) {
        moments.push({ kind: 'breakdown', bar: start });
        brokenDown = true;
      } else if (section.kind === 'drop' && kick && !kickBefore) {
        moments.push({ kind: 'drop', bar: start });
        brokenDown = false;
      } else if (kick && bassIn(section.kind) && brokenDown && !kickBefore) {
        moments.push({ kind: 'bass-back', bar: start });
        brokenDown = false;
      } else if (kick && kickBefore) {
        const before = hooksIn(previous.kind);
        if ([...hooksIn(section.kind)].some((hook) => !before.has(hook))) moments.push({ kind: 'lead-in', bar: start });
      }
    }
    // A riser through the last bars of a section that leads into a Drop.
    const riserBars = style.risers.bars;
    if (next?.kind === 'drop' && riserBars > 0 && style.risers.endOf.includes(section.kind)) {
      const bar = start + section.bars - riserBars;
      if (bar > start) moments.push({ kind: 'build', bar });
    }
    start += section.bars;
  });
  return moments.toSorted((a, b) => a.bar - b.bar);
}
