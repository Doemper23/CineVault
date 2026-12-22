// Google Books, Moly és (képregénynél) GCD a dometeka-catalog Edge Functionön át; a kulcsok a szerveren vannak.
import { titleVariants, volumeOf } from './bookLogic.js';
import { pickEditions } from './bookSync.js';
import { invoke } from './tagSearch';

// { editions, near, missing, failed }: editions a biztos egyezések, near az elírt szerzőjű pontos cím. Hibánál sem dob kivételt.
export async function searchMore(book) {
  try {
    const { editions, missing, failed } = await invoke('dometeka-catalog', {
      titles: titleVariants(book).slice(0, 3),
      author: book.author_last,
      isbn: book.isbn || '',
      volume: volumeOf(book.title),
      language: book.language,
      kind: book.kind,
    });
    return { ...pickEditions(book, editions), missing, failed };
  } catch {
    return { editions: [], near: null, missing: [], failed: ['katalógus'] };
  }
}
