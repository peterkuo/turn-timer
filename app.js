'use strict';

const el = id => document.getElementById(id);
const PREFS_KEY = 'turn-timer.prefs';
const SESSION_KEY = 'turn-timer.session';
const LANG_KEY = 'turn-timer.language';
const CANONICAL_URL = 'https://peterkuo.github.io/turn-timer/';
const POOL_PRESETS = [60, 180, 300, 600, 900];
const TURN_PRESETS = [30, 45, 60, 120, 180, 300];
const INC_PRESETS = [0, 5, 10, 15, 30];

const languageSelect = el('language');
const helpDialog = el('helpDialog');
const statsDialog = el('statsDialog');
const toast = el('toast');

let toastTimer = 0;
let rafId = 0;
let bgTimerId = 0;
let wakeLock = null;
let audioCtx = null;
let confirmAction = null;
let confirmTimer = 0;
let lastStripSig = '';
let lastSaveMs = 0;

let choice = matchLanguage(new URLSearchParams(location.search).get('lang'));
try { choice ||= matchLanguage(localStorage.getItem(LANG_KEY)); } catch {}

function currentLang() {
  return choice || detectLanguage(navigator.languages, navigator.language);
}

function dict() {
  return messages[currentLang()] || messages.en;
}

function fmtTemplate(str, map) {
  return String(str ?? '').replace(/\{(\w+)\}/g, (_, k) => (k in map ? String(map[k]) : ''));
}

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return TurnTimerCore.defaultPrefs();
    return TurnTimerCore.sanitizePrefs(JSON.parse(raw));
  } catch {
    return TurnTimerCore.defaultPrefs();
  }
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {}
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return TurnTimerCore.restoreSession(JSON.parse(raw));
  } catch {
    return null;
  }
}

function saveSession(force = false) {
  if (!session) return;
  const now = Date.now();
  if (!force && now - lastSaveMs < 1500) return;
  lastSaveMs = now;
  try {
    const snap = TurnTimerCore.serializeSession(session, now);
    if (snap) localStorage.setItem(SESSION_KEY, JSON.stringify(snap));
  } catch {}
}

function clearSavedSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {}
}

let prefs = loadPrefs();
let session = loadSession();

// Exposed globally for site.js update reload safety check.
function isSafeToReload() {
  return !session || session.phase === 'finished';
}
window.isSafeToReload = isSafeToReload;

function showToast(message, durationMs = 1800) {
  if (!toast) return;
  clearTimeout(toastTimer);
  toast.textContent = String(message ?? '');
  if (typeof toast.showPopover === 'function') {
    try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
    try { toast.showPopover(); } catch {}
  }
  toast.classList.add('show');
  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
    if (typeof toast.hidePopover === 'function') {
      try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
    }
  }, durationMs);
}

// Gentle Web Audio chime synthesizer (zero external audio files).
function ensureAudio() {
  if (!prefs.soundEnabled) return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  } catch {
    return null;
  }
}

function suspendAudio() {
  if (audioCtx && audioCtx.state === 'running') {
    try { audioCtx.suspend().catch(() => {}); } catch {}
  }
}

function closeAudio() {
  if (audioCtx) {
    try { audioCtx.close().catch(() => {}); } catch {}
    audioCtx = null;
  }
}

function playTone(freq, startOffset, duration, gainPeak, type = 'sine') {
  const ctx = ensureAudio();
  if (!ctx || ctx.state !== 'running') return;
  try {
    const t0 = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  } catch {}
}

function playCue(cue) {
  if (!prefs.soundEnabled || !cue) return;
  if (cue === 'warn10') {
    playTone(587.33, 0, 0.16, 0.11, 'triangle');
  } else if (cue === 'tick') {
    playTone(698.46, 0, 0.09, 0.09, 'sine');
  } else if (cue === 'timeup') {
    playTone(523.25, 0, 0.28, 0.15, 'triangle');
    playTone(392.0, 0.16, 0.42, 0.14, 'sine');
  } else if (cue === 'next') {
    playTone(493.88, 0, 0.06, 0.055, 'sine');
  }
}

async function syncWakeLock() {
  const want = Boolean(session && session.phase === 'running' && document.visibilityState === 'visible');
  if (want) {
    if (!wakeLock && navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
      try {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; }, { once: true });
      } catch {
        wakeLock = null;
      }
    }
  } else if (wakeLock) {
    const lock = wakeLock;
    wakeLock = null;
    try { await lock.release(); } catch {}
  }
}

function playerDefaultName(index) {
  return fmtTemplate(dict().playerDefault, { n: index + 1 });
}

function formatPreset(seconds) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds % 60 === 0) return `${seconds / 60}m`;
  return `${Math.floor(seconds / 60)}m${seconds % 60}s`;
}

function renderSoundState() {
  const pressed = prefs.soundEnabled ? 'true' : 'false';
  el('soundToggleSetup').setAttribute('aria-pressed', pressed);
  el('soundTogglePlay').setAttribute('aria-pressed', pressed);
  el('soundTogglePlay').setAttribute('aria-label', prefs.soundEnabled ? dict().soundOn : dict().soundOff);
  el('soundToggleSetupLabel').textContent = prefs.soundEnabled ? dict().soundOn : dict().soundOff;
}

function renderSetup() {
  const t = dict();
  const isPool = prefs.mode === 'pool';
  el('modePoolBtn').setAttribute('aria-pressed', String(isPool));
  el('modeTurnBtn').setAttribute('aria-pressed', String(!isPool));
  el('modeHint').textContent = isPool ? t.modePoolHint : t.modeTurnHint;
  el('incrementBlock').hidden = !isPool;

  const activeSeconds = isPool ? prefs.baseSeconds : prefs.turnSeconds;
  el('timePreview').textContent = TurnTimerCore.formatClock(activeSeconds * 1000, { mode: 'elapsed' });
  el('incPreview').textContent = `+${prefs.incrementSeconds}s`;

  const timePresets = el('timePresets');
  timePresets.replaceChildren();
  for (const sec of isPool ? POOL_PRESETS : TURN_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.dir = 'ltr';
    btn.textContent = formatPreset(sec);
    btn.setAttribute('aria-pressed', String(activeSeconds === sec));
    btn.onclick = () => {
      if (prefs.mode === 'pool') prefs.baseSeconds = sec;
      else prefs.turnSeconds = sec;
      savePrefs();
      renderSetup();
    };
    timePresets.append(btn);
  }

  const incPresets = el('incPresets');
  incPresets.replaceChildren();
  for (const sec of INC_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.dir = 'ltr';
    btn.textContent = sec === 0 ? '0s' : `+${sec}s`;
    btn.setAttribute('aria-pressed', String(prefs.incrementSeconds === sec));
    btn.onclick = () => {
      prefs.incrementSeconds = sec;
      savePrefs();
      renderSetup();
    };
    incPresets.append(btn);
  }

  el('playerCountOut').textContent = String(prefs.playerCount);
  el('playersMinus').disabled = prefs.playerCount <= TurnTimerCore.MIN_PLAYERS;
  el('playersPlus').disabled = prefs.playerCount >= TurnTimerCore.MAX_PLAYERS;
  el('playersMinus').setAttribute('aria-label', t.removePlayer);
  el('playersPlus').setAttribute('aria-label', t.addPlayer);

  const grid = el('playerNamesGrid');
  grid.replaceChildren();
  for (let i = 0; i < prefs.playerCount; i++) {
    const chip = document.createElement('label');
    chip.className = 'name-chip';
    const dot = document.createElement('span');
    dot.className = 'chip-dot';
    dot.style.background = TurnTimerCore.PLAYER_COLORS[i % TurnTimerCore.PLAYER_COLORS.length].hex;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'name-input';
    input.maxLength = TurnTimerCore.MAX_NAME_LEN;
    input.value = prefs.playerNames[i] || '';
    input.placeholder = playerDefaultName(i);
    input.setAttribute('aria-label', playerDefaultName(i));
    input.oninput = () => {
      prefs.playerNames[i] = TurnTimerCore.cleanName(input.value);
      savePrefs();
    };
    chip.append(dot, input);
    grid.append(chip);
  }

  renderSoundState();
}

function adjustTime(deltaSec) {
  if (prefs.mode === 'pool') {
    prefs.baseSeconds = TurnTimerCore.clampInt(
      prefs.baseSeconds + deltaSec,
      TurnTimerCore.MIN_TIME_SECONDS,
      TurnTimerCore.MAX_BASE_SECONDS,
      prefs.baseSeconds
    );
  } else {
    prefs.turnSeconds = TurnTimerCore.clampInt(
      prefs.turnSeconds + deltaSec,
      TurnTimerCore.MIN_TIME_SECONDS,
      TurnTimerCore.MAX_TURN_SECONDS,
      prefs.turnSeconds
    );
  }
  savePrefs();
  renderSetup();
}

function renderPlayerStrip(snap) {
  if (!session || !snap) return;
  const sig = session.players.map((p, i) => {
    const remSec = i === snap.activeIndex
      ? Math.ceil(snap.remainingMs / 1000)
      : Math.ceil(p.remainingMs / 1000);
    return `${p.name}|${remSec}|${p.done ? 1 : 0}|${p.timedOut ? 1 : 0}|${i === snap.activeIndex ? 1 : 0}`;
  }).join(';');
  if (sig === lastStripSig) return;
  lastStripSig = sig;

  const strip = el('playerStrip');
  const t = dict();
  strip.replaceChildren();
  session.players.forEach((p, idx) => {
    const color = TurnTimerCore.PLAYER_COLORS[p.colorIndex % TurnTimerCore.PLAYER_COLORS.length];
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'strip-chip';
    chip.setAttribute('role', 'listitem');
    chip.style.setProperty('--chip-color', color.hex);
    chip.style.setProperty('--chip-soft', color.soft);
    if (idx === snap.activeIndex) chip.classList.add('is-active');
    if (p.done) chip.classList.add('is-done');
    const remMs = idx === snap.activeIndex ? snap.remainingMs : p.remainingMs;
    const isOut = p.timedOut || (idx === snap.activeIndex && snap.isTimeUp);
    if (isOut) chip.classList.add('is-timeout');
    const nameEl = document.createElement('span');
    nameEl.className = 'strip-name';
    nameEl.textContent = p.name;
    const timeEl = document.createElement('span');
    timeEl.className = 'strip-time';
    timeEl.dir = 'ltr';
    timeEl.textContent = p.done ? t.doneTag : TurnTimerCore.formatClock(remMs);
    chip.setAttribute('aria-label', `${p.name} ${timeEl.textContent}`);
    chip.onclick = () => openStatsDialog();
    chip.append(nameEl, timeEl);
    strip.append(chip);
  });
}

function renderPlayFrame(nowMs = Date.now()) {
  if (!session || session.phase === 'finished') return;
  const t = dict();
  const snap = TurnTimerCore.getSnapshot(session, nowMs);
  if (!snap) return;

  const cue = TurnTimerCore.consumeSoundCue(session, nowMs);
  if (cue) playCue(cue);

  const color = TurnTimerCore.PLAYER_COLORS[snap.active.colorIndex % TurnTimerCore.PLAYER_COLORS.length];
  const pad = el('nextBtn');
  pad.style.setProperty('--active-color', color.hex);
  pad.classList.toggle('is-final-ten', snap.isFinalTen);
  pad.classList.toggle('is-time-up', snap.isTimeUp);
  pad.classList.toggle('is-paused', session.phase === 'paused');

  el('roundNum').textContent = String(session.round);
  el('activeCountNum').textContent = `${snap.activeCount}/${session.players.length}`;
  el('activePlayerName').textContent = snap.active.name;

  let badge = t.runningTag;
  if (session.phase === 'paused') badge = t.pausedTag;
  else if (snap.isTimeUp) badge = t.timeUpTag;
  else if (snap.isFinalTen) badge = t.finalTenTag;
  el('activeBadge').textContent = badge;

  el('clockDisplay').textContent = TurnTimerCore.formatClock(snap.remainingMs);

  const overtimeEl = el('overtimeDisplay');
  if (snap.isTimeUp && snap.overtimeMs >= 1000) {
    overtimeEl.hidden = false;
    overtimeEl.textContent = TurnTimerCore.formatClock(snap.overtimeMs, { mode: 'elapsed', prefix: '+' });
  } else {
    overtimeEl.hidden = true;
  }

  el('turnMetaDisplay').textContent = fmtTemplate(t.turnElapsed, {
    t: TurnTimerCore.formatClock(snap.turnElapsedMs, { mode: 'elapsed' })
  });

  const incTag = el('incTag');
  if (session.mode === 'pool' && session.incrementMs > 0) {
    incTag.hidden = false;
    incTag.textContent = `+${Math.round(session.incrementMs / 1000)}s`;
  } else {
    incTag.hidden = true;
  }

  el('padHint').textContent = session.phase === 'paused' ? t.tapResume : t.tapNext;
  el('progressFill').style.transform = `scaleX(${snap.ratio.toFixed(4)})`;

  const pauseBtn = el('pauseBtn');
  pauseBtn.classList.toggle('is-paused', session.phase === 'paused');
  el('pauseBtnLabel').textContent = session.phase === 'paused' ? t.resume : t.pause;

  renderPlayerStrip(snap);
  renderSoundState();
  if (statsDialog.open) renderStatsModal(nowMs);
  if (session.phase === 'running') saveSession(false);
}

function renderDoneView() {
  if (!session) return;
  const now = Date.now();
  el('doneTotalTime').textContent = TurnTimerCore.formatClock(session.totalElapsedMs, { mode: 'elapsed' });
  el('doneRounds').textContent = String(session.round);
  const body = el('doneTableBody');
  body.replaceChildren();
  const rows = TurnTimerCore.getStatsRows(session, now);
  for (const row of rows) {
    const tr = document.createElement('tr');
    const tdName = document.createElement('td');
    const cell = document.createElement('span');
    cell.className = 'player-cell';
    const dot = document.createElement('span');
    dot.className = 'chip-dot';
    dot.style.background = row.color.hex;
    const label = document.createElement('span');
    label.textContent = row.name;
    cell.append(dot, label);
    tdName.append(cell);

    const tdUsed = document.createElement('td');
    tdUsed.className = 'num-col';
    tdUsed.dir = 'ltr';
    tdUsed.textContent = TurnTimerCore.formatClock(row.usedMs, { mode: 'elapsed' });

    const tdTurns = document.createElement('td');
    tdTurns.className = 'num-col';
    tdTurns.dir = 'ltr';
    tdTurns.textContent = String(row.turns);

    const tdAvg = document.createElement('td');
    tdAvg.className = 'num-col';
    tdAvg.dir = 'ltr';
    tdAvg.textContent = row.turns > 0 ? TurnTimerCore.formatClock(row.avgMs, { mode: 'elapsed' }) : '—';

    tr.append(tdName, tdUsed, tdTurns, tdAvg);
    body.append(tr);
  }
}

function disarmConfirm() {
  clearTimeout(confirmTimer);
  confirmAction = null;
  const t = dict();
  el('restartSessionBtn').textContent = t.restart;
  el('endSessionBtn').textContent = t.backToSetup;
  el('confirmNote').hidden = true;
}

function renderStatsModal(nowMs = Date.now()) {
  if (!session) return;
  const t = dict();
  const snap = TurnTimerCore.getSnapshot(session, nowMs);
  el('modalTotalTime').textContent = TurnTimerCore.formatClock(
    snap ? snap.totalElapsedMs : session.totalElapsedMs,
    { mode: 'elapsed' }
  );
  const list = el('statsList');
  list.replaceChildren();
  const rows = TurnTimerCore.getStatsRows(session, nowMs);
  for (const row of rows) {
    const li = document.createElement('li');
    li.className = 'stats-item';
    if (row.done) li.classList.add('is-done');
    li.style.setProperty('--chip-color', row.color.hex);

    const info = document.createElement('div');
    info.className = 'stats-item-info';
    const nameEl = document.createElement('span');
    nameEl.className = 'stats-item-name';
    nameEl.textContent = row.name + (row.done ? ` · ${t.doneTag}` : '');
    const nums = document.createElement('span');
    nums.className = 'stats-item-nums';
    nums.dir = 'ltr';
    const usedText = TurnTimerCore.formatClock(row.usedMs, { mode: 'elapsed' });
    const remText = TurnTimerCore.formatClock(row.remainingMs);
    nums.textContent = `${t.colUsed} ${usedText} · ${row.turns}x · ${remText}`;
    info.append(nameEl, nums);

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'stats-item-btn';
    toggleBtn.textContent = row.done ? t.restorePlayer : t.finishPlayer;
    toggleBtn.onclick = () => {
      disarmConfirm();
      TurnTimerCore.togglePlayerDone(session, row.index, Date.now());
      lastStripSig = '';
      saveSession(true);
      if (session.phase === 'finished') {
        statsDialog.close();
      }
      renderView();
    };

    li.append(info, toggleBtn);
    list.append(li);
  }
}

function openStatsDialog() {
  if (!session) return;
  disarmConfirm();
  renderStatsModal(Date.now());
  if (!statsDialog.open) statsDialog.showModal();
}

function stopLoops() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (bgTimerId) {
    clearInterval(bgTimerId);
    bgTimerId = 0;
  }
}

function startLoops() {
  stopLoops();
  if (!session || session.phase !== 'running') return;
  if (document.visibilityState === 'visible') {
    const loop = () => {
      if (!session || session.phase !== 'running' || document.visibilityState !== 'visible') {
        rafId = 0;
        return;
      }
      renderPlayFrame(Date.now());
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  } else {
    bgTimerId = setInterval(() => {
      if (!session || session.phase !== 'running') {
        stopLoops();
        return;
      }
      const cue = TurnTimerCore.consumeSoundCue(session, Date.now());
      if (cue) playCue(cue);
    }, 250);
  }
}

function renderView() {
  const isSetup = !session;
  const isDone = Boolean(session && session.phase === 'finished');
  el('setupView').hidden = !isSetup;
  el('playView').hidden = isSetup || isDone;
  el('doneView').hidden = !isDone;
  if (isSetup) {
    stopLoops();
    renderSetup();
  } else if (isDone) {
    stopLoops();
    renderDoneView();
  } else {
    lastStripSig = '';
    renderPlayFrame(Date.now());
    if (session.phase === 'running') startLoops();
    else stopLoops();
  }
  syncWakeLock();
}

function startNewSession() {
  ensureAudio();
  lastStripSig = '';
  session = TurnTimerCore.createSession(prefs, Date.now(), playerDefaultName);
  saveSession(true);
  renderView();
}

function translate() {
  const code = currentLang();
  const t = dict();
  document.documentElement.lang = code;
  document.documentElement.dir = code === 'ar' ? 'rtl' : 'ltr';
  document.title = t.appTitle;
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', t.appDesc);
  const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (appleTitle) appleTitle.setAttribute('content', t.appTitle);

  el('appTitle').textContent = t.appTitle;
  el('version').textContent = RELEASE + ' · Beta';
  languageSelect.options[0].textContent = t.auto;
  languageSelect.value = choice || 'auto';
  for (const id of ['language', 'help', 'close']) {
    el(id).setAttribute('aria-label', t[id]);
  }
  el('statsClose').setAttribute('aria-label', t.close);
  for (const node of document.querySelectorAll('[data-text]')) {
    const key = node.dataset.text;
    if (t[key] !== undefined) node.textContent = t[key];
  }
  const fb = el('feedback');
  if (fb) {
    const ver = typeof RELEASE === 'string' ? RELEASE : '';
    const params = new URLSearchParams({ app: 'turn-timer', v: ver, lang: code });
    fb.setAttribute('href', 'https://peterkuo.github.io/webApps/feedback/?' + params.toString());
  }
  lastStripSig = '';
  disarmConfirm();
  renderView();
}

// Initialize language selector
languageSelect.add(new Option('', 'auto'));
for (const [code, text] of Object.entries(messages)) {
  languageSelect.add(new Option(text.name, code));
}
languageSelect.onchange = () => {
  choice = matchLanguage(languageSelect.value);
  try {
    if (choice) localStorage.setItem(LANG_KEY, choice);
    else localStorage.removeItem(LANG_KEY);
  } catch {}
  if (location.protocol !== 'file:') {
    const url = new URL(location.href);
    url.searchParams.delete('lang');
    history.replaceState(null, '', url);
  }
  translate();
};
window.addEventListener('languagechange', () => {
  if (!choice) translate();
});

// Header & Help dialog
el('help').onclick = () => {
  if (!helpDialog.open) helpDialog.showModal();
};

el('shareBtn').onclick = async () => {
  const t = dict();
  const shareUrl = CANONICAL_URL;
  if (navigator.share && /^https?:$/.test(location.protocol)) {
    try {
      await navigator.share({ title: t.appTitle, url: shareUrl });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(shareUrl);
      showToast(t.linkCopied);
      return;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = shareUrl;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    showToast(ok ? t.linkCopied : t.copyFailed);
  } catch {
    showToast(t.copyFailed);
  }
};

// Setup controls
function toggleSound() {
  prefs.soundEnabled = !prefs.soundEnabled;
  savePrefs();
  if (!prefs.soundEnabled) suspendAudio();
  else {
    ensureAudio();
    playCue('next');
  }
  renderSoundState();
}
el('soundToggleSetup').onclick = toggleSound;
el('soundTogglePlay').onclick = toggleSound;

el('modePoolBtn').onclick = () => {
  prefs.mode = 'pool';
  savePrefs();
  renderSetup();
};
el('modeTurnBtn').onclick = () => {
  prefs.mode = 'turn';
  savePrefs();
  renderSetup();
};
el('timeMinusBig').onclick = () => adjustTime(-60);
el('timeMinusSmall').onclick = () => adjustTime(-15);
el('timePlusSmall').onclick = () => adjustTime(15);
el('timePlusBig').onclick = () => adjustTime(60);
el('playersMinus').onclick = () => {
  prefs.playerCount = TurnTimerCore.clampInt(
    prefs.playerCount - 1,
    TurnTimerCore.MIN_PLAYERS,
    TurnTimerCore.MAX_PLAYERS,
    prefs.playerCount
  );
  savePrefs();
  renderSetup();
};
el('playersPlus').onclick = () => {
  prefs.playerCount = TurnTimerCore.clampInt(
    prefs.playerCount + 1,
    TurnTimerCore.MIN_PLAYERS,
    TurnTimerCore.MAX_PLAYERS,
    prefs.playerCount
  );
  savePrefs();
  renderSetup();
};
el('startBtn').onclick = startNewSession;

// Active play controls
el('nextBtn').onclick = () => {
  if (!session || session.phase === 'finished') return;
  ensureAudio();
  const now = Date.now();
  if (session.phase === 'paused') {
    TurnTimerCore.togglePause(session, now);
    playCue('next');
  } else {
    TurnTimerCore.advanceTurn(session, now);
    playCue('next');
  }
  lastStripSig = '';
  saveSession(true);
  renderView();
};

el('pauseBtn').onclick = () => {
  if (!session || session.phase === 'finished') return;
  ensureAudio();
  TurnTimerCore.togglePause(session, Date.now());
  saveSession(true);
  renderView();
};

el('skipBtn').onclick = () => {
  if (!session || session.phase === 'finished') return;
  ensureAudio();
  TurnTimerCore.advanceTurn(session, Date.now(), { markDone: true });
  lastStripSig = '';
  saveSession(true);
  renderView();
};

el('statsBtn').onclick = openStatsDialog;

// Done view controls
el('replayBtn').onclick = startNewSession;
el('backSetupBtn').onclick = () => {
  session = null;
  clearSavedSession();
  renderView();
};

// Stats modal controls (with 2-step inline confirm)
statsDialog.addEventListener('close', disarmConfirm);
function handleConfirmAction(kind, execute) {
  const t = dict();
  if (confirmAction !== kind) {
    disarmConfirm();
    confirmAction = kind;
    el('confirmNote').textContent = t.confirmHint;
    el('confirmNote').hidden = false;
    if (kind === 'restart') el('restartSessionBtn').textContent = t.confirmRestart;
    else el('endSessionBtn').textContent = t.confirmExit;
    confirmTimer = setTimeout(disarmConfirm, 4500);
    return;
  }
  disarmConfirm();
  statsDialog.close();
  execute();
}

el('restartSessionBtn').onclick = () => handleConfirmAction('restart', startNewSession);
el('endSessionBtn').onclick = () => handleConfirmAction('setup', () => {
  session = null;
  clearSavedSession();
  renderView();
});

// Keyboard shortcuts during play
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (helpDialog.open || statsDialog.open) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (!session || session.phase === 'finished') return;
  if (event.code === 'Space' && !event.repeat) {
    event.preventDefault();
    el('nextBtn').click();
  } else if ((event.key === 'p' || event.key === 'P') && !event.repeat) {
    event.preventDefault();
    el('pauseBtn').click();
  }
});

// Lifecycle safety: accurate wall-clock resume & clean teardown
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    saveSession(true);
    if (session && session.phase === 'running') {
      startLoops();
    } else {
      suspendAudio();
    }
    syncWakeLock();
  } else {
    if (session && session.phase === 'running') {
      renderPlayFrame(Date.now());
      startLoops();
    }
    syncWakeLock();
  }
});

window.addEventListener('pagehide', () => {
  saveSession(true);
  stopLoops();
  suspendAudio();
  closeAudio();
  if (wakeLock) {
    const lock = wakeLock;
    wakeLock = null;
    try { lock.release().catch(() => {}); } catch {}
  }
});

translate();
