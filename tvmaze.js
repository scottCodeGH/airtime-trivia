import { STARTER_SHOWS } from './data/starter-shows.js';

const TVMAZE_BASE = 'https://api.tvmaze.com';
const showCache = new Map();

// Pre-populate cache with starter shows for instant load
for (const s of STARTER_SHOWS) {
  showCache.set(s.id, s);
}

/**
 * Safely extract plain text from TVMaze HTML summaries without touching innerHTML.
 * Uses native Document.parseHTML() when available (Modern Web Guidance), falling back to DOMParser.
 */
export function stripHtmlSafely(rawHtml) {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  try {
    if (typeof Document.parseHTML === 'function') {
      const doc = Document.parseHTML(rawHtml);
      return (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
    }
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawHtml, 'text/html');
    return (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
  } catch {
    return rawHtml.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }
}

export function getStarterShows() {
  return STARTER_SHOWS;
}

export function getCachedShow(id) {
  return showCache.get(Number(id)) || null;
}

/**
 * Search TVMaze live for any television series.
 * Falls back cleanly to filtering the bundled TVMaze starter catalog if offline or CSP-blocked.
 */
export async function searchShows(query, signal) {
  const q = query.trim();
  if (!q) return { results: [], offlineFallback: false };

  try {
    const res = await fetch(`${TVMAZE_BASE}/search/shows?q=${encodeURIComponent(q)}`, {
      signal,
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) throw new Error(`TVMaze HTTP ${res.status}`);
    const data = await res.json();
    const seen = new Set();
    const results = [];
    for (const item of data) {
      const s = item?.show;
      if (!s || !s.id || seen.has(s.id)) continue;
      seen.add(s.id);
      results.push({
        id: s.id,
        name: s.name,
        premiered: s.premiered || '',
        year: s.premiered ? s.premiered.slice(0, 4) : '',
        status: s.status || '',
        rating: s.rating?.average || null,
        network: s.network?.name || s.webChannel?.name || '',
        genres: s.genres || [],
        image: s.image?.medium || s.image?.original || '',
        summary: stripHtmlSafely(s.summary).slice(0, 180)
      });
      if (results.length >= 12) break;
    }
    return { results, offlineFallback: false };
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    // Fallback to local TVMaze starter catalog if blocked by preview sandbox or offline
    const lower = q.toLowerCase();
    const results = STARTER_SHOWS.filter(
      (s) =>
        s.name.toLowerCase().includes(lower) ||
        s.network.toLowerCase().includes(lower) ||
        s.genres.some((g) => g.toLowerCase().includes(lower))
    ).map((s) => ({
      id: s.id,
      name: s.name,
      premiered: s.premiered,
      year: s.premiered ? s.premiered.slice(0, 4) : '',
      status: s.status,
      rating: s.rating,
      network: s.network,
      genres: s.genres,
      image: s.image,
      summary: s.summary.slice(0, 180)
    }));
    return { results, offlineFallback: true };
  }
}

/**
 * Fetch full show details including episodes, cast, and seasons from TVMaze.
 */
export async function fetchFullShow(showId) {
  const id = Number(showId);
  if (showCache.has(id)) return showCache.get(id);

  const res = await fetch(
    `${TVMAZE_BASE}/shows/${id}?embed[]=episodes&embed[]=cast&embed[]=seasons`,
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) {
    throw new Error(`Could not load show details from TVMaze (${res.status})`);
  }
  const s = await res.json();
  const rawEps = (s._embedded?.episodes || []).filter((e) => e && e.name && e.season && e.number);
  const episodes = rawEps.map((e) => ({
    n: e.name.trim(),
    s: Number(e.season),
    e: Number(e.number),
    d: e.airdate || '',
    r: e.rating?.average ?? null,
    p: stripHtmlSafely(e.summary).slice(0, 240)
  }));

  const castSeen = new Set();
  const cast = [];
  for (const c of s._embedded?.cast || []) {
    const actor = c?.person?.name?.trim();
    const character = c?.character?.name?.trim();
    if (!actor || !character || castSeen.has(actor)) continue;
    castSeen.add(actor);
    cast.push({
      a: actor,
      c: character,
      ai: c.person?.image?.medium || '',
      ci: c.character?.image?.medium || ''
    });
    if (cast.length >= 20) break;
  }

  const seasonNums = new Set(episodes.map((ep) => ep.s));
  const normalized = {
    id: s.id,
    name: s.name,
    genres: s.genres || [],
    premiered: s.premiered || '',
    ended: s.ended || '',
    status: s.status || '',
    runtime: s.averageRuntime || s.runtime || null,
    rating: s.rating?.average ?? null,
    network: s.network?.name || s.webChannel?.name || 'Unknown',
    country: s.network?.country?.name || s.webChannel?.country?.name || '',
    image: s.image?.medium || s.image?.original || '',
    summary: stripHtmlSafely(s.summary).slice(0, 280),
    seasonsCount: (s._embedded?.seasons || []).length || seasonNums.size,
    totalEpisodes: episodes.length,
    episodes,
    cast
  };

  showCache.set(id, normalized);
  return normalized;
}
