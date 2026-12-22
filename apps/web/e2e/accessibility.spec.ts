import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { snapshot } from './helpers.ts';

/**
 * The accessibility pass (#117, PRD §10): axe finds no WCAG 2.2 A or AA
 * problems on the info page or the app's menus, and every menu and setting
 * can be reached with the keyboard, showing where focus is.
 */

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectNoViolations(page: Page, include?: string): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags(WCAG);
  if (include) builder = builder.include(include);
  const { violations } = await builder.analyze();
  const summary = violations.map((violation) => `${violation.id} (${violation.impact}): ${violation.help}\n  ${violation.nodes.map((node) => node.target.join(' ')).join('\n  ')}`);
  expect(summary, summary.join('\n')).toEqual([]);
}

/** Whether the focused element shows a focus indicator: an outline or a box shadow. */
const focusVisible = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (!element || element === document.body) return { name: 'body', visible: false };
    const style = getComputedStyle(element);
    const name = `${element.tagName.toLowerCase()} “${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 40)}”`;
    // A radio or checkbox shows focus on its label (`.choice:has(input:focus-visible)`, or the browser's own ring).
    const label = element.closest('label');
    const labelStyle = label ? getComputedStyle(label) : null;
    // This runs in the page, so it can't use a function from the test's scope.
    // oxlint-disable-next-line unicorn/consistent-function-scoping
    const outlined = (s: CSSStyleDeclaration | null) => s !== null && ((s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none');
    return { name, visible: outlined(style) || outlined(labelStyle) };
  });

/** Tabs through the page `count` times, checking each stop shows focus. Returns the names visited. */
async function tabThrough(page: Page, count: number): Promise<string[]> {
  const visited: string[] = [];
  for (let index = 0; index < count; index += 1) {
    await page.keyboard.press('Tab');
    const { name, visible } = await focusVisible(page);
    if (name === 'body') continue;
    expect(visible, `${name} has no visible focus`).toBe(true);
    visited.push(name);
  }
  return visited;
}

test.describe('accessibility (#117)', () => {
  // axe reads the whole page, 3D Booth and all, which is slow in software-rendered browsers.
  test.slow();

  test('the info page passes axe', async ({ page }) => {
    await page.goto('/');
    await expectNoViolations(page);
  });

  test('the info page passes axe in the light theme and on a phone', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto('/');
    await expectNoViolations(page);
  });

  test('the footer’s dialogs pass axe in both themes', async ({ page }) => {
    // Without the opening fade, so axe measures contrast at full opacity.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('/');
      for (const name of ['changelog', 'privacy', 'terms', 'cookies', 'accessibility']) {
        await page.getByTestId(`footer-${name}`).click();
        await expectNoViolations(page, `#site-doc-${name}`);
        await page.keyboard.press('Escape');
      }
    }
  });

  test('the info page is keyboard-navigable with visible focus, from the skip link to the footer', async ({ page }) => {
    await page.goto('/');
    const visited = await tabThrough(page, 30);
    expect(visited[0]).toContain('Skip to content');
    expect(visited.some((name) => name.includes('Accessibility'))).toBe(true);
  });

  test('the "Start the night" menu passes axe, and is keyboard-navigable with visible focus', async ({ page }) => {
    await page.goto('/app/#/booth');
    await expect(page.getByRole('button', { name: 'Start the night' })).toBeVisible();
    await expectNoViolations(page);
    const visited = await tabThrough(page, 40);
    expect(visited.some((name) => name.includes('Start the night'))).toBe(true);
  });

  test('Settings and the MIDI mapping screen pass axe, and are keyboard-navigable', async ({ page }) => {
    await page.goto('/app/#/booth');
    const toggle = page.getByRole('button', { name: 'Settings' });
    await toggle.focus();
    await page.keyboard.press('Enter');
    const settings = page.getByRole('group', { name: 'Settings' });
    await expect(settings).toBeVisible();
    await expectNoViolations(page, '.settings-panel');
    const visited = await tabThrough(page, 12);
    expect(visited.some((name) => name.includes('MIDI mapping'))).toBe(true);

    await settings.getByRole('button', { name: 'MIDI mapping…' }).press('Enter');
    const screen = page.getByRole('dialog', { name: 'MIDI mapping' });
    await expect(screen).toBeVisible();
    await expectNoViolations(page, '.midi-screen');
    await page.keyboard.press('Escape');
    await expect(screen).toBeHidden();

    // Escape closes Settings, and focus goes back to its button.
    await settings.getByRole('slider', { name: /Master volume/ }).focus();
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    await expect(toggle).toBeFocused();
  });

  test('the HUD, the shortcuts overlay, the Track picker and the Set Summary pass axe', async ({ page }) => {
    await page.goto('/app/#/booth');
    await page.getByRole('button', { name: 'Start the night' }).press('Enter');
    await expect.poll(() => snapshot(page).then((s) => s.audio)).toBe('running');
    await expectNoViolations(page, '.booth3d-hud');

    await page.keyboard.press('Shift+Slash');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await expectNoViolations(page, '.shortcuts-overlay');
    await page.keyboard.press('Escape');

    await page.keyboard.press('KeyL');
    const picker = page.getByRole('dialog', { name: 'Load a Track onto the Left Deck' });
    await expect(picker).toBeVisible();
    await expectNoViolations(page, '.track-picker');
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();

    await page.getByRole('button', { name: 'End the Set' }).press('Enter');
    const summary = page.getByRole('dialog', { name: 'Set Summary' });
    await expect(summary).toBeVisible();
    await expectNoViolations(page, '.set-summary');
    await tabThrough(page, 6);
  });
});
