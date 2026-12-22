import { DECK_IDS, SAMPLER_IDS, type DeckId, type SamplerId } from '@dj-experience/audio-engine';
import {
  CHALLENGES,
  describeFailure,
  describeGoal,
  DIFFICULTY_LABELS,
  findChallenge,
  MODE_LABELS,
  PICKABLE_MODES,
  REPUTATION_MAX,
  REPUTATION_PRIORITY_LABELS,
  topPriorities,
  venueReputation,
  type Availability,
  type Mode,
  type Progress,
} from '@dj-experience/game';
import { useId, type ReactNode } from 'react';
import { game, useSetState } from '../game.ts';
import { DECK_MODELS, MIXER_MODELS, SAMPLER_MODELS } from '../gear/load.ts';
import { ProgressPanel } from '../progress/ProgressPanel.tsx';
import { useProgress } from '../progress/progress.ts';
import { hrefFor } from '../router.ts';
import {
  gearAvailability,
  isVenueId,
  playedBooth,
  playedDifficulty,
  setSetup,
  useSetSetup,
  venueAvailability,
  venueChoices,
  type VenueChoice,
} from '../set-setup.ts';
import { updateSettings, useSettings } from '../settings/settings.ts';
import { TUTORIAL_TRACKS } from '../tutorial/tracks.ts';
import { Select } from '../ui/Select.tsx';
import { VENUE_NAMES } from '../venue/venues.ts';
import { CosmeticsPicker } from './CosmeticsPicker.tsx';
import { DailyChallengePanel } from './DailyChallengePanel.tsx';
import { ArrowIcon, LockIcon, ModeIcon } from './icons.tsx';

/** What each Mode is, for the Mode picker (PRD §8.1). */
export const MODE_DESCRIPTIONS: Record<(typeof PICKABLE_MODES)[number], string> = {
  career: 'Start at a house party and work up to the festival headline slot. Your Score earns XP, which unlocks gear and Venues.',
  challenge: 'Play for a goal, such as keeping Crowd Energy high or blending three Tracks without a Trainwreck.',
  dailyChallenge: 'A new challenge every day with two bundled Tracks, the same for everyone. Beat your best Score for the day.',
  freePlay: 'A sandbox with every piece of gear and every Venue unlocked. No Score, XP or Reputation, but the crowd and the lights still react.',
  tutorial: 'Learn to beat match, one step at a time, with two bundled Tracks.',
};

const DECK_MODEL_LABELS: Record<DeckId, string> = { left: 'Left Deck Model', right: 'Right Deck Model' };
const SAMPLER_LABELS: Record<SamplerId, string> = { left: 'Left sampler', right: 'Right sampler' };
/** The value of a sampler picker's empty choice. */
const NO_SAMPLER = '';

/** "a lively crowd and landed Drops" */
const listOf = (items: readonly string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? ''));

/** "the Club" → "The Club", for the start of a line. */
const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Why a choice can't be picked, if it can't. */
function lockText(status: Availability): string | null {
  return status.status === 'unlocked' ? null : status.how;
}

/** A column's heading: its step number, then the group's name. The number is decoration; the name is what's announced. */
function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <>
      <span className="night-step" aria-hidden="true">
        {n}
      </span>
      {children}
    </>
  );
}

/** The Tutorial, offered on the player's first launch (PRD §8.5) until they start it or say not now. */
function TutorialOffer() {
  const { tutorialOffered } = useSettings();
  const heading = useId();
  if (tutorialOffered) return null;
  return (
    <section className="tutorial-offer" aria-labelledby={heading}>
      <h2 id={heading}>New to DJing?</h2>
      <p>The Tutorial teaches you to beat match, one step at a time. It takes about five minutes.</p>
      <div className="tutorial-offer-actions">
        <button
          type="button"
          className="primary"
          onClick={() => {
            updateSettings({ tutorialOffered: true });
            game.startMode('tutorial');
          }}
        >
          Start the Tutorial
        </button>
        <button type="button" onClick={() => updateSettings({ tutorialOffered: true })}>
          Not now
        </button>
      </div>
    </section>
  );
}

/** The Modes as a list, each with an icon; what the picked one means shows beneath. */
function ModePicker({ mode }: { mode: Mode }) {
  const about = useId();
  const picked = PICKABLE_MODES.find((id) => id === mode) ?? PICKABLE_MODES[0];
  return (
    <fieldset className="mode-picker">
      <legend>
        <Step n={1}>Mode</Step>
      </legend>
      <div className="mode-list">
        {PICKABLE_MODES.map((id) => (
          <label key={id} className="mode-option" data-checked={id === mode}>
            <input
              type="radio"
              name="mode"
              value={id}
              checked={id === mode}
              aria-describedby={id === mode ? about : undefined}
              onChange={() => setSetup.update({ mode: id })}
            />
            <ModeIcon mode={id} />
            <span className="mode-option-name">{MODE_LABELS[id]}</span>
          </label>
        ))}
      </div>
      <p id={about} className="mode-about">
        {MODE_DESCRIPTIONS[picked]}
      </p>
    </fieldset>
  );
}

/** The challenge to play for, in Challenge Mode (#80): a dropdown, with the picked one's goal and what fails it. */
function ChallengePicker({ challengeId }: { challengeId: string }) {
  const label = useId();
  const detail = useId();
  const challenge = findChallenge(challengeId) ?? CHALLENGES[0]!;
  return (
    <div className="night-field challenge-picker">
      <span id={label} className="night-field-label">
        Challenge
      </span>
      <Select
        aria-labelledby={label}
        aria-describedby={detail}
        value={challenge.id}
        options={CHALLENGES.map((option) => ({ value: option.id, label: option.name, detail: `${describeGoal(option.goal)}.` }))}
        onChange={(id) => setSetup.update({ challengeId: id })}
      />
      <p id={detail} className="night-field-hint">
        {describeGoal(challenge.goal)}. Fails on: {challenge.failures.map((failure) => describeFailure(failure).toLowerCase()).join(', ')}.
      </p>
    </div>
  );
}

/**
 * The Venues, compact enough to see at once: the Career's ladder in order
 * from a house party to the festival headline, then the Venues off it. Each
 * shows the player's Reputation there (#76) or, if it's locked, how to unlock
 * it (PRD §8.1). A Seasonal Venue can be picked only when it's open (#119).
 * In Free Play every built Venue is unlocked. What the picked Venue is like,
 * and what its crowd cares about, shows beneath.
 */
function VenuePicker({ mode, venue, progress }: { mode: Mode; venue: string; progress: Progress }) {
  const career = mode === 'career';
  const { venue: loaded } = useSetState();
  const about = useId();
  const choices = venueChoices();
  const picked = choices.find((choice) => choice.id === venue);
  const priorities = loaded && loaded.id === venue ? topPriorities(loaded.priorities) : [];
  const renderChoice = (choice: VenueChoice) => {
    const status = venueAvailability(choice.id, mode, progress);
    const locked = lockText(status);
    const reputation = venueReputation(progress, choice.id);
    const checked = choice.id === venue;
    return (
      <li key={choice.id} data-status={status.status} data-venue={choice.id}>
        <label className="venue-option" data-checked={checked}>
          <input
            type="radio"
            name="venue"
            value={choice.id}
            checked={checked}
            disabled={status.status !== 'unlocked'}
            aria-describedby={`venue-${choice.id}-detail${checked ? ` ${about}` : ''}`}
            onChange={() => {
              if (isVenueId(choice.id)) setSetup.update({ venue: choice.id });
            }}
          />
          <span className="venue-option-name">
            {choice.rung !== null && <span className="venue-rung">{choice.rung}</span>}
            <span className="venue-option-title">{capitalise(choice.name)}</span>
            {choice.season && <span className="venue-season">Seasonal</span>}
          </span>
          {locked ? (
            <span id={`venue-${choice.id}-detail`} className="venue-option-detail venue-locked">
              <LockIcon />
              {locked}
            </span>
          ) : (
            <span id={`venue-${choice.id}-detail`} className="venue-option-detail venue-reputation">
              <span>
                Reputation <strong>{reputation}</strong>
                <span className="muted">/{REPUTATION_MAX}</span>
              </span>
              <meter className="reputation-meter" min={0} max={REPUTATION_MAX} value={reputation} aria-label={`Reputation at ${choice.name}`} />
            </span>
          )}
        </label>
      </li>
    );
  };
  return (
    <fieldset className="venue-picker">
      <legend>
        <Step n={2}>{career ? 'Career: the Venue ladder' : 'Venue'}</Step>
      </legend>
      <div className="venue-groups">
        <div className="venue-group">
          <h3 className="night-subheading">{career ? 'The ladder' : 'The Career Venues'}</h3>
          <ol className="venue-list venue-ladder">{choices.filter((choice) => choice.rung !== null).map(renderChoice)}</ol>
        </div>
        <div className="venue-group">
          <h3 className="night-subheading venue-more-heading">{career ? 'Off the ladder' : 'More Venues'}</h3>
          <ul className="venue-list venue-more">{choices.filter((choice) => choice.rung === null).map(renderChoice)}</ul>
        </div>
      </div>
      {picked && (
        <p id={about} className="venue-about">
          <strong>{capitalise(picked.name)}</strong>
          {picked.blurb && <> · {picked.blurb}</>}
          {priorities.length > 0 && (
            <span className="career-hint">
              {' '}
              The crowd at {loaded!.name} cares most about {listOf(priorities.map((priority) => REPUTATION_PRIORITY_LABELS[priority]))}.
            </span>
          )}
        </p>
      )}
    </fieldset>
  );
}

/**
 * The Booth builder (PRD §3.1, #81): a Deck Model for each Deck, a Mixer
 * Model, and optionally a Sampler Model in each sampler slot either side of
 * the Decks (#177), each picked on its own from a dropdown and empty by
 * default. Locked gear is listed in each dropdown, greyed out, with how to
 * unlock it; in Free Play it's all unlocked. The 3D Booth changes as the
 * player picks.
 */
function BoothBuilder({ mode, progress }: { mode: Mode; progress: Progress }) {
  const setup = useSetSetup();
  const ids = useId();
  const gearOptions = (models: typeof DECK_MODELS | typeof MIXER_MODELS | typeof SAMPLER_MODELS) =>
    models.map((model) => {
      const lock = lockText(gearAvailability(model.id, mode, progress));
      return { value: model.id, label: model.name, disabled: lock !== null, detail: lock ?? undefined };
    });
  const lockedCount = [...DECK_MODELS, ...MIXER_MODELS, ...SAMPLER_MODELS].filter((model) => gearAvailability(model.id, mode, progress).status !== 'unlocked').length;
  return (
    <fieldset className="booth-builder" aria-describedby={`${ids}-note`}>
      <legend>
        <Step n={3}>Booth</Step>
        <span id={`${ids}-note`} className="legend-note" aria-hidden="true">
          {mode === 'freePlay'
            ? 'Free Play: all gear and Venues unlocked'
            : lockedCount > 0
              ? `${lockedCount} more ${lockedCount === 1 ? 'piece' : 'pieces'} of gear to unlock`
              : 'All your gear is unlocked'}
        </span>
      </legend>
      <div className="booth-builder-fields">
        {DECK_IDS.map((deck) => (
          <div key={deck} className="night-field">
            <label id={`${ids}-${deck}`} htmlFor={`${ids}-${deck}-select`} className="night-field-label">
              {DECK_MODEL_LABELS[deck]}
            </label>
            <Select
              id={`${ids}-${deck}-select`}
              aria-labelledby={`${ids}-${deck}`}
              value={setup.booth.decks[deck]}
              options={gearOptions(DECK_MODELS)}
              onChange={(id) => setSetup.update({ decks: { [deck]: id } })}
            />
          </div>
        ))}
        <div className="night-field">
          <label id={`${ids}-mixer`} htmlFor={`${ids}-mixer-select`} className="night-field-label">
            Mixer Model
          </label>
          <Select
            id={`${ids}-mixer-select`}
            aria-labelledby={`${ids}-mixer`}
            value={setup.booth.mixer}
            options={gearOptions(MIXER_MODELS)}
            onChange={(id) => setSetup.update({ mixer: id })}
          />
        </div>
        {/* The two sampler slots share a row: one each side of the Decks. */}
        <div className="night-field night-field-samplers" role="group" aria-labelledby={`${ids}-samplers`}>
          <span id={`${ids}-samplers`} className="night-field-label">
            Samplers
          </span>
          <div className="night-field-pair">
            {SAMPLER_IDS.map((side) => (
              <div key={side} className="night-field-side">
                <label id={`${ids}-sampler-${side}`} htmlFor={`${ids}-sampler-${side}-select`} className="night-field-caption">
                  {SAMPLER_LABELS[side]}
                </label>
                <Select
                  id={`${ids}-sampler-${side}-select`}
                  aria-labelledby={`${ids}-sampler-${side}`}
                  value={setup.booth.samplers?.[side] ?? NO_SAMPLER}
                  options={[{ value: NO_SAMPLER, label: 'None' }, ...gearOptions(SAMPLER_MODELS)]}
                  onChange={(id) => setSetup.update({ samplers: { [side]: id === NO_SAMPLER ? null : id } })}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </fieldset>
  );
}

/** The Tutorial in place of the Venue and the Booth: it always uses the starting Booth in the Club. */
function TutorialAbout() {
  return (
    <section className="tutorial-about" aria-label="About the Tutorial">
      <h3 className="night-subheading">The Tutorial</h3>
      <ol className="tutorial-steps">
        <li>Load “{TUTORIAL_TRACKS.first.title}” and play it to the crowd.</li>
        <li>Cue “{TUTORIAL_TRACKS.second.title}” in your headphones.</li>
        <li>Match its tempo, then nudge it into phase.</li>
        <li>Blend it in with the EQ and the crossfader.</li>
      </ol>
      <p className="muted">It uses the starting Booth in the Club, and a forgiving crowd.</p>
    </section>
  );
}

/** What the night will be, above the start button: the Mode, the Venue and the Difficulty, which is changed in Settings. */
function NightSummary({ mode }: { mode: Mode }) {
  const setup = useSetSetup();
  const { difficulty } = useSettings();
  const { venue } = playedBooth(setup);
  const played = playedDifficulty(mode, difficulty);
  const fixed = mode === 'tutorial' || mode === 'dailyChallenge';
  return (
    <dl className="night-summary">
      <div>
        <dt>Mode</dt>
        <dd>{MODE_LABELS[mode]}</dd>
      </div>
      <div>
        <dt>Venue</dt>
        <dd>{capitalise(VENUE_NAMES[venue])}</dd>
      </div>
      <div>
        <dt>Difficulty</dt>
        <dd>
          {DIFFICULTY_LABELS[played]}
          {!fixed && (
            <>
              {' '}
              <a href={hrefFor('/settings')} className="night-summary-change">
                Change<span className="visually-hidden"> the Difficulty in Settings</span>
              </a>
            </>
          )}
        </dd>
      </div>
    </dl>
  );
}

/**
 * The "Set up your night" page before a Set: a full-screen page laid out so
 * every choice is in view at once on a laptop or desktop. Across the top, the
 * title and the player's XP. Then three columns, in the order the player
 * decides: (1) the Mode, and the challenge in Challenge Mode; (2) the Venue,
 * or today's Daily Challenge; (3) the Booth's gear, Decks, Mixer and
 * samplers, then (4) the Cosmetics. The
 * Tutorial fills the last two with what it covers. Along the bottom, what the
 * night will be and the start button. On a small screen the columns stack and
 * the page scrolls, with the start button pinned to the bottom. The Difficulty
 * and the photosensitivity options are on the Settings page.
 */
export function SetMenu({ starting }: { starting: boolean }) {
  const setup = useSetSetup();
  const progress = useProgress();
  const title = useId();
  const { mode } = setup;
  const tutorial = mode === 'tutorial';
  const daily = mode === 'dailyChallenge';
  return (
    <div className="set-menu night" role="region" aria-labelledby={title} data-mode={mode}>
      <header className="night-top">
        <div className="night-heading">
          <p className="night-eyebrow">Before the doors open</p>
          <h2 id={title} className="set-menu-title">
            Set up your night
          </h2>
        </div>
        <ProgressPanel />
      </header>

      <div className="night-grid">
        <div className="night-col night-col-mode">
          <TutorialOffer />
          <ModePicker mode={mode} />
          {mode === 'challenge' && <ChallengePicker challengeId={setup.challengeId} />}
        </div>

        {tutorial ? (
          <div className="night-col night-col-wide">
            <TutorialAbout />
          </div>
        ) : (
          <>
            <div className="night-col night-col-venue">
              {daily ? <DailyChallengePanel /> : <VenuePicker mode={mode} venue={setup.venue} progress={progress} />}
            </div>
            <div className="night-col night-col-booth">
              <BoothBuilder mode={mode} progress={progress} />
              <CosmeticsPicker progress={progress} step={<Step n={4}>Cosmetics</Step>} />
            </div>
          </>
        )}
      </div>

      <footer className="set-menu-actions night-actions">
        <NightSummary mode={mode} />
        <div className="night-start">
          <p className="muted">Sound starts when you press the button. Load Tracks with each Deck’s LOAD button.</p>
          <button
            type="button"
            className="primary start-button"
            disabled={starting}
            onClick={() => {
              // Starting the Tutorial from the menu counts as it having been offered.
              if (tutorial) updateSettings({ tutorialOffered: true });
              game.startNight();
            }}
          >
            {starting ? 'Starting…' : tutorial ? 'Start the Tutorial' : 'Start the night'}
            {!starting && <ArrowIcon />}
          </button>
        </div>
      </footer>
    </div>
  );
}
