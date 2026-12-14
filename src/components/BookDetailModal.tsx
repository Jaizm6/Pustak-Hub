import React, { useState } from 'react';
import {
  X,
  BookOpen,
  Image,
  FileText,
  Trash2,
  Save,
  Sparkles,
  Star,
  Quote as QuoteIcon,
  Plus,
  Send,
  Loader2,
  Calendar,
  Tag,
  Share2,
  Highlighter,
  Layers,
  BookMarked,
  Cloud,
  Globe,
  ExternalLink,
} from 'lucide-react';
import { Book, BookStatus, Quote, Shelf } from '../types/book';
import { AI_SERVER_REQUIRED_MESSAGE, apiUrl, isAiServerUnavailable } from '../utils/apiBase';
import { compressImage, compressCoverUrl, isHttpsCoverUrl, uid } from '../utils/storage';
import {
  saveBookFile,
  extractTextFromPdf,
  useBookCover,
  getBookText,
  setBookCover,
  setBookText,
  isBookAssetsAvailable,
} from '../utils/fileStore';
import { fetchVerifiedBookMetadata } from '../utils/googleBooks';
import { GLOBAL_GENRES } from '../utils/genres';
import { statusBadge, formatBadge } from './BookCardGrid';
import { QuoteCardModal } from './QuoteCardModal';

interface BookDetailModalProps {
  book: Book;
  isOpen: boolean;
  onClose: () => void;
  onUpdateBook: (updated: Book) => void;
  onDeleteBook: (id: string) => void;
  onOpenReader: () => void;
  showToast: (msg: string) => void;
  shelves?: Shelf[];
}

export const BookDetailModal: React.FC<BookDetailModalProps> = ({
  book,
  isOpen,
  onClose,
  onUpdateBook,
  onDeleteBook,
  onOpenReader,
  showToast,
  shelves = [],
}) => {
  const [activeTab, setActiveTab] = useState<'info' | 'progress' | 'notes' | 'quotes' | 'highlights' | 'ai'>('info');

  // Local state for fields
  const [pagesRead, setPagesRead] = useState(book.pagesRead || 0);
  const [totalPages, setTotalPages] = useState(book.totalPages || 0);
  const [notes, setNotes] = useState(book.notes || '');
  const [status, setStatus] = useState<BookStatus>(book.status);
  const [rating, setRating] = useState(book.rating || 0);
  const [series, setSeries] = useState(book.series || '');
  const [seriesIndex, setSeriesIndex] = useState<number | ''>(book.seriesIndex ?? '');
  const [tgLink, setTgLink] = useState(book.tgLink || '');
  const [gdriveUrl, setGdriveUrl] = useState(book.gdriveUrl || '');
  const [pdfDriveUrl, setPdfDriveUrl] = useState(
    book.pdfDriveUrl || `https://pdfdrive.com.co/search?q=${encodeURIComponent(book.title)}`
  );
  const [isConfirmingDeleteBook, setIsConfirmingDeleteBook] = useState(false);

  // Quote card state
  const [isQuoteCardOpen, setIsQuoteCardOpen] = useState(false);
  const [quoteCardText, setQuoteCardText] = useState('');
  const [quoteCardPage, setQuoteCardPage] = useState<number | string | undefined>(undefined);

  // Quote form
  const [newQuoteText, setNewQuoteText] = useState('');
  const [newQuotePage, setNewQuotePage] = useState<number | ''>(pagesRead || '');

  // AI chat state
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiHistory, setAiHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [aiResponse, setAiResponse] = useState<string | null>(null);
  const [isFetchingCover, setIsFetchingCover] = useState(false);
  const { src: coverSrc, isMissingLocalCover } = useBookCover(book);

  if (!isOpen) return null;

  const percent = totalPages > 0 ? Math.min(100, Math.round((pagesRead / totalPages) * 100)) : 0;
  const isDone = status === 'completed';

  const handleFieldChange = (field: keyof Book, value: any) => {
    const updated = { ...book, [field]: value };
    onUpdateBook(updated);
  };

  const handleSaveProgress = () => {
    let newStatus = status;
    if (pagesRead >= totalPages && totalPages > 0) {
      newStatus = 'completed';
    }
    const updated = {
      ...book,
      pagesRead,
      totalPages,
      status: newStatus,
      finishDate: newStatus === 'completed' && !book.finishDate ? new Date().toISOString().split('T')[0] : book.finishDate,
    };
    onUpdateBook(updated);
    setStatus(newStatus);
    showToast('Progress updated');
  };

  const handleSaveNotes = () => {
    onUpdateBook({ ...book, notes });
    showToast('Notes saved');
  };

  const handleSetRating = (r: number) => {
    const newRating = rating === r ? 0 : r;
    setRating(newRating);
    onUpdateBook({ ...book, rating: newRating });
    showToast(newRating === 0 ? 'Rating cleared' : `Rated ${newRating} stars`);
  };

  const handleToggleShelf = (shelfId: string) => {
    const current = book.shelves || [];
    const next = current.includes(shelfId)
      ? current.filter((s) => s !== shelfId)
      : [...current, shelfId];
    onUpdateBook({ ...book, shelves: next });
    const shelfObj = shelves.find((s) => s.id === shelfId);
    showToast(next.includes(shelfId) ? `Added to "${shelfObj?.name || 'Shelf'}"` : `Removed from "${shelfObj?.name || 'Shelf'}"`);
  };

  const activeQuotes = (book.quotes || []).filter((q) => !q.deletedAt);
  const activeHighlights = (book.highlights || []).filter((h) => !h.deletedAt);

  const handleAddQuote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuoteText.trim()) return;

    const nowMs = Date.now();
    const newQuote: Quote = {
      id: uid(),
      text: newQuoteText.trim(),
      page: typeof newQuotePage === 'number' ? newQuotePage : parseInt(newQuotePage || '0') || undefined,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    };

    const updatedQuotes = [newQuote, ...(book.quotes || [])];
    onUpdateBook({ ...book, quotes: updatedQuotes });
    setNewQuoteText('');
    showToast('Quote saved!');
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      showToast('Compressing cover image...');
      const dataUrl = await compressImage(file);
      if (isBookAssetsAvailable()) {
        await setBookCover(book.id, dataUrl);
        onUpdateBook({ ...book, coverUrl: null, hasLocalCover: true, coverSource: 'manual' });
      } else {
        onUpdateBook({ ...book, coverUrl: dataUrl, coverSource: 'manual' });
      }
      showToast('Cover image updated');
    } catch {
      showToast('Failed to process image');
    }
  };

  const handleFetchCover = async () => {
    if (isFetchingCover) return;
    setIsFetchingCover(true);
    try {
      const meta = await fetchVerifiedBookMetadata(book.title, book.author || '', book.isbn);
      if (meta.coverUrl && isHttpsCoverUrl(meta.coverUrl)) {
        let hasLocalCover = Boolean(book.hasLocalCover);
        if (isBookAssetsAvailable()) {
          const compressed = await compressCoverUrl(meta.coverUrl);
          if (compressed) {
            await setBookCover(book.id, compressed);
            hasLocalCover = true;
          }
        }
        onUpdateBook({
          ...book,
          coverUrl: meta.coverUrl,
          hasLocalCover: hasLocalCover || undefined,
          coverSource: 'online',
        });
        showToast('Cover fetched');
      } else {
        showToast('No verified cover found online');
      }
    } catch {
      showToast('Failed to fetch cover');
    } finally {
      setIsFetchingCover(false);
    }
  };

  const handleRemoveCover = async () => {
    if (isBookAssetsAvailable()) {
      try {
        await setBookCover(book.id, null);
      } catch {}
    }
    onUpdateBook({ ...book, coverUrl: null, hasLocalCover: false, coverSource: undefined });
    showToast('Cover removed');
  };

  const handleBookFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      showToast(`Attaching ${file.name}...`);
      const url = await saveBookFile(book.id, file, file.name);
      let content = book.fileContent;
      let totalP = book.totalPages;

      if (file.name.toLowerCase().endsWith('.pdf') || file.type.includes('pdf')) {
        const res = await extractTextFromPdf(file, 30);
        if (res.text) content = res.text;
        if (res.totalPages > 0 && !totalP) totalP = res.totalPages;
      } else if (file.name.toLowerCase().endsWith('.txt')) {
        content = await file.text();
      }

      let storedFileContent = content;
      let hasLocalText = Boolean(book.hasLocalText);
      if (content && isBookAssetsAvailable()) {
        await setBookText(book.id, content);
        storedFileContent = undefined;
        hasLocalText = true;
      }

      onUpdateBook({
        ...book,
        fileName: file.name,
        fileUrl: url,
        fileContent: storedFileContent,
        hasLocalText: hasLocalText || undefined,
        totalPages: totalP || book.totalPages,
        format: file.name.toLowerCase().endsWith('.pdf') ? 'pdf' : book.format,
        hasFile: true,
      });
      showToast(`Attached ${file.name} 📄`);
    } catch {
      showToast('Failed to attach book file');
    }
  };

  const handleDownloadBookFile = async () => {
    if (book.fileUrl) {
      const a = document.createElement('a');
      a.href = book.fileUrl;
      a.download = book.fileName || `${book.title}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('Downloaded book file to local storage');
    } else if (book.hasLocalText || book.fileContent) {
      const text = (await getBookText(book.id)) || book.fileContent || '';
      if (!text) {
        showToast('Book text not available locally');
        return;
      }
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${book.title}_notes.txt`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Downloaded book text content');
    } else {
      const meta = JSON.stringify(book, null, 2);
      const blob = new Blob([meta], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${book.title}_metadata.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Downloaded book data to local drive');
    }
  };

  const handleLookupRating = async () => {
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }
    showToast('Looking up Goodreads rating...');
    try {
      const res = await fetch(apiUrl('/api/gemini/lookup-rating'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: book.title, author: book.author }),
      });
      if (!res.ok) throw new Error('Rating lookup failed');
      const data = await res.json();
      if (data.rating) {
        onUpdateBook({
          ...book,
          globalRating: data.rating,
          ratingsCount: data.count,
          ratingSource: data.source || 'Goodreads',
        });
        showToast(`Found rating: ${data.rating} ★`);
      } else {
        showToast('Rating not found for this book');
      }
    } catch {
      showToast('Lookup failed');
    }
  };

  const handleAiAction = async (type: string) => {
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }
    setIsAiLoading(true);
    setAiResponse(null);
    showToast(`Gemini thinking on [${type}]...`);

    try {
      const res = await fetch(apiUrl('/api/gemini/action'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionType: type,
          title: book.title,
          author: book.author,
          genre: book.genre,
          notes: book.notes,
        }),
      });

      if (!res.ok) throw new Error('AI action failed');
      const data = await res.json();
      setAiResponse(data.text);
      setAiHistory((prev) => [
        ...prev,
        { role: 'user', content: `[Prompt: ${type}]` },
        { role: 'assistant', content: data.text },
      ]);
    } catch {
      showToast('AI request failed');
    } finally {
      setIsAiLoading(false);
    }
  };

  const handleAiChatSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuestion.trim() || isAiLoading) return;
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }

    const q = aiQuestion.trim();
    setAiQuestion('');
    const newHistory = [...aiHistory, { role: 'user' as const, content: q }];
    setAiHistory(newHistory);
    setIsAiLoading(true);

    try {
      const res = await fetch(apiUrl('/api/gemini/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          book,
          messages: newHistory,
        }),
      });

      if (!res.ok) throw new Error('Chat failed');
      const data = await res.json();
      setAiHistory([...newHistory, { role: 'assistant', content: data.text }]);
    } catch {
      showToast('Chat failed to respond');
    } finally {
      setIsAiLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 pb-16 md:pb-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
      <div className="bg-[var(--surface)] border border-[var(--border)] sm:rounded-2xl w-full h-full sm:h-[95vh] max-w-5xl flex flex-col shadow-2xl overflow-hidden animate-in fade-in duration-200">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[var(--border)] flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 className="font-serif-title text-xl sm:text-2xl font-bold text-[var(--text)] leading-tight break-words">
              {book.title}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text2)] flex flex-wrap items-center gap-2">
              <span>{book.author || 'Unknown Author'}</span>
              {book.genre && <span className="text-[var(--amber-dim)] font-medium">• {book.genre}</span>}
            </p>

            {/* Stars & Goodreads Rating */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {/* Personal Stars */}
              <div className="flex items-center gap-1">
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      onClick={() => handleSetRating(star)}
                      title={star === rating ? 'Click to clear rating' : `Rate ${star} star${star > 1 ? 's' : ''}`}
                      className="text-base cursor-pointer hover:scale-110 transition-transform"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          star <= rating
                            ? 'fill-[var(--amber)] text-[var(--amber)]'
                            : 'text-[var(--text3)] hover:text-[var(--amber-dim)]'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                {rating > 0 && (
                  <button
                    onClick={() => handleSetRating(0)}
                    className="text-[10px] text-[var(--text3)] hover:text-red-400 font-medium cursor-pointer ml-1"
                    title="Clear personal rating"
                  >
                    (Clear)
                  </button>
                )}
              </div>

              {/* Goodreads Rating */}
              {book.globalRating ? (
                <div className="flex items-center gap-1.5 text-xs text-[var(--text2)] bg-[var(--surface2)] px-2 py-0.5 rounded-md border border-[var(--border)]">
                  <Star className="w-3.5 h-3.5 fill-[var(--amber)] text-[var(--amber)]" />
                  <span className="font-bold text-[var(--text)]">{book.globalRating.toFixed(1)}</span>
                  <span className="text-[10px] text-[var(--text3)]">
                    Goodreads ({book.ratingsCount ? (book.ratingsCount / 1000).toFixed(0) + 'k' : ''})
                  </span>
                </div>
              ) : (
                <button
                  onClick={handleLookupRating}
                  className="text-[11px] text-[var(--amber)] hover:underline flex items-center gap-1 font-medium cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" /> Fetch Goodreads Rating
                </button>
              )}
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface3)] transition-colors flex-shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs Navigation Bar - Always visible at top */}
        <div className="px-4 sm:px-5 py-2 border-b border-[var(--border)] bg-[var(--surface2)]/40 overflow-x-auto shrink-0">
          <div className="flex items-center gap-1.5 min-w-max">
            {[
              { id: 'info', label: 'Info' },
              { id: 'progress', label: 'Progress' },
              { id: 'notes', label: 'Notes' },
              { id: 'quotes', label: `Quotes (${activeQuotes.length})` },
              { id: 'highlights', label: `Highlights (${activeHighlights.length})` },
              { id: 'ai', label: '✦ AI Companion' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-[var(--amber)] text-[var(--bg)] shadow-xs'
                    : 'text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Body grid */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-3 overflow-y-auto">
          {/* Left Column: Compact Cover & Actions */}
          <div className="p-4 sm:p-5 border-b md:border-b-0 md:border-r border-[var(--border)] space-y-4 bg-[var(--surface2)]/20">
            <div className="flex flex-row md:flex-col gap-3 sm:gap-4 items-start">
              {/* Compact Cover */}
              <div className="w-20 sm:w-24 md:w-32 aspect-[5/7] mx-auto md:mx-auto shrink-0 rounded-xl overflow-hidden bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-center relative group shadow-md">
                {coverSrc ? (
                  <img src={coverSrc} alt={book.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full cover-c0 p-3 flex flex-col items-center justify-center text-center text-white/90">
                    <BookOpen className="w-6 h-6 mb-1 opacity-60" />
                    <div className="font-serif-title font-bold text-xs leading-tight line-clamp-3">{book.title}</div>
                    <div className="text-[10px] opacity-75 mt-0.5 truncate max-w-full">{book.author}</div>
                  </div>
                )}

                {book.format && (
                  <div className="absolute top-1.5 left-1.5">{formatBadge(book.format)}</div>
                )}
                <div className="absolute top-1.5 right-1.5">{statusBadge(book.status)}</div>
              </div>

              {/* Actions List */}
              <div className="flex-1 w-full space-y-1 text-xs min-w-0">
                {/* Read Book Button */}
                <button
                  onClick={onOpenReader}
                  className="w-full py-1.5 px-3 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--bg)] font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Read in E-Reader</span>
                </button>

                <div className="grid grid-cols-2 gap-1 pt-0.5">
                  <label className="py-1 px-2 bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] border border-[var(--border)] rounded-md transition-colors flex items-center justify-center gap-1 cursor-pointer text-[11px] truncate">
                    <Image className="w-3 h-3 text-[var(--amber)] shrink-0" />
                    <span className="truncate">Cover</span>
                    <input type="file" accept="image/*" onChange={handleCoverUpload} className="hidden" />
                  </label>

                  <label className="py-1 px-2 bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] border border-[var(--border)] rounded-md transition-colors flex items-center justify-center gap-1 cursor-pointer text-[11px] truncate">
                    <FileText className="w-3 h-3 text-sky-400 shrink-0" />
                    <span className="truncate">{book.fileName ? 'File' : 'Attach'}</span>
                    <input type="file" accept=".pdf,.epub,.txt" onChange={handleBookFileUpload} className="hidden" />
                  </label>
                </div>

                {(!coverSrc || isMissingLocalCover) && (
                  <button
                    type="button"
                    onClick={handleFetchCover}
                    disabled={isFetchingCover}
                    className="w-full py-1 px-2 bg-[var(--amber)]/15 hover:bg-[var(--amber)]/25 text-[var(--amber)] border border-[var(--amber)]/30 rounded-md transition-colors flex items-center justify-center gap-1 cursor-pointer text-[11px] font-semibold disabled:opacity-50"
                  >
                    <Sparkles className="w-3 h-3 shrink-0" />
                    <span>{isFetchingCover ? 'Fetching cover...' : 'Fetch cover'}</span>
                  </button>
                )}

                {(coverSrc || book.hasLocalCover) && (
                  <button
                    onClick={handleRemoveCover}
                    className="w-full py-0.5 text-[10px] text-[var(--text2)] hover:text-red-400 transition-colors text-center"
                  >
                    Remove Cover
                  </button>
                )}

                {isConfirmingDeleteBook ? (
                  <div className="p-2 rounded-lg bg-red-500/15 border border-red-500/40 space-y-1.5 text-xs animate-in fade-in duration-150 mt-1">
                    <p className="text-red-400 font-semibold text-center leading-snug text-[11px]">
                      Delete "{book.title}"?
                    </p>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsConfirmingDeleteBook(false)}
                        className="px-2.5 py-0.5 bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text2)] rounded font-medium text-[11px] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteBook(book.id)}
                        className="px-2.5 py-0.5 bg-red-500 hover:bg-red-600 text-white rounded font-bold text-[11px] cursor-pointer shadow-xs"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => setIsConfirmingDeleteBook(true)}
                    className="w-full py-1 px-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer text-[11px]"
                  >
                    <Trash2 className="w-3 h-3 shrink-0" />
                    <span>Delete Book</span>
                  </button>
                )}
              </div>
            </div>

            {/* Curated Lists Section */}
            {shelves && shelves.length > 0 && (
              <div className="pt-3 border-t border-[var(--border)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[var(--amber)] flex items-center gap-1">
                    <BookMarked className="w-3 h-3" /> Curated Lists
                  </span>
                  <span className="text-[10px] text-[var(--text3)]">
                    {(book.shelves || []).length} assigned
                  </span>
                </div>

                {/* Currently Assigned Badges */}
                {(book.shelves || []).length > 0 && (
                  <div className="flex flex-wrap gap-1 max-h-[80px] overflow-y-auto pr-1">
                    {(book.shelves || []).map((shelfId) => {
                      const shelf = shelves.find((s) => s.id === shelfId);
                      if (!shelf) return null;
                      return (
                        <span
                          key={shelf.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[var(--amber)]/15 text-[var(--amber-light)] border border-[var(--amber)]/30 max-w-full"
                          title={shelf.description || shelf.name}
                        >
                          <span className="shrink-0">{shelf.icon || '📚'}</span>
                          <span className="truncate max-w-[130px]">{shelf.name}</span>
                          <button
                            type="button"
                            onClick={() => handleToggleShelf(shelf.id)}
                            className="ml-0.5 hover:bg-[var(--amber)]/30 p-0.5 rounded text-[var(--amber)] cursor-pointer"
                            title="Remove book from this curated list (unassign)"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Add to Curated List Selector */}
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) {
                      handleToggleShelf(e.target.value);
                      e.target.value = '';
                    }
                  }}
                  className="w-full bg-[var(--surface2)] text-[var(--text)] text-[11px] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2.5 py-1.5 outline-none cursor-pointer"
                >
                  <option value="" disabled>+ Add to Curated List...</option>
                  {shelves.map((shelf) => {
                    const isAssigned = (book.shelves || []).includes(shelf.id);
                    return (
                      <option key={shelf.id} value={shelf.id} disabled={isAssigned}>
                        {isAssigned ? '✓ ' : ''}{shelf.icon || '📚'} {shelf.name}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {/* External Sources & Cloud Storage Section */}
            <div className="pt-3 border-t border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[var(--amber)] flex items-center gap-1">
                  <Globe className="w-3 h-3" /> External Sources & Download
                </span>
                <span className="text-[10px] text-[var(--text3)]">Multi-Platform</span>
              </div>

              {/* Automated Search Hub on PDFDrive, LibGen, Archive, Google */}
              <div className="grid grid-cols-2 gap-1 text-[11px]">
                <a
                  href={`https://pdfdrive.com.co/search?q=${encodeURIComponent(book.title + ' ' + (book.author || ''))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-1 px-2 rounded bg-[var(--amber)]/10 hover:bg-[var(--amber)]/20 text-[var(--amber-light)] border border-[var(--amber)]/30 flex items-center justify-between transition-colors truncate"
                  title="Search on PDFDrive"
                >
                  <span className="truncate font-medium">PDFDrive</span>
                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                </a>

                <a
                  href={`https://libgen.is/search.php?req=${encodeURIComponent(book.title + ' ' + (book.author || ''))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-1 px-2 rounded bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center justify-between transition-colors truncate"
                  title="Search on Library Genesis"
                >
                  <span className="truncate font-medium">LibGen</span>
                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                </a>

                <a
                  href={`https://archive.org/search.php?query=${encodeURIComponent(book.title + ' ' + (book.author || ''))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-1 px-2 rounded bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 border border-blue-500/30 flex items-center justify-between transition-colors truncate"
                  title="Search on Internet Archive"
                >
                  <span className="truncate font-medium">Archive.org</span>
                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                </a>

                <a
                  href={`https://www.google.com/search?q=${encodeURIComponent(book.title + ' ' + (book.author || '') + ' filetype:pdf OR filetype:epub')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-1 px-2 rounded bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center justify-between transition-colors truncate"
                  title="Search PDFs on Google"
                >
                  <span className="truncate font-medium">Google PDF</span>
                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                </a>
              </div>

              {/* Download / Local Save Trigger */}
              <button
                type="button"
                onClick={handleDownloadBookFile}
                className="w-full py-1.5 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer text-[11px]"
              >
                <span>📥 Download File / Save to Local Drive</span>
              </button>

              {/* Quick Cloud Links */}
              <div className="flex flex-col gap-1.5 text-[11px] pt-1">
                {book.tgLink && (
                  <a
                    href={book.tgLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-1 px-2 rounded-md bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/30 flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1 truncate font-medium">
                      <span>✈️ Telegram Link</span>
                    </span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                )}

                {book.gdriveUrl && (
                  <a
                    href={book.gdriveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-1 px-2 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1 truncate font-medium">
                      <span>📁 Google Drive</span>
                    </span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                )}
              </div>

              {/* Link Input Fields */}
              <div className="space-y-1.5 pt-1">
                <div>
                  <label className="text-[10px] text-[var(--text3)] font-semibold block mb-0.5">
                    Telegram Link / Channel
                  </label>
                  <input
                    type="url"
                    placeholder="https://t.me/..."
                    value={tgLink}
                    onChange={(e) => {
                      setTgLink(e.target.value);
                      handleFieldChange('tgLink', e.target.value.trim() || undefined);
                    }}
                    className="w-full bg-[var(--surface2)] border border-[var(--border)] rounded-md px-2 py-1 text-[11px] text-[var(--text)] outline-none"
                  />
                </div>

                <div>
                  <label className="text-[10px] text-[var(--text3)] font-semibold block mb-0.5">
                    Google Drive Link
                  </label>
                  <input
                    type="url"
                    placeholder="https://drive.google.com/..."
                    value={gdriveUrl}
                    onChange={(e) => {
                      setGdriveUrl(e.target.value);
                      handleFieldChange('gdriveUrl', e.target.value.trim() || undefined);
                    }}
                    className="w-full bg-[var(--surface2)] border border-[var(--border)] rounded-md px-2 py-1 text-[11px] text-[var(--text)] outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Content Tabs */}
          <div className="md:col-span-2 flex flex-col overflow-y-auto p-4 sm:p-5">

            {/* TAB: INFO */}
            {activeTab === 'info' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] text-[var(--text3)] font-semibold uppercase block mb-1">Status</label>
                    <select
                      value={status}
                      onChange={(e) => {
                        const val = e.target.value as BookStatus;
                        setStatus(val);
                        handleFieldChange('status', val);
                      }}
                      className="w-full bg-[var(--surface2)] border border-[var(--border)] rounded-lg p-2 text-xs text-[var(--text)] outline-none cursor-pointer"
                    >
                      <option value="planned">Want to Read</option>
                      <option value="reading">Reading Now</option>
                      <option value="completed">Completed</option>
                      <option value="paused">On Hold</option>
                      <option value="abandoned">Abandoned</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] text-[var(--text3)] font-semibold uppercase block mb-1">Genre</label>
                    <select
                      value={book.genre || 'Others'}
                      onChange={(e) => handleFieldChange('genre', e.target.value)}
                      className="w-full bg-[var(--surface2)] border border-[var(--border)] rounded-lg p-2 text-xs text-[var(--text)] outline-none cursor-pointer"
                    >
                      {GLOBAL_GENRES.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                      {book.genre && !GLOBAL_GENRES.includes(book.genre as any) && (
                        <option value={book.genre}>{book.genre}</option>
                      )}
                    </select>
                  </div>
                </div>

                {/* Calibre-Web Series & Volume */}
                <div className="grid grid-cols-3 gap-3 p-3 bg-[var(--surface2)] rounded-xl border border-[var(--border)]">
                  <div className="col-span-2">
                    <label className="text-[10px] text-[var(--text3)] font-semibold uppercase block mb-1">
                      Series Name (Calibre-Web)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Dune Chronicles"
                      value={series}
                      onChange={(e) => {
                        setSeries(e.target.value);
                        handleFieldChange('series', e.target.value.trim() || undefined);
                      }}
                      className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg p-1.5 text-xs text-[var(--text)] outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-[var(--text3)] font-semibold uppercase block mb-1">
                      Volume #
                    </label>
                    <input
                      type="number"
                      min="1"
                      placeholder="e.g. 1"
                      value={seriesIndex}
                      onChange={(e) => {
                        const num = e.target.value ? parseInt(e.target.value) : undefined;
                        setSeriesIndex(e.target.value ? parseInt(e.target.value) : '');
                        handleFieldChange('seriesIndex', num);
                      }}
                      className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg p-1.5 text-xs text-[var(--text)] font-mono outline-none"
                    />
                  </div>
                </div>

                {/* BookLore Format & Publisher Details */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-[10px] text-[var(--text3)] font-semibold uppercase block mb-1">Format</label>
                    <span className="w-full block bg-[var(--surface2)] border border-[var(--border)] rounded-lg p-2 text-xs font-mono uppercase text-[var(--amber)] font-bold">
                      {book.format || 'Standard'}
                    </span>
                  </div>
                  <div>
                    <label className="text-[10px] text-[var(--text3)] font-semibold uppercase block mb-1">Publisher</label>
                    <span className="w-full block bg-[var(--surface2)] border border-[var(--border)] rounded-lg p-2 text-xs text-[var(--text2)] truncate">
                      {book.publisher || 'Not specified'}
                    </span>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className="text-[10px] text-[var(--text3)] font-semibold uppercase block mb-1">Year</label>
                    <span className="w-full block bg-[var(--surface2)] border border-[var(--border)] rounded-lg p-2 text-xs text-[var(--text2)] font-mono">
                      {book.publishedYear || '—'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] text-[var(--text3)] font-semibold uppercase block mb-1">Start Date</label>
                    <input
                      type="date"
                      value={book.startDate || ''}
                      onChange={(e) => handleFieldChange('startDate', e.target.value)}
                      className="w-full bg-[var(--surface2)] border border-[var(--border)] rounded-lg p-2 text-xs text-[var(--text)] outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-[var(--text3)] font-semibold uppercase block mb-1">Finish Date</label>
                    <input
                      type="date"
                      value={book.finishDate || ''}
                      onChange={(e) => handleFieldChange('finishDate', e.target.value)}
                      className="w-full bg-[var(--surface2)] border border-[var(--border)] rounded-lg p-2 text-xs text-[var(--text)] outline-none"
                    />
                  </div>
                </div>

                {book.synopsis && (
                  <div>
                    <label className="text-[10px] text-[var(--text3)] font-semibold uppercase block mb-1">Synopsis</label>
                    <div className="p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs leading-relaxed text-[var(--text2)] max-h-36 overflow-y-auto">
                      {book.synopsis}
                    </div>
                  </div>
                )}

                {book.fileName && (
                  <div className="flex items-center gap-2 p-2.5 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--sage-light)] font-medium">
                    <FileText className="w-4 h-4 flex-shrink-0" />
                    <span className="truncate">Attached File: {book.fileName}</span>
                  </div>
                )}
              </div>
            )}

            {/* TAB: PROGRESS */}
            {activeTab === 'progress' && (
              <div className="space-y-5 text-xs">
                <div className="p-4 bg-[var(--surface2)] border border-[var(--border)] rounded-xl space-y-3">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-semibold text-[var(--text)]">Reading Progress</span>
                    <span className="font-mono font-bold text-[var(--amber)]">{percent}%</span>
                  </div>

                  <div className="w-full h-3 bg-[var(--surface3)] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isDone ? 'bg-[var(--amber)]' : 'bg-[var(--sage)]'
                      }`}
                      style={{ width: `${percent}%` }}
                    />
                  </div>

                  {/* Range Slider for Quick Updating */}
                  <div className="pt-2">
                    <label className="text-[10px] text-[var(--text3)] block mb-1">Quick Slider Update</label>
                    <input
                      type="range"
                      min="0"
                      max={totalPages || 100}
                      value={pagesRead}
                      onChange={(e) => setPagesRead(parseInt(e.target.value))}
                      className="w-full accent-[var(--amber)] cursor-pointer"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div>
                      <label className="text-[10px] text-[var(--text3)] font-semibold uppercase block mb-1">Pages Read</label>
                      <input
                        type="number"
                        min="0"
                        value={pagesRead}
                        onChange={(e) => setPagesRead(parseInt(e.target.value) || 0)}
                        className="w-full bg-[var(--surface3)] border border-[var(--border2)] rounded-lg p-2 text-xs text-[var(--text)] font-mono outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-[var(--text3)] font-semibold uppercase block mb-1">Total Pages</label>
                      <input
                        type="number"
                        min="1"
                        value={totalPages}
                        onChange={(e) => setTotalPages(parseInt(e.target.value) || 0)}
                        className="w-full bg-[var(--surface3)] border border-[var(--border2)] rounded-lg p-2 text-xs text-[var(--text)] font-mono outline-none"
                      />
                    </div>
                  </div>

                  <button
                    onClick={handleSaveProgress}
                    className="w-full py-2 bg-[var(--amber)] text-[var(--bg)] font-bold rounded-lg hover:bg-[var(--amber-light)] transition-colors cursor-pointer"
                  >
                    Save Progress
                  </button>
                </div>

                {totalPages > pagesRead && (
                  <div className="text-center text-xs text-[var(--text2)] font-medium">
                    📖 {totalPages - pagesRead} pages remaining to complete this book!
                  </div>
                )}
              </div>
            )}

            {/* TAB: NOTES */}
            {activeTab === 'notes' && (
              <div className="space-y-3 flex-1 flex flex-col">
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Record your thoughts, reflections, chapter notes, or key takeaways..."
                  rows={8}
                  className="w-full flex-1 bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3 text-xs text-[var(--text)] outline-none leading-relaxed resize-y"
                />
                <button
                  onClick={handleSaveNotes}
                  className="self-end px-4 py-2 bg-[var(--amber)] text-[var(--bg)] font-bold rounded-lg hover:bg-[var(--amber-light)] transition-colors flex items-center gap-1.5 text-xs cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> Save Notes
                </button>
              </div>
            )}

            {/* TAB: QUOTES */}
            {activeTab === 'quotes' && (
              <div className="space-y-4 text-xs">
                {/* Add Quote Form */}
                <form onSubmit={handleAddQuote} className="p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-xl space-y-2">
                  <div className="flex items-center gap-2">
                    <QuoteIcon className="w-4 h-4 text-[var(--amber)] flex-shrink-0" />
                    <span className="font-semibold text-[var(--text)]">Add Favorite Excerpt / Quote</span>
                  </div>
                  <textarea
                    required
                    placeholder="Enter memorable quote..."
                    value={newQuoteText}
                    onChange={(e) => setNewQuoteText(e.target.value)}
                    rows={2}
                    className="w-full bg-[var(--surface3)] border border-[var(--border2)] rounded-lg p-2 text-xs text-[var(--text)] outline-none resize-y"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="number"
                      placeholder="Page #"
                      value={newQuotePage}
                      onChange={(e) => setNewQuotePage(e.target.value ? parseInt(e.target.value) : '')}
                      className="w-24 bg-[var(--surface3)] border border-[var(--border2)] rounded-lg px-2 py-1 text-xs text-[var(--text)] outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 bg-[var(--amber)] text-[var(--bg)] font-bold rounded-lg hover:bg-[var(--amber-light)] transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Quote
                    </button>
                  </div>
                </form>

                {/* Quotes List */}
                <div className="space-y-3">
                  {activeQuotes.length === 0 ? (
                    <div className="text-center py-8 text-[var(--text2)]">
                      No saved quotes yet. Add favorite lines or highlight text in the e-reader!
                    </div>
                  ) : (
                    activeQuotes.map((q) => (
                      <div key={q.id} className="p-3.5 bg-[var(--surface2)] border border-[var(--border)] rounded-xl space-y-1.5 relative group">
                        <p className="font-serif-title italic text-xs text-[var(--text)] leading-relaxed">
                          "{q.text}"
                        </p>
                        <div className="flex items-center justify-between text-[10px] text-[var(--text2)] pt-1">
                          <span>{q.page ? `Page ${q.page}` : ''}</span>
                          <div className="flex items-center gap-2">
                            <span>{new Date(q.createdAt).toLocaleDateString()}</span>
                            <button
                              onClick={() => {
                                setQuoteCardText(q.text);
                                setQuoteCardPage(q.page);
                                setIsQuoteCardOpen(true);
                              }}
                              className="px-2 py-0.5 rounded-md bg-[var(--surface3)] hover:bg-[var(--amber)] hover:text-black font-semibold text-[10px] text-[var(--amber)] transition-colors flex items-center gap-1 cursor-pointer"
                            >
                              <Sparkles className="w-3 h-3" /> Quote Card
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* TAB: HIGHLIGHTS & ANNOTATIONS (Koodo Reader) */}
            {activeTab === 'highlights' && (
              <div className="space-y-4 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Highlighter className="w-4 h-4 text-[var(--amber)]" />
                    <span className="font-semibold text-[var(--text)]">Saved Book Annotations</span>
                  </div>
                  <span className="text-[10px] text-[var(--text3)] font-mono">
                    {activeHighlights.length} highlights
                  </span>
                </div>

                <div className="space-y-3">
                  {activeHighlights.length === 0 ? (
                    <div className="text-center py-8 text-[var(--text2)] space-y-1">
                      <p>No highlights recorded yet for this book.</p>
                      <p className="text-[10px] text-[var(--text3)]">
                        Open the E-Reader and select any text to highlight in 5 colors!
                      </p>
                    </div>
                  ) : (
                    activeHighlights.map((h) => (
                      <div
                        key={h.id}
                        className="p-3.5 bg-[var(--surface2)] border border-[var(--border)] rounded-xl space-y-2 relative group"
                      >
                        <div className="flex items-center justify-between text-[10px] text-[var(--text3)]">
                          <span className="font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-black/20 text-[var(--amber)]">
                            {h.color}
                          </span>
                          <span>p. {h.page || '1'}</span>
                        </div>

                        <p className="font-serif-title italic text-xs text-[var(--text)] leading-relaxed">
                          "{h.text}"
                        </p>

                        {h.note && (
                          <div className="text-[11px] text-[var(--text2)] bg-black/15 p-2 rounded-lg border-l-2 border-[var(--amber)]">
                            {h.note}
                          </div>
                        )}

                        <div className="flex items-center justify-between text-[10px] text-[var(--text3)] pt-1">
                          <span>{new Date(h.createdAt).toLocaleDateString()}</span>
                          <button
                            onClick={() => {
                              setQuoteCardText(h.text);
                              setQuoteCardPage(h.page);
                              setIsQuoteCardOpen(true);
                            }}
                            className="px-2 py-0.5 rounded-md bg-[var(--surface3)] hover:bg-[var(--amber)] hover:text-black font-semibold text-[10px] text-[var(--amber)] transition-colors flex items-center gap-1 cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" /> Quote Card
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* TAB: AI COMPANION */}
            {activeTab === 'ai' && (
              <div className="space-y-4 text-xs flex-1 flex flex-col">
                {/* Action Prompts */}
                <div className="p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-xl space-y-2">
                  <div className="flex items-center gap-2 text-[var(--amber)] font-semibold">
                    <Sparkles className="w-4 h-4" />
                    <span>AI Literary Companion</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'summary', label: '📝 Summarize' },
                      { id: 'themes', label: '🎭 Key Themes' },
                      { id: 'characters', label: '👤 Characters' },
                      { id: 'recommend', label: '🔮 Similar Books' },
                      { id: 'explain', label: '🧩 Explain Concepts' },
                      { id: 'review', label: '⭐ Review Framework' },
                    ].map((btn) => (
                      <button
                        key={btn.id}
                        onClick={() => handleAiAction(btn.id)}
                        disabled={isAiLoading}
                        className="px-2.5 py-1 bg-[var(--surface3)] hover:bg-[var(--amber-dim)] hover:text-white border border-[var(--border2)] rounded-full text-[11px] text-[var(--text2)] transition-all cursor-pointer disabled:opacity-50"
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* AI Chat History */}
                <div className="flex-1 min-h-[160px] max-h-[300px] overflow-y-auto bg-[var(--surface2)] border border-[var(--border)] rounded-xl p-3 space-y-3">
                  {aiHistory.length === 0 ? (
                    <div className="text-center py-8 text-[var(--text2)] text-xs">
                      Ask any question about "{book.title}" or click an AI action above.
                    </div>
                  ) : (
                    aiHistory.map((msg, i) => (
                      <div
                        key={i}
                        className={`p-2.5 rounded-xl text-xs leading-relaxed ${
                          msg.role === 'user'
                            ? 'bg-[var(--surface3)] text-[var(--text)] ml-6 border border-[var(--border2)]'
                            : 'bg-[var(--surface)] text-[var(--text2)] mr-6 border border-[var(--border)] whitespace-pre-wrap'
                        }`}
                      >
                        <div className="font-bold text-[10px] text-[var(--amber)] mb-1">
                          {msg.role === 'user' ? 'You' : 'Pustak HUB AI'}
                        </div>
                        {msg.content}
                      </div>
                    ))
                  )}
                  {isAiLoading && (
                    <div className="flex items-center gap-2 text-[var(--text2)] italic p-2 text-xs">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--amber)]" />
                      <span>Pustak HUB AI is analyzing...</span>
                    </div>
                  )}
                </div>

                {/* Custom Question Input */}
                <form onSubmit={handleAiChatSend} className="flex gap-2">
                  <input
                    type="text"
                    placeholder={`Ask anything about "${book.title}"...`}
                    value={aiQuestion}
                    onChange={(e) => setAiQuestion(e.target.value)}
                    className="flex-1 bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isAiLoading || !aiQuestion.trim()}
                    className="px-4 py-2 bg-[var(--amber)] text-[var(--bg)] font-bold rounded-xl hover:bg-[var(--amber-light)] disabled:opacity-50 transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Quote Card Generator Modal (BookWise) */}
      <QuoteCardModal
        isOpen={isQuoteCardOpen}
        onClose={() => setIsQuoteCardOpen(false)}
        quoteText={quoteCardText}
        book={book}
        page={quoteCardPage}
        showToast={showToast}
      />
    </div>
  );
};

