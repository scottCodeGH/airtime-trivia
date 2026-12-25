// TVMaze Dynamic Trivia Question Generator
// Builds varied, spoiler-safe, conversation-starting trivia questions from ANY TVMaze show dataset.

const FAMOUS_NETWORKS = [
  'HBO', 'Netflix', 'AMC', 'Apple TV', 'Apple TV+', 'FX', 'NBC', 'ABC', 'CBS',
  'FOX', 'Hulu', 'Prime Video', 'Showtime', 'Disney+', 'BBC One', 'Starz',
  'Comedy Central', 'Paramount+', 'Peacock', 'Max', 'The CW', 'Syfy', 'TNT', 'USA Network'
];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactAnswer(text, terms) {
  let out = text;
  for (const term of terms) {
    if (!term || term.length < 3) continue;
    const re = new RegExp(`\\b${escapeRegExp(term)}\\b`, 'gi');
    out = out.replace(re, '_____');
  }
  return out;
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function isGoodEpisodeTitle(name) {
  if (!name) return false;
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 64) return false;
  if (/^(TBA|TBD|Episode\s+\d+|Untitled.*)$/i.test(trimmed)) return false;
  return true;
}

function getAiredEpisodes(show) {
  const today = new Date().toISOString().slice(0, 10);
  const all = show.episodes || [];
  const aired = all.filter((ep) => !ep.d || ep.d <= today);
  return aired.length >= 4 ? aired : all;
}

function makeChoicePayload(correct, distractors) {
  const unique = [];
  const seen = new Set([String(correct).toLowerCase()]);
  for (const d of shuffle(distractors)) {
    const val = String(d || '').trim();
    if (!val || seen.has(val.toLowerCase())) continue;
    seen.add(val.toLowerCase());
    unique.push(val);
    if (unique.length === 3) break;
  }
  if (unique.length < 3) return null;
  const options = shuffle([String(correct), ...unique]);
  return {
    options,
    correctIndex: options.indexOf(String(correct))
  };
}

function initialsHint(str) {
  const words = str.trim().split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return `Starts with "${words[0][0].toUpperCase()}" (${words[0].length} letters).`;
  }
  return `Initials: ${words.map((w) => w[0].toUpperCase() + '.').join(' ')}`;
}

/**
 * Generate a rich pool of candidate questions for a list of TVMaze shows.
 */
export function buildQuestionPool(shows) {
  const pool = [];
  const allActors = shows.flatMap((s) => (s.cast || []).map((c) => c.a));
  const allChars = shows.flatMap((s) => (s.cast || []).map((c) => c.c));

  for (const show of shows) {
    const airedEps = getAiredEpisodes(show);
    const namedEps = airedEps.filter((ep) => isGoodEpisodeTitle(ep.n));
    const airedSeasons = [...new Set(airedEps.map((ep) => ep.s))].sort((a, b) => a - b);
    const cast = (show.cast || []).filter((c) => c.a && c.c && c.a.toLowerCase() !== c.c.toLowerCase());

    // 1. CAST: Character -> Actor ("WHO PLAYED THEM?")
    if (cast.length >= 4) {
      for (const member of cast) {
        const otherActors = cast.filter((x) => x.a !== member.a).map((x) => x.a);
        const choices = makeChoicePayload(member.a, otherActors.length >= 3 ? otherActors : allActors);
        if (!choices) continue;
        pool.push({
          id: `cast-actor-${show.id}-${member.c}`,
          showId: show.id,
          showName: show.name,
          showImage: show.image,
          category: 'Cast',
          badge: 'WHO PLAYED THEM?',
          prompt: `Who portrayed ${member.c} in ${show.name}?`,
          options: choices.options,
          correctIndex: choices.correctIndex,
          hint: `${initialsHint(member.a)} Main cast member in ${show.name}.`,
          fact: `${member.a} brought ${member.c} to life on ${show.name}${show.network && show.network !== 'Unknown' ? ` (${show.network})` : ''}.`,
          meta: `${show.name} · Cast`
        });
      }

      // 2. CAST: Actor -> Character ("NAME THAT CHARACTER")
      for (const member of cast) {
        const otherChars = cast.filter((x) => x.c !== member.c).map((x) => x.c);
        const choices = makeChoicePayload(member.c, otherChars.length >= 3 ? otherChars : allChars);
        if (!choices) continue;
        pool.push({
          id: `cast-char-${show.id}-${member.a}`,
          showId: show.id,
          showName: show.name,
          showImage: show.image,
          category: 'Cast',
          badge: 'NAME THAT CHARACTER',
          prompt: `Which ${show.name} character was played by ${member.a}?`,
          options: choices.options,
          correctIndex: choices.correctIndex,
          hint: initialsHint(member.c),
          fact: `${member.a} starred as ${member.c} in ${show.name}.`,
          meta: `${show.name} · Cast`
        });
      }
    }

    // 3. EPISODES: Plot Detective (Synopsis -> Episode Title)
    const plotEps = namedEps.filter((ep) => ep.p && ep.p.length >= 48 && ep.n.toLowerCase() !== 'pilot');
    if (plotEps.length >= 2 && namedEps.length >= 5) {
      for (const ep of shuffle(plotEps).slice(0, 12)) {
        const cleanedPlot = redactAnswer(ep.p, [ep.n, show.name]);
        if (cleanedPlot.length < 40) continue;
        const otherTitles = namedEps.filter((x) => x.n !== ep.n).map((x) => x.n);
        const choices = makeChoicePayload(ep.n, otherTitles);
        if (!choices) continue;
        pool.push({
          id: `ep-plot-${show.id}-${ep.s}-${ep.e}`,
          showId: show.id,
          showName: show.name,
          showImage: show.image,
          category: 'Episodes',
          badge: 'PLOT DETECTIVE',
          prompt: `Which Season ${ep.s} episode of ${show.name} matches this synopsis?`,
          excerpt: cleanedPlot,
          options: choices.options,
          correctIndex: choices.correctIndex,
          hint: `It's Episode ${ep.e} of Season ${ep.s}${ep.d ? `, aired in ${ep.d.slice(0, 4)}` : ''}. ${initialsHint(ep.n)}`,
          fact: `"${ep.n}" is Season ${ep.s}, Episode ${ep.e}${ep.d ? ` (aired ${formatDate(ep.d)})` : ''}${ep.r ? ` — rated ★ ${ep.r}/10 on TVMaze` : ''}.`,
          meta: `S${ep.s} · E${ep.e}${ep.r ? ` · ★ ${ep.r}` : ''}`
        });
      }
    }

    // 4. EPISODES: Season Sleuth (Which season did this episode air in?)
    if (airedSeasons.length >= 4 && namedEps.length >= 8) {
      const candidates = shuffle(namedEps.filter((ep) => ep.n.toLowerCase() !== 'pilot')).slice(0, 10);
      for (const ep of candidates) {
        const seasonLabels = airedSeasons.map((sn) => `Season ${sn}`);
        const correctLabel = `Season ${ep.s}`;
        const distractors = seasonLabels.filter((l) => l !== correctLabel);
        const choices = makeChoicePayload(correctLabel, distractors);
        if (!choices) continue;
        pool.push({
          id: `ep-season-${show.id}-${ep.s}-${ep.e}`,
          showId: show.id,
          showName: show.name,
          showImage: show.image,
          category: 'Episodes',
          badge: 'SEASON SLEUTH',
          prompt: `In which season of ${show.name} did the episode "${ep.n}" air?`,
          options: choices.options,
          correctIndex: choices.correctIndex,
          hint: ep.d
            ? `This episode originally premiered in ${ep.d.slice(0, 4)} (Episode ${ep.e} of its season).`
            : `It was Episode ${ep.e} of its season.`,
          fact: `"${ep.n}" aired as S${ep.s}E${ep.e}${ep.d ? ` on ${formatDate(ep.d)}` : ''}${ep.r ? ` (★ ${ep.r}/10)` : ''}.`,
          meta: `${show.name} · S${ep.s}E${ep.e}`
        });
      }
    }

    // 5. EPISODES: Critics' & Fans' Pick (Highest TVMaze Rated Episode)
    const ratedEps = namedEps.filter((ep) => typeof ep.r === 'number' && ep.r > 0);
    if (ratedEps.length >= 8) {
      const sortedByRating = [...ratedEps].sort((a, b) => b.r - a.r);
      const topSlice = sortedByRating.slice(0, Math.min(4, sortedByRating.length));
      for (const winner of topSlice.slice(0, 3)) {
        const lowerPool = sortedByRating.filter((ep) => ep.n !== winner.n && winner.r - ep.r >= 0.45);
        if (lowerPool.length < 3) continue;
        const pickedLowers = shuffle(lowerPool).slice(0, 3);
        const choices = makeChoicePayload(winner.n, pickedLowers.map((x) => x.n));
        if (!choices) continue;
        const scoreSummary = [winner, ...pickedLowers]
          .sort((a, b) => b.r - a.r)
          .map((x) => `${x.n} (${x.r})`)
          .join(' · ');
        pool.push({
          id: `ep-rating-${show.id}-${winner.s}-${winner.e}`,
          showId: show.id,
          showName: show.name,
          showImage: show.image,
          category: 'Episodes',
          badge: "FANS' PICK",
          prompt: `Which of these ${show.name} episodes holds the highest viewer rating on TVMaze?`,
          options: choices.options,
          correctIndex: choices.correctIndex,
          hint: `The top-rated pick comes from Season ${winner.s} (Episode ${winner.e}).`,
          fact: `"${winner.n}" leads with ★ ${winner.r}/10! Ratings: ${scoreSummary}.`,
          meta: `Top Rated · ★ ${winner.r}`
        });
      }
    }

    // 6. EPISODES: Chronology Clash (Which episode aired FIRST?)
    const datedEps = namedEps.filter((ep) => ep.d && ep.d.length >= 10);
    if (airedSeasons.length >= 4 && datedEps.length >= 8) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const pickedSeasons = shuffle(airedSeasons).slice(0, 4);
        const group = [];
        for (const sn of pickedSeasons) {
          const inSeason = datedEps.filter((ep) => ep.s === sn && ep.n.toLowerCase() !== 'pilot');
          if (inSeason.length) group.push(shuffle(inSeason)[0]);
        }
        if (group.length < 4) continue;
        group.sort((a, b) => a.d.localeCompare(b.d));
        const earliest = group[0];
        const choices = makeChoicePayload(earliest.n, group.slice(1).map((x) => x.n));
        if (!choices) continue;
        pool.push({
          id: `ep-chrono-${show.id}-${earliest.s}-${earliest.e}-${group[3].s}`,
          showId: show.id,
          showName: show.name,
          showImage: show.image,
          category: 'Episodes',
          badge: 'TIMELINE CLASH',
          prompt: `Which of these ${show.name} episodes originally aired FIRST?`,
          options: choices.options,
          correctIndex: choices.correctIndex,
          hint: `The earliest episode aired in ${earliest.d.slice(0, 4)}.`,
          fact: `"${earliest.n}" (S${earliest.s}E${earliest.e}) premiered first on ${formatDate(earliest.d)}.`,
          meta: `Aired ${earliest.d.slice(0, 4)}`
        });
      }
    }

    // 7. EPISODES: Series Premiere / Finale Spotlight
    if (namedEps.length >= 6) {
      const ordered = [...namedEps].sort((a, b) => (a.s - b.s) || (a.e - b.e));
      const finale = ordered[ordered.length - 1];
      if (show.status === 'Ended' && finale && finale.n.toLowerCase() !== 'finale') {
        const others = ordered.slice(0, -1).map((x) => x.n);
        const choices = makeChoicePayload(finale.n, others);
        if (choices) {
          pool.push({
            id: `ep-finale-${show.id}`,
            showId: show.id,
            showName: show.name,
            showImage: show.image,
            category: 'Episodes',
            badge: 'SERIES FINALE',
            prompt: `What was the title of the final episode of ${show.name}?`,
            options: choices.options,
            correctIndex: choices.correctIndex,
            hint: `${initialsHint(finale.n)}${finale.d ? ` Aired in ${finale.d.slice(0, 4)}.` : ''}`,
            fact: `${show.name} signed off with "${finale.n}" (S${finale.s}E${finale.e})${finale.d ? ` on ${formatDate(finale.d)}` : ''}.`,
            meta: `S${finale.s} · E${finale.e} Finale`
          });
        }
      }
    }

    // 8. SHOW VAULT: Network / Streaming Home
    if (show.network && show.network !== 'Unknown') {
      const normNet = show.network.toLowerCase();
      const distractors = FAMOUS_NETWORKS.filter(
        (n) => n.toLowerCase() !== normNet && !n.toLowerCase().includes(normNet) && !normNet.includes(n.toLowerCase())
      );
      const choices = makeChoicePayload(show.network, distractors);
      if (choices) {
        pool.push({
          id: `vault-net-${show.id}`,
          showId: show.id,
          showName: show.name,
          showImage: show.image,
          category: 'Show Vault',
          badge: 'ON THE AIR',
          prompt: `Which network or streaming service originally aired ${show.name}?`,
          options: choices.options,
          correctIndex: choices.correctIndex,
          hint: `${initialsHint(show.network)}${show.premiered ? ` Premiered in ${show.premiered.slice(0, 4)}.` : ''}`,
          fact: `${show.name} originally aired on ${show.network}${show.country ? ` (${show.country})` : ''}.`,
          meta: `${show.name} · Network`
        });
      }
    }

    // 9. SHOW VAULT: Premiere Year
    if (show.premiered && show.premiered.length >= 4) {
      const year = Number(show.premiered.slice(0, 4));
      const currentYear = new Date().getFullYear();
      if (year >= 1955 && year <= currentYear) {
        const offsets = shuffle([-4, -3, -2, -1, 1, 2, 3, 4]);
        const distractorYears = [];
        for (const off of offsets) {
          const y = year + off;
          if (y <= currentYear && y >= 1950) distractorYears.push(String(y));
        }
        const choices = makeChoicePayload(String(year), distractorYears);
        if (choices) {
          pool.push({
            id: `vault-year-${show.id}`,
            showId: show.id,
            showName: show.name,
            showImage: show.image,
            category: 'Show Vault',
            badge: 'PREMIERE NIGHT',
            prompt: `In what year did ${show.name} originally premiere?`,
            options: choices.options,
            correctIndex: choices.correctIndex,
            hint: `It debuted on ${show.network || 'TV'} in the ${Math.floor(year / 10) * 10}s.`,
            fact: `${show.name} premiered on ${formatDate(show.premiered)}${show.status === 'Ended' && show.ended ? ` and wrapped in ${show.ended.slice(0, 4)}` : ''}.`,
            meta: `Premiered ${year}`
          });
        }
      }
    }

    // 10. SHOW VAULT: Season Count (for ended multi-season shows)
    if (show.status === 'Ended' && airedSeasons.length >= 3) {
      const count = airedSeasons.length;
      const distractors = [count - 2, count - 1, count + 1, count + 2, count + 3]
        .filter((n) => n >= 1 && n !== count)
        .map((n) => `${n} season${n === 1 ? '' : 's'}`);
      const choices = makeChoicePayload(`${count} seasons`, distractors);
      if (choices) {
        pool.push({
          id: `vault-seasons-${show.id}`,
          showId: show.id,
          showName: show.name,
          showImage: show.image,
          category: 'Show Vault',
          badge: 'FULL RUN',
          prompt: `How many seasons did ${show.name} run in total?`,
          options: choices.options,
          correctIndex: choices.correctIndex,
          hint: `It aired ${show.totalEpisodes || airedEps.length} total episodes.`,
          fact: `${show.name} ran for ${count} seasons across ${show.totalEpisodes || airedEps.length} episodes.`,
          meta: `${count} Seasons`
        });
      }
    }
  }

  // 11. CROSS-SHOW MASHUPS (when 4+ shows are selected, or 2-3 shows with smart distractors!)
  if (shows.length >= 2) {
    const extraShowNames = [
      'Succession', 'The Bear', 'Mad Men', 'The Sopranos', 'Better Call Saul',
      'Black Mirror', 'Westworld', 'The White Lotus', 'Sherlock', 'Parks and Recreation'
    ];
    for (const show of shows) {
      const otherShowNames = [
        ...shows.filter((s) => s.id !== show.id).map((s) => s.name),
        ...extraShowNames.filter((n) => !shows.some((s) => s.name.toLowerCase() === n.toLowerCase()))
      ];

      // Character -> Which Show?
      for (const member of shuffle(show.cast || []).slice(0, 4)) {
        const choices = makeChoicePayload(show.name, otherShowNames);
        if (!choices) continue;
        pool.push({
          id: `mashup-char-${show.id}-${member.c}`,
          showId: show.id,
          showName: show.name,
          showImage: show.image,
          category: 'Cast',
          badge: 'WHICH SERIES?',
          prompt: `Which television series features the character ${member.c}?`,
          options: choices.options,
          correctIndex: choices.correctIndex,
          hint: `${member.c} was portrayed by ${member.a}.`,
          fact: `${member.c} is played by ${member.a} in ${show.name} (${show.network}).`,
          meta: `Cross-Show · Cast`
        });
      }

      // Iconic Episode -> Which Show?
      const topEps = getAiredEpisodes(show)
        .filter((ep) => isGoodEpisodeTitle(ep.n) && ep.n.toLowerCase() !== 'pilot')
        .sort((a, b) => (b.r || 0) - (a.r || 0))
        .slice(0, 3);
      for (const ep of topEps) {
        const choices = makeChoicePayload(show.name, otherShowNames);
        if (!choices) continue;
        pool.push({
          id: `mashup-ep-${show.id}-${ep.n}`,
          showId: show.id,
          showName: show.name,
          showImage: show.image,
          category: 'Episodes',
          badge: 'WHICH SERIES?',
          prompt: `Which series features an episode titled "${ep.n}"?`,
          options: choices.options,
          correctIndex: choices.correctIndex,
          hint: `Aired on ${show.network || 'TV'}${ep.d ? ` in ${ep.d.slice(0, 4)}` : ''}.`,
          fact: `"${ep.n}" is Season ${ep.s}, Episode ${ep.e} of ${show.name}${ep.r ? ` (★ ${ep.r}/10)` : ''}.`,
          meta: `Cross-Show · Episodes`
        });
      }

      // Show Premise -> Which Show?
      if (show.summary && show.summary.length >= 60) {
        const charNames = (show.cast || []).slice(0, 4).flatMap((c) => [c.c, ...c.c.split(' ').filter((w) => w.length > 3)]);
        const redacted = redactAnswer(show.summary, [show.name, ...charNames]);
        const choices = makeChoicePayload(show.name, otherShowNames);
        if (choices && redacted.length >= 45) {
          pool.push({
            id: `mashup-premise-${show.id}`,
            showId: show.id,
            showName: show.name,
            showImage: show.image,
            category: 'Show Vault',
            badge: 'NAME THAT SHOW',
            prompt: 'Which series matches this TVMaze overview?',
            excerpt: redacted,
            options: choices.options,
            correctIndex: choices.correctIndex,
            hint: `Genres: ${(show.genres || []).slice(0, 2).join(' & ') || 'TV Series'}. Network: ${show.network}.`,
            fact: `${show.name} (${show.premiered ? show.premiered.slice(0, 4) : 'TV'}) — ${(show.genres || []).join(', ')}.`,
            meta: `Cross-Show · Vault`
          });
        }
      }
    }
  }

  return pool;
}

/**
 * Pick the next balanced question from the pool, avoiding repeats and rotating shows/badges.
 */
export function drawQuestion(pool, usedIds, options = {}) {
  const { category = null, lastShowId = null, lastBadge = null } = options;

  let candidates = pool.filter((q) => !usedIds.has(q.id));
  if (candidates.length === 0) {
    // Allow recycling if all questions in a small single-show deck were exhausted
    candidates = [...pool];
  }
  if (candidates.length === 0) return null;

  if (category && category !== 'Any') {
    const byCat = candidates.filter((q) => q.category === category);
    if (byCat.length > 0) candidates = byCat;
  }

  // Prefer rotating away from lastShowId and lastBadge for variety
  const varied = candidates.filter(
    (q) => (lastShowId ? q.showId !== lastShowId : true) && (lastBadge ? q.badge !== lastBadge : true)
  );
  const semiVaried = candidates.filter((q) => (lastBadge ? q.badge !== lastBadge : true));

  const bucket = varied.length > 0 ? varied : semiVaried.length > 0 ? semiVaried : candidates;
  const picked = bucket[Math.floor(Math.random() * bucket.length)];
  usedIds.add(picked.id);
  return picked;
}

export function getAvailableCategories(pool, usedIds) {
  const fresh = pool.filter((q) => !usedIds.has(q.id));
  const source = fresh.length > 0 ? fresh : pool;
  const counts = { Cast: 0, Episodes: 0, 'Show Vault': 0 };
  for (const q of source) {
    if (counts[q.category] !== undefined) counts[q.category]++;
  }
  return counts;
}
