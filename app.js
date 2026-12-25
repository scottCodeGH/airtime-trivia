import { getStarterShows, searchShows, fetchFullShow, getCachedShow } from './tvmaze.js';
import { buildQuestionPool, drawQuestion, getAvailableCategories } from './trivia-engine.js';
import { sound, triggerHaptic } from './sound.js';

const PLAYER_PALETTE = [
  { color: 'hsl(38 86% 62%)', tint: 'hsl(38 86% 62% / 0.16)' },
  { color: 'hsl(174 62% 50%)', tint: 'hsl(174 62% 50% / 0.16)' },
  { color: 'hsl(14 82% 62%)', tint: 'hsl(14 82% 62% / 0.16)' },
  { color: 'hsl(142 50% 56%)', tint: 'hsl(142 50% 56% / 0.16)' }
];

const LETTERS = ['A', 'B', 'C', 'D'];
const TURN_SECONDS = 20;

const state = {
  selectedShowIds: [169, 44933], // Breaking Bad & Severance pre-selected for 1-tap start
  selectedShowMeta: new Map(),   // id -> lightweight show card meta
  loadingShowIds: new Set(),

  players: [
    { name: 'Player 1', color: PLAYER_PALETTE[0].color, tint: PLAYER_PALETTE[0].tint },
    { name: 'Player 2', color: PLAYER_PALETTE[1].color, tint: PLAYER_PALETTE[1].tint }
  ],
  mode: 'duel',        // 'duel' | 'sabotage' | 'couch'
  roundsPerPlayer: 6,

  // Active match state
  pool: [],
  usedIds: new Set(),
  matchPlayers: [],
  turnIndex: 0,
  totalTurns: 0,
  lastShowId: null,
  lastBadge: null,

  // Current turn state
  handoffStage: 'pass', // 'sabotage' | 'pass' | 'wager'
  sabotagedCategory: null,
  sabotagedBy: null,
  pendingQuestion: null,
  currentWager: 0,
  answered: false,
  timerId: null,
  turnStartMs: 0,
  lastWholeSec: TURN_SECONDS,
  history: []
};

// DOM references
const $ = (id) => document.getElementById(id);
const els = {
  appShell: $('appShell'),
  screenLobby: $('screenLobby'),
  screenHandoff: $('screenHandoff'),
  screenQuestion: $('screenQuestion'),
  screenResults: $('screenResults'),

  btnSoundToggle: $('btnSoundToggle'),
  btnSoundInGame: $('btnSoundInGame'),
  btnHowToPlay: $('btnHowToPlay'),
  rulesDialog: $('rulesDialog'),
  btnCloseRules: $('btnCloseRules'),

  showSearchInput: $('showSearchInput'),
  btnClearSearch: $('btnClearSearch'),
  searchStatus: $('searchStatus'),
  searchResults: $('searchResults'),
  deckCountLabel: $('deckCountLabel'),
  selectedTray: $('selectedTray'),
  starterCarousel: $('starterCarousel'),

  playersList: $('playersList'),
  playersModeMeta: $('playersModeMeta'),
  modeHintLabel: $('modeHintLabel'),
  btnStartMatch: $('btnStartMatch'),
  btnStartLabel: $('btnStartLabel'),

  handoffRoundBadge: $('handoffRoundBadge'),
  handoffScoreboard: $('handoffScoreboard'),
  handoffAvatar: $('handoffAvatar'),
  handoffKicker: $('handoffKicker'),
  handoffTitle: $('handoffTitle'),
  handoffNote: $('handoffNote'),
  handoffMetaRow: $('handoffMetaRow'),
  sabotagePanel: $('sabotagePanel'),
  sabotageGrid: $('sabotageGrid'),
  wagerPanel: $('wagerPanel'),
  wagerPreview: $('wagerPreview'),
  wagerGrid: $('wagerGrid'),
  btnRevealTurn: $('btnRevealTurn'),
  btnQuitFromHandoff: $('btnQuitFromHandoff'),

  questionRoundBadge: $('questionRoundBadge'),
  btnQuitFromQuestion: $('btnQuitFromQuestion'),
  qPlayerInitials: $('qPlayerInitials'),
  qPlayerName: $('qPlayerName'),
  qPlayerScore: $('qPlayerScore'),
  timerChip: $('timerChip'),
  timerTrack: $('timerTrack'),
  timerFill: $('timerFill'),
  qShowThumb: $('qShowThumb'),
  qBadge: $('qBadge'),
  qShowTitle: $('qShowTitle'),
  qPrompt: $('qPrompt'),
  qExcerpt: $('qExcerpt'),
  qHintBanner: $('qHintBanner'),
  lifelinesRow: $('lifelinesRow'),
  btnFiftyFifty: $('btnFiftyFifty'),
  btnShowHint: $('btnShowHint'),
  optionsList: $('optionsList'),
  revealCard: $('revealCard'),
  revealVerdict: $('revealVerdict'),
  revealPts: $('revealPts'),
  revealFact: $('revealFact'),
  revealSource: $('revealSource'),
  questionNextFooter: $('questionNextFooter'),
  btnNextTurn: $('btnNextTurn'),

  confettiCanvas: $('confettiCanvas'),
  winnerKicker: $('winnerKicker'),
  winnerName: $('winnerName'),
  winnerSub: $('winnerSub'),
  standingsList: $('standingsList'),
  awardsRow: $('awardsRow'),
  recapCount: $('recapCount'),
  recapList: $('recapList'),
  btnRematch: $('btnRematch'),
  btnBackToLobby: $('btnBackToLobby'),
  toast: $('toast')
};

/* ============================================================
   UTILITIES & MODERN WEB GUIDANCE DIALOG SUPPORT
   ============================================================ */
let toastTimeout = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('is-visible');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => els.toast.classList.remove('is-visible'), 2500);
}

function getInitials(name) {
  const parts = (name || 'P').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function showHue(name) {
  let h = 0;
  for (let i = 0; i < (name || '').length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  // Constrain to warm editorial cinema hues (avoid harsh neon purples)
  const palette = [24, 34, 174, 14, 152, 205, 42, 8];
  return palette[h % palette.length];
}

function makeFallbackThumbSvg(title) {
  const monogram = getInitials(title || 'TV');
  const hue = showHue(title);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 68 92"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="hsl(${hue} 34% 28%)"/><stop offset="100%" stop-color="hsl(${hue} 24% 12%)"/></linearGradient></defs><rect width="68" height="92" fill="url(#g)"/><text x="34" y="54" text-anchor="middle" font-family="Georgia,serif" font-size="24" font-weight="700" fill="hsl(38 50% 88%)">${monogram}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function setActiveScreen(target) {
  const screens = [els.screenLobby, els.screenHandoff, els.screenQuestion, els.screenResults];
  for (const s of screens) {
    s.classList.toggle('is-active', s === target);
    if (s === target) s.scrollTop = 0;
  }
}

function setPlayerTheme(player) {
  els.appShell.style.setProperty('--player-accent', player.color);
  els.appShell.style.setProperty('--player-tint', player.tint);
}

// Modern Web Guidance: discrete display transition probe + Safari closedBy fallback
let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
}

async function closeModalSmooth(dialog) {
  if (!dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    const anims = dialog.getAnimations ? dialog.getAnimations({ subtree: true }) : [];
    if (anims.length > 0) {
      await Promise.race([
        Promise.allSettled(anims.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 400))
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  dialog.close();
}

function setupModal(dialog, closeBtn) {
  closeBtn.addEventListener('click', () => {
    sound.tap();
    closeModalSmooth(dialog);
  });

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeModalSmooth(dialog);
  });

  // Fallback for browsers without closedby="any" support (e.g. Safari)
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) closeModalSmooth(dialog);
    });
  }
}

/* ============================================================
   LOBBY: STARTER CAROUSEL, LIVE TVMAZE SEARCH & PLAYER SETUP
   ============================================================ */
function initStarterMeta() {
  for (const show of getStarterShows()) {
    state.selectedShowMeta.set(show.id, {
      id: show.id,
      name: show.name,
      year: show.premiered ? show.premiered.slice(0, 4) : '',
      network: show.network,
      rating: show.rating,
      image: show.image
    });
  }
}

function buildPosterMediaEl(show) {
  const wrap = document.createElement('div');
  wrap.className = 'poster-media';

  const makeFallback = () => {
    const fb = document.createElement('div');
    fb.className = 'poster-fallback';
    fb.style.setProperty('--poster-hue', String(showHue(show.name)));
    const mono = document.createElement('span');
    mono.className = 'poster-fallback-monogram';
    mono.textContent = getInitials(show.name);
    const net = document.createElement('span');
    net.className = 'poster-fallback-net';
    net.textContent = show.network || show.year || 'TVMaze';
    fb.append(mono, net);
    return fb;
  };

  if (show.image) {
    const img = document.createElement('img');
    img.src = show.image;
    img.alt = `${show.name} poster`;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.onerror = () => {
      img.replaceWith(makeFallback());
    };
    wrap.appendChild(img);
  } else {
    wrap.appendChild(makeFallback());
  }

  const check = document.createElement('span');
  check.className = 'poster-check';
  check.setAttribute('aria-hidden', 'true');
  check.textContent = state.selectedShowIds.includes(show.id) ? '✓' : '+';
  wrap.appendChild(check);
  return wrap;
}

function renderStarterCarousel() {
  els.starterCarousel.replaceChildren();
  for (const show of getStarterShows()) {
    const selected = state.selectedShowIds.includes(show.id);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `poster-card${selected ? ' is-selected' : ''}`;
    card.setAttribute('aria-pressed', String(selected));

    const media = buildPosterMediaEl(show);
    const caption = document.createElement('div');
    caption.className = 'poster-caption';

    const title = document.createElement('div');
    title.className = 'poster-name';
    title.textContent = show.name;

    const meta = document.createElement('div');
    meta.className = 'poster-meta';
    meta.textContent = [show.network, show.premiered ? show.premiered.slice(0, 4) : ''].filter(Boolean).join(' · ');

    caption.append(title, meta);
    card.append(media, caption);
    card.addEventListener('click', () => {
      sound.tap();
      toggleShowSelection({
        id: show.id,
        name: show.name,
        year: show.premiered ? show.premiered.slice(0, 4) : '',
        network: show.network,
        rating: show.rating,
        image: show.image
      });
    });

    els.starterCarousel.appendChild(card);
  }
}

function renderSelectedDeck() {
  els.selectedTray.replaceChildren();
  const count = state.selectedShowIds.length;
  els.deckCountLabel.textContent = `${count} ${count === 1 ? 'show' : 'shows'}`;

  if (count === 0) {
    const empty = document.createElement('div');
    empty.className = 'selected-empty';
    empty.textContent = 'Tap any show below or search TVMaze above to build your trivia deck.';
    els.selectedTray.appendChild(empty);
  } else {
    for (const id of state.selectedShowIds) {
      const meta = state.selectedShowMeta.get(id) || getCachedShow(id) || { id, name: `Show #${id}` };
      const chip = document.createElement('span');
      chip.className = 'deck-chip';

      const name = document.createElement('span');
      name.className = 'deck-chip-name';
      name.textContent = state.loadingShowIds.has(id) ? `${meta.name}…` : meta.name;

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'deck-chip-remove';
      rm.setAttribute('aria-label', `Remove ${meta.name}`);
      rm.textContent = '✕';
      rm.addEventListener('click', () => {
        sound.tap();
        toggleShowSelection(meta);
      });

      chip.append(name, rm);
      els.selectedTray.appendChild(chip);
    }
  }

  updateStartButton();
}

function updateStartButton() {
  const hasShows = state.selectedShowIds.length > 0;
  const loading = state.loadingShowIds.size > 0;
  els.btnStartMatch.disabled = !hasShows || loading;
  if (!hasShows) {
    els.btnStartLabel.textContent = 'Select at least 1 TV Show';
  } else if (loading) {
    els.btnStartLabel.textContent = 'Loading TVMaze details…';
  } else {
    const total = state.players.length * state.roundsPerPlayer;
    const label = state.players.length === 1 ? 'Start Solo Game' : 'Start Pass & Play';
    els.btnStartLabel.textContent = `${label} · ${total} Qs`;
  }
}

async function toggleShowSelection(showMeta) {
  const id = Number(showMeta.id);
  const idx = state.selectedShowIds.indexOf(id);
  if (idx >= 0) {
    state.selectedShowIds.splice(idx, 1);
    renderSelectedDeck();
    renderStarterCarousel();
    refreshSearchResultStates();
    return;
  }

  if (state.selectedShowIds.length >= 8) {
    showToast('Max 8 shows per match deck — remove one to add another.');
    return;
  }

  state.selectedShowMeta.set(id, showMeta);
  state.selectedShowIds.push(id);
  renderSelectedDeck();
  renderStarterCarousel();
  refreshSearchResultStates();

  // Eagerly fetch full episodes & cast from TVMaze if not already cached
  if (!getCachedShow(id)) {
    state.loadingShowIds.add(id);
    renderSelectedDeck();
    try {
      const full = await fetchFullShow(id);
      if (full.episodes.length < 2 && full.cast.length < 3) {
        showToast(`${full.name} has very few details on TVMaze — try pairing it with another show!`);
      } else {
        showToast(`Added ${full.name} (${full.episodes.length} eps · ${full.cast.length} cast)`);
      }
    } catch {
      const rmIdx = state.selectedShowIds.indexOf(id);
      if (rmIdx >= 0) state.selectedShowIds.splice(rmIdx, 1);
      showToast(`Couldn't load ${showMeta.name} from TVMaze right now.`);
    } finally {
      state.loadingShowIds.delete(id);
      renderSelectedDeck();
      renderStarterCarousel();
      refreshSearchResultStates();
    }
  }
}

// Live TVMaze Search with debounce & AbortController
let searchTimer = null;
let searchAbort = null;
let lastSearchItems = [];

function refreshSearchResultStates() {
  const buttons = els.searchResults.querySelectorAll('.search-item');
  for (const btn of buttons) {
    const id = Number(btn.dataset.showId);
    const sel = state.selectedShowIds.includes(id);
    btn.classList.toggle('is-selected', sel);
    const pill = btn.querySelector('.add-pill');
    if (pill) pill.textContent = sel ? '✓ Added' : '+ Add';
  }
}

function renderSearchResults(items, offlineFallback) {
  lastSearchItems = items;
  els.searchResults.replaceChildren();

  if (items.length === 0) {
    els.searchResults.hidden = true;
    els.searchStatus.hidden = false;
    els.searchStatus.textContent = offlineFallback
      ? 'No match in offline starter catalog. Live search across all TVMaze shows works when online.'
      : 'No TV series found on TVMaze. Try another title!';
    return;
  }

  els.searchStatus.hidden = !offlineFallback;
  if (offlineFallback) {
    els.searchStatus.textContent = 'Preview sandbox offline — showing matches from bundled TVMaze catalog.';
  }

  for (const item of items.slice(0, 6)) {
    const selected = state.selectedShowIds.includes(item.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `search-item${selected ? ' is-selected' : ''}`;
    btn.dataset.showId = String(item.id);

    const img = document.createElement('img');
    img.className = 'search-thumb';
    img.alt = '';
    img.src = item.image || makeFallbackThumbSvg(item.name);
    img.onerror = () => { img.src = makeFallbackThumbSvg(item.name); };

    const info = document.createElement('div');
    info.className = 'search-info';

    const title = document.createElement('div');
    title.className = 'search-title';
    title.textContent = item.name;

    const sub = document.createElement('div');
    sub.className = 'search-sub';
    sub.textContent = [
      item.year,
      item.network,
      item.rating ? `★ ${item.rating}` : '',
      item.genres?.[0] || ''
    ].filter(Boolean).join(' · ');

    info.append(title, sub);

    const pill = document.createElement('span');
    pill.className = 'add-pill';
    pill.textContent = selected ? '✓ Added' : '+ Add';

    btn.append(img, info, pill);
    btn.addEventListener('click', () => {
      sound.tap();
      toggleShowSelection(item);
    });

    els.searchResults.appendChild(btn);
  }
  els.searchResults.hidden = false;
}

function handleSearchInput() {
  const q = els.showSearchInput.value.trim();
  els.btnClearSearch.hidden = q.length === 0;
  clearTimeout(searchTimer);

  if (q.length < 2) {
    if (searchAbort) searchAbort.abort();
    els.searchResults.hidden = true;
    els.searchStatus.hidden = true;
    return;
  }

  els.searchStatus.hidden = false;
  els.searchStatus.textContent = 'Searching TVMaze…';

  searchTimer = setTimeout(async () => {
    if (searchAbort) searchAbort.abort();
    searchAbort = new AbortController();
    try {
      const { results, offlineFallback } = await searchShows(q, searchAbort.signal);
      renderSearchResults(results, offlineFallback);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      els.searchStatus.hidden = false;
      els.searchStatus.textContent = 'Search paused — try again in a moment.';
    }
  }, 280);
}

// Players Setup (1P Solo through 4P Pass & Play)
const savedPlayerNames = ['Player 1', 'Player 2', 'Player 3', 'Player 4'];

function setPlayerCount(count) {
  const target = Math.max(1, Math.min(4, Number(count)));
  state.players.forEach((p, i) => {
    if (p.name && p.name.trim()) savedPlayerNames[i] = p.name;
  });

  state.players = Array.from({ length: target }, (_, i) => ({
    name: savedPlayerNames[i] || `Player ${i + 1}`,
    color: PLAYER_PALETTE[i].color,
    tint: PLAYER_PALETTE[i].tint
  }));

  document.querySelectorAll('.count-pill').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(Number(btn.dataset.players) === target));
  });

  syncSoloModeUI();
  renderPlayersSetup();
  updateStartButton();
}

function syncSoloModeUI() {
  const isSolo = state.players.length === 1;
  els.playersModeMeta.textContent = isSolo
    ? 'Solo · No phone handoff'
    : `Pass & Play · ${state.players.length} players`;

  const sabotageBtn = document.querySelector('.mode-card[data-mode="sabotage"]');
  if (sabotageBtn) {
    sabotageBtn.disabled = isSolo;
    const desc = sabotageBtn.querySelector('.mode-desc');
    if (desc) desc.textContent = isSolo ? 'Requires 2+ players' : "Pick your rival's category";
    if (isSolo && state.mode === 'sabotage') {
      state.mode = 'duel';
      document.querySelectorAll('.mode-card').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.mode === 'duel'));
      });
      els.modeHintLabel.textContent = '20s clock + Final Wager';
    }
  }
}

function renderPlayersSetup() {
  els.playersList.replaceChildren();
  const isSolo = state.players.length === 1;
  state.players.forEach((player, idx) => {
    const row = document.createElement('div');
    row.className = 'player-row';

    const dot = document.createElement('span');
    dot.className = 'player-dot';
    dot.style.background = player.color;
    dot.textContent = getInitials(player.name);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'player-input';
    input.value = player.name;
    input.maxLength = 18;
    input.placeholder = isSolo ? 'Your Name' : `Player ${idx + 1}`;
    input.setAttribute('aria-label', isSolo ? 'Your name' : `Player ${idx + 1} name`);
    input.addEventListener('input', (e) => {
      player.name = e.target.value;
      savedPlayerNames[idx] = player.name;
      dot.textContent = getInitials(player.name || `P${idx + 1}`);
    });
    input.addEventListener('blur', () => {
      if (!player.name.trim()) {
        player.name = `Player ${idx + 1}`;
        savedPlayerNames[idx] = player.name;
        input.value = player.name;
        dot.textContent = getInitials(player.name);
      }
    });

    row.append(dot, input);
    els.playersList.appendChild(row);
  });
}

/* ============================================================
   MATCH START, HANDOFF SHIELD, SABOTAGE & FINAL WAGER
   ============================================================ */
async function startMatch(keepUsedIds = false) {
  if (state.selectedShowIds.length === 0) return;

  // Ensure every selected show is fully loaded
  const loadedShows = [];
  for (const id of state.selectedShowIds) {
    try {
      const full = await fetchFullShow(id);
      loadedShows.push(full);
    } catch {
      // Skip any failed show
    }
  }

  if (loadedShows.length === 0) {
    showToast('Could not load TVMaze show data. Please select another show.');
    return;
  }

  const pool = buildQuestionPool(loadedShows);
  if (pool.length < 4) {
    showToast('Not enough trivia data for that show alone — add one more TV series!');
    return;
  }

  if (!keepUsedIds) {
    state.usedIds = new Set();
  }
  state.pool = pool;
  state.matchPlayers = state.players.map((p, idx) => ({
    id: idx,
    name: p.name.trim() || `Player ${idx + 1}`,
    color: p.color,
    tint: p.tint,
    score: 0,
    streak: 0,
    bestStreak: 0,
    correctCount: 0,
    totalCount: 0,
    totalSpeedMs: 0,
    usedFifty: false,
    usedHint: false
  }));
  state.turnIndex = 0;
  state.totalTurns = state.matchPlayers.length * state.roundsPerPlayer;
  state.lastShowId = null;
  state.lastBadge = null;
  state.history = [];
  state.sabotagedCategory = null;
  state.sabotagedBy = null;

  sound.handoff();
  triggerHaptic(18);
  prepareTurn();
}

function getCurrentPlayer() {
  return state.matchPlayers[state.turnIndex % state.matchPlayers.length];
}

function getPreviousPlayer() {
  const n = state.matchPlayers.length;
  return state.matchPlayers[(state.turnIndex - 1 + n) % n];
}

function getCurrentRoundNumber() {
  return Math.floor(state.turnIndex / state.matchPlayers.length) + 1;
}

function isFinalRound() {
  return getCurrentRoundNumber() === state.roundsPerPlayer;
}

function renderMiniScoreboard(activePlayerId) {
  els.handoffScoreboard.replaceChildren();
  for (const p of state.matchPlayers) {
    const pill = document.createElement('div');
    pill.className = `score-pill${p.id === activePlayerId ? ' is-turn' : ''}`;

    const nameWrap = document.createElement('span');
    nameWrap.className = 'score-pill-name';
    const sw = document.createElement('span');
    sw.className = 'score-swatch';
    sw.style.background = p.color;
    const nm = document.createElement('span');
    nm.textContent = p.name;
    nameWrap.append(sw, nm);

    const pts = document.createElement('span');
    pts.className = 'score-pill-pts tabular';
    pts.textContent = `${p.score}`;

    pill.append(nameWrap, pts);
    els.handoffScoreboard.appendChild(pill);
  }
}

function prepareTurn() {
  stopTimer();
  const nextPlayer = getCurrentPlayer();
  const isSolo = state.matchPlayers.length === 1;
  state.pendingQuestion = null;
  state.currentWager = 0;
  state.answered = false;
  state.sabotagedCategory = null;
  state.sabotagedBy = null;

  const roundNum = getCurrentRoundNumber();
  els.handoffRoundBadge.textContent = isSolo
    ? `Question ${roundNum} of ${state.roundsPerPlayer}`
    : `Round ${roundNum} of ${state.roundsPerPlayer}`;

  // Solo mode skips the Pass-the-Phone shield (shows Final Wager on the last turn if score > 0)
  if (isSolo) {
    setPlayerTheme(nextPlayer);
    if (isFinalRound() && state.mode === 'duel' && nextPlayer.score > 0) {
      renderMiniScoreboard(nextPlayer.id);
      els.handoffAvatar.textContent = getInitials(nextPlayer.name);
      els.sabotagePanel.hidden = true;
      els.btnRevealTurn.hidden = false;
      enterWagerStage(nextPlayer);
      setActiveScreen(els.screenHandoff);
      return;
    }
    revealQuestion();
    return;
  }

  // In Sabotage mode, the player holding the phone picks the NEXT player's category trap first!
  if (state.mode === 'sabotage') {
    const picker = getPreviousPlayer();
    state.handoffStage = 'sabotage';
    setPlayerTheme(picker);
    renderMiniScoreboard(picker.id);
    renderSabotageStage(picker, nextPlayer);
    setActiveScreen(els.screenHandoff);
    return;
  }

  state.handoffStage = 'pass';
  setPlayerTheme(nextPlayer);
  renderMiniScoreboard(nextPlayer.id);
  renderPassStage(nextPlayer);
  setActiveScreen(els.screenHandoff);
}

function renderSabotageStage(picker, target) {
  els.handoffAvatar.textContent = getInitials(picker.name);
  els.handoffKicker.textContent = `${picker.name}'s Sabotage Pick`;
  els.handoffTitle.textContent = `Trap ${target.name}`;
  els.handoffNote.textContent = `Before passing the phone, secretly pick the category ${target.name} has to answer next.`;
  els.handoffMetaRow.replaceChildren();
  els.wagerPanel.hidden = true;
  els.sabotagePanel.hidden = false;
  els.btnRevealTurn.hidden = true;

  const counts = getAvailableCategories(state.pool, state.usedIds);
  const choices = [
    { key: 'Cast', title: 'Cast & Roles', desc: 'Actors & characters', count: counts.Cast },
    { key: 'Episodes', title: 'Episodes', desc: 'Plots, seasons & ratings', count: counts.Episodes },
    { key: 'Show Vault', title: 'Show Vault', desc: 'Networks, years & lore', count: counts['Show Vault'] },
    { key: 'Any', title: "Dealer's Choice", desc: 'Wildcard TVMaze pick', count: 99 }
  ];

  els.sabotageGrid.replaceChildren();
  for (const ch of choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sabotage-btn';
    btn.disabled = ch.count === 0;

    const strong = document.createElement('strong');
    strong.textContent = ch.title;
    const span = document.createElement('span');
    span.textContent = ch.count === 0 ? 'No cards left' : ch.desc;

    btn.append(strong, span);
    btn.addEventListener('click', () => {
      sound.handoff();
      triggerHaptic(15);
      state.sabotagedCategory = ch.key;
      state.sabotagedBy = picker.name;
      state.handoffStage = 'pass';
      setPlayerTheme(target);
      renderMiniScoreboard(target.id);
      renderPassStage(target);
    });
    els.sabotageGrid.appendChild(btn);
  }
}

function renderPassStage(player) {
  els.handoffAvatar.textContent = getInitials(player.name);
  els.handoffKicker.textContent = isFinalRound() && state.mode === 'duel' ? 'Final Round · Pass the Phone' : 'Pass the Phone';
  els.handoffTitle.textContent = `${player.name}'s Turn`;
  els.handoffNote.textContent = `Hand the phone to ${player.name}. Keep the screen private until it's in their hands.`;

  els.handoffMetaRow.replaceChildren();
  const tags = [];
  if (player.streak >= 2) {
    const mult = player.streak >= 3 ? '2×' : '1.5×';
    tags.push(`🔥 ${player.streak} Streak (${mult} pts)`);
  }
  if (state.sabotagedCategory) {
    const label = state.sabotagedCategory === 'Any' ? "Dealer's Choice" : state.sabotagedCategory;
    tags.push(`🎯 ${state.sabotagedBy} chose ${label}`);
  }
  if (isFinalRound() && state.mode === 'duel' && player.score > 0) {
    tags.push('⚡ Final Wager Ready');
  }
  if (state.mode === 'couch') {
    tags.push('☕ Untimed Couch Mode');
  }

  for (const text of tags) {
    const tag = document.createElement('span');
    tag.className = 'meta-tag';
    tag.textContent = text;
    els.handoffMetaRow.appendChild(tag);
  }
  els.handoffMetaRow.hidden = tags.length === 0;

  els.sabotagePanel.hidden = true;
  els.wagerPanel.hidden = true;
  els.btnRevealTurn.hidden = false;
  els.btnRevealTurn.textContent =
    isFinalRound() && state.mode === 'duel' && player.score > 0
      ? `I'm ${player.name} — Set Final Wager`
      : `I'm ${player.name} — Reveal Question`;
}

function enterWagerStage(player) {
  const question = drawQuestion(state.pool, state.usedIds, {
    category: state.sabotagedCategory,
    lastShowId: state.lastShowId,
    lastBadge: state.lastBadge
  });
  state.pendingQuestion = question;
  state.handoffStage = 'wager';

  els.handoffKicker.textContent = 'Series Finale · Final Wager';
  els.handoffTitle.textContent = `Risk Your Score, ${player.name}`;
  els.handoffNote.textContent = 'Correct adds your wager. Miss loses it. Choose before seeing the question.';
  els.handoffMetaRow.replaceChildren();

  els.wagerPreview.replaceChildren();
  const prevLine = document.createElement('div');
  prevLine.textContent = 'Upcoming Topic: ';
  const strong = document.createElement('strong');
  strong.textContent = `${question.showName} · ${question.badge}`;
  prevLine.appendChild(strong);
  els.wagerPreview.appendChild(prevLine);

  const wagers = [
    { label: 'Safe', pct: 0, pts: 0 },
    { label: '25%', pct: 0.25, pts: Math.max(50, Math.round((player.score * 0.25) / 10) * 10) },
    { label: '50%', pct: 0.5, pts: Math.max(100, Math.round((player.score * 0.5) / 10) * 10) },
    { label: 'ALL IN', pct: 1, pts: player.score }
  ];
  // Cap wager at player.score
  wagers.forEach((w) => { w.pts = Math.min(player.score, w.pts); });
  state.currentWager = wagers[1].pts;

  els.wagerGrid.replaceChildren();
  wagers.forEach((w, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wager-btn';
    btn.setAttribute('aria-pressed', String(idx === 1));

    const strongLbl = document.createElement('strong');
    strongLbl.textContent = w.label;
    const ptsLbl = document.createElement('span');
    ptsLbl.className = 'tabular';
    ptsLbl.textContent = w.pts === 0 ? '0 pts' : `${w.pts}`;

    btn.append(strongLbl, ptsLbl);
    btn.addEventListener('click', () => {
      sound.tap();
      state.currentWager = w.pts;
      els.wagerGrid.querySelectorAll('.wager-btn').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      btn.setAttribute('aria-pressed', 'true');
      els.btnRevealTurn.textContent =
        w.pts > 0 ? `Lock ${w.pts} pt Wager & Reveal` : 'Play Safe & Reveal Question';
    });
    els.wagerGrid.appendChild(btn);
  });

  els.wagerPanel.hidden = false;
  els.btnRevealTurn.textContent = `Lock ${state.currentWager} pt Wager & Reveal`;
}

/* ============================================================
   ACTIVE QUESTION, TIMERS, LIFELINES & REVEAL
   ============================================================ */
function revealQuestion() {
  const player = getCurrentPlayer();
  const question =
    state.pendingQuestion ||
    drawQuestion(state.pool, state.usedIds, {
      category: state.sabotagedCategory,
      lastShowId: state.lastShowId,
      lastBadge: state.lastBadge
    });

  if (!question) {
    finishMatch();
    return;
  }

  state.pendingQuestion = question;
  state.lastShowId = question.showId;
  state.lastBadge = question.badge;
  state.answered = false;

  setPlayerTheme(player);
  const roundNum = getCurrentRoundNumber();
  const isSolo = state.matchPlayers.length === 1;
  els.questionRoundBadge.textContent =
    state.currentWager > 0
      ? `Final Wager · ${state.currentWager} pts`
      : isSolo
        ? `Question ${roundNum} of ${state.roundsPerPlayer}`
        : `Round ${roundNum} of ${state.roundsPerPlayer}`;

  els.qPlayerInitials.textContent = getInitials(player.name);
  els.qPlayerName.textContent = player.name;
  els.qPlayerScore.textContent = `· ${player.score} pts`;

  els.qShowThumb.src = question.showImage || makeFallbackThumbSvg(question.showName);
  els.qShowThumb.onerror = () => { els.qShowThumb.src = makeFallbackThumbSvg(question.showName); };
  els.qBadge.textContent = question.badge;
  els.qShowTitle.textContent = question.showName;
  els.qPrompt.textContent = question.prompt;

  if (question.excerpt) {
    els.qExcerpt.textContent = `“${question.excerpt}”`;
    els.qExcerpt.hidden = false;
  } else {
    els.qExcerpt.hidden = true;
  }

  els.qHintBanner.hidden = true;
  els.qHintBanner.textContent = '';

  // Lifelines (disabled on Final Wager for peak tension, enabled otherwise)
  const allowLifelines = state.currentWager === 0;
  els.lifelinesRow.hidden = !allowLifelines;
  els.btnFiftyFifty.disabled = player.usedFifty;
  els.btnFiftyFifty.textContent = player.usedFifty ? '50/50 Used' : '50/50 Cut';
  els.btnShowHint.disabled = player.usedHint;
  els.btnShowHint.textContent = player.usedHint ? 'Hint Used' : 'TVMaze Hint';

  // Render answer buttons
  els.optionsList.replaceChildren();
  question.options.forEach((optText, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'option-btn';
    btn.dataset.index = String(idx);

    const letter = document.createElement('span');
    letter.className = 'option-letter';
    letter.textContent = LETTERS[idx];

    const txt = document.createElement('span');
    txt.className = 'option-text';
    txt.textContent = optText;

    btn.append(letter, txt);
    btn.addEventListener('click', () => handleAnswer(idx));
    els.optionsList.appendChild(btn);
  });

  els.revealCard.hidden = true;
  els.questionNextFooter.hidden = true;

  setActiveScreen(els.screenQuestion);

  if (state.mode === 'couch') {
    els.timerChip.textContent = 'Untimed';
    els.timerChip.classList.remove('is-urgent');
    els.timerTrack.hidden = true;
    state.turnStartMs = performance.now();
  } else {
    els.timerTrack.hidden = false;
    startTimer();
  }
}

function startTimer() {
  stopTimer();
  state.turnStartMs = performance.now();
  state.lastWholeSec = TURN_SECONDS;
  els.timerChip.textContent = `${TURN_SECONDS}s`;
  els.timerChip.classList.remove('is-urgent');
  els.timerFill.classList.remove('is-urgent');
  els.timerFill.style.transform = 'scaleX(1)';

  state.timerId = setInterval(() => {
    if (state.answered) {
      stopTimer();
      return;
    }
    const elapsedSec = (performance.now() - state.turnStartMs) / 1000;
    const remaining = Math.max(0, TURN_SECONDS - elapsedSec);
    const whole = Math.ceil(remaining);
    const ratio = remaining / TURN_SECONDS;

    els.timerFill.style.transform = `scaleX(${ratio.toFixed(4)})`;

    if (whole !== state.lastWholeSec) {
      state.lastWholeSec = whole;
      els.timerChip.textContent = `${whole}s`;
      const urgent = whole <= 5 && whole > 0;
      els.timerChip.classList.toggle('is-urgent', urgent);
      els.timerFill.classList.toggle('is-urgent', urgent);
      if (urgent) sound.tick(true);
    }

    if (remaining <= 0) {
      stopTimer();
      handleAnswer(-1); // Time expired
    }
  }, 100);
}

function stopTimer() {
  if (state.timerId) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
}

function useFiftyFifty() {
  if (state.answered) return;
  const player = getCurrentPlayer();
  const question = state.pendingQuestion;
  if (player.usedFifty || !question) return;

  player.usedFifty = true;
  els.btnFiftyFifty.disabled = true;
  els.btnFiftyFifty.textContent = '50/50 Used';
  sound.lifeline();
  triggerHaptic(12);

  const wrongIndices = [0, 1, 2, 3].filter((i) => i !== question.correctIndex);
  // Pick 2 wrong answers to cut
  for (let i = wrongIndices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [wrongIndices[i], wrongIndices[j]] = [wrongIndices[j], wrongIndices[i]];
  }
  const toCut = new Set(wrongIndices.slice(0, 2));
  els.optionsList.querySelectorAll('.option-btn').forEach((btn) => {
    if (toCut.has(Number(btn.dataset.index))) {
      btn.classList.add('is-eliminated');
      btn.disabled = true;
    }
  });
}

function useShowHint() {
  if (state.answered) return;
  const player = getCurrentPlayer();
  const question = state.pendingQuestion;
  if (player.usedHint || !question) return;

  player.usedHint = true;
  els.btnShowHint.disabled = true;
  els.btnShowHint.textContent = 'Hint Used';
  sound.lifeline();
  triggerHaptic(12);

  els.qHintBanner.textContent = `💡 Hint: ${question.hint}`;
  els.qHintBanner.hidden = false;
}

function handleAnswer(selectedIdx) {
  if (state.answered) return;
  state.answered = true;
  stopTimer();

  const elapsedMs = Math.max(0, performance.now() - state.turnStartMs);
  const remainingSec = Math.max(0, TURN_SECONDS - elapsedMs / 1000);
  const player = getCurrentPlayer();
  const question = state.pendingQuestion;
  const isCorrect = selectedIdx === question.correctIndex;
  const timedOut = selectedIdx === -1;

  player.totalCount += 1;
  if (isCorrect) {
    player.correctCount += 1;
    player.streak += 1;
    player.bestStreak = Math.max(player.bestStreak, player.streak);
    player.totalSpeedMs += elapsedMs;
  } else {
    player.streak = 0;
  }

  let deltaPts = 0;
  let breakdown = '';

  if (state.currentWager > 0) {
    if (isCorrect) {
      deltaPts = state.currentWager;
      breakdown = `+${deltaPts} Wager Won!`;
    } else {
      deltaPts = -state.currentWager;
      breakdown = `${deltaPts} Wager Lost`;
    }
  } else if (isCorrect) {
    const base = 100;
    const speedBonus = state.mode === 'couch' ? 25 : Math.round((remainingSec / TURN_SECONDS) * 50);
    const mult = player.streak >= 3 ? 2 : player.streak === 2 ? 1.5 : 1;
    deltaPts = Math.round((base + speedBonus) * mult);
    breakdown = mult > 1 ? `+${deltaPts} pts (${mult}× streak)` : `+${deltaPts} pts`;
  } else {
    deltaPts = 0;
    breakdown = timedOut ? 'Time up · +0 pts' : '+0 pts';
  }

  player.score = Math.max(0, player.score + deltaPts);
  els.qPlayerScore.textContent = `· ${player.score} pts`;

  if (isCorrect) {
    sound.correct(player.streak);
    triggerHaptic([14, 30, 18]);
  } else {
    sound.wrong();
    triggerHaptic(40);
  }

  // Style option buttons
  els.optionsList.querySelectorAll('.option-btn').forEach((btn) => {
    const idx = Number(btn.dataset.index);
    btn.disabled = true;
    if (idx === question.correctIndex) {
      btn.classList.add('is-correct');
    } else if (idx === selectedIdx) {
      btn.classList.add('is-wrong');
    } else if (!btn.classList.contains('is-eliminated')) {
      btn.classList.add('is-dimmed');
    }
  });

  els.btnFiftyFifty.disabled = true;
  els.btnShowHint.disabled = true;

  // Record history for recap
  state.history.push({
    round: getCurrentRoundNumber(),
    playerName: player.name,
    playerColor: player.color,
    showName: question.showName,
    prompt: question.prompt,
    correctAnswer: question.options[question.correctIndex],
    pickedAnswer: timedOut ? 'No answer (time up)' : question.options[selectedIdx],
    isCorrect,
    deltaPts
  });

  // Show TVMaze Dossier Reveal Card
  els.revealVerdict.textContent = isCorrect
    ? player.streak >= 3
      ? `On Fire! (${player.streak} in a row)`
      : 'Nailed It!'
    : timedOut
      ? "Time's Up!"
      : 'Not Quite!';
  els.revealVerdict.className = `reveal-verdict ${isCorrect ? 'is-correct' : 'is-wrong'}`;
  els.revealPts.textContent = breakdown;
  els.revealFact.textContent = question.fact;
  els.revealSource.textContent = `TVMaze Dossier · ${question.meta}`;
  els.revealCard.hidden = false;

  // Next button copy
  const isLastTurn = state.turnIndex + 1 >= state.totalTurns;
  const isSolo = state.matchPlayers.length === 1;
  if (isLastTurn) {
    els.btnNextTurn.textContent = 'See Final Results →';
  } else if (isSolo) {
    const nextIsWager = state.turnIndex + 2 === state.totalTurns && state.mode === 'duel' && player.score > 0;
    els.btnNextTurn.textContent = nextIsWager ? 'Final Wager →' : 'Next Question →';
  } else {
    const nextPlayer = state.matchPlayers[(state.turnIndex + 1) % state.matchPlayers.length];
    els.btnNextTurn.textContent =
      state.mode === 'sabotage'
        ? `Pick ${nextPlayer.name}'s Trap →`
        : `Pass Phone to ${nextPlayer.name} →`;
  }
  els.questionNextFooter.hidden = false;

  // Scroll smoothly so reveal card is comfortably visible on compact iPhones
  requestAnimationFrame(() => {
    els.revealCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
}

function advanceTurn() {
  sound.tap();
  state.turnIndex += 1;
  if (state.turnIndex >= state.totalTurns) {
    finishMatch();
  } else {
    prepareTurn();
  }
}

/* ============================================================
   FINALE & VICTORY PODIUM + CONFETTI
   ============================================================ */
function finishMatch() {
  stopTimer();
  sound.fanfare();
  triggerHaptic([20, 40, 20, 40, 35]);

  const ranked = [...state.matchPlayers].sort(
    (a, b) => b.score - a.score || b.correctCount - a.correctCount || b.bestStreak - a.bestStreak
  );
  const topScore = ranked[0].score;
  const winners = ranked.filter((p) => p.score === topScore);
  const isSolo = state.matchPlayers.length === 1;

  if (isSolo) {
    const solo = ranked[0];
    const acc = Math.round((solo.correctCount / Math.max(1, solo.totalCount)) * 100);
    let best = 0;
    try { best = Number(localStorage.getItem('airtime_solo_best') || '0'); } catch {}
    const isNewBest = solo.score > 0 && solo.score > best;
    if (isNewBest) {
      best = solo.score;
      try { localStorage.setItem('airtime_solo_best', String(best)); } catch {}
    }
    const rankTitle = acc >= 90 ? 'Showrunner · S-Rank' : acc >= 75 ? 'Executive Producer · A-Rank' : acc >= 50 ? 'Series Regular · B-Rank' : 'Pilot Viewer';
    els.winnerKicker.textContent = isNewBest ? '★ New Solo Personal Best!' : rankTitle;
    els.winnerName.textContent = `${solo.score} pts`;
    els.winnerSub.textContent = `${solo.name} · ${solo.correctCount}/${solo.totalCount} correct (${acc}%)${best > 0 && !isNewBest ? ` · Best: ${best}` : ''}`;
  } else if (winners.length > 1) {
    els.winnerKicker.textContent = 'Photo Finish';
    els.winnerName.textContent = "It's a Tie!";
    els.winnerSub.textContent = `${winners.map((w) => w.name).join(' & ')} both finished with ${topScore} pts`;
  } else {
    els.winnerKicker.textContent = 'Series Champion';
    els.winnerName.textContent = winners[0].name;
    const acc = Math.round((winners[0].correctCount / Math.max(1, winners[0].totalCount)) * 100);
    els.winnerSub.textContent = `Won with ${winners[0].score} pts · ${acc}% accuracy across ${state.totalTurns} turns`;
  }

  // Standings
  els.standingsList.replaceChildren();
  ranked.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = `standing-row${p.score === topScore ? ' is-winner' : ''}`;

    const rank = document.createElement('span');
    rank.className = 'standing-rank tabular';
    rank.textContent = `#${idx + 1}`;

    const info = document.createElement('div');
    info.className = 'standing-info';

    const nm = document.createElement('div');
    nm.className = 'standing-name';
    const sw = document.createElement('span');
    sw.className = 'score-swatch';
    sw.style.background = p.color;
    const txt = document.createElement('span');
    txt.textContent = p.name;
    nm.append(sw, txt);

    const stats = document.createElement('div');
    stats.className = 'standing-stats tabular';
    const acc = Math.round((p.correctCount / Math.max(1, p.totalCount)) * 100);
    stats.textContent = `${p.correctCount}/${p.totalCount} correct (${acc}%) · Best streak ${p.bestStreak}`;

    info.append(nm, stats);

    const score = document.createElement('span');
    score.className = 'standing-score tabular';
    score.textContent = String(p.score);

    row.append(rank, info, score);
    els.standingsList.appendChild(row);
  });

  // Superlative Awards
  els.awardsRow.replaceChildren();
  const awards = [];

  const streakLeader = [...state.matchPlayers].sort((a, b) => b.bestStreak - a.bestStreak)[0];
  awards.push({
    label: 'Hot Streak',
    winner: streakLeader.bestStreak > 0 ? streakLeader.name : '—',
    detail: streakLeader.bestStreak > 0 ? `${streakLeader.bestStreak} answers in a row` : 'No streaks yet'
  });

  const withSpeed = state.matchPlayers
    .filter((p) => p.correctCount > 0)
    .map((p) => ({ p, avgSec: p.totalSpeedMs / p.correctCount / 1000 }))
    .sort((a, b) => a.avgSec - b.avgSec);
  if (withSpeed.length > 0) {
    awards.push({
      label: 'Fastest Trigger',
      winner: withSpeed[0].p.name,
      detail: `Avg ${withSpeed[0].avgSec.toFixed(1)}s per hit`
    });
  } else {
    awards.push({ label: 'Plot Twist', winner: 'Tough Deck!', detail: 'Ready for a rematch' });
  }

  for (const aw of awards) {
    const card = document.createElement('div');
    card.className = 'award-card';
    const lbl = document.createElement('div');
    lbl.className = 'award-label';
    lbl.textContent = aw.label;
    const win = document.createElement('div');
    win.className = 'award-winner';
    win.textContent = aw.winner;
    const det = document.createElement('div');
    det.className = 'award-detail';
    det.textContent = aw.detail;
    card.append(lbl, win, det);
    els.awardsRow.appendChild(card);
  }

  // Recap list
  els.recapCount.textContent = `${state.history.length} turns`;
  els.recapList.replaceChildren();
  for (const h of state.history) {
    const item = document.createElement('div');
    item.className = 'recap-item';

    const top = document.createElement('div');
    top.className = 'recap-item-top';
    const left = document.createElement('span');
    left.textContent = `${h.playerName} · ${h.showName}`;
    left.style.color = h.playerColor;
    const right = document.createElement('span');
    right.className = 'tabular';
    right.textContent = h.isCorrect ? `✓ ${h.deltaPts >= 0 ? '+' : ''}${h.deltaPts}` : `✕ ${h.deltaPts}`;
    right.style.color = h.isCorrect ? 'var(--correct)' : 'var(--wrong)';
    top.append(left, right);

    const q = document.createElement('div');
    q.className = 'recap-item-q';
    q.textContent = h.prompt;

    const a = document.createElement('div');
    a.className = 'recap-item-a';
    a.textContent = h.isCorrect
      ? `Answer: ${h.correctAnswer}`
      : `Picked: ${h.pickedAnswer} · Correct: ${h.correctAnswer}`;

    item.append(top, q, a);
    els.recapList.appendChild(item);
  }

  setActiveScreen(els.screenResults);
  launchConfetti();
}

function launchConfetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = els.confettiCanvas;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rect = els.screenResults.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);

  const colors = ['#e8b55a', '#35c4b5', '#ee7c59', '#f5ead6', '#69c287'];
  const pieces = Array.from({ length: 56 }, () => ({
    x: rect.width * 0.5 + (Math.random() - 0.5) * 140,
    y: 40 + Math.random() * 40,
    vx: (Math.random() - 0.5) * 7,
    vy: -Math.random() * 5 - 2,
    w: 5 + Math.random() * 6,
    h: 8 + Math.random() * 6,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.2,
    color: colors[Math.floor(Math.random() * colors.length)],
    life: 1
  }));

  let frame = 0;
  function step() {
    ctx.clearRect(0, 0, rect.width, rect.height);
    let alive = false;
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.16;
      p.vx *= 0.99;
      p.rot += p.vrot;
      p.life -= 0.009;
      if (p.life > 0 && p.y < rect.height + 20) {
        alive = true;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
    }
    frame++;
    if (alive && frame < 160) requestAnimationFrame(step);
    else ctx.clearRect(0, 0, rect.width, rect.height);
  }
  requestAnimationFrame(step);
}

/* ============================================================
   EVENT BINDINGS & BOOTSTRAP
   ============================================================ */
function syncSoundButtons() {
  const on = sound.enabled;
  [els.btnSoundToggle, els.btnSoundInGame].forEach((btn) => {
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? 'Sound On' : 'Sound Muted';
  });
}

function bindEvents() {
  // Sound & rules modal
  [els.btnSoundToggle, els.btnSoundInGame].forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.toggle();
      syncSoundButtons();
      showToast(sound.enabled ? 'Sound effects on' : 'Sound effects muted');
    });
  });

  els.btnHowToPlay.addEventListener('click', () => {
    sound.tap();
    els.rulesDialog.showModal();
  });
  setupModal(els.rulesDialog, els.btnCloseRules);

  // Live TVMaze Search
  els.showSearchInput.addEventListener('input', handleSearchInput);
  els.btnClearSearch.addEventListener('click', () => {
    sound.tap();
    els.showSearchInput.value = '';
    els.btnClearSearch.hidden = true;
    els.searchResults.hidden = true;
    els.searchStatus.hidden = true;
    els.showSearchInput.focus();
  });

  // Player count selector (1P Solo through 4P Pass & Play)
  document.querySelectorAll('.count-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.tap();
      setPlayerCount(Number(btn.dataset.players));
    });
  });

  // Mode selector
  const modeHints = {
    duel: '20s clock + Final Wager',
    sabotage: 'Pick your rival’s category each turn',
    couch: 'Untimed, relaxed trivia pace'
  };
  document.querySelectorAll('.mode-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      sound.tap();
      state.mode = btn.dataset.mode;
      document.querySelectorAll('.mode-card').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      els.modeHintLabel.textContent = modeHints[state.mode];
    });
  });

  // Rounds selector
  document.querySelectorAll('.round-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.tap();
      state.roundsPerPlayer = Number(btn.dataset.rounds);
      document.querySelectorAll('.round-pill').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      updateStartButton();
    });
  });

  // Start Match
  els.btnStartMatch.addEventListener('click', () => startMatch(false));

  // Handoff Reveal / Wager transition
  els.btnRevealTurn.addEventListener('click', () => {
    sound.tap();
    triggerHaptic(14);
    const player = getCurrentPlayer();
    if (state.handoffStage === 'pass' && isFinalRound() && state.mode === 'duel' && player.score > 0) {
      enterWagerStage(player);
    } else {
      revealQuestion();
    }
  });

  // Lifelines
  els.btnFiftyFifty.addEventListener('click', useFiftyFifty);
  els.btnShowHint.addEventListener('click', useShowHint);

  // Next Turn
  els.btnNextTurn.addEventListener('click', advanceTurn);

  // Quit to Lobby
  const quitMatch = () => {
    sound.tap();
    stopTimer();
    setActiveScreen(els.screenLobby);
  };
  els.btnQuitFromHandoff.addEventListener('click', quitMatch);
  els.btnQuitFromQuestion.addEventListener('click', quitMatch);

  // Finale actions
  els.btnRematch.addEventListener('click', () => startMatch(true));
  els.btnBackToLobby.addEventListener('click', () => {
    sound.tap();
    setActiveScreen(els.screenLobby);
  });
}

function init() {
  initStarterMeta();
  renderStarterCarousel();
  renderSelectedDeck();
  syncSoloModeUI();
  renderPlayersSetup();
  syncSoundButtons();
  bindEvents();
}

init();
