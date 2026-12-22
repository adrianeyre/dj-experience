import type { BundleReport } from './bundle-report.ts';

/** Source folder of the dev-only tools: the Engine Debug Panel and the FPS overlay (#41, #42). */
export const DEV_TOOLS_SOURCE = 'apps/web/src/app/dev/';

/** Text only the dev tools contain, so a copy inlined under another module name is still caught. */
export const DEV_TOOLS_MARKERS = ['Engine Debug Panel', 'FPS overlay'];

/**
 * Checks that a production build ships none of the dev tools: no chunk
 * contains a module from their folder, and no output contains their text.
 * Returns the violations.
 */
export function checkDevToolsExcluded(report: BundleReport, outputs: ReadonlyMap<string, string>): string[] {
  const violations: string[] = [];
  for (const chunk of report.chunks) {
    for (const module of chunk.modules) {
      if (module.startsWith(DEV_TOOLS_SOURCE)) violations.push(`${chunk.fileName} contains dev-only ${module}`);
    }
  }
  for (const [file, text] of outputs) {
    for (const marker of DEV_TOOLS_MARKERS) {
      if (text.includes(marker)) violations.push(`${file} contains the dev-only text "${marker}"`);
    }
  }
  return violations;
}
