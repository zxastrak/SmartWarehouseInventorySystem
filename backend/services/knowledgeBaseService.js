const fs = require('fs');
const path = require('path');

// Direktori Knowledge Base: umum + khusus mobile/web
const KB_SOURCES = [
  { dir: path.resolve(__dirname, '../../ai/knowledge-base'), scope: 'shared' },
  { dir: path.resolve(__dirname, '../../ai/chatbot/mobile'), scope: 'mobile' },
  { dir: path.resolve(__dirname, '../../ai/chatbot/web'), scope: 'web' },
];

let cachedContext = '';
let loadedFiles = [];
let cachedChunks = [];
let lastLoadedAt = null;

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/**
 * Memecah dokumen Markdown menjadi chunks berdasarkan heading (## / ###)
 */
function chunkMarkdown(text, fileName, scope) {
  const lines = String(text || '').split(/\r?\n/);
  const chunks = [];
  let currentTitle = fileName;
  let buffer = [];

  const flush = () => {
    const body = buffer.join('\n').trim();
    if (!body) return;
    const fullText = `[${fileName} - ${currentTitle}]\n${body}`;
    chunks.push({
      source: fileName,
      scope,
      title: currentTitle,
      text: fullText,
      tokens: new Set(tokenize(fullText)),
    });
    buffer = [];
  };

  for (const line of lines) {
    if (/^#{1,3}\s+/.test(line)) {
      flush();
      currentTitle = line.replace(/^#{1,3}\s+/, '').trim();
    } else {
      buffer.push(line);
    }
  }
  flush();

  if (chunks.length === 0 && text.trim()) {
    const fullText = `[${fileName}]\n${text.trim()}`;
    chunks.push({
      source: fileName,
      scope,
      title: fileName,
      text: fullText,
      tokens: new Set(tokenize(fullText)),
    });
  }
  return chunks;
}

/**
 * Membaca seluruh file .md dan .txt dari folder KB dan menyimpannya ke memori RAM
 */
function loadKnowledgeBase() {
  try {
    const contents = [];
    const filesMeta = [];
    const chunks = [];

    for (const src of KB_SOURCES) {
      if (!fs.existsSync(src.dir)) continue;

      const files = fs.readdirSync(src.dir);
      const validFiles = files.filter(
        (f) => (f.endsWith('.md') || f.endsWith('.txt')) && f.toLowerCase() !== 'readme.md'
      );

      for (const fileName of validFiles) {
        const fullPath = path.join(src.dir, fileName);
        try {
          const text = fs.readFileSync(fullPath, 'utf-8');
          contents.push(`=== DOKUMEN (${src.scope}): ${fileName} ===\n${text.trim()}`);
          filesMeta.push({
            name: fileName,
            scope: src.scope,
            size: fs.statSync(fullPath).size,
          });
          chunks.push(...chunkMarkdown(text, fileName, src.scope));
        } catch (err) {
          console.error(`[KnowledgeBase] Gagal membaca file ${fileName}:`, err.message);
        }
      }
    }

    if (filesMeta.length === 0) {
      console.warn('[KnowledgeBase] Tidak ada file dokumen (.md / .txt) ditemukan.');
      cachedContext = 'Belum ada dokumen SOP khusus yang dimuat.';
      loadedFiles = [];
      cachedChunks = [];
      lastLoadedAt = new Date();
      return { count: 0, files: [] };
    }

    cachedContext = contents.join('\n\n');
    loadedFiles = filesMeta;
    cachedChunks = chunks;
    lastLoadedAt = new Date();

    console.log(`[KnowledgeBase] Memuat ${filesMeta.length} file (${chunks.length} chunks) ke memory cache.`);
    return {
      count: filesMeta.length,
      chunkCount: chunks.length,
      files: filesMeta,
      lastLoadedAt,
    };
  } catch (error) {
    console.error('[KnowledgeBase] Terjadi kesalahan saat memuat Knowledge Base:', error.message);
    return { error: error.message };
  }
}

/**
 * RAG Retrieval: mengambil top-K chunks paling relevan dengan query dan role user
 */
function retrieveRelevantChunks(query, role = 'staf', topK = 5) {
  if (cachedChunks.length === 0) {
    loadKnowledgeBase();
  }
  if (cachedChunks.length === 0) {
    return 'Belum ada dokumen SOP khusus yang dimuat.';
  }

  const preferredScope = String(role || '').toLowerCase() === 'manager' ? 'web' : 'mobile';
  const queryTokens = tokenize(query);

  const scored = cachedChunks
    .filter((c) => c.scope === 'shared' || c.scope === preferredScope)
    .map((chunk) => {
      let score = 0;
      for (const qt of queryTokens) {
        if (chunk.tokens.has(qt)) score += 2;
        if (chunk.title.toLowerCase().includes(qt)) score += 1.5;
      }
      if (chunk.scope === preferredScope) score += 0.5;
      return { chunk, score };
    });

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, topK).map((s) => s.chunk.text);
  return top.join('\n\n---\n\n');
}

/**
 * Mengambil teks context Knowledge Base dari memory cache
 */
function getKnowledgeBaseContext() {
  if (!cachedContext || loadedFiles.length === 0) {
    loadKnowledgeBase();
  }
  return cachedContext;
}

/**
 * Informasi status cache saat ini
 */
function getKnowledgeBaseStats() {
  return {
    fileCount: loadedFiles.length,
    chunkCount: cachedChunks.length,
    files: loadedFiles,
    lastLoadedAt: lastLoadedAt ? lastLoadedAt.toISOString() : null,
    contextLength: cachedContext.length,
  };
}

// Inisialisasi awal saat service dimuat
loadKnowledgeBase();

module.exports = {
  loadKnowledgeBase,
  getKnowledgeBaseContext,
  retrieveRelevantChunks,
  getKnowledgeBaseStats,
};
