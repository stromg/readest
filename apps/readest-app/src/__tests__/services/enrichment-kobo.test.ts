import { describe, expect, it } from 'vitest';
import type { Book } from '@/types/book';
import { useSettingsStore } from '@/store/settingsStore';
import type { SystemSettings } from '@/types/settings';
import {
  koboDestination,
  koboVolume,
  koboPathsFor,
  matchKoboBooks,
  type KoboBook,
} from '@/services/enrichment/kobo';

const lib = (hash: string, title: string, author: string, deletedAt?: number) =>
  ({ hash, title, author, deletedAt }) as unknown as Book;
const kobo = (path: string, hash: string, title: string, author: string): KoboBook => ({
  path,
  hash,
  title,
  author,
});

describe('matchKoboBooks', () => {
  const library = [
    lib('a', 'The Federalist: a collection of essays', 'Alexander Hamilton and James Madison'),
    lib('b', 'Emma', 'Jane Austen'),
    lib('c', 'Middlemarch', 'Someone Else'),
    lib('d', 'Utopia', 'Thomas More', 5),
  ];

  it('pairs converted Kobo copies by title and a shared author name', () => {
    const { matched, unmatched } = matchKoboBooks(
      [
        kobo('/k/1', 'x1', 'The Federalist', 'Jim Madison, Alex Hamilton'),
        kobo('/k/2', 'b', 'Anything', 'Anyone'),
      ],
      library,
    );
    expect([...matched]).toEqual([
      ['/k/1', 'a'],
      ['/k/2', 'b'],
    ]);
    expect(unmatched).toEqual([]);
  });

  it('imports books whose title has another author, or only a deleted copy', () => {
    const { matched, unmatched } = matchKoboBooks(
      [
        kobo('/k/3', 'x3', 'Middlemarch', 'George Eliot'),
        kobo('/k/4', 'x4', 'Utopia', 'Thomas More'),
      ],
      library,
    );
    expect(matched.size).toBe(0);
    expect(unmatched.map((k) => k.path)).toEqual(['/k/3', '/k/4']);
  });
});

describe('koboPathsFor', () => {
  it('finds the Kobo files of the chosen books only', () => {
    const library = [lib('a', 'Emma', 'Jane Austen'), lib('b', 'Middlemarch', 'George Eliot')];
    const onKobo = [
      kobo('/k/emma', 'x1', 'Emma', 'Jane Austen'),
      kobo('/k/middlemarch', 'b', 'Middlemarch', 'George Eliot'),
      kobo('/k/other', 'x3', 'Not In Library', 'Nobody'),
    ];
    expect(koboPathsFor(onKobo, library, ['a'])).toEqual(['/k/emma']);
    expect(koboPathsFor(onKobo, library, ['a', 'b']).sort()).toEqual(['/k/emma', '/k/middlemarch']);
    expect(koboPathsFor(onKobo, library, [])).toEqual([]);
  });
});

describe('koboDestination', () => {
  it('files a book under its author, like Calibre does', () => {
    expect(koboDestination(lib('a', 'Emma: A Novel', 'Jane Austen'), 'epub')).toBe(
      '/Volumes/KOBOeReader/Jane Austen/Emma_ A Novel - Jane Austen.epub',
    );
    expect(koboDestination(lib('b', 'Untitled', ''), 'pdf')).toBe(
      '/Volumes/KOBOeReader/Unknown/Untitled - Unknown.pdf',
    );
  });
});

describe('koboVolume', () => {
  const set = (koboVolume?: string) =>
    useSettingsStore.setState({ settings: { koboVolume } as SystemSettings });

  it('uses the mount set in Settings, and the usual one when unset or not under /Volumes', () => {
    set('/Volumes/KOBO');
    expect(koboVolume()).toBe('/Volumes/KOBO');
    expect(koboDestination(lib('a', 'Emma', 'Jane Austen'), 'epub')).toBe(
      '/Volumes/KOBO/Jane Austen/Emma - Jane Austen.epub',
    );
    set(undefined);
    expect(koboVolume()).toBe('/Volumes/KOBOeReader');
    set('/Users/someone/Books');
    expect(koboVolume()).toBe('/Volumes/KOBOeReader');
    set('/Volumes/KOBO/sub');
    expect(koboVolume()).toBe('/Volumes/KOBOeReader');
    set(undefined);
  });
});

describe('Kobo copies and formats', () => {
  it('pairs a Kobo file with the library file in the same format', () => {
    const library = [
      { ...lib('pdf', 'Ethan Frome', 'Edith Wharton'), format: 'PDF' },
      { ...lib('epub', 'Ethan Frome', 'Edith Wharton'), format: 'EPUB' },
    ] as Book[];
    const fromKobo = (path: string) =>
      matchKoboBooks([kobo(path, 'x', 'Ethan Frome', 'Edith Wharton')], library).matched.get(path);
    expect(fromKobo('/k/Ethan Frome - Edith Wharton.kepub.epub')).toBe('epub');
    expect(fromKobo('/k/Ethan Frome - Edith Wharton.pdf')).toBe('pdf');
  });
});
