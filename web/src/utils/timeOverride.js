const STORAGE_KEY = 'susuno_time_offset_ms';
const NativeDate = window.Date;

function getTimeOffsetMs() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function installGlobalTimeOverride() {
  if (window.__susunoDatePatched) return;
  window.__susunoDatePatched = true;

  function PatchedDate(...args) {
    if (new.target) {
      if (args.length === 0) {
        return new NativeDate(NativeDate.now() + getTimeOffsetMs());
      }
      return new NativeDate(...args);
    }
    return new NativeDate(NativeDate.now() + getTimeOffsetMs()).toString();
  }

  PatchedDate.prototype = NativeDate.prototype;
  Object.setPrototypeOf(PatchedDate, NativeDate);
  PatchedDate.now = () => NativeDate.now() + getTimeOffsetMs();
  PatchedDate.parse = NativeDate.parse;
  PatchedDate.UTC = NativeDate.UTC;

  window.Date = PatchedDate;
}

export function setSystemTimeFromWib(timeStr) {
  const parts = String(timeStr || '').split(':').map((n) => Number(n) || 0);
  const [hh = 0, mm = 0, ss = 0] = parts;
  const nowReal = new NativeDate();
  const wibDateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(nowReal);
  const pad = (n) => String(n).padStart(2, '0');
  const targetMs = new NativeDate(`${wibDateStr}T${pad(hh)}:${pad(mm)}:${pad(ss)}+07:00`).getTime();
  if (!Number.isFinite(targetMs)) return;
  const offset = targetMs - NativeDate.now();
  try {
    window.localStorage.setItem(STORAGE_KEY, String(offset));
  } catch {}
  window.dispatchEvent(new CustomEvent('susuno:time-changed'));
}

export function resetSystemTime() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {}
  window.dispatchEvent(new CustomEvent('susuno:time-changed'));
}

export function hasSystemTimeOverride() {
  return getTimeOffsetMs() !== 0;
}

installGlobalTimeOverride();

