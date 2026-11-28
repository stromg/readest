import { Book } from '@/types/book';
import { AppService } from '@/types/system';

/**
 * Move an in-place book's file into a `_deleted` folder beside it (copy,
 * check, then remove the original), so deleting from the book page is
 * recoverable and the folder scan does not import it again (isInHiddenDir).
 * Returns the new path, or null for a book whose file Readest stores itself.
 */
export const moveBookFileToTrash = async (
  appService: AppService,
  book: Book,
): Promise<string | null> => {
  const src = book.filePath;
  if (!src || !src.startsWith('/')) return null;
  const cut = src.lastIndexOf('/');
  const dir = `${src.slice(0, cut)}/_deleted`;
  const name = src.slice(cut + 1);
  let dst = `${dir}/${name}`;
  if (await appService.exists(dst, 'None')) {
    const dot = name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    dst = `${dir}/${stem} (${Date.now()})${ext}`;
  }
  await appService.createDir(dir, 'None', true);
  await appService.copyFile(src, 'None', dst, 'None');
  if (!(await appService.exists(dst, 'None')))
    throw new Error(`Could not move ${name} to _deleted`);
  await appService.deleteFile(src, 'None');
  return dst;
};
