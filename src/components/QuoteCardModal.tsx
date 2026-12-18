import React, { useState, useRef } from 'react';
import { X, Copy, Download, Sparkles, Check, Share2, Quote as QuoteIcon, Image as ImageIcon } from 'lucide-react';
import { Book } from '../types/book';

interface QuoteCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  quoteText: string;
  book: Book;
  page?: number | string;
  showToast: (msg: string) => void;
}

type CardStyle = 'obsidian' | 'parchment' | 'emerald' | 'sunset' | 'nordic';

export const QuoteCardModal: React.FC<QuoteCardModalProps> = ({
  isOpen,
  onClose,
  quoteText,
  book,
  page,
  showToast,
}) => {
  const [cardStyle, setCardStyle] = useState<CardStyle>('obsidian');
  const [copied, setCopied] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  if (!isOpen || !quoteText) return null;

  const styleConfigs: Record<CardStyle, {
    label: string;
    bgClass: string;
    textClass: string;
    accentClass: string;
    borderClass: string;
    fontFamily: string;
    quoteMarkColor: string;
  }> = {
    obsidian: {
      label: 'Obsidian Gold',
      bgClass: 'bg-gradient-to-br from-[#12161F] via-[#0E121A] to-[#1A202C]',
      textClass: 'text-[#EAE6DF]',
      accentClass: 'text-[#D4A373]',
      borderClass: 'border-[#334155]',
      fontFamily: "'Playfair Display', Georgia, serif",
      quoteMarkColor: 'rgba(212, 163, 115, 0.25)',
    },
    parchment: {
      label: 'Warm Parchment',
      bgClass: 'bg-gradient-to-br from-[#F5EFE0] via-[#EFE6CE] to-[#E6DAC0]',
      textClass: 'text-[#2D2115]',
      accentClass: 'text-[#8A5A36]',
      borderClass: 'border-[#C8B896]',
      fontFamily: "'Playfair Display', Georgia, serif",
      quoteMarkColor: 'rgba(138, 90, 54, 0.2)',
    },
    emerald: {
      label: 'Emerald Oasis',
      bgClass: 'bg-gradient-to-br from-[#0B2519] via-[#071D13] to-[#123826]',
      textClass: 'text-[#E2F7EB]',
      accentClass: 'text-[#48CA9B]',
      borderClass: 'border-[#1C4D35]',
      fontFamily: "'Merriweather', Georgia, serif",
      quoteMarkColor: 'rgba(72, 202, 155, 0.22)',
    },
    sunset: {
      label: 'Sunset Dusk',
      bgClass: 'bg-gradient-to-br from-[#2D162B] via-[#1E0F24] to-[#3B192A]',
      textClass: 'text-[#FDE2EC]',
      accentClass: 'text-[#F687B3]',
      borderClass: 'border-[#582046]',
      fontFamily: "'Lora', Georgia, serif",
      quoteMarkColor: 'rgba(246, 135, 179, 0.22)',
    },
    nordic: {
      label: 'Nordic Clean',
      bgClass: 'bg-[#0F172A]',
      textClass: 'text-slate-100',
      accentClass: 'text-sky-400',
      borderClass: 'border-slate-700',
      fontFamily: "'Inter', system-ui, sans-serif",
      quoteMarkColor: 'rgba(56, 189, 248, 0.2)',
    },
  };

  const currentTheme = styleConfigs[cardStyle];

  const handleCopyText = () => {
    const formatted = `"${quoteText}"\n\n— ${book.author}, ${book.title}${page ? ` (p. ${page})` : ''}`;
    navigator.clipboard.writeText(formatted);
    setCopied(true);
    showToast('Quote copied to clipboard! 📋');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadCard = () => {
    // Render the card to a crisp image canvas
    const canvas = document.createElement('canvas');
    const width = 1080;
    const height = 1080;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Draw background gradient based on theme
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    if (cardStyle === 'obsidian') {
      gradient.addColorStop(0, '#161B26');
      gradient.addColorStop(1, '#0B0F15');
    } else if (cardStyle === 'parchment') {
      gradient.addColorStop(0, '#F5EFE0');
      gradient.addColorStop(1, '#DFD3BA');
    } else if (cardStyle === 'emerald') {
      gradient.addColorStop(0, '#0F2C1E');
      gradient.addColorStop(1, '#06170E');
    } else if (cardStyle === 'sunset') {
      gradient.addColorStop(0, '#2D162B');
      gradient.addColorStop(1, '#1A0C1C');
    } else {
      gradient.addColorStop(0, '#0F172A');
      gradient.addColorStop(1, '#020617');
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    // Subtle decorative border
    ctx.strokeStyle = cardStyle === 'parchment' ? '#B8A680' : cardStyle === 'emerald' ? '#1D5338' : '#334155';
    ctx.lineWidth = 4;
    ctx.strokeRect(48, 48, width - 96, height - 96);

    // Giant quotation mark
    ctx.font = 'bold 180px Georgia, serif';
    ctx.fillStyle = currentTheme.quoteMarkColor;
    ctx.fillText('“', 100, 220);

    // Quote text wrapping
    ctx.fillStyle = cardStyle === 'parchment' ? '#221910' : '#F1ECE1';
    ctx.font = 'italic 44px Georgia, serif';
    const maxWidth = width - 240;
    const words = quoteText.split(' ');
    let line = '';
    let y = 320;
    const lineHeight = 66;

    for (let n = 0; n < words.length; n++) {
      const testLine = line + words[n] + ' ';
      const metrics = ctx.measureText(testLine);
      if (metrics.width > maxWidth && n > 0) {
        ctx.fillText(line, 120, y);
        line = words[n] + ' ';
        y += lineHeight;
        if (y > height - 260) {
          line += '...';
          break;
        }
      } else {
        line = testLine;
      }
    }
    ctx.fillText(line, 120, y);

    // Accent divider line
    const dividerY = Math.max(y + 80, height - 220);
    ctx.strokeStyle = cardStyle === 'parchment' ? '#8A5A36' : cardStyle === 'emerald' ? '#48CA9B' : '#D4A373';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(120, dividerY);
    ctx.lineTo(260, dividerY);
    ctx.stroke();

    // Book Author and Title
    ctx.fillStyle = cardStyle === 'parchment' ? '#8A5A36' : cardStyle === 'emerald' ? '#48CA9B' : '#D4A373';
    ctx.font = 'bold 36px system-ui, sans-serif';
    ctx.fillText(book.author || 'Unknown Author', 120, dividerY + 52);

    ctx.fillStyle = cardStyle === 'parchment' ? '#5E4A35' : '#94A3B8';
    ctx.font = '30px system-ui, sans-serif';
    ctx.fillText(`${book.title}${page ? ` • p. ${page}` : ''}`, 120, dividerY + 100);

    // Watermark
    ctx.fillStyle = cardStyle === 'parchment' ? '#A39176' : '#64748B';
    ctx.font = '22px system-ui, sans-serif';
    ctx.fillText('Pustak Hub', width - 260, height - 80);

    // Download trigger
    const link = document.createElement('a');
    link.download = `${book.title.replace(/[^a-z0-9]/gi, '_')}_quote.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Quote card image exported! 🎨');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-xs select-none">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <QuoteIcon className="w-4 h-4 text-[var(--amber)]" />
            <h3 className="font-serif-title font-bold text-sm text-[var(--text)]">
              Quote Card Generator (BookWise)
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-[var(--text3)] hover:text-[var(--text)] hover:bg-[var(--surface2)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Style Selector Chips */}
        <div className="px-5 py-2.5 bg-[var(--surface2)] border-b border-[var(--border)] flex items-center gap-2 overflow-x-auto text-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text3)] mr-1">
            Theme:
          </span>
          {(Object.keys(styleConfigs) as CardStyle[]).map((style) => (
            <button
              key={style}
              onClick={() => setCardStyle(style)}
              className={`px-3 py-1 rounded-lg font-medium transition-[transform,opacity] whitespace-nowrap cursor-pointer ${
                cardStyle === style
                  ? 'bg-[var(--amber)] text-[var(--bg)] font-bold shadow-xs'
                  : 'bg-[var(--surface3)] text-[var(--text2)] hover:text-[var(--text)]'
              }`}
            >
              {styleConfigs[style].label}
            </button>
          ))}
        </div>

        {/* Card Preview Area */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 flex items-center justify-center bg-black/40">
          <div
            ref={cardRef}
            className={`w-full max-w-lg rounded-2xl p-6 sm:p-8 border shadow-2xl relative overflow-hidden transition-[transform,opacity] duration-300 ${currentTheme.bgClass} ${currentTheme.borderClass}`}
            style={{ fontFamily: currentTheme.fontFamily }}
          >
            {/* Giant decorative quotation mark */}
            <span
              className="absolute top-2 left-4 text-7xl sm:text-8xl font-serif pointer-events-none select-none font-bold"
              style={{ color: currentTheme.quoteMarkColor }}
            >
              “
            </span>

            {/* Quote Body */}
            <div className="relative z-10 pt-4 pb-6">
              <p className={`text-base sm:text-lg leading-relaxed italic ${currentTheme.textClass}`}>
                "{quoteText}"
              </p>
            </div>

            {/* Author & Book Details */}
            <div className="relative z-10 pt-4 border-t border-current/15 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className={`font-bold text-xs sm:text-sm truncate ${currentTheme.accentClass}`}>
                  {book.author || 'Unknown Author'}
                </p>
                <p className={`text-[11px] truncate opacity-80 ${currentTheme.textClass}`}>
                  {book.title}
                  {page && <span className="opacity-70 font-mono"> • p. {page}</span>}
                </p>
              </div>

              {/* Watermark / Brand */}
              <div className="flex-shrink-0 text-right">
                <span className={`text-[10px] font-mono tracking-widest uppercase opacity-60 ${currentTheme.textClass}`}>
                  Pustak Hub
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Actions Bar */}
        <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--surface)] flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-[11px] text-[var(--text3)]">
            Export as image card or copy quote text
          </span>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyText}
              className="px-3.5 py-1.5 rounded-xl bg-[var(--surface2)] text-[var(--text)] border border-[var(--border)] hover:bg-[var(--surface3)] font-medium transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Text'}</span>
            </button>

            <button
              onClick={handleDownloadCard}
              className="px-4 py-1.5 rounded-xl bg-[var(--amber)] text-[var(--bg)] font-bold hover:bg-[var(--amber-light)] transition-colors flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PNG Card</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
