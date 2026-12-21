import {
  ACHIEVEMENTS,
  COSMETIC_SLOT_LABELS,
  COSMETICS,
  cosmeticRequirement,
  cosmeticsInMenuOrder,
  isCosmeticUnlocked,
  wearCosmetic,
  wornCosmetics,
  type Cosmetic,
  type Progress,
} from '@dj-experience/game';
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { drawPreviews, previewKey, PREVIEW_SIZE } from './cosmetic-preview.ts';
import { updateSettings, useSettings } from '../settings/settings.ts';
import { LockIcon } from './icons.tsx';

/** Like with like: every trim together, then the tapes, the headphones, the mirror balls and the confetti. */
const MENU_COSMETICS = cosmeticsInMenuOrder();

const achievementName = (id: string) => ACHIEVEMENTS.find((achievement) => achievement.id === id)?.name ?? null;

/** Every Cosmetic's 3D preview, drawn once after the menu first shows; empty without WebGL. */
function useCosmeticPreviews(): ReadonlyMap<string, string> {
  const [previews, setPreviews] = useState<ReadonlyMap<string, string>>(() => new Map());
  useEffect(() => {
    // After the menu has painted, so drawing them never holds it up.
    const timer = setTimeout(() => setPreviews(drawPreviews(COSMETICS.map((cosmetic) => cosmetic.look))), 0);
    return () => clearTimeout(timer);
  }, []);
  return previews;
}

/** A small swatch of what a Cosmetic looks like, from its colours. */
function swatchStyle({ look }: Cosmetic): CSSProperties {
  switch (look.kind) {
    case 'boothTrim':
    case 'headphones':
      return { background: look.colour };
    case 'boothTape':
      return { background: `repeating-linear-gradient(135deg, ${look.colours[0]} 0 5px, ${look.colours[1]} 5px 10px)` };
    case 'mirrorBall':
      return { background: 'conic-gradient(from 30deg, #f4f4f8, #9aa0ad, #ffffff, #7d8391, #e6e7ee, #9aa0ad, #f4f4f8)' };
    case 'confetti':
      return { background: `conic-gradient(${look.colours.map((colour, index) => `${colour} ${(index / look.colours.length) * 100}% ${((index + 1) / look.colours.length) * 100}%`).join(', ')})` };
  }
}

/**
 * The Cosmetics on the menu (#120): each one, a 3D preview of what it is (a
 * flat swatch of its colours where there's no WebGL),
 * and either a box to wear it or how to unlock it. One per slot is worn, so
 * wearing one takes off whatever was in its slot (the Neon Booth trim and the
 * Hazard tape both go along the Booth's front). Similar ones are listed
 * together, each kind in unlock order. They show on the Booth or in
 * the Venue once the night starts.
 */
export function CosmeticsPicker({ progress, step = 'Cosmetics' }: { progress: Progress; step?: ReactNode }) {
  const { cosmetics } = useSettings();
  const note = useId();
  const worn = new Set(wornCosmetics(cosmetics, progress).map((cosmetic) => cosmetic.id));
  const previews = useCosmeticPreviews();
  return (
    <fieldset className="cosmetics-picker" aria-describedby={note}>
      <legend>
        {step}
        <span id={note} className="legend-note" aria-hidden="true">
          One per slot
        </span>
      </legend>
      <ul className="cosmetics-list">
        {MENU_COSMETICS.map((cosmetic) => {
          const unlocked = isCosmeticUnlocked(progress, cosmetic);
          const on = worn.has(cosmetic.id);
          return (
            <li key={cosmetic.id} data-cosmetic={cosmetic.id} data-status={unlocked ? 'unlocked' : 'locked'}>
              <label className="cosmetic-option" data-checked={on}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!unlocked}
                  aria-describedby={`cosmetic-${cosmetic.id}-detail`}
                  onChange={(event) => updateSettings({ cosmetics: wearCosmetic(cosmetics, cosmetic.id, event.currentTarget.checked) })}
                />
                {previews.has(previewKey(cosmetic.look)) ? (
                  <img
                    className="cosmetic-preview"
                    src={previews.get(previewKey(cosmetic.look))}
                    width={PREVIEW_SIZE.width}
                    height={PREVIEW_SIZE.height}
                    alt=""
                    data-cosmetic-preview={cosmetic.id}
                  />
                ) : (
                  <span className="cosmetic-swatch" style={swatchStyle(cosmetic)} aria-hidden="true" />
                )}
                <span className="cosmetic-name">
                  {cosmetic.name} <span className="cosmetic-slot">{COSMETIC_SLOT_LABELS[cosmetic.slot]}</span>
                </span>
                <span id={`cosmetic-${cosmetic.id}-detail`} className="cosmetic-detail">
                  {!unlocked && <LockIcon />}
                  {unlocked ? cosmetic.description : cosmeticRequirement(cosmetic, achievementName)}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
