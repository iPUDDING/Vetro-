/**
 * Safe Kodi-compatible .nfo XML metadata parser.
 * Uses DOMParser with text/xml and reads only textContent to avoid HTML/XSS injection.
 */
export interface ParsedNfo {
  title?: string;
  year?: number;
  overview?: string;
  rating?: number;
  runtimeMin?: number;
  genres: string[];
  cast: string[];
}

export function parseKodiNfo(xmlText: string): ParsedNfo {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('El archivo .nfo no es un XML válido.');
  }

  const getText = (selector: string): string | undefined => {
    const value = doc.querySelector(selector)?.textContent?.trim();
    return value || undefined;
  };

  const title = getText('title') ?? getText('originaltitle');
  const yearRaw = getText('year') ?? getText('premiered')?.slice(0, 4);
  const yearNum = yearRaw ? Number(yearRaw) : NaN;
  const year =
    Number.isFinite(yearNum) && yearNum >= 1900 && yearNum <= 2100 ? yearNum : undefined;

  const overview = getText('plot') ?? getText('outline');
  const ratingRaw = getText('rating') ?? getText('ratings > rating > value');
  const ratingNum = ratingRaw ? Number(ratingRaw.replace(',', '.')) : NaN;
  const rating =
    Number.isFinite(ratingNum) && ratingNum >= 0 && ratingNum <= 10
      ? Math.round(ratingNum * 10) / 10
      : undefined;

  const runtimeRaw = getText('runtime');
  const runtimeNum = runtimeRaw ? Number(runtimeRaw.match(/\d+/)?.[0]) : NaN;
  const runtimeMin = Number.isFinite(runtimeNum) && runtimeNum > 0 ? runtimeNum : undefined;

  const genres = Array.from(doc.querySelectorAll('genre'))
    .map((el) => el.textContent?.trim() ?? '')
    .filter(Boolean)
    .slice(0, 6);

  const cast = Array.from(doc.querySelectorAll('actor > name'))
    .map((el) => el.textContent?.trim() ?? '')
    .filter(Boolean)
    .slice(0, 8);

  return { title, year, overview, rating, runtimeMin, genres, cast };
}
