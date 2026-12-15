import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, FolderOpen, Link2, Plus } from 'lucide-react';
import type { Book } from '../types/book';
import {
  getBookExternalLinks,
  isAllowedExternalUrl,
  openExternalUrl,
  openPickedFileInExternalReader,
} from '../utils/externalOpener';
import { openAddLinkSheet } from '../utils/linkSheetStore';

interface OpenBookMenuProps {
  book: Book;
  onAddLink?: () => void;
  showToast?: (msg: string) => void;
  variant?: 'primary' | 'compact';
  className?: string;
}

function formatHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export const OpenBookMenu: React.FC<OpenBookMenuProps> = ({
  book,
  onAddLink,
  showToast,
  variant = 'primary',
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isOpeningFile, setIsOpeningFile] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const links = useMemo(
    () => getBookExternalLinks(book).filter((link) => isAllowedExternalUrl(link.url)),
    [book]
  );

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleOpenLink = async (url: string) => {
    setIsOpen(false);
    if (!isAllowedExternalUrl(url)) {
      showToast?.('Only http:// and https:// links can be opened');
      return;
    }
    await openExternalUrl(url);
  };

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsOpen(false);
    setIsOpeningFile(true);
    try {
      const res = await openPickedFileInExternalReader(file);
      if (res.message) {
        showToast?.(res.message);
      }
    } catch {
      showToast?.('Could not open file in reader app');
    } finally {
      setIsOpeningFile(false);
    }
  };

  const triggerFilePicker = () => {
    setIsOpen(false);
    fileInputRef.current?.click();
  };

  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".pdf,.epub,.txt,.cbz,.cbr,.mobi,.azw3,.fb2,.djvu"
      onChange={handlePickFile}
      className="hidden"
    />
  );

  const handleTriggerAddLink = () => {
    setIsOpen(false);
    if (onAddLink) {
      onAddLink();
    } else {
      openAddLinkSheet(book);
    }
  };

  // No valid http/https links: show "Add a link" (opens quick AddLinkSheet)
  if (links.length === 0) {
    if (variant === 'compact') {
      return (
        <div className={`relative ${className}`}>
          {fileInput}
          <button
            type="button"
            onClick={handleTriggerAddLink}
            className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add a link</span>
          </button>
        </div>
      );
    }

    return (
      <div className={`w-full flex flex-col gap-2 ${className}`}>
        {fileInput}
        <button
          type="button"
          onClick={handleTriggerAddLink}
          className="m3-press w-full px-6 py-3 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(232,166,62,0.28)] cursor-pointer whitespace-nowrap"
        >
          <Link2 className="w-4 h-4 stroke-[2.5]" />
          <span>Add a link</span>
        </button>
        <button
          type="button"
          onClick={triggerFilePicker}
          disabled={isOpeningFile}
          className="m3-press w-full px-4 py-2 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)] font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
        >
          <FolderOpen className="w-3.5 h-3.5 text-[var(--amber)]" />
          <span>{isOpeningFile ? 'Opening file…' : 'Open file in reader app'}</span>
        </button>
      </div>
    );
  }

  return (
    <div ref={containerRef} className={`relative ${variant === 'primary' ? 'w-full' : ''} ${className}`}>
      {fileInput}
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className={
          variant === 'compact'
            ? 'm3-press px-3.5 py-1.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs'
            : 'm3-press w-full px-6 py-3 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(232,166,62,0.28)] cursor-pointer whitespace-nowrap'
        }
      >
        <ExternalLink className={variant === 'compact' ? 'w-3.5 h-3.5' : 'w-4 h-4 stroke-[2.5]'} />
        <span>Open ▾</span>
      </button>

      {isOpen && (
        <div
          role="menu"
          className={`m3-animate-in absolute ${
            variant === 'compact' ? 'right-0 top-10 w-60' : 'left-0 right-0 top-full mt-2 min-w-[230px]'
          } rounded-2xl ehsaan-glass border border-[var(--border2)] shadow-2xl p-1.5 z-50 text-xs`}
        >
          {links.map((link) => (
            <button
              key={link.id}
              type="button"
              role="menuitem"
              onClick={() => void handleOpenLink(link.url)}
              className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--surface2)] text-[var(--text)] flex items-center justify-between gap-2 cursor-pointer text-left"
            >
              <div className="min-w-0">
                <div className="font-semibold truncate">{link.label}</div>
                <div className="text-[10px] text-[var(--text3)] truncate">{formatHost(link.url)}</div>
              </div>
              <ExternalLink className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
            </button>
          ))}

          <div className="my-1 border-t border-[var(--border)]" />

          <button
            type="button"
            role="menuitem"
            onClick={triggerFilePicker}
            disabled={isOpeningFile}
            className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--surface2)] text-[var(--text)] flex items-center gap-2 cursor-pointer text-left disabled:opacity-50"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
            <span>{isOpeningFile ? 'Opening file…' : 'Open file in reader app'}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={handleTriggerAddLink}
            className="w-full px-3 py-2 rounded-xl hover:bg-[var(--surface2)] text-[var(--text2)] flex items-center gap-2 cursor-pointer text-left"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
            <span>Add a link</span>
          </button>
        </div>
      )}
    </div>
  );
};
