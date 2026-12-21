import { expect, type Locator, type Page } from '@playwright/test';
import { encodeWav, loadFixture, type FixtureTruth } from '#fixtures';
import type { DeckId, EngineCommand, EngineSnapshot } from '@dj-experience/audio-engine';
import { CROWD_ASSETS_SWITCH } from '../src/app/assets/crowd.ts';
import { DEFAULT_ASSET_SITE } from '../src/app/assets/manifest.ts';
import { DRAW_EVERY_SWITCH, RENDER_SCALE_SWITCH } from '../src/app/graphics/presets.ts';

/**
 * Where the build under test loads gear assets from: `/gear-assets` on its
 * own site, unless it was built with DJ_ASSET_SITE.
 */
export const assetSite = (baseURL: string | undefined): string => new URL((process.env['DJ_ASSET_SITE'] || DEFAULT_ASSET_SITE).replace(/\/+$/, ''), baseURL ?? 'http://localhost:4173').href;

/**
 * Waits until a setting has been saved to IndexedDB. Saving is asynchronous,
 * so a test that reloads straight after a change waits for it first.
 */
export async function waitForSavedSetting(page: Page, key: string, value: unknown): Promise<void> {
  const read = () =>
    page.evaluate(async (setting) => {
      const request = indexedDB.open('dj-experience');
      const database = await new Promise<IDBDatabase | null>((resolve) => {
        request.addEventListener('success', () => resolve(request.result));
        request.addEventListener('error', () => resolve(null));
      });
      if (!database) return undefined;
      const get = database.transaction('settings', 'readonly').objectStore('settings').get(setting);
      const record = await new Promise<unknown>((resolve) => {
        get.addEventListener('success', () => resolve(get.result));
        get.addEventListener('error', () => resolve(undefined));
      });
      database.close();
      return (record as { value?: unknown } | undefined)?.value;
    }, key);
  await expect.poll(read).toEqual(value);
}

export interface BrowserFixture {
  name: string;
  fileName: string;
  base64: string;
  bytes: Buffer;
  truth: FixtureTruth;
}

export async function browserFixture(name: string): Promise<BrowserFixture> {
  const fixture = await loadFixture(name);
  const bytes = Buffer.from(fixture.wav);
  return { name, fileName: `${name}.wav`, base64: bytes.toString('base64'), bytes, truth: fixture.truth };
}

/** A WAV of a pure tone, for pitch checks. */
export function toneWav(frequency: number, seconds: number, sampleRate = 44_100): { base64: string; fileName: string } {
  const samples = Float32Array.from({ length: Math.round(seconds * sampleRate) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * frequency * i) / sampleRate));
  return { base64: Buffer.from(encodeWav(samples, sampleRate)).toString('base64'), fileName: `tone-${frequency}.wav` };
}

/** The two crowds a Venue can draw (ADR-0054): the Mannequin Crowd the tests draw by default, and the people drawn from the crowd's assets. */
export const CROWDS = ['mannequins', 'people'] as const;
export type CrowdKind = (typeof CROWDS)[number];

/**
 * Draws this crowd in the page from now on: the tests keep the crowd's
 * assets switched off (playwright.config.ts), so the people need them back
 * on. Call before the first `goto`.
 */
export async function useCrowd(page: Page, crowd: CrowdKind): Promise<void> {
  if (crowd === 'people') await page.addInitScript((key) => localStorage.removeItem(key), CROWD_ASSETS_SWITCH);
}

/** Waits until a Venue draws this crowd: the people take a moment to load. */
export async function waitForCrowd(page: Page, crowd: CrowdKind): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.djBooth?.crowd().crowd ?? null), { timeout: 90_000 }).toBe(crowd);
}

/**
 * Draws small and seldom, as playwright.config.ts does by default, in a spec
 * that starts from an empty `storageState` of its own. Call before the first `goto`.
 */
export async function drawLightly(page: Page): Promise<void> {
  await page.addInitScript(
    ([scale, every]) => {
      localStorage.setItem(scale!, '0.25');
      localStorage.setItem(every!, '1000');
    },
    [RENDER_SCALE_SWITCH, DRAW_EVERY_SWITCH],
  );
}

/** Draws every frame, as players see it, for a test about the pictures themselves. Call before the first `goto`. */
export async function drawEveryFrame(page: Page): Promise<void> {
  await page.addInitScript((every) => localStorage.removeItem(every), DRAW_EVERY_SWITCH);
}

/** Opens the Booth and presses "Start the night". */
export async function startTheNight(page: Page): Promise<void> {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Start the night' }).click();
  await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
}

/** The dev tools load lazily; waits for them before their keys are pressed. */
export async function waitForDevTools(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.djDevTools?.ready === true)).toBe(true);
}

/** Opens the dev-only Engine Debug Panel (dev builds: `*.devtools.spec.ts`) with its key. */
export async function openDebugPanel(page: Page): Promise<Locator> {
  await waitForDevTools(page);
  await page.locator('body').press('Backquote');
  const panel = page.getByRole('dialog', { name: 'Engine Debug Panel' });
  await expect(panel).toBeVisible();
  return panel;
}

/** Starts the night and opens the Engine Debug Panel, with both Deck panels showing. */
export async function startWithDebugPanel(page: Page): Promise<Locator> {
  await startTheNight(page);
  const panel = await openDebugPanel(page);
  await expect(panel.getByRole('region', { name: 'Left Deck' })).toBeVisible();
  return panel;
}

/**
 * Waits until the audio clock has moved on by `seconds`. Mixer controls glide
 * (MIXER_SMOOTHING_SECONDS), and under load a browser can stall audio
 * rendering, so wall-clock time alone doesn't mean a glide has finished.
 */
export async function waitForAudio(page: Page, seconds: number): Promise<void> {
  const from = await page.evaluate(() => window.djBackend!.context!.currentTime);
  await expect.poll(() => page.evaluate(() => window.djBackend!.context!.currentTime)).toBeGreaterThan(from + seconds);
}

export function snapshot(page: Page): Promise<EngineSnapshot> {
  return page.evaluate(() => window.djEngine!.getSnapshot());
}

export async function send(page: Page, command: Exclude<EngineCommand, { type: 'deck.load' } | { type: 'sampler.loadSample' }>): Promise<void> {
  await page.evaluate((c) => window.djEngine!.send(c as EngineCommand), command);
}

/** Loads a WAV (as base64) through the command API and waits for it to land. */
export async function loadThroughEngine(page: Page, deck: DeckId, file: { base64: string; fileName: string }): Promise<void> {
  await page.evaluate(
    ({ target, base64, fileName }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      window.djEngine!.send({ type: 'deck.load', deck: target, file: new Blob([bytes], { type: 'audio/wav' }), fileName });
    },
    { target: deck, ...file },
  );
  await expect.poll(() => snapshot(page).then((s) => s.decks[deck].track?.fileName)).toBe(file.fileName);
}

export interface TapOptions {
  /** Several taps can listen at once, each under its own name. */
  name?: string;
  /** Which channel to listen to: 0 is the left ear, 1 the right. */
  channel?: 0 | 1;
}

interface TapState {
  onsets: number[];
  recording: number[] | null;
  port: MessagePort;
}

declare global {
  interface Window {
    djTaps?: Record<string, TapState>;
    djTapModule?: Promise<void>;
  }
}

/**
 * Connects a test-only AudioWorklet after a Deck's output, or after the
 * Mixer's master or headphone output. It timestamps click onsets on the audio
 * clock, and can record raw samples, so tests check what the playhead actually
 * rendered. Taps share the audio clock, so onsets from two taps can be compared.
 */
export async function installTap(page: Page, tapAt: DeckId | 'master' | 'headphones', { name = 'default', channel = 0 }: TapOptions = {}): Promise<void> {
  await page.evaluate(
    async ({ tapped, tapName, tapChannel }) => {
      const source = `
      registerProcessor('test-tap', class extends AudioWorkletProcessor {
        constructor(options) {
          super();
          this.channel = options.processorOptions.channel;
          this.lastLoud = -Infinity;
          this.frame = 0;
          this.recording = 0;
          this.port.onmessage = (event) => { this.recording = event.data.recordFrames; this.recorded = []; };
        }
        process(inputs, outputs) {
          const samples = inputs[0] && (inputs[0][this.channel] || inputs[0][0]);
          if (samples) {
            for (let i = 0; i < samples.length; i += 1) {
              if (Math.abs(samples[i]) > 0.2) {
                if (this.frame + i - this.lastLoud > sampleRate * 0.15) this.port.postMessage({ type: 'onset', time: currentTime + i / sampleRate });
                this.lastLoud = this.frame + i;
              }
            }
            if (this.recording > 0) {
              this.recorded.push(...samples);
              this.recording -= samples.length;
              if (this.recording <= 0) this.port.postMessage({ type: 'recording', samples: this.recorded });
            }
          }
          this.frame += 128;
          return true;
        }
      });`;
      const backend = window.djBackend!;
      const context = backend.context!;
      // A processor name can only be registered once per AudioContext.
      window.djTapModule ??= context.audioWorklet.addModule(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
      await window.djTapModule;
      const tap = new AudioWorkletNode(context, 'test-tap', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 2,
        channelCountMode: 'explicit',
        channelInterpretation: 'discrete',
        processorOptions: { channel: tapChannel },
      });
      const silent = context.createGain();
      silent.gain.value = 0;
      const output = tapped === 'master' ? backend.mixerOutput() : tapped === 'headphones' ? backend.headphonesOutput() : backend.deckOutput(tapped);
      output.connect(tap).connect(silent).connect(context.destination);
      const state: TapState = { onsets: [], recording: null, port: tap.port };
      tap.port.addEventListener('message', (event: MessageEvent<{ type: string; time: number; samples: number[] }>) => {
        if (event.data.type === 'onset') state.onsets.push(event.data.time);
        else state.recording = event.data.samples;
      });
      tap.port.start();
      window.djTaps = { ...window.djTaps, [tapName]: state };
    },
    { tapped: tapAt, tapName: name, tapChannel: channel },
  );
}

export function tapOnsets(page: Page, name = 'default'): Promise<number[]> {
  return page.evaluate((tapName) => window.djTaps![tapName]!.onsets.slice(), name);
}

export async function clearTapOnsets(page: Page, name = 'default'): Promise<void> {
  await page.evaluate((tapName) => {
    window.djTaps![tapName]!.onsets.length = 0;
  }, name);
}

/** Records `seconds` of what a tap hears. */
export async function recordTap(page: Page, seconds: number, name = 'default'): Promise<{ samples: number[]; sampleRate: number }> {
  return page.evaluate(
    async ({ duration, tapName }) => {
      const tap = window.djTaps![tapName]!;
      const sampleRate = window.djBackend!.context!.sampleRate;
      tap.recording = null;
      // A MessagePort has no target origin, unlike window.postMessage.
      // oxlint-disable-next-line unicorn/require-post-message-target-origin
      tap.port.postMessage({ recordFrames: Math.round(duration * sampleRate) });
      while (!tap.recording) await new Promise((resolve) => setTimeout(resolve, 50));
      return { samples: tap.recording, sampleRate };
    },
    { duration: seconds, tapName: name },
  );
}

/** Estimates a pure tone's frequency from upward zero crossings. */
export function toneFrequency(samples: number[], sampleRate: number): number {
  const crossings: number[] = [];
  for (let i = 1; i < samples.length; i += 1) {
    const a = samples[i - 1]!;
    const b = samples[i]!;
    if (a <= 0 && b > 0) crossings.push(i - 1 + a / (a - b));
  }
  return ((crossings.length - 1) * sampleRate) / (crossings.at(-1)! - crossings[0]!);
}

/**
 * Where a control is on screen once the view has stopped moving. With Sampler
 * Models placed the view eases out to fit them after the night starts, so a
 * point read straight away can be stale by the time it's clicked or tapped.
 */
export async function settledPoint(page: Page, key: string): Promise<{ x: number; y: number }> {
  let last = '';
  await expect
    .poll(async () => {
      await page.waitForTimeout(200);
      const now = JSON.stringify(
        await page.evaluate(async (k) => {
          // As in `boothSettled`: two looks in the same slow frame would always seem still.
          for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
          return window.djBooth!.screenPoint(k);
        }, key),
      );
      const still = now === last;
      last = now;
      return still;
    })
    .toBe(true);
  return JSON.parse(last) as { x: number; y: number };
}

/**
 * Waits until the Booth has stopped moving on screen. Starting the night
 * swaps the menu for the HUD and the 3D view grows to fill the page, so a
 * control's position read straight away is stale by the time it's pressed.
 */
export async function boothSettled(page: Page): Promise<void> {
  let last = '';
  await expect
    .poll(async () => {
      await page.waitForTimeout(300);
      const now = await page.evaluate(async () => {
        // On a slow browser two looks can fall in the same frame, which would always seem still.
        for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
        const { width, height } = document.querySelector('.booth3d-canvas canvas')!.getBoundingClientRect();
        return JSON.stringify([Math.round(height) === window.innerHeight, width, height, window.djBooth?.screenPoint('left/jog'), window.djBooth?.screenPoint('right/jog')]);
      });
      const settled = now.startsWith('[true') && now === last;
      last = now;
      return settled;
    })
    .toBe(true);
}

/**
 * Picks an option in the app's dropdown (`ui/Select.tsx`, a combobox and a
 * listbox, not a native `<select>`): opens it, then clicks the option with
 * that value, or that label.
 */
export async function choose(combobox: Locator, option: string | { label: string }): Promise<void> {
  await combobox.click();
  const list = combobox.page().getByRole('listbox');
  await expect(list).toBeVisible();
  const item =
    typeof option === 'string' ? list.locator(`[role="option"][data-value="${option.replaceAll('"', '\\"')}"]`) : list.getByRole('option', { name: option.label, exact: true });
  await item.click();
  await expect(list).toHaveCount(0);
}
