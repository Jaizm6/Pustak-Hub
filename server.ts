import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import https from 'node:https';
import net from 'node:net';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const REMOTE_PROXY_TIMEOUT_MS = 15_000;
const REMOTE_PROXY_MAX_BYTES = 5 * 1024 * 1024;
const BLOCKED_PROXY_HEADERS = new Set([
  'host',
  'cookie',
  'connection',
  'content-length',
  'transfer-encoding',
  'upgrade',
]);

// NOTE: Shared APP_TOKEN (paired with client VITE_APP_TOKEN) only deters casual abuse,
// because any value embedded in a web or APK build can be extracted by inspecting the bundle.
const SHARED_APP_TOKEN = (process.env.APP_TOKEN || '').trim();
const ENABLE_STRICT_CSP = (process.env.ENABLE_STRICT_CSP || '').trim().toLowerCase() === 'true';

function buildAllowedOrigins(): Set<string> {
  const origins = new Set<string>(['capacitor://localhost', 'https://localhost']);
  const addRaw = (raw?: string) => {
    if (!raw) return;
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      try {
        origins.add(new URL(trimmed).origin);
      } catch {}
    }
  };
  addRaw(process.env.ALLOWED_WEB_ORIGINS);
  addRaw(process.env.APP_URL);
  return origins;
}

const ALLOWED_CORS_ORIGINS = buildAllowedOrigins();

function constantTimeTokenMatch(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function apiCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.get('Origin');
  if (origin) {
    res.setHeader('Vary', 'Origin');
    if (ALLOWED_CORS_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-App-Token');
      res.setHeader('Access-Control-Max-Age', '600');
    } else {
      if (req.method === 'OPTIONS') {
        res.status(403).json({ error: 'Origin not allowed.' });
        return;
      }
      // Same-origin / server-to-server requests have no Origin header; cross-origin disallowed ones are blocked.
      const host = req.get('Host');
      let sameHost = false;
      try {
        sameHost = Boolean(host && new URL(origin).host === host);
      } catch {}
      if (!sameHost) {
        res.status(403).json({ error: 'Origin not allowed.' });
        return;
      }
    }
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

function requireAppToken(req: Request, res: Response, next: NextFunction): void {
  if (!SHARED_APP_TOKEN) {
    next();
    return;
  }
  const provided = (req.get('X-App-Token') || '').trim();
  if (!provided || !constantTimeTokenMatch(provided, SHARED_APP_TOKEN)) {
    res.status(401).json({ error: 'Invalid or missing app token.' });
    return;
  }
  next();
}

function buildStrictCspDirectives(): Record<string, string[]> {
  const connectSrc = [
    "'self'",
    'https://www.googleapis.com',
    'https://accounts.google.com',
    'https://oauth2.googleapis.com',
    'https://content.dropboxapi.com',
    'https://api.dropboxapi.com',
    'https://openlibrary.org',
    'https://itunes.apple.com',
  ];
  const apiBase = (process.env.API_BASE_URL || process.env.VITE_API_BASE_URL || '').trim();
  if (apiBase) {
    try {
      const origin = new URL(apiBase).origin;
      if (origin.startsWith('https://') && !connectSrc.includes(origin)) {
        connectSrc.push(origin);
      }
    } catch {}
  }
  return {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", 'https://accounts.google.com'],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
    imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
    connectSrc,
    frameSrc: ['https://accounts.google.com'],
    frameAncestors: ["'none'"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
  };
}

function sanitizeLogText(text: string): string {
  return text
    .replace(/(syncKey=|token=|access_token=|key=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]');
}

function logServerError(context: string, err: unknown): void {
  const detail = err instanceof Error ? sanitizeLogText(err.message) : 'Unknown error';
  console.error(`${context}:`, detail);
}

process.on('unhandledRejection', (reason) => {
  logServerError('Unhandled Promise Rejection', reason);
});

// Input validation helpers
function str(v: unknown, max: number, required = false): string | null {
  if (v === undefined || v === null) {
    return required ? null : '';
  }
  if (typeof v !== 'string' || v.length > max) {
    return null;
  }
  const trimmed = v.trim();
  if (required && trimmed.length === 0) {
    return null;
  }
  return trimmed;
}

function arr(v: unknown, maxItems: number): unknown[] | null {
  if (!Array.isArray(v) || v.length > maxItems) {
    return null;
  }
  return v;
}

const app = express();
app.set('trust proxy', 1);
app.use(
  helmet({
    contentSecurityPolicy: ENABLE_STRICT_CSP ? { directives: buildStrictCspDirectives() } : false,
    frameguard: ENABLE_STRICT_CSP ? { action: 'deny' } : false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  })
);

const geminiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again later.' },
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: (req) => req.path === '/gemini' || req.path.startsWith('/gemini/'),
  message: { error: 'Too many requests. Please try again later.' },
});

app.use('/api/gemini', apiCorsMiddleware, geminiLimiter, requireAppToken);
app.use('/api/proxy', apiCorsMiddleware, apiLimiter, requireAppToken);
app.use('/api', apiLimiter);

const geminiJsonParser = express.json({ limit: '100kb' });
const largeJsonParser = express.json({ limit: '10mb' });

// Health check endpoint
app.get('/healthz', (_req, res) => {
  return res.status(200).json({ status: 'ok' });
});

// Initialize GenAI client if API key available
const getAiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

// API Endpoint: Perform quick AI action on a book (Summary, Themes, Characters, Recommendations, Review Assistant)
app.post('/api/gemini/action', geminiJsonParser, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid request body.' });
    }
    const { actionType, title, author, genre, notes } = req.body;
    const validActionType = str(actionType, 50);
    const validTitle = str(title, 300, true);
    const validAuthor = str(author, 300);
    const validGenre = str(genre, 300);
    const validNotes = str(notes, 3000);
    if (
      validActionType === null ||
      validTitle === null ||
      validAuthor === null ||
      validGenre === null ||
      validNotes === null
    ) {
      return res.status(400).json({ error: 'Invalid input fields.' });
    }

    const ai = getAiClient();
    if (!ai) {
      console.error('Gemini Action Error: GEMINI_API_KEY is not configured.');
      return res.status(500).json({ error: 'AI service is currently unavailable.' });
    }

    let prompt = '';
    switch (validActionType) {
      case 'summary':
        prompt = `Provide a concise, engaging 3-paragraph summary of "${validTitle}" by ${validAuthor || 'unknown author'}. Cover the premise, key narrative arcs, and major literary significance without revealing major ending spoilers.`;
        break;
      case 'themes':
        prompt = `Analyze the 5 most important underlying themes, motifs, or philosophical messages in "${validTitle}" by ${validAuthor || 'unknown author'}. Format cleanly with titles and short explanations.`;
        break;
      case 'characters':
        prompt = `List and describe the major characters in "${validTitle}" by ${validAuthor || 'unknown author'}. Include a 2-3 sentence description of their personality, role, and key arcs.`;
        break;
      case 'recommend':
        prompt = `Because I enjoyed "${validTitle}" by ${validAuthor || 'unknown author'} (${validGenre || 'fiction'}), recommend 5 similar books I should read next. Provide title, author, genre, and a 1-sentence reason why it aligns with this book.`;
        break;
      case 'explain':
        prompt = `Explain key concepts, literary techniques, historical context, or complex world-building elements present in "${validTitle}" by ${validAuthor || 'unknown author'} that a reader should know.`;
        break;
      case 'review':
        prompt = `Help me write a thoughtful personal reading review for "${validTitle}" by ${validAuthor || 'unknown author'}. Provide 5 reflection questions to ask myself, plus a template structure I can fill in with my notes: "${validNotes || 'No initial notes'}".`;
        break;
      default:
        prompt = `Provide insightful literary commentary on "${validTitle}" by ${validAuthor || 'unknown author'}.`;
    }

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        systemInstruction: 'You are an articulate, knowledgeable literary AI assistant for the Folio Book Manager application. Provide rich, clear, well-formatted markdown responses.',
      },
    });

    return res.json({ text: response.text });
  } catch (error: unknown) {
    logServerError('Gemini Action Error', error);
    return res.status(500).json({ error: 'Failed to process AI request.' });
  }
});

// API Endpoint: Chat about a book
app.post('/api/gemini/chat', geminiJsonParser, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid request body.' });
    }
    const { book, messages } = req.body;
    if (!book || typeof book !== 'object' || Array.isArray(book)) {
      return res.status(400).json({ error: 'Invalid book details.' });
    }

    const validTitle = str(book.title, 300, true);
    const validAuthor = str(book.author, 300);
    const validGenre = str(book.genre, 300);
    const pagesRead = book.pagesRead === undefined ? 0 : book.pagesRead;
    const totalPages = book.totalPages === undefined ? 0 : book.totalPages;
    if (
      validTitle === null ||
      validAuthor === null ||
      validGenre === null ||
      typeof pagesRead !== 'number' ||
      !Number.isFinite(pagesRead) ||
      pagesRead < 0 ||
      typeof totalPages !== 'number' ||
      !Number.isFinite(totalPages) ||
      totalPages < 0
    ) {
      return res.status(400).json({ error: 'Invalid book fields.' });
    }

    const validMessages = arr(messages, 30);
    if (!validMessages || validMessages.length === 0) {
      return res.status(400).json({ error: 'Invalid messages payload.' });
    }

    const formattedContents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
    for (const item of validMessages) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return res.status(400).json({ error: 'Invalid message item.' });
      }
      const { role, content } = item as { role?: unknown; content?: unknown };
      if (role !== 'user' && role !== 'model' && role !== 'assistant') {
        return res.status(400).json({ error: 'Invalid message role.' });
      }
      const normalizedRole: 'user' | 'model' = role === 'assistant' ? 'model' : role;
      const validContent = str(content, 4000, true);
      if (validContent === null) {
        return res.status(400).json({ error: 'Invalid message content.' });
      }
      formattedContents.push({
        role: normalizedRole,
        parts: [{ text: validContent }],
      });
    }

    const ai = getAiClient();
    if (!ai) {
      console.error('Gemini Chat Error: GEMINI_API_KEY is not configured.');
      return res.status(500).json({ error: 'AI service is currently unavailable.' });
    }

    const bookContext = `Book Title: "${validTitle}", Author: "${validAuthor || 'Unknown'}", Genre: "${validGenre || 'General'}", Pages Read: ${pagesRead}/${totalPages}.`;

    // Prepend context to last user message if present
    if (formattedContents.length > 0) {
      const last = formattedContents[formattedContents.length - 1];
      if (last.role === 'user') {
        last.parts[0].text = `[Context: ${bookContext}]\n\nUser Question: ${last.parts[0].text}`;
      }
    }

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: formattedContents,
      config: {
        systemInstruction: 'You are Folio AI, an expert bibliophile and literary assistant. Help the user discuss, analyze, understand, or review their books.',
      },
    });

    return res.json({ text: response.text });
  } catch (error: unknown) {
    logServerError('Gemini Chat Error', error);
    return res.status(500).json({ error: 'Chat request failed.' });
  }
});

// API Endpoint: Auto-fill book metadata from title/author
app.post('/api/gemini/autofill', geminiJsonParser, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid request body.' });
    }
    const { title, author } = req.body;
    const validTitle = str(title, 300, true);
    const validAuthor = str(author, 300);
    if (validTitle === null || validAuthor === null) {
      return res.status(400).json({ error: 'Invalid input fields.' });
    }

    const ai = getAiClient();
    if (!ai) {
      console.error('Gemini Autofill Error: GEMINI_API_KEY is not configured.');
      return res.status(500).json({ error: 'AI service is currently unavailable.' });
    }

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Search your knowledge for the real book titled "${validTitle}"${validAuthor ? ` by ${validAuthor}` : ''}. Return accurate metadata in strict JSON.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            author: { type: Type.STRING },
            genre: { type: Type.STRING },
            totalPages: { type: Type.INTEGER },
            synopsis: { type: Type.STRING },
            globalRating: { type: Type.NUMBER },
            ratingsCount: { type: Type.INTEGER },
            publishedYear: { type: Type.INTEGER },
          },
          required: ['title', 'author', 'genre', 'totalPages', 'synopsis'],
        },
      },
    });

    const data = JSON.parse(response.text || '{}');
    return res.json(data);
  } catch (error: unknown) {
    logServerError('Gemini Autofill Error', error);
    return res.status(500).json({ error: 'Autofill lookup failed.' });
  }
});

// API Endpoint: Rating Lookup
app.post('/api/gemini/lookup-rating', geminiJsonParser, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid request body.' });
    }
    const { title, author } = req.body;
    const validTitle = str(title, 300, true);
    const validAuthor = str(author, 300);
    if (validTitle === null || validAuthor === null) {
      return res.status(400).json({ error: 'Invalid input fields.' });
    }

    const ai = getAiClient();
    if (!ai) {
      console.error('Rating Lookup Error: GEMINI_API_KEY is not configured.');
      return res.status(500).json({ error: 'AI service is currently unavailable.' });
    }

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `What is the approximate average reader rating (out of 5) of the book "${validTitle}"${validAuthor ? ' by ' + validAuthor : ''} on Goodreads, and roughly how many ratings does it have? Return strict JSON.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            rating: { type: Type.NUMBER },
            count: { type: Type.INTEGER },
            source: { type: Type.STRING },
          },
          required: ['rating', 'count', 'source'],
        },
      },
    });

    const data = JSON.parse(response.text || '{}');
    return res.json(data);
  } catch (error: unknown) {
    logServerError('Rating Lookup Error', error);
    return res.status(500).json({ error: 'Rating lookup failed.' });
  }
});

// API Endpoint: Explain selected quote/excerpt
app.post('/api/gemini/explain-quote', geminiJsonParser, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid request body.' });
    }
    const { quote, bookTitle, author } = req.body;
    const validQuote = str(quote, 3000, true);
    const validBookTitle = str(bookTitle, 300, true);
    const validAuthor = str(author, 300);
    if (validQuote === null || validBookTitle === null || validAuthor === null) {
      return res.status(400).json({ error: 'Invalid input fields.' });
    }

    const ai = getAiClient();
    if (!ai) {
      console.error('Explain Quote Error: GEMINI_API_KEY is not configured.');
      return res.status(500).json({ error: 'AI service is currently unavailable.' });
    }

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Examine this quote from "${validBookTitle}" by ${validAuthor || 'Unknown'}:\n\n"${validQuote}"\n\nExplain its deeper meaning, literary devices (if any), significance in the work, and why readers resonate with it. Keep it concise (2-3 paragraphs).`,
    });

    return res.json({ text: response.text });
  } catch (error: unknown) {
    logServerError('Explain Quote Error', error);
    return res.status(500).json({ error: 'Quote explanation failed.' });
  }
});

// Note: legacy /api/sync/push and /api/sync/pull routes were removed (replaced by client-side E2EE Drive/cloud sync).

// Strict IP range checks on RESOLVED addresses only (IPv4 & IPv6 reserved/special-purpose ranges)
function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    value = ((value << 8) | num) >>> 0;
  }
  return value;
}

const RESERVED_IPV4_CIDRS: Array<[number, number]> = [
  [0x00000000, 8],  // 0.0.0.0/8 (This network)
  [0x0a000000, 8],  // 10.0.0.0/8 (Private)
  [0x64400000, 10], // 100.64.0.0/10 (CGNAT / Shared)
  [0x7f000000, 8],  // 127.0.0.0/8 (Loopback)
  [0xa9fe0000, 16], // 169.254.0.0/16 (Link-local / Cloud metadata)
  [0xac100000, 12], // 172.16.0.0/12 (Private)
  [0xc0000000, 24], // 192.0.0.0/24 (IETF Protocol Assignments)
  [0xc0000200, 24], // 192.0.2.0/24 (TEST-NET-1)
  [0xc0586300, 24], // 192.88.99.0/24 (6to4 Relay Anycast)
  [0xc0a80000, 16], // 192.168.0.0/16 (Private)
  [0xc6120000, 15], // 198.18.0.0/15 (Benchmarking)
  [0xc6336400, 24], // 198.51.100.0/24 (TEST-NET-2)
  [0xcb007100, 24], // 203.0.113.0/24 (TEST-NET-3)
  [0xe0000000, 4],  // 224.0.0.0/4 (Multicast)
  [0xf0000000, 4],  // 240.0.0.0/4 (Reserved & 255.255.255.255 Broadcast)
];

function isReservedIpv4Uint32(ipNum: number): boolean {
  for (const [base, prefixLen] of RESERVED_IPV4_CIDRS) {
    const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
    if ((ipNum & mask) === (base & mask)) {
      return true;
    }
  }
  return false;
}

function ipv6ToBigInt(ip: string): bigint | null {
  const withoutZone = ip.split('%')[0].toLowerCase();
  let normalized = withoutZone;

  const lastColon = normalized.lastIndexOf(':');
  if (lastColon !== -1 && normalized.slice(lastColon + 1).includes('.')) {
    const ipv4Part = ipv4ToUint32(normalized.slice(lastColon + 1));
    if (ipv4Part === null) return null;
    const hi = ((ipv4Part >>> 16) & 0xffff).toString(16);
    const lo = (ipv4Part & 0xffff).toString(16);
    normalized = `${normalized.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const doubleColonParts = normalized.split('::');
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
  const right = doubleColonParts.length === 2 && doubleColonParts[1] ? doubleColonParts[1].split(':') : [];

  let groups: string[];
  if (doubleColonParts.length === 2) {
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...new Array<string>(missing).fill('0'), ...right];
  } else {
    if (left.length !== 8) return null;
    groups = left;
  }

  let acc = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    acc = (acc << 16n) | BigInt(parseInt(g, 16));
  }
  return acc;
}

const RESERVED_IPV6_CIDRS: Array<[bigint, number]> = [
  [0x0000_0000_0000_0000_0000_0000_0000_0000n, 128], // ::/128 (Unspecified)
  [0x0000_0000_0000_0000_0000_0000_0000_0001n, 128], // ::1/128 (Loopback)
  [0x0000_0000_0000_0000_0000_ffff_0000_0000n, 96],  // ::ffff:0:0/96 (IPv4-mapped)
  [0x0000_0000_0000_0000_ffff_0000_0000_0000n, 96],  // ::ffff:0:0:0/96 (IPv4-translated)
  [0x0064_ff9b_0000_0000_0000_0000_0000_0000n, 96],  // 64:ff9b::/96 (NAT64)
  [0x0064_ff9b_0001_0000_0000_0000_0000_0000n, 48],  // 64:ff9b:1::/48 (Local-use NAT64)
  [0x0100_0000_0000_0000_0000_0000_0000_0000n, 64],  // 100::/64 (Discard-only)
  [0x2001_0000_0000_0000_0000_0000_0000_0000n, 23],  // 2001::/23 (IETF Protocol Assignments / Teredo / Benchmarking / ORCHID)
  [0x2001_0db8_0000_0000_0000_0000_0000_0000n, 32],  // 2001:db8::/32 (Documentation)
  [0x2002_0000_0000_0000_0000_0000_0000_0000n, 16],  // 2002::/16 (6to4)
  [0xfc00_0000_0000_0000_0000_0000_0000_0000n, 7],   // fc00::/7 (Unique-Local)
  [0xfe80_0000_0000_0000_0000_0000_0000_0000n, 10],  // fe80::/10 (Link-Local)
  [0xfec0_0000_0000_0000_0000_0000_0000_0000n, 10],  // fec0::/10 (Deprecated Site-Local)
  [0xff00_0000_0000_0000_0000_0000_0000_0000n, 8],   // ff00::/8 (Multicast)
];

function isReservedIp(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) {
    const ipNum = ipv4ToUint32(address);
    return ipNum === null ? true : isReservedIpv4Uint32(ipNum);
  }
  if (family === 6) {
    const ipVal = ipv6ToBigInt(address);
    if (ipVal === null) return true;
    for (const [base, prefixLen] of RESERVED_IPV6_CIDRS) {
      const shift = BigInt(128 - prefixLen);
      if ((ipVal >> shift) === (base >> shift)) {
        return true;
      }
    }
    return false;
  }
  return true;
}

type RemoteProxyErrorCode =
  | 'INVALID_URL'
  | 'HTTPS_REQUIRED'
  | 'DNS_FAILED'
  | 'BLOCKED_ADDRESS'
  | 'REDIRECT_BLOCKED'
  | 'RESPONSE_TOO_LARGE'
  | 'TIMEOUT'
  | 'UPSTREAM_FAILED';

const REMOTE_PROXY_ERROR_RESPONSES: Record<RemoteProxyErrorCode, { status: number; message: string }> = {
  INVALID_URL: { status: 400, message: 'Invalid target URL.' },
  HTTPS_REQUIRED: { status: 400, message: 'Only HTTPS endpoints are allowed.' },
  DNS_FAILED: { status: 400, message: 'Unable to resolve remote host.' },
  BLOCKED_ADDRESS: { status: 400, message: 'Target address is blocked for security.' },
  REDIRECT_BLOCKED: { status: 400, message: 'Remote HTTP redirects are blocked for security.' },
  RESPONSE_TOO_LARGE: { status: 413, message: 'Remote response exceeds the 5MB size limit.' },
  TIMEOUT: { status: 504, message: 'Remote storage request timed out.' },
  UPSTREAM_FAILED: { status: 502, message: 'Remote storage request failed.' },
};

class RemoteProxyError extends Error {
  readonly code: RemoteProxyErrorCode;
  constructor(code: RemoteProxyErrorCode) {
    super(code);
    this.code = code;
  }
}

async function resolvePublicRemoteTarget(rawUrl: string): Promise<{
  url: URL;
  hostname: string;
  address: string;
  family: 4 | 6;
}> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new RemoteProxyError('INVALID_URL');
  }
  if (parsed.protocol !== 'https:') {
    throw new RemoteProxyError('HTTPS_REQUIRED');
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new RemoteProxyError('INVALID_URL');
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new RemoteProxyError('DNS_FAILED');
  }
  if (!resolved || resolved.length === 0) {
    throw new RemoteProxyError('DNS_FAILED');
  }

  for (const addr of resolved) {
    if (isReservedIp(addr.address)) {
      throw new RemoteProxyError('BLOCKED_ADDRESS');
    }
  }

  const chosen = resolved[0];
  return {
    url: parsed,
    hostname,
    address: chosen.address,
    family: chosen.family === 6 ? 6 : 4,
  };
}

function sendPinnedHttpsRequest(params: {
  url: URL;
  hostname: string;
  address: string;
  family: 4 | 6;
  method: string;
  headers: Record<string, string>;
  body?: string;
}): Promise<{ ok: boolean; status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      fn();
    };

    const timeoutId = setTimeout(() => {
      controller.abort();
      done(() => reject(new RemoteProxyError('TIMEOUT')));
    }, REMOTE_PROXY_TIMEOUT_MS);

    const requestOptions: https.RequestOptions = {
      protocol: 'https:',
      hostname: params.hostname,
      port: params.url.port ? Number(params.url.port) : 443,
      path: `${params.url.pathname}${params.url.search}`,
      method: params.method,
      headers: params.headers,
      signal: controller.signal,
      servername: net.isIP(params.hostname) ? undefined : params.hostname,
      rejectUnauthorized: true,
      lookup: (_host, options, callback) => {
        if (options && (options as { all?: boolean }).all) {
          (
            callback as unknown as (
              err: NodeJS.ErrnoException | null,
              addresses: Array<{ address: string; family: number }>
            ) => void
          )(null, [{ address: params.address, family: params.family }]);
          return;
        }
        callback(null, params.address, params.family);
      },
    };

    const upstreamReq = https.request(requestOptions, (upstreamRes) => {
      const statusCode = upstreamRes.statusCode ?? 502;

      if (statusCode >= 300 && statusCode < 400) {
        upstreamRes.destroy();
        upstreamReq.destroy();
        done(() => reject(new RemoteProxyError('REDIRECT_BLOCKED')));
        return;
      }

      const contentLengthHeader = upstreamRes.headers['content-length'];
      if (contentLengthHeader) {
        const declaredBytes = Number(contentLengthHeader);
        if (Number.isFinite(declaredBytes) && declaredBytes > REMOTE_PROXY_MAX_BYTES) {
          upstreamRes.destroy();
          upstreamReq.destroy();
          done(() => reject(new RemoteProxyError('RESPONSE_TOO_LARGE')));
          return;
        }
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;

      upstreamRes.on('data', (chunk: Buffer | string) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.length;
        if (totalBytes > REMOTE_PROXY_MAX_BYTES) {
          upstreamRes.destroy();
          upstreamReq.destroy();
          done(() => reject(new RemoteProxyError('RESPONSE_TOO_LARGE')));
          return;
        }
        chunks.push(buf);
      });

      upstreamRes.on('end', () => {
        const text = Buffer.concat(chunks, totalBytes).toString('utf8');
        done(() =>
          resolve({
            ok: statusCode >= 200 && statusCode < 300,
            status: statusCode,
            text,
          })
        );
      });

      upstreamRes.on('error', (err) => {
        logServerError('Remote Storage Upstream Response Error', err);
        done(() => reject(new RemoteProxyError(controller.signal.aborted ? 'TIMEOUT' : 'UPSTREAM_FAILED')));
      });
    });

    upstreamReq.on('error', (err) => {
      if (controller.signal.aborted) {
        done(() => reject(new RemoteProxyError('TIMEOUT')));
        return;
      }
      logServerError('Remote Storage Upstream Request Error', err);
      done(() => reject(new RemoteProxyError('UPSTREAM_FAILED')));
    });

    if (params.body !== undefined) {
      upstreamReq.write(params.body);
    }
    upstreamReq.end();
  });
}

// Proxy for WebDAV / Nextcloud & S3-compatible requests (SSRF-guarded)
app.post('/api/proxy/remote-storage', largeJsonParser, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid request body.' });
    }
    const { url, method = 'GET', headers = {}, body } = req.body;
    if (typeof url !== 'string') {
      return res.status(400).json({ error: 'Target URL is required.' });
    }
    if (body !== undefined && body !== null && typeof body !== 'string') {
      return res.status(400).json({ error: 'Invalid request body.' });
    }
    const allowedMethods = ['GET', 'PUT', 'POST', 'DELETE', 'HEAD', 'MKCOL', 'PROPFIND'];
    const upperMethod = String(method).toUpperCase();
    if (!allowedMethods.includes(upperMethod)) {
      return res.status(400).json({ error: 'HTTP method not allowed.' });
    }

    const target = await resolvePublicRemoteTarget(url);
    const safeHeaders: Record<string, string> = {};
    if (headers && typeof headers === 'object' && !Array.isArray(headers)) {
      Object.entries(headers).forEach(([k, v]) => {
        const lowerKey = k.toLowerCase();
        if (
          typeof v === 'string' &&
          /^[a-zA-Z0-9-]+$/.test(k) &&
          !BLOCKED_PROXY_HEADERS.has(lowerKey) &&
          !/[\r\n]/.test(v)
        ) {
          safeHeaders[k] = v;
        }
      });
    }

    const upstream = await sendPinnedHttpsRequest({
      url: target.url,
      hostname: target.hostname,
      address: target.address,
      family: target.family,
      method: upperMethod,
      headers: safeHeaders,
      body: upperMethod === 'GET' || upperMethod === 'HEAD' || body == null ? undefined : body,
    });

    return res.status(upstream.status).json({
      ok: upstream.ok,
      status: upstream.status,
      text: upstream.text,
    });
  } catch (err: unknown) {
    if (err instanceof RemoteProxyError) {
      const mapped = REMOTE_PROXY_ERROR_RESPONSES[err.code];
      return res.status(mapped.status).json({ error: mapped.message });
    }
    logServerError('Remote Storage Proxy Error', err);
    return res.status(500).json({ error: 'Remote storage request failed.' });
  }
});

// Strict allowlisted proxy for Open Library & Google Books public APIs and covers only
const BOOK_PROXY_TIMEOUT_MS = 8_000;
const BOOK_API_MAX_BYTES = 1 * 1024 * 1024;
const BOOK_COVER_MAX_BYTES = 3 * 1024 * 1024;
const BOOK_PROXY_USER_AGENT = 'PustakHub/1.0 (Personal Library Metadata Lookup)';
const ALLOWED_RASTER_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function isAllowlistedBookApiUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.port && parsed.port !== '443') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'www.googleapis.com') {
      return parsed.pathname.startsWith('/books/v1/') ? parsed : null;
    }
    if (host === 'openlibrary.org') {
      const p = parsed.pathname;
      if (
        p === '/search.json' ||
        p === '/api/books' ||
        p.startsWith('/isbn/') ||
        p.startsWith('/works/') ||
        p.startsWith('/books/')
      ) {
        return parsed;
      }
      return null;
    }
    return null;
  } catch {
    return null;
  }
}

function isAllowlistedBookCoverUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.port && parsed.port !== '443') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'covers.openlibrary.org') {
      return parsed.pathname.startsWith('/b/') ? parsed : null;
    }
    if (host === 'books.google.com') {
      return parsed.pathname === '/books/content' || parsed.pathname === '/books/publisher/content'
        ? parsed
        : null;
    }
    return null;
  } catch {
    return null;
  }
}

function fetchPinnedBookAsset(params: {
  url: URL;
  address: string;
  family: 4 | 6;
  maxBytes: number;
  accept: string;
}): Promise<{
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}> {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      fn();
    };

    const timeoutId = setTimeout(() => {
      controller.abort();
      done(() => reject(new RemoteProxyError('TIMEOUT')));
    }, BOOK_PROXY_TIMEOUT_MS);

    const req = https.request(
      {
        protocol: 'https:',
        hostname: params.url.hostname,
        port: 443,
        path: `${params.url.pathname}${params.url.search}`,
        method: 'GET',
        headers: {
          Accept: params.accept,
          'User-Agent': BOOK_PROXY_USER_AGENT,
        },
        signal: controller.signal,
        servername: net.isIP(params.url.hostname) ? undefined : params.url.hostname,
        rejectUnauthorized: true,
        lookup: (_host, options, callback) => {
          if (options && (options as { all?: boolean }).all) {
            (
              callback as unknown as (
                err: NodeJS.ErrnoException | null,
                addresses: Array<{ address: string; family: number }>
              ) => void
            )(null, [{ address: params.address, family: params.family }]);
            return;
          }
          callback(null, params.address, params.family);
        },
      },
      (upstreamRes) => {
        const statusCode = upstreamRes.statusCode ?? 502;
        if (statusCode >= 300 && statusCode < 400) {
          upstreamRes.destroy();
          done(() =>
            resolve({
              status: statusCode,
              headers: upstreamRes.headers,
              body: Buffer.alloc(0),
            })
          );
          return;
        }

        const contentLengthHeader = upstreamRes.headers['content-length'];
        if (contentLengthHeader) {
          const declaredBytes = Number(contentLengthHeader);
          if (Number.isFinite(declaredBytes) && declaredBytes > params.maxBytes) {
            upstreamRes.destroy();
            req.destroy();
            done(() => reject(new RemoteProxyError('RESPONSE_TOO_LARGE')));
            return;
          }
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        upstreamRes.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.length;
          if (totalBytes > params.maxBytes) {
            upstreamRes.destroy();
            req.destroy();
            done(() => reject(new RemoteProxyError('RESPONSE_TOO_LARGE')));
            return;
          }
          chunks.push(buf);
        });

        upstreamRes.on('end', () => {
          done(() =>
            resolve({
              status: statusCode,
              headers: upstreamRes.headers,
              body: Buffer.concat(chunks, totalBytes),
            })
          );
        });

        upstreamRes.on('error', () => {
          done(() => reject(new RemoteProxyError(controller.signal.aborted ? 'TIMEOUT' : 'UPSTREAM_FAILED')));
        });
      }
    );

    req.on('error', () => {
      done(() => reject(new RemoteProxyError(controller.signal.aborted ? 'TIMEOUT' : 'UPSTREAM_FAILED')));
    });

    req.end();
  });
}

async function fetchAllowlistedWithValidatedRedirects(
  rawUrl: string,
  allowlistCheck: (candidate: string) => URL | null,
  maxBytes: number,
  accept: string
): Promise<{ status: number; contentType: string; body: Buffer }> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= 2; hop += 1) {
    const allowed = allowlistCheck(currentUrl);
    if (!allowed) {
      throw new RemoteProxyError(hop === 0 ? 'BLOCKED_ADDRESS' : 'REDIRECT_BLOCKED');
    }
    const resolved = await resolvePublicRemoteTarget(allowed.toString());
    const res = await fetchPinnedBookAsset({
      url: resolved.url,
      address: resolved.address,
      family: resolved.family,
      maxBytes,
      accept,
    });
    if (res.status >= 300 && res.status < 400) {
      const locationHeader = res.headers['location'];
      const nextLoc = Array.isArray(locationHeader) ? locationHeader[0] : locationHeader;
      if (!nextLoc || hop === 2) {
        throw new RemoteProxyError('REDIRECT_BLOCKED');
      }
      currentUrl = new URL(nextLoc, allowed).toString();
      continue;
    }
    const rawCt = res.headers['content-type'];
    const ct = (Array.isArray(rawCt) ? rawCt[0] : rawCt || '').split(';')[0].trim().toLowerCase();
    return { status: res.status, contentType: ct, body: res.body };
  }
  throw new RemoteProxyError('REDIRECT_BLOCKED');
}

app.post('/api/proxy/book-api', geminiJsonParser, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid request body.' });
    }
    const url = str(req.body.url, 1200, true);
    if (!url) {
      return res.status(400).json({ error: 'Valid HTTPS URL is required.' });
    }
    if (!isAllowlistedBookApiUrl(url)) {
      return res.status(403).json({
        error: 'Only Open Library and Google Books HTTPS endpoints are allowed.',
      });
    }

    const upstream = await fetchAllowlistedWithValidatedRedirects(
      url,
      isAllowlistedBookApiUrl,
      BOOK_API_MAX_BYTES,
      'application/json'
    );

    if (upstream.status === 429) {
      return res.status(429).json({ error: 'Book catalog rate limit reached. Try again shortly.' });
    }
    if (upstream.status < 200 || upstream.status >= 300) {
      return res.status(502).json({ error: 'Book catalog lookup failed.' });
    }
    if (
      upstream.contentType &&
      !upstream.contentType.includes('json') &&
      !upstream.contentType.includes('javascript')
    ) {
      return res.status(502).json({ error: 'Unexpected non-JSON response from book catalog.' });
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(upstream.body.toString('utf8'));
    } catch {
      return res.status(502).json({ error: 'Invalid JSON returned by book catalog.' });
    }
    return res.status(200).json({ ok: true, data: parsedJson });
  } catch (err: unknown) {
    if (err instanceof RemoteProxyError) {
      const mapped = REMOTE_PROXY_ERROR_RESPONSES[err.code];
      return res.status(mapped.status).json({ error: mapped.message });
    }
    logServerError('Book API Proxy Error', err);
    return res.status(500).json({ error: 'Book lookup proxy failed.' });
  }
});

app.post('/api/proxy/book-cover', geminiJsonParser, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid request body.' });
    }
    const url = str(req.body.url, 1200, true);
    if (!url) {
      return res.status(400).json({ error: 'Valid HTTPS cover URL is required.' });
    }
    if (!isAllowlistedBookCoverUrl(url)) {
      return res.status(403).json({
        error: 'Only Open Library and Google Books cover URLs can be proxied.',
      });
    }

    const upstream = await fetchAllowlistedWithValidatedRedirects(
      url,
      isAllowlistedBookCoverUrl,
      BOOK_COVER_MAX_BYTES,
      'image/*'
    );

    if (upstream.status < 200 || upstream.status >= 300) {
      return res.status(502).json({ error: 'Cover image unavailable.' });
    }
    if (!ALLOWED_RASTER_IMAGE_TYPES.has(upstream.contentType) || upstream.body.length < 100) {
      return res.status(502).json({ error: 'Invalid cover image response.' });
    }

    const normalizedMime = upstream.contentType === 'image/jpg' ? 'image/jpeg' : upstream.contentType;
    return res.status(200).json({
      ok: true,
      contentType: normalizedMime,
      dataUrl: `data:${normalizedMime};base64,${upstream.body.toString('base64')}`,
    });
  } catch (err: unknown) {
    if (err instanceof RemoteProxyError) {
      const mapped = REMOTE_PROXY_ERROR_RESPONSES[err.code];
      return res.status(mapped.status).json({ error: mapped.message });
    }
    logServerError('Book Cover Proxy Error', err);
    return res.status(500).json({ error: 'Cover proxy failed.' });
  }
});

// Vite server middleware setup in dev mode or static serve in production
async function startServer() {
  const PORT = Number(process.env.PORT || 3000);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const type =
      typeof err === 'object' && err !== null && 'type' in err
        ? (err as { type?: unknown }).type
        : undefined;

    logServerError('Unhandled Express Error', err);

    if (res.headersSent) {
      return;
    }
    if (type === 'entity.too.large' || status === 413) {
      return res.status(413).json({ error: 'Request payload is too large.' });
    }
    if (type === 'entity.parse.failed' || (err instanceof SyntaxError && status === 400)) {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      error: status >= 400 && status < 500 ? 'Invalid request.' : 'Internal server error.',
    });
  });

  if (!SHARED_APP_TOKEN) {
    console.info('Notice: APP_TOKEN is not set; X-App-Token enforcement is inactive.');
  }
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Pustak Hub Server running on port ${PORT}`);
  });
}

startServer();
