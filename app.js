"use strict";

/* LogStream 50K — virtualized log inspector */

const ROW_HEIGHT = 22;
const OVERSCAN = 4;
const MAX_ROWS = 55;
const LEVELS = ["INFO", "WARN", "ERROR", "DEBUG"];

const state = {
  logs: [],
  activeLevels: new Set(LEVELS),
  keyword: "",
  useRegex: false,
  regexError: null,
  matches: [],
  matchPtr: -1,
  pinned: true,
  autoScrolling: false,
  paused: false,
  streamStop: null,
  rafPending: false,
  displayDirty: true,
  cachedDisplay: [],
  errorBuckets: new Array(60).fill(0),
  bucketIndex: 0,
  lastBucketTime: Date.now(),
  debounceTimer: null,
};

const els = {
  statTotal: document.getElementById("stat-total"),
  statFiltered: document.getElementById("stat-filtered"),
  statDom: document.getElementById("stat-dom"),
  statMatches: document.getElementById("stat-matches"),
  btnPause: document.getElementById("btn-pause"),
  btnJump: document.getElementById("btn-jump"),
  btnPrev: document.getElementById("btn-prev"),
  btnNext: document.getElementById("btn-next"),
  search: document.getElementById("search-input"),
  regexToggle: document.getElementById("regex-toggle"),
  matchStatus: document.getElementById("match-status"),
  viewport: document.getElementById("viewport"),
  spacer: document.getElementById("spacer"),
  rows: document.getElementById("rows"),
  spark: document.getElementById("spark"),
  sideNote: document.getElementById("side-note"),
  footStatus: document.getElementById("foot-status"),
};

function $(id) { return document.getElementById(id); }

/* ---------- display list ---------- */

function getDisplay() {
  if (state.displayDirty) {
    const out = [];
    for (let i = 0; i < state.logs.length; i++) {
      const l = state.logs[i];
      if (state.activeLevels.has(l.level)) out.push(l);
    }
    state.cachedDisplay = out;
    state.displayDirty = false;
  }
  return state.cachedDisplay;
}

function getVisibleRange(scrollTop, viewportHeight, rowHeight, totalCount, overscan) {
  overscan = overscan || OVERSCAN;
  let count = Math.min(MAX_ROWS, Math.ceil(viewportHeight / rowHeight) + overscan * 2);
  if (count < 1) count = 1;
  let start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  if (start + count > totalCount) start = Math.max(0, totalCount - count);
  const end = Math.min(totalCount, start + count);
  return { start: start, end: end, offsetY: start * rowHeight };
}

/* ---------- matching ---------- */

function logText(log) {
  return log.message + " " + log.source + " " + log.level;
}

function isMatchLog(log) {
  const kw = state.keyword.trim();
  if (!kw) return false;
  const text = logText(log);
  if (state.useRegex) {
    try { return new RegExp(kw, "i").test(text); } catch (e) { return false; }
  }
  return text.toLowerCase().indexOf(kw.toLowerCase()) !== -1;
}

function computeMatches() {
  const list = getDisplay();
  state.matches = [];
  const kw = state.keyword.trim();
  if (!kw) { state.matchPtr = -1; state.regexError = null; return; }
  if (state.useRegex) {
    let re;
    try { re = new RegExp(kw, "i"); state.regexError = null; }
    catch (e) { state.regexError = e.message; state.matchPtr = -1; return; }
    for (let i = 0; i < list.length; i++) {
      if (re.test(logText(list[i]))) state.matches.push(i);
    }
  } else {
    const low = kw.toLowerCase();
    for (let i = 0; i < list.length; i++) {
      if (logText(list[i]).toLowerCase().indexOf(low) !== -1) state.matches.push(i);
    }
  }
  if (state.matches.length === 0) state.matchPtr = -1;
  else if (state.matchPtr < 0 || state.matchPtr >= state.matches.length) state.matchPtr = 0;
}

function appendHighlighted(parent, text, kw) {
  if (!kw) { parent.textContent = text; return; }
  let regex;
  if (state.useRegex) {
    try { regex = new RegExp(kw, "gi"); } catch (e) { parent.textContent = text; return; }
  } else {
    const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    regex = new RegExp(esc, "gi");
  }
  let last = 0;
  let m;
  regex.lastIndex = 0;
  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
    const mark = document.createElement("mark");
    mark.className = "hl";
    mark.textContent = m[0];
    parent.appendChild(mark);
    last = m.index + m[0].length;
    if (m[0].length === 0) { regex.lastIndex++; }
  }
  if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
}

function formatTime(ts) {
  const d = new Date(ts);
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  const s = String(d.getSeconds()).padStart(2, "0");
  const ms = String(d.getMilliseconds()).padStart(3, "0");
  return h + ":" + m + ":" + s + "." + ms;
}

/* ---------- render ---------- */

function updateStats(rendered, total) {
  if (els.statTotal) els.statTotal.textContent = state.logs.length.toLocaleString();
  if (els.statFiltered) els.statFiltered.textContent = total.toLocaleString();
  if (els.statDom) els.statDom.textContent = String(rendered);
  if (els.statMatches) els.statMatches.textContent = state.matches.length.toLocaleString();
}

function updateMatchStatus() {
  if (!els.matchStatus) return;
  const kw = state.keyword.trim();
  if (!kw) { els.matchStatus.textContent = "No search"; els.matchStatus.style.color = ""; return; }
  if (state.regexError) {
    els.matchStatus.textContent = "Bad regex: " + state.regexError;
    els.matchStatus.style.color = "#ff6b6b";
    return;
  }
  els.matchStatus.style.color = "";
  if (state.matches.length === 0) {
    els.matchStatus.textContent = "0 matches";
  } else {
    els.matchStatus.textContent = (state.matchPtr + 1) + " / " + state.matches.length;
  }
}

function scheduleRender() {
  if (state.rafPending) return;
  state.rafPending = true;
  requestAnimationFrame(render);
}

function render() {
  state.rafPending = false;
  const list = getDisplay();
  const total = list.length;
  const { start, end, offsetY } = getVisibleRange(els.viewport.scrollTop, els.viewport.clientHeight, ROW_HEIGHT, total, OVERSCAN);

  els.spacer.style.height = (total * ROW_HEIGHT) + "px";
  els.rows.style.transform = "translateY(" + offsetY + "px)";

  const kw = state.keyword.trim();
  const matchSet = new Set(state.matches);

  const frag = document.createDocumentFragment();
  for (let i = start; i < end; i++) {
    const log = list[i];
    const row = document.createElement("div");
    row.className = "log-row level-" + log.level.toLowerCase();
    row.style.height = ROW_HEIGHT + "px";

    const ts = document.createElement("span");
    ts.className = "log-ts";
    ts.textContent = formatTime(log.ts);

    const lvl = document.createElement("span");
    lvl.className = "log-level";
    lvl.textContent = log.level;

    const msg = document.createElement("span");
    msg.className = "log-msg";
    const text = log.message + "  // " + log.source;
    if (kw && !state.regexError) appendHighlighted(msg, text, kw);
    else msg.textContent = text;

    if (matchSet.has(i)) row.classList.add("is-match");
    if (state.matchPtr >= 0 && state.matches[state.matchPtr] === i) row.classList.add("is-current");

    row.appendChild(ts);
    row.appendChild(lvl);
    row.appendChild(msg);
    frag.appendChild(row);
  }
  els.rows.replaceChildren(frag);

  updateStats(end - start, total);
  updateMatchStatus();

  if (state.pinned) {
    state.autoScrolling = true;
    els.viewport.scrollTop = total * ROW_HEIGHT;
    setTimeout(function () { state.autoScrolling = false; }, 0);
  }

  drawSparkline();
}

/* ---------- scroll handling ---------- */

function showJump() { if (els.btnJump) els.btnJump.hidden = false; }
function hideJump() { if (els.btnJump) els.btnJump.hidden = true; }

els.viewport.addEventListener("scroll", function () {
  if (state.autoScrolling) return;
  const atBottom = els.viewport.scrollTop + els.viewport.clientHeight >= els.viewport.scrollHeight - 4;
  if (atBottom) {
    state.pinned = true;
    hideJump();
  } else {
    state.pinned = false;
    showJump();
  }
  scheduleRender();
}, { passive: true });

els.viewport.addEventListener("wheel", function (e) {
  if (e.deltaY < 0) { state.pinned = false; showJump(); }
}, { passive: true });

if (els.btnJump) {
  els.btnJump.addEventListener("click", function () {
    state.pinned = true;
    hideJump();
    state.autoScrolling = true;
    els.viewport.scrollTop = els.viewport.scrollHeight;
    setTimeout(function () { state.autoScrolling = false; }, 0);
    scheduleRender();
  });
}

/* ---------- match navigation ---------- */

function jumpToMatch(delta) {
  if (state.matches.length === 0) return;
  state.matchPtr = (state.matchPtr + delta + state.matches.length) % state.matches.length;
  const idx = state.matches[state.matchPtr];
  const targetTop = idx * ROW_HEIGHT;
  state.pinned = false;
  showJump();
  state.autoScrolling = true;
  const center = Math.floor(els.viewport.clientHeight / ROW_HEIGHT / 2) * ROW_HEIGHT;
  els.viewport.scrollTop = Math.max(0, targetTop - center);
  setTimeout(function () { state.autoScrolling = false; }, 0);
  scheduleRender();
  updateMatchStatus();
  // if landed at bottom, re-pin
  const atBottom = els.viewport.scrollTop + els.viewport.clientHeight >= els.viewport.scrollHeight - 4;
  if (atBottom) { state.pinned = true; hideJump(); }
}

if (els.btnNext) els.btnNext.addEventListener("click", function () { jumpToMatch(1); });
if (els.btnPrev) els.btnPrev.addEventListener("click", function () { jumpToMatch(-1); });

/* ---------- filters ---------- */

document.querySelectorAll(".level-chip").forEach(function (chip) {
  chip.addEventListener("click", function () {
    const lvl = chip.dataset.level;
    if (state.activeLevels.has(lvl)) state.activeLevels.delete(lvl);
    else state.activeLevels.add(lvl);
    chip.classList.toggle("is-on", state.activeLevels.has(lvl));
    chip.setAttribute("aria-pressed", String(state.activeLevels.has(lvl)));
    state.displayDirty = true;
    computeMatches();
    scheduleRender();
  });
});

if (els.search) {
  els.search.addEventListener("input", function () {
    clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(function () {
      state.keyword = els.search.value;
      computeMatches();
      scheduleRender();
      updateMatchStatus();
    }, 120);
  });
}
if (els.regexToggle) {
  els.regexToggle.addEventListener("change", function () {
    state.useRegex = els.regexToggle.checked;
    computeMatches();
    scheduleRender();
    updateMatchStatus();
  });
}

/* ---------- stream ---------- */

function onLog(log) {
  state.logs.push(log);
  state.displayDirty = true;
  bucketError(log);
  const list = getDisplay();
  if (state.keyword.trim() && state.activeLevels.has(log.level)) {
    const i = list.length - 1;
    if (isMatchLog(list[i])) state.matches.push(i);
  }
  scheduleRender();
}

function bucketError(log) {
  if (log.level === "ERROR") {
    state.errorBuckets[state.bucketIndex] = (state.errorBuckets[state.bucketIndex] || 0) + 1;
  }
}
function bucketTick() {
  const now = Date.now();
  // advance one bucket per second
  state.bucketIndex = (state.bucketIndex + 1) % state.errorBuckets.length;
  state.errorBuckets[state.bucketIndex] = 0;
  drawSparkline();
}

/* ---------- sparkline ---------- */

function drawSparkline() {
  const c = els.spark;
  if (!c) return;
  const ctx = c.getContext("2d");
  const w = c.width, h = c.height;
  ctx.clearRect(0, 0, w, h);
  // grid
  ctx.strokeStyle = "rgba(77,227,255,0.08)";
  ctx.lineWidth = 1;
  for (let y = 0; y <= h; y += 18) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  // data: last 60 buckets in chronological order
  const buckets = [];
  for (let i = 1; i <= 60; i++) {
    buckets.push(state.errorBuckets[(state.bucketIndex + i) % 60] || 0);
  }
  const max = Math.max(1, Math.max.apply(null, buckets));
  const step = w / (buckets.length - 1);
  // bars
  ctx.fillStyle = "rgba(255,107,107,0.5)";
  const bw = Math.max(2, step - 1);
  for (let i = 0; i < buckets.length; i++) {
    const v = buckets[i] / max;
    const bh = v * (h - 8);
    ctx.fillRect(i * step - bw / 2, h - bh, bw, bh);
  }
  // line
  ctx.strokeStyle = "#ff6b6b";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < buckets.length; i++) {
    const x = i * step;
    const y = h - (buckets[i] / max) * (h - 8);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

/* ---------- pause ---------- */

if (els.btnPause) {
  els.btnPause.addEventListener("click", function () {
    state.paused = !state.paused;
    els.btnPause.textContent = state.paused ? "Resume stream" : "Pause stream";
    els.btnPause.setAttribute("aria-pressed", String(state.paused));
    if (state.paused) {
      if (state.streamStop) { state.streamStop(); state.streamStop = null; }
      if (els.footStatus) els.footStatus.textContent = "Stream paused";
    } else {
      state.streamStop = window.LogGenerator.startStream(onLog, 25);
      if (els.footStatus) els.footStatus.textContent = "Streaming 25 logs / sec";
    }
  });
}

/* ---------- init ---------- */

function init() {
  // initial load
  const initial = window.LogGenerator.generateInitial(50000);
  state.logs = initial;
  state.displayDirty = true;
  computeMatches();
  scheduleRender();

  // start stream
  state.streamStop = window.LogGenerator.startStream(onLog, 25);

  // sparkline ticker
  setInterval(bucketTick, 1000);

  if (els.footStatus) els.footStatus.textContent = "Streaming 25 logs / sec";
  if (els.sideNote) els.sideNote.textContent = "Streaming 25 logs / sec";

  window.addEventListener("pagehide", teardown);
  window.addEventListener("beforeunload", teardown);
}

function teardown() {
  if (state.streamStop) { state.streamStop(); state.streamStop = null; }
  if (state.debounceTimer) clearTimeout(state.debounceTimer);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
