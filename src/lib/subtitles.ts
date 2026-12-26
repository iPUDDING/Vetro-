/**
 * Converts SRT or WebVTT text into a clean, XSS-safe WebVTT string with an optional timing offset (ms).
 * - Strips SRT numeric sequence indices (including duplicates with trailing whitespace seen on OpenSubtitles).
 * - Strips unsafe HTML tags, preserving only basic formatting markers (<i>, <b>, <u>).
 * Output is consumed as a Blob URL for the native <track> element.
 */
function parseTimestampToMs(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  const match = normalized.match(/^(\d{1,2}):(\d{2}):(\d{2})\.(\d{1,3})$/);
  if (!match) return null;
  const [, h, m, s, msRaw] = match;
  const ms = Number(msRaw.padEnd(3, '0'));
  return (Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000 + ms;
}

function formatMsToVtt(totalMs: number): string {
  const clamped = Math.max(0, Math.round(totalMs));
  const h = Math.floor(clamped / 3600000);
  const m = Math.floor((clamped % 3600000) / 60000);
  const s = Math.floor((clamped % 60000) / 1000);
  const ms = clamped % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function sanitizeCueText(line: string): string {
  // Remove <script>/<style> blocks entirely
  let cleaned = line.replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  // Remove all HTML tags except basic italic/bold/underline WebVTT tags
  cleaned = cleaned.replace(/<(?!\/?(?:i|b|u)\b)[^>]*>/gi, '');
  return cleaned;
}

export function normalizeAndShiftSubtitles(rawText: string, offsetMs = 0): string {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^\uFEFF/, '')
    .split('\n');

  const out: string[] = ['WEBVTT', ''];
  let skippingHeader = lines[0]?.trim().toUpperCase().startsWith('WEBVTT') ?? false;
  const timingRegex =
    /^(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})(.*)$/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (skippingHeader) {
      if (trimmed === '') skippingHeader = false;
      continue;
    }

    // Skip SRT numeric cue index lines right before a timestamp (e.g. "1 " on OpenSubtitles v3)
    if (/^\d+$/.test(trimmed) && timingRegex.test((lines[i + 1] ?? '').trim())) {
      continue;
    }

    const match = trimmed.match(timingRegex);
    if (match) {
      const start = parseTimestampToMs(match[1]);
      const end = parseTimestampToMs(match[2]);
      const rest = match[3] ?? '';
      if (start !== null && end !== null) {
        // Ensure a blank line separates consecutive cues
        if (out[out.length - 1] !== '') out.push('');
        const shiftedStart = Math.max(0, start + offsetMs);
        const shiftedEnd = Math.max(shiftedStart + 200, end + offsetMs);
        out.push(`${formatMsToVtt(shiftedStart)} --> ${formatMsToVtt(shiftedEnd)}${rest}`);
        continue;
      }
    }

    if (trimmed === '') {
      if (out[out.length - 1] !== '') out.push('');
      continue;
    }

    out.push(sanitizeCueText(line));
  }

  return out.join('\n').trimEnd() + '\n';
}

export function createSubtitleBlobUrl(rawText: string, offsetMs = 0): string {
  const vtt = normalizeAndShiftSubtitles(rawText, offsetMs);
  const blob = new Blob([vtt], { type: 'text/vtt;charset=utf-8' });
  return URL.createObjectURL(blob);
}
