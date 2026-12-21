/**
 * Lighthouse scores the info page must reach (issue #92, PRD §12.2). Scores are
 * 0 to 1, as Lighthouse reports them. Performance is the acceptance criterion;
 * the others guard against regressions in a page with no excuse for them.
 */
export const INFO_PAGE_MIN_SCORES: Record<string, number> = {
  performance: 0.9,
  accessibility: 0.9,
  'best-practices': 0.9,
  seo: 0.9,
};

export interface LighthouseCategories {
  [id: string]: { title: string; score: number | null } | undefined;
}

/** Lists every category below its minimum, or missing from the report. */
export function checkLighthouseScores(categories: LighthouseCategories, minimums = INFO_PAGE_MIN_SCORES): string[] {
  const failures: string[] = [];
  for (const [id, minimum] of Object.entries(minimums)) {
    const category = categories[id];
    const score = category?.score ?? null;
    if (score === null) {
      failures.push(`${id}: no score in the report`);
    } else if (score < minimum) {
      failures.push(`${category!.title}: ${Math.round(score * 100)}, below ${Math.round(minimum * 100)}`);
    }
  }
  return failures;
}
