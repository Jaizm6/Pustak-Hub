import React, { useState, useRef } from 'react';
import { X, UploadCloud, FileText, CheckCircle2, Search, Trash2, ArrowRight, BookOpen, Loader2 } from 'lucide-react';
import { Book } from '../types/book';
import { uid } from '../utils/storage';
import { searchGoogleBooks } from '../utils/googleBooks';

interface DroppedItem {
  id: string;
  file?: File;
  rawName: string;
  title: string;
  author: string;
  format: 'epub' | 'pdf' | 'cbz' | 'txt' | 'paperback';
  pageCount: number;
  coverUrl?: string | null;
  genre: string;
  status: 'pending' | 'searching' | 'ready';
  synopsis?: string;
  publisher?: string;
}

interface BookDropModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportBooks: (books: Book[]) => void;
  showToast: (msg: string) => void;
}

export const BookDropModal: React.FC<BookDropModalProps> = ({
  isOpen,
  onClose,
  onImportBooks,
  showToast,
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [items, setItems] = useState<DroppedItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  // Clean filename into author and title
  const parseFileName = (name: string): { title: string; author: string; format: 'epub' | 'pdf' | 'cbz' | 'txt' | 'paperback' } => {
    const ext = name.split('.').pop()?.toLowerCase() || '';
    let format: 'epub' | 'pdf' | 'cbz' | 'txt' | 'paperback' = 'epub';
    if (ext === 'pdf') format = 'pdf';
    else if (ext === 'cbz' || ext === 'cbr') format = 'cbz';
    else if (ext === 'txt') format = 'txt';

    const base = name.replace(/\.[^/.]+$/, '').replace(/[_\-\.]+/g, ' ').trim();
    let author = '';
    let title = base;

    if (base.includes(' by ')) {
      const parts = base.split(' by ');
      title = parts[0].trim();
      author = parts[1].trim();
    } else if (base.includes(' - ')) {
      const parts = base.split(' - ');
      if (parts.length >= 2) {
        author = parts[0].trim();
        title = parts[1].trim();
      }
    }

    return { title, author, format };
  };

  const handleFiles = async (files: FileList | File[]) => {
    const newItems: DroppedItem[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const parsed = parseFileName(file.name);
      const item: DroppedItem = {
        id: uid(),
        file,
        rawName: file.name,
        title: parsed.title,
        author: parsed.author,
        format: parsed.format,
        pageCount: parsed.format === 'cbz' ? 180 : 320,
        genre: 'Fiction & Classics',
        status: 'pending',
      };
      newItems.push(item);
    }

    setItems((prev) => [...prev, ...newItems]);

    // Automatically enrich with Google Books metadata in background
    for (const item of newItems) {
      enrichItemMetadata(item.id, item.title, item.author);
    }
  };

  const enrichItemMetadata = async (id: string, title: string, author: string) => {
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, status: 'searching' } : it))
    );

    const query = `${title} ${author}`.trim();
    const results = await searchGoogleBooks(query, 1);

    if (results.length > 0) {
      const best = results[0];
      setItems((prev) =>
        prev.map((it) => {
          if (it.id !== id) return it;
          return {
            ...it,
            title: best.title || it.title,
            author: best.authors || it.author,
            coverUrl: best.coverUrl || it.coverUrl,
            pageCount: best.pageCount || it.pageCount,
            genre: best.genre || it.genre,
            synopsis: best.description || it.synopsis,
            publisher: best.publisher || it.publisher,
            status: 'ready',
          };
        })
      );
    } else {
      setItems((prev) =>
        prev.map((it) => (it.id === id ? { ...it, status: 'ready' } : it))
      );
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const handleAddDemoBook = (title: string, author: string, format: 'epub' | 'pdf' | 'cbz') => {
    const item: DroppedItem = {
      id: uid(),
      rawName: `${author} - ${title}.${format}`,
      title,
      author,
      format,
      pageCount: 350,
      genre: 'Others',
      status: 'pending',
    };
    setItems((prev) => [...prev, item]);
    enrichItemMetadata(item.id, title, author);
  };

  const handleConfirmImport = () => {
    if (items.length === 0) return;

    const booksToImport: Book[] = items.map((it) => ({
      id: uid(),
      title: it.title,
      author: it.author || 'Unknown Author',
      genre: it.genre || 'Others',
      totalPages: it.pageCount || 300,
      pagesRead: 0,
      status: 'planned',
      rating: 0,
      addedAt: Date.now(),
      coverUrl: it.coverUrl || null,
      format: it.format,
      fileName: it.rawName,
      synopsis: it.synopsis || '',
      publisher: it.publisher,
      notes: `Imported via BookDrop (${it.format.toUpperCase()})`,
    }));

    onImportBooks(booksToImport);
    showToast(`BookDrop: Successfully ingested ${booksToImport.length} book${booksToImport.length > 1 ? 's' : ''}! 📦`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-xs select-none">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-[var(--amber)]/15 text-[var(--amber)] border border-[var(--amber-dim)]">
              <UploadCloud className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-serif-title font-bold text-base text-[var(--amber)] flex items-center gap-2">
                <span>BookDrop Ingest</span>
                <span className="text-[10px] font-sans font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] border border-[var(--border)]">
                  BookLore Sync
                </span>
              </h3>
              <p className="text-[11px] text-[var(--text3)]">
                Drop EPUB, PDF, CBZ or TXT files to automatically parse and fetch metadata
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Area */}
        <div className="p-5 flex-1 overflow-y-auto space-y-4 text-xs">
          {/* Drop Target Box */}
          <div
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-6 sm:p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all ${
              dragActive
                ? 'border-[var(--amber)] bg-[var(--amber)]/10 scale-[0.99]'
                : 'border-[var(--border2)] hover:border-[var(--amber)] bg-[var(--surface2)]/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".epub,.pdf,.cbz,.cbr,.txt,.mobi"
              onChange={(e) => e.target.files && handleFiles(e.target.files)}
              className="hidden"
            />
            <div className="w-12 h-12 rounded-2xl bg-[var(--surface3)] flex items-center justify-center text-[var(--amber)] mb-3 shadow-inner">
              <UploadCloud className="w-6 h-6 stroke-[2]" />
            </div>
            <p className="font-semibold text-sm text-[var(--text)] mb-1">
              Drag & Drop your ebooks here, or <span className="text-[var(--amber)] underline">browse</span>
            </p>
            <p className="text-[11px] text-[var(--text3)] max-w-sm mb-2">
              Supports <strong>EPUB, PDF, CBZ (Comics), MOBI & TXT</strong>. Auto-identifies metadata and book covers.
            </p>

            {/* Notion & Curated Lists Import Banner */}
            <div className="w-full p-2 bg-[var(--surface3)] rounded-xl border border-[var(--border)] text-left flex items-center justify-between gap-2" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-[var(--amber)]/15 text-[var(--amber)] flex items-center justify-center shrink-0">
                  <FileText className="w-3 h-3" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-[11px] text-[var(--text)]">Import Notion Curated Lists & Summaries</div>
                  <div className="text-[10px] text-[var(--text3)] truncate">Upload Notion CSV, Markdown (.md), or JSON export</div>
                </div>
              </div>
              <label className="px-2.5 py-1 rounded-lg bg-[var(--amber)] text-black font-bold text-[10px] hover:bg-[var(--amber-light)] transition-all cursor-pointer shrink-0 shadow-xs">
                <span>Upload Notion File</span>
                <input
                  type="file"
                  accept=".csv,.md,.markdown,.json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      showToast(`Processing Notion export: ${file.name}...`);
                      const text = await file.text();
                      const lowerName = file.name.toLowerCase();

                      if (lowerName.endsWith('.json')) {
                        const parsed = JSON.parse(text);
                        if (Array.isArray(parsed)) {
                          const imported: Book[] = parsed.map((b: any) => ({
                            id: uid(),
                            title: b.title || b.Name || 'Untitled Book',
                            author: b.author || b.Author || 'Unknown Author',
                            genre: b.genre || b.Genre || 'Curated Lists',
                            totalPages: Number(b.totalPages || b.Pages || 300),
                            pagesRead: Number(b.pagesRead || 0),
                            status: b.status || 'planned',
                            rating: Number(b.rating || 0),
                            addedAt: Date.now(),
                            synopsis: b.synopsis || b.Summary || b.Description || '',
                            notes: b.notes || b.Notes || 'Imported from Notion',
                            format: 'epub',
                          }));
                          onImportBooks(imported);
                          showToast(`Successfully imported ${imported.length} books from Notion JSON! 🎉`);
                          onClose();
                          return;
                        }
                      }

                      if (lowerName.endsWith('.csv')) {
                        const lines = text.split('\n').filter(Boolean);
                        if (lines.length < 2) {
                          showToast('CSV file is empty');
                          return;
                        }
                        const headers = lines[0].split(',').map(h => h.replace(/^["']|["']$/g, '').trim().toLowerCase());
                        const titleIdx = headers.findIndex(h => h === 'book' || h.includes('title') || h.includes('name'));
                        const authorIdx = headers.findIndex(h => h.includes('author') || h.includes('authors') || h.includes('btjaiz'));
                        const summaryIdx = headers.findIndex(h => h.includes('summary') || h.includes('synopsis') || h.includes('notes') || h.includes('description') || h.includes('quote'));
                        const ratingIdx = headers.findIndex(h => h.includes('rating') || h.includes('stars'));
                        const genreIdx = headers.findIndex(h => h.includes('life areas') || h.includes('genre') || h.includes('category'));
                        const pagesIdx = headers.findIndex(h => h === 'pages' || h.includes('page'));
                        const statusIdx = headers.findIndex(h => h.includes('status') || h.includes('auto-status'));

                        const imported: Book[] = [];
                        for (let i = 1; i < lines.length; i++) {
                          const row = lines[i].split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/).map(v => v.replace(/^["']|["']$/g, '').trim());
                          if (row.length === 0 || !row[0]) continue;
                          const title = titleIdx >= 0 ? row[titleIdx] : row[0];
                          const author = authorIdx >= 0 && row[authorIdx] ? row[authorIdx] : 'Unknown Author';
                          const synopsis = summaryIdx >= 0 && row[summaryIdx] ? row[summaryIdx] : '';
                          const rating = ratingIdx >= 0 ? parseFloat(row[ratingIdx]) || 0 : 0;
                          const genre = genreIdx >= 0 && row[genreIdx] ? row[genreIdx].replace(/\s*\(https?:\/\/[^\)]+\)/g, '').trim() : 'Curated Lists';
                          const totalPages = pagesIdx >= 0 ? parseInt(row[pagesIdx]) || 300 : 300;
                          
                          const rawStatus = statusIdx >= 0 ? row[statusIdx].toLowerCase() : '';
                          let status: 'planned' | 'reading' | 'completed' | 'paused' = 'planned';
                          if (rawStatus.includes('read') && !rawStatus.includes('to read')) status = 'completed';
                          else if (rawStatus.includes('reading')) status = 'reading';
                          else if (rawStatus.includes('hold') || rawStatus.includes('pause')) status = 'paused';

                          if (title && title !== 'Book') {
                            imported.push({
                              id: uid(),
                              title: title.replace(/^["']|["']$/g, ''),
                              author: author.replace(/\s*\(https?:\/\/[^\)]+\)/g, '').replace(/^["']|["']$/g, ''),
                              genre: genre || 'Curated Lists',
                              totalPages,
                              pagesRead: status === 'completed' ? totalPages : 0,
                              status,
                              rating,
                              addedAt: Date.now(),
                              synopsis: synopsis.replace(/\s*\(https?:\/\/[^\)]+\)/g, ''),
                              notes: 'Imported from Notion Library CSV',
                              format: 'epub',
                            });
                          }
                        }

                        if (imported.length > 0) {
                          onImportBooks(imported);
                          showToast(`Successfully imported ${imported.length} books & summaries from Notion CSV! 🎉`);
                          onClose();
                        } else {
                          showToast('Could not parse books from CSV.');
                        }
                        return;
                      }

                      if (lowerName.endsWith('.md') || lowerName.endsWith('.markdown')) {
                        const sections = text.split(/^#+\s+/m).filter(Boolean);
                        const imported: Book[] = [];
                        sections.forEach((sec) => {
                          const lines = sec.split('\n').map(l => l.trim()).filter(Boolean);
                          if (lines.length === 0) return;
                          const title = lines[0];
                          let author = 'Unknown Author';
                          let synopsis = '';
                          let rating = 0;

                          for (let j = 1; j < lines.length; j++) {
                            const l = lines[j];
                            if (/author[:\s]+/i.test(l)) {
                              author = l.replace(/author[:\s]+/i, '').trim();
                            } else if (/rating[:\s]+/i.test(l)) {
                              rating = parseInt(l.replace(/rating[:\s]+/i, '')) || 0;
                            } else {
                              synopsis += (synopsis ? ' ' : '') + l;
                            }
                          }

                          imported.push({
                            id: uid(),
                            title,
                            author,
                            genre: 'Curated Lists',
                            totalPages: 300,
                            pagesRead: 0,
                            status: 'planned',
                            rating,
                            addedAt: Date.now(),
                            synopsis,
                            notes: 'Imported from Notion Markdown Curated List',
                            format: 'epub',
                          });
                        });

                        if (imported.length > 0) {
                          onImportBooks(imported);
                          showToast(`Successfully imported ${imported.length} books & summaries from Notion Markdown! 📝`);
                          onClose();
                        } else {
                          showToast('Could not parse books from Markdown.');
                        }
                      }
                    } catch (err) {
                      console.error('Notion import error:', err);
                      showToast('Failed to import Notion file.');
                    }
                  }}
                />
              </label>
            </div>

            {/* Quick Demo Pre-fills */}
            <div className="mt-4 pt-3 border-t border-[var(--border)]/70 flex flex-wrap items-center justify-center gap-1.5" onClick={(e) => e.stopPropagation()}>
              <span className="text-[10px] text-[var(--text3)] font-medium">Quick Demo Drops:</span>
              <button
                type="button"
                onClick={() => handleAddDemoBook('The Hobbit', 'J.R.R. Tolkien', 'epub')}
                className="px-2.5 py-1 rounded-md bg-[var(--surface3)] hover:bg-[var(--amber)]/20 hover:text-[var(--amber)] text-[10px] font-semibold transition-all cursor-pointer border border-[var(--border)]"
              >
                + The Hobbit (EPUB)
              </button>
              <button
                type="button"
                onClick={() => handleAddDemoBook('Meditations', 'Marcus Aurelius', 'pdf')}
                className="px-2.5 py-1 rounded-md bg-[var(--surface3)] hover:bg-[var(--amber)]/20 hover:text-[var(--amber)] text-[10px] font-semibold transition-all cursor-pointer border border-[var(--border)]"
              >
                + Meditations (PDF)
              </button>
              <button
                type="button"
                onClick={() => handleAddDemoBook('Watchmen', 'Alan Moore', 'cbz')}
                className="px-2.5 py-1 rounded-md bg-[var(--surface3)] hover:bg-[var(--amber)]/20 hover:text-[var(--amber)] text-[10px] font-semibold transition-all cursor-pointer border border-[var(--border)]"
              >
                + Watchmen (CBZ Comic)
              </button>
            </div>
          </div>

          {/* Dropped Books Queue */}
          {items.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text2)] font-semibold px-1">
                <span>Ingest Queue ({items.length} book{items.length > 1 ? 's' : ''})</span>
                <button
                  type="button"
                  onClick={() => setItems([])}
                  className="text-[11px] text-rose-400 hover:underline cursor-pointer"
                >
                  Clear All
                </button>
              </div>

              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-2.5 bg-[var(--surface2)] border border-[var(--border)] rounded-xl gap-3 animate-in fade-in"
                  >
                    {/* Cover or placeholder */}
                    <div className="w-10 h-14 bg-black/30 rounded overflow-hidden flex-shrink-0 flex items-center justify-center border border-[var(--border)]">
                      {item.coverUrl ? (
                        <img src={item.coverUrl} alt={item.title} className="w-full h-full object-cover" />
                      ) : (
                        <BookOpen className="w-4 h-4 text-[var(--amber)] opacity-60" />
                      )}
                    </div>

                    {/* Book Metadata */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-serif-title font-bold text-xs text-[var(--text)] truncate">
                          {item.title}
                        </span>
                        <span className="text-[9px] uppercase font-mono font-bold px-1.5 py-0.2 rounded bg-[var(--surface3)] text-[var(--amber)] border border-[var(--amber-dim)]">
                          {item.format}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text2)] truncate">
                        {item.author || 'Unknown Author'} • {item.pageCount} pages
                      </p>
                      <p className="text-[10px] text-[var(--text3)] truncate mt-0.5">
                        Genre: <span className="text-[var(--text)] font-medium">{item.genre}</span>
                      </p>
                    </div>

                    {/* Status & Actions */}
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {item.status === 'searching' ? (
                        <div className="flex items-center gap-1 text-[10px] text-[var(--amber)]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span className="hidden sm:inline">Fetching info...</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 text-[10px] text-emerald-400 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Ready</span>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((it) => it.id !== item.id))}
                        className="p-1 rounded text-[var(--text3)] hover:text-rose-400 hover:bg-[var(--surface3)] cursor-pointer"
                        title="Remove"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[var(--border)] flex items-center justify-between bg-[var(--surface2)]/40">
          <span className="text-[11px] text-[var(--text3)]">
            {items.length === 0 ? 'No files added yet' : `${items.length} book(s) ready to add`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text2)] text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={items.length === 0}
              onClick={handleConfirmImport}
              className="px-4 py-1.5 rounded-lg bg-[var(--amber)] hover:bg-[var(--amber-light)] active:scale-[0.98] text-[var(--bg)] font-bold text-xs flex items-center gap-1.5 disabled:opacity-40 transition-all cursor-pointer shadow-xs"
            >
              <span>Add to Library</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
