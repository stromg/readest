// A description cut off by its publisher or store ends in "..." or "…" after
// half a sentence. Ellipsis plus any closing tags at the very end:
const CUT_OFF = /(\.\.\.|…)\s*(<\/[a-z0-9]+>\s*)*$/i;
// A finished sentence: . ! ? with an optional closing quote or bracket, then
// a space or a tag.
const SENTENCE_END = /[.!?]["”’)]?(?=\s|<|$)/g;

/**
 * fork: a book file's description, ending at its last full sentence when the
 * publisher's text was cut off mid-sentence. Untouched otherwise. The HTML is
 * sanitized afterwards, which closes any tag left open by the cut.
 */
export const trimBlurb = (html: string): string => {
  const cut = html.match(CUT_OFF);
  if (!cut || cut.index === undefined) return html;
  const before = html.slice(0, cut.index);
  let end = -1;
  for (const m of before.matchAll(SENTENCE_END)) end = m.index! + m[0].length;
  return end > 0 ? before.slice(0, end) : html;
};

/**
 * Open Library's plain-text description without its trailing notes: a line of
 * dashes and the "Contains:" lists after it, "([source][1])" references and
 * markdown links (kept as their text).
 */
export const cleanOpenLibraryText = (text: string) =>
  text
    .split(/\n\s*-{3,}\s*\n/)[0]!
    .replace(/\(\[source\]\[\d+\]\)/gi, '')
    .replace(/^\s*\[\d+\]:\s*\S+\s*$/gm, '')
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1')
    .trim();

export type BlurbSource = 'file' | 'hardcover' | 'openlibrary';

/**
 * The description to show under "From the book": the file's own, else
 * Hardcover's, else Open Library's, as plain paragraphs (a cut-off ending
 * trimmed). The page condenses or shortens a long one. Null when none has text.
 */
export const pickBlurb = (from: {
  file?: string | null;
  hardcover?: string | null;
  openLibrary?: string | null;
}): { source: BlurbSource; text: string } | null => {
  const hasText = (s?: string | null) => !!s && s.replace(/<[^>]+>/g, '').trim().length > 0;
  const short = (text: string) => trimBlurb(text.trim());
  if (hasText(from.file)) return { source: 'file', text: short(htmlToParagraphs(from.file!)) };
  if (hasText(from.hardcover)) return { source: 'hardcover', text: short(from.hardcover!) };
  const ol = from.openLibrary ? cleanOpenLibraryText(from.openLibrary) : '';
  if (ol) return { source: 'openlibrary', text: short(ol) };
  return null;
};

/** A description's HTML as plain paragraphs (blank line between them). */
export const htmlToParagraphs = (html: string) =>
  html
    .replace(/<\/(p|div|h\d|li|blockquote)>|<br\s*\/?>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');

/**
 * At most about `maxWords` words, ending at a full sentence: a blurb's length.
 * The first sentence is always kept, however long.
 */
export const shortenToWords = (text: string, maxWords = 150) => {
  const sentences = text.match(/[^.!?]+[.!?]+["”’)]?\s*|[^.!?]+$/g) ?? [text];
  let out = '';
  let words = 0;
  for (const s of sentences) {
    const n = s.trim().split(/\s+/).length;
    if (out && words + n > maxWords) break;
    out += s;
    words += n;
  }
  return out.trim();
};
