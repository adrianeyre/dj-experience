import { expect, test, type Locator, type Page } from '@playwright/test';
import type { EngineCommandType } from '@dj-experience/audio-engine';
import { browserFixture, choose, openDebugPanel, snapshot, toneWav } from './helpers.ts';

/**
 * The Phase 1 2D UI, now the dev-only Engine Debug Panel (PRD §13), toggled
 * with the backquote key over the 3D Booth. Everything here is driven through
 * the panel's controls and checked against the engine snapshot, never
 * against state the UI keeps.
 */

/** Every engine command. Typed as a record so a new command fails typecheck until it is listed here. */
const ENGINE_COMMANDS: Record<EngineCommandType, true> = {
  'engine.start': true,
  'deck.load': true,
  'deck.play': true,
  'deck.pause': true,
  'deck.cue': true,
  'deck.seek': true,
  'deck.setTempo': true,
  'deck.setTempoRange': true,
  'deck.pitchBend': true,
  'deck.setKeyLock': true,
  'deck.setVinylMode': true,
  'deck.setReverse': true,
  'deck.setSlip': true,
  'deck.setPlatterSpeed': true,
  'deck.setCapabilities': true,
  'deck.jog': true,
  'deck.loopIn': true,
  'deck.loopOut': true,
  'deck.setLoop': true,
  'deck.loopExit': true,
  'deck.reloop': true,
  'deck.loopHalve': true,
  'deck.loopDouble': true,
  'deck.setHotCue': true,
  'deck.triggerHotCue': true,
  'deck.clearHotCue': true,
  'deck.sync': true,
  'deck.beatJump': true,
  'deck.beatLoop': true,
  'deck.setQuantize': true,
  'deck.tapTempo': true,
  'deck.shiftBeatGrid': true,
  'deck.setDownbeat': true,
  'deck.halveBpm': true,
  'deck.doubleBpm': true,
  'deck.addDrop': true,
  'deck.moveDrop': true,
  'deck.deleteDrop': true,
  'deck.setMoments': true,
  'deck.resetMoments': true,
  'mixer.setFader': true,
  'mixer.setTrim': true,
  'mixer.setEq': true,
  'mixer.setFilter': true,
  'mixer.setCrossfader': true,
  'mixer.setCrossfaderCurve': true,
  'mixer.setCrossfaderShape': true,
  'mixer.setCapabilities': true,
  'mixer.setEffect': true,
  'mixer.setEffectBeats': true,
  'mixer.setEffectTarget': true,
  'mixer.setEffectLevel': true,
  'mixer.setEffectOn': true,
  'mixer.setCue': true,
  'mixer.setCueMix': true,
  'mixer.setSplitCue': true,
  'mixer.setMasterLevel': true,
  'mixer.setRoom': true,
  'sampler.trigger': true,
  'sampler.setLevel': true,
  'sampler.setKit': true,
  'sampler.setSync': true,
  'sampler.setPlaying': true,
  'sampler.setStep': true,
  'sampler.clearSteps': true,
  'sampler.loadPreset': true,
  'sampler.setSteps': true,
  'sampler.startRoll': true,
  'sampler.stopRoll': true,
  'sampler.setEffect': true,
  'sampler.setEffectBeats': true,
  'sampler.setEffectDepth': true,
  'sampler.setEffectOn': true,
  'sampler.loadSample': true,
  'sampler.clearSample': true,
  'drumMachine.setOn': true,
  'drumMachine.setPattern': true,
  'drumMachine.setLevel': true,
  'mc.shout': true,
  'mc.setLevel': true,
};

async function openPrototype(page: Page): Promise<void> {
  await page.goto('/app/');
  await openDebugPanel(page);
}

async function startTheNight(page: Page): Promise<void> {
  await page.getByRole('dialog', { name: 'Engine Debug Panel' }).getByRole('button', { name: 'Start the night' }).click();
  await expect(page.getByRole('region', { name: 'Left Deck' })).toBeVisible();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
}

async function loadFixture(page: Page, deckName: string, fixtureName: string): Promise<void> {
  const fixture = await browserFixture(fixtureName);
  await page.getByLabel(`Choose a file for the ${deckName}`).setInputFiles({ name: fixture.fileName, mimeType: 'audio/wav', buffer: fixture.bytes });
  await expect(page.getByRole('region', { name: deckName }).getByTestId('track-name')).toHaveText(fixture.fileName);
}

/** Drags across the jog wheel from the given radius (as a fraction of its size), a quarter turn clockwise. */
async function dragJog(page: Page, jog: Locator, radius: number): Promise<void> {
  await jog.scrollIntoViewIfNeeded();
  const box = (await jog.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const r = box.width * radius;
  await page.mouse.move(cx + r, cy);
  await page.mouse.down();
  for (let step = 1; step <= 5; step += 1) {
    const angle = (step / 5) * (Math.PI / 2);
    await page.mouse.move(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
  }
  await page.mouse.up();
}

test.describe('Engine Debug Panel', () => {
  test('loads fixtures, plays both Decks and moves the crossfader', async ({ page }) => {
    await openPrototype(page);
    await startTheNight(page);
    await loadFixture(page, 'Left Deck', 'constant-120');
    await loadFixture(page, 'Right Deck', 'constant-128');

    const left = page.getByRole('region', { name: 'Left Deck' });
    const right = page.getByRole('region', { name: 'Right Deck' });
    const mixer = page.getByRole('region', { name: 'Mixer' });
    // Keep the speakers quiet; Channel levels sit before the master.
    await mixer.getByRole('slider', { name: 'Master' }).fill('0');

    await left.getByRole('button', { name: 'Play' }).click();
    await right.getByRole('button', { name: 'Play' }).click();
    await expect.poll(() => snapshot(page).then((s) => [s.decks.left.playing, s.decks.right.playing])).toEqual([true, true]);
    await expect.poll(() => snapshot(page).then((s) => Math.min(s.decks.left.positionSeconds, s.decks.right.positionSeconds))).toBeGreaterThan(0.5);
    await expect(left.getByRole('button', { name: 'Pause' })).toBeVisible();

    // Centred on the blend curve, both Decks are on the master.
    let { mixer: state } = await snapshot(page);
    expect(state.crossfader.position).toBe(0);
    expect(state.channels.left.audibleGain).toBeGreaterThan(0.5);
    expect(state.channels.right.audibleGain).toBeGreaterThan(0.5);

    const crossfader = mixer.getByRole('slider', { name: 'Crossfader' });
    await crossfader.fill('-1');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.crossfader.position)).toBe(-1);
    ({ mixer: state } = await snapshot(page));
    expect(state.channels.left.audibleGain).toBeCloseTo(1, 6);
    expect(state.channels.right.audibleGain).toBe(0);
    await expect(page.getByTestId('audible-gain-right')).toHaveText('0.00');

    await crossfader.fill('1');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.crossfader.position)).toBe(1);
    ({ mixer: state } = await snapshot(page));
    expect(state.channels.left.audibleGain).toBe(0);
    expect(state.channels.right.audibleGain).toBeCloseTo(1, 6);

    // Moving the crossfader never stops the Decks.
    const { decks } = await snapshot(page);
    expect([decks.left.playing, decks.right.playing]).toEqual([true, true]);
  });

  test('position and rate move smoothly, every frame, from snapshots', async ({ page }) => {
    await openPrototype(page);
    await startTheNight(page);
    await loadFixture(page, 'Left Deck', 'constant-120');
    await page.getByRole('region', { name: 'Mixer' }).getByRole('slider', { name: 'Master' }).fill('0');
    const left = page.getByRole('region', { name: 'Left Deck' });
    await left.getByRole('slider', { name: 'Tempo' }).fill('0.5');
    await left.getByRole('button', { name: 'Play' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.positionSeconds)).toBeGreaterThan(0.5);

    // Read what's on screen each animation frame for a second, and longer if the browser is slow, for enough frames to tell.
    const frames = await page.evaluate(async () => {
      const deck = document.querySelector('[data-deck="left"]')!;
      const found: { rotation: string; position: string; rate: string; snapshot: number; at: number }[] = [];
      const end = performance.now() + 1000;
      while (performance.now() < end || found.length < 25) {
        await new Promise(requestAnimationFrame);
        found.push({
          rotation: (deck.querySelector('.jog-platter') as HTMLElement).style.transform,
          position: deck.querySelector('[data-testid="position"]')!.textContent!,
          rate: deck.querySelector('[data-testid="rate"]')!.textContent!,
          snapshot: window.djEngine!.getSnapshot().decks.left.positionSeconds,
          at: performance.now() / 1000,
        });
      }
      return found;
    });
    expect(frames.length).toBeGreaterThanOrEqual(25);

    // The platter turns on nearly every frame: no stalls waiting for the worklet's reports.
    const moved = frames.slice(1).filter((frame, i) => frame.rotation !== frames[i]!.rotation).length;
    expect(moved / (frames.length - 1)).toBeGreaterThan(0.8);
    // The time readout never runs backwards, or jumps further than the time since the last frame, which is long on a slow browser.
    const seconds = frames.map((frame) => {
      const [minutes, rest] = frame.position.split(':');
      return Number(minutes) * 60 + Number(rest);
    });
    for (let i = 1; i < seconds.length; i += 1) {
      expect(seconds[i]!).toBeGreaterThanOrEqual(seconds[i - 1]!);
      expect(seconds[i]! - seconds[i - 1]!).toBeLessThan(Math.max(0.25, 0.1 + 1.5 * (frames[i]!.at - frames[i - 1]!.at)));
    }
    // The rate shown is the engine's: +5% on the default ±10% range.
    expect(new Set(frames.map((frame) => frame.rate))).toEqual(new Set(['+5.00%']));
    expect((await snapshot(page)).decks.left.rate).toBeCloseTo(1.05, 3);
  });

  test('every engine command is reachable from the UI', async ({ page }) => {
    await openPrototype(page);
    // Record every command the page sends, and keep sending it on.
    await page.evaluate(() => {
      const engine = window.djEngine!;
      const send = engine.send.bind(engine);
      const seen = new Set<string>();
      (window as unknown as { djSent: Set<string> }).djSent = seen;
      engine.send = (command) => {
        seen.add(command.type);
        send(command);
      };
    });
    const sent = () => page.evaluate(() => [...(window as unknown as { djSent: Set<string> }).djSent].toSorted());

    await startTheNight(page);
    await loadFixture(page, 'Left Deck', 'constant-120');
    const deck = page.getByRole('region', { name: 'Left Deck' });
    const mixer = page.getByRole('region', { name: 'Mixer' });
    await mixer.getByRole('slider', { name: 'Master' }).fill('0');

    // Deck: transport, tempo and jog.
    await deck.getByRole('slider', { name: 'Left Deck position' }).fill('4');
    await deck.getByRole('button', { name: 'Cue' }).click();
    await deck.getByRole('button', { name: 'Play' }).click();
    await deck.getByRole('button', { name: 'Pause' }).click();
    await deck.getByRole('slider', { name: 'Tempo' }).fill('0.25');
    await choose(deck.getByRole('combobox', { name: 'Range' }), '16');
    await deck.getByRole('button', { name: 'Bend +' }).click();
    await deck.getByRole('button', { name: 'Bend −' }).click();
    // The toggles show the snapshot, so wait for the engine rather than the checkbox.
    await deck.getByRole('checkbox', { name: 'Key lock' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.keyLock.enabled)).toBe(true);
    await deck.getByRole('checkbox', { name: 'Vinyl mode' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.vinylMode)).toBe(false);
    await deck.getByRole('checkbox', { name: 'Vinyl mode' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.vinylMode)).toBe(true);
    // Reverse, slip and the platter speed (#100, #102); the compact Deck Model has no 45, so lift its limits first.
    await deck.getByRole('checkbox', { name: 'Reverse' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.reverse)).toBe(true);
    await deck.getByRole('checkbox', { name: 'Reverse' }).click();
    await deck.getByRole('checkbox', { name: 'Slip' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.slip.enabled)).toBe(true);
    await deck.getByRole('checkbox', { name: 'Slip' }).click();
    await deck.getByRole('button', { name: 'Any Deck Model' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.capabilities.platterSpeeds)).toEqual([33, 45]);
    await choose(deck.getByRole('combobox', { name: 'Platter speed' }), '45');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.platterSpeed)).toBe(45);
    await choose(deck.getByRole('combobox', { name: 'Platter speed' }), '33');
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.platterSpeed)).toBe(33);
    await dragJog(page, deck.getByRole('slider', { name: /Jog wheel/ }), 0.3);

    // Loops.
    await deck.getByRole('button', { name: 'In', exact: true }).click();
    await deck.getByRole('slider', { name: 'Left Deck position' }).fill('6');
    await deck.getByRole('button', { name: 'Out', exact: true }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.loop?.active)).toBe(true);
    await deck.getByRole('button', { name: 'Halve loop' }).click();
    await deck.getByRole('button', { name: 'Double loop' }).click();
    await deck.getByRole('button', { name: 'Exit' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.loop?.active)).toBe(false);
    await deck.getByRole('button', { name: 'Reloop' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.loop?.active)).toBe(true);
    await deck.getByLabel('Loop start in seconds').fill('1.5');
    await deck.getByLabel('Loop end in seconds').fill('2.5');
    await deck.getByRole('button', { name: 'Set loop' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.loop)).toEqual({ startSeconds: 1.5, endSeconds: 2.5, active: true });

    // Hot cues: set, trigger, clear.
    await deck.getByRole('button', { name: 'A', exact: true }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.hotCues[0])).not.toBeNull();
    await deck.getByRole('button', { name: 'A', exact: true }).click();
    await deck.getByRole('button', { name: 'Clear hot cue A' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.hotCues[0])).toBeNull();

    // Beat Grid tools, once analysis is in, and sync to a second Track. The hot cue started playback.
    await deck.getByRole('button', { name: 'Pause' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(false);
    await loadFixture(page, 'Right Deck', 'constant-124');
    await expect.poll(() => snapshot(page).then((s) => [s.decks.left.analysis, s.decks.right.analysis])).toEqual(['ready', 'ready']);
    await deck.getByRole('button', { name: 'Exit' }).click();
    await deck.getByRole('slider', { name: 'Left Deck position' }).fill('3');
    await deck.getByRole('button', { name: 'Sync' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.bpm)).toBeCloseTo(124, 1);
    await deck.getByRole('button', { name: 'Jump forward 4 beats' }).click();
    await deck.getByRole('button', { name: 'Jump back 4 beats' }).click();
    await deck.getByRole('checkbox', { name: 'Quantise' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.quantize)).toBe(true);
    await deck.getByRole('button', { name: 'Beat loop' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.loop?.active)).toBe(true);
    await deck.getByRole('button', { name: 'Exit' }).click();
    await deck.getByRole('button', { name: 'Move the Beat Grid later' }).click();
    await deck.getByRole('button', { name: 'Downbeat here' }).click();
    await deck.getByRole('button', { name: 'Double the BPM' }).click();
    await deck.getByRole('button', { name: 'Halve the BPM' }).click();
    for (let tap = 0; tap < 4; tap += 1) await deck.getByRole('button', { name: /^Tap/ }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.beatGrid?.edited)).toBe(true);
    await deck.getByRole('button', { name: 'Add Drop here' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.drops.length)).toBe(1);
    await deck.getByRole('slider', { name: 'Left Deck position' }).fill('5');
    await expect(deck.getByTestId('position')).toHaveText('0:05.0');
    await deck.getByRole('button', { name: 'Move Drop 1 to the playhead' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.drops[0])).toBeCloseTo(5, 1);
    await deck.getByRole('button', { name: 'Delete Drop 1' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.left.drops.length)).toBe(0);
    // Music Moments are edited in the Track picker (#221), which L opens for the Deck in focus: add one to a
    // bundled Track on the right Deck, then go back to the Track's own.
    const picker = page.getByRole('dialog', { name: 'Load a Track onto the Right Deck' });
    await page.keyboard.press('2');
    await page.keyboard.press('l');
    await picker.getByRole('button', { name: 'Load “Last Train Home” onto the Right Deck' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.decks.right.moments.length > 0 && s.decks.right.beatGrid !== null)).toBe(true);
    const editMoments = async (): Promise<Locator> => {
      await page.keyboard.press('l');
      await picker.getByRole('button', { name: 'Edit “Last Train Home”' }).first().click();
      return picker.getByRole('region', { name: 'Edit “Last Train Home”' });
    };
    const momentsEdited = () => snapshot(page).then((s) => s.decks.right.momentsEdited);
    let editor = await editMoments();
    await editor.getByRole('button', { name: 'Add a Music Moment' }).click();
    await editor.getByLabel(/Music Moment \d+, in seconds/).last().fill('4');
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect.poll(momentsEdited).toBe(true);
    await page.keyboard.press('Escape');
    editor = await editMoments();
    await editor.getByRole('button', { name: "Use the Track's own Music Moments" }).click();
    await expect.poll(momentsEdited).toBe(false);
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();

    // Mixer: its layout (#101), then every Channel control, the crossfader and its curve.
    await choose(mixer.getByRole('combobox', { name: 'EQ bands' }), '3');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.eqBands.length)).toBe(3);
    await choose(mixer.getByRole('combobox', { name: 'EQ bands' }), '4');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.eqBands.length)).toBe(4);
    await mixer.getByRole('slider', { name: 'Left Channel fader' }).fill('0.8');
    await mixer.getByRole('slider', { name: 'Left Channel trim' }).fill('0.2');
    await mixer.getByRole('slider', { name: 'Left Channel low', exact: true }).fill('-0.4');
    await mixer.getByRole('slider', { name: 'Left Channel filter' }).fill('-0.3');
    await mixer.getByRole('slider', { name: 'Crossfader' }).fill('-0.5');
    await mixer.getByRole('slider', { name: 'Curve control' }).fill('0.7');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.crossfader.shape)).toBe(0.7);
    // The dropdown only sends a command for a new choice, so pick the other curve first, whichever this Mixer Model starts on.
    await choose(mixer.getByRole('combobox', { name: 'Curve', exact: true }), 'blend');
    await choose(mixer.getByRole('combobox', { name: 'Curve', exact: true }), 'cut');
    // Headphone cue (#36).
    await mixer.getByRole('checkbox', { name: 'Left Channel cue' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.mixer.channels.left.cue)).toBe(true);
    await mixer.getByRole('slider', { name: 'Cue Mix' }).fill('-0.5');
    await mixer.getByRole('checkbox', { name: 'Split Cue' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.mixer.headphones)).toEqual({ cueMix: -0.5, splitCue: true });
    // The Venue's room effect (#63).
    await mixer.getByRole('slider', { name: 'Room reverb' }).fill('0.5');
    await expect.poll(() => snapshot(page).then((s) => s.mixer.room.reverb)).toBe(0.5);
    // The effects section (#101).
    await choose(mixer.getByRole('combobox', { name: 'Effect', exact: true }), 'flanger');
    await choose(mixer.getByRole('combobox', { name: 'Beats' }), '2');
    await choose(mixer.getByRole('combobox', { name: 'Effect Channel' }), 'left');
    await mixer.getByRole('slider', { name: 'Effect level' }).fill('0.4');
    await mixer.getByRole('checkbox', { name: 'Effect on' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.mixer.effects)).toMatchObject({ type: 'flanger', beats: 2, target: 'left', level: 0.4, on: true });
    await mixer.getByRole('checkbox', { name: 'Effects section' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.mixer.effects)).toMatchObject({ available: false, on: false });
    // The sampler (#104, #105): sample pads, the Drum Machine and the MC.
    const sampler = page.getByRole('dialog', { name: 'Engine Debug Panel' }).getByRole('region', { name: 'Sampler' });
    await sampler.getByRole('slider', { name: 'Pad level' }).fill('0.5');
    await sampler.getByRole('button', { name: 'Airhorn' }).click();
    await sampler.getByRole('checkbox', { name: 'Drum Machine on' }).click();
    await choose(sampler.getByRole('combobox', { name: 'Pattern' }), 'techno');
    await sampler.getByRole('slider', { name: 'Drum level' }).fill('0.3');
    await sampler.getByRole('slider', { name: 'MC level' }).fill('0.6');
    await sampler.getByRole('button', { name: 'Shout' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.sampler)).toMatchObject({
      padLevel: 0.5,
      drumMachine: { on: true, pattern: 'techno', level: 0.3 },
      mc: { level: 0.6, lastShout: 'hey' },
    });
    await sampler.getByRole('checkbox', { name: 'Drum Machine on' }).click();
    // A Sampler Model's unit (ADR-0056): kit, sync, level, a pad, the Step Sequencer and a preset.
    await choose(sampler.getByRole('combobox', { name: 'Right Sampler kit' }), 'fx');
    await choose(sampler.getByRole('combobox', { name: 'Right Sampler sync' }), 'free');
    await sampler.getByRole('slider', { name: 'Right Sampler level' }).fill('0.4');
    await sampler.getByRole('button', { name: 'Right Sampler pad 1', exact: true }).click();
    await sampler.getByRole('button', { name: 'Clear Right Sampler pad' }).click();
    await sampler.getByRole('checkbox', { name: 'Right Sampler step 3', exact: true }).click();
    await sampler.getByRole('checkbox', { name: 'Right Sampler sequencer on' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right)).toMatchObject({ kit: 'fx', sync: 'free', level: 0.4, playing: true, syncDeck: null });
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.steps[0])).toBe('..x.............');
    await choose(sampler.getByRole('combobox', { name: 'Right Sampler preset' }), 'techno');
    await sampler.getByRole('button', { name: 'Load Right Sampler preset' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.kit)).toBe('drums');
    await sampler.getByRole('checkbox', { name: 'Right Sampler sequencer on' }).click();
    // The follow-ups (ADR-0057): a whole pattern, the Pad Roll, the on-board effect and an own sample.
    await sampler.getByRole('button', { name: 'Copy the other unit’s pattern to Right Sampler' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.steps)).toEqual((await snapshot(page)).sampler.units.left.steps);
    await choose(sampler.getByRole('combobox', { name: 'Right Sampler roll' }), '32');
    await sampler.getByRole('checkbox', { name: 'Right Sampler Pad Roll on' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.roll)).toEqual({ pad: 0, division: 32 });
    await sampler.getByRole('checkbox', { name: 'Right Sampler Pad Roll on' }).click();
    await choose(sampler.getByRole('combobox', { name: 'Right Sampler effect', exact: true }), 'trans');
    await choose(sampler.getByRole('combobox', { name: 'Right Sampler effect beats' }), '0.25');
    await sampler.getByRole('slider', { name: 'Right Sampler effect depth' }).fill('0.7');
    await sampler.getByRole('checkbox', { name: 'Right Sampler effect on' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right)).toMatchObject({ roll: null, effect: { type: 'trans', beats: 0.25, depth: 0.7, on: true } });
    const own = toneWav(660, 0.2);
    await sampler.getByLabel('Right Sampler sample for the pad').setInputFiles({ name: 'my-shout.wav', mimeType: 'audio/wav', buffer: Buffer.from(own.base64, 'base64') });
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.samples[0])).toBe('my-shout.wav');
    await sampler.getByRole('button', { name: 'Put back Right Sampler pad’s kit sound' }).click();
    await expect.poll(() => snapshot(page).then((s) => s.sampler.units.right.samples[0])).toBeNull();

    expect(await sent()).toEqual(Object.keys(ENGINE_COMMANDS).toSorted());
    // And none was turned down along the way.
    const { decks, mixer: state } = await snapshot(page);
    // Sync moved the tempo fader on from 0.25 to match the right Deck's 124 BPM.
    expect(decks.left).toMatchObject({ tempo: { range: 16 }, keyLock: { enabled: true }, vinylMode: true, pitchBend: 0, quantize: true });
    expect(decks.left.tempo.fader).toBeCloseTo((124 / 120 - 1) / 0.16, 2);
    expect(state).toMatchObject({ crossfader: { position: -0.5, curve: 'cut' }, master: { level: 0 } });
    expect(state.channels.left).toMatchObject({ fader: 0.8, trim: 0.2, filter: -0.3 });
    expect(state.channels.left.eq[0]).toBe(-0.4);
  });
});
