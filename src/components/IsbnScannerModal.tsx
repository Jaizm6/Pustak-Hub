import React, { useState, useEffect, useRef } from 'react';
import { ArrowLeft, X, Camera, Scan, BookOpen, Search, Check, AlertCircle, Loader2 } from 'lucide-react';
import { Html5QrcodeScanner, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Book } from '../types/book';
import { uid } from '../utils/storage';
import { AI_SERVER_REQUIRED_MESSAGE, apiHeaders, apiUrl, isAiServerUnavailable } from '../utils/apiBase';

interface IsbnScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddBook: (book: Book) => void;
  showToast: (msg: string) => void;
}

export const IsbnScannerModal: React.FC<IsbnScannerModalProps> = ({
  isOpen,
  onClose,
  onAddBook,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<'camera' | 'manual'>('camera');
  const [isbnInput, setIsbnInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchedBook, setFetchedBook] = useState<Partial<Book> | null>(null);
  const scannerRef = useRef<Html5QrcodeScanner | null>(null);

  useEffect(() => {
    if (!isOpen) {
      if (scannerRef.current) {
        scannerRef.current.clear().catch(() => {});
        scannerRef.current = null;
      }
      setFetchedBook(null);
      setError(null);
      return;
    }

    if (activeTab === 'camera') {
      const timeout = setTimeout(() => {
        try {
          const scanner = new Html5QrcodeScanner(
            'isbn-reader',
            {
              fps: 10,
              qrbox: { width: 250, height: 150 },
              formatsToSupport: [
                Html5QrcodeSupportedFormats.EAN_13,
                Html5QrcodeSupportedFormats.EAN_8,
                Html5QrcodeSupportedFormats.UPC_A,
                Html5QrcodeSupportedFormats.CODE_128,
              ],
            },
            /* verbose= */ false
          );

          scanner.render(
            (scannedText) => {
              const cleanIsbn = scannedText.replace(/[^0-9X]/gi, '');
              if (cleanIsbn.length >= 10) {
                scanner.clear().catch(() => {});
                scannerRef.current = null;
                handleFetchBookByIsbn(cleanIsbn);
              }
            },
            (scanError) => {
              // Ignore background scanning frame errors
            }
          );
          scannerRef.current = scanner;
        } catch (err) {
          console.warn('Camera scanner initialization error:', err);
        }
      }, 300);

      return () => {
        clearTimeout(timeout);
        if (scannerRef.current) {
          scannerRef.current.clear().catch(() => {});
          scannerRef.current = null;
        }
      };
    }
  }, [isOpen, activeTab]);

  if (!isOpen) return null;

  const handleFetchBookByIsbn = async (isbn: string) => {
    setLoading(true);
    setError(null);
    setFetchedBook(null);

    const cleanIsbn = isbn.replace(/[^0-9X]/gi, '');

    try {
      // Try 1: Open Library API
      const openLibRes = await fetch(
        `https://openlibrary.org/api/books?bibkeys=ISBN:${cleanIsbn}&format=json&jscmd=data`
      );
      const openLibData = await openLibRes.json();
      const bookKey = `ISBN:${cleanIsbn}`;

      if (openLibData && openLibData[bookKey]) {
        const item = openLibData[bookKey];
        const title = item.title || 'Unknown Title';
        const authors = item.authors ? item.authors.map((a: any) => a.name).join(', ') : 'Unknown Author';
        const coverUrl =
          item.cover?.large ||
          item.cover?.medium ||
          `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-L.jpg`;
        const totalPages = item.number_of_pages || 300;
        const genre = item.subjects ? item.subjects[0]?.name || 'Classics' : 'Classics';

        setFetchedBook({
          title,
          author: authors,
          isbn: cleanIsbn,
          coverUrl,
          totalPages,
          genre,
          status: 'planned',
          synopsis: item.notes || `ISBN ${cleanIsbn} fetched via Open Library.`,
        });
        setLoading(false);
        return;
      }

      // Try 2: Google Books API
      const googleRes = await fetch(
        `https://www.googleapis.com/books/v1/volumes?q=isbn:${cleanIsbn}`
      );
      const googleData = await googleRes.json();

      if (googleData.items && googleData.items.length > 0) {
        const info = googleData.items[0].volumeInfo;
        const title = info.title || 'Unknown Title';
        const authors = info.authors ? info.authors.join(', ') : 'Unknown Author';
        const coverUrl =
          info.imageLinks?.thumbnail?.replace('http:', 'https:') ||
          `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-L.jpg`;
        const totalPages = info.pageCount || 300;
        const genre = info.categories ? info.categories[0] : 'Classics';

        setFetchedBook({
          title,
          author: authors,
          isbn: cleanIsbn,
          coverUrl,
          totalPages,
          genre,
          status: 'planned',
          synopsis: info.description || `ISBN ${cleanIsbn} fetched via Google Books.`,
        });
        setLoading(false);
        return;
      }

      // Fallback: Gemini AI Fill
      if (isAiServerUnavailable()) {
        throw new Error(AI_SERVER_REQUIRED_MESSAGE);
      }
      const geminiRes = await fetch(apiUrl('/api/gemini/autofill'), {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ title: `ISBN ${cleanIsbn}` }),
      });
      if (geminiRes.ok) {
        const data = await geminiRes.json();
        setFetchedBook({
          title: data.title || `Book (ISBN ${cleanIsbn})`,
          author: data.author || 'Unknown Author',
          isbn: cleanIsbn,
          coverUrl: `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-L.jpg`,
          totalPages: data.totalPages || 320,
          genre: data.genre || 'Classics',
          status: 'planned',
          synopsis: data.synopsis || `Metadata generated for ISBN ${cleanIsbn}.`,
        });
        setLoading(false);
        return;
      }

      throw new Error(`Could not locate book details for ISBN: ${cleanIsbn}`);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch book by ISBN');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmAdd = () => {
    if (!fetchedBook || !fetchedBook.title) return;
    const newBook: Book = {
      id: uid(),
      title: fetchedBook.title,
      author: fetchedBook.author || 'Unknown Author',
      genre: fetchedBook.genre || 'Classics',
      status: 'planned',
      pagesRead: 0,
      totalPages: fetchedBook.totalPages || 300,
      rating: 0,
      coverUrl: fetchedBook.coverUrl || '',
      isbn: fetchedBook.isbn,
      synopsis: fetchedBook.synopsis || '',
      notes: '',
      addedAt: Date.now(),
    };
    onAddBook(newBook);
    showToast(`Added "${newBook.title}" to your library! 📚`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200 select-none">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-3xl w-full max-w-md max-h-[90vh] flex flex-col shadow-2xl overflow-hidden font-sans text-xs">
        {/* Header */}
        <div className="px-4 py-3 bg-[var(--surface2)] border-b border-[var(--border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Go back"
              title="Back"
              className="m3-press w-9 h-9 rounded-full bg-[var(--surface)] hover:bg-[var(--surface3)] text-[var(--amber)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
            </button>
            <div className="w-8 h-8 rounded-full bg-[var(--amber)]/15 border border-[var(--amber)]/30 flex items-center justify-center text-[var(--amber)] shrink-0">
              <Scan className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-[var(--amber)] truncate">ISBN Barcode Scanner</h3>
              <p className="text-[10px] text-[var(--text3)] truncate">Scan physical book barcodes to instant-add</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-full hover:bg-[var(--surface3)] text-[var(--text2)] hover:text-[var(--text)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Toggle */}
        <div className="flex border-b border-[var(--border)] bg-[var(--surface2)]">
          <button
            onClick={() => {
              setActiveTab('camera');
              setFetchedBook(null);
              setError(null);
            }}
            className={`flex-1 py-2.5 font-bold text-xs flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'camera'
                ? 'border-[var(--amber)] text-[var(--amber)] bg-[var(--surface)]'
                : 'border-transparent text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            <Camera className="w-4 h-4" /> Camera Scanner
          </button>
          <button
            onClick={() => {
              setActiveTab('manual');
              if (scannerRef.current) {
                scannerRef.current.clear().catch(() => {});
                scannerRef.current = null;
              }
              setFetchedBook(null);
              setError(null);
            }}
            className={`flex-1 py-2.5 font-bold text-xs flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'manual'
                ? 'border-[var(--amber)] text-[var(--amber)] bg-[var(--surface)]'
                : 'border-transparent text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            <BookOpen className="w-4 h-4" /> Enter ISBN
          </button>
        </div>

        {/* Content */}
        <div className="p-4 flex-1 overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-400 rounded-2xl flex items-center gap-2 text-xs">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading && (
            <div className="py-8 text-center space-y-2">
              <Loader2 className="w-8 h-8 text-[var(--amber)] animate-spin mx-auto" />
              <div className="font-bold text-xs text-[var(--text)]">Fetching Book Metadata...</div>
              <div className="text-[10px] text-[var(--text3)]">Checking Open Library & Google Books</div>
            </div>
          )}

          {/* Fetched Book Preview */}
          {fetchedBook && !loading && (
            <div className="p-3.5 bg-gradient-to-br from-[var(--surface2)] to-[var(--surface3)] border border-[var(--amber)]/40 rounded-2xl space-y-3">
              <div className="flex gap-3">
                <img
                  src={fetchedBook.coverUrl || 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c'}
                  alt={fetchedBook.title}
                  className="w-16 h-24 object-cover rounded-xl border border-[var(--border)] shadow-md flex-shrink-0"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
                <div className="flex-1 min-w-0 space-y-1">
                  <span className="text-[9px] font-bold text-[var(--amber)] bg-[var(--amber)]/10 px-2 py-0.5 rounded-full uppercase">
                    Scanned ISBN: {fetchedBook.isbn}
                  </span>
                  <h4 className="font-bold text-xs text-[var(--text)] line-clamp-2 leading-snug">
                    {fetchedBook.title}
                  </h4>
                  <p className="text-[10px] text-[var(--text2)] truncate">{fetchedBook.author}</p>
                  <div className="flex items-center gap-2 text-[9px] text-[var(--text3)] pt-1">
                    <span>{fetchedBook.genre}</span> • <span>{fetchedBook.totalPages} pages</span>
                  </div>
                </div>
              </div>

              {fetchedBook.synopsis && (
                <p className="text-[10px] text-[var(--text2)] line-clamp-2 bg-[var(--surface)] p-2 rounded-xl border border-[var(--border)]">
                  {fetchedBook.synopsis}
                </p>
              )}

              <button
                onClick={handleConfirmAdd}
                className="w-full py-2.5 bg-[var(--amber)] text-[var(--bg)] font-bold rounded-xl flex items-center justify-center gap-2 hover:opacity-90 transition-opacity cursor-pointer text-xs"
              >
                <Check className="w-4 h-4 stroke-[3]" /> Add to My Pustak HUB Library
              </button>
            </div>
          )}

          {/* Camera View */}
          {activeTab === 'camera' && !fetchedBook && !loading && (
            <div className="space-y-3">
              <div className="text-[11px] text-[var(--text2)] text-center">
                Point your camera at the ISBN barcode on the back of any physical book:
              </div>
              <div id="isbn-reader" className="w-full overflow-hidden rounded-2xl border border-[var(--border)] bg-black" />
            </div>
          )}

          {/* Manual ISBN Input */}
          {activeTab === 'manual' && !fetchedBook && !loading && (
            <div className="space-y-3 py-2">
              <div className="text-[11px] text-[var(--text2)]">
                Type or paste any 10-digit or 13-digit ISBN number (e.g., <code className="text-[var(--amber)]">9780143127741</code>):
              </div>
              <div className="flex gap-2">
                <div className="bg-[var(--surface2)] border border-[var(--border)] rounded-xl px-3 py-2.5 flex items-center gap-2 flex-1">
                  <Search className="w-4 h-4 text-[var(--text3)]" />
                  <input
                    type="text"
                    value={isbnInput}
                    onChange={(e) => setIsbnInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && isbnInput.trim()) {
                        handleFetchBookByIsbn(isbnInput);
                      }
                    }}
                    placeholder="e.g. 9780143127741"
                    className="bg-transparent outline-none text-[var(--text)] w-full text-xs font-mono"
                  />
                </div>
                <button
                  onClick={() => isbnInput.trim() && handleFetchBookByIsbn(isbnInput)}
                  className="px-4 bg-[var(--amber)] text-[var(--bg)] font-bold rounded-xl hover:opacity-90 transition-opacity cursor-pointer text-xs"
                >
                  Lookup
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
