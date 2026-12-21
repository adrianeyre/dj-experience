import { describe, expect, it } from 'vitest';
import { renderInline, renderMarkdown, splitTitle } from '../src/site/markdown.ts';

describe('the site documents’ Markdown', () => {
  it('renders headings, moved down by the offset', () => {
    expect(renderMarkdown('## Who we are', { headingOffset: 1 })).toBe('<h3>Who we are</h3>');
  });

  it('renders paragraphs, joining their lines', () => {
    expect(renderMarkdown('One\ntwo\n\nThree')).toBe('<p>One two</p>\n<p>Three</p>');
  });

  it('renders bullet and numbered lists', () => {
    expect(renderMarkdown('- a\n- **b**')).toBe('<ul><li>a</li><li><strong>b</strong></li></ul>');
    expect(renderMarkdown('1. a\n2. b')).toBe('<ol><li>a</li><li>b</li></ol>');
  });

  it('renders a table in a labelled, focusable region so it can scroll by keyboard', () => {
    const html = renderMarkdown('| Name | Type |\n| --- | --- |\n| `dj` | IndexedDB |');
    expect(html).toContain('role="region" aria-label="Name, Type" tabindex="0"');
    expect(html).toContain('<th scope="col">Name</th>');
    expect(html).toContain('<td data-label="Name"><code>dj</code></td><td data-label="Type">IndexedDB</td>');
  });

  it('marks links that open a new tab, and keeps internal links in the tab', () => {
    expect(renderInline('[GitHub](https://github.com)')).toBe(
      '<a href="https://github.com" target="_blank" rel="noopener noreferrer">GitHub<span class="visually-hidden"> (opens in a new tab)</span></a>',
    );
    expect(renderInline('[home](/)')).toBe('<a href="/">home</a>');
  });

  it('escapes HTML, including in code, and refuses script links', () => {
    expect(renderInline('<b> & `<i>`')).toBe('&lt;b&gt; &amp; <code>&lt;i&gt;</code>');
    expect(renderInline('[x](javascript:alert(1))')).not.toContain('javascript:');
  });

  it('renders italics without touching snake_case words', () => {
    expect(renderInline('_Last updated_')).toBe('<em>Last updated</em>');
    expect(renderInline('a dj_experience key')).toBe('a dj_experience key');
  });

  it('splits off the title', () => {
    expect(splitTitle('# Privacy Policy\n\nText')).toEqual({ title: 'Privacy Policy', body: '\nText' });
  });
});
