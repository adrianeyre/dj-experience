import { SAMPLER_KIT_LABELS, UNIT_EFFECT_LABELS, type SamplerUnitSnapshot } from '@dj-experience/audio-engine';
import { beatsText, SYNC_LABELS } from '../../hud/extras.ts';

/** A unit's state on one line: kit, level, Step Sequencer and Sync Source, then a Pad Roll, the effect when it's on, and own samples, if any. */
export function unitStateLine(snapshot: SamplerUnitSnapshot): string {
  const kit = `${SAMPLER_KIT_LABELS[snapshot.kit]} kit`;
  const level = `level ${Math.round(snapshot.level * 100)}%`;
  const programmed = snapshot.steps.reduce((count, row) => count + [...row].filter((cell) => cell === 'x').length, 0);
  const sequencer = !snapshot.playing ? 'Step Sequencer stopped' : snapshot.step === null ? 'Step Sequencer playing' : `Step Sequencer playing step ${snapshot.step + 1} of 16`;
  const extras: string[] = [];
  if (snapshot.roll) extras.push(`Pad Roll on pad ${snapshot.roll.pad + 1} at 1/${snapshot.roll.division}`);
  if (snapshot.effect.on) extras.push(`${UNIT_EFFECT_LABELS[snapshot.effect.type]} on (${beatsText(snapshot.effect.beats)} beat, depth ${Math.round(snapshot.effect.depth * 100)}%)`);
  const own = snapshot.samples.filter((name) => name !== null).length;
  if (own > 0) extras.push(`${own} own ${own === 1 ? 'sample' : 'samples'}`);
  return [`${kit}, ${level}, ${sequencer} (${programmed} ${programmed === 1 ? 'step' : 'steps'} set), Sync Source ${SYNC_LABELS[snapshot.sync]}`, ...extras].join(', ');
}
