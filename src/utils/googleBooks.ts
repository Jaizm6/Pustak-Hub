import { normalizeGenre } from './genres';

export interface GoogleBookResult {
  id: string;
  title: string;
  authors: string;
  description: string;
  pageCount: number;
  coverUrl: string | null;
  publishedYear: number | null;
  publisher: string;
  genre: string;
  isbn: string;
  averageRating?: number;
  ratingsCount?: number;
}

export async function searchGoogleBooks(query: string, limit = 5): Promise<GoogleBookResult[]> {
  if (!query || query.trim().length < 2) return [];

  const cleanQuery = encodeURIComponent(query.trim());
  const url = `https://www.googleapis.com/books/v1/volumes?q=${cleanQuery}&maxResults=${limit}&printType=books`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      return [];
    }

    const data = await res.json();
    if (!data.items || !Array.isArray(data.items)) {
      return [];
    }

    return data.items.map((item: any) => {
      const volumeInfo = item.volumeInfo || {};
      const imageLinks = volumeInfo.imageLinks || {};
      
      let cover = imageLinks.thumbnail || imageLinks.smallThumbnail || null;
      if (cover && cover.startsWith('http://')) {
        cover = cover.replace('http://', 'https://');
      }

      // Extract Year
      let pubYear: number | null = null;
      if (volumeInfo.publishedDate) {
        const parsedYear = parseInt(volumeInfo.publishedDate.substring(0, 4));
        if (!isNaN(parsedYear)) pubYear = parsedYear;
      }

      // Extract ISBN
      let isbn = '';
      if (volumeInfo.industryIdentifiers && Array.isArray(volumeInfo.industryIdentifiers)) {
        const isbn13 = volumeInfo.industryIdentifiers.find((id: any) => id.type === 'ISBN_13');
        const isbn10 = volumeInfo.industryIdentifiers.find((id: any) => id.type === 'ISBN_10');
        isbn = isbn13?.identifier || isbn10?.identifier || '';
      }

      const rawCategory = volumeInfo.categories?.[0] || '';
      const mappedGenre = normalizeGenre(rawCategory);

      return {
        id: item.id || Math.random().toString(36),
        title: volumeInfo.title || 'Untitled',
        authors: Array.isArray(volumeInfo.authors) ? volumeInfo.authors.join(', ') : (volumeInfo.authors || 'Unknown'),
        description: volumeInfo.description || '',
        pageCount: volumeInfo.pageCount || 0,
        coverUrl: cover,
        publishedYear: pubYear,
        publisher: volumeInfo.publisher || '',
        genre: mappedGenre,
        isbn,
        averageRating: volumeInfo.averageRating,
        ratingsCount: volumeInfo.ratingsCount,
      };
    });
  } catch (error) {
    console.warn('Google Books search failed:', error);
    return [];
  }
}
