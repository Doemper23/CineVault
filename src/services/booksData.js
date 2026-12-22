// Könyvek a Supabase-ben (public.dm_books, RLS: csak a saját sorok), képbeolvasás.
import { supabase } from './supabaseClient';
import { invoke } from './tagSearch';

const TABLE = 'dm_books';
const PAGE = 1000; // a Supabase egy kérésre legfeljebb ennyi sort ad

const FIELDS = ['kind', 'title', 'author_last', 'author_first', 'contributors', 'language', 'genres', 'status', 'note', 'year', 'edition_year', 'publisher', 'isbn', 'cover_url'];
const toRow = (b) => {
  const row = Object.fromEntries(FIELDS.map((k) => [k, typeof b[k] === 'string' ? b[k].trim() : b[k]]));
  return { ...row, year: Number(b.year) || null, edition_year: Number(b.edition_year) || null, updated_at: new Date().toISOString() };
};
const check = ({ data, error }, what) => {
  if (error) throw new Error(`${what} nem sikerült: ${error.message}`);
  return data;
};

export async function loadBooks() {
  const all = [];
  for (;;) {
    const rows = check(await supabase.from(TABLE).select('*').order('created_at').order('id').range(all.length, all.length + PAGE - 1), 'A könyvek betöltése');
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}
export const addBooks = async (books) => check(await supabase.from(TABLE).insert(books.map(toRow)).select(), 'A mentés');
export const updateBook = async (b) => check(await supabase.from(TABLE).update(toRow(b)).eq('id', b.id).select().single(), 'A mentés');
// Csak a megadott mezőket írja, így a közben kézzel átírt többi adat megmarad.
export const patchBook = async (id, patch) => check(await supabase.from(TABLE).update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).select().single(), 'A mentés');
export const deleteBook = async (id) => check(await supabase.from(TABLE).delete().eq('id', id), 'A törlés');

// JPEG-re alakítja és lekicsinyíti a fotót (az AI ennél nagyobb képet úgyis kicsinyítene).
async function toJpegBase64(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error('Ezt a képet a böngésző nem tudja megnyitni.');
    });
    const k = Math.min(1, 2576 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * k);
    canvas.height = Math.round(img.naturalHeight * k);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}
export const readPhoto = async (file) => (await invoke('dometeka-books', { image: await toJpegBase64(file) })).books || [];
