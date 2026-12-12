const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const HOST = '127.0.0.1';
const PORT = 4173;
const BRAIN_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
const INDEX_PATH = path.join(__dirname, 'index.html');

// Incremental in-memory cache keyed by transcript.jsonl path
const fileCache = new Map();

function toLocalDateKey(isoStr) {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toLocalHourKey(isoStr) {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  return `${y}-${m}-${day}T${hh}:00`;
}

function toLocalBucket(isoStr, interval) {
  if (!isoStr) return { key: 'unknown', label: 'unknown' };
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return { key: 'unknown', label: 'unknown' };

  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = d.getHours();
  const mm = d.getMinutes();

  if (interval === '1d') {
    const dateStr = `${y}-${m}-${day}`;
    return { key: dateStr, label: dateStr };
  }

  let bHour = hh;
  let bMin = 0;
  if (interval === '5m') {
    bMin = Math.floor(mm / 5) * 5;
  } else if (interval === '15m') {
    bMin = Math.floor(mm / 15) * 15;
  }

  const hhStr = String(bHour).padStart(2, '0');
  const mmStr = String(bMin).padStart(2, '0');
  const key = `${y}-${m}-${day}T${hhStr}:${mmStr}`;
  const label = `${m}-${day} ${hhStr}:${mmStr}`;
  return { key, label };
}

function extractTitleFromContent(content) {
  if (typeof content !== 'string') return '';
  const match = content.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  const raw = (match ? match[1] : content).replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  return raw.length > 84 ? `${raw.slice(0, 81)}...` : raw;
}

function findTranscriptFiles() {
  const results = [];
  if (!fs.existsSync(BRAIN_DIR)) return results;
  let entries;
  try {
    entries = fs.readdirSync(BRAIN_DIR, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const p = path.join(BRAIN_DIR, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
    if (fs.existsSync(p)) {
      results.push({ convId: entry.name, filePath: p });
    }
  }
  return results;
}

function parseLineIntoEntry(line, cached) {
  const trimmed = line.trim();
  if (!trimmed) return;
  let obj;
  try {
    obj = JSON.parse(trimmed);
  } catch {
    return;
  }

  if (!cached.title && obj.type === 'USER_INPUT' && obj.content) {
    const title = extractTitleFromContent(obj.content);
    if (title) cached.title = title;
  }

  const inT = Number(obj.input_tokens) || 0;
  const cacheT = Number(obj.cache_read_tokens) || 0;
  const outT = Number(obj.output_tokens) || 0;
  if (inT === 0 && cacheT === 0 && outT === 0) return;

  const createdAt = obj.created_at || null;
  const dateKey = createdAt ? toLocalDateKey(createdAt) : null;
  const hourKey = createdAt ? toLocalHourKey(createdAt) : null;
  const model = obj.model || 'unknown';
  const tools = Array.isArray(obj.tool_calls)
    ? obj.tool_calls.map((t) => (t && t.name ? String(t.name) : '')).filter(Boolean)
    : [];

  cached.events.push({
    createdAt,
    dateKey,
    hourKey,
    model,
    inT,
    cacheT,
    outT,
    tools,
  });
}

function loadTranscriptIncremental(convId, filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return null;
  }

  let cached = fileCache.get(filePath);
  if (!cached || stat.size < cached.offset) {
    cached = {
      convId,
      title: '',
      offset: 0,
      mtimeMs: 0,
      remainder: '',
      events: [],
    };
    fileCache.set(filePath, cached);
  }

  if (stat.mtimeMs === cached.mtimeMs && stat.size === cached.offset) {
    return cached;
  }

  const bytesToRead = stat.size - cached.offset;
  if (bytesToRead > 0) {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.allocUnsafe(bytesToRead);
      const bytesRead = fs.readSync(fd, buf, 0, bytesToRead, cached.offset);
      const chunk = cached.remainder + buf.subarray(0, bytesRead).toString('utf8');
      const lines = chunk.split(/\r?\n/);
      cached.remainder = lines.pop() || '';
      for (const line of lines) {
        parseLineIntoEntry(line, cached);
      }
      cached.offset += bytesRead;
    } finally {
      fs.closeSync(fd);
    }
  }
  cached.mtimeMs = stat.mtimeMs;
  return cached;
}

function buildUsageReport(range, customDate, intervalParam = 'auto') {
  const t0 = Date.now();
  const files = findTranscriptFiles();
  const todayKey = toLocalDateKey(new Date().toISOString());

  let interval = intervalParam;
  if (!['5m', '15m', '1h', '1d'].includes(interval)) {
    interval = (range === 'today' || range === 'date') ? '15m' : '1d';
  }

  let allowedDates = null;
  if (range === 'date' && customDate) {
    allowedDates = new Set([customDate]);
  } else if (range === 'today') {
    allowedDates = new Set([todayKey]);
  } else if (range === '7d') {
    allowedDates = new Set();
    const now = new Date();
    for (let i = 0; i < 7; i++) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      allowedDates.add(toLocalDateKey(d.toISOString()));
    }
  }

  const summary = { input: 0, cacheRead: 0, output: 0, total: 0, events: 0, conversations: 0 };
  const byModel = new Map();
  const byTool = new Map();
  const byConv = new Map();
  const buckets = new Map();

  for (const { convId, filePath } of files) {
    const cached = loadTranscriptIncremental(convId, filePath);
    if (!cached) continue;

    let convTouched = false;
    for (const ev of cached.events) {
      if (allowedDates && (!ev.dateKey || !allowedDates.has(ev.dateKey))) continue;

      convTouched = true;
      summary.input += ev.inT;
      summary.cacheRead += ev.cacheT;
      summary.output += ev.outT;
      summary.events += 1;

      const m = byModel.get(ev.model) || { model: ev.model, events: 0, input: 0, cacheRead: 0, output: 0 };
      m.events += 1;
      m.input += ev.inT;
      m.cacheRead += ev.cacheT;
      m.output += ev.outT;
      byModel.set(ev.model, m);

      for (const toolName of ev.tools) {
        byTool.set(toolName, (byTool.get(toolName) || 0) + 1);
      }

      const c = byConv.get(convId) || {
        id: convId,
        title: cached.title || convId.slice(0, 8),
        events: 0,
        input: 0,
        cacheRead: 0,
        output: 0,
        lastModel: ev.model,
        lastActive: ev.createdAt,
      };
      c.events += 1;
      c.input += ev.inT;
      c.cacheRead += ev.cacheT;
      c.output += ev.outT;
      if (ev.model && ev.model !== 'unknown') c.lastModel = ev.model;
      if (ev.createdAt && (!c.lastActive || ev.createdAt > c.lastActive)) c.lastActive = ev.createdAt;
      byConv.set(convId, c);

      const bucket = toLocalBucket(ev.createdAt, interval);
      const evTotal = ev.inT + ev.cacheT + ev.outT;
      let b = buckets.get(bucket.key);
      if (!b) {
        b = {
          key: bucket.key,
          label: bucket.label,
          input: 0,
          cacheRead: 0,
          output: 0,
          events: 0,
          open: evTotal,
          high: evTotal,
          low: evTotal,
          close: evTotal,
        };
        buckets.set(bucket.key, b);
      } else {
        if (evTotal > b.high) b.high = evTotal;
        if (evTotal < b.low) b.low = evTotal;
        b.close = evTotal;
      }
      b.input += ev.inT;
      b.cacheRead += ev.cacheT;
      b.output += ev.outT;
      b.events += 1;
    }
    if (convTouched) summary.conversations += 1;
  }

  summary.total = summary.input + summary.cacheRead + summary.output;
  const denom = summary.input + summary.cacheRead;
  summary.cacheHitRate = denom > 0 ? Number(((summary.cacheRead / denom) * 100).toFixed(1)) : 0;

  const models = Array.from(byModel.values())
    .map((m) => ({ ...m, total: m.input + m.cacheRead + m.output }))
    .sort((a, b) => b.total - a.total);

  const tools = Array.from(byTool.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const conversations = Array.from(byConv.values())
    .map((c) => ({ ...c, total: c.input + c.cacheRead + c.output }))
    .sort((a, b) => b.total - a.total);

  let runningCumulative = 0;
  const timeseries = Array.from(buckets.values())
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((b) => {
      const total = b.input + b.cacheRead + b.output;
      runningCumulative += total;
      return {
        ...b,
        total,
        cumulative: runningCumulative,
      };
    });

  let periodHigh = 0;
  let periodLow = timeseries.length > 0 ? Infinity : 0;
  for (const b of timeseries) {
    if (b.total > periodHigh) periodHigh = b.total;
    if (b.total < periodLow) periodLow = b.total;
  }
  if (periodLow === Infinity) periodLow = 0;

  const lastBucket = timeseries.length > 0 ? timeseries[timeseries.length - 1] : null;
  const prevBucket = timeseries.length > 1 ? timeseries[timeseries.length - 2] : null;
  const lastTotal = lastBucket ? lastBucket.total : 0;
  const prevTotal = prevBucket ? prevBucket.total : 0;
  const delta = prevBucket ? lastTotal - prevTotal : 0;
  const deltaPct = prevTotal > 0 ? Number(((delta / prevTotal) * 100).toFixed(1)) : 0;
  const avgPerEvent = summary.events > 0 ? Math.round(summary.total / summary.events) : 0;

  return {
    meta: {
      range,
      interval,
      date: customDate || todayKey,
      scannedFiles: files.length,
      parseMs: Date.now() - t0,
      generatedAt: new Date().toISOString(),
    },
    summary,
    marketStats: {
      high: periodHigh,
      low: periodLow,
      avgPerEvent,
      lastTotal,
      prevTotal,
      delta,
      deltaPct,
    },
    timeseries,
    models,
    tools,
    conversations,
  };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);

  if (url.pathname === '/api/usage') {
    const range = url.searchParams.get('range') || 'today';
    const date = url.searchParams.get('date') || '';
    const interval = url.searchParams.get('interval') || 'auto';
    try {
      const payload = buildUsageReport(range, date, interval);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(payload));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message || 'Internal error' }));
    }
    return;
  }

  if (url.pathname === '/' || url.pathname === '/index.html') {
    fs.readFile(INDEX_PATH, 'utf8', (err, html) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Failed to load index.html');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.listen(PORT, HOST, () => {
  console.log(`Antigravity Token Tracker running at http://${HOST}:${PORT}`);
});
