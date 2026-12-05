import fs from 'fs';
import path from 'path';

function parseCSVLine(line) {
  const result = [];
  let startValueIdx = 0;
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      inQuotes = !inQuotes;
    } else if (c === ',' && !inQuotes) {
      let val = line.substring(startValueIdx, i).trim();
      if (val.startsWith('"') && val.endsWith('"')) {
        val = val.slice(1, -1).replace(/""/g, '"');
      }
      result.push(val);
      startValueIdx = i + 1;
    }
  }

  let lastVal = line.substring(startValueIdx).trim();
  if (lastVal.startsWith('"') && lastVal.endsWith('"')) {
    lastVal = lastVal.slice(1, -1).replace(/""/g, '"');
  }
  result.push(lastVal);

  return result;
}

const csvPath = path.join(
  process.cwd(),
  'public/assets/aistudio/Books_Library_Jaiz_52e2a86b3dc64e17887cf2c65576eb5f_all_78401d94.csv'
);

const rawTxt = fs.readFileSync(csvPath, 'utf-8');
const lines = rawTxt.split('\n').filter((l) => l.trim().length > 0);

const shelfNameToId = {
  'Unbreakable Mindset 🛡️': 'shelf:unbreakable_mindset',
  'Future-Proof Systems 🔮': 'shelf:future_proof_systems',
  'Communication Boosters 🗣️': 'shelf:communication_boosters',
  'The 1% Wealth Code 💰': 'shelf:the_1_wealth_code',
  'The Investor’s Edge 🏦': 'shelf:the_investor_s_edge',
  'Smarter Every Day 🦉': 'shelf:smarter_every_day',
  'Titan Playbooks 👑': 'shelf:titan_playbooks',
  'The Scaling Engine 📈': 'shelf:the_scaling_engine',
  'The Execution Engine ⚙️': 'shelf:the_execution_engine',
  'Human Nature Decoded 🧬': 'shelf:human_nature_decoded',
  'The Marketing Machine 🧲': 'shelf:the_marketing_machine',
  'Peak Bio-Hacking 🔋': 'shelf:peak_bio_hacking',
  'The Lean Builder 🏗️': 'shelf:the_lean_builder',
  'The Philosophy of Purpose 🧭': 'shelf:the_philosophy_of_purpose',
  'The Income Streamer 🌊': 'shelf:the_income_streamer',
  'The Strategist’s Map 🗺️': 'shelf:the_strategists_map',
  'The Connection Code 🔗': 'shelf:the_connection_code',
  'The Curious Scientist 🔬': 'shelf:the_curious_scientist',
  'The Leadership Compass 🎯': 'shelf:the_leadership_compass',
  "The Creator's Edge 🎨": 'shelf:the_creators_edge',
};

const map = new Map();

for (let i = 1; i < lines.length; i++) {
  const line = lines[i];
  if (!line || line.startsWith('Book,')) continue;

  const cols = parseCSVLine(line);
  if (cols.length < 2) continue;

  let title = cols[0] ? cols[0].trim() : '';
  if (!title || title === 'Book' || title.startsWith('Book,')) continue;

  // Clean title from weird formatting or trailing Notion garbage
  title = title.replace(/^["'\s]+|["'\s]+$/g, '').trim();

  let rawAuthor = cols[1] ? cols[1].trim() : '';
  let author = rawAuthor.replace(/\s*\(https?:\/\/[^\)]+\)/g, '').trim();

  let autoStatus = cols[2] ? cols[2].trim() : '';
  let status = 'planned';
  if (autoStatus.includes('Reading') || autoStatus.includes('📖')) status = 'reading';
  if (autoStatus.includes('Finished') || autoStatus.includes('Completed')) status = 'completed';

  let curatedRaw = cols[5] ? cols[5].trim() : '';
  let shelves = [];
  if (curatedRaw) {
    const splitCurated = curatedRaw.split(',').map((s) => s.trim());
    splitCurated.forEach((sc) => {
      if (shelfNameToId[sc]) shelves.push(shelfNameToId[sc]);
    });
  }

  let genreRaw = cols[11] ? cols[11].trim() : 'Self-Improvement';
  let genre = genreRaw.replace(/\s*\(https?:\/\/[^\)]+\)/g, '').split(',')[0].trim();
  if (!genre || genre.startsWith('⚪')) genre = 'Self-Improvement';

  let pagesNum = parseInt(cols[12] || '220');
  if (isNaN(pagesNum) || pagesNum <= 0) pagesNum = 240;

  let tgLink = cols[18] ? cols[18].trim() : '';
  if (!tgLink.startsWith('http')) tgLink = '';

  const cleanTitleKey = title
    .toLowerCase()
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();

  if (!cleanTitleKey) continue;

  if (!map.has(cleanTitleKey)) {
    map.set(cleanTitleKey, {
      id: `notion_${map.size + 1}`,
      title,
      author: author || 'Notion Curated Author',
      genre,
      totalPages: pagesNum,
      pagesRead: status === 'completed' ? pagesNum : 0,
      status,
      rating: parseInt(cols[16]) || 0,
      addedAt: Date.now() - (map.size * 50000),
      synopsis: `A comprehensive masterclass and practical guide on ${genre}, distilling key mental models, strategies, and actionable takeaways curated from Notion library notes.`,
      quotes: [],
      shelves,
      format: cols[7] ? cols[7].trim().toLowerCase() || 'epub' : 'epub',
      coverUrl: null,
      notes: `Imported from Notion Library`,
      tgLink: tgLink || undefined,
    });
  } else {
    const existing = map.get(cleanTitleKey);
    shelves.forEach((s) => {
      if (!existing.shelves.includes(s)) existing.shelves.push(s);
    });
    if (tgLink && !existing.tgLink) existing.tgLink = tgLink;
    if (author && (!existing.author || existing.author === 'Notion Curated Author')) {
      existing.author = author;
    }
  }
}

const parsedBooks = Array.from(map.values());

const outputObj = {
  books: parsedBooks,
};

fs.writeFileSync(
  path.join(process.cwd(), 'src/data/notionLibrary.json'),
  JSON.stringify(outputObj, null, 2),
  'utf-8'
);

console.log(`Successfully generated src/data/notionLibrary.json with ${parsedBooks.length} unique Notion books.`);
