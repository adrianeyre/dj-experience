import { describe, expect, it } from 'vitest';
import { checkLighthouseScores } from './lighthouse-budget.ts';

const minimums = { performance: 0.9, accessibility: 0.9 };

describe('Lighthouse budget', () => {
  it('passes when every category reaches its minimum', () => {
    expect(
      checkLighthouseScores({ performance: { title: 'Performance', score: 0.9 }, accessibility: { title: 'Accessibility', score: 1 } }, minimums),
    ).toEqual([]);
  });

  it('reports a category below its minimum', () => {
    expect(
      checkLighthouseScores({ performance: { title: 'Performance', score: 0.89 }, accessibility: { title: 'Accessibility', score: 1 } }, minimums),
    ).toEqual(['Performance: 89, below 90']);
  });

  it('reports a missing or unscored category', () => {
    expect(checkLighthouseScores({ performance: { title: 'Performance', score: null } }, minimums)).toEqual([
      'performance: no score in the report',
      'accessibility: no score in the report',
    ]);
  });
});
