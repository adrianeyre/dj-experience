import { DIFFICULTIES, DIFFICULTY_LABELS, type Difficulty } from '@dj-experience/game';
import { useId } from 'react';
import { useSetState } from '../game.ts';
import { Select } from '../ui/Select.tsx';
import { updateSettings, useSettings } from './settings.ts';

/** What each Difficulty means for the player (PRD §8.4). */
export const DIFFICULTY_DESCRIPTIONS: Record<Difficulty, string> = {
  forgiving: 'A relaxed crowd: room for a little drift, a long grace period before a Trainwreck, and Crowd Energy that falls slowly.',
  normal: 'Tighter beat matching, a shorter grace period, and a crowd that cools off faster.',
  tough: 'Beats must line up closely, a Clash becomes a Trainwreck after a second, and Crowd Energy drops fast.',
};

/**
 * The Difficulty setting (#71): changed on the Settings page, or in the
 * Booth's Settings panel, and saved with the other settings. A Set keeps the
 * Difficulty it started with, so the picker is locked while one runs.
 */
export function DifficultyPicker() {
  const { difficulty } = useSettings();
  const { phase } = useSetState();
  const hint = useId();
  const select = useId();
  const locked = phase === 'playing';
  return (
    <div className="difficulty-picker">
      <label htmlFor={select}>Difficulty</label>
      <Select
        id={select}
        value={difficulty}
        disabled={locked}
        aria-describedby={hint}
        options={DIFFICULTIES.map((id) => ({ value: id, label: DIFFICULTY_LABELS[id], detail: DIFFICULTY_DESCRIPTIONS[id] }))}
        onChange={(value: Difficulty) => updateSettings({ difficulty: value })}
      />
      <span id={hint} className="muted settings-hint">
        {locked ? `${DIFFICULTY_DESCRIPTIONS[difficulty]} You can change it before your next Set.` : DIFFICULTY_DESCRIPTIONS[difficulty]}
      </span>
    </div>
  );
}
