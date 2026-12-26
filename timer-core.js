'use strict';

// Pure deterministic state machine and formatting helpers for Multi-Player Turn Timer.
// No DOM, network, or storage calls here so it runs cleanly in browsers, offline HTML, and Node tests.

const PLAYER_COLORS = Object.freeze([
  { id: 'sage', hex: '#2f5d4b', soft: '#e2ece7' },
  { id: 'slate', hex: '#335473', soft: '#e1e9f1' },
  { id: 'terracotta', hex: '#9b4938', soft: '#f3e3df' },
  { id: 'ochre', hex: '#865e19', soft: '#f2ead9' },
  { id: 'plum', hex: '#684361', soft: '#eee3ec' },
  { id: 'teal', hex: '#2a6069', soft: '#deecef' },
  { id: 'olive', hex: '#4f612d', soft: '#e6ecdb' },
  { id: 'umber', hex: '#574c43', soft: '#eae6e2' }
]);

const ALERT_HEX = '#a63228';
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;
const MIN_TIME_SECONDS = 5;
const MAX_BASE_SECONDS = 3600 * 5;
const MAX_TURN_SECONDS = 3600;
const MAX_INCREMENT_SECONDS = 300;
const MAX_NAME_LEN = 18;

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function clampMs(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, MAX_NAME_LEN);
}

function defaultPrefs() {
  return {
    mode: 'pool',
    playerCount: 4,
    baseSeconds: 300,
    turnSeconds: 60,
    incrementSeconds: 5,
    soundEnabled: true,
    playerNames: Array(MAX_PLAYERS).fill('')
  };
}

function sanitizePrefs(raw) {
  const base = defaultPrefs();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const mode = raw.mode === 'turn' ? 'turn' : 'pool';
  const playerCount = clampInt(raw.playerCount, MIN_PLAYERS, MAX_PLAYERS, base.playerCount);
  const baseSeconds = clampInt(raw.baseSeconds, MIN_TIME_SECONDS, MAX_BASE_SECONDS, base.baseSeconds);
  const turnSeconds = clampInt(raw.turnSeconds, MIN_TIME_SECONDS, MAX_TURN_SECONDS, base.turnSeconds);
  const incrementSeconds = clampInt(raw.incrementSeconds, 0, MAX_INCREMENT_SECONDS, base.incrementSeconds);
  const soundEnabled = typeof raw.soundEnabled === 'boolean' ? raw.soundEnabled : base.soundEnabled;
  const playerNames = Array.from({ length: MAX_PLAYERS }, (_, i) => {
    const entry = Array.isArray(raw.playerNames) ? raw.playerNames[i] : '';
    return cleanName(entry);
  });
  return { mode, playerCount, baseSeconds, turnSeconds, incrementSeconds, soundEnabled, playerNames };
}

function formatClock(ms, options = {}) {
  const safe = Number.isFinite(ms) ? ms : 0;
  const absMs = Math.max(0, Math.abs(safe));
  // Ceil remaining countdown so 00:01 stays until the instant time actually hits 0.
  const totalSec = options.mode === 'elapsed'
    ? Math.floor(absMs / 1000)
    : Math.ceil(absMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  const core = hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
  return options.prefix ? options.prefix + core : core;
}

function createSession(rawPrefs, nowMs = Date.now(), labelFn) {
  const prefs = sanitizePrefs(rawPrefs);
  const baseMs = prefs.baseSeconds * 1000;
  const turnMs = prefs.turnSeconds * 1000;
  const incrementMs = prefs.mode === 'pool' ? prefs.incrementSeconds * 1000 : 0;
  const getLabel = typeof labelFn === 'function' ? labelFn : (i => `P${i + 1}`);
  const players = Array.from({ length: prefs.playerCount }, (_, i) => ({
    id: i + 1,
    colorIndex: i % PLAYER_COLORS.length,
    name: prefs.playerNames[i] || cleanName(getLabel(i)) || `P${i + 1}`,
    remainingMs: prefs.mode === 'pool' ? baseMs : turnMs,
    usedMs: 0,
    turns: 0,
    done: false,
    timedOut: false,
    overtimeMs: 0
  }));
  return {
    v: 1,
    phase: 'running',
    mode: prefs.mode,
    baseMs,
    turnMs,
    incrementMs,
    round: 1,
    turnNumber: 1,
    activeIndex: 0,
    turnStartedMs: nowMs,
    currentTurnElapsedMs: 0,
    totalElapsedMs: 0,
    players,
    lastAlertSecond: null,
    timeUpChimed: false
  };
}

function countActivePlayers(session) {
  if (!session || !Array.isArray(session.players)) return 0;
  let n = 0;
  for (const p of session.players) if (!p.done) n++;
  return n;
}

function getLiveDeltaMs(session, nowMs) {
  if (!session || session.phase !== 'running' || !Number.isFinite(session.turnStartedMs)) return 0;
  return Math.max(0, nowMs - session.turnStartedMs);
}

function getSnapshot(session, nowMs = Date.now()) {
  if (!session || !Array.isArray(session.players) || !session.players.length) {
    return null;
  }
  const activeIndex = clampInt(session.activeIndex, 0, session.players.length - 1, 0);
  const active = session.players[activeIndex];
  const liveDelta = getLiveDeltaMs(session, nowMs);
  const turnElapsedMs = session.currentTurnElapsedMs + liveDelta;
  const totalElapsedMs = session.totalElapsedMs + liveDelta;

  let remainingMs = 0;
  let overtimeMs = active.overtimeMs || 0;
  let referenceMs = session.mode === 'pool' ? session.baseMs : session.turnMs;

  if (session.mode === 'pool') {
    const rawRemaining = active.remainingMs - liveDelta;
    if (rawRemaining > 0) {
      remainingMs = rawRemaining;
    } else {
      remainingMs = 0;
      overtimeMs = (active.overtimeMs || 0) + Math.max(0, liveDelta - active.remainingMs);
    }
    referenceMs = Math.max(referenceMs, active.remainingMs + active.usedMs, 1000);
  } else {
    const rawRemaining = active.remainingMs - liveDelta;
    if (rawRemaining > 0) {
      remainingMs = rawRemaining;
    } else {
      remainingMs = 0;
      overtimeMs = (active.overtimeMs || 0) + Math.max(0, liveDelta - active.remainingMs);
    }
    referenceMs = Math.max(session.turnMs, 1000);
  }

  const isTimeUp = session.phase !== 'finished' && remainingMs <= 0;
  const isFinalTen = session.phase !== 'finished' && remainingMs > 0 && remainingMs <= 10_000;
  const ratio = Math.min(1, Math.max(0, remainingMs / Math.max(1, referenceMs)));

  return {
    activeIndex,
    active,
    turnElapsedMs,
    totalElapsedMs,
    remainingMs,
    overtimeMs,
    ratio,
    isFinalTen,
    isTimeUp,
    remainingDisplaySec: Math.ceil(remainingMs / 1000),
    activeCount: countActivePlayers(session)
  };
}

function commitElapsed(session, nowMs) {
  if (!session || session.phase !== 'running') return 0;
  const delta = getLiveDeltaMs(session, nowMs);
  const p = session.players[session.activeIndex];
  if (p) {
    p.usedMs += delta;
    if (delta >= p.remainingMs) {
      p.overtimeMs = (p.overtimeMs || 0) + (delta - p.remainingMs);
      p.remainingMs = 0;
      p.timedOut = true;
    } else {
      p.remainingMs -= delta;
    }
  }
  session.currentTurnElapsedMs += delta;
  session.totalElapsedMs += delta;
  session.turnStartedMs = nowMs;
  return delta;
}

function findNextActiveIndex(players, fromIndex) {
  const len = players.length;
  for (let step = 1; step <= len; step++) {
    const idx = (fromIndex + step) % len;
    if (!players[idx].done) {
      return { index: idx, wrapped: idx <= fromIndex };
    }
  }
  return { index: -1, wrapped: false };
}

function consumeSoundCue(session, nowMs = Date.now()) {
  if (!session || session.phase !== 'running') return null;
  const snap = getSnapshot(session, nowMs);
  if (!snap) return null;
  if (snap.isTimeUp) {
    if (!session.timeUpChimed) {
      session.timeUpChimed = true;
      session.lastAlertSecond = 0;
      return 'timeup';
    }
    return null;
  }
  const sec = snap.remainingDisplaySec;
  if (sec <= 10 && sec > 0 && sec !== session.lastAlertSecond) {
    session.lastAlertSecond = sec;
    if (sec === 10) return 'warn10';
    if (sec <= 3) return 'tick';
  }
  return null;
}

function togglePause(session, nowMs = Date.now()) {
  if (!session) return session;
  if (session.phase === 'running') {
    commitElapsed(session, nowMs);
    session.phase = 'paused';
    session.turnStartedMs = null;
  } else if (session.phase === 'paused') {
    session.phase = 'running';
    session.turnStartedMs = nowMs;
  }
  return session;
}

function advanceTurn(session, nowMs = Date.now(), options = {}) {
  if (!session || session.phase === 'finished') return session;
  const wasRunning = session.phase === 'running';
  if (wasRunning) {
    commitElapsed(session, nowMs);
  }
  const current = session.players[session.activeIndex];
  if (current) {
    if (session.currentTurnElapsedMs > 0 || !options.markDone) {
      current.turns += 1;
    }
    if (options.markDone) {
      current.done = true;
    } else if (session.mode === 'pool') {
      current.remainingMs += session.incrementMs;
      if (current.remainingMs > 0) current.overtimeMs = 0;
    } else {
      current.remainingMs = session.turnMs;
      current.overtimeMs = 0;
      current.timedOut = false;
    }
  }

  const next = findNextActiveIndex(session.players, session.activeIndex);
  if (next.index === -1) {
    session.phase = 'finished';
    session.turnStartedMs = null;
    session.currentTurnElapsedMs = 0;
    session.lastAlertSecond = null;
    session.timeUpChimed = false;
    return session;
  }

  // In single-remaining-player mode, looping back still increments round.
  if (next.wrapped) session.round += 1;
  session.activeIndex = next.index;
  session.turnNumber += 1;
  session.currentTurnElapsedMs = 0;
  session.lastAlertSecond = null;
  session.timeUpChimed = false;

  const incoming = session.players[next.index];
  if (session.mode === 'turn') {
    incoming.remainingMs = session.turnMs;
    incoming.overtimeMs = 0;
    incoming.timedOut = false;
  }

  if (options.autoResume !== false && wasRunning) {
    session.phase = 'running';
    session.turnStartedMs = nowMs;
  } else {
    session.turnStartedMs = session.phase === 'running' ? nowMs : null;
  }
  return session;
}

function togglePlayerDone(session, index, nowMs = Date.now()) {
  if (!session || !session.players[index]) return session;
  const target = session.players[index];
  if (target.done) {
    target.done = false;
    if (session.phase === 'finished') {
      session.phase = 'paused';
      session.activeIndex = index;
      session.currentTurnElapsedMs = 0;
      session.turnStartedMs = null;
      session.lastAlertSecond = null;
      session.timeUpChimed = false;
      if (session.mode === 'turn') {
        target.remainingMs = session.turnMs;
        target.overtimeMs = 0;
        target.timedOut = false;
      }
    }
    return session;
  }
  if (index === session.activeIndex && session.phase !== 'finished') {
    return advanceTurn(session, nowMs, { markDone: true });
  }
  target.done = true;
  if (countActivePlayers(session) === 0) {
    if (session.phase === 'running') commitElapsed(session, nowMs);
    session.phase = 'finished';
    session.turnStartedMs = null;
  }
  return session;
}

function serializeSession(session, nowMs = Date.now()) {
  if (!session) return null;
  // Clone without mutating live session; freeze running elapsed at save time.
  const copy = {
    v: 1,
    phase: session.phase === 'running' ? 'paused' : session.phase,
    mode: session.mode,
    baseMs: session.baseMs,
    turnMs: session.turnMs,
    incrementMs: session.incrementMs,
    round: session.round,
    turnNumber: session.turnNumber,
    activeIndex: session.activeIndex,
    turnStartedMs: null,
    currentTurnElapsedMs: session.currentTurnElapsedMs,
    totalElapsedMs: session.totalElapsedMs,
    lastAlertSecond: session.lastAlertSecond,
    timeUpChimed: Boolean(session.timeUpChimed),
    players: session.players.map(p => ({ ...p }))
  };
  if (session.phase === 'running') {
    const delta = getLiveDeltaMs(session, nowMs);
    const active = copy.players[copy.activeIndex];
    if (active) {
      active.usedMs += delta;
      if (delta >= active.remainingMs) {
        active.overtimeMs = (active.overtimeMs || 0) + (delta - active.remainingMs);
        active.remainingMs = 0;
        active.timedOut = true;
      } else {
        active.remainingMs -= delta;
      }
    }
    copy.currentTurnElapsedMs += delta;
    copy.totalElapsedMs += delta;
  }
  return copy;
}

function restoreSession(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!Array.isArray(raw.players) || raw.players.length < MIN_PLAYERS || raw.players.length > MAX_PLAYERS) {
    return null;
  }
  const mode = raw.mode === 'turn' ? 'turn' : 'pool';
  const baseMs = clampMs(raw.baseMs, MIN_TIME_SECONDS * 1000, MAX_BASE_SECONDS * 1000, 300_000);
  const turnMs = clampMs(raw.turnMs, MIN_TIME_SECONDS * 1000, MAX_TURN_SECONDS * 1000, 60_000);
  const incrementMs = clampMs(raw.incrementMs, 0, MAX_INCREMENT_SECONDS * 1000, 0);
  const players = raw.players.map((p, i) => ({
    id: i + 1,
    colorIndex: clampInt(p?.colorIndex, 0, PLAYER_COLORS.length - 1, i % PLAYER_COLORS.length),
    name: cleanName(p?.name) || `P${i + 1}`,
    remainingMs: clampMs(p?.remainingMs, 0, MAX_BASE_SECONDS * 2000, mode === 'pool' ? baseMs : turnMs),
    usedMs: clampMs(p?.usedMs, 0, MAX_BASE_SECONDS * 24000, 0),
    turns: clampInt(p?.turns, 0, 100000, 0),
    done: Boolean(p?.done),
    timedOut: Boolean(p?.timedOut),
    overtimeMs: clampMs(p?.overtimeMs, 0, MAX_BASE_SECONDS * 24000, 0)
  }));
  const activeCount = players.filter(p => !p.done).length;
  let phase = ['paused', 'finished'].includes(raw.phase) ? raw.phase : 'paused';
  if (activeCount === 0) phase = 'finished';
  const activeIndex = clampInt(raw.activeIndex, 0, players.length - 1, 0);
  return {
    v: 1,
    phase,
    mode,
    baseMs,
    turnMs,
    incrementMs,
    round: clampInt(raw.round, 1, 100000, 1),
    turnNumber: clampInt(raw.turnNumber, 1, 1000000, 1),
    activeIndex,
    turnStartedMs: null,
    currentTurnElapsedMs: clampMs(raw.currentTurnElapsedMs, 0, MAX_BASE_SECONDS * 24000, 0),
    totalElapsedMs: clampMs(raw.totalElapsedMs, 0, MAX_BASE_SECONDS * 24000, 0),
    players,
    lastAlertSecond: Number.isInteger(raw.lastAlertSecond) ? raw.lastAlertSecond : null,
    timeUpChimed: Boolean(raw.timeUpChimed)
  };
}

function getStatsRows(session, nowMs = Date.now()) {
  if (!session || !Array.isArray(session.players)) return [];
  const snap = getSnapshot(session, nowMs);
  const liveDelta = getLiveDeltaMs(session, nowMs);
  return session.players.map((p, index) => {
    const isActive = session.phase !== 'finished' && index === session.activeIndex;
    const usedMs = p.usedMs + (isActive ? liveDelta : 0);
    const remainingMs = isActive && snap ? snap.remainingMs : p.remainingMs;
    const overtimeMs = isActive && snap ? snap.overtimeMs : (p.overtimeMs || 0);
    const completedTurns = p.turns;
    const avgMs = completedTurns > 0 ? Math.round(usedMs / completedTurns) : (usedMs > 0 ? Math.round(usedMs) : 0);
    return {
      index,
      name: p.name,
      color: PLAYER_COLORS[p.colorIndex % PLAYER_COLORS.length],
      usedMs,
      turns: p.turns,
      avgMs,
      remainingMs,
      overtimeMs,
      done: p.done,
      timedOut: p.timedOut || (isActive && snap ? snap.isTimeUp : false),
      isActive
    };
  });
}

const TurnTimerCore = {
  PLAYER_COLORS,
  ALERT_HEX,
  MIN_PLAYERS,
  MAX_PLAYERS,
  MIN_TIME_SECONDS,
  MAX_BASE_SECONDS,
  MAX_TURN_SECONDS,
  MAX_INCREMENT_SECONDS,
  MAX_NAME_LEN,
  clampInt,
  cleanName,
  defaultPrefs,
  sanitizePrefs,
  formatClock,
  createSession,
  countActivePlayers,
  getSnapshot,
  consumeSoundCue,
  togglePause,
  advanceTurn,
  togglePlayerDone,
  serializeSession,
  restoreSession,
  getStatsRows
};

if (typeof module !== 'undefined') module.exports = TurnTimerCore;
