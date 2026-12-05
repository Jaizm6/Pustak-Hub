import React, { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Image as ImageIcon,
  FileText,
  Trash2,
  Save,
  Sparkles,
  Star,
  Quote as QuoteIcon,
  Globe,
  ExternalLink,
  BookMarked,
  Tag,
  Download,
  Send,
} from 'lucide-react';
import { Book, BookStatus, Quote, Shelf } from '../types/book';
import { compressImage, uid } from '../utils/storage';
import { saveBookFile, extractTextFromPdf } from '../utils/fileStore';
import { GLOBAL_GENRES } from '../utils/genres';
import { statusBadge, formatBadge } from './BookCardGrid';
import { M3ExpressiveLoader } from './M3Shapes';

interface BookDetailPageProps {
  book: Book;
  onBack: () => void;
  onUpdateBook: (updated: Book) => void;
  onDeleteBook: (id: string) => void;
  onOpenReader: () => void;
  showToast: (msg: string) => void;
  shelves?: Shelf[];
}

export const BookDetailPage: React.FC<BookDetailPageProps> = ({
  book,
  onBack,
  onUpdateBook,
  onDeleteBook,
  onOpenReader,
  showToast,
  shelves = [],
}) => {
  const [activeTab, setActiveTab] = useState<'info' | 'progress' | 'notes' | 'quotes' | 'highlights' | 'ai'>('info');

  const [pagesRead, setPagesRead] = useState(book.pagesRead || 0);
  const [totalPages, setTotalPages] = useState(book.totalPages || 0);
  const [notes, setNotes] = useState(book.notes || '');
  const [status, setStatus] = useState<BookStatus>(book.status);
  const [rating, setRating] = useState(book.rating || 0);
  const [series, setSeries] = useState(book.series || '');
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);

  // Quote form
  const [newQuoteText, setNewQuoteText] = useState('');
  const [newQuotePage, setNewQuotePage] = useState<number | ''>(pagesRead || '');

  // AI chat state
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiHistory, setAiHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [isAiLoading, setIsAiLoading] = useState(false);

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
    showToast(newRating === 0 ? 'Rating cleared' : `Rated ${newRating} ★`);
  };

  const handleToggleShelf = (shelfId: string) => {
    const current = book.shelves || [];
    const next = current.includes(shelfId)
      ? current.filter((s) => s !== shelfId)
      : [...current, shelfId];
    onUpdateBook({ ...book, shelves: next });
    const shelfObj = shelves.find((s) => s.id === shelfId);
    showToast(next.includes(shelfId) ? `Added to "${shelfObj?.name || 'Curated List'}"` : `Removed from "${shelfObj?.name || 'Curated List'}"`);
  };

  const handleAddQuote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuoteText.trim()) return;

    const newQuote: Quote = {
      id: uid(),
      text: newQuoteText.trim(),
      page: typeof newQuotePage === 'number' ? newQuotePage : parseInt(newQuotePage || '0') || undefined,
      createdAt: Date.now(),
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
      showToast('Processing cover image...');
      const dataUrl = await compressImage(file);
      onUpdateBook({ ...book, coverUrl: dataUrl });
      showToast('Cover image updated');
    } catch {
      showToast('Failed to process image');
    }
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

      onUpdateBook({
        ...book,
        fileName: file.name,
        fileUrl: url,
        fileContent: content,
        totalPages: totalP || book.totalPages,
        format: file.name.toLowerCase().endsWith('.pdf') ? 'pdf' : book.format,
        hasFile: true,
      });
      showToast(`Attached ${file.name} 📄`);
    } catch {
      showToast('Failed to attach book file');
    }
  };

  const handleDownloadBookFile = () => {
    if (book.fileUrl) {
      const a = document.createElement('a');
      a.href = book.fileUrl;
      a.download = book.fileName || `${book.title}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('Downloaded book file');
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
      showToast('Downloaded book metadata');
    }
  };

  const handleLookupRating = async () => {
    showToast('Looking up Goodreads rating...');
    try {
      const res = await fetch('/api/gemini/lookup-rating', {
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
        showToast('Rating not found');
      }
    } catch {
      showToast('Lookup failed');
    }
  };

  const handleAiAction = async (type: string) => {
    setIsAiLoading(true);
    showToast(`AI generating [${type}]...`);
    try {
      const res = await fetch('/api/gemini/action', {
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

    const q = aiQuestion.trim();
    setAiQuestion('');
    const newHistory = [...aiHistory, { role: 'user' as const, content: q }];
    setAiHistory(newHistory);
    setIsAiLoading(true);

    try {
      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ book, messages: newHistory }),
      });
      if (!res.ok) throw new Error('Chat failed');
      const data = await res.json();
      setAiHistory([...newHistory, { role: 'assistant', content: data.text }]);
    } catch {
      showToast('Chat failed');
    } finally {
      setIsAiLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[var(--bg)] flex flex-col overflow-y-auto overscroll-contain select-none m3-animate-in">
      {/* M3 Compact Top App Bar */}
      <div className="sticky top-0 z-40 bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--border)] px-3 sm:px-6 py-2.5 flex items-center justify-between shadow-2xs shrink-0">
        <button
          onClick={onBack}
          className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[var(--amber)]" />
          <span>Back to Library</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            onClick={onOpenReader}
            className="m3-morph-pill px-4 py-1.5 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Read in E-Reader</span>
          </button>
        </div>
      </div>

      {/* Optimized Compact Page Layout Container */}
      <div className="flex-1 max-w-5xl w-full mx-auto p-3 sm:p-5 space-y-3.5 sm:space-y-4 pb-20">
        {/* Book Summary Card - Always flex-row with cover on LEFT and info on RIGHT */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[28px] p-3.5 sm:p-4.5 shadow-2xs flex flex-row items-start gap-3.5 sm:gap-5">
          {/* Cover Thumbnail - Strictly Left-Aligned Always */}
          <div className="w-24 sm:w-28 h-36 sm:h-40 shrink-0 rounded-[18px] overflow-hidden bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-center relative shadow-xs self-start group">
            {book.coverUrl ? (
              <img src={book.coverUrl} alt={book.title} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full cover-c0 p-2 flex flex-col items-center justify-center text-center text-white/90">
                <BookOpen className="w-6 h-6 mb-1 opacity-60" />
                <div className="font-serif-title font-bold text-xs leading-tight line-clamp-3">{book.title}</div>
              </div>
            )}
            {book.format && <div className="absolute top-1 left-1">{formatBadge(book.format)}</div>}
            <div className="absolute top-1 right-1">{statusBadge(book.status)}</div>

            {/* Subtle Overlay to Change Cover */}
            <label className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center text-white text-[10px] font-bold cursor-pointer transition-opacity p-1 text-center">
              <ImageIcon className="w-4 h-4 mb-0.5 text-[var(--amber)]" />
              <span>Change Cover</span>
              <input type="file" accept="image/*" onChange={handleCoverUpload} className="hidden" />
            </label>
          </div>

          {/* Book Info & Action Hub - Shifted Right Beside Cover */}
          <div className="flex-1 space-y-2 min-w-0">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                {book.genre && (
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--amber)] px-2 py-0.5 rounded-md bg-[var(--amber)]/10 border border-[var(--amber)]/20">
                    {book.genre}
                  </span>
                )}
                {book.series && (
                  <span className="text-[10px] font-mono font-medium text-[var(--text2)] px-2 py-0.5 rounded-md bg-[var(--surface2)] border border-[var(--border)] truncate max-w-full">
                    📚 {book.series} {book.seriesIndex !== undefined ? `#${book.seriesIndex}` : ''}
                  </span>
                )}
              </div>

              <h1 className="font-serif-title text-base sm:text-2xl font-bold text-[var(--text)] tracking-tight leading-snug">
                {book.title}
              </h1>

              <p className="text-xs text-[var(--text3)] font-normal">
                By <span className="text-[var(--text)] font-medium">{book.author || 'Unknown Author'}</span>
              </p>
            </div>

            {/* Ratings Bar */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <div className="flex items-center gap-1 bg-[var(--surface2)] px-2 py-1 rounded-lg border border-[var(--border)] text-xs">
                <span className="text-[10px] text-[var(--text3)] font-medium hidden sm:inline">Your Rating:</span>
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      onClick={() => handleSetRating(star)}
                      className="cursor-pointer hover:scale-110 transition-transform"
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${
                          star <= rating ? 'fill-[var(--amber)] text-[var(--amber)]' : 'text-[var(--text3)]'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              {book.globalRating ? (
                <div className="flex items-center gap-1 text-xs bg-[var(--surface2)] px-2 py-1 rounded-lg border border-[var(--border)]">
                  <Star className="w-3.5 h-3.5 fill-[var(--amber)] text-[var(--amber)]" />
                  <span className="font-bold text-[var(--text)] text-xs">{book.globalRating.toFixed(1)}</span>
                  <span className="text-[9px] text-[var(--text3)] hidden sm:inline">Goodreads</span>
                </div>
              ) : (
                <button
                  onClick={handleLookupRating}
                  className="text-[10px] text-[var(--amber)] hover:underline flex items-center gap-1 font-bold cursor-pointer bg-[var(--amber)]/10 px-2 py-1 rounded-lg border border-[var(--amber)]/20"
                >
                  <Sparkles className="w-3 h-3" /> Fetch Rating
                </button>
              )}
            </div>

            {/* Quick Action Pills: Download and Delete */}
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={handleDownloadBookFile}
                title="Download Book File / Metadata"
                className="m3-press px-3.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-2xs flex items-center gap-1.5 text-xs font-bold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>

              {isConfirmingDelete ? (
                <div className="flex items-center gap-1.5 bg-red-500/10 border border-red-500/30 px-3 py-1 rounded-full">
                  <span className="text-[10px] text-red-400 font-bold">Delete?</span>
                  <button
                    onClick={() => onDeleteBook(book.id)}
                    className="m3-press px-2.5 py-0.5 bg-red-500 text-white rounded-full text-[10px] font-bold cursor-pointer"
                  >
                    Yes
                  </button>
                  <button
                    onClick={() => setIsConfirmingDelete(false)}
                    className="m3-press px-2.5 py-0.5 bg-[var(--surface2)] text-[var(--text2)] rounded-full text-[10px] font-semibold cursor-pointer"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setIsConfirmingDelete(true)}
                  title="Delete Book"
                  className="m3-press px-3.5 py-1.5 rounded-full bg-red-500/12 hover:bg-red-500/20 text-red-400 border border-red-500/30 cursor-pointer flex items-center gap-1.5 text-xs font-semibold"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* High-Contrast M3 Capsule Navigation Tabs */}
        <div className="bg-[var(--surface2)] border border-[var(--border)] rounded-full p-1.5 shadow-2xs flex items-center gap-1 overflow-x-auto">
          {[
            { id: 'info', label: '📖 Info & Details' },
            { id: 'progress', label: '📈 Reading Progress' },
            { id: 'notes', label: '📝 Notes & Thoughts' },
            { id: 'quotes', label: `💬 Quotes (${book.quotes?.length || 0})` },
            { id: 'highlights', label: `✨ Highlights (${book.highlights?.length || 0})` },
            { id: 'ai', label: '✦ AI Companion' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`m3-press px-3.5 py-1.5 rounded-full text-xs font-black whitespace-nowrap cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-md font-black'
                  : 'text-[var(--text2)] hover:bg-[var(--surface3)] hover:text-[var(--text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Dedicated M3 XL Tab Panel Container */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[28px] p-4 sm:p-5 shadow-xs min-h-[360px]">
          {/* TAB: INFO */}
          {activeTab === 'info' && (
            <div className="space-y-4 animate-in fade-in duration-150">
              {/* Primary Controls Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text3)] block mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => {
                      const val = e.target.value as BookStatus;
                      setStatus(val);
                      handleFieldChange('status', val);
                    }}
                    className="w-full bg-[var(--surface2)] border border-[var(--border)] rounded-lg px-3 py-2 text-xs text-[var(--text)] outline-none cursor-pointer focus:border-[var(--amber)]"
                  >
                    <option value="planned">Want to Read</option>
                    <option value="reading">Reading Now</option>
                    <option value="completed">Completed</option>
                    <option value="paused">On Hold</option>
                    <option value="abandoned">Abandoned</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text3)] block mb-1">Genre</label>
                  <select
                    value={book.genre || 'Others'}
                    onChange={(e) => handleFieldChange('genre', e.target.value)}
                    className="w-full bg-[var(--surface2)] border border-[var(--border)] rounded-lg px-3 py-2 text-xs text-[var(--text)] outline-none cursor-pointer focus:border-[var(--amber)]"
                  >
                    {GLOBAL_GENRES.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text3)] block mb-1">Series Name</label>
                  <input
                    type="text"
                    value={series}
                    onChange={(e) => {
                      setSeries(e.target.value);
                      handleFieldChange('series', e.target.value.trim() || undefined);
                    }}
                    placeholder="e.g. Dune"
                    className="w-full bg-[var(--surface2)] border border-[var(--border)] rounded-lg px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--amber)]"
                  />
                </div>
              </div>

              {/* Curated Lists Assignment Section */}
              {shelves.length > 0 && (
                <div className="pt-3 border-t border-[var(--border)] space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-[var(--amber)] flex items-center gap-1.5">
                      <BookMarked className="w-3.5 h-3.5" /> Curated Lists Assignment
                    </h3>
                    <span className="text-[10px] text-[var(--text3)] font-mono">
                      {(book.shelves || []).length} assigned
                    </span>
                  </div>

                  {/* Currently Assigned Badges */}
                  {(book.shelves || []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {(book.shelves || []).map((shelfId) => {
                        const shelf = shelves.find((s) => s.id === shelfId);
                        if (!shelf) return null;
                        return (
                          <span
                            key={shelf.id}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-[var(--amber)]/10 text-[var(--amber-light)] border border-[var(--amber)]/30"
                          >
                            <span>{shelf.icon || '📚'}</span>
                            <span>{shelf.name}</span>
                            <button
                              type="button"
                              onClick={() => handleToggleShelf(shelf.id)}
                              className="ml-1 hover:bg-[var(--amber)]/20 px-1 rounded text-[var(--amber)] cursor-pointer"
                              title="Remove from list"
                            >
                              ✕
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Dropdown Selector */}
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) {
                        handleToggleShelf(e.target.value);
                        e.target.value = '';
                      }
                    }}
                    className="w-full bg-[var(--surface2)] text-[var(--text)] text-xs border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-3 py-2 outline-none cursor-pointer"
                  >
                    <option value="" disabled>+ Select and add to Curated List...</option>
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

              {/* External Sources & Cloud Storage Hub */}
              <div className="pt-3 border-t border-[var(--border)] space-y-2">
                <h3 className="text-xs font-bold text-[var(--amber)] flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5" /> External Sources & Download Hub
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <a
                    href={`https://pdfdrive.com.co/search?q=${encodeURIComponent(book.title + ' ' + (book.author || ''))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2.5 rounded-lg bg-[var(--amber)]/10 hover:bg-[var(--amber)]/20 text-[var(--amber-light)] border border-[var(--amber)]/30 flex items-center justify-between text-xs font-semibold transition-colors"
                  >
                    <span>PDFDrive Search</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>

                  <a
                    href={`https://libgen.is/search.php?req=${encodeURIComponent(book.title + ' ' + (book.author || ''))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2.5 rounded-lg bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center justify-between text-xs font-semibold transition-colors"
                  >
                    <span>LibGen Search</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>

                  <a
                    href={`https://archive.org/search.php?query=${encodeURIComponent(book.title + ' ' + (book.author || ''))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 border border-blue-500/30 flex items-center justify-between text-xs font-semibold transition-colors"
                  >
                    <span>Archive.org Search</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>

                  <a
                    href={`https://www.google.com/search?q=${encodeURIComponent(book.title + ' ' + (book.author || '') + ' filetype:pdf')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center justify-between text-xs font-semibold transition-colors"
                  >
                    <span>Google PDF Search</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              {/* Synopsis */}
              {book.synopsis && (
                <div className="pt-3 border-t border-[var(--border)] space-y-1">
                  <h3 className="text-[10px] font-bold uppercase tracking-wider text-[var(--text3)]">Synopsis</h3>
                  <div className="p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-xl text-xs leading-relaxed text-[var(--text2)] font-normal">
                    {book.synopsis}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: PROGRESS */}
          {activeTab === 'progress' && (
            <div className="space-y-4 max-w-xl mx-auto py-2 m3-animate-in">
              <div className="p-4 bg-[var(--surface2)] border border-[var(--border)] rounded-[22px] space-y-3.5 shadow-2xs">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-sm text-[var(--text)]">Reading Progress</span>
                  <span className="font-mono font-bold text-base text-[var(--amber)]">{percent}%</span>
                </div>

                <div className="relative w-full h-3 bg-[var(--surface3)] rounded-full overflow-hidden flex items-center">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ease-[cubic-bezier(0.2,0,0,1)] ${isDone ? 'bg-[var(--amber)]' : 'bg-[var(--sage)]'}`}
                    style={{ width: `${percent}%` }}
                  />
                  {percent < 98 && (
                    <span className="absolute right-1 w-1.5 h-1.5 rounded-full bg-[var(--amber)]/50" />
                  )}
                </div>

                <div>
                  <label className="text-[10px] text-[var(--text3)] block mb-1 font-semibold">Quick Progress Slider</label>
                  <input
                    type="range"
                    min="0"
                    max={totalPages || 100}
                    value={pagesRead}
                    onChange={(e) => setPagesRead(parseInt(e.target.value))}
                    className="w-full accent-[var(--amber)] cursor-pointer h-1.5"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="text-[10px] font-bold text-[var(--text3)] uppercase block mb-1">Pages Read</label>
                    <input
                      type="number"
                      min="0"
                      value={pagesRead}
                      onChange={(e) => setPagesRead(parseInt(e.target.value) || 0)}
                      className="w-full bg-[var(--surface3)] border border-[var(--border2)] rounded-[14px] px-3 py-2 text-xs text-[var(--text)] font-mono outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-[var(--text3)] uppercase block mb-1">Total Pages</label>
                    <input
                      type="number"
                      min="1"
                      value={totalPages}
                      onChange={(e) => setTotalPages(parseInt(e.target.value) || 0)}
                      className="w-full bg-[var(--surface3)] border border-[var(--border2)] rounded-[14px] px-3 py-2 text-xs text-[var(--text)] font-mono outline-none"
                    />
                  </div>
                </div>

                <button
                  onClick={handleSaveProgress}
                  className="m3-press w-full py-2.5 bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold rounded-full hover:bg-[var(--amber-light)] shadow-2xs cursor-pointer text-xs"
                >
                  Save Progress
                </button>
              </div>
            </div>
          )}

          {/* TAB: NOTES */}
          {activeTab === 'notes' && (
            <div className="space-y-3 flex flex-col h-[400px] m3-animate-in">
              <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text3)]">Chapter Notes & Reflections</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Write your comprehensive chapter notes, takeaways, and reflections here..."
                className="w-full flex-1 bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-[20px] p-3.5 text-xs text-[var(--text)] outline-none leading-relaxed resize-none"
              />
              <button
                onClick={handleSaveNotes}
                className="m3-press self-end px-5 py-2 bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold rounded-full hover:bg-[var(--amber-light)] flex items-center gap-1.5 text-xs shadow-2xs cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> Save Notes
              </button>
            </div>
          )}

          {/* TAB: QUOTES */}
          {activeTab === 'quotes' && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <form onSubmit={handleAddQuote} className="p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-xl space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-xs text-[var(--text)]">
                  <QuoteIcon className="w-3.5 h-3.5 text-[var(--amber)]" />
                  <span>Add Favorite Excerpt or Quote</span>
                </div>
                <textarea
                  required
                  placeholder="Enter memorable quote..."
                  value={newQuoteText}
                  onChange={(e) => setNewQuoteText(e.target.value)}
                  rows={2}
                  className="w-full bg-[var(--surface3)] border border-[var(--border)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none"
                />
                <div className="flex justify-between items-center">
                  <input
                    type="number"
                    placeholder="Page #"
                    value={newQuotePage}
                    onChange={(e) => setNewQuotePage(e.target.value ? parseInt(e.target.value) : '')}
                    className="w-24 bg-[var(--surface3)] border border-[var(--border)] rounded-lg p-1.5 text-xs font-mono outline-none"
                  />
                  <button
                    type="submit"
                    className="m3-press px-4 py-1.5 bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold rounded-full text-xs hover:bg-[var(--amber-light)] cursor-pointer shadow-2xs"
                  >
                    Save Quote
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {(!book.quotes || book.quotes.length === 0) ? (
                  <p className="text-xs text-[var(--text3)] text-center py-8">No quotes added yet. Add your favorite excerpts above!</p>
                ) : (
                  book.quotes.map((q) => (
                    <div key={q.id} className="p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-[18px] space-y-1">
                      <p className="text-xs italic text-[var(--text)] font-serif">"{q.text}"</p>
                      {q.page && <span className="text-[10px] text-[var(--amber)] font-mono">Page {q.page}</span>}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB: HIGHLIGHTS */}
          {activeTab === 'highlights' && (
            <div className="space-y-3 m3-animate-in">
              <h3 className="text-xs font-bold text-[var(--text)]">Book Highlights ({book.highlights?.length || 0})</h3>
              {(!book.highlights || book.highlights.length === 0) ? (
                <p className="text-xs text-[var(--text3)] text-center py-10">No highlights recorded yet. Use the E-Reader to highlight passages.</p>
              ) : (
                <div className="space-y-2">
                  {book.highlights.map((h, i) => (
                    <div key={h.id || i} className="p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-[18px] text-xs italic text-[var(--text)]">
                      "{h.text}"
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB: AI COMPANION */}
          {activeTab === 'ai' && (
            <div className="space-y-3 m3-animate-in">
              <div className="flex flex-wrap gap-1.5">
                {['Summarize Key Takeaways', 'Explain Core Frameworks', 'Actionable Habits & Exercises', 'Quiz Me on This Book'].map((action) => (
                  <button
                    key={action}
                    onClick={() => handleAiAction(action)}
                    disabled={isAiLoading}
                    className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-xs font-semibold text-[var(--amber)] cursor-pointer"
                  >
                    ✦ {action}
                  </button>
                ))}
              </div>

              {/* Chat History */}
              <div className="space-y-2 max-h-[280px] overflow-y-auto p-3 bg-[var(--surface2)] rounded-[20px] border border-[var(--border)]">
                {aiHistory.length === 0 ? (
                  <p className="text-xs text-[var(--text3)] text-center py-6">Ask Pustak HUB AI anything about this book or tap a prompt above.</p>
                ) : (
                  aiHistory.map((msg, i) => (
                    <div key={i} className={`p-3 rounded-[16px] text-xs leading-relaxed ${msg.role === 'user' ? 'bg-[var(--surface3)] text-[var(--text)] ml-6' : 'bg-[var(--surface)] text-[var(--text2)] border border-[var(--border)] mr-6'}`}>
                      <strong className="block font-bold mb-0.5 text-[var(--amber)] text-[10px]">{msg.role === 'user' ? 'You' : 'Pustak HUB AI'}</strong>
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    </div>
                  ))
                )}
                {isAiLoading && (
                  <div className="flex items-center gap-2 text-[var(--text2)] italic p-2 text-xs">
                    <M3ExpressiveLoader size="sm" className="text-[var(--amber)]" />
                    <span>Pustak HUB AI is analyzing...</span>
                  </div>
                )}
              </div>

              <form onSubmit={handleAiChatSend} className="flex gap-2">
                <input
                  type="text"
                  placeholder="Ask Pustak HUB AI about this book..."
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  className="flex-1 bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-full px-4 py-2 text-xs text-[var(--text)] outline-none"
                />
                <button
                  type="submit"
                  disabled={isAiLoading}
                  className="m3-press px-4 py-2 bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold rounded-full text-xs hover:bg-[var(--amber-light)] cursor-pointer shadow-2xs flex items-center gap-1"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
