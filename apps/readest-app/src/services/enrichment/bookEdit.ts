import { Book } from '@/types/book';
import { EnvConfigType } from '@/services/environment';
import { saveBookMetadataEdit } from '@/services/bookMetadataEdit';
import { useLibraryStore } from '@/store/libraryStore';

export interface BookEdit {
  title: string;
  author: string;
  subtitle?: string;
  published?: string;
  publisher?: string;
  /** A new cover image. */
  cover?: Blob;
}

/**
 * Change a book's details through Readest's own metadata save, so the file's
 * title can't come back on the next metadata edit. A book whose file isn't on
 * this device only gets its library title and author.
 */
export const saveBookEdit = async (
  envConfig: EnvConfigType,
  book: Book,
  edit: BookEdit,
  isLoggedIn: boolean,
) => {
  const appService = await envConfig.getAppService();
  const metadata =
    book.metadata ??
    (book.downloadedAt ? await appService.fetchBookDetails(book).catch(() => null) : null);
  if (!metadata) {
    await useLibraryStore
      .getState()
      .updateBooks(envConfig, [
        { ...book, title: edit.title, author: edit.author, metadataUpdatedAt: Date.now() },
      ]);
    return;
  }
  const coverUrl = edit.cover ? URL.createObjectURL(edit.cover) : undefined;
  await saveBookMetadataEdit(
    envConfig,
    book,
    {
      ...metadata,
      title: edit.title,
      author: edit.author,
      ...(edit.subtitle !== undefined && { subtitle: edit.subtitle }),
      ...(edit.published !== undefined && { published: edit.published }),
      ...(edit.publisher !== undefined && { publisher: edit.publisher }),
      ...(coverUrl && {
        coverImageUrl: coverUrl,
        coverImageBlobUrl: coverUrl,
        coverImageFile: undefined,
      }),
    },
    book.tags ?? [],
    isLoggedIn,
  );
};
