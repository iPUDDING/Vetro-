import type { StreamSource } from '../types/media';

function qualityScore(stream: StreamSource): number {
  const text = `${stream.quality ?? ''} ${stream.title}`.toLowerCase();
  let score = stream.external ? 0 : 100;
  if (stream.format === 'hls' || text.includes('hls')) score += 10;
  if (text.includes('4k') || text.includes('2160')) score += 40;
  else if (text.includes('1080')) score += 30;
  else if (text.includes('720')) score += 20;
  else if (text.includes('480')) score += 10;
  return score;
}

/**
 * Removes duplicate stream URLs inside a group and ranks direct/higher-quality options first.
 */
export function dedupeAndSortStreams(streams: StreamSource[]): {
  streams: StreamSource[];
  removedCount: number;
} {
  const seen = new Set<string>();
  const unique: StreamSource[] = [];
  let removedCount = 0;

  // Sort first so if two entries share a URL we keep the highest-scoring / cleanest label
  const ranked = [...streams].sort((a, b) => qualityScore(b) - qualityScore(a));
  for (const s of ranked) {
    const key = s.url.trim().toLowerCase().replace(/\/+$/, '');
    if (seen.has(key)) {
      removedCount++;
      continue;
    }
    seen.add(key);
    unique.push(s);
  }
  return { streams: unique, removedCount };
}
