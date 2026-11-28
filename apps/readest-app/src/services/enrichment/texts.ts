import { generateText, type LanguageModel } from 'ai';
import { createOllama } from 'ai-sdk-ollama';
import { AppService } from '@/types/system';
import type { AISettings } from '@/services/ai/types';
import { getAIProvider } from '@/services/ai/providers';
import { getAIFetch } from '@/services/ai/utils/httpFetch';
import type { BookDetails } from './details';
import type { CatalogueRecord } from './openlibrary';
import { withDb } from './db';

/**
 * Texts written for a book page: an AI essay about the book and an AI summary
 * of reader reviews. Each is written once on request, stored, and editable.
 * Quotes are never written by the model: they are cut verbatim from reviews.
 */
export type TextKind = 'essay' | 'reviews' | 'author';

export interface BookText {
  bookHash: string;
  kind: TextKind;
  text: string;
  model: string | null;
  edited: boolean;
  updatedAt: number;
}

type Row = {
  book_hash: string;
  kind: string;
  text: string;
  model: string | null;
  edited: number;
  updated_at: number;
};

const fromRow = (r: Row): BookText => ({
  bookHash: r.book_hash,
  kind: r.kind as TextKind,
  text: r.text,
  model: r.model,
  edited: !!r.edited,
  updatedAt: r.updated_at,
});

const UPSERT_SQL = `INSERT INTO book_texts (book_hash, kind, text, model, edited, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(book_hash, kind) DO UPDATE SET
    text = excluded.text, model = excluded.model, edited = excluded.edited,
    updated_at = excluded.updated_at`;

const toParams = (t: BookText) => [
  t.bookHash,
  t.kind,
  t.text,
  t.model,
  t.edited ? 1 : 0,
  t.updatedAt,
];

export const loadTexts = (appService: AppService, bookHash: string) =>
  withDb(appService, async (db) => {
    // an empty text (a failed model call stored by an older build) counts as missing
    const rows = await db.select<Row>(
      "SELECT * FROM book_texts WHERE book_hash = ? AND trim(text) != ''",
      [bookHash],
    );
    return Object.fromEntries(rows.map((r) => [r.kind, fromRow(r)])) as Partial<
      Record<TextKind, BookText>
    >;
  });

export const saveText = (appService: AppService, t: BookText) =>
  withDb(appService, (db) => db.execute(UPSERT_SQL, toParams(t)));

export const exportTexts = (appService: AppService) =>
  withDb(appService, async (db) => (await db.select<Row>('SELECT * FROM book_texts')).map(fromRow));

/** Restore from a backup; a newer local text is kept. */
export const importTexts = (appService: AppService, texts: BookText[]) =>
  withDb(appService, async (db) => {
    for (const t of texts) {
      await db.execute(
        `${UPSERT_SQL} WHERE excluded.updated_at > book_texts.updated_at`,
        toParams(t),
      );
    }
  });

/** What the model gets to work from. Nothing else: it must not invent facts. */
export interface BookMaterial {
  title: string;
  author: string;
  year?: string;
  publisher?: string;
  subjects: string[];
  fileDescription?: string;
  details: BookDetails | null;
  /** The book as identified on Open Library, when found. */
  found?: CatalogueRecord | null;
}

const stripHtml = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

const materialBlock = (m: BookMaterial) => {
  const lines = [
    `Title: ${m.title}`,
    `Author: ${m.author || 'unknown'}`,
    m.year && `Year of this edition: ${m.year}`,
    m.publisher && `Publisher: ${m.publisher}`,
    m.subjects.length > 0 && `Subjects: ${m.subjects.join(', ')}`,
    m.details?.genres.length && `Genres (Hardcover): ${m.details.genres.join(', ')}`,
    m.fileDescription &&
      `Description from the book file: ${clip(stripHtml(m.fileDescription), 1500)}`,
    m.details?.description && `Description (Hardcover): ${clip(m.details.description, 1500)}`,
    m.details?.lists.length &&
      `Reader lists it is on: ${m.details.lists.map((l) => `"${l.name}"`).join(', ')}`,
    m.found &&
      [
        '',
        'Catalogue record (Open Library, Wikipedia). This identifies the book; the title above may be just a file name:',
        `Title: ${m.found.title}`,
        m.found.authors.length > 0 && `Authors: ${m.found.authors.join(', ')}`,
        m.found.year && `First published: ${m.found.year}`,
        m.found.publisher && `Publisher: ${m.found.publisher}`,
        m.found.pages && `Pages: ${m.found.pages}`,
        m.found.subjects.length > 0 && `Subjects: ${m.found.subjects.join(', ')}`,
        m.found.description && `Description: ${clip(m.found.description, 1500)}`,
        m.found.wikipedia && `Wikipedia: ${clip(m.found.wikipedia, 1500)}`,
      ]
        .filter(Boolean)
        .join('\n'),
  ];
  return lines.filter(Boolean).join('\n');
};

const reviewsBlock = (d: BookDetails | null) =>
  (d?.reviews ?? [])
    .map(
      (r, i) =>
        `Review ${i + 1} (${r.rating != null ? `${r.rating}/5` : 'no rating'}, ${r.likes} likes): ${clip(r.text, 700)}`,
    )
    .join('\n\n');

const RULES = `Use only the material given and facts you are certain of. Write only what you can say and leave out the rest: never mention the material, the source, the file, these instructions or what is missing. A short text is fine; don't pad it. Never invent quotes, names, dates or plot details. Plain, direct English, no hype words, no headings, no bullet lists.`;

export const buildEssayPrompt = (m: BookMaterial) => ({
  system: `You write the short "About this book" text on a reader's personal book page. ${RULES}`,
  prompt:
    `Write about 180 words: what this book is and who it is for, and the books it is often read alongside if you know them. ${
      m.details?.reviews.length
        ? 'Where the reader reviews below agree on something, mention it in passing ("readers note …").'
        : 'There are no reader reviews; do not mention reviews.'
    }

${materialBlock(m)}

${reviewsBlock(m.details)}`.trim(),
});

export const buildReviewSummaryPrompt = (m: BookMaterial) => ({
  system: `You summarize reader reviews for a personal book page. ${RULES}`,
  prompt: `In 3 to 5 sentences, summarize what these readers praise and what they criticise, and what kind of reader liked or disliked the book. Do not quote; just summarize.

Book: ${m.title} by ${m.author || 'unknown'}

${reviewsBlock(m.details)}`,
});

/** Up to `n` short verbatim quotes: the first sentence of the most-liked reviews. */
export const pickQuotes = (d: BookDetails | null, n = 3) =>
  (d?.reviews ?? [])
    .map((r) => {
      const sentence = stripHtml(r.text)
        .match(/^.{20,220}?[.!?](\s|$)/)?.[0]
        ?.trim();
      return sentence ? { text: sentence, user: r.user, rating: r.rating } : null;
    })
    .filter((q): q is NonNullable<typeof q> => !!q)
    .slice(0, n);

export const modelName = (ai: AISettings) =>
  ai.provider === 'ollama'
    ? ai.ollamaModel
    : ai.provider === 'openrouter'
      ? (ai.openrouterModel ?? 'openrouter')
      : ai.provider;

/**
 * The model from Readest's AI settings. For Ollama the model is built here so
 * it can run without its hidden "thinking" pass (5x fewer tokens for a short
 * text) and stay loaded between books during a library run.
 */
export const textModel = (ai: AISettings, model?: string): LanguageModel =>
  ai.provider === 'ollama'
    ? createOllama({ baseURL: ai.ollamaBaseUrl || 'http://127.0.0.1:11434', fetch: getAIFetch() })(
        model || ai.ollamaModel || 'llama3.2',
        { think: false, keep_alive: '30m' },
      )
    : getAIProvider(
        model ? { ...ai, openrouterModel: model, aiGatewayModel: model } : ai,
      ).getModel();

/** Write one text with the model set in Readest's AI settings, store it, return it. */
export const writeText = async (
  appService: AppService,
  ai: AISettings,
  bookHash: string,
  kind: TextKind,
  material: BookMaterial,
): Promise<BookText> => {
  const { system, prompt } =
    kind === 'essay' ? buildEssayPrompt(material) : buildReviewSummaryPrompt(material);
  const result = await generateText({ model: textModel(ai), system, prompt });
  if (!result.text.trim()) throw new Error('The model returned an empty text');
  const text: BookText = {
    bookHash,
    kind,
    text: result.text.trim(),
    model: modelName(ai) ?? null,
    edited: false,
    updatedAt: Date.now(),
  };
  await saveText(appService, text);
  return text;
};

/**
 * Author bios are stored once per author (Open Library key) and shared by all
 * of that author's books: the row's book_hash is "author:<key>".
 */
const authorRowKey = (authorKey: string) => `author:${authorKey}`;

export const loadAuthorBio = async (appService: AppService, authorKey: string) =>
  (await loadTexts(appService, authorRowKey(authorKey))).author ?? null;

const GENERAL_KNOWLEDGE = ' (general knowledge)';

/** The bio was written from the model's own knowledge, not from a source. */
export const isFromGeneralKnowledge = (t: BookText) => !!t.model?.endsWith(GENERAL_KNOWLEDGE);

/** The model did not know who the author is; stored so it is not asked again. */
export const UNKNOWN_AUTHOR = 'UNKNOWN';

/**
 * Write the author's short bio (~80 words). With source text (Open Library,
 * Wikipedia) it only shortens that. Without, it writes from the model's own
 * knowledge (main model, then the backup model if set), using the author's
 * book to know which person is meant; when no model knows the person it
 * describes them only through the book. UNKNOWN (stored, shown as nothing)
 * only when it cannot say even that.
 */
export const writeAuthorBio = async (
  appService: AppService,
  ai: AISettings,
  authorKey: string,
  name: string,
  source: string,
  bookTitles: string[] = [],
): Promise<BookText | null> => {
  const books = bookTitles.filter(Boolean).slice(0, 8);
  const fromSource = !!source.trim();
  if (!fromSource && !books.length) return null;
  const system = `You write the short author note on a reader's personal book page. ${RULES} Never invent facts.`;
  const ask = async (prompt: string, model?: string) =>
    (await generateText({ model: textModel(ai, model), system, prompt })).text.trim();
  const bookList = books.map((b) => `"${b}"`).join(', ');

  let text: string;
  let usedModel = modelName(ai) ?? 'ai';
  if (fromSource) {
    text = await ask(
      `In about 80 words, say who ${name} is and what they are known for, with their best-known works if the source names them. Use only this source:\n\n${clip(stripHtml(source), 3000)}`,
    );
  } else {
    // No source: the main model, then the backup model, each only if certain;
    // otherwise describe the author only through the book.
    const strict = `${name} is the author of: ${bookList}. In about 80 words, say who this author is and what they are known for, from what you know. The books tell you which ${name} this is; never describe someone else with the same name. If you know nothing about this author beyond the titles above, answer exactly ${UNKNOWN_AUTHOR} and nothing else.`;
    text = await ask(strict);
    if (text === UNKNOWN_AUTHOR && ai.backupModel) {
      text = await ask(strict, ai.backupModel);
      if (text !== UNKNOWN_AUTHOR) usedModel = ai.backupModel;
    }
    if (text === UNKNOWN_AUTHOR) {
      text = await ask(
        `${name} is the author of: ${bookList}. Write one or two sentences that describe ${name} only through these books: that they wrote them and what the books are about. No other facts about the person, and don't mention missing information. Answer exactly ${UNKNOWN_AUTHOR} if you cannot say what the books are about.`,
      );
    }
  }
  if (!text) throw new Error('The model returned an empty text');
  const row: BookText = {
    bookHash: authorRowKey(authorKey),
    kind: 'author',
    text,
    model: `${usedModel}${fromSource ? '' : GENERAL_KNOWLEDGE}`,
    edited: false,
    updatedAt: Date.now(),
  };
  await saveText(appService, row);
  return text === UNKNOWN_AUTHOR ? null : row;
};
