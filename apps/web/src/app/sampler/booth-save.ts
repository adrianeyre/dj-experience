/**
 * The Booth, saved (#185, ADR-0057): the Booth choice (Deck Models, Mixer
 * Model and the Sampler Models in the sampler slots), with each Sampler Model
 * unit's kit, Step Sequencer pattern and the names of its own samples (#184).
 * It's one record, `booth`, in the `progress` collection (schema 3), so it
 * goes in progress files too, and it's restored as the app opens, ready for
 * the next Set.
 *
 * Each unit is saved by side, whether or not a Sampler Model stands there, as
 * the engine keeps both units either way (ADR-0056). Saving follows each
 * change after a short pause, so dragging through a pattern writes once. The
 * Booth's picks are checked again as they're restored: a Sampler Model
 * that's locked in the Mode now leaves its slot empty, but its unit's pattern
 * stays saved. The player's own picks are what's saved, not the Mode's
 * starting gear standing in for a locked one: the Mode isn't saved, so a
 * Free Play Booth restored in a Career comes back when Free Play is picked.
 */
import {
  DEFAULT_SAMPLER_UNIT,
  DECK_IDS,
  isSamplerKit,
  isSteps,
  KIT_PADS,
  NO_SAMPLES,
  SAMPLER_IDS,
  type Engine,
  type SamplerId,
  type SamplerKit,
} from '@dj-experience/audio-engine';
import type { BoothChoice } from '../gear/booth.ts';
import type { SetupStore } from '../set-setup.ts';
import type { Repository } from '../storage/repository.ts';
import type { PadSamplesStore } from './pad-samples.ts';

/** The `progress` record the Booth is saved under. */
export const BOOTH_RECORD = 'booth';

/** One Sampler Model unit, saved: its kit, its pattern and the file name of its own sample on each pad, or null. */
export interface SavedSamplerUnit {
  kit: SamplerKit;
  steps: readonly string[];
  samples: readonly (string | null)[];
}

export interface SavedBooth {
  choice: BoothChoice;
  units: Readonly<Record<SamplerId, SavedSamplerUnit>>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

function parseChoice(value: unknown): BoothChoice | null {
  if (!isRecord(value) || !isRecord(value['decks']) || !isId(value['mixer'])) return null;
  const decks = value['decks'];
  if (!DECK_IDS.every((deck) => isId(decks[deck]))) return null;
  const choice: BoothChoice = { decks: { left: decks['left'] as string, right: decks['right'] as string }, mixer: value['mixer'] };
  const samplers: Partial<Record<SamplerId, string>> = {};
  if (isRecord(value['samplers'])) for (const side of SAMPLER_IDS) if (isId(value['samplers'][side])) samplers[side] = value['samplers'][side];
  return Object.keys(samplers).length > 0 ? { ...choice, samplers } : choice;
}

function parseUnit(value: unknown): SavedSamplerUnit {
  const unit = isRecord(value) ? value : {};
  const samples = unit['samples'];
  return {
    kit: isSamplerKit(unit['kit']) ? unit['kit'] : DEFAULT_SAMPLER_UNIT.kit,
    steps: isSteps(unit['steps']) ? [...unit['steps']] : DEFAULT_SAMPLER_UNIT.steps,
    samples:
      Array.isArray(samples) && samples.length === KIT_PADS ? samples.map((name: unknown) => (typeof name === 'string' && name !== '' ? name : null)) : NO_SAMPLES,
  };
}

/** Reads a saved Booth, keeping what's sound: a unit with a broken pattern or kit falls back to how units start. Null if there's no Booth choice in it. */
export function parseSavedBooth(value: unknown): SavedBooth | null {
  if (!isRecord(value)) return null;
  const choice = parseChoice(value['choice']);
  if (!choice) return null;
  const units = isRecord(value['units']) ? value['units'] : {};
  return { choice, units: { left: parseUnit(units['left']), right: parseUnit(units['right']) } };
}

export interface BoothSaveOptions {
  engine: Engine;
  setup: SetupStore;
  samples: PadSamplesStore;
  /** How long after the last change it saves. */
  delayMs?: number;
}

export interface BoothSave {
  /** Reads the saved Booth and puts it back (picks, kits, patterns and own samples), then saves every later change. */
  load(repository: Repository): Promise<void>;
  /** The Booth as it would be saved now. */
  current(): SavedBooth;
  /** Puts back an imported Booth and saves it at once. */
  replace(saved: SavedBooth): Promise<void>;
  /** Saves now if a change is waiting. */
  flush(): Promise<void>;
}

export function createBoothSave({ engine, setup, samples, delayMs = 250 }: BoothSaveOptions): BoothSave {
  let repository: Repository | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let applying = false;
  /** The player's own picks, kept while a Mode puts starting gear in place of a locked one. */
  let picks: BoothChoice = structuredClone(setup.get().booth);
  /** The setup last seen, to tell which picks a change made. */
  let seen = setup.get();

  /** Takes in a setup change: a new Mode puts the player's picks back (checked against its unlocks); any other change is the player picking. */
  const follow = () => {
    const next = setup.get();
    if (next === seen) return;
    const before = seen;
    seen = next;
    if (next.mode !== before.mode) {
      offer(picks);
      return;
    }
    const decks = { ...picks.decks };
    for (const deck of DECK_IDS) if (next.booth.decks[deck] !== before.booth.decks[deck]) decks[deck] = next.booth.decks[deck];
    const mixer = next.booth.mixer !== before.booth.mixer ? next.booth.mixer : picks.mixer;
    const samplers: Partial<Record<SamplerId, string>> = {};
    for (const side of SAMPLER_IDS) {
      const id = next.booth.samplers?.[side] !== before.booth.samplers?.[side] ? next.booth.samplers?.[side] : picks.samplers?.[side];
      if (id) samplers[side] = id;
    }
    picks = Object.keys(samplers).length > 0 ? { decks, mixer, samplers } : { decks, mixer };
    schedule();
  };
  /** Offers picks to the setup, which keeps those unlocked in its Mode. */
  const offer = (choice: BoothChoice) => {
    const { decks, mixer, samplers } = choice;
    setup.update({ decks, mixer, samplers: { left: samplers?.left ?? null, right: samplers?.right ?? null } });
    seen = setup.get();
  };

  const current = (): SavedBooth => {
    const { units } = engine.getSnapshot().sampler;
    const names = samples.names();
    return {
      choice: structuredClone(picks),
      units: {
        left: { kit: units.left.kit, steps: [...units.left.steps], samples: names.left },
        right: { kit: units.right.kit, steps: [...units.right.steps], samples: names.right },
      },
    };
  };
  const save = () => repository?.set('progress', BOOTH_RECORD, current()) ?? Promise.resolve();
  const schedule = () => {
    if (!repository || applying) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void save();
    }, delayMs);
  };

  /** Puts a saved Booth back: the picks (checked against the Mode's unlocks), each unit's kit and pattern, and its own samples. */
  const apply = async (saved: SavedBooth): Promise<void> => {
    applying = true;
    try {
      picks = structuredClone(saved.choice);
      offer(picks);
      const had = samples.names();
      for (const side of SAMPLER_IDS) {
        const unit = saved.units[side];
        engine.send({ type: 'sampler.setKit', sampler: side, kit: unit.kit });
        engine.send({ type: 'sampler.setSteps', sampler: side, steps: unit.steps });
        // A pad with no sample in the saved Booth gets its kit sound back.
        for (let pad = 0; pad < KIT_PADS; pad += 1) if (had[side][pad] && !unit.samples[pad]) await samples.clear(side, pad);
      }
      await samples.restore({ left: saved.units.left.samples, right: saved.units.right.samples });
    } finally {
      applying = false;
    }
  };

  return {
    async load(from) {
      const saved = parseSavedBooth(await from.get('progress', BOOTH_RECORD));
      if (saved) await apply(saved);
      else picks = structuredClone(setup.get().booth);
      repository = from;
      seen = setup.get();
      setup.subscribe(follow);
      samples.subscribe(schedule);
      engine.subscribe((event) => {
        if (event.type === 'SamplerChanged' && event.sampler) schedule();
      });
    },
    current,
    async replace(saved) {
      await apply(saved);
      if (timer) clearTimeout(timer);
      timer = null;
      await save();
    },
    async flush() {
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
      await save();
    },
  };
}
