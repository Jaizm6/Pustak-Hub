import { Marked, type TokenizerAndRendererExtension } from 'marked';
import createDOMPurify from 'dompurify';
import type { Book } from '../types/book';

const ALLOWED_TAGS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'hr',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'strong',
  'em',
  'del',
  's',
  'a',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'span',
  'div',
  'input',
];

const ALLOWED_ATTR = [
  'href',
  'target',
  'rel',
  'class',
  'title',
  'data-wikilink',
  'data-wikilink-resolved',
  'data-note-tag',
  'role',
  'tabindex',
  'type',
  'checked',
  'disabled',
  'align',
];

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSafeHttpUrl(rawHref: string): boolean {
  const trimmed = (rawHref || '').trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

type PurifyLike = {
  sanitize: (dirty: string, cfg?: Record<string, unknown>) => string;
  addHook?: (hookName: string, cb: (node: Element) => void) => void;
};

let cachedPurifier: PurifyLike | null = null;

function getBrowserPurifier(): PurifyLike | null {
  if (cachedPurifier) return cachedPurifier;
  const candidate = createDOMPurify as unknown as PurifyLike & ((w: Window) => PurifyLike);
  let instance: PurifyLike | null = null;
  if (typeof candidate?.sanitize === 'function') {
    instance = candidate;
  } else if (typeof window !== 'undefined' && typeof candidate === 'function') {
    instance = candidate(window);
  }
  if (instance && typeof instance.addHook === 'function') {
    instance.addHook('afterSanitizeAttributes', (node: Element) => {
      if (node.tagName === 'A') {
        const href = node.getAttribute('href') || '';
        if (!isSafeHttpUrl(href)) {
          node.removeAttribute('href');
          node.removeAttribute('target');
          node.removeAttribute('rel');
        } else {
          node.setAttribute('href', href.trim());
          node.setAttribute('target', '_blank');
          node.setAttribute('rel', 'noopener noreferrer');
        }
      }
      if (node.tagName === 'INPUT') {
        const type = (node.getAttribute('type') || '').toLowerCase();
        if (type !== 'checkbox') {
          node.remove();
        } else {
          node.setAttribute('disabled', '');
        }
      }
    });
  }
  cachedPurifier = instance;
  return instance;
}

/**
 * Defense-in-depth fallback used when running in headless SSR/Node without a DOM Window
 * (or alongside DOMPurify): strips forbidden HTML tags, event handlers, and non-http(s) hrefs.
 */
export function sanitizeHtmlHeadless(html: string): string {
  let out = html
    // Remove dangerous tag blocks completely
    .replace(/<\s*(script|style|iframe|object|embed|svg|math|form|textarea|select|button)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|svg|math|form|textarea|select|button|img|meta|link|base)\b[^>]*\/?>/gi, '');

  // Strip inline event handlers and style attributes
  out = out.replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  out = out.replace(/\s+style\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Enforce http/https only on <a href=...>
  out = out.replace(/<a\b([^>]*)>/gi, (_full, attrs: string) => {
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawHref = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : '';
    if (!isSafeHttpUrl(rawHref)) {
      const cleaned = attrs
        .replace(/\bhref\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/\btarget\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/\brel\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
      return `<a${cleaned}>`;
    }
    let cleaned = attrs
      .replace(/\btarget\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\brel\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    if (!cleaned.endsWith(' ')) cleaned += ' ';
    return `<a${cleaned}target="_blank" rel="noopener noreferrer">`;
  });

  // Only keep disabled checkboxes for <input>
  out = out.replace(/<input\b([^>]*)>/gi, (_full, attrs: string) => {
    if (!/\btype\s*=\s*["']?checkbox["']?/i.test(attrs)) {
      return '';
    }
    const checked = /\bchecked\b/i.test(attrs) ? ' checked=""' : '';
    return `<input type="checkbox" disabled=""${checked}>`;
  });

  return out;
}

export interface MarkdownRenderOptions {
  resolveBook?: (target: string) => Book | null;
}

let activeResolver: ((target: string) => Book | null) | undefined;

const wikilinkExtension: TokenizerAndRendererExtension = {
  name: 'wikilink',
  level: 'inline',
  start(src: string) {
    const idx = src.indexOf('[[');
    return idx >= 0 ? idx : undefined;
  },
  tokenizer(src: string) {
    const match = /^\[\[([^[\]\n]{1,160})\]\]/.exec(src);
    if (!match) return undefined;
    const inner = match[1].trim();
    if (!inner) return undefined;
    const pipeIdx = inner.indexOf('|');
    const target = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
    const label = (pipeIdx >= 0 ? inner.slice(pipeIdx + 1) : inner).trim() || target;
    if (!target) return undefined;
    return {
      type: 'wikilink',
      raw: match[0],
      target,
      label,
    };
  },
  renderer(token) {
    const t = token as unknown as { target: string; label: string };
    const resolved = activeResolver ? activeResolver(t.target) : null;
    const cls = resolved
      ? 'pustak-wikilink pustak-wikilink-resolved'
      : 'pustak-wikilink pustak-wikilink-unresolved';
    const title = resolved
      ? `Open ${resolved.title}`
      : `"${t.target}" is not in your library yet`;
    return `<span class="${cls}" role="button" tabindex="0" data-wikilink="${escapeHtml(
      t.target
    )}" data-wikilink-resolved="${resolved ? 'true' : 'false'}" title="${escapeHtml(
      title
    )}">${escapeHtml(t.label)}</span>`;
  },
};

const hashtagExtension: TokenizerAndRendererExtension = {
  name: 'hashtag',
  level: 'inline',
  start(src: string) {
    const m = /(?:^|[\s(\[{,;:])(#[a-zA-Z][a-zA-Z0-9_-]{0,48}\b)/.exec(src);
    if (!m) return undefined;
    return m.index + m[0].indexOf('#');
  },
  tokenizer(src: string) {
    const match = /^#([a-zA-Z][a-zA-Z0-9_-]{0,48})\b/.exec(src);
    if (!match) return undefined;
    return {
      type: 'hashtag',
      raw: match[0],
      tag: match[1],
    };
  },
  renderer(token) {
    const t = token as unknown as { tag: string };
    const normalized = t.tag.toLowerCase();
    return `<span class="pustak-tag" role="button" tabindex="0" data-note-tag="${escapeHtml(
      normalized
    )}">#${escapeHtml(t.tag)}</span>`;
  },
};

const markedInstance = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    // Strip/disable raw HTML injection in markdown source
    html() {
      return '';
    },
  },
});

markedInstance.use({
  extensions: [wikilinkExtension, hashtagExtension],
});

export function renderMarkdownToSafeHtml(
  markdown: string,
  options?: MarkdownRenderOptions
): string {
  const source = typeof markdown === 'string' ? markdown : '';
  if (!source.trim()) return '';

  activeResolver = options?.resolveBook;
  let parsedHtml = '';
  try {
    parsedHtml = markedInstance.parse(source, { async: false }) as string;
  } finally {
    activeResolver = undefined;
  }

  const purifier = getBrowserPurifier();
  if (purifier) {
    return purifier.sanitize(parsedHtml, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOW_DATA_ATTR: false,
      ALLOWED_URI_REGEXP: /^https?:\/\//i,
      FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'img'],
      FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick', 'onmouseover'],
    });
  }

  return sanitizeHtmlHeadless(parsedHtml);
}
