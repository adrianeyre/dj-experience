/**
 * A small Markdown renderer for the site's own documents (the footer's
 * Privacy Policy, Terms, Cookie Policy, Accessibility Statement and Changelog).
 * It covers only what those documents use: headings, paragraphs, lists,
 * tables, bold, italic, inline code and links. The input is our own text, but
 * everything is escaped anyway, so a stray `<` can't become markup.
 *
 * It runs at build time for the info page (no script needed to read the
 * documents) and in the app, so it has no dependencies.
 */

export interface RenderOptions {
  /** Added to every heading level, so a document's `#` can sit under the dialog's own heading. */
  headingOffset?: number;
  /** Text appended (visually hidden) to links that open a new tab. */
  newTabHint?: string;
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPES[char]!);
}

function isExternal(href: string): boolean {
  return /^https?:\/\//.test(href);
}

/** Inline Markdown: code, links, bold and italic. */
export function renderInline(text: string, options: RenderOptions = {}): string {
  const hint = options.newTabHint ?? ' (opens in a new tab)';
  // Code spans first, so their contents are never read as other markup.
  const parts = text.split(/(`[^`]+`)/g);
  return parts
    .map((part) => {
      if (/^`[^`]+`$/.test(part)) return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
      let html = escapeHtml(part);
      html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, href: string) => {
        const safe = /^(?:https?:\/\/|\/|#|mailto:)/.test(href) ? href : '#';
        return isExternal(safe)
          ? `<a href="${safe}" target="_blank" rel="noopener noreferrer">${label}<span class="visually-hidden">${escapeHtml(hint)}</span></a>`
          : `<a href="${safe}">${label}</a>`;
      });
      html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      html = html.replace(/(^|[\s(])_([^_]+)_(?=$|[\s).,;:!?])/g, '$1<em>$2</em>');
      return html;
    })
    .join('');
}

function tableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());
}

/** Renders a Markdown document to HTML. */
export function renderMarkdown(markdown: string, options: RenderOptions = {}): string {
  const offset = options.headingOffset ?? 0;
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let index = 0;

  const inline = (text: string) => renderInline(text, options);

  while (index < lines.length) {
    const line = lines[index]!;

    if (line.trim() === '') {
      index += 1;
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = Math.min(6, heading[1]!.length + offset);
      out.push(`<h${level}>${inline(heading[2]!.trim())}</h${level}>`);
      index += 1;
      continue;
    }

    if (/^\s*\|/.test(line) && index + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[index + 1]!)) {
      const head = tableCells(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && /^\s*\|/.test(lines[index]!)) {
        rows.push(tableCells(lines[index]!));
        index += 1;
      }
      // Each cell carries its column's name, so a narrow screen can show the rows as stacked cards.
      const labels = head.map((cell) => escapeHtml(cell.replace(/[`*_]/g, '')));
      out.push(
        `<div class="doc-table" role="region" aria-label="${escapeHtml(head.join(', '))}" tabindex="0"><table><thead><tr>${head
          .map((cell) => `<th scope="col">${inline(cell)}</th>`)
          .join('')}</tr></thead><tbody>${rows
          .map((row) => `<tr>${row.map((cell, column) => `<td data-label="${labels[column] ?? ''}">${inline(cell)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`,
      );
      continue;
    }

    const listItem = /^\s*(?:([-*])|(\d+)\.)\s+(.*)$/;
    const first = listItem.exec(line);
    if (first) {
      const ordered = first[2] !== undefined;
      const items: string[] = [];
      while (index < lines.length) {
        const match = listItem.exec(lines[index]!);
        if (match && (match[2] !== undefined) === ordered) {
          items.push(match[3]!);
          index += 1;
        } else if (items.length > 0 && /^\s{2,}\S/.test(lines[index]!)) {
          // A continuation line of the item above.
          items[items.length - 1] += ` ${lines[index]!.trim()}`;
          index += 1;
        } else {
          break;
        }
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map((item) => `<li>${inline(item)}</li>`).join('')}</${tag}>`);
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length && lines[index]!.trim() !== '' && !/^(#{1,6}\s|\s*[-*]\s|\s*\d+\.\s|\s*\|)/.test(lines[index]!)) {
      paragraph.push(lines[index]!.trim());
      index += 1;
    }
    if (paragraph.length === 0) {
      // A line no rule above took, such as a lone `|`: keep it as text.
      paragraph.push(line.trim());
      index += 1;
    }
    out.push(`<p>${inline(paragraph.join(' '))}</p>`);
  }

  return out.join('\n');
}

/** A document's first `#` heading, and the rest of it. */
export function splitTitle(markdown: string): { title: string; body: string } {
  const match = /^#\s+(.+)\n?/m.exec(markdown);
  if (!match) return { title: '', body: markdown };
  return { title: match[1]!.trim(), body: markdown.slice(0, match.index) + markdown.slice(match.index + match[0].length) };
}
