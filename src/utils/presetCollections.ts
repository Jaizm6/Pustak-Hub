import { Book } from '../types/book';
import { uid } from './storage';

export interface PresetBookPack {
  id: string;
  name: string;
  subtitle: string;
  badge: string;
  books: Array<{
    title: string;
    author: string;
    genre: string;
    totalPages: number;
    publishedYear: number;
    globalRating: number;
    series?: string;
    seriesIndex?: number;
    synopsis: string;
  }>;
}

export const PRESET_BOOK_PACKS: PresetBookPack[] = [
  {
    id: 'indian-wisdom',
    name: 'Indian Wisdom & Classics',
    subtitle: 'Timeless philosophy, strategy & literary gems',
    badge: '4 Books',
    books: [
      {
        title: 'Arthashastra',
        author: 'Kautilya (Chanakya)',
        genre: 'Philosophy',
        totalPages: 432,
        publishedYear: -300,
        globalRating: 4.35,
        synopsis:
          'Ancient Indian treatise on statecraft, economic policy, military strategy, and disciplined leadership.',
      },
      {
        title: 'Gitanjali',
        author: 'Rabindranath Tagore',
        genre: 'Poetry',
        totalPages: 144,
        publishedYear: 1910,
        globalRating: 4.28,
        synopsis:
          'Nobel Prize-winning collection of deeply reflective poems on devotion, nature, and human spirit.',
      },
      {
        title: 'The Guide',
        author: 'R.K. Narayan',
        genre: 'Fiction',
        totalPages: 247,
        publishedYear: 1958,
        globalRating: 4.12,
        series: 'Malgudi Chronicles',
        seriesIndex: 1,
        synopsis:
          'The transformation of Railway Raju from a charming tour guide in Malgudi to a revered spiritual figure.',
      },
      {
        title: 'Wings of Fire',
        author: 'A.P.J. Abdul Kalam',
        genre: 'Biography',
        totalPages: 180,
        publishedYear: 1999,
        globalRating: 4.46,
        synopsis:
          'Autobiography tracing Dr. Kalam’s journey from Rameswaram to leading India’s space and missile programs.',
      },
    ],
  },
  {
    id: 'stoic-philosophy',
    name: 'Stoic & Mindful Mastery',
    subtitle: 'Foundational texts on resilience & clarity',
    badge: '4 Books',
    books: [
      {
        title: 'Meditations',
        author: 'Marcus Aurelius',
        genre: 'Philosophy',
        totalPages: 254,
        publishedYear: 180,
        globalRating: 4.38,
        synopsis:
          'Private journals of the Roman Emperor offering timeless Stoic counsel on duty, equanimity, and self-mastery.',
      },
      {
        title: 'Letters from a Stoic',
        author: 'Seneca',
        genre: 'Philosophy',
        totalPages: 256,
        publishedYear: 65,
        globalRating: 4.42,
        synopsis:
          'Practical moral epistles on time, friendship, adversity, and living a deliberate life.',
      },
      {
        title: 'Discourses and Selected Writings',
        author: 'Epictetus',
        genre: 'Philosophy',
        totalPages: 304,
        publishedYear: 108,
        globalRating: 4.33,
        synopsis:
          'Direct teachings on distinguishing between what is within our control and what is not.',
      },
      {
        title: 'Man’s Search for Meaning',
        author: 'Viktor E. Frankl',
        genre: 'Psychology',
        totalPages: 165,
        publishedYear: 1946,
        globalRating: 4.49,
        synopsis:
          'Memoir and logotherapy exploration showing how human purpose endures through extreme suffering.',
      },
    ],
  },
  {
    id: 'scifi-worldbuilding',
    name: 'Sci-Fi & Speculative Epics',
    subtitle: 'Grand sagas of technology, ecology & cosmos',
    badge: '4 Books',
    books: [
      {
        title: 'Dune',
        author: 'Frank Herbert',
        genre: 'Sci-Fi',
        totalPages: 688,
        publishedYear: 1965,
        globalRating: 4.28,
        series: 'Dune Chronicles',
        seriesIndex: 1,
        synopsis:
          'On the desert planet Arrakis, young Paul Atreides navigates interstellar politics, ecology, and destiny.',
      },
      {
        title: 'Foundation',
        author: 'Isaac Asimov',
        genre: 'Sci-Fi',
        totalPages: 244,
        publishedYear: 1951,
        globalRating: 4.19,
        series: 'Foundation Series',
        seriesIndex: 1,
        synopsis:
          'Hari Seldon uses psychohistory to preserve human knowledge across the fall of a galactic empire.',
      },
      {
        title: 'Project Hail Mary',
        author: 'Andy Weir',
        genre: 'Sci-Fi',
        totalPages: 496,
        publishedYear: 2021,
        globalRating: 4.52,
        synopsis:
          'A lone astronaut wakes up on a deep-space mission to save Earth using hard science and unexpected friendship.',
      },
      {
        title: 'The Left Hand of Darkness',
        author: 'Ursula K. Le Guin',
        genre: 'Sci-Fi',
        totalPages: 304,
        publishedYear: 1969,
        globalRating: 4.11,
        series: 'Hainish Cycle',
        seriesIndex: 4,
        synopsis:
          'An envoy to the ice world of Gethen navigates diplomacy, loyalty, and a society beyond fixed gender.',
      },
    ],
  },
];

export function instantiatePresetPack(pack: PresetBookPack, existingBooks: Book[]): Book[] {
  const existingTitles = new Set(
    existingBooks.map((b) => `${b.title.toLowerCase().trim()}::${(b.author || '').toLowerCase().trim()}`)
  );
  const nowIso = new Date().toISOString();
  const created: Book[] = [];

  pack.books.forEach((item, idx) => {
    const key = `${item.title.toLowerCase().trim()}::${item.author.toLowerCase().trim()}`;
    if (existingTitles.has(key)) return;
    created.push({
      id: uid(),
      title: item.title,
      author: item.author,
      genre: item.genre,
      totalPages: item.totalPages,
      pagesRead: 0,
      status: 'planned',
      notes: '',
      synopsis: item.synopsis,
      rating: 0,
      globalRating: item.globalRating,
      publishedYear: item.publishedYear > 0 ? item.publishedYear : undefined,
      series: item.series,
      seriesIndex: item.seriesIndex,
      format: 'epub',
      addedAt: Date.now() - idx * 500,
      updatedAt: nowIso,
      deletedAt: null,
    });
  });

  return created;
}

export {
  loadStrictOfflineMode,
  saveStrictOfflineMode,
  bookMatchesQuery,
  fuzzyMatchesQuery,
} from './librarySearchUtils';

