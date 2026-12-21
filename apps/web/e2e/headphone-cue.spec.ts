import { expect, test } from '@playwright/test';
import { browserFixture, clearTapOnsets, installTap, loadThroughEngine, recordTap, send, snapshot, startTheNight, tapOnsets, toneFrequency, toneWav, waitForAudio } from './helpers.ts';

/**
 * Headphone cue (#36, ADR-0012) on real audio: the left ear of the single
 * output is tapped, and the master bus separately, so cueing is checked
 * not to change what the room hears.
 */
const rms = (samples: number[]) => Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / Math.max(1, samples.length));

test('cueing a closed Channel puts it in the headphones and leaves the master silent', async ({ page }) => {
  await startTheNight(page);
  await loadThroughEngine(page, 'left', toneWav(440, 20));
  await send(page, { type: 'mixer.setFader', deck: 'left', position: 0 });
  // Let the fader finish closing on the audio clock before the Track starts.
  await waitForAudio(page, 0.1);
  await send(page, { type: 'deck.play', deck: 'left' });
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);

  await installTap(page, 'master');
  const masterBefore = await recordTap(page, 0.3);
  expect(rms(masterBefore.samples)).toBeLessThan(0.001);

  await send(page, { type: 'mixer.setCue', deck: 'left', enabled: true });
  await send(page, { type: 'mixer.setCueMix', value: -1 });
  await page.waitForTimeout(100);
  const masterCued = await recordTap(page, 0.3);
  expect(rms(masterCued.samples)).toBeLessThan(0.001);

  await installTap(page, 'headphones');
  const cue = await recordTap(page, 0.5);
  expect(rms(cue.samples)).toBeGreaterThan(0.1);
  expect(toneFrequency(cue.samples, cue.sampleRate)).toBeCloseTo(440, -0.5);
});

test('Split Cue puts cue in the left ear, whatever the Cue Mix', async ({ page }) => {
  await startTheNight(page);
  await loadThroughEngine(page, 'left', toneWav(330, 20));
  await loadThroughEngine(page, 'right', toneWav(880, 20));
  await send(page, { type: 'mixer.setFader', deck: 'left', position: 0 });
  await send(page, { type: 'deck.play', deck: 'left' });
  await send(page, { type: 'deck.play', deck: 'right' });
  await send(page, { type: 'mixer.setCue', deck: 'left', enabled: true });
  await send(page, { type: 'mixer.setCueMix', value: 1 });
  await send(page, { type: 'mixer.setSplitCue', enabled: true });
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing && s.decks.right.playing)).toBe(true);
  await installTap(page, 'headphones');
  await page.waitForTimeout(100);
  const left = await recordTap(page, 0.5);
  expect(toneFrequency(left.samples, left.sampleRate)).toBeCloseTo(330, -0.5);
});

/** The master's beat: 120 BPM. */
const BEAT = 0.5;
/** A fully held pitch bend moves the rate by 4% (PITCH_BEND_MAX). */
const BEND = 0.04;
const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
const intervals = (onsets: number[]) => onsets.slice(1).map((time, i) => time - onsets[i]!);
/** How far each cue kick is from the nearest master kick, within half a beat: positive when the cue is late. */
const phaseOffsets = (cue: number[], master: number[]) =>
  cue.flatMap((time) => {
    const nearest = master.reduce((best, m) => (Math.abs(m - time) < Math.abs(best - time) ? m : best), Infinity);
    return Number.isFinite(nearest) ? [time - nearest - BEAT * Math.round((time - nearest) / BEAT)] : [];
  });

/**
 * The Phase 2 headphone cue epic (#28): beat matching in the headphones while
 * the master plays. The master plays a 120 BPM Track out loud. The incoming
 * 128 BPM Track is cued with its fader closed and Split Cue on, so the left ear
 * hears the cue and the right ear the master, as on a club mixer. The test then
 * beat matches by ear, the way a player would: it measures only the two ears of
 * the single output, moves the tempo fader, drops the Track on a beat and rides
 * the pitch bend until the kicks line up. Meanwhile a third tap on the master
 * checks that the room only ever hears the 120 BPM Track, steady on its beat.
 */
test('beat matching in the headphones is possible while the master plays (#28)', async ({ page }) => {
  test.setTimeout(90_000);
  /** Listens to both ears for `seconds` and returns the kicks each one heard. */
  const listen = async (seconds: number) => {
    await clearTapOnsets(page, 'cue ear');
    await clearTapOnsets(page, 'master ear');
    await page.waitForTimeout(seconds * 1000);
    return { cue: await tapOnsets(page, 'cue ear'), master: await tapOnsets(page, 'master ear') };
  };

  await startTheNight(page);
  const outgoing = await browserFixture('constant-120');
  const incoming = await browserFixture('constant-128');
  await loadThroughEngine(page, 'left', outgoing);
  await loadThroughEngine(page, 'right', incoming);

  // The master: the left Track, out loud, on an 8-beat loop so it outlasts the test.
  const firstKick = outgoing.truth.beatTimes[0]!;
  await send(page, { type: 'mixer.setFader', deck: 'left', position: 1 });
  await send(page, { type: 'mixer.setFader', deck: 'right', position: 0 });
  await send(page, { type: 'deck.setLoop', deck: 'left', startSeconds: firstKick, endSeconds: firstKick + 8 * BEAT });
  await send(page, { type: 'deck.play', deck: 'left' });
  await expect.poll(() => snapshot(page).then((s) => s.decks.left.playing)).toBe(true);

  await installTap(page, 'master', { name: 'room' });
  await installTap(page, 'headphones', { name: 'cue ear', channel: 0 });
  await installTap(page, 'headphones', { name: 'master ear', channel: 1 });
  const audioTime = () => page.evaluate(() => window.djBackend!.context!.currentTime);
  const startedListening = await audioTime();

  // Cue the incoming Track, fader closed, with Split Cue: cue in the left ear, master in the right.
  await send(page, { type: 'mixer.setCue', deck: 'right', enabled: true });
  await send(page, { type: 'mixer.setSplitCue', enabled: true });
  await send(page, { type: 'deck.play', deck: 'right' });
  await expect.poll(() => snapshot(page).then((s) => s.decks.right.playing)).toBe(true);

  // By ear, the cue runs fast: 128 BPM against the master's 120.
  const unmatched = await listen(2.5);
  expect(median(intervals(unmatched.cue))).toBeCloseTo(60 / 128, 2);
  expect(median(intervals(unmatched.master))).toBeCloseTo(BEAT, 2);

  // Pull the tempo fader down to 120 BPM: 120 / 128 is -6.25%, -0.625 on the ±10% range.
  await send(page, { type: 'deck.setTempo', deck: 'right', fader: -0.625 });
  await expect.poll(() => snapshot(page).then((s) => s.decks.right.tempo.rate)).toBeCloseTo(120 / 128, 6);
  const rate = 120 / 128;

  // Drop the incoming Track on a master beat: hold it on its first kick and start it as the master's next kick lands.
  // It loops 8 beats too, so a slow match never runs out of Track.
  await send(page, { type: 'deck.pause', deck: 'right' });
  await send(page, { type: 'deck.setLoop', deck: 'right', startSeconds: incoming.truth.beatTimes[0]!, endSeconds: incoming.truth.beatTimes[8]! });
  await send(page, { type: 'deck.seek', deck: 'right', seconds: incoming.truth.beatTimes[0]! });
  const lastMasterKick = (await listen(1.2)).master.at(-1)!;
  await page.evaluate(
    ({ kick, beat }) =>
      new Promise<void>((resolve) => {
        const context = window.djBackend!.context!;
        let target = kick;
        while (target < context.currentTime + 0.1) target += beat;
        setTimeout(() => {
          window.djEngine!.send({ type: 'deck.play', deck: 'right' });
          resolve();
        }, (target - context.currentTime) * 1000);
      }),
    { kick: lastMasterKick, beat: BEAT },
  );

  // Ride the pitch bend until the kicks line up, listening between each push.
  let offset = Infinity;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const heard = await listen(2);
    offset = median(phaseOffsets(heard.cue, heard.master));
    if (Math.abs(offset) < 0.005) break;
    // A late cue needs speeding up. A gentle bend for small corrections, a full one for big ones.
    const amount = Math.abs(offset) > 0.02 ? 1 : 0.25;
    await send(page, { type: 'deck.pitchBend', deck: 'right', amount: offset > 0 ? amount : -amount });
    await page.waitForTimeout((Math.abs(offset) / (amount * BEND * rate)) * 1000);
    await send(page, { type: 'deck.pitchBend', deck: 'right', amount: 0 });
  }
  expect(Math.abs(offset)).toBeLessThan(0.005);

  // Matched: the cue's kicks land with the master's, beat after beat, with no drift.
  const matched = await listen(4);
  expect(matched.cue.length).toBeGreaterThanOrEqual(7);
  expect(Math.abs(median(intervals(matched.cue)) - BEAT)).toBeLessThan(0.002);
  for (const each of phaseOffsets(matched.cue, matched.master)) expect(Math.abs(each)).toBeLessThan(0.012);

  // All along, the room heard only the master: one kick every half second, none from the cued Track.
  // Onsets arrive by message, so give the last ones a moment to land before reading them.
  const finishedListening = await audioTime();
  await page.waitForTimeout(500);
  const room = (await tapOnsets(page, 'room')).filter((time) => time <= finishedListening);
  expect(room[0]! - startedListening).toBeLessThan(BEAT + 0.05);
  expect(finishedListening - room.at(-1)!).toBeLessThan(BEAT + 0.05);
  for (const each of intervals(room)) expect(Math.abs(each - BEAT)).toBeLessThan(0.003);
  const end = await snapshot(page);
  expect(end.decks.left.playing).toBe(true);
  expect(end.mixer.channels.right.audibleGain).toBe(0);
});
