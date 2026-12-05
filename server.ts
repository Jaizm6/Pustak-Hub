import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '10mb' }));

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
app.post('/api/gemini/action', async (req, res) => {
  try {
    const { actionType, title, author, genre, notes } = req.body;
    const ai = getAiClient();
    if (!ai) {
      return res.status(500).json({ error: 'GEMINI_API_KEY environment variable is not set.' });
    }

    let prompt = '';
    switch (actionType) {
      case 'summary':
        prompt = `Provide a concise, engaging 3-paragraph summary of "${title}" by ${author || 'unknown author'}. Cover the premise, key narrative arcs, and major literary significance without revealing major ending spoilers.`;
        break;
      case 'themes':
        prompt = `Analyze the 5 most important underlying themes, motifs, or philosophical messages in "${title}" by ${author || 'unknown author'}. Format cleanly with titles and short explanations.`;
        break;
      case 'characters':
        prompt = `List and describe the major characters in "${title}" by ${author || 'unknown author'}. Include a 2-3 sentence description of their personality, role, and key arcs.`;
        break;
      case 'recommend':
        prompt = `Because I enjoyed "${title}" by ${author || 'unknown author'} (${genre || 'fiction'}), recommend 5 similar books I should read next. Provide title, author, genre, and a 1-sentence reason why it aligns with this book.`;
        break;
      case 'explain':
        prompt = `Explain key concepts, literary techniques, historical context, or complex world-building elements present in "${title}" by ${author || 'unknown author'} that a reader should know.`;
        break;
      case 'review':
        prompt = `Help me write a thoughtful personal reading review for "${title}" by ${author || 'unknown author'}. Provide 5 reflection questions to ask myself, plus a template structure I can fill in with my notes: "${notes || 'No initial notes'}".`;
        break;
      default:
        prompt = `Provide insightful literary commentary on "${title}" by ${author || 'unknown author'}.`;
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        systemInstruction: 'You are an articulate, knowledgeable literary AI assistant for the Folio Book Manager application. Provide rich, clear, well-formatted markdown responses.',
      },
    });

    return res.json({ text: response.text });
  } catch (error: any) {
    console.error('Gemini Action Error:', error);
    return res.status(500).json({ error: error.message || 'Failed to process AI request' });
  }
});

// API Endpoint: Chat about a book
app.post('/api/gemini/chat', async (req, res) => {
  try {
    const { book, messages } = req.body;
    const ai = getAiClient();
    if (!ai) {
      return res.status(500).json({ error: 'GEMINI_API_KEY environment variable is not set.' });
    }

    const bookContext = `Book Title: "${book.title}", Author: "${book.author || 'Unknown'}", Genre: "${book.genre || 'General'}", Pages Read: ${book.pagesRead}/${book.totalPages}.`;
    const formattedContents = messages.map((m: { role: string; content: string }) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.content }],
    }));

    // Prepend context to last user message if present
    if (formattedContents.length > 0) {
      const last = formattedContents[formattedContents.length - 1];
      if (last.role === 'user') {
        last.parts[0].text = `[Context: ${bookContext}]\n\nUser Question: ${last.parts[0].text}`;
      }
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: formattedContents,
      config: {
        systemInstruction: 'You are Folio AI, an expert bibliophile and literary assistant. Help the user discuss, analyze, understand, or review their books.',
      },
    });

    return res.json({ text: response.text });
  } catch (error: any) {
    console.error('Gemini Chat Error:', error);
    return res.status(500).json({ error: error.message || 'Chat request failed' });
  }
});

// API Endpoint: Auto-fill book metadata from title/author
app.post('/api/gemini/autofill', async (req, res) => {
  try {
    const { title, author } = req.body;
    const ai = getAiClient();
    if (!ai) {
      return res.status(500).json({ error: 'GEMINI_API_KEY environment variable is not set.' });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: `Search your knowledge for the real book titled "${title}"${author ? ` by ${author}` : ''}. Return accurate metadata in strict JSON.`,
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
  } catch (error: any) {
    console.error('Gemini Autofill Error:', error);
    return res.status(500).json({ error: error.message || 'Autofill lookup failed' });
  }
});

// API Endpoint: Rating Lookup
app.post('/api/gemini/lookup-rating', async (req, res) => {
  try {
    const { title, author } = req.body;
    const ai = getAiClient();
    if (!ai) {
      return res.status(500).json({ error: 'GEMINI_API_KEY environment variable is not set.' });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: `What is the approximate average reader rating (out of 5) of the book "${title}"${author ? ' by ' + author : ''} on Goodreads, and roughly how many ratings does it have? Return strict JSON.`,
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
  } catch (error: any) {
    console.error('Rating Lookup Error:', error);
    return res.status(500).json({ error: error.message || 'Rating lookup failed' });
  }
});

// API Endpoint: Explain selected quote/excerpt
app.post('/api/gemini/explain-quote', async (req, res) => {
  try {
    const { quote, bookTitle, author } = req.body;
    const ai = getAiClient();
    if (!ai) {
      return res.status(500).json({ error: 'GEMINI_API_KEY environment variable is not set.' });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: `Examine this quote from "${bookTitle}" by ${author || 'Unknown'}:\n\n"${quote}"\n\nExplain its deeper meaning, literary devices (if any), significance in the work, and why readers resonate with it. Keep it concise (2-3 paragraphs).`,
    });

    return res.json({ text: response.text });
  } catch (error: any) {
    console.error('Explain Quote Error:', error);
    return res.status(500).json({ error: error.message || 'Quote explanation failed' });
  }
});

// In-memory sync store for PC <-> Mobile sync
const syncStore = new Map<string, { books: any[]; shelves?: any[]; updatedAt: number }>();

app.post('/api/sync/push', (req, res) => {
  try {
    const { syncKey, books, shelves } = req.body;
    if (!syncKey || typeof syncKey !== 'string') {
      return res.status(400).json({ error: 'Valid syncKey is required.' });
    }
    const cleanKey = syncKey.trim().toUpperCase();
    const updatedAt = Date.now();
    syncStore.set(cleanKey, { books: books || [], shelves: shelves || [], updatedAt });
    return res.json({ success: true, count: (books || []).length, updatedAt });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Push sync failed' });
  }
});

app.get('/api/sync/pull', (req, res) => {
  try {
    const syncKey = (req.query.syncKey as string || '').trim().toUpperCase();
    if (!syncKey) {
      return res.status(400).json({ error: 'syncKey parameter is required.' });
    }
    const record = syncStore.get(syncKey);
    if (!record) {
      return res.status(404).json({ error: 'No synced data found for this Sync Key.' });
    }
    return res.json(record);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Pull sync failed' });
  }
});

// Strict SSRF validation helper for user-supplied WebDAV / S3 endpoints
function isPrivateOrBlockedHost(hostname: string): boolean {
  let lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (lower.startsWith('::ffff:')) {
    lower = lower.slice(7);
  }
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '::' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = lower.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
    return true;
  }
  return false;
}

async function validatePublicRemoteUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS endpoints are allowed.');
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error('Private, loopback, and metadata addresses are blocked for security.');
  }
  const dns = await import('dns/promises');
  const resolved = await dns.lookup(parsed.hostname, { all: true }).catch(() => {
    throw new Error('Unable to resolve remote host.');
  });
  for (const addr of resolved) {
    if (isPrivateOrBlockedHost(addr.address)) {
      throw new Error('Resolved endpoint points to a blocked internal network address.');
    }
  }
  return parsed;
}

// Proxy for Telegram Bot API (strictly pinned to https://api.telegram.org)
app.post('/api/proxy/telegram', async (req, res) => {
  try {
    const { botToken, action, chatId, filename, content, fileId, messageId } = req.body || {};
    if (typeof botToken !== 'string' || !/^\d{5,15}:[A-Za-z0-9_-]{20,64}$/.test(botToken.trim())) {
      return res.status(400).json({ error: 'Invalid Telegram Bot Token format.' });
    }
    const cleanToken = botToken.trim();
    const base = `https://api.telegram.org/bot${cleanToken}`;

    if (action === 'getMe') {
      const tgRes = await fetch(`${base}/getMe`);
      const data = await tgRes.json();
      return res.status(tgRes.ok ? 200 : 400).json(data);
    }

    if (action === 'sendDocument') {
      if (!chatId || typeof content !== 'string') {
        return res.status(400).json({ error: 'chatId and content are required.' });
      }
      const safeFilename = String(filename || 'pustak-sync.json').replace(/[^a-zA-Z0-9._-]/g, '_');
      const form = new FormData();
      form.append('chat_id', String(chatId).trim());
      form.append('caption', `#pustak_backup ${safeFilename}`);
      form.append('document', new Blob([content], { type: 'application/json' }), safeFilename);

      const tgRes = await fetch(`${base}/sendDocument`, {
        method: 'POST',
        body: form,
      });
      const data = await tgRes.json();
      return res.status(tgRes.ok ? 200 : 400).json(data);
    }

    if (action === 'getFile') {
      if (!fileId || typeof fileId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(fileId)) {
        return res.status(400).json({ error: 'Valid Telegram fileId is required.' });
      }
      const metaRes = await fetch(`${base}/getFile?file_id=${encodeURIComponent(fileId)}`);
      const meta = await metaRes.json();
      if (!metaRes.ok || !meta?.result?.file_path) {
        return res.status(400).json({ error: meta?.description || 'Failed to resolve Telegram file path.' });
      }
      const safePath = String(meta.result.file_path).replace(/^\/+/, '');
      const fileRes = await fetch(`https://api.telegram.org/file/bot${cleanToken}/${safePath}`);
      if (!fileRes.ok) {
        return res.status(400).json({ error: 'Failed to download file from Telegram.' });
      }
      const text = await fileRes.text();
      return res.json({ ok: true, content: text });
    }

    if (action === 'getUpdates') {
      const tgRes = await fetch(`${base}/getUpdates?limit=50`);
      const data = await tgRes.json();
      return res.status(tgRes.ok ? 200 : 400).json(data);
    }

    if (action === 'deleteMessage') {
      if (!chatId || !messageId) {
        return res.status(400).json({ error: 'chatId and messageId required.' });
      }
      const tgRes = await fetch(`${base}/deleteMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: String(chatId).trim(), message_id: Number(messageId) }),
      });
      const data = await tgRes.json();
      return res.status(tgRes.ok ? 200 : 400).json(data);
    }

    return res.status(400).json({ error: 'Unsupported Telegram action.' });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Telegram proxy error' });
  }
});

// Proxy for WebDAV / Nextcloud & S3-compatible requests (SSRF-guarded)
app.post('/api/proxy/remote-storage', async (req, res) => {
  try {
    const { url, method = 'GET', headers = {}, body } = req.body || {};
    if (typeof url !== 'string') {
      return res.status(400).json({ error: 'Target URL is required.' });
    }
    const allowedMethods = ['GET', 'PUT', 'POST', 'DELETE', 'HEAD', 'MKCOL', 'PROPFIND'];
    const upperMethod = String(method).toUpperCase();
    if (!allowedMethods.includes(upperMethod)) {
      return res.status(400).json({ error: 'HTTP method not allowed.' });
    }

    const validatedUrl = await validatePublicRemoteUrl(url);
    const safeHeaders: Record<string, string> = {};
    if (headers && typeof headers === 'object') {
      Object.entries(headers).forEach(([k, v]) => {
        if (typeof v === 'string' && /^[a-zA-Z0-9-]+$/.test(k)) {
          safeHeaders[k] = v;
        }
      });
    }

    const upstream = await fetch(validatedUrl.toString(), {
      method: upperMethod,
      headers: safeHeaders,
      body: upperMethod === 'GET' || upperMethod === 'HEAD' ? undefined : body,
      redirect: 'manual',
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      return res.status(400).json({ error: 'Remote HTTP redirects are blocked for security.' });
    }

    const responseText = await upstream.text();
    return res.status(upstream.status).json({
      ok: upstream.ok,
      status: upstream.status,
      text: responseText,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Remote storage request failed.' });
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Folio Server running on port ${PORT}`);
  });
}

startServer();
