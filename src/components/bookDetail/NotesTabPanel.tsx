import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  FileText,
  Maximize2,
  Minimize2,
  Save,
  Sparkles,
} from 'lucide-react';
import type { Book } from '../../types/book';
import { AI_SERVER_REQUIRED_MESSAGE, apiUrl, isAiServerUnavailable } from '../../utils/apiBase';
import type { ShowToastFn } from '../UpdateProgressSheet';

const NOTE_TEMPLATES = [
  {
    label: '+ Executive Summary',
    heading: '## Executive Summary',
    starter: 'Core thesis and overarching message of the book:\n• ',
  },
  {
    label: '+ Chapter Breakdown',
    heading: '## Chapter Summary & Notes',
    starter: 'Key arguments, stories, and lessons from this section:\n• ',
  },
  {
    label: '+ Mental Models',
    heading: '## Key Mental Models & Frameworks',
    starter: '1. \n2. ',
  },
  {
    label: '+ Action Takeaways',
    heading: '## Actionable Takeaways',
    starter: '• Immediate habit or action to apply:\n• ',
  },
];

function isBoilerplateNotes(raw?: string | null): boolean {
  if (!raw || !raw.trim()) return true;
  const trimmed = raw.trim();
  if (trimmed === 'Imported from Notion Library' || trimmed === 'Imported from Notion') return true;
  if (trimmed.includes('Summary of Notion reading notes and highlights.')) return true;
  return false;
}

export interface NotesTabPanelProps {
  book: Book;
  onUpdateBook: (updated: Book) => void;
  showToast: ShowToastFn;
}

export const NotesTabPanel: React.FC<NotesTabPanelProps> = memo(({
  book,
  onUpdateBook,
  showToast,
}) => {
  const [notes, setNotes] = useState(book.notes || '');
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [isNotesExpandedView, setIsNotesExpandedView] = useState(false);
  const [isNotesFocusSize, setIsNotesFocusSize] = useState(false);
  const [isDraftingNotesAi, setIsDraftingNotesAi] = useState(false);

  useEffect(() => {
    setNotes(book.notes || '');
    setIsEditingNotes(false);
    setIsNotesExpandedView(false);
  }, [book.id]);

  useEffect(() => {
    setNotes(book.notes || '');
  }, [book.notes]);

  const hasCustomNotes = !isBoilerplateNotes(notes);
  const cleanNotesText = hasCustomNotes ? notes.trim() : '';
  const notesWordCount = useMemo(() => {
    if (!cleanNotesText) return 0;
    return cleanNotesText.split(/\s+/).filter(Boolean).length;
  }, [cleanNotesText]);

  const aiUnavailable = isAiServerUnavailable();

  const handleSaveNotes = () => {
    const trimmed = notes.trim();
    onUpdateBook({ ...book, notes: trimmed });
    setNotes(trimmed);
    setIsEditingNotes(false);
    showToast('Reading notes & summary saved');
  };

  const handleAppendNoteTemplate = (heading: string, starter: string) => {
    const base = isBoilerplateNotes(notes) ? '' : notes.trim();
    const block = `${heading}\n${starter}`;
    const next = base ? `${base}\n\n${block}` : block;
    setNotes(next);
    setIsEditingNotes(true);
  };

  const handleDraftNotesWithAi = async () => {
    if (isDraftingNotesAi) return;
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }
    setIsDraftingNotesAi(true);
    showToast('Drafting structured summary & takeaways into your notes...');
    try {
      const res = await fetch(apiUrl('/api/gemini/action'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionType: 'Comprehensive Summary, Core Themes & Actionable Takeaways',
          title: book.title,
          author: book.author,
          genre: book.genre,
          notes: hasCustomNotes ? notes : '',
        }),
      });
      if (!res.ok) throw new Error('Draft failed');
      const data = await res.json();
      if (data.text) {
        const base = hasCustomNotes ? notes.trim() : '';
        const next = base
          ? `${base}\n\n## Book Summary & Takeaways\n${data.text.trim()}`
          : data.text.trim();
        setNotes(next);
        onUpdateBook({ ...book, notes: next });
        setIsEditingNotes(false);
        showToast('Summary added to Reading Notes');
      }
    } catch {
      handleAppendNoteTemplate(
        '## Book Summary & Key Takeaways',
        '• Core Thesis:\n• Key Mental Models:\n• Practical Takeaways:'
      );
      showToast('Opened structured summary template');
    } finally {
      setIsDraftingNotesAi(false);
    }
  };

  const handleCopyNotes = async () => {
    if (!cleanNotesText) return;
    try {
      await navigator.clipboard.writeText(`# ${book.title} — Reading Notes\n\n${cleanNotesText}`);
      showToast('Reading notes copied to clipboard');
    } catch {
      showToast('Could not copy notes');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Row (plain, no heavy box) */}
      <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[var(--amber)] shrink-0" />
            <h2 className="font-serif-title text-lg font-bold text-[var(--text)]">
              Reading Notes &amp; Summary
            </h2>
          </div>
          <p className="text-xs text-[var(--text3)]">
            {hasCustomNotes ? (
              <span className="font-mono tabular-nums">
                {notesWordCount.toLocaleString()} {notesWordCount === 1 ? 'word' : 'words'} · ~
                {Math.max(1, Math.ceil(notesWordCount / 200))} min read
              </span>
            ) : (
              'Long-form summaries, chapter reflections, key mental models & takeaways'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!aiUnavailable && (
            <button
              type="button"
              onClick={handleDraftNotesWithAi}
              disabled={isDraftingNotesAi}
              className="stitch-chip px-3 py-1.5 text-xs font-semibold text-[var(--amber)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className={`w-3.5 h-3.5 ${isDraftingNotesAi ? 'animate-spin' : ''}`} />
              <span>{isDraftingNotesAi ? 'Drafting…' : 'Draft Summary'}</span>
            </button>
          )}

          {hasCustomNotes && !isEditingNotes && (
            <button
              type="button"
              onClick={handleCopyNotes}
              title="Copy reading notes"
              className="px-3 py-1.5 rounded-xl bg-[var(--surface2)] text-xs font-semibold text-[var(--text2)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (!isEditingNotes && isBoilerplateNotes(notes)) {
                setNotes('');
              }
              setIsEditingNotes((v) => !v);
            }}
            className={
              isEditingNotes
                ? 'px-3.5 py-1.5 rounded-xl bg-[var(--surface2)] text-xs font-semibold text-[var(--text2)] inline-flex items-center gap-1.5 cursor-pointer'
                : 'stitch-btn-primary px-4 py-1.5 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer'
            }
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>
              {isEditingNotes ? 'Close Editor' : hasCustomNotes ? 'Edit Notes' : '+ Write Notes'}
            </span>
          </button>
        </div>
      </div>

      {/* Template Chips */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[11px] font-medium text-[var(--text3)] mr-0.5">Insert:</span>
        {NOTE_TEMPLATES.map((tpl) => (
          <button
            key={tpl.label}
            type="button"
            onClick={() => handleAppendNoteTemplate(tpl.heading, tpl.starter)}
            className="px-2.5 py-1 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface2)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text2)] hover:text-[var(--amber)] cursor-pointer transition-[transform,opacity] duration-150 active:scale-95"
          >
            {tpl.label}
          </button>
        ))}
      </div>

      {/* Plain Editor or Reading Surface */}
      {isEditingNotes ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-[var(--text3)]">
            <span>
              Use <code className="text-[var(--amber)]">## Heading</code> and{' '}
              <code className="text-[var(--amber)]">•</code> bullets
            </span>
            <button
              type="button"
              onClick={() => setIsNotesFocusSize((v) => !v)}
              className="inline-flex items-center gap-1 text-[var(--text2)] hover:text-[var(--amber)] font-semibold cursor-pointer"
            >
              {isNotesFocusSize ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Standard height</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Expand canvas</span>
                </>
              )}
            </button>
          </div>

          <textarea
            rows={isNotesFocusSize ? 18 : 11}
            autoFocus
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                handleSaveNotes();
              }
            }}
            placeholder="Write a comprehensive summary, chapter-by-chapter breakdown, deep reflections, or key takeaways from this book..."
            className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-4 text-[15px] leading-[1.85] text-[var(--text)] outline-none resize-y"
          />

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-[11px] font-mono text-[var(--text3)] tabular-nums">
              {notes.trim() ? notes.trim().split(/\s+/).filter(Boolean).length : 0} words · Ctrl+Enter to save
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setNotes(book.notes || '');
                  setIsEditingNotes(false);
                }}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveNotes}
                className="stitch-btn-primary px-5 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Notes</span>
              </button>
            </div>
          </div>
        </div>
      ) : hasCustomNotes ? (
        <div className="space-y-3">
          <div
            onClick={() => setIsEditingNotes(true)}
            title="Click to edit your notes"
            className="py-2 cursor-text"
          >
            <div className="max-w-[68ch] space-y-2.5 text-[15.5px] leading-[1.85] text-[var(--text2)]">
              {(cleanNotesText.length > 1100 && !isNotesExpandedView
                ? `${cleanNotesText.slice(0, 1100).trimEnd()}…`
                : cleanNotesText
              )
                .split('\n')
                .map((line, idx) => {
                  const trimmed = line.trim();
                  if (!trimmed) {
                    return <div key={idx} className="h-2" />;
                  }
                  if (trimmed.startsWith('# ') || trimmed.startsWith('## ') || trimmed.startsWith('### ')) {
                    const cleanHeading = trimmed.replace(/^#{1,3}\s+/, '');
                    return (
                      <h3
                        key={idx}
                        className="font-serif-title font-bold text-lg text-[var(--text)] pt-3 first:pt-0"
                      >
                        {cleanHeading}
                      </h3>
                    );
                  }
                  if (trimmed.startsWith('> ')) {
                    return (
                      <blockquote
                        key={idx}
                        className="pl-4 border-l-2 border-[var(--amber)]/60 italic text-[var(--text)] my-2"
                      >
                        {trimmed.slice(2)}
                      </blockquote>
                    );
                  }
                  if (trimmed.startsWith('• ') || trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                    return (
                      <div key={idx} className="flex items-start gap-2.5 pl-1">
                        <span className="text-[var(--amber)] font-bold select-none mt-[1px]">•</span>
                        <span className="flex-1 text-[var(--text)]/92">{trimmed.slice(2)}</span>
                      </div>
                    );
                  }
                  return (
                    <p key={idx} className="text-[var(--text2)] leading-[1.85]">
                      {line}
                    </p>
                  );
                })}
            </div>
          </div>

          {cleanNotesText.length > 1100 && (
            <button
              type="button"
              onClick={() => setIsNotesExpandedView((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-bold text-[var(--amber)] hover:underline cursor-pointer"
            >
              <span>{isNotesExpandedView ? 'Show compact preview' : 'Read full notes'}</span>
              {isNotesExpandedView ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      ) : (
        <div className="py-6 space-y-3">
          <div className="space-y-1 max-w-lg">
            <h3 className="text-sm font-bold text-[var(--text)]">
              No reading notes yet for “{book.title}”
            </h3>
            <p className="text-xs text-[var(--text3)] leading-relaxed">
              Tap a section template above or start writing your summary and key takeaways.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setNotes('');
              setIsEditingNotes(true);
            }}
            className="stitch-btn-primary px-4 py-2 text-xs font-extrabold cursor-pointer"
          >
            + Write Summary
          </button>
        </div>
      )}
    </div>
  );
});

NotesTabPanel.displayName = 'NotesTabPanel';
