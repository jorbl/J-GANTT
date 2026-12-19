/* ==========================================================================
   J-GANTT — application logic
   ========================================================================== */
'use strict';

(function () {
  const JG = window.JGScheduler;
  const {
    DAY_MS, dayFromStr, strFromDay, todayDay, dow, snapFwd, snapBwd, shiftWorkdays,
    workdaysInclusive, workdayDiff, startOfWeekMonday, monthStart, addMonths,
    normalizeLevels, analyzeStructure, computeSchedule,
  } = JG;

  // ---------- small helpers ----------

  const $id = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const escAttr = esc;
  const pad2 = n => String(n).padStart(2, '0');
  let uidCounter = 0;
  function uid(prefix) {
    uidCounter += 1;
    return `${prefix || 'id'}_${Date.now().toString(36)}_${uidCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  }

  // ---------- DOM refs ----------

  const welcomeEl = $id('welcome');
  const newProjName = $id('newProjName');
  const newProjStart = $id('newProjStart');
  const newBlankBtn = $id('newBlankBtn');
  const newSampleBtn = $id('newSampleBtn');
  const welcomeImportBtn = $id('welcomeImportBtn');
  const recentList = $id('recentList');
  const welcomeTheme = $id('welcomeTheme');

  const brandHome = $id('brandHome');
  const projectNameInput = $id('projectName');
  const btnUndo = $id('btnUndo');
  const btnRedo = $id('btnRedo');
  const btnSaveJson = $id('btnSaveJson');
  const btnLoadJson = $id('btnLoadJson');
  const btnHome = $id('btnHome');
  const btnTheme = $id('btnTheme');
  const btnHelp = $id('btnHelp');

  const btnExport = $id('btnExport');
  const btnUiOut = $id('btnUiOut');
  const btnUiIn = $id('btnUiIn');

  const btnAddTask = $id('btnAddTask');
  const btnIndent = $id('btnIndent');
  const btnOutdent = $id('btnOutdent');
  const btnLinkPrev = $id('btnLinkPrev');
  const btnUnlink = $id('btnUnlink');
  const btnDelete = $id('btnDelete');
  const btnCritical = $id('btnCritical');
  const btnLabels = $id('btnLabels');
  const btnZoomOut = $id('btnZoomOut');
  const zoomSelect = $id('zoomSelect');
  const btnZoomIn = $id('btnZoomIn');
  const btnToday = $id('btnToday');
  const btnColumns = $id('btnColumns');
  const durFormat = $id('durFormat');

  const workspace = $id('workspace');
  const tablePane = $id('tablePane');
  const tableInner = $id('tableInner');
  const tableHeader = $id('tableHeader');
  const tableRows = $id('tableRows');
  const splitter = $id('splitter');
  const chartPane = $id('chartPane');
  const timeline = $id('timeline');
  const chartHeader = $id('chartHeader');
  const hdrTop = $id('hdrTop');
  const hdrBottom = $id('hdrBottom');
  const chartBody = $id('chartBody');

  const statusLeft = $id('statusLeft');
  const statusMid = $id('statusMid');
  const statusRight = $id('statusRight');

  const contextMenu = $id('contextMenu');
  const modalRoot = $id('modalRoot');
  const modalCard = $id('modalCard');
  const toastsRoot = $id('toasts');
  const importFile = $id('importFile');

  // ---------- constants ----------

  const ROW_H = 36;
  const HEADER_H = 52;

  // Timeline zoom ladder from coarsest to finest. `scale` selects the header granularity.
  const ZOOM_LEVELS = [
    { id: 'quarters-compact', scale: 'quarters', label: 'Quarters · compact', pxPerDay: 1.4 },
    { id: 'quarters', scale: 'quarters', label: 'Quarters', pxPerDay: 2.0 },
    { id: 'months', scale: 'months', label: 'Months', pxPerDay: 3.6 },
    { id: 'weeks-compact', scale: 'weeks', label: 'Weeks · compact', pxPerDay: 7 },
    { id: 'weeks', scale: 'weeks', label: 'Weeks', pxPerDay: 14 },
    { id: 'days-compact', scale: 'days', label: 'Days · compact', pxPerDay: 24 },
    { id: 'days', scale: 'days', label: 'Days', pxPerDay: 40 },
    { id: 'days-wide', scale: 'days', label: 'Days · wide', pxPerDay: 72 },
    { id: 'hours', scale: 'hours', label: 'Hours', pxPerDay: 144 },
    { id: 'hours-wide', scale: 'hours', label: 'Hours · wide', pxPerDay: 288 },
  ];
  const DEFAULT_ZOOM_IDX = 6; // Days
  const SAMPLE_ZOOM_IDX = 4;  // Weeks
  const LEGACY_ZOOM_MAP = [1, 2, 4, 6, 8]; // previous 0..4 (quarters..hours) → new indexes

  const COLUMN_ORDER = ['id', 'ind', 'name', 'dur', 'start', 'finish', 'preds', 'prog', 'slack', 'notes'];
  const DEFAULT_COLUMNS = ['id', 'ind', 'name', 'dur', 'start', 'finish', 'preds', 'prog'];
  const COLUMN_LABELS = {
    id: 'Row #',
    ind: 'Indicators',
    name: 'Description',
    dur: 'Duration',
    start: 'Start',
    finish: 'Finish',
    preds: 'Predecessors',
    prog: '% Complete',
    slack: 'Slack (days)',
    notes: 'Notes',
  };
  const COLUMN_HEAD = {
    id: 'ID',
    ind: 'Info',
    name: 'Description',
    dur: 'Duration',
    start: 'Start',
    finish: 'Finish',
    preds: 'Predecessors',
    prog: '% Done',
    slack: 'Slack',
    notes: 'Notes',
  };
  const COL_DEFAULT_W = { id: 48, ind: 46, name: 160, dur: 86, start: 132, finish: 92, preds: 108, prog: 86, slack: 74, notes: 180 };
  const COL_MIN_RESIZE = { id: 34, ind: 34, name: 70, dur: 56, start: 106, finish: 76, preds: 62, prog: 58, slack: 52, notes: 64 };

  const COLOR_PALETTE = [
    { key: 'violet', label: 'Violet', c1: '#7c3aed', c2: '#c084fc', base: 'rgba(124, 58, 237, 0.30)', border: '#a78bfa', glow: 'rgba(124, 58, 237, 0.35)', swatch: 'linear-gradient(90deg, #7c3aed, #c084fc)' },
    { key: 'fuchsia', label: 'Fuchsia', c1: '#c026d3', c2: '#f0abfc', base: 'rgba(192, 38, 211, 0.30)', border: '#f0abfc', glow: 'rgba(192, 38, 211, 0.35)', swatch: 'linear-gradient(90deg, #c026d3, #f0abfc)' },
    { key: 'emerald', label: 'Emerald', c1: '#059669', c2: '#34d399', base: 'rgba(5, 150, 105, 0.30)', border: '#34d399', glow: 'rgba(5, 150, 105, 0.35)', swatch: 'linear-gradient(90deg, #059669, #34d399)' },
    { key: 'amber', label: 'Amber', c1: '#d97706', c2: '#fbbf24', base: 'rgba(217, 119, 6, 0.30)', border: '#fbbf24', glow: 'rgba(217, 119, 6, 0.35)', swatch: 'linear-gradient(90deg, #d97706, #fbbf24)' },
    { key: 'orange', label: 'Orange', c1: '#ea580c', c2: '#fb923c', base: 'rgba(234, 88, 12, 0.30)', border: '#fb923c', glow: 'rgba(234, 88, 12, 0.35)', swatch: 'linear-gradient(90deg, #ea580c, #fb923c)' },
    { key: 'rose', label: 'Rose', c1: '#e11d48', c2: '#fb7185', base: 'rgba(225, 29, 72, 0.30)', border: '#fb7185', glow: 'rgba(225, 29, 72, 0.35)', swatch: 'linear-gradient(90deg, #e11d48, #fb7185)' },
    { key: 'blue', label: 'Blue', c1: '#2563eb', c2: '#60a5fa', base: 'rgba(37, 99, 235, 0.30)', border: '#60a5fa', glow: 'rgba(37, 99, 235, 0.35)', swatch: 'linear-gradient(90deg, #2563eb, #60a5fa)' },
    { key: 'slate', label: 'Slate', c1: '#475569', c2: '#94a3b8', base: 'rgba(71, 85, 105, 0.35)', border: '#94a3b8', glow: 'rgba(71, 85, 105, 0.35)', swatch: 'linear-gradient(90deg, #475569, #94a3b8)' },
  ];
  const COLOR_KEYS = new Set(COLOR_PALETTE.map(c => c.key));
  const DURATION_FACTORS = { d: 1, w: 5, m: 20 }; // working days per unit (1w = 5d, 1m = 4w = 20d)
  const UI_SCALE_MIN = 0.75;
  const UI_SCALE_MAX = 1.35;
  const UI_SCALE_STEP = 0.05;

  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const STORAGE = {
    index: 'jgantt.v1.index',
    project: id => 'jgantt.v1.project.' + id,
    theme: 'jgantt.v1.theme',
    uiScale: 'jgantt.v1.uiScale',
  };

  // ---------- state ----------

  let project = null;        // active project object
  let derived = null;        // scheduling info from computeSchedule
  let selectedId = null;     // primary selected task (toolbar / details)
  let selectedIds = new Set(); // all selected task ids (Ctrl / Shift multi-selection)
  let selectionAnchorId = null; // anchor for Shift+click range selection
  let undoStack = [];
  let redoStack = [];
  let saveTimer = null;
  let lastRange = null;      // { start, end, px } of the last chart render
  let pendingScrollAnchor = null; // { day, offsetX } after zoom
  let pendingFocus = null;   // { id, field } after table re-render
  let drag = null;
  let rowDrag = null;
  let colDrag = null;
  let menuCtx = null;
  let storageWarned = false;
  let uiScale = 1;

  // ---------- icons ----------

  const ICON_PATHS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
    pencil: '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l4 4"/>',
    diamond: '<path d="M12 2.5l8.5 9.5L12 21.5 3.5 12z"/>',
    indent: '<path d="M3 5h18M11 12h10M3 19h18"/><path d="M3 9l4 3-4 3z" fill="currentColor" stroke="none"/>',
    outdent: '<path d="M3 5h18M11 12h10M3 19h18"/><path d="M7 9L3 12l4 3z" fill="currentColor" stroke="none"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    unlink: '<path d="M8.5 15.5L7 17a4 4 0 0 1-5.66-5.66l1.5-1.5"/><path d="M15.5 8.5L17 7a4 4 0 0 1 5.66 5.66l-1.5 1.5"/><path d="M4 4l16 16"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    square: '<rect x="4" y="4" width="16" height="16" rx="3"/>',
    chevronRight: '<path d="M9 6l6 6-6 6"/>',
    chevronDown: '<path d="M6 9l6 6 6-6"/>',
    zap: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
    arrowUp: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    arrowDown: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
    note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
    pin: '<path d="M9 4h6l-1 6 3 3H7l3-3-1-6z"/><path d="M12 13v7"/>',
    rotate: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
    folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
    layout: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M3 10h6"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.6 2.6 0 1 1 4.2 2c-.9.6-1.7 1.1-1.7 2.2M12 17h.01"/>',
    undo: '<path d="M8 5L3 10l5 5"/><path d="M3 10h11a5 5 0 0 1 0 10h-3"/>',
    redo: '<path d="M16 5l5 5-5 5"/><path d="M21 10H10a5 5 0 0 0 0 10h3"/>',
    zoomIn: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6M11 8v6"/>',
    zoomOut: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6"/>',
    columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>',
    subtask: '<path d="M6 4v9a3 3 0 0 0 3 3h11"/><path d="M16 12l4 4-4 4"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 9v5M12 17h.01"/>',
    grip: '<g fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></g>',
    uiIn: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3M12 8v6M9 11h6"/>',
    uiOut: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3M9 11h6"/>',
    tag: '<path d="M20.6 13.4L12 22 3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/>',
    pdf: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 16h2a1 1 0 0 0 0-2H8v4M13 14v4h1.5a1.5 1.5 0 0 0 1.5-1.5v-1a1.5 1.5 0 0 0-1.5-1.5H13z"/>',
    droplet: '<path d="M12 2.7s6.5 6.6 6.5 11.3a6.5 6.5 0 0 1-13 0C5.5 9.3 12 2.7 12 2.7z"/>',
  };

  function icon(name, size) {
    const s = size || 16;
    const body = ICON_PATHS[name] || ICON_PATHS.info;
    return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  function hydrateIcons() {
    document.querySelectorAll('[data-icon]').forEach(el => {
      if (el.dataset.iconDone) return;
      el.dataset.iconDone = '1';
      el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, 16));
    });
  }

  // ---------- date formatting ----------

  function dateParts(n) {
    const d = new Date(n * DAY_MS);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), w: d.getUTCDay() };
  }
  function fmtShort(n) { const p = dateParts(n); return `${MONTHS_SHORT[p.m]} ${p.d}`; }
  function fmtFull(n) { const p = dateParts(n); return `${WDAYS[p.w]}, ${MONTHS_SHORT[p.m]} ${p.d}, ${p.y}`; }
  function fmtLocaleDate(n) {
    try { return new Date(n * DAY_MS).toLocaleDateString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' }); }
    catch (e) { return strFromDay(n); }
  }
  function fmtDateStr(s) {
    const d = dayFromStr(s);
    return d === null ? String(s || '') : fmtLocaleDate(d);
  }

  function durationParts(days, unit) {
    const d = Math.max(0, Math.round(Number(days) || 0));
    const u = (unit === 'w' || unit === 'm') ? unit : 'd';
    const v = d / DURATION_FACTORS[u];
    const num = Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
    return { num: num, unit: u, text: num + u };
  }

  function formatDuration(days, unit) {
    return durationParts(days, unit).text;
  }

  function parseDurationInput(text, defaultUnit) {
    const m = /^\s*([0-9]+(?:[.,][0-9]+)?)\s*(d|day|days|w|wk|week|weeks|m|mo|month|months)?\s*$/i.exec(String(text == null ? '' : text));
    if (!m) return null;
    const val = parseFloat(m[1].replace(',', '.'));
    if (!Number.isFinite(val)) return null;
    let u = (m[2] || defaultUnit || 'd').toLowerCase()[0];
    if (u !== 'd' && u !== 'w' && u !== 'm') u = 'd';
    return Math.round(val * DURATION_FACTORS[u]);
  }
  function formatUpdated(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return 'Unknown date';
    try { return d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); }
    catch (e) { return d.toLocaleString(); }
  }

  // ---------- storage ----------

  const memStore = new Map();
  const store = {
    get(k) {
      try { return window.localStorage.getItem(k); }
      catch (e) { return memStore.has(k) ? memStore.get(k) : null; }
    },
    set(k, v) {
      try { window.localStorage.setItem(k, v); return true; }
      catch (e) { memStore.set(k, v); return false; }
    },
    del(k) {
      try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ }
      memStore.delete(k);
    },
  };

  function warnStorage() {
    if (storageWarned) return;
    storageWarned = true;
    toast('Browser storage is unavailable — use Save JSON to keep your projects', 'err');
  }

  function loadIndex() {
    try {
      const raw = store.get(STORAGE.index);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter(e => e && typeof e.id === 'string') : [];
    } catch (e) { return []; }
  }

  // ---------- toasts ----------

  function toast(msg, type) {
    const kind = type || 'info';
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    const ico = kind === 'ok' ? 'check' : kind === 'err' ? 'alert' : 'info';
    el.innerHTML = `<span class="toast-ico">${icon(ico, 15)}</span><span>${esc(msg)}</span>`;
    toastsRoot.appendChild(el);
    while (toastsRoot.children.length > 4) toastsRoot.removeChild(toastsRoot.firstChild);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 240);
    }, 2800);
  }

  // ---------- modal ----------

  function openModal(buildFn, cls) {
    closeContextMenu();
    modalCard.className = 'modal-card' + (cls ? ' ' + cls : '');
    modalCard.innerHTML = '';
    buildFn(modalCard);
    modalRoot.hidden = false;
  }
  function closeModal() {
    if (modalRoot.hidden) return;
    modalRoot.hidden = true;
    modalCard.innerHTML = '';
    modalCard.className = 'modal-card';
  }
  function isModalOpen() { return !modalRoot.hidden; }

  // ---------- context menu ----------

  function openContextMenu(x, y, build) {
    menuCtx = { x, y, build, flat: [] };
    renderMenuItems();
    contextMenu.classList.add('open');
    positionMenu();
  }

  function closeContextMenu() {
    menuCtx = null;
    contextMenu.classList.remove('open');
    contextMenu.innerHTML = '';
  }

  function refreshMenu() {
    if (!menuCtx) return;
    renderMenuItems();
    positionMenu();
  }

  function renderMenuItems() {
    if (!menuCtx) return;
    const items = menuCtx.build() || [];
    const flat = [];
    contextMenu.innerHTML = buildMenuHtml(items, flat);
    menuCtx.flat = flat;
  }

  function buildMenuHtml(items, flat) {
    let html = '';
    function renderList(list) {
      for (const it of list) {
        if (!it) continue;
        if (it.separator) { html += '<div class="menu-sep"></div>'; continue; }
        const idx = flat.length;
        flat.push(it);
        const cls = 'menu-item' + (it.disabled ? ' disabled' : '') + (it.danger ? ' danger' : '') + (it.submenu ? ' has-sub' : '');
        html += `<div class="${cls}" data-menu-idx="${idx}" role="menuitem">`;
        if (it.swatch) html += `<span class="menu-icon"><span class="swatch" style="background:${escAttr(it.swatch)}"></span></span>`;
        else html += `<span class="menu-icon">${it.icon ? icon(it.icon, 15) : ''}</span>`;
        html += `<span class="menu-label">${esc(it.label)}</span>`;
        if (it.checked) html += `<span class="menu-check">${icon('check', 14)}</span>`;
        if (it.hint) html += `<span class="menu-hint">${esc(it.hint)}</span>`;
        if (it.submenu) html += `<span class="menu-arrow">${icon('chevronRight', 13)}</span>`;
        if (it.submenu) {
          html += '<div class="menu-sub">';
          renderList(it.submenu);
          html += '</div>';
        }
        html += '</div>';
      }
    }
    renderList(items);
    return html;
  }

  function positionMenu() {
    if (!menuCtx) return;
    const s = uiScale || 1;
    const rect = contextMenu.getBoundingClientRect();
    const rectW = rect.width / s, rectH = rect.height / s;
    const vw = window.innerWidth / s, vh = window.innerHeight / s;
    let left = menuCtx.x / s, top = menuCtx.y / s;
    if (left + rectW > vw - 8) left = vw - rectW - 8;
    if (top + rectH > vh - 8) top = vh - rectH - 8;
    left = Math.max(8, left);
    top = Math.max(8, top);
    contextMenu.style.left = left + 'px';
    contextMenu.style.top = top + 'px';
    contextMenu.classList.toggle('sub-left', left + rectW + 200 > vw);
  }

  // ---------- theme ----------

  function currentTheme() {
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  }
  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    store.set(STORAGE.theme, t);
    document.querySelectorAll('.theme-toggle').forEach(btn => {
      btn.innerHTML = icon(t === 'dark' ? 'sun' : 'moon', 16);
      btn.title = t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    });
  }
  function toggleTheme() { applyTheme(currentTheme() === 'dark' ? 'light' : 'dark'); }

  // ---------- whole-interface zoom ----------

  function updateUiScaleButtons() {
    const pct = Math.round(uiScale * 100);
    if (btnUiOut) {
      btnUiOut.title = `Interface zoom out (currently ${pct}%)`;
      btnUiOut.disabled = uiScale <= UI_SCALE_MIN + 1e-9;
    }
    if (btnUiIn) {
      btnUiIn.title = `Interface zoom in (currently ${pct}%)`;
      btnUiIn.disabled = uiScale >= UI_SCALE_MAX - 1e-9;
    }
  }

  function applyUiScale(scale) {
    const snapped = Math.round(scale / UI_SCALE_STEP) * UI_SCALE_STEP;
    const clamped = Math.round(clamp(snapped, UI_SCALE_MIN, UI_SCALE_MAX) * 100) / 100;
    uiScale = clamped;
    document.documentElement.style.setProperty('--ui-scale', String(uiScale));
    store.set(STORAGE.uiScale, String(uiScale));
    updateUiScaleButtons();
  }

  function setUiScale(scale) {
    const prev = uiScale;
    applyUiScale(scale);
    if (uiScale === prev) return;
    closeContextMenu();
    if (project && derived) {
      applyTableWidth();
      renderChart();
      tablePane.scrollTop = chartPane.scrollTop;
    }
  }

  // ---------- project save / load ----------

  function normalizeProject(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tasks)) {
      throw new Error('Not a valid J-GANTT project file');
    }
    const rawUi = (raw.ui && typeof raw.ui === 'object') ? raw.ui : {};
    const startDay = dayFromStr(raw.startDate);
    const cols = (() => {
      if (!Array.isArray(rawUi.columns)) return [...DEFAULT_COLUMNS];
      const seen = new Set();
      const out = [];
      for (const c of rawUi.columns) {
        if (COLUMN_ORDER.includes(c) && !seen.has(c)) { seen.add(c); out.push(c); }
      }
      return out.length ? out : [...DEFAULT_COLUMNS];
    })();
    const colWidths = {};
    if (rawUi.colWidths && typeof rawUi.colWidths === 'object') {
      for (const c of COLUMN_ORDER) {
        const w = Number(rawUi.colWidths[c]);
        if (Number.isFinite(w)) colWidths[c] = clamp(Math.round(w), COL_MIN_RESIZE[c] || 30, 900);
      }
    }
    const rawVersion = Number(raw.version) || 1;
    let zoomIdx = DEFAULT_ZOOM_IDX;
    if (Number.isInteger(rawUi.zoom)) {
      if (rawVersion < 2) zoomIdx = LEGACY_ZOOM_MAP[clamp(rawUi.zoom, 0, LEGACY_ZOOM_MAP.length - 1)];
      else zoomIdx = clamp(rawUi.zoom, 0, ZOOM_LEVELS.length - 1);
    }
    const rawDurUnit = rawUi.durationUnit;
    const durationUnit = (rawDurUnit === 'w' || rawDurUnit === 'm') ? rawDurUnit : 'd';
    const p = {
      id: (typeof raw.id === 'string' && raw.id) ? raw.id.slice(0, 80) : uid('p'),
      name: (typeof raw.name === 'string' && raw.name.trim()) ? raw.name.trim().slice(0, 120) : 'Untitled Project',
      startDate: startDay !== null ? strFromDay(startDay) : strFromDay(snapFwd(todayDay())),
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
      version: 2,
      ui: {
        zoom: zoomIdx,
        durationUnit,
        criticalPath: !!rawUi.criticalPath,
        columns: cols.length ? cols : [...DEFAULT_COLUMNS],
        colWidths,
        showLabels: rawUi.showLabels !== false,
        tableWidth: (typeof rawUi.tableWidth === 'number' && isFinite(rawUi.tableWidth)) ? clamp(rawUi.tableWidth, 0.22, 0.75) : 0.54,
      },
      tasks: [],
    };

    const rawTasks = raw.tasks.slice(0, 5000);
    const oldToNew = new Map();
    const usedIds = new Set();
    let prevLevel = 0;

    for (const rt of rawTasks) {
      if (!rt || typeof rt !== 'object') continue;
      let id = (typeof rt.id === 'string' && rt.id) ? rt.id.slice(0, 80) : uid('t');
      if (usedIds.has(id)) id = uid('t');
      usedIds.add(id);
      if (typeof rt.id === 'string' && rt.id && !oldToNew.has(rt.id)) oldToNew.set(rt.id, id);

      let lvl = Number.isInteger(rt.level) ? rt.level : 0;
      if (lvl < 0) lvl = 0;
      if (p.tasks.length === 0) lvl = 0;
      if (lvl > prevLevel + 1) lvl = prevLevel + 1;
      prevLevel = lvl;

      const hasDur = rt.dur !== undefined && rt.dur !== null && Number.isFinite(Number(rt.dur));
      let dur = hasDur ? clamp(Math.round(Number(rt.dur)), 0, 3650) : 1;
      let milestone = !!rt.milestone;
      if (milestone) dur = 0;
      else if (hasDur && dur === 0) milestone = true;

      const sDay = dayFromStr(rt.start);
      const fDay = dayFromStr(rt.finish);
      const cDay = dayFromStr(rt.constraint);
      const pct = Number.isFinite(Number(rt.percent)) ? clamp(Math.round(Number(rt.percent)), 0, 100) : 0;

      p.tasks.push({
        id,
        name: (typeof rt.name === 'string' && rt.name.trim()) ? rt.name.slice(0, 300) : 'Task',
        dur,
        start: sDay !== null ? strFromDay(sDay) : p.startDate,
        finish: fDay !== null ? strFromDay(fDay) : (sDay !== null ? strFromDay(sDay) : p.startDate),
        percent: pct,
        level: lvl,
        manual: !!rt.manual,
        milestone,
        constraint: cDay !== null ? strFromDay(cDay) : null,
        notes: typeof rt.notes === 'string' ? rt.notes.slice(0, 5000) : '',
        preds: [],
        collapsed: !!rt.collapsed,
        color: (typeof rt.color === 'string' && COLOR_KEYS.has(rt.color)) ? rt.color : null,
        _rawPreds: Array.isArray(rt.preds) ? rt.preds : [],
      });
    }

    for (const t of p.tasks) {
      const mapped = [];
      const seen = new Set();
      for (const pr of t._rawPreds) {
        let rawId = null, type = 'FS', lag = 0;
        if (typeof pr === 'string') rawId = pr;
        else if (pr && typeof pr === 'object') {
          rawId = typeof pr.id === 'string' ? pr.id : null;
          type = ['FS', 'SS', 'FF', 'SF'].includes(pr.type) ? pr.type : 'FS';
          lag = clamp(Math.trunc(Number(pr.lag) || 0), -365, 365);
        }
        let pid = rawId ? oldToNew.get(rawId) : null;
        if (!pid && rawId && usedIds.has(rawId)) pid = rawId;
        if (!pid || pid === t.id || seen.has(pid)) continue;
        seen.add(pid);
        mapped.push({ id: pid, type, lag });
      }
      t.preds = mapped;
      delete t._rawPreds;
    }

    normalizeLevels(p.tasks);
    return p;
  }

  function makeSampleProject(name, startDate) {
    const p = {
      id: uid('p'),
      name,
      startDate,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: 2,
      ui: { zoom: SAMPLE_ZOOM_IDX, durationUnit: 'd', criticalPath: true, columns: [...DEFAULT_COLUMNS], colWidths: {}, showLabels: true, tableWidth: 0.54 },
      tasks: [],
    };
    const mk = (nm, dur, level, extra) => {
      const t = Object.assign({
        id: uid('t'), name: nm, dur, level, start: startDate, finish: startDate,
        percent: 0, preds: [], manual: false, milestone: false, constraint: null,
        notes: '', collapsed: false,
      }, extra || {});
      p.tasks.push(t);
      return t;
    };
    mk('Website Redesign', 1, 0, { notes: 'Summary task — dates and % complete roll up from the subtasks.' });
    const kick = mk('Kickoff & Planning', 1, 1, { percent: 100 });
    const reqs = mk('Requirements Gathering', 5, 1, { percent: 100, preds: [{ id: kick.id, type: 'FS', lag: 0 }] });
    const design = mk('UX / UI Design', 8, 1, { percent: 60, preds: [{ id: reqs.id, type: 'FS', lag: 0 }] });
    mk('Content Creation', 5, 1, { percent: 35, preds: [{ id: design.id, type: 'SS', lag: 2 }] });
    const dev = mk('Development', 10, 1, { percent: 10, preds: [{ id: design.id, type: 'FS', lag: 0 }] });
    const qa = mk('QA & Testing', 5, 1, { percent: 0, preds: [{ id: dev.id, type: 'FS', lag: 0 }] });
    mk('Launch', 0, 1, { milestone: true, percent: 0, preds: [{ id: qa.id, type: 'FS', lag: 0 }], notes: 'Go-live milestone.' });
    return p;
  }

  function openProject(raw) {
    let p;
    try { p = normalizeProject(raw); }
    catch (err) { toast((err && err.message) || 'Invalid project', 'err'); return; }

    project = p;
    selectOnly(null);
    undoStack = [];
    redoStack = [];
    lastRange = null;
    pendingScrollAnchor = null;
    pendingFocus = null;
    drag = null;

    hideWelcome();
    applyTableWidth();
    chartPane.scrollLeft = 0;
    chartPane.scrollTop = 0;
    tablePane.scrollLeft = 0;
    tablePane.scrollTop = 0;
    derived = computeSchedule(project);
    renderAll();
    scrollToScheduleStart();
    updateTitle();
    saveProjectNow();
    requestAnimationFrame(() => { applyTableWidth(); });
  }

  function scrollToScheduleStart() {
    if (!project || !lastRange) return;
    let minDay = dayFromStr(project.startDate);
    for (const t of project.tasks) {
      const d = dayFromStr(t.start);
      if (d !== null && (minDay === null || d < minDay)) minDay = d;
    }
    if (minDay === null) return;
    chartPane.scrollLeft = Math.max(0, (minDay - lastRange.start) * lastRange.px - 24);
  }

  function hideWelcome() { welcomeEl.hidden = true; }

  function clearPlanner() {
    tableHeader.innerHTML = '';
    tableRows.innerHTML = '';
    tableInner.style.minWidth = '';
    hdrTop.innerHTML = '';
    hdrBottom.innerHTML = '';
    chartHeader.style.width = '';
    chartBody.innerHTML = '';
    chartBody.style.width = '';
    chartBody.style.height = '';
    chartBody.style.removeProperty('--px');
    timeline.style.width = '';
    tablePane.style.width = '';
    statusLeft.textContent = 'J-GANTT ready';
    statusMid.textContent = '';
    statusRight.textContent = '';
  }

  function goHome() {
    if (!project) return;
    saveProjectNow();
    project = null;
    derived = null;
    selectOnly(null);
    undoStack = [];
    redoStack = [];
    lastRange = null;
    pendingScrollAnchor = null;
    pendingFocus = null;
    drag = null;
    clearPlanner();
    showWelcome();
  }

  function showWelcome() {
    closeContextMenu();
    closeModal();
    renderWelcome();
    welcomeEl.hidden = false;
    updateToolbarState();
    requestAnimationFrame(() => {
      if (welcomeEl.hidden) return;
      if (newProjName) { newProjName.focus(); newProjName.select(); }
    });
  }

  function saveProjectNow() {
    if (!project) return;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    const now = new Date().toISOString();
    project.updatedAt = now;
    try {
      const ok1 = store.set(STORAGE.project(project.id), JSON.stringify(project));
      const idx = loadIndex().filter(e => e.id !== project.id);
      idx.unshift({ id: project.id, name: project.name, updatedAt: now, taskCount: project.tasks.length });
      const ok2 = store.set(STORAGE.index, JSON.stringify(idx.slice(0, 40)));
      if (!ok1 || !ok2) warnStorage();
    } catch (err) {
      console.warn('Saving failed', err);
      warnStorage();
    }
  }

  function scheduleSave() {
    if (!project) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = null; saveProjectNow(); }, 300);
  }

  function exportProject() {
    if (!project) return;
    saveProjectNow();
    const data = JSON.stringify(project, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safe = (project.name || 'project').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'project';
    a.href = url;
    a.download = safe + '.jgantt.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
    toast('Project saved as JSON file', 'ok');
  }

  function loadProjectById(id) {
    const raw = store.get(STORAGE.project(id));
    if (!raw) {
      toast('Project data was not found in browser storage', 'err');
      renderWelcome();
      return;
    }
    try {
      openProject(JSON.parse(raw));
      toast('Project reopened', 'ok');
    } catch (err) {
      console.error(err);
      toast('Could not open project — the stored data is corrupted', 'err');
    }
  }

  function deleteRecent(id) {
    const idx = loadIndex();
    const entry = idx.find(e => e.id === id);
    const label = entry ? entry.name : 'this project';
    if (!window.confirm(`Delete “${label}” from this browser? This cannot be undone. (Exported JSON files are not affected.)`)) return;
    store.del(STORAGE.project(id));
    store.set(STORAGE.index, JSON.stringify(idx.filter(e => e.id !== id)));
    renderWelcome();
    toast('Project removed from browser storage', 'info');
  }

  // ---------- history ----------

  function snapshot() {
    if (!project) return '{}';
    const ui = project.ui;
    const copy = Object.assign({}, project);
    delete copy.ui;
    return JSON.stringify(copy);
  }

  function pushUndo() {
    if (!project) return;
    undoStack.push(snapshot());
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
    updateToolbarState();
  }

  function undo() {
    if (!project || !undoStack.length) return;
    redoStack.push(snapshot());
    const s = undoStack.pop();
    const ui = project.ui;
    try {
      const data = JSON.parse(s);
      data.ui = ui;
      project = normalizeProject(data);
    } catch (err) { toast('Undo failed', 'err'); return; }
    pruneSelectionExisting();
    refresh();
  }

  function redo() {
    if (!project || !redoStack.length) return;
    undoStack.push(snapshot());
    const s = redoStack.pop();
    const ui = project.ui;
    try {
      const data = JSON.parse(s);
      data.ui = ui;
      project = normalizeProject(data);
    } catch (err) { toast('Redo failed', 'err'); return; }
    pruneSelectionExisting();
    refresh();
  }

  function change(fn, opts) {
    if (!project) return;
    if (!opts || opts.history !== false) pushUndo();
    fn();
    refresh();
  }

  // ---------- selection & structure helpers ----------

  function findTask(id) {
    if (!project || !id) return null;
    return project.tasks.find(t => t.id === id) || null;
  }
  function selectedTask() { return selectedId ? findTask(selectedId) : null; }
  function selectedTaskIds() {
    if (!project) return [];
    const out = [];
    for (const t of project.tasks) if (selectedIds.has(t.id)) out.push(t.id);
    return out;
  }
  function selectOnly(id) {
    selectedId = id || null;
    selectedIds = new Set(selectedId ? [selectedId] : []);
    selectionAnchorId = selectedId;
  }
  function pruneSelectionExisting() {
    if (!project) { selectOnly(null); return; }
    const valid = new Set(project.tasks.map(t => t.id));
    const next = new Set();
    for (const id of selectedIds) if (valid.has(id)) next.add(id);
    selectedIds = next;
    if (selectedId && !selectedIds.has(selectedId)) selectedId = null;
    if (!selectedId) {
      for (const t of project.tasks) if (selectedIds.has(t.id)) { selectedId = t.id; break; }
    }
    if (selectedId) selectedIds.add(selectedId);
    if (selectionAnchorId && !selectedIds.has(selectionAnchorId)) selectionAnchorId = selectedId;
    if (!selectedId) selectionAnchorId = null;
  }
  function pruneSelection() {
    if (!project) { selectOnly(null); return; }
    pruneSelectionExisting();
    const vis = new Set(visibleTasks().map(t => t.id));
    const next = new Set();
    for (const id of selectedIds) if (vis.has(id)) next.add(id);
    selectedIds = next;
    if (selectedId && !selectedIds.has(selectedId)) selectedId = null;
    if (!selectedId) {
      for (const t of project.tasks) if (selectedIds.has(t.id)) { selectedId = t.id; break; }
    }
    if (selectedId) selectedIds.add(selectedId);
    if (selectionAnchorId && !selectedIds.has(selectionAnchorId)) selectionAnchorId = selectedId;
    if (!selectedId) selectionAnchorId = null;
  }
  function applySelectionUI() {
    tableRows.querySelectorAll('.trow').forEach(el => el.classList.toggle('selected', selectedIds.has(el.dataset.id)));
    chartBody.querySelectorAll('.chart-row').forEach(el => el.classList.toggle('selected', selectedIds.has(el.dataset.id)));
    updateToolbarState();
  }
  function setSelected(id, opts) {
    if (!project) return;
    const o = opts || {};
    if (!id || !findTask(id)) {
      selectOnly(null);
      applySelectionUI();
      return;
    }
    if (o.range && selectionAnchorId && findTask(selectionAnchorId)) {
      const vis = visibleTasks().map(t => t.id);
      const a = vis.indexOf(selectionAnchorId);
      const b = vis.indexOf(id);
      if (a >= 0 && b >= 0) {
        const lo = Math.min(a, b), hi = Math.max(a, b);
        selectedIds = new Set(vis.slice(lo, hi + 1));
        selectedId = id;
        applySelectionUI();
        return;
      }
    }
    if (o.toggle) {
      if (selectedIds.has(id)) {
        selectedIds.delete(id);
        if (selectedId === id || !selectedIds.has(selectedId)) {
          selectedId = null;
          const rest = selectedTaskIds();
          if (rest.length) selectedId = rest[0];
        }
        if (selectionAnchorId && !selectedIds.has(selectionAnchorId)) selectionAnchorId = selectedId;
      } else {
        selectedIds.add(id);
        selectedId = id;
        selectionAnchorId = id;
      }
      if (selectedId) selectedIds.add(selectedId);
      applySelectionUI();
      return;
    }
    if (selectedId === id && selectedIds.size === 1 && selectedIds.has(id)) { updateToolbarState(); return; }
    selectOnly(id);
    applySelectionUI();
  }

  function isAncestor(ancId, id, a) {
    let cur = a.parentOf.get(id);
    while (cur) {
      if (cur === ancId) return true;
      cur = a.parentOf.get(cur);
    }
    return false;
  }

  function subtreeRange(tasks, i) {
    if (i < 0 || i >= tasks.length) return [i, i];
    const lvl = tasks[i].level;
    let j = i + 1;
    while (j < tasks.length && tasks[j].level > lvl) j++;
    return [i, j];
  }

  function countDesc(node) {
    let n = 0;
    for (const c of node.children) n += 1 + countDesc(c);
    return n;
  }

  function createsCycle(predId, taskId) {
    if (predId === taskId) return true;
    if (!project) return false;
    const adj = new Map(project.tasks.map(t => [t.id, []]));
    for (const t of project.tasks) {
      for (const p of (t.preds || [])) {
        if (adj.has(p.id)) adj.get(p.id).push(t.id);
      }
    }
    const seen = new Set();
    const stack = [taskId];
    while (stack.length) {
      const cur = stack.pop();
      if (cur === predId) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const nxt of (adj.get(cur) || [])) stack.push(nxt);
    }
    return false;
  }

  function previousLinkCandidate(t, a) {
    if (!project || !t) return null;
    const tasks = project.tasks;
    const i = tasks.indexOf(t);
    if (i <= 0) return null;
    const cand = tasks[i - 1];
    if (isAncestor(cand.id, t.id, a)) return null;
    return cand;
  }

  function cleanupSummaries() {
    if (!project) return 0;
    const a = analyzeStructure(project.tasks);
    let cleared = 0;
    for (const t of project.tasks) {
      if (!a.summaryIds.has(t.id)) continue;
      if (t.preds && t.preds.length) { cleared += t.preds.length; t.preds = []; }
      t.manual = false;
      t.milestone = false;
      t.constraint = null;
    }
    return cleared;
  }

  function visibleTasks() {
    if (!project || !derived) return [];
    const out = [];
    const hideAbove = [];
    for (const t of project.tasks) {
      while (hideAbove.length && t.level <= hideAbove[hideAbove.length - 1]) hideAbove.pop();
      if (hideAbove.length) continue;
      out.push(t);
      if (derived.summaryIds.has(t.id) && t.collapsed) hideAbove.push(t.level);
    }
    return out;
  }

  // ---------- task operations ----------

  function defaultNewTask(o) {
    const start = o.start || project.startDate;
    const ms = !!o.milestone;
    return {
      id: uid('t'),
      name: o.name || 'New Task',
      dur: ms ? 0 : Math.max(1, Math.round(o.dur || 1)),
      start,
      finish: start,
      percent: clamp(o.percent || 0, 0, 100),
      preds: (o.preds || []).map(p => ({ id: p.id, type: p.type || 'FS', lag: p.lag || 0 })),
      manual: false,
      milestone: ms,
      level: o.level || 0,
      constraint: null,
      notes: '',
      collapsed: false,
      color: null,
    };
  }

  function scrollToTask(id) {
    if (!project) return;
    const vtasks = visibleTasks();
    const idx = vtasks.findIndex(t => t.id === id);
    if (idx < 0) return;
    const top = HEADER_H + idx * ROW_H;
    const bottom = top + ROW_H;
    for (const pane of [tablePane, chartPane]) {
      const viewTop = pane.scrollTop + HEADER_H + 2;
      const viewBottom = pane.scrollTop + pane.clientHeight - 12;
      if (top < viewTop) pane.scrollTop = Math.max(0, top - HEADER_H - 2);
      else if (bottom > viewBottom) pane.scrollTop = bottom - pane.clientHeight + 12;
    }
    tablePane.scrollTop = chartPane.scrollTop;
  }

  function focusField(id, field, select) {
    if (!tableRows) return;
    const row = Array.from(tableRows.querySelectorAll('.trow')).find(r => r.dataset.id === id);
    const inp = row && row.querySelector(`[data-field="${field}"]`);
    if (!inp) return;
    try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); }
    if (select) { try { inp.select(); } catch (e) { /* ignore */ } }
  }

  function focusName(id, select) {
    const row = Array.from(tableRows.querySelectorAll('.trow')).find(r => r.dataset.id === id);
    const inp = row && row.querySelector('input[data-field="name"]');
    if (!inp) return;
    try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); }
    if (select) inp.select();
  }

  function applyPendingFocus() {
    if (!pendingFocus) return;
    const pf = pendingFocus;
    pendingFocus = null;
    focusField(pf.id, pf.field, pf.field === 'dur');
  }

  function postAdd(id, focus) {
    scrollToTask(id);
    if (focus !== false) requestAnimationFrame(() => focusName(id, true));
  }

  function addTaskBelow(selectedIdArg, kind) {
    if (!project) return;
    const tasks = project.tasks;
    const isMs = kind === 'milestone';
    const sel = selectedIdArg ? findTask(selectedIdArg) : null;
    let insertAt, level, startStr;
    if (sel) {
      const i = tasks.indexOf(sel);
      const [, e] = subtreeRange(tasks, i);
      insertAt = e;
      level = sel.level;
      startStr = sel.start;
    } else {
      insertAt = tasks.length;
      level = 0;
      startStr = project.startDate;
    }
    const name = isMs ? 'New Milestone' : 'New Task';
    const nt = defaultNewTask({ name, dur: isMs ? 0 : 1, milestone: isMs, level, start: startStr });
    change(() => {
      if (sel && derived && derived.summaryIds.has(sel.id)) sel.collapsed = false;
      tasks.splice(insertAt, 0, nt);
      selectOnly(nt.id);
    });
    postAdd(nt.id, true);
  }

  function addTaskAbove(selectedIdArg, kind) {
    if (!project) return;
    const tasks = project.tasks;
    const isMs = kind === 'milestone';
    const sel = selectedIdArg ? findTask(selectedIdArg) : null;
    let insertAt, level, startStr;
    if (sel) {
      insertAt = tasks.indexOf(sel);
      level = sel.level;
      startStr = sel.start;
    } else {
      insertAt = 0;
      level = 0;
      startStr = project.startDate;
    }
    const name = isMs ? 'New Milestone' : 'New Task';
    const nt = defaultNewTask({ name, dur: isMs ? 0 : 1, milestone: isMs, level, start: startStr });
    change(() => {
      tasks.splice(insertAt, 0, nt);
      selectOnly(nt.id);
    });
    postAdd(nt.id, true);
  }

  function addSubtask(selectedIdArg) {
    if (!project) return;
    const tasks = project.tasks;
    const sel = findTask(selectedIdArg);
    if (!sel) return;
    const a = analyzeStructure(tasks);
    const isSum = a.summaryIds.has(sel.id);
    const i = tasks.indexOf(sel);
    let insertAt, nt;

    if (isSum) {
      const [, e] = subtreeRange(tasks, i);
      insertAt = e;
      nt = defaultNewTask({ name: 'New Subtask', dur: 1, level: sel.level + 1, start: sel.start });
    } else {
      insertAt = i + 1;
      nt = defaultNewTask({
        name: 'New Subtask',
        dur: Math.max(1, sel.dur || 1),
        level: sel.level + 1,
        start: sel.start,
        percent: sel.percent || 0,
        preds: sel.preds || [],
      });
    }

    change(() => {
      tasks.splice(insertAt, 0, nt);
      if (isSum) {
        sel.collapsed = false;
      } else {
        sel.preds = [];
        sel.constraint = null;
        sel.manual = false;
        sel.milestone = false;
        sel.collapsed = false;
      }
      normalizeLevels(tasks);
      cleanupSummaries();
      selectOnly(nt.id);
    });

    if (!isSum) toast('Task became a summary with a new subtask', 'info');
    postAdd(nt.id, true);
  }

  function duplicateTask(id) {
    if (!project) return;
    const tasks = project.tasks;
    const t = findTask(id);
    if (!t) return;
    const i = tasks.indexOf(t);
    const [, e] = subtreeRange(tasks, i);
    const block = tasks.slice(i, e);
    const idMap = new Map(block.map(x => [x.id, uid('t')]));
    const copies = block.map(x => Object.assign({}, x, {
      id: idMap.get(x.id),
      preds: (x.preds || []).map(p => ({ id: idMap.get(p.id) || p.id, type: p.type, lag: p.lag })),
      collapsed: false,
    }));
    change(() => {
      tasks.splice(e, 0, ...copies);
      selectOnly(copies[0].id);
    });
    toast('Task duplicated', 'ok');
    postAdd(copies[0].id, false);
  }

  function deleteTask(id, opts) {
    if (!project) return;
    const tasks = project.tasks;
    const t = findTask(id);
    if (!t) return;
    const i = tasks.indexOf(t);
    const a = analyzeStructure(tasks);
    const node = a.nodeOf.get(id);
    const descCount = node ? countDesc(node) : 0;
    if (descCount > 0 && !(opts && opts.skipConfirm)) {
      if (!window.confirm(`Delete “${t.name}” and its ${descCount} subtask${descCount === 1 ? '' : 's'}?`)) return;
    }
    change(() => {
      const [s, e] = subtreeRange(tasks, i);
      const removed = new Set(tasks.slice(s, e).map(x => x.id));
      tasks.splice(s, e - s);
      for (const x of tasks) {
        if (x.preds && x.preds.length) x.preds = x.preds.filter(p => !removed.has(p.id));
      }
      normalizeLevels(tasks);
      if (selectedId && removed.has(selectedId)) selectedId = null;
    });
    toast('Task deleted — press Ctrl+Z to undo', 'info');
  }

  function planIndent(tasks, ids, delta) {
    if (!project || !Array.isArray(ids) || !ids.length) return null;
    const sel = new Set(ids);
    const a = analyzeStructure(tasks);
    const roots = [];
    for (const t of tasks) {
      if (!sel.has(t.id)) continue;
      let cur = a.parentOf.get(t.id);
      let under = false;
      while (cur) {
        if (sel.has(cur)) { under = true; break; }
        cur = a.parentOf.get(cur);
      }
      if (!under) roots.push(t);
    }
    if (!roots.length) return null;
    const levels = tasks.map(t => t.level);
    const changes = [];
    for (const t of roots) {
      const i = tasks.indexOf(t);
      if (delta > 0) {
        const prevLvl = i > 0 ? levels[i - 1] : -1;
        if (i <= 0 || prevLvl < levels[i]) return null;
      } else if (levels[i] <= 0) {
        continue;
      }
      const [, e] = subtreeRange(tasks, i);
      for (let k = i; k < e; k++) levels[k] = Math.max(0, levels[k] + delta);
      changes.push(t.id);
    }
    if (!changes.length) return null;
    return { levels: levels, changes: changes };
  }

  function indentTasks(ids) {
    if (!project) return;
    const list = Array.isArray(ids) ? ids : (ids ? [ids] : selectedTaskIds());
    if (!list.length) return;
    const plan = planIndent(project.tasks, list, 1);
    if (!plan) {
      toast(list.length > 1 ? 'Cannot indent the selected tasks' : 'Indent needs a task directly above at the same or deeper level', 'info');
      return;
    }
    change(() => {
      for (let k = 0; k < project.tasks.length; k++) project.tasks[k].level = plan.levels[k];
      normalizeLevels(project.tasks);
      const cleared = cleanupSummaries();
      if (cleared) toast('Predecessors were removed because summary tasks roll up their subtasks', 'info');
    });
  }

  function outdentTasks(ids) {
    if (!project) return;
    const list = Array.isArray(ids) ? ids : (ids ? [ids] : selectedTaskIds());
    if (!list.length) return;
    const plan = planIndent(project.tasks, list, -1);
    if (!plan) return;
    change(() => {
      for (let k = 0; k < project.tasks.length; k++) project.tasks[k].level = plan.levels[k];
      normalizeLevels(project.tasks);
      cleanupSummaries();
    });
  }

  function indentTask(id) { indentTasks(id ? [id] : selectedTaskIds()); }
  function outdentTask(id) { outdentTasks(id ? [id] : selectedTaskIds()); }

  function moveTask(id, dir) {
    if (!project) return;
    const tasks = project.tasks;
    const t = findTask(id);
    if (!t) return;
    const a = analyzeStructure(tasks);
    const node = a.nodeOf.get(t.id);
    if (!node) return;
    const siblings = node.parent ? node.parent.children : a.roots;
    const si = siblings.indexOf(node);
    const target = siblings[si + dir];
    if (!target) return;
    const [cs, ce] = subtreeRange(tasks, tasks.indexOf(t));
    const ts = tasks.indexOf(target.task);
    if (dir < 0) {
      const [ps, pe] = subtreeRange(tasks, ts);
      const cur = tasks.slice(cs, ce);
      const prev = tasks.slice(ps, pe);
      change(() => { tasks.splice(ps, ce - ps, ...cur, ...prev); });
    } else {
      const [ns, ne] = subtreeRange(tasks, ts);
      const cur = tasks.slice(cs, ce);
      const next = tasks.slice(ns, ne);
      change(() => { tasks.splice(cs, ne - cs, ...next, ...cur); });
    }
    scrollToTask(id);
  }

  function toggleCollapse(id) {
    if (!project || !derived || !derived.summaryIds.has(id)) return;
    const t = findTask(id);
    if (!t) return;
    const hiding = !t.collapsed;
    t.collapsed = hiding;
    if (hiding) {
      const a = analyzeStructure(project.tasks);
      let primaryHidden = !!(selectedId && selectedId !== id && isAncestor(id, selectedId, a));
      const next = new Set();
      for (const sid of selectedIds) {
        if (isAncestor(id, sid, a)) {
          if (sid === selectedId) primaryHidden = true;
        } else next.add(sid);
      }
      selectedIds = next;
      if (primaryHidden) { selectedId = id; selectedIds.add(id); }
      if (selectedId && !selectedIds.has(selectedId)) selectedId = null;
      if (!selectedId && selectedIds.size) {
        for (const t of project.tasks) if (selectedIds.has(t.id)) { selectedId = t.id; break; }
      }
      if (selectedId) selectedIds.add(selectedId);
      if (selectionAnchorId && !selectedIds.has(selectionAnchorId)) selectionAnchorId = selectedId;
    }
    refresh();
  }

  function setPercent(id, v) {
    if (!project) return;
    const t = findTask(id);
    if (!t || derived.summaryIds.has(id)) return;
    change(() => { t.percent = clamp(Math.round(v), 0, 100); });
  }

  function setTasksColor(ids, key) {
    if (!project) return;
    const list = Array.isArray(ids) ? ids : (ids ? [ids] : selectedTaskIds());
    const val = (key && COLOR_KEYS.has(key)) ? key : null;
    const targets = [];
    for (const id of list) {
      const t = findTask(id);
      if (t && (t.color || null) !== val) targets.push(t);
    }
    if (!targets.length) return;
    change(() => { for (const t of targets) t.color = val; });
  }
  function setTaskColor(id, key) { setTasksColor([id], key); }

  function toggleMilestone(id) {
    if (!project) return;
    const t = findTask(id);
    if (!t || derived.summaryIds.has(id)) return;
    change(() => {
      if (t.milestone || t.dur === 0) { t.milestone = false; t.dur = 1; }
      else { t.milestone = true; t.dur = 0; }
    });
  }

  function toggleManual(id) {
    if (!project) return;
    const t = findTask(id);
    if (!t || derived.summaryIds.has(id)) return;
    change(() => {
      t.manual = !t.manual;
      if (t.manual) t.constraint = null;
    });
    toast(t.manual ? 'Manually scheduled — predecessors will no longer move this task' : 'Auto scheduled — driven by predecessors', 'info');
  }

  function clearConstraint(id) {
    if (!project) return;
    const t = findTask(id);
    if (!t) return;
    change(() => { t.constraint = null; });
  }

  function unlinkAll(id) {
    if (!project) return;
    const t = findTask(id);
    if (!t || !t.preds.length) return;
    const n = t.preds.length;
    change(() => { t.preds = []; });
    toast(`Removed ${n} predecessor${n === 1 ? '' : 's'}`, 'info');
  }

  function linkToPrevious(id) {
    if (!project) return;
    const t = findTask(id);
    if (!t) return;
    const a = analyzeStructure(project.tasks);
    if (a.summaryIds.has(t.id)) { toast('Summary tasks roll up subtasks and cannot have predecessors', 'info'); return; }
    const cand = previousLinkCandidate(t, a);
    if (!cand) { toast('No valid task above to link to', 'info'); return; }
    if (t.preds.some(p => p.id === cand.id)) { toast('Already linked to the task above', 'info'); return; }
    if (createsCycle(cand.id, t.id)) { toast('That link would create a dependency cycle', 'err'); return; }
    change(() => { t.preds.push({ id: cand.id, type: 'FS', lag: 0 }); });
    toast(`Linked ${cand.name} → ${t.name} (FS)`, 'ok');
  }

  // ---------- predecessors text (table cell) ----------

  function formatPreds(t) {
    if (!project) return '';
    const out = [];
    for (const p of t.preds) {
      const idx = project.tasks.findIndex(x => x.id === p.id);
      if (idx < 0) continue;
      let s = String(idx + 1);
      const type = p.type || 'FS';
      if (type !== 'FS' || (p.lag || 0) !== 0) {
        s += type;
        if (p.lag) s += (p.lag > 0 ? '+' : '') + p.lag;
      }
      out.push(s);
    }
    return out.join(', ');
  }

  function parsePreds(text, task) {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) return { ok: true, preds: [] };
    const tokens = raw.split(/[;,\n]+/).map(s => s.trim()).filter(Boolean);
    const out = [];
    const seen = new Set();
    const a = analyzeStructure(project.tasks);
    for (const tok of tokens) {
      const m = /^(\d+)\s*(FS|SS|FF|SF)?\s*([+-]\s*\d+)?$/i.exec(tok);
      if (!m) {
        return { ok: false, error: `Invalid predecessor “${tok}” — use row # with optional type and lag, e.g. 2, 3SS+1, 4FF-1` };
      }
      const num = parseInt(m[1], 10);
      const target = project.tasks[num - 1];
      if (!target) return { ok: false, error: `No task with row #${num}` };
      if (target.id === task.id) return { ok: false, error: 'A task cannot be its own predecessor' };
      if (isAncestor(target.id, task.id, a)) return { ok: false, error: `“${target.name}” is a parent of this task` };
      const type = (m[2] || 'FS').toUpperCase();
      let lag = 0;
      if (m[3]) lag = parseInt(m[3].replace(/\s+/g, ''), 10) || 0;
      lag = clamp(lag, -365, 365);
      if (seen.has(target.id)) continue;
      if (createsCycle(target.id, task.id)) {
        return { ok: false, error: `Linking “${target.name}” → “${task.name}” would create a dependency cycle` };
      }
      seen.add(target.id);
      out.push({ id: target.id, type, lag });
    }
    return { ok: true, preds: out };
  }

  function applyFieldEdit(t, field, rawValue) {
    if (!project || !t) return;
    const isSum = derived.summaryIds.has(t.id);

    if (field === 'name') {
      const v = String(rawValue).trim();
      if (!v) { refresh(); return; }
      if (v === t.name) return;
      change(() => { t.name = v.slice(0, 300); });
      return;
    }

    if (field === 'notes') {
      const v = String(rawValue).slice(0, 5000);
      if (v === (t.notes || '')) return;
      change(() => { t.notes = v; });
      return;
    }

    if (field === 'dur') {
      if (isSum) { refresh(); return; }
      const numeric = /^\s*[0-9]+(?:[.,][0-9]+)?\s*$/.test(String(rawValue));
      let n = numeric ? parseDurationInput(rawValue, project.ui.durationUnit) : null;
      if (n === null) {
        toast('Invalid duration — enter a number', 'err');
        refresh();
        return;
      }
      n = clamp(n, 0, 3650);
      if (n === t.dur && (n !== 0 || t.milestone)) { refresh(); return; }
      change(() => { t.dur = n; t.milestone = n === 0; });
      return;
    }

    if (field === 'start') {
      if (isSum) { refresh(); return; }
      const d = dayFromStr(rawValue);
      if (d === null) { refresh(); return; }
      const targetStr = strFromDay(snapFwd(d));
      const predsExist = t.preds.some(p => project.tasks.some(x => x.id === p.id));
      const needConstraint = !t.manual && predsExist;
      if (t.start === targetStr && (!needConstraint || t.constraint === targetStr)) { refresh(); return; }
      change(() => {
        if (t.manual || !predsExist) { t.start = targetStr; t.constraint = null; }
        else { t.constraint = targetStr; t.start = targetStr; }
      });
      if (!t.manual && predsExist && t.start !== targetStr) {
        toast(`Start is constrained by predecessors — scheduled for ${t.start}`, 'info');
      }
      return;
    }

    if (field === 'preds') {
      if (isSum) { refresh(); return; }
      const res = parsePreds(rawValue, t);
      if (!res.ok) { toast(res.error, 'err'); refresh(); return; }
      change(() => { t.preds = res.preds; });
      return;
    }

    if (field === 'prog') {
      if (isSum) { refresh(); return; }
      let n = Math.round(Number(rawValue));
      if (!Number.isFinite(n)) { refresh(); return; }
      n = clamp(n, 0, 100);
      if (n === t.percent) return;
      change(() => { t.percent = n; });
      return;
    }
  }

  // ---------- task context menu ----------

  function openTaskMenu(taskId, x, y) {
    if (!findTask(taskId)) return;
    if (!selectedIds.has(taskId)) setSelected(taskId);
    const build = () => {
      const t = findTask(taskId);
      if (!t) return [];
      const a = analyzeStructure(project.tasks);
      const isSum = a.summaryIds.has(t.id);
      const i = project.tasks.indexOf(t);
      const node = a.nodeOf.get(t.id);
      const siblings = node.parent ? node.parent.children : a.roots;
      const si = siblings.indexOf(node);
      const cand = !isSum ? previousLinkCandidate(t, a) : null;
      const canLink = !!cand && !t.preds.some(p => p.id === cand.id) && !createsCycle(cand.id, t.id);
      const isMs = !isSum && (t.milestone || t.dur === 0);
      const targetIds = selectedIds.has(t.id) ? selectedTaskIds() : [t.id];
      const canIndent = !!planIndent(project.tasks, targetIds, 1);
      const canOutdent = !!planIndent(project.tasks, targetIds, -1);
      let commonColor = (t.color || null);
      for (const id of targetIds) {
        const x = findTask(id);
        if (!x || (x.color || null) !== commonColor) { commonColor = undefined; break; }
      }

      const items = [
        { label: 'Task Details…', icon: 'info', hint: 'Double-click', action: () => openDetailsModal(t.id) },
        { label: 'Rename', icon: 'pencil', hint: 'F2', action: () => { scrollToTask(t.id); focusName(t.id, true); } },
        { label: 'Add Task Above', icon: 'plus', action: () => addTaskAbove(t.id, 'task') },
        { label: 'Add Task Below', icon: 'plus', hint: 'Insert', action: () => addTaskBelow(t.id, 'task') },
        { label: 'Add Subtask', icon: 'subtask', action: () => addSubtask(t.id) },
        { label: 'Add Milestone Below', icon: 'diamond', action: () => addTaskBelow(t.id, 'milestone') },
        { label: 'Duplicate', icon: 'copy', action: () => duplicateTask(t.id) },
        { label: 'Delete Task', icon: 'trash', danger: true, hint: 'Del', action: () => deleteTask(t.id) },
        { separator: true },
        { label: 'Indent', icon: 'indent', hint: 'Alt+→', disabled: !canIndent, action: () => indentTasks(targetIds) },
        { label: 'Outdent', icon: 'outdent', hint: 'Alt+←', disabled: !canOutdent, action: () => outdentTasks(targetIds) },
        { label: 'Move Up', icon: 'arrowUp', hint: 'Alt+↑', disabled: si <= 0, action: () => moveTask(t.id, -1) },
        { label: 'Move Down', icon: 'arrowDown', hint: 'Alt+↓', disabled: si < 0 || si >= siblings.length - 1, action: () => moveTask(t.id, 1) },
        { separator: true },
        {
          label: 'Progress', icon: 'target',
          submenu: [0, 25, 50, 75, 100].map(v => ({
            label: `${v}%${v === 100 ? ' — Complete' : v === 0 ? ' — Not started' : ''}`,
            icon: (!isSum && t.percent === v) ? 'check' : 'square',
            disabled: isSum,
            action: () => setPercent(t.id, v),
          })).concat(isSum ? [] : [
            { separator: true },
            { label: 'Custom…', icon: 'pencil', action: () => openDetailsModal(t.id) },
          ]),
        },
        {
          label: 'Bar Color', icon: 'droplet',
          submenu: [
            { label: 'Default', swatch: 'linear-gradient(90deg, #6366f1, #22d3ee)', checked: commonColor === null, action: () => setTasksColor(targetIds, null) },
            { separator: true },
          ].concat(COLOR_PALETTE.map(c => ({
            label: c.label, swatch: c.swatch, checked: commonColor === c.key,
            action: () => setTasksColor(targetIds, c.key),
          }))),
        },
        { label: isMs ? 'Convert to Task' : 'Mark as Milestone', icon: 'diamond', disabled: isSum, action: () => toggleMilestone(t.id) },
        { label: t.manual ? 'Auto Schedule' : 'Manual Schedule', icon: t.manual ? 'unlock' : 'lock', disabled: isSum, action: () => toggleManual(t.id) },
        { label: 'Clear Start Constraint', icon: 'pin', disabled: isSum || !t.constraint, action: () => clearConstraint(t.id) },
        { label: (t.notes && t.notes.trim()) ? 'Edit Notes…' : 'Add Notes…', icon: 'note', action: () => openDetailsModal(t.id) },
        { separator: true },
        { label: 'Link to Task Above', icon: 'link', disabled: !canLink, action: () => linkToPrevious(t.id) },
        { label: 'Add Predecessor…', icon: 'plus', disabled: isSum, action: () => openDetailsModal(t.id, { focusPreds: true }) },
        { label: 'Unlink All Predecessors', icon: 'unlink', disabled: isSum || !t.preds.length, action: () => unlinkAll(t.id) },
      ];
      if (isSum) {
        items.push({ separator: true });
        items.push({
          label: t.collapsed ? 'Expand Subtasks' : 'Collapse Subtasks',
          icon: t.collapsed ? 'chevronRight' : 'chevronDown',
          action: () => toggleCollapse(t.id),
        });
      }
      return items;
    };
    openContextMenu(x, y, build);
  }

  // ---------- columns context menu ----------

  function colWidth(col) {
    if (project && project.ui && project.ui.colWidths && Number.isFinite(Number(project.ui.colWidths[col]))) {
      return clamp(Math.round(Number(project.ui.colWidths[col])), COL_MIN_RESIZE[col] || 30, 900);
    }
    return COL_DEFAULT_W[col] || 80;
  }

  function applyColWidths() {
    if (!project) return;
    for (const c of COLUMN_ORDER) {
      tableInner.style.setProperty('--cw-' + c, colWidth(c) + 'px');
    }
    let total = 0;
    for (const c of project.ui.columns) total += colWidth(c);
    tableInner.style.minWidth = total + 'px';
  }

  function openColumnsMenu(x, y) {
    if (!project) return;
    const build = () => {
      const cols = project.ui.columns;
      const items = COLUMN_ORDER.map(c => ({
        label: COLUMN_LABELS[c],
        icon: cols.includes(c) ? 'check' : 'square',
        keepOpen: true,
        action: () => toggleColumn(c),
      }));
      items.push({ separator: true });
      items.push({
        label: 'Reset columns (order, widths, visibility)',
        icon: 'rotate',
        keepOpen: true,
        action: () => {
          project.ui.columns = [...DEFAULT_COLUMNS];
          project.ui.colWidths = {};
          renderAll();
          scheduleSave();
        },
      });
      return items;
    };
    openContextMenu(x, y, build);
  }

  function toggleColumn(col) {
    if (!project) return;
    const cols = project.ui.columns.slice();
    const at = cols.indexOf(col);
    if (at >= 0) {
      if (cols.length <= 1) { toast('At least one column must stay visible', 'info'); return; }
      cols.splice(at, 1);
    } else {
      cols.push(col);
    }
    project.ui.columns = cols;
    renderAll();
    scheduleSave();
  }

  // ---------- optimal column width (double-click a column border) ----------

  let _measureCtx = null;
  function textWidth(text, font) {
    if (!_measureCtx) {
      const c = document.createElement('canvas');
      _measureCtx = c.getContext('2d');
    }
    _measureCtx.font = font;
    return _measureCtx.measureText(String(text == null ? '' : text)).width;
  }

  function autoFitColumn(col) {
    if (!project || !derived) return;
    if (!COLUMN_ORDER.includes(col)) return;
    const fam = cssVar('--font', 'system-ui, sans-serif');
    const vtasks = visibleTasks();
    const cpOn = !!project.ui.criticalPath;
    const unit = project.ui.durationUnit || 'd';
    const headText = (COLUMN_HEAD[col] || COLUMN_LABELS[col] || '').toUpperCase();
    const headerW = textWidth(headText, `700 10.5px ${fam}`) * 1.08 + 22;
    const rowNo = new Map(project.tasks.map((t, i) => [t.id, i + 1]));
    let contentW = 0;

    for (const t of vtasks) {
      const info = derived.info.get(t.id) || {};
      const isSum = derived.summaryIds.has(t.id);
      let w = 0;
      switch (col) {
        case 'id':
          w = 14 + 4 + textWidth(String(rowNo.get(t.id)), `500 11.5px ${fam}`) + 14;
          break;
        case 'ind': {
          let marks = 0;
          if (!isSum && (t.milestone || t.dur === 0)) marks++;
          if (!isSum && t.manual) marks++;
          if (!isSum && t.constraint) marks++;
          if (cpOn && info.critical) marks++;
          if (info.cyclic) marks++;
          if (t.notes && t.notes.trim()) marks++;
          w = marks * 13 + 16;
          break;
        }
        case 'name': {
          const pad = 6 + t.level * 18;
          const tw = textWidth(t.name, `${isSum ? '700' : '500'} 13px ${fam}`);
          w = pad + 18 + 2 + tw + 12 + 2 + 4 + 4;
          break;
        }
        case 'dur': {
          const parts = durationParts(t.dur, unit);
          w = textWidth(parts.num, `500 13px ${fam}`)
            + textWidth(parts.unit, `700 10.5px ${fam}`)
            + 8 + 2 + 14 + 4 + 4;
          break;
        }
        case 'start':
          w = textWidth(fmtDateStr(t.start), `500 11.5px ${fam}`) + 62;
          break;
        case 'finish':
          w = textWidth(fmtDateStr(t.finish), `500 12px ${fam}`) + 24;
          break;
        case 'preds':
          w = textWidth(isSum ? '—' : (formatPreds(t) || '—'), `500 13px ${fam}`) + 24;
          break;
        case 'prog':
          w = textWidth(String(t.percent), `500 13px ${fam}`) + textWidth('%', `500 10.5px ${fam}`) + 34;
          break;
        case 'slack':
          w = textWidth(info.float != null ? `${info.float} d` : '—', `500 12px ${fam}`) + 24;
          break;
        case 'notes':
          w = textWidth(String(t.notes || '').replace(/\s+/g, ' '), `500 13px ${fam}`) + 24;
          break;
        default:
          w = 80;
      }
      if (w > contentW) contentW = w;
    }

    const minW = COL_MIN_RESIZE[col] || 34;
    const cap = col === 'name' ? 620 : col === 'notes' ? 520 : 460;
    const optimal = clamp(Math.round(Math.max(minW, headerW, contentW + 4)), minW, cap);
    if (!project.ui.colWidths) project.ui.colWidths = {};
    project.ui.colWidths[col] = optimal;
    applyColWidths();
    scheduleSave();
  }

  // ---------- details modal ----------

  function openDetailsModal(taskId, opts) {
    const task0 = findTask(taskId);
    if (!task0) return;
    const isSum = derived.summaryIds.has(taskId);
    const draft = {
      preds: (task0.preds || []).map(p => ({ id: p.id, type: p.type || 'FS', lag: p.lag || 0 })),
      percent: clamp(task0.percent || 0, 0, 100),
      color: task0.color || null,
    };
    const focusPreds = !!(opts && opts.focusPreds);

    openModal(card => {
      const t = findTask(taskId);
      if (!t) return;
      const manual0 = !!t.manual;
      const hasPreds0 = draft.preds.length > 0;
      const isMs0 = !!t.milestone || t.dur === 0;

      card.innerHTML = `
        <div class="modal-head">
          <span class="modal-ico">${icon('info', 20)}</span>
          <h3 class="modal-title">Task Details</h3>
          <button class="icon-btn" type="button" data-close-modal title="Close">${icon('x', 16)}</button>
        </div>
        <label class="field"><span>Description</span>
          <input id="dName" maxlength="300" value="${escAttr(t.name)}" autocomplete="off" spellcheck="false">
        </label>
        <div class="modal-grid">
          <label class="field"><span id="dStartLabel">Start date</span>
            <input id="dStart" type="date" value="${escAttr(t.start)}" ${isSum ? 'disabled' : ''}>
          </label>
          <label class="field"><span>Duration</span>
            <div class="duration-field-row">
              <input id="dDur" type="number" min="0" step="any" value="${escAttr(durationParts(t.dur, project.ui.durationUnit || 'd').num)}" ${isSum || isMs0 ? 'disabled' : ''} autocomplete="off">
              <span class="unit-pill" id="dDurUnit">${esc(project.ui.durationUnit || 'd')}</span>
            </div>
            <span class="inline-note">${isSum ? 'Rolled up from subtasks.' : 'Number is in the selected unit (' + (project.ui.durationUnit === 'w' ? 'weeks: 1w = 5 working days' : project.ui.durationUnit === 'm' ? 'months: 1m = 20 working days' : 'working days') + '). 0 = milestone.'}</span>
          </label>
          <div class="field"><span>% Complete</span>
            <div class="slider-row">
              <input id="dPercent" type="range" min="0" max="100" step="5" value="${draft.percent}" ${isSum ? 'disabled' : ''}>
              <output id="dPercentOut">${draft.percent}%</output>
            </div>
            ${isSum ? '<span class="inline-note">Weighted roll-up of subtasks.</span>' : ''}
          </div>
          <label class="field"><span>Start no earlier than</span>
            <input id="dConstraint" type="date" value="${escAttr(t.constraint || '')}" ${isSum || manual0 || !hasPreds0 ? 'disabled' : ''}>
            <button type="button" class="link-btn" id="dClearConstraint" ${isSum || manual0 || !t.constraint ? 'disabled' : ''}>Clear constraint</button>
          </label>
        </div>
        <div class="checks">
          <label title="A zero-duration marker"><input type="checkbox" id="dMilestone" ${isMs0 ? 'checked' : ''} ${isSum ? 'disabled' : ''}> Milestone</label>
          <label title="Dependencies will not move a manually scheduled task"><input type="checkbox" id="dManual" ${t.manual ? 'checked' : ''} ${isSum ? 'disabled' : ''}> Manually scheduled</label>
        </div>
        <div class="field"><span>Bar color</span>
          <div class="swatch-row" id="dColors">
            <button type="button" class="swatch-btn${!draft.color ? ' selected' : ''}" data-color="" title="Default" style="--sw:linear-gradient(90deg, #6366f1, #22d3ee)"></button>
            ${COLOR_PALETTE.map(c => `<button type="button" class="swatch-btn${draft.color === c.key ? ' selected' : ''}" data-color="${c.key}" title="${escAttr(c.label)}" style="--sw:${escAttr(c.swatch)}"></button>`).join('')}
          </div>
        </div>
        <label class="field"><span>Notes</span>
          <textarea id="dNotes" rows="2" placeholder="Optional notes…">${esc(t.notes || '')}</textarea>
        </label>
        <div class="pred-section">
          <div class="pred-head"><span>Predecessors</span><span class="pred-hint">FS / SS / FF / SF · lag in working days (negative = lead)</span></div>
          <div id="dPredList"></div>
          <div id="dPredAdd"></div>
        </div>
        <div class="modal-actions">
          <button class="btn danger-ghost" type="button" id="dDelete">${icon('trash', 15)} Delete</button>
          <span class="spacer"></span>
          <button class="btn" type="button" data-close-modal>Cancel</button>
          <button class="btn primary" type="button" id="dApply">${icon('check', 15)} Apply</button>
        </div>`;

      const nameInp = card.querySelector('#dName');
      const startInp = card.querySelector('#dStart');
      const durInp = card.querySelector('#dDur');
      const pctInp = card.querySelector('#dPercent');
      const pctOut = card.querySelector('#dPercentOut');
      const conInp = card.querySelector('#dConstraint');
      const clearConBtn = card.querySelector('#dClearConstraint');
      const msChk = card.querySelector('#dMilestone');
      const manChk = card.querySelector('#dManual');
      const notesInp = card.querySelector('#dNotes');
      const predListEl = card.querySelector('#dPredList');
      const predAddEl = card.querySelector('#dPredAdd');
      const colorsEl = card.querySelector('#dColors');

      colorsEl.addEventListener('click', ev => {
        const btn = ev.target.closest('[data-color]');
        if (!btn) return;
        draft.color = btn.dataset.color || null;
        colorsEl.querySelectorAll('.swatch-btn').forEach(el => el.classList.toggle('selected', el === btn));
      });

      function syncConstraint() {
        const manualNow = !isSum && manChk.checked;
        const hasPreds = draft.preds.length > 0;
        conInp.disabled = isSum || manualNow || !hasPreds;
        clearConBtn.disabled = isSum || manualNow || !hasPreds || !conInp.value;
        const lbl = card.querySelector('#dStartLabel');
        if (lbl) lbl.textContent = (!isSum && !manualNow && hasPreds) ? 'Start date (sets start-no-earlier-than)' : 'Start date';
      }

      function predCandidates() {
        const a = analyzeStructure(project.tasks);
        const excluded = new Set([taskId]);
        const node = a.nodeOf.get(taskId);
        (function walk(n) {
          if (!n) return;
          for (const c of n.children) { excluded.add(c.task.id); walk(c); }
        })(node);
        let p = node && node.parent;
        while (p) { excluded.add(p.task.id); p = p.parent; }
        return project.tasks.filter(x => !excluded.has(x.id) && !draft.preds.some(pr => pr.id === x.id));
      }

      function renderDetailPreds() {
        if (isSum) {
          predListEl.innerHTML = '<div class="pred-empty">Summary tasks roll up their subtasks and can’t have predecessors.</div>';
          return;
        }
        if (!draft.preds.length) {
          predListEl.innerHTML = '<div class="pred-empty">No predecessors — this task starts from its own start date (unless manually scheduled).</div>';
          return;
        }
        predListEl.innerHTML = draft.preds.map((p, idx) => {
          const pt = findTask(p.id);
          const nm = pt ? pt.name : 'Missing task';
          const rowNo = pt ? project.tasks.indexOf(pt) + 1 : '?';
          return `<div class="pred-row" data-idx="${idx}">
            <span class="pred-name" title="${escAttr(nm)}"><b>${rowNo}.</b> ${esc(nm)}</span>
            <select class="mini-select" data-pred-field="type" title="Dependency type: FS, SS, FF, SF">
              ${['FS', 'SS', 'FF', 'SF'].map(tp => `<option value="${tp}"${p.type === tp ? ' selected' : ''}>${tp}</option>`).join('')}
            </select>
            <input class="mini-input" type="number" data-pred-field="lag" value="${Number(p.lag) || 0}" min="-365" max="365" step="1" title="Lag in working days (negative = lead)">
            <span class="pred-lag-unit">d</span>
            <button class="icon-btn tiny" type="button" data-pred-remove title="Remove predecessor">${icon('x', 13)}</button>
          </div>`;
        }).join('');
      }

      function renderDetailAdd() {
        if (isSum) { predAddEl.innerHTML = ''; return; }
        const cands = predCandidates();
        if (!cands.length) {
          predAddEl.innerHTML = '<div class="pred-empty">No tasks available to add as a predecessor.</div>';
          return;
        }
        predAddEl.innerHTML = `<div class="pred-add-row">
          <select class="mini-select grow" id="dPredTask" title="Task to add as predecessor">
            ${cands.map(x => `<option value="${escAttr(x.id)}">${project.tasks.indexOf(x) + 1}. ${esc(x.name)}</option>`).join('')}
          </select>
          <select class="mini-select" id="dPredType" title="Dependency type">
            ${['FS', 'SS', 'FF', 'SF'].map(tp => `<option value="${tp}">${tp}</option>`).join('')}
          </select>
          <input class="mini-input" id="dPredLag" type="number" value="0" min="-365" max="365" step="1" title="Lag in working days">
          <button class="btn small" id="dPredAddBtn" type="button">${icon('plus', 14)} Add</button>
        </div>`;
        predAddEl.querySelector('#dPredAddBtn').addEventListener('click', () => {
          const sel = predAddEl.querySelector('#dPredTask');
          const pid = sel ? sel.value : null;
          if (!pid || !findTask(pid)) return;
          if (draft.preds.some(pr => pr.id === pid)) { toast('That task is already a predecessor', 'info'); return; }
          const type = predAddEl.querySelector('#dPredType').value;
          const lag = clamp(Math.trunc(Number(predAddEl.querySelector('#dPredLag').value) || 0), -365, 365);
          draft.preds.push({ id: pid, type, lag });
          renderDetailPreds();
          renderDetailAdd();
          syncConstraint();
        });
      }

      predListEl.addEventListener('change', ev => {
        const f = ev.target.closest('[data-pred-field]');
        if (!f) return;
        const row = f.closest('.pred-row');
        if (!row) return;
        const idx = Number(row.dataset.idx);
        const p = draft.preds[idx];
        if (!p) return;
        if (f.dataset.predField === 'type') p.type = f.value;
        else p.lag = clamp(Math.trunc(Number(f.value) || 0), -365, 365);
      });
      predListEl.addEventListener('click', ev => {
        const btn = ev.target.closest('[data-pred-remove]');
        if (!btn) return;
        const row = btn.closest('.pred-row');
        if (!row) return;
        const idx = Number(row.dataset.idx);
        draft.preds.splice(idx, 1);
        renderDetailPreds();
        renderDetailAdd();
        syncConstraint();
      });

      pctInp.addEventListener('input', () => {
        draft.percent = clamp(Number(pctInp.value) || 0, 0, 100);
        pctOut.textContent = draft.percent + '%';
      });

      startInp.addEventListener('change', () => {
        if (isSum) return;
        const manualNow = manChk.checked;
        if (!manualNow && draft.preds.length && startInp.value) conInp.value = startInp.value;
        syncConstraint();
      });
      conInp.addEventListener('change', syncConstraint);
      conInp.addEventListener('input', syncConstraint);
      clearConBtn.addEventListener('click', () => { conInp.value = ''; syncConstraint(); });
      manChk.addEventListener('change', () => {
        if (manChk.checked) conInp.value = '';
        syncConstraint();
      });
      msChk.addEventListener('change', () => {
        if (isSum) return;
        if (msChk.checked) {
          durInp.value = '0';
          durInp.disabled = true;
        } else {
          durInp.disabled = false;
          const cur = parseDurationInput(durInp.value, project.ui.durationUnit);
          if (cur === null || cur === 0) durInp.value = durationParts(1, project.ui.durationUnit).num;
        }
      });
      durInp.addEventListener('change', () => {
        if (isSum) return;
        const parsed = parseDurationInput(durInp.value, project.ui.durationUnit);
        if (parsed === 0) {
          msChk.checked = true;
          durInp.value = '0';
          durInp.disabled = true;
        } else if (parsed !== null) {
          durInp.value = durationParts(Math.max(1, parsed), project.ui.durationUnit).num;
        }
      });

      card.querySelector('#dApply').addEventListener('click', () => {
        const task = findTask(taskId);
        if (!task) { closeModal(); return; }
        const nm = nameInp.value.trim();
        if (isSum) {
          pushUndo();
          if (nm) task.name = nm.slice(0, 300);
          task.notes = notesInp.value.slice(0, 5000);
          task.color = (draft.color && COLOR_KEYS.has(draft.color)) ? draft.color : null;
          closeModal();
          refresh();
          return;
        }
        const manual = manChk.checked;
        let milestone = msChk.checked;
        let dur = parseDurationInput(durInp.value, project.ui.durationUnit);
        if (dur === null) dur = task.dur;
        dur = clamp(dur, 0, 3650);
        if (dur === 0) milestone = true;
        if (!milestone && dur < 1) dur = 1;

        const startD = dayFromStr(startInp.value);
        const conD = dayFromStr(conInp.value);
        const validIds = new Set(project.tasks.map(x => x.id));
        const preds = [];
        const seen = new Set();
        for (const p of draft.preds) {
          if (!validIds.has(p.id) || p.id === task.id || seen.has(p.id)) continue;
          seen.add(p.id);
          preds.push({
            id: p.id,
            type: ['FS', 'SS', 'FF', 'SF'].includes(p.type) ? p.type : 'FS',
            lag: clamp(Math.trunc(Number(p.lag) || 0), -365, 365),
          });
        }

        pushUndo();
        if (nm) task.name = nm.slice(0, 300);
        task.notes = notesInp.value.slice(0, 5000);
        task.manual = manual;
        task.milestone = milestone;
        task.dur = milestone ? 0 : Math.max(1, dur);
        task.percent = clamp(Math.round(draft.percent), 0, 100);
        task.color = (draft.color && COLOR_KEYS.has(draft.color)) ? draft.color : null;
        if (startD !== null) task.start = strFromDay(snapFwd(startD));
        task.preds = preds;
        task.constraint = (!manual && preds.length && conD !== null) ? strFromDay(snapFwd(conD)) : null;
        closeModal();
        refresh();
      });

      card.querySelector('#dDelete').addEventListener('click', () => {
        closeModal();
        deleteTask(taskId);
      });

      renderDetailPreds();
      renderDetailAdd();
      syncConstraint();

      if (focusPreds) {
        setTimeout(() => {
          const el = predAddEl.querySelector('#dPredTask') || predAddEl;
          if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
          if (el && el.focus) el.focus();
        }, 40);
      } else {
        nameInp.focus();
        nameInp.select();
      }
    }, 'wide');
  }

  // ---------- help modal ----------

  function openHelp() {
    openModal(card => {
      card.innerHTML = `
        <div class="modal-head">
          <span class="modal-ico">${icon('help', 20)}</span>
          <h3 class="modal-title">Help & Shortcuts</h3>
          <button class="icon-btn" type="button" data-close-modal title="Close">${icon('x', 16)}</button>
        </div>
        <div class="help-body">
          <div class="help-grid">
            <div>
              <h4>Tasks & structure</h4>
              <ul class="help-list">
                <li><b>Add task</b> — <kbd>Insert</kbd> (below) or right-click → <b>Add Task Above</b> / <b>Add Task Below</b></li>
                <li><b>Multi-select</b> — <kbd>Ctrl</kbd>+click toggles rows, <kbd>Shift</kbd>+click selects a range; Indent/Outdent and Bar Color apply to all selected rows</li>
                <li><b>Indent / Outdent</b> — <kbd>Alt</kbd>+<kbd>→</kbd> / <kbd>Alt</kbd>+<kbd>←</kbd></li>
                <li><b>Move up / down</b> — <kbd>Alt</kbd>+<kbd>↑</kbd> / <kbd>Alt</kbd>+<kbd>↓</kbd></li>
                <li><b>Rename</b> — <kbd>F2</kbd></li>
                <li><b>Delete</b> — <kbd>Delete</kbd></li>
                <li><b>Task details</b> — double-click a task row or bar</li>
                <li><b>Reorder rows</b> — drag the grip handle in the ID column</li>
                <li><b>Undo / Redo</b> — <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd></li>
              </ul>
              <h4>Columns & context menus</h4>
              <ul class="help-list">
                <li><b>Reorder columns</b> — drag a column header left / right</li>
                <li><b>Resize columns</b> — drag the right edge of a column header</li>
                <li><b>Add / remove columns</b> — right-click the header row (or use the columns icon)</li>
                <li><b>Task list</b> — right-click a task for all task actions, including <b>Bar Color</b></li>
              </ul>
            </div>
            <div>
              <h4>Gantt chart</h4>
              <ul class="help-list">
                <li><b>Reschedule</b> — drag a bar left / right</li>
                <li><b>Change duration</b> — drag the right edge of a bar</li>
                <li><b>Timeline zoom</b> — <kbd>Ctrl</kbd>+scroll, <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>-</kbd>, or the timeline zoom selector</li>
                <li><b>Whole-interface zoom</b> — the monitor <b>−</b> / <b>+</b> buttons in the top bar</li>
                <li><b>Critical path</b> — toggle with the lightning button</li>
                <li><b>Bar labels</b> — toggle with the tag button</li>
                <li><b>Bar color</b> — right-click a task → <b>Bar Color</b>, or use Task Details</li>
                <li><b>Predecessors</b> — edit in the table (e.g. <code>2FS+1, 3SS</code>) or in Task Details</li>
                <li><b>Durations</b> — click a duration to select its number, then type a value in the unit shown beside the cell; pick the unit (d / w / m) in the toolbar (1w = 5d, 1m = 20d)</li>
                <li><b>Modern arrows</b> — dependency lines use smooth curves and chevrons</li>
              </ul>
              <h4>Files, export & projects</h4>
              <ul class="help-list">
                <li><b>Save JSON</b> — <kbd>Ctrl</kbd>+<kbd>S</kbd> downloads <code>.jgantt.json</code></li>
                <li><b>Load JSON</b> — open any saved project file</li>
                <li><b>Export</b> — image button opens a <b>preview</b> with format, page/picture size, zoom, date range, columns (auto-fit to all text, or narrow to content only with shortened titles), theme, colors and resolution (the calendar grid runs to the edge); then you choose where to save the JPG or PDF</li>
                <li><b>Projects</b> — everything auto-saves in this browser and appears on the home screen</li>
              </ul>
            </div>
          </div>
          <div class="help-note">
            Dependencies: <b>FS</b> Finish→Start · <b>SS</b> Start→Start · <b>FF</b> Finish→Finish · <b>SF</b> Start→Finish.
            Lag is in working days and may be negative (lead). Weekends are non-working; milestones have 0 duration.
            Setting a start date on an auto-scheduled task with predecessors adds a “start no earlier than” constraint; use <b>Clear Start Constraint</b> to release it.
          </div>
        </div>`;
    });
  }

  // ---------- rendering: table ----------

  function targetSummary(t) {
    return !!(derived && derived.summaryIds.has(t.id));
  }

  function indicatorHtml(t, info, isSum, cpOn) {
    const out = [];
    if (!isSum && (t.milestone || t.dur === 0)) out.push(`<span class="ind" title="Milestone">${icon('diamond', 12)}</span>`);
    if (!isSum && t.manual) out.push(`<span class="ind" title="Manually scheduled">${icon('lock', 12)}</span>`);
    if (!isSum && t.constraint) out.push(`<span class="ind" title="Start no earlier than ${escAttr(t.constraint)}">${icon('pin', 12)}</span>`);
    if (cpOn && info.critical) out.push(`<span class="ind crit" title="Critical task">${icon('zap', 12)}</span>`);
    if (info.cyclic) out.push(`<span class="ind crit" title="Dependency cycle — check predecessors">${icon('alert', 12)}</span>`);
    if (t.notes && t.notes.trim()) out.push(`<span class="ind" title="${escAttr(t.notes.slice(0, 140))}">${icon('note', 12)}</span>`);
    return out.join('');
  }

  function renderTable() {
    if (!project || !derived) return;
    let cols = project.ui.columns.filter(c => COLUMN_ORDER.includes(c));
    if (!cols.length) cols = ['name'];

    const vtasks = visibleTasks();
    tableHeader.innerHTML = cols.map(c =>
      `<div class="th c-${c}" data-col="${c}" title="${escAttr(COLUMN_LABELS[c])} — drag to reorder · drag edge to resize · right-click for columns">
        <span class="th-label">${esc(COLUMN_HEAD[c] || COLUMN_LABELS[c])}</span>
        <span class="th-resize" data-col="${c}" title="Drag to resize column · double-click to auto-fit"></span>
      </div>`
    ).join('') + '<div class="th-filler"></div>';

    applyColWidths();

    if (!vtasks.length) {
      tableRows.innerHTML = `<div class="table-empty">
        ${icon('layout', 30)}
        <div>No tasks yet.</div>
        <div class="table-empty-sub">Click <b>Add Task</b> in the toolbar (or press <kbd>Insert</kbd>) to start your schedule. Right-click any task for all task actions.</div>
        <div class="table-empty-sub">Set predecessors like <code>2FS+1</code> or right-click the header row to add columns.</div>
      </div>`;
      return;
    }

    const cpOn = !!project.ui.criticalPath;
    const rowNo = new Map(project.tasks.map((t, i) => [t.id, i + 1]));

    tableRows.innerHTML = vtasks.map(t => {
      const isSum = derived.summaryIds.has(t.id);
      const info = derived.info.get(t.id) || {};
      const crit = cpOn && info.critical;

      const cells = cols.map(col => {
        switch (col) {
          case 'id':
            return `<div class="cell c-id"><span class="row-grip" title="Drag to reorder row">${icon('grip', 13)}</span><span class="row-num">${rowNo.get(t.id)}</span></div>`;
          case 'ind':
            return `<div class="cell c-ind">${indicatorHtml(t, info, isSum, cpOn)}</div>`;
          case 'name': {
            const pad = 6 + t.level * 18;
            const caret = isSum
              ? `<button class="caret${t.collapsed ? ' collapsed' : ''}" type="button" data-action="toggle-collapse" title="${t.collapsed ? 'Expand subtasks' : 'Collapse subtasks'}" tabindex="-1">${icon('chevronRight', 14)}</button>`
              : `<span class="caret-spacer"></span>`;
            return `<div class="cell c-name" style="padding-left:${pad}px">${caret}<input class="cell-input name-input${isSum ? ' summary-name' : ''}" data-field="name" value="${escAttr(t.name)}" spellcheck="false" autocomplete="off"></div>`;
          }
          case 'dur': {
            const unit = project.ui.durationUnit || 'd';
            const dp = durationParts(t.dur, unit);
            const unitTitle = unit === 'd' ? 'working days' : unit === 'w' ? 'weeks (1w = 5 working days)' : 'months (1m = 20 working days)';
            return isSum
              ? `<div class="cell c-dur"><span class="ro" title="Rolled up from subtasks">${esc(dp.num)}</span><span class="unit dur-unit" title="Unit: ${escAttr(unitTitle)}">${esc(dp.unit)}</span></div>`
              : `<div class="cell c-dur"><input class="cell-input num dur-input" type="text" inputmode="decimal" data-field="dur" value="${escAttr(dp.num)}" title="Duration in ${escAttr(unitTitle)} — the unit is shown next to the field" autocomplete="off" spellcheck="false"><span class="unit dur-unit" title="Unit: ${escAttr(unitTitle)}">${esc(dp.unit)}</span></div>`;
          }
          case 'start':
            return isSum
              ? `<div class="cell c-start"><span class="ro" title="Rolled up from subtasks">${esc(fmtDateStr(t.start))}</span></div>`
              : `<div class="cell c-start"><input class="cell-input date" type="date" data-field="start" value="${escAttr(t.start)}" title="Change start date${t.preds.length ? ' — sets a start-no-earlier-than constraint' : ''}"></div>`;
          case 'finish':
            return `<div class="cell c-finish"><span class="ro" title="Driven by start, duration and predecessors">${esc(fmtDateStr(t.finish))}</span></div>`;
          case 'preds':
            return isSum
              ? `<div class="cell c-preds"><span class="ro dim" title="Summary tasks roll up subtasks">—</span></div>`
              : `<div class="cell c-preds"><input class="cell-input" data-field="preds" value="${escAttr(formatPreds(t))}" placeholder="e.g. 2FS+1" title="Predecessors by row #: 2, 3SS+1, 4FF-1" autocomplete="off" spellcheck="false"></div>`;
          case 'prog':
            return isSum
              ? `<div class="cell c-prog"><span class="ro" title="Weighted roll-up of subtasks">${t.percent}%</span></div>`
              : `<div class="cell c-prog"><input class="cell-input num" type="number" data-field="prog" min="0" max="100" step="5" value="${t.percent}"><span class="unit">%</span></div>`;
          case 'slack':
            return `<div class="cell c-slack"><span class="ro${info.critical ? ' crit-text' : ''}">${info.float != null ? info.float + ' d' : '—'}</span></div>`;
          case 'notes':
            return `<div class="cell c-notes"><input class="cell-input" data-field="notes" value="${escAttr(t.notes || '')}" placeholder="—" autocomplete="off"></div>`;
          default:
            return '';
        }
      }).join('');

      return `<div class="trow${selectedIds.has(t.id) ? ' selected' : ''}${isSum ? ' summary' : ''}${crit ? ' critical' : ''}" data-id="${escAttr(t.id)}" style="height:${ROW_H}px">${cells}<div class="cell-filler"></div></div>`;
    }).join('');
  }

  // ---------- rendering: chart ----------

  function renderChart() {
    if (!project || !derived) return;
    const z = ZOOM_LEVELS[project.ui.zoom] || ZOOM_LEVELS[DEFAULT_ZOOM_IDX];
    const px = z.pxPerDay;
    const zScale = z.scale;
    const vtasks = visibleTasks();
    const today = todayDay();

    // scroll anchoring across range / zoom changes
    const prevRange = lastRange;
    let anchorDay = null;
    if (pendingScrollAnchor) anchorDay = pendingScrollAnchor.day;
    else if (prevRange) anchorDay = prevRange.start + chartPane.scrollLeft / prevRange.px;

    // range
    let minDay = dayFromStr(project.startDate);
    if (minDay === null) minDay = today;
    let maxDay = minDay;
    for (const t of project.tasks) {
      const s = dayFromStr(t.start), f = dayFromStr(t.finish);
      if (s !== null) { if (s < minDay) minDay = s; if (s > maxDay) maxDay = s; }
      if (f !== null) { if (f < minDay) minDay = f; if (f > maxDay) maxDay = f; }
    }

    const padMap = { quarters: 40, months: 20, weeks: 8, days: 3, hours: 2 };
    const pad = padMap[zScale] || 8;
    let rangeStart = startOfWeekMonday(minDay - pad);
    let rangeEnd = startOfWeekMonday(maxDay + pad) + 6;
    const paneW = chartPane.clientWidth || 800;
    const minDays = Math.max(28, Math.ceil(paneW / px) + 1);
    if (rangeEnd - rangeStart + 1 < minDays) rangeEnd = rangeStart + minDays - 1;
    const totalDays = rangeEnd - rangeStart + 1;
    const contentWidth = Math.ceil(totalDays * px);

    // ----- header cells -----
    const topCells = [], botCells = [];
    function addCell(arr, a, b, label, cls) {
      const ca = Math.max(a, rangeStart), cb = Math.min(b, rangeEnd + 1);
      if (cb <= ca) return;
      const left = (ca - rangeStart) * px;
      const width = (cb - ca) * px;
      if (width < 0.8) return;
      const text = typeof label === 'function' ? label(width) : label;
      if (text == null || text === '') return;
      arr.push(`<div class="tcell ${cls || ''}" style="left:${left.toFixed(2)}px;width:${width.toFixed(2)}px">${esc(text)}</div>`);
    }
    function addYearCells(arr) {
      const y0 = dateParts(rangeStart).y, y1 = dateParts(rangeEnd).y;
      for (let y = y0; y <= y1; y++) {
        addCell(arr, Math.floor(Date.UTC(y, 0, 1) / DAY_MS), Math.floor(Date.UTC(y + 1, 0, 1) / DAY_MS), String(y), 'top');
      }
    }
    function addMonthCells(arr, mode, cls) {
      for (let m = monthStart(rangeStart); m <= rangeEnd; m = addMonths(m, 1)) {
        const next = addMonths(m, 1);
        const p = dateParts(m);
        let label;
        if (mode === 'month-year') {
          label = w => w >= 150 ? `${MONTHS_LONG[p.m]} ${p.y}` : `${MONTHS_SHORT[p.m]} ${p.y}`;
        } else {
          label = w => w >= 90 ? MONTHS_LONG[p.m] : MONTHS_SHORT[p.m];
        }
        addCell(arr, m, next, label, cls || 'top');
      }
    }

    if (zScale === 'quarters') {
      addYearCells(topCells);
      for (let m = monthStart(rangeStart); m <= rangeEnd;) {
        const p = dateParts(m);
        const q = Math.floor(p.m / 3);
        const qStart = Math.floor(Date.UTC(p.y, q * 3, 1) / DAY_MS);
        const qNext = Math.floor(Date.UTC(p.y, q * 3 + 3, 1) / DAY_MS);
        addCell(botCells, qStart, qNext, `Q${q + 1}`, 'bottom');
        m = qNext;
      }
    } else if (zScale === 'months') {
      addYearCells(topCells);
      addMonthCells(botCells, 'month', 'bottom');
    } else if (zScale === 'weeks') {
      addMonthCells(topCells, 'month-year', 'top');
      for (let d = rangeStart; d <= rangeEnd; d += 7) {
        addCell(botCells, d, d + 7, fmtShort(d), 'bottom');
      }
    } else if (zScale === 'days') {
      addMonthCells(topCells, 'month-year', 'top');
      for (let d = rangeStart; d <= rangeEnd; d++) {
        const p = dateParts(d);
        const wknd = p.w === 0 || p.w === 6;
        const label = px >= 34 ? `${WDAYS[p.w]} ${p.d}` : String(p.d);
        addCell(botCells, d, d + 1, label, 'bottom day' + (wknd ? ' wknd' : ''));
      }
    } else { // hours
      for (let d = rangeStart; d <= rangeEnd; d++) {
        const p = dateParts(d);
        const wknd = p.w === 0 || p.w === 6;
        addCell(topCells, d, d + 1, `${WDAYS[p.w]}, ${MONTHS_SHORT[p.m]} ${p.d}`, 'top' + (wknd ? ' wknd' : ''));
        for (let k = 0; k < 4; k++) {
          addCell(botCells, d + k / 4, d + (k + 1) / 4, `${pad2(k * 6)}:00`, 'bottom center' + (wknd ? ' wknd' : ''));
        }
      }
    }

    hdrTop.innerHTML = topCells.join('');
    hdrBottom.innerHTML = botCells.join('');
    chartHeader.style.width = contentWidth + 'px';
    timeline.style.width = contentWidth + 'px';

    // ----- rows / bars -----
    const bodyH = vtasks.length ? vtasks.length * ROW_H : 120;
    chartBody.style.width = contentWidth + 'px';
    chartBody.style.height = bodyH + 'px';
    chartBody.style.setProperty('--px', px + 'px');

    const cpOn = !!project.ui.criticalPath;
    const showLabels = project.ui.showLabels !== false;
    const rowsHtml = [];
    const pos = new Map();

    for (let r = 0; r < vtasks.length; r++) {
      const t = vtasks[r];
      const info = derived.info.get(t.id) || {};
      const isSum = derived.summaryIds.has(t.id);
      const isMs = !isSum && (t.milestone || t.dur === 0);
      const sd = dayFromStr(t.start);
      const fd = dayFromStr(t.finish);
      const s = sd === null ? minDay : sd;
      const f = fd === null ? s : fd;
      const pct = clamp(t.percent || 0, 0, 100);
      const crit = cpOn && !!info.critical;
      const colorCls = (t.color && COLOR_KEYS.has(t.color)) ? ' col-' + t.color : '';
      const complete = pct >= 100 && !colorCls;

      let barHtml = '';
      let left, right, labelLeft;
      const critCls = crit ? ' critical' : '';

      if (isSum) {
        left = (s - rangeStart) * px;
        right = (f - rangeStart + 1) * px;
        const width = Math.max(right - left, 2);
        barHtml = `<div class="bar summary${critCls}${colorCls}" data-id="${escAttr(t.id)}" style="left:${left.toFixed(2)}px;width:${width.toFixed(2)}px"></div>`;
        labelLeft = left + width + 8;
      } else if (isMs) {
        const cx = (s - rangeStart) * px + px / 2;
        left = cx - 8.5; right = cx + 8.5;
        barHtml = `<div class="milestone${critCls}${complete ? ' complete' : ''}${colorCls}" data-id="${escAttr(t.id)}" style="left:${(cx - 7).toFixed(2)}px"><span class="diamond"></span></div>`;
        labelLeft = cx + 12;
      } else {
        left = (s - rangeStart) * px;
        right = (f - rangeStart + 1) * px;
        const width = Math.max(right - left, 3);
        barHtml = `<div class="bar${critCls}${complete ? ' complete' : ''}${colorCls}" data-id="${escAttr(t.id)}" style="left:${left.toFixed(2)}px;width:${width.toFixed(2)}px">
            <div class="bar-progress" style="width:${pct}%"></div>
            <span class="bar-handle"></span>
          </div>`;
        labelLeft = left + width + 8;
      }

      pos.set(t.id, { row: r, y: r * ROW_H + ROW_H / 2, left, right });

      const labelCls = 'bar-label' + (isSum ? ' summary-label' : '');
      const labelHtml = showLabels ? `<span class="${labelCls}" style="left:${labelLeft.toFixed(2)}px">${esc(t.name)}</span>` : '';
      rowsHtml.push(`<div class="chart-row${selectedIds.has(t.id) ? ' selected' : ''}${crit ? ' critical' : ''}" data-id="${escAttr(t.id)}">${barHtml}${labelHtml}</div>`);
    }

    // ----- dependency links -----
    const linkParts = [];
    for (const t of vtasks) {
      for (const p of (t.preds || [])) {
        const a = pos.get(p.id), b = pos.get(t.id);
        if (!a || !b) continue;
        const geo = linkGeometry(a, b, p.type);
        const d = linkPathD(geo);
        const chev = linkChevron(geo, 5);
        const critLink = cpOn && !!(derived.info.get(p.id) || {}).critical && !!(derived.info.get(t.id) || {}).critical;
        linkParts.push(`<g class="link${critLink ? ' crit' : ''}${(cpOn && !critLink) ? ' dim' : ''}"><path class="line" d="${d}"/><path class="arrow" d="${chev}"/></g>`);
      }
    }
    const svg = `<svg class="links-layer" width="${contentWidth}" height="${bodyH}" viewBox="0 0 ${contentWidth} ${bodyH}">${linkParts.join('')}</svg>`;

    let todayHtml = '';
    if (today >= rangeStart && today <= rangeEnd) {
      todayHtml = `<div class="today-line" style="left:${((today - rangeStart) * px).toFixed(2)}px"></div>`;
    }

    const emptyHtml = vtasks.length
      ? ''
      : '<div class="chart-empty">No tasks to display. Add a task to start building your schedule.</div>';

    chartBody.innerHTML = `<div class="grid-layer"></div>${todayHtml}<div class="chart-rows">${rowsHtml.join('')}</div>${svg}${emptyHtml}`;

    // restore scroll (anchor date at left edge, or zoom pointer anchor)
    if (pendingScrollAnchor) {
      chartPane.scrollLeft = Math.max(0, (pendingScrollAnchor.day - rangeStart) * px - pendingScrollAnchor.offsetX);
      pendingScrollAnchor = null;
    } else if (anchorDay != null) {
      chartPane.scrollLeft = Math.max(0, (anchorDay - rangeStart) * px);
    } else {
      chartPane.scrollLeft = 0;
    }
    lastRange = { start: rangeStart, end: rangeEnd, px };
  }

  // ---------- rendering: status / welcome / toolbar ----------

  function renderStatus() {
    if (!project || !derived) return;
    const tasks = project.tasks;
    let ms = 0, crit = 0, cyc = 0;
    for (const t of tasks) {
      const info = derived.info.get(t.id) || {};
      if (info.cyclic) cyc += 1;
      if (derived.summaryIds.has(t.id)) continue;
      if (t.milestone || t.dur === 0) ms += 1;
      if (info.critical) crit += 1;
    }
    const sum = derived.summaryIds.size;
    statusLeft.textContent = `${tasks.length} task${tasks.length === 1 ? '' : 's'} · ${ms} milestone${ms === 1 ? '' : 's'} · ${sum} summar${sum === 1 ? 'y' : 'ies'}`;

    let mid = '';
    if (tasks.length) {
      let s = Infinity, f = -Infinity;
      for (const t of tasks) {
        const sd = dayFromStr(t.start), fd = dayFromStr(t.finish);
        if (sd !== null && sd < s) s = sd;
        if (fd !== null && fd > f) f = fd;
      }
      if (s !== Infinity) mid = `Schedule: ${strFromDay(s)} → ${strFromDay(f)} · ${workdaysInclusive(s, f)} working days`;
      if (project.ui.criticalPath) mid += ` · Critical tasks: ${crit}`;
      if (cyc) mid += ` · ⚠ ${cyc} task${cyc === 1 ? '' : 's'} in a dependency cycle`;
    }
    statusMid.textContent = mid;
    statusRight.textContent = `Timeline zoom: ${ZOOM_LEVELS[project.ui.zoom].label} · Ctrl + Scroll to zoom`;
  }

  function renderWelcome() {
    const idx = loadIndex();
    if (!idx.length) {
      recentList.innerHTML = `<div class="recent-empty">No saved projects yet.<br>Create a new project or load a JSON file. Projects you open or create are saved automatically in this browser and listed here so you can reopen them.</div>`;
      return;
    }
    recentList.innerHTML = idx.map(e => {
      const cnt = Number.isFinite(Number(e.taskCount)) ? Number(e.taskCount) : 0;
      return `<div class="recent-item">
        <button class="recent-open" type="button" data-open="${escAttr(e.id)}" title="Open project">
          <span class="recent-ico">${icon('layout', 16)}</span>
          <span class="recent-text">
            <span class="recent-name">${esc(e.name || 'Untitled Project')}</span>
            <span class="recent-meta">${cnt} task${cnt === 1 ? '' : 's'} · Updated ${esc(formatUpdated(e.updatedAt))}</span>
          </span>
        </button>
        <button class="recent-del" type="button" data-del="${escAttr(e.id)}" title="Delete from browser storage">${icon('trash', 15)}</button>
      </div>`;
    }).join('');
  }

  function updateTitle() {
    document.title = project ? `J-GANTT — ${project.name}` : 'J-GANTT — Gantt Planner';
  }

  function updateToolbarState() {
    const has = !!project && !!derived;
    const t = has ? selectedTask() : null;
    const a = has ? analyzeStructure(project.tasks) : null;
    const isSum = !!(t && a.summaryIds.has(t.id));
    const selIds = (has && selectedIds.size) ? selectedTaskIds() : [];
    const canIndentSel = has && selIds.length > 0 && !!planIndent(project.tasks, selIds, 1);
    const canOutdentSel = has && selIds.length > 0 && !!planIndent(project.tasks, selIds, -1);
    const cand = (t && !isSum) ? previousLinkCandidate(t, a) : null;
    const canLink = !!cand && !t.preds.some(p => p.id === cand.id) && !createsCycle(cand.id, t.id);

    btnUndo.disabled = !has || undoStack.length === 0;
    btnRedo.disabled = !has || redoStack.length === 0;
    btnSaveJson.disabled = !has;
    btnLoadJson.disabled = false;
    btnExport.disabled = !has;
    btnHome.disabled = !has;
    btnAddTask.disabled = !has;
    btnIndent.disabled = !canIndentSel;
    btnOutdent.disabled = !canOutdentSel;
    btnIndent.title = selIds.length > 1 ? `Indent ${selIds.length} selected tasks (Alt+Right)` : 'Indent — make subtask (Alt+Right)';
    btnOutdent.title = selIds.length > 1 ? `Outdent ${selIds.length} selected tasks (Alt+Left)` : 'Outdent (Alt+Left)';
    btnLinkPrev.disabled = !canLink;
    btnUnlink.disabled = !t || isSum || !t.preds.length;
    btnDelete.disabled = !t;
    btnCritical.disabled = !has;
    const cp = has && !!project.ui.criticalPath;
    btnCritical.classList.toggle('active', cp);
    btnCritical.setAttribute('aria-pressed', cp ? 'true' : 'false');
    const labelsOn = has && project.ui.showLabels !== false;
    btnLabels.disabled = !has;
    btnLabels.classList.toggle('active', labelsOn);
    btnLabels.setAttribute('aria-pressed', labelsOn ? 'true' : 'false');
    btnLabels.title = labelsOn ? 'Hide labels on the timeline' : 'Show labels on the timeline';

    const zIdx = has ? project.ui.zoom : 3;
    btnZoomIn.disabled = !has || zIdx >= ZOOM_LEVELS.length - 1;
    btnZoomOut.disabled = !has || zIdx <= 0;
    zoomSelect.disabled = !has;
    if (has) zoomSelect.value = ZOOM_LEVELS[zIdx].id;
    btnToday.disabled = !has;
    btnColumns.disabled = !has;
    durFormat.disabled = !has;
    if (has) durFormat.value = project.ui.durationUnit || 'd';

    if (document.activeElement !== projectNameInput) {
      projectNameInput.value = has ? project.name : '';
    }
    updateTitle();
  }

  function renderAll() {
    if (!project || !derived) return;
    pruneSelection();
    updateToolbarState();
    renderTable();
    renderChart();
    renderStatus();
    tablePane.scrollTop = chartPane.scrollTop;
    applyPendingFocus();
  }

  function refresh() {
    if (!project) return;
    derived = computeSchedule(project);
    renderAll();
    scheduleSave();
  }

  // ---------- layout helpers ----------

  function applyTableWidth() {
    if (!project) return;
    const wsW = workspace.clientWidth || window.innerWidth;
    const frac = project.ui.tableWidth || 0.5;
    let w = Math.round(wsW * frac);
    w = Math.max(240, Math.min(wsW - 220 - 5, w));
    if (!Number.isFinite(w) || w < 100) w = Math.max(240, Math.round(wsW * 0.5));
    tablePane.style.width = w + 'px';
  }

  // ---------- zoom / scroll ----------

  function setZoom(newIdx, opts) {
    if (!project || !derived) return;
    newIdx = clamp(Math.round(newIdx), 0, ZOOM_LEVELS.length - 1);
    if (newIdx === project.ui.zoom) return;
    const oldRange = lastRange;
    const paneRect = chartPane.getBoundingClientRect();
    const s = uiScale || 1;
    const screenX = (opts && typeof opts.clientX === 'number') ? opts.clientX : paneRect.left + paneRect.width / 2;
    const offsetX = (screenX - paneRect.left) / s;
    let anchorDay = null;
    if (oldRange) anchorDay = oldRange.start + (chartPane.scrollLeft + offsetX) / oldRange.px;
    project.ui.zoom = newIdx;
    pendingScrollAnchor = anchorDay != null ? { day: anchorDay, offsetX } : null;
    renderAll();
    scheduleSave();
  }

  function scrollToToday() {
    if (!project || !lastRange) return;
    const today = todayDay();
    if (today < lastRange.start || today > lastRange.end) {
      toast('Today is outside the current timeline range', 'info');
      return;
    }
    const x = (today - lastRange.start) * lastRange.px;
    chartPane.scrollLeft = Math.max(0, x - chartPane.clientWidth / 2);
  }

  // ---------- bar dragging ----------

  function startDrag(ev, task, mode) {
    const z = ZOOM_LEVELS[project.ui.zoom] || ZOOM_LEVELS[DEFAULT_ZOOM_IDX];
    drag = {
      taskId: task.id,
      mode,
      startX: ev.clientX,
      px: z.pxPerDay,
      scale: uiScale || 1,
      origStart: dayFromStr(task.start),
      origFinish: dayFromStr(task.finish),
      origDur: task.dur,
      started: false,
      raf: 0,
    };
    document.body.classList.add('dragging');
    if (mode === 'resize') document.body.classList.add('ew');
    document.addEventListener('mousemove', onDragMove);
    document.addEventListener('mouseup', onDragEnd);
  }

  function onDragMove(ev) {
    if (!drag) return;
    const dx = ev.clientX - drag.startX;
    if (!drag.started) {
      if (Math.abs(dx) < 3) return;
      drag.started = true;
      pushUndo();
      closeContextMenu();
    }
    const t = findTask(drag.taskId);
    if (!t) return;
    const deltaDays = Math.round(dx / (drag.px * (drag.scale || 1)));

    if (drag.mode === 'move') {
      const targetDay = snapFwd(drag.origStart + deltaDays);
      const s = strFromDay(targetDay);
      t.start = s;
      const hasPreds = !t.manual && t.preds.some(p => project.tasks.some(x => x.id === p.id));
      t.constraint = hasPreds ? s : null;
    } else {
      const baseFinish = drag.origFinish !== null ? drag.origFinish : drag.origStart + (drag.origDur || 1) - 1;
      const targetFinish = baseFinish + deltaDays;
      const newDur = Math.max(1, workdaysInclusive(drag.origStart, Math.max(drag.origStart, targetFinish)));
      t.dur = newDur;
      t.milestone = false;
    }

    if (!drag.raf) {
      drag.raf = requestAnimationFrame(() => {
        if (!drag) return;
        drag.raf = 0;
        derived = computeSchedule(project);
        updateToolbarState();
        renderTable();
        renderChart();
        renderStatus();
        tablePane.scrollTop = chartPane.scrollTop;
      });
    }
  }

  function onDragEnd() {
    if (!drag) return;
    document.removeEventListener('mousemove', onDragMove);
    document.removeEventListener('mouseup', onDragEnd);
    document.body.classList.remove('dragging', 'ew');
    if (drag.raf) cancelAnimationFrame(drag.raf);
    const moved = drag.started;
    drag = null;
    if (moved) {
      refresh();
      saveProjectNow();
    }
  }

  // ---------- dependency arrow geometry (shared by screen + export) ----------

  function linkGeometry(a, b, type) {
    const sourceStart = type === 'SS' || type === 'SF';
    const targetStart = type === 'FS' || type === 'SS';
    const x1 = sourceStart ? a.left : a.right;
    const y1 = a.y;
    const x2 = targetStart ? b.left : b.right;
    const y2 = b.y;
    // Smooth cubic with horizontal tangents at both bar edges. The bend grows
    // with the gap/distance but stays subtle when tasks touch (zero lag).
    const bend = clamp(Math.max(Math.abs(x2 - x1) * 0.5, Math.abs(y2 - y1) * 0.16 + 8), 14, 56);
    return {
      x1: x1, y1: y1,
      x2: x2, y2: y2,
      c1x: x1 + (sourceStart ? -bend : bend),
      c2x: x2 + (targetStart ? -bend : bend),
      targetStart: targetStart,
    };
  }

  function linkPathD(geo) {
    return `M ${geo.x1.toFixed(1)} ${geo.y1.toFixed(1)} C ${geo.c1x.toFixed(1)} ${geo.y1.toFixed(1)} ${geo.c2x.toFixed(1)} ${geo.y2.toFixed(1)} ${geo.x2.toFixed(1)} ${geo.y2.toFixed(1)}`;
  }

  function linkChevron(geo, size) {
    const sx = size || 5.5;
    const sy = sx * 0.62;
    const x = geo.x2, y = geo.y2;
    if (geo.targetStart) {
      return `M ${(x - sx).toFixed(1)} ${(y - sy).toFixed(1)} L ${x.toFixed(1)} ${y.toFixed(1)} L ${(x - sx).toFixed(1)} ${(y + sy).toFixed(1)}`;
    }
    return `M ${(x + sx).toFixed(1)} ${(y - sy).toFixed(1)} L ${x.toFixed(1)} ${y.toFixed(1)} L ${(x + sx).toFixed(1)} ${(y + sy).toFixed(1)}`;
  }

  function traceLinkPath(ctx, geo) {
    ctx.beginPath();
    ctx.moveTo(geo.x1, geo.y1);
    ctx.bezierCurveTo(geo.c1x, geo.y1, geo.c2x, geo.y2, geo.x2, geo.y2);
  }

  // ---------- canvas / JPG / PDF export ----------

  function cssVar(name, fallback) {
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return v || fallback;
    } catch (e) { return fallback; }
  }

  function cssColorToPdfRgb(color) {
    const s = String(color || '').trim();
    let m = /^#([0-9a-f]{3})$/i.exec(s);
    if (m) {
      const h = m[1];
      return [parseInt(h[0] + h[0], 16) / 255, parseInt(h[1] + h[1], 16) / 255, parseInt(h[2] + h[2], 16) / 255];
    }
    m = /^#([0-9a-f]{6})$/i.exec(s);
    if (m) {
      const h = m[1];
      return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
    }
    m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(s);
    if (m) return [clamp(+m[1] / 255, 0, 1), clamp(+m[2] / 255, 0, 1), clamp(+m[3] / 255, 0, 1)];
    return [1, 1, 1];
  }

  function clipText(ctx, text, maxW) {
    const s = String(text == null ? '' : text);
    if (maxW <= 0) return '';
    if (ctx.measureText(s).width <= maxW) return s;
    let lo = 0, hi = s.length;
    const ell = '…';
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(s.slice(0, mid) + ell).width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? s.slice(0, lo) + ell : ell;
  }

  function canvasRoundRect(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function traceAlienHead(ctx, lx, ly, s) {
    const X = v => lx + v * s;
    const Y = v => ly + v * s;
    ctx.beginPath();
    ctx.moveTo(X(32), Y(10.5));
    ctx.bezierCurveTo(X(43.8), Y(10.5), X(52), Y(18), X(52), Y(27.5));
    ctx.bezierCurveTo(X(52), Y(37), X(45), Y(47.5), X(32), Y(54.5));
    ctx.bezierCurveTo(X(19), Y(47.5), X(12), Y(37), X(12), Y(27.5));
    ctx.bezierCurveTo(X(12), Y(18), X(20.2), Y(10.5), X(32), Y(10.5));
    ctx.closePath();
  }

  function traceAlienEye(ctx, lx, ly, s, mirror) {
    const X = v => lx + (mirror ? 64 - v : v) * s;
    const Y = v => ly + v * s;
    ctx.beginPath();
    ctx.moveTo(X(30.4), Y(36.9));
    ctx.bezierCurveTo(X(25), Y(36.7), X(19), Y(34.9), X(16.5), Y(31.2));
    ctx.bezierCurveTo(X(15.4), Y(29.6), X(15.7), Y(28.2), X(17.1), Y(27.3));
    ctx.bezierCurveTo(X(21.3), Y(24.9), X(27), Y(28.9), X(30.4), Y(36.9));
    ctx.closePath();
  }

  function drawAlienLogo(ctx, lx, ly, ls, themeName, colorMode, C) {
    const s = ls / 64;
    const lg = ctx.createLinearGradient(lx, ly, lx + ls, ly + ls);
    lg.addColorStop(0, colorMode === 'grayscale' ? C.accent : '#22d3ee');
    lg.addColorStop(0.5, colorMode === 'grayscale' ? C.accent2 : '#8b5cf6');
    lg.addColorStop(1, colorMode === 'grayscale' ? C.accent3 : '#f472b6');
    canvasRoundRect(ctx, lx, ly, ls, ls, ls * 0.25);
    ctx.fillStyle = themeName === 'dark' ? '#0a0f24' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = lg;
    ctx.lineWidth = Math.max(1.1, 3 * s);
    ctx.stroke();
    ctx.save();
    ctx.shadowColor = colorMode === 'grayscale' ? C.accent : '#8b5cf6';
    ctx.shadowBlur = ls * 0.28;
    ctx.strokeStyle = lg;
    ctx.lineWidth = Math.max(1.2, 4 * s);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    traceAlienHead(ctx, lx, ly, s);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = lg;
    traceAlienEye(ctx, lx, ly, s, false);
    ctx.fill();
    traceAlienEye(ctx, lx, ly, s, true);
    ctx.fill();
  }

  function dataUrlToBytes(dataUrl) {
    const comma = dataUrl.indexOf(',');
    const bin = atob(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  const canvasColorCache = new Map();

  function getCanvasColors(themeName, colorMode) {
    const theme = themeName === 'light' ? 'light' : 'dark';
    const mode = (colorMode === 'blueprint' || colorMode === 'grayscale') ? colorMode : 'theme';
    const key = theme + '::' + mode;
    if (canvasColorCache.has(key)) return canvasColorCache.get(key);

    const root = document.documentElement;
    const prev = root.dataset.theme;
    const switched = prev !== theme;
    if (switched) root.dataset.theme = theme;
    let C;
    try {
      C = {
        theme: theme,
        bg: cssVar('--bg', theme === 'dark' ? '#060917' : '#eef1fb'),
        panel: cssVar('--panel', theme === 'dark' ? '#0d1229' : '#ffffff'),
        panel2: cssVar('--panel-2', theme === 'dark' ? '#111737' : '#f4f7ff'),
        text: cssVar('--text', theme === 'dark' ? '#e9edff' : '#0f1533'),
        text2: cssVar('--text-2', theme === 'dark' ? '#c3cbf2' : '#2c3560'),
        muted: cssVar('--muted', theme === 'dark' ? '#8b97c4' : '#5f6b99'),
        border: cssVar('--border', theme === 'dark' ? '#232c5c' : '#d3dbf5'),
        borderSoft: cssVar('--border-soft', 'rgba(124,140,255,0.14)'),
        grid: cssVar('--grid-line', 'rgba(140,155,255,0.08)'),
        weekend: cssVar('--weekend', 'rgba(99,102,241,0.08)'),
        chartBg: cssVar('--chart-bg', theme === 'dark' ? '#0b1026' : '#fbfcff'),
        accent: cssVar('--accent', '#22d3ee'),
        accent2: cssVar('--accent-2', '#a78bfa'),
        accent3: cssVar('--accent-3', '#f472b6'),
        crit: cssVar('--crit', '#fb7185'),
        critBorder: cssVar('--bar-crit-border', 'rgba(251,113,133,0.9)'),
        critBase: cssVar('--bar-crit-base', 'rgba(244,63,94,0.30)'),
        critGlow: cssVar('--bar-crit-glow', 'rgba(244,63,94,0.35)'),
        ok: cssVar('--ok', '#34d399'),
        summary: cssVar('--summary-color', theme === 'dark' ? '#7c8bb8' : '#64748b'),
        link: cssVar('--link', theme === 'dark' ? '#6f7bb0' : '#7c88b5'),
        barBase: cssVar('--bar-base', 'rgba(99,102,241,0.30)'),
        barBorder: cssVar('--bar-border', 'rgba(129,140,248,0.85)'),
        doneBase: cssVar('--bar-done-base', 'rgba(16,185,129,0.30)'),
        doneBorder: cssVar('--bar-done-border', 'rgba(52,211,153,0.85)'),
        glow: cssVar('--bar-glow', 'rgba(34,211,238,0.28)'),
        barFill1: theme === 'dark' ? '#6366f1' : '#4f46e5',
        barFill2: theme === 'dark' ? '#22d3ee' : '#0891b2',
        doneFill1: theme === 'dark' ? '#10b981' : '#059669',
        doneFill2: theme === 'dark' ? '#22d3ee' : '#0d9488',
        critFill1: '#e11d48',
        critFill2: '#fb923c',
        font: cssVar('--font', 'system-ui, sans-serif'),
      };
    } finally {
      if (switched) root.dataset.theme = prev;
    }

    if (mode === 'blueprint') {
      Object.assign(C, {
        barBase: 'rgba(37, 99, 235, 0.30)',
        barBorder: '#60a5fa',
        barFill1: '#2563eb',
        barFill2: '#38bdf8',
        doneBase: 'rgba(14, 165, 233, 0.30)',
        doneBorder: '#38bdf8',
        doneFill1: '#0284c7',
        doneFill2: '#7dd3fc',
        summary: '#60a5fa',
        link: '#7dabf8',
        accent: '#38bdf8',
        accent2: '#60a5fa',
        accent3: '#93c5fd',
        glow: 'rgba(59, 130, 246, 0.3)',
      });
    } else if (mode === 'grayscale') {
      if (theme === 'dark') {
        Object.assign(C, {
          barBase: 'rgba(156, 163, 175, 0.28)',
          barBorder: '#cbd5e1',
          barFill1: '#94a3b8',
          barFill2: '#e2e8f0',
          doneBase: 'rgba(203, 213, 225, 0.30)',
          doneBorder: '#e2e8f0',
          doneFill1: '#cbd5e1',
          doneFill2: '#f8fafc',
          critBase: 'rgba(243, 244, 246, 0.22)',
          critBorder: '#f3f4f6',
          critFill1: '#e5e7eb',
          critFill2: '#f9fafb',
          summary: '#cbd5e1',
          link: '#9ca3af',
          accent: '#e5e7eb',
          accent2: '#cbd5e1',
          accent3: '#f3f4f6',
          crit: '#f3f4f6',
          critGlow: 'rgba(243, 244, 246, 0.25)',
          glow: 'rgba(203, 213, 225, 0.25)',
        });
      } else {
        Object.assign(C, {
          barBase: 'rgba(75, 85, 99, 0.22)',
          barBorder: '#4b5563',
          barFill1: '#6b7280',
          barFill2: '#9ca3af',
          doneBase: 'rgba(55, 65, 81, 0.22)',
          doneBorder: '#374151',
          doneFill1: '#4b5563',
          doneFill2: '#6b7280',
          critBase: 'rgba(17, 24, 39, 0.20)',
          critBorder: '#111827',
          critFill1: '#111827',
          critFill2: '#374151',
          summary: '#4b5563',
          link: '#6b7280',
          accent: '#374151',
          accent2: '#6b7280',
          accent3: '#111827',
          crit: '#111827',
          critGlow: 'rgba(17, 24, 39, 0.2)',
          glow: 'rgba(75, 85, 99, 0.2)',
        });
      }
    }

    canvasColorCache.set(key, C);
    return C;
  }

  function composeCanvasToAspect(content, ratio, bgColor) {
    const pad = Math.round(Math.max(content.width, content.height) * 0.025) + 12;
    let tw = content.width + pad * 2, th = content.height + pad * 2;
    if (ratio) {
      if (tw / th < ratio) tw = Math.ceil(th * ratio);
      else th = Math.ceil(tw / ratio);
    }
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(tw));
    out.height = Math.max(1, Math.round(th));
    const ctx = out.getContext('2d');
    ctx.fillStyle = bgColor || '#000000';
    ctx.fillRect(0, 0, out.width, out.height);
    const k = Math.min((out.width - pad * 2) / content.width, (out.height - pad * 2) / content.height);
    const dw = content.width * k, dh = content.height * k;
    const dx = (out.width - dw) / 2, dy = (out.height - dh) / 2;
    ctx.drawImage(content, dx, dy, dw, dh);
    return out;
  }

  const PAGE_FORMATS = {
    jpg: [
      { id: 'auto', label: 'Auto — content size' },
      { id: '16:9', label: 'Landscape 16:9', ratio: 16 / 9 },
      { id: '4:3', label: 'Landscape 4:3', ratio: 4 / 3 },
      { id: '1:1', label: 'Square 1:1', ratio: 1 },
      { id: 'a4l', label: 'A4 landscape', ratio: 297 / 210 },
      { id: 'a4p', label: 'A4 portrait', ratio: 210 / 297 },
    ],
    pdf: [
      { id: 'auto', label: 'Auto — content size' },
      { id: 'a4l', label: 'A4 landscape', w: 841.89, h: 595.28, ratio: 841.89 / 595.28 },
      { id: 'a4p', label: 'A4 portrait', w: 595.28, h: 841.89, ratio: 595.28 / 841.89 },
      { id: 'a3l', label: 'A3 landscape', w: 1190.55, h: 841.89, ratio: 1190.55 / 841.89 },
      { id: 'a3p', label: 'A3 portrait', w: 841.89, h: 1190.55, ratio: 841.89 / 1190.55 },
      { id: 'letterl', label: 'Letter landscape', w: 792, h: 612, ratio: 792 / 612 },
    ],
  };

  function pageFormatDef(kind, id) {
    const list = PAGE_FORMATS[kind === 'pdf' ? 'pdf' : 'jpg'];
    return list.find(f => f.id === id) || list[0];
  }

  function buildPdf(jpegBytes, imgW, imgH, pageW, pageH, drawW, drawH, offX, offY, bgColor) {
    const enc = new TextEncoder();
    const parts = [];
    let length = 0;
    const offsets = [];
    function push(data) {
      const bytes = typeof data === 'string' ? enc.encode(data) : data;
      parts.push(bytes);
      length += bytes.length;
    }
    function beginObj(num) { offsets[num] = length; push(`${num} 0 obj\n`); }
    function endObj() { push('endobj\n'); }
    const fmt = n => Number(n).toFixed(2);
    const rgb = cssColorToPdfRgb(bgColor);
    const content = `q ${fmt(rgb[0])} ${fmt(rgb[1])} ${fmt(rgb[2])} rg 0 0 ${fmt(pageW)} ${fmt(pageH)} re f Q\n` +
      `q ${fmt(drawW)} 0 0 ${fmt(drawH)} ${fmt(offX)} ${fmt(offY)} cm /Im0 Do Q\n`;

    push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34, 0x0A, 0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    beginObj(1); push('<< /Type /Catalog /Pages 2 0 R >>\n'); endObj();
    beginObj(2); push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\n'); endObj();
    beginObj(3);
    push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(pageW)} ${fmt(pageH)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\n`);
    endObj();
    beginObj(4);
    push(`<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
    push(jpegBytes);
    push('\nendstream\n');
    endObj();
    beginObj(5);
    const contentBytes = enc.encode(content);
    push(`<< /Length ${contentBytes.length} >>\nstream\n`);
    push(contentBytes);
    push('endstream\n');
    endObj();

    const xref = length;
    push('xref\n0 6\n0000000000 65535 f \n');
    for (let i = 1; i <= 5; i++) push(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

    const out = new Uint8Array(length);
    let pos = 0;
    for (const part of parts) { out.set(part, pos); pos += part.length; }
    return out;
  }

  function renderGanttCanvas(opts) {
    const o = opts || {};
    let zoomIdx = Number.isInteger(o.zoomIdx) ? o.zoomIdx : project.ui.zoom;
    zoomIdx = clamp(zoomIdx, 0, ZOOM_LEVELS.length - 1);
    const z = ZOOM_LEVELS[zoomIdx];
    const zScale = z.scale;
    const themeName = o.theme === 'light' ? 'light' : o.theme === 'dark' ? 'dark' : currentTheme();
    const colorMode = (o.colorMode === 'blueprint' || o.colorMode === 'grayscale') ? o.colorMode : 'theme';
    const C = getCanvasColors(themeName, colorMode);
    const vtasks = visibleTasks();
    const cols = (() => {
      const src = Array.isArray(o.columns) ? o.columns : project.ui.columns;
      let list = src.filter(c => COLUMN_ORDER.includes(c));
      if (!list.length) list = project.ui.columns.filter(c => COLUMN_ORDER.includes(c));
      if (!list.length) list = ['name'];
      return list;
    })();
    const showLabels = true; // export always displays every bar label
    const compactColumns = !!o.compactColumns;
    const cpOn = !!project.ui.criticalPath;
    const today = todayDay();
    const durUnit = project.ui.durationUnit || 'd';
    const fontFam = C.font;

    let taskMin = null, taskMax = null;
    for (const t of project.tasks) {
      const s = dayFromStr(t.start), f = dayFromStr(t.finish);
      if (s !== null) { if (taskMin === null || s < taskMin) taskMin = s; if (taskMax === null || s > taskMax) taskMax = s; }
      if (f !== null) { if (taskMin === null || f < taskMin) taskMin = f; if (taskMax === null || f > taskMax) taskMax = f; }
    }
    if (taskMin === null) taskMin = dayFromStr(project.startDate);
    if (taskMin === null) taskMin = today;
    if (taskMax === null) taskMax = taskMin;

    let rangeStart, rangeEnd;
    const optStart = Number.isFinite(o.startDay) ? Math.round(o.startDay) : null;
    const optEnd = Number.isFinite(o.endDay) ? Math.round(o.endDay) : null;
    if (optStart !== null && optEnd !== null) {
      rangeStart = Math.min(optStart, optEnd);
      rangeEnd = Math.max(optStart, optEnd);
    } else {
      const padMap = { quarters: 14, months: 8, weeks: 4, days: 2, hours: 1 };
      const padD = padMap[zScale] || 2;
      rangeStart = startOfWeekMonday(taskMin - padD);
      rangeEnd = startOfWeekMonday(taskMax + padD) + 6;
    }
    const totalDays = rangeEnd - rangeStart + 1;

    const rowH = 32, hdrH = 46, tierH = 23;
    const outer = 22, titleH = 44, footerH = 26, gap = 14;

    const rowNoMap = new Map(project.tasks.map((t, i) => [t.id, i + 1]));
    const measure = (text, font) => textWidth(String(text == null ? '' : text), font);
    const contentNeed = {};
    for (const c of cols) {
      let need = 0;
      switch (c) {
        case 'id':
          for (const t of vtasks) need = Math.max(need, measure(rowNoMap.get(t.id), `500 11.5px ${fontFam}`) + 18);
          break;
        case 'ind': {
          let maxMarks = 0;
          for (const t of vtasks) {
            const isSum = derived.summaryIds.has(t.id);
            const info = derived.info.get(t.id) || {};
            let marks = 0;
            if (!isSum && (t.milestone || t.dur === 0)) marks++;
            if (!isSum && t.manual) marks++;
            if (!isSum && t.constraint) marks++;
            if (cpOn && info.critical) marks++;
            if (info.cyclic) marks++;
            if (t.notes && t.notes.trim()) marks++;
            if (marks > maxMarks) maxMarks = marks;
          }
          need = maxMarks ? 12 + maxMarks * 11 : 0;
          break;
        }
        case 'name':
          for (const t of vtasks) {
            const isSum = derived.summaryIds.has(t.id);
            const tw = measure(t.name, `${isSum ? '700' : '500'} 12px ${fontFam}`);
            need = Math.max(need, 8 + t.level * 14 + tw + 14);
          }
          break;
        case 'dur':
          for (const t of vtasks) need = Math.max(need, measure(formatDuration(t.dur, durUnit), `500 11.5px ${fontFam}`) + 18);
          break;
        case 'start':
          for (const t of vtasks) need = Math.max(need, measure(fmtDateStr(t.start), `500 11.5px ${fontFam}`) + 18);
          break;
        case 'finish':
          for (const t of vtasks) need = Math.max(need, measure(fmtDateStr(t.finish), `500 11.5px ${fontFam}`) + 18);
          break;
        case 'preds':
          for (const t of vtasks) {
            const isSum = derived.summaryIds.has(t.id);
            need = Math.max(need, measure(isSum ? '—' : (formatPreds(t) || '—'), `500 11.5px ${fontFam}`) + 18);
          }
          break;
        case 'prog':
          for (const t of vtasks) need = Math.max(need, measure(`${t.percent}%`, `500 11.5px ${fontFam}`) + 18);
          break;
        case 'slack':
          for (const t of vtasks) {
            const info = derived.info.get(t.id) || {};
            need = Math.max(need, measure(info.float != null ? `${info.float} d` : '—', `500 11.5px ${fontFam}`) + 18);
          }
          break;
        case 'notes':
          for (const t of vtasks) need = Math.max(need, measure(String(t.notes || '').replace(/\s+/g, ' '), `500 11.5px ${fontFam}`) + 18);
          break;
        default:
          need = 0;
      }
      contentNeed[c] = Math.ceil(need);
    }
    const minExportCol = c => c === 'id' ? 22 : c === 'ind' ? 16 : c === 'name' ? 28 : 22;
    const expColW = {};
    for (const c of cols) {
      const headText = (COLUMN_HEAD[c] || COLUMN_LABELS[c] || '').toUpperCase();
      const headerNeed = Math.ceil(measure(headText, `700 10px ${fontFam}`) + 18);
      const contentW = Math.max(minExportCol(c), contentNeed[c] || 0);
      expColW[c] = compactColumns ? contentW : Math.max(contentW, headerNeed, colWidth(c));
    }

    // Reserve extra space on the right of the timeline so every bar label fits.
    let labelPad = 0;
    if (vtasks.length) {
      let maxLabelW = 0;
      for (const t of vtasks) {
        const isSum = derived.summaryIds.has(t.id);
        maxLabelW = Math.max(maxLabelW, textWidth(t.name, `${isSum ? '700' : '500'} 11.5px ${fontFam}`));
      }
      labelPad = Math.ceil(maxLabelW + 32);
    }

    let tableW = 0;
    const colX = {};
    for (const c of cols) { colX[c] = tableW; tableW += expColW[c]; }

    let px = z.pxPerDay;
    const maxTotalW = 5600;
    const maxTlW = Math.max(900, maxTotalW - tableW - outer * 2 - gap - labelPad);
    if (totalDays * px > maxTlW) px = maxTlW / totalDays;
    if (px < 0.45) px = 0.45;
    const tlW = Math.max(1, Math.ceil(totalDays * px)) + labelPad;
    const cssW = outer * 2 + tableW + gap + tlW;
    const rows = vtasks.length;
    // Calendar extends through the label margin so the grid/header reach the canvas edge.
    const calEnd = rangeEnd + Math.max(1, Math.ceil(labelPad / Math.max(px, 0.001)) + 1);
    const cssH = outer + titleH + hdrH + rows * rowH + footerH + outer;
    const baseDpr = o.preview ? 1 : Math.max(1, Math.min(4, Number(o.dpr) || 2));
    const dpr = Math.min(baseDpr, Math.max(1, 12000 / cssW));

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.textBaseline = 'middle';

    const tableX = outer;
    const chartX = outer + tableW + gap;
    const titleY = outer;
    const headerY = outer + titleH;
    const rowsY = headerY + hdrH;
    const footerY = rowsY + rows * rowH + 14;

    // background
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.fillStyle = C.panel;
    canvasRoundRect(ctx, outer - 10, outer - 10, cssW - outer * 2 + 20, cssH - outer * 2 + 20, 14);
    ctx.fill();

    // title + alien logo
    const lx = tableX, ly = titleY, ls = 30;
    drawAlienLogo(ctx, lx, ly, ls, themeName, colorMode, C);

    ctx.textAlign = 'left';

    // Project name — primary title (large)
    const nameX = lx + ls + 12;
    ctx.font = `700 9.5px ${fontFam}`;
    const brandText = 'J-GANTT';
    const brandW = ctx.measureText(brandText).width;
    const subReserve = 160;
    const availName = Math.max(60, cssW - nameX - outer - subReserve - brandW - 24);
    ctx.font = `800 22px ${fontFam}`;
    ctx.fillStyle = C.text;
    const displayName = clipText(ctx, project.name, availName);
    ctx.fillText(displayName, nameX, ly + ls / 2 - 1);
    const nameW = ctx.measureText(displayName).width;

    // App name — small secondary mark beside the project name
    const tg = ctx.createLinearGradient(nameX + nameW + 10, 0, nameX + nameW + 10 + brandW, 0);
    if (colorMode === 'grayscale') {
      tg.addColorStop(0, C.accent2);
      tg.addColorStop(0.55, C.accent);
      tg.addColorStop(1, C.accent3);
    } else if (colorMode === 'blueprint') {
      tg.addColorStop(0, '#38bdf8');
      tg.addColorStop(0.6, '#60a5fa');
      tg.addColorStop(1, '#2563eb');
    } else {
      tg.addColorStop(0, '#22d3ee');
      tg.addColorStop(0.55, '#a78bfa');
      tg.addColorStop(1, '#f472b6');
    }
    ctx.font = `700 9.5px ${fontFam}`;
    ctx.fillStyle = tg;
    ctx.fillText(brandText, nameX + nameW + 10, ly + ls / 2 + 8);

    // Date subtitle on the right
    ctx.font = `11px ${fontFam}`;
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'right';
    ctx.fillText('Gantt chart · ' + fmtLocaleDate(today), cssW - outer, ly + ls / 2 + 1);
    ctx.textAlign = 'left';

    // header + body backgrounds
    ctx.fillStyle = C.panel2;
    ctx.fillRect(tableX, headerY, tableW, hdrH);
    ctx.fillRect(chartX, headerY, tlW, hdrH);
    ctx.fillStyle = C.panel;
    ctx.fillRect(tableX, rowsY, tableW, rows * rowH);
    ctx.fillStyle = C.chartBg;
    ctx.fillRect(chartX, rowsY, tlW, rows * rowH);

    // weekend stripes — continue through the label margin to the right edge
    ctx.save();
    ctx.beginPath(); ctx.rect(chartX, rowsY, tlW, rows * rowH); ctx.clip();
    for (let d = rangeStart; d <= calEnd; d++) {
      const x1 = chartX + (d - rangeStart) * px;
      if (x1 >= chartX + tlW) break;
      const wd = dow(d);
      if (wd === 0 || wd === 6) {
        ctx.fillStyle = C.weekend;
        ctx.fillRect(x1, rowsY, Math.max(1, px), rows * rowH);
      }
    }
    ctx.restore();

    // table headers
    ctx.font = `700 10px ${fontFam}`;
    for (const c of cols) {
      const x = tableX + colX[c], w = expColW[c];
      const headText = (COLUMN_HEAD[c] || COLUMN_LABELS[c] || '').toUpperCase();
      ctx.fillStyle = C.muted;
      ctx.save();
      ctx.beginPath(); ctx.rect(x + 4, headerY, Math.max(0, w - 8), hdrH); ctx.clip();
      ctx.fillText(clipText(ctx, headText, Math.max(0, w - 13)), x + 8, headerY + hdrH / 2 + 0.5);
      ctx.restore();
      ctx.fillStyle = C.borderSoft;
      ctx.fillRect(Math.round(x), headerY + 5, 1, hdrH - 10);
    }

    // timeline header
    ctx.save();
    ctx.beginPath(); ctx.rect(chartX, headerY, tlW, hdrH); ctx.clip();
    ctx.fillStyle = C.borderSoft;
    ctx.fillRect(chartX, headerY + tierH, tlW, 1);
    function tlCell(a, b, label, topTier, center) {
      const ca = Math.max(a, rangeStart), cb = Math.min(b, calEnd + 1);
      if (cb <= ca) return;
      const x1 = chartX + (ca - rangeStart) * px;
      const x2 = chartX + (cb - rangeStart) * px;
      const w = x2 - x1;
      if (w < 0.7) return;
      const y = topTier ? headerY : headerY + tierH;
      ctx.fillStyle = C.borderSoft;
      ctx.fillRect(Math.round(x1), y, 1, tierH);
      const text = typeof label === 'function' ? label(w) : label;
      if (text == null || text === '') return;
      ctx.save();
      ctx.beginPath(); ctx.rect(x1 + 1, y, Math.max(0, w - 2), tierH); ctx.clip();
      ctx.font = `${topTier ? '700 10.5px' : '10px'} ${fontFam}`;
      ctx.fillStyle = topTier ? C.text : C.muted;
      ctx.textAlign = center ? 'center' : 'left';
      const tx = center ? x1 + w / 2 : x1 + 5;
      ctx.fillText(clipText(ctx, String(text), Math.max(0, w - (center ? 6 : 10))), tx, y + tierH / 2 + 0.5);
      ctx.restore();
      ctx.textAlign = 'left';
    }
    function yearCells() {
      const y0 = dateParts(rangeStart).y, y1 = dateParts(calEnd).y;
      for (let y = y0; y <= y1; y++) {
        tlCell(Math.floor(Date.UTC(y, 0, 1) / DAY_MS), Math.floor(Date.UTC(y + 1, 0, 1) / DAY_MS), String(y), true, false);
      }
    }
    function monthCells(top, mode) {
      for (let m = monthStart(rangeStart); m <= calEnd; m = addMonths(m, 1)) {
        const next = addMonths(m, 1);
        const p = dateParts(m);
        const label = mode === 'month-year'
          ? w => w >= 130 ? `${MONTHS_LONG[p.m]} ${p.y}` : `${MONTHS_SHORT[p.m]} ${p.y}`
          : w => w >= 70 ? MONTHS_LONG[p.m] : MONTHS_SHORT[p.m];
        tlCell(m, next, label, top, false);
      }
    }

    if (zScale === 'quarters') {
      yearCells();
      for (let m = monthStart(rangeStart); m <= calEnd;) {
        const p = dateParts(m);
        const q = Math.floor(p.m / 3);
        const qs = Math.floor(Date.UTC(p.y, q * 3, 1) / DAY_MS);
        const qn = Math.floor(Date.UTC(p.y, q * 3 + 3, 1) / DAY_MS);
        tlCell(qs, qn, `Q${q + 1}`, false, false);
        m = qn;
      }
    } else if (zScale === 'months') {
      yearCells();
      monthCells(false, 'month');
    } else if (zScale === 'weeks') {
      monthCells(true, 'month-year');
      for (let d = startOfWeekMonday(rangeStart); d <= calEnd; d += 7) tlCell(d, d + 7, fmtShort(d), false, false);
    } else if (zScale === 'days') {
      monthCells(true, 'month-year');
      for (let d = rangeStart; d <= calEnd; d++) {
        const p = dateParts(d);
        const label = px >= 34 ? `${WDAYS[p.w]} ${p.d}` : String(p.d);
        tlCell(d, d + 1, label, false, true);
      }
    } else {
      for (let d = rangeStart; d <= calEnd; d++) {
        const p = dateParts(d);
        tlCell(d, d + 1, `${WDAYS[p.w]}, ${MONTHS_SHORT[p.m]} ${p.d}`, true, false);
        for (let k = 0; k < 4; k++) tlCell(d + k / 4, d + (k + 1) / 4, `${pad2(k * 6)}:00`, false, true);
      }
    }
    ctx.restore();

    // chart positions for all rows (used for links before bars are painted)
    const pos = new Map();
    for (let r = 0; r < vtasks.length; r++) {
      const t = vtasks[r];
      const isSum = derived.summaryIds.has(t.id);
      const isMs = !isSum && (t.milestone || t.dur === 0);
      const sd = dayFromStr(t.start), fd = dayFromStr(t.finish);
      const sDay = sd === null ? taskMin : sd;
      const fDay = fd === null ? sDay : fd;
      const bx1 = chartX + (sDay - rangeStart) * px;
      const bx2 = chartX + (fDay - rangeStart + 1) * px;
      const cy = rowsY + r * rowH + rowH / 2;
      if (isSum) pos.set(t.id, { y: cy, left: bx1, right: bx2 });
      else if (isMs) {
        const cx = bx1 + px / 2;
        pos.set(t.id, { y: cy, left: cx - 8.5, right: cx + 8.5 });
      } else pos.set(t.id, { y: cy, left: bx1, right: bx2 });
    }

    // dependency links — smooth minimalist curves + chevrons, painted behind bars
    ctx.save();
    ctx.beginPath(); ctx.rect(chartX, rowsY, tlW, rows * rowH); ctx.clip();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const t of vtasks) {
      for (const p of (t.preds || [])) {
        const a = pos.get(p.id), b = pos.get(t.id);
        if (!a || !b) continue;
        const geo = linkGeometry(a, b, p.type);
        const critLink = cpOn && !!(derived.info.get(p.id) || {}).critical && !!(derived.info.get(t.id) || {}).critical;
        ctx.globalAlpha = (cpOn && !critLink) ? 0.32 : 0.9;
        ctx.strokeStyle = critLink ? C.crit : C.link;
        ctx.lineWidth = critLink ? 1.65 : 1.35;
        traceLinkPath(ctx, geo);
        ctx.stroke();
        const aSize = 5, bSize = aSize * 0.62;
        ctx.beginPath();
        if (geo.targetStart) {
          ctx.moveTo(geo.x2 - aSize, geo.y2 - bSize);
          ctx.lineTo(geo.x2, geo.y2);
          ctx.lineTo(geo.x2 - aSize, geo.y2 + bSize);
        } else {
          ctx.moveTo(geo.x2 + aSize, geo.y2 - bSize);
          ctx.lineTo(geo.x2, geo.y2);
          ctx.lineTo(geo.x2 + aSize, geo.y2 + bSize);
        }
        ctx.lineWidth = critLink ? 1.9 : 1.7;
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // rows, table text, bars, labels
    for (let r = 0; r < vtasks.length; r++) {
      const t = vtasks[r];
      const info = derived.info.get(t.id) || {};
      const isSum = derived.summaryIds.has(t.id);
      const isMs = !isSum && (t.milestone || t.dur === 0);
      const crit = cpOn && !!info.critical;
      const pct = clamp(t.percent || 0, 0, 100);
      const rowTop = rowsY + r * rowH;
      const cy = rowTop + rowH / 2;
      const rowNo = project.tasks.indexOf(t) + 1;

      if (isSum) {
        ctx.fillStyle = C.panel2;
        ctx.fillRect(tableX, rowTop, tableW, rowH);
      }

      const drawCell = (text, col, color, align, bold) => {
        const x = tableX + colX[col], w = expColW[col];
        if (w <= 8) return;
        ctx.save();
        ctx.beginPath(); ctx.rect(x + 4, rowTop, w - 8, rowH); ctx.clip();
        ctx.font = `${bold ? '700' : '500'} ${bold ? 12 : 11.5}px ${fontFam}`;
        ctx.fillStyle = color;
        ctx.textAlign = align || 'left';
        const tx = align === 'right' ? x + w - 8 : x + 8;
        ctx.fillText(clipText(ctx, String(text), Math.max(0, w - 16)), tx, cy + 0.5);
        ctx.restore();
        ctx.textAlign = 'left';
      };

      for (const c of cols) {
        switch (c) {
          case 'id': drawCell(String(rowNo), 'id', C.muted); break;
          case 'ind': {
            const x = tableX + colX.ind + 6, w = expColW.ind;
            ctx.save();
            ctx.beginPath(); ctx.rect(x, rowTop, Math.max(0, w - 4), rowH); ctx.clip();
            ctx.font = `10px ${fontFam}`;
            ctx.textAlign = 'left';
            const marks = [];
            if (!isSum && (t.milestone || t.dur === 0)) marks.push({ ch: '◆', color: crit ? C.crit : C.accent });
            if (!isSum && t.manual) marks.push({ ch: '▣', color: C.muted });
            if (!isSum && t.constraint) marks.push({ ch: '⚑', color: C.muted });
            if (crit) marks.push({ ch: '⚡', color: C.crit });
            if (t.notes && t.notes.trim()) marks.push({ ch: '✎', color: C.muted });
            let mx = x;
            for (const m of marks) { ctx.fillStyle = m.color; ctx.fillText(m.ch, mx, cy + 1); mx += 11; }
            ctx.restore();
            ctx.textAlign = 'left';
            break;
          }
          case 'name': {
            const x = tableX + colX.name, w = expColW.name;
            if (w <= 8) break;
            const indent = 8 + t.level * 14;
            ctx.save();
            ctx.beginPath(); ctx.rect(x + 2, rowTop, w - 4, rowH); ctx.clip();
            ctx.font = `${isSum ? '700' : '500'} 12px ${fontFam}`;
            ctx.fillStyle = C.text;
            ctx.fillText(clipText(ctx, t.name, Math.max(0, w - indent - 10)), x + indent, cy + 0.5);
            ctx.restore();
            break;
          }
          case 'dur': drawCell(formatDuration(t.dur, durUnit), 'dur', C.text2, 'right'); break;
          case 'start': drawCell(fmtDateStr(t.start), 'start', C.text2); break;
          case 'finish': drawCell(fmtDateStr(t.finish), 'finish', C.text2); break;
          case 'preds': drawCell(isSum ? '—' : (formatPreds(t) || '—'), 'preds', C.text2); break;
          case 'prog': drawCell(`${t.percent}%`, 'prog', C.text2, 'right'); break;
          case 'slack': drawCell(info.float != null ? `${info.float} d` : '—', 'slack', info.critical ? C.crit : C.text2); break;
          case 'notes': drawCell((t.notes || '').replace(/\s+/g, ' '), 'notes', C.text2); break;
          default: break;
        }
      }

      // bars (clipped to chart area, skipped when fully outside the selected range)
      const pal = (colorMode === 'theme' && t.color) ? COLOR_PALETTE.find(cp => cp.key === t.color) : null;
      const sd = dayFromStr(t.start), fd = dayFromStr(t.finish);
      const sDay = sd === null ? taskMin : sd;
      const fDay = fd === null ? sDay : fd;
      const inRange = !(fDay < rangeStart || sDay > rangeEnd);
      if (inRange) {
        const bx1 = chartX + (sDay - rangeStart) * px;
        const bx2 = chartX + (fDay - rangeStart + 1) * px;
        let labelX = bx2 + 8;

        ctx.save();
        ctx.beginPath(); ctx.rect(chartX, rowsY, tlW, rows * rowH); ctx.clip();

        if (isSum) {
          const solid = crit ? C.crit : (pal ? pal.border : C.summary);
          const w = Math.max(bx2 - bx1, 2);
          ctx.fillStyle = solid;
          ctx.fillRect(bx1, cy - 3.5, w, 7);
          ctx.beginPath();
          ctx.moveTo(bx1 - 1, cy + 3); ctx.lineTo(bx1 + 9, cy + 3); ctx.lineTo(bx1 + 4, cy + 9); ctx.closePath(); ctx.fill();
          ctx.beginPath();
          ctx.moveTo(bx2 + 1, cy + 3); ctx.lineTo(bx2 - 9, cy + 3); ctx.lineTo(bx2 - 4, cy + 9); ctx.closePath(); ctx.fill();
          labelX = bx1 + w + 8;
        } else if (isMs) {
          const cx = bx1 + px / 2;
          labelX = cx + 12;
          const fill1 = crit ? C.critFill1 : pal ? pal.c1 : (pct >= 100 ? C.doneFill1 : C.barFill1);
          const fill2 = crit ? C.critFill2 : pal ? pal.c2 : (pct >= 100 ? C.doneFill2 : C.barFill2);
          const border = crit ? C.critBorder : pal ? pal.border : (pct >= 100 ? C.doneBorder : C.barBorder);
          const g = ctx.createLinearGradient(cx - 7, cy - 7, cx + 7, cy + 7);
          g.addColorStop(0, fill1); g.addColorStop(1, fill2);
          ctx.save();
          ctx.shadowColor = crit ? C.critGlow : (pal ? pal.glow : C.glow);
          ctx.shadowBlur = 8;
          ctx.translate(cx, cy);
          ctx.rotate(Math.PI / 4);
          canvasRoundRect(ctx, -6.5, -6.5, 13, 13, 2);
          ctx.fillStyle = g; ctx.fill();
          ctx.shadowBlur = 0;
          ctx.lineWidth = 1; ctx.strokeStyle = border; ctx.stroke();
          ctx.restore();
        } else {
          const w = Math.max(bx2 - bx1, 3);
          labelX = bx1 + w + 8;
          const base = crit ? C.critBase : pal ? pal.base : (pct >= 100 ? C.doneBase : C.barBase);
          const border = crit ? C.critBorder : pal ? pal.border : (pct >= 100 ? C.doneBorder : C.barBorder);
          const f1 = crit ? C.critFill1 : pal ? pal.c1 : (pct >= 100 ? C.doneFill1 : C.barFill1);
          const f2 = crit ? C.critFill2 : pal ? pal.c2 : (pct >= 100 ? C.doneFill2 : C.barFill2);
          ctx.save();
          ctx.shadowColor = crit ? C.critGlow : (pal ? pal.glow : C.glow);
          ctx.shadowBlur = 8;
          canvasRoundRect(ctx, bx1, cy - 8, w, 16, 8);
          ctx.fillStyle = base; ctx.fill();
          ctx.shadowBlur = 0;
          ctx.lineWidth = 1; ctx.strokeStyle = border; ctx.stroke();
          if (pct > 0) {
            const pw = w * (pct / 100);
            ctx.save();
            canvasRoundRect(ctx, bx1, cy - 8, w, 16, 8);
            ctx.clip();
            const pg = ctx.createLinearGradient(bx1, 0, bx1 + Math.max(pw, 1), 0);
            pg.addColorStop(0, f1); pg.addColorStop(1, f2);
            ctx.fillStyle = pg;
            ctx.fillRect(bx1, cy - 8, pw, 16);
            ctx.restore();
          }
          ctx.restore();
        }

        if (showLabels) {
          ctx.font = `${isSum ? '700' : '500'} 11.5px ${fontFam}`;
          ctx.fillStyle = isSum ? C.text2 : C.muted;
          ctx.textAlign = 'left';
          ctx.fillText(clipText(ctx, t.name, Math.max(0, chartX + tlW - labelX - 6)), labelX, cy + 0.5);
        }
        ctx.restore();
      }
    }

    // today line
    if (today >= rangeStart && today <= rangeEnd) {
      const tx = chartX + (today - rangeStart) * px;
      const grad = ctx.createLinearGradient(0, rowsY, 0, rowsY + rows * rowH);
      grad.addColorStop(0, C.accent3);
      grad.addColorStop(1, C.accent);
      ctx.save();
      ctx.beginPath(); ctx.rect(chartX, rowsY, tlW, rows * rowH); ctx.clip();
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(tx, rowsY); ctx.lineTo(tx, rowsY + rows * rowH); ctx.stroke();
      ctx.restore();
    }

    // separators
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    for (let r = 0; r <= rows; r++) {
      const y = Math.round(rowsY + r * rowH) + 0.5;
      ctx.beginPath(); ctx.moveTo(tableX, y); ctx.lineTo(tableX + tableW, y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(chartX, y); ctx.lineTo(chartX + tlW, y); ctx.stroke();
    }
    ctx.strokeStyle = C.border;
    ctx.beginPath(); ctx.moveTo(tableX, headerY + hdrH + 0.5); ctx.lineTo(chartX + tlW, headerY + hdrH + 0.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(tableX, headerY + 0.5); ctx.lineTo(chartX + tlW, headerY + 0.5); ctx.stroke();

    // footer
    ctx.font = `10.5px ${fontFam}`;
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'left';
    const meta = `${rows} task${rows === 1 ? '' : 's'} · ${strFromDay(taskMin)} → ${strFromDay(taskMax)} · Generated by J-GANTT`;
    ctx.fillText(clipText(ctx, meta, Math.max(60, cssW - outer * 2 - 260)), tableX, footerY + 8);
    let lx2 = cssW - outer;
    for (const item of [['Milestone', C.accent], ['Critical', C.crit], ['Complete', C.ok], ['Task', C.accent2]]) {
      ctx.font = `10px ${fontFam}`;
      const tw = ctx.measureText(item[0]).width;
      ctx.textAlign = 'left';
      ctx.fillStyle = C.muted;
      ctx.fillText(item[0], lx2 - tw, footerY + 8);
      ctx.fillStyle = item[1];
      ctx.beginPath(); ctx.arc(lx2 - tw - 9, footerY + 8, 3.5, 0, Math.PI * 2); ctx.fill();
      lx2 -= tw + 26;
    }
    ctx.textAlign = 'left';

    return canvas;
  }

  function buildExportBytes(kind, opts) {
    const o = opts || {};
    const isPdf = kind === 'pdf';
    const fmt = pageFormatDef(isPdf ? 'pdf' : 'jpg', o.pageFormat || 'auto');
    const theme = o.theme === 'light' ? 'light' : o.theme === 'dark' ? 'dark' : currentTheme();
    const colorMode = (o.colorMode === 'blueprint' || o.colorMode === 'grayscale') ? o.colorMode : 'theme';
    const colors = getCanvasColors(theme, colorMode);
    const content = renderGanttCanvas(Object.assign({}, o, {
      theme: theme,
      colorMode: colorMode,
      dpr: Number(o.dpr) || 2,
      preview: false,
    }));

    if (!isPdf) {
      let outCanvas = content;
      if (fmt.ratio) outCanvas = composeCanvasToAspect(content, fmt.ratio, colors.bg);
      return dataUrlToBytes(outCanvas.toDataURL('image/jpeg', 0.92));
    }

    const jpeg = dataUrlToBytes(content.toDataURL('image/jpeg', 0.92));
    let pageW, pageH, drawW, drawH, offX, offY;
    if (fmt.w && fmt.h) {
      pageW = fmt.w;
      pageH = fmt.h;
      const margin = 18;
      const availW = pageW - margin * 2;
      const availH = pageH - margin * 2;
      const k = Math.min(availW / content.width, availH / content.height);
      drawW = content.width * k;
      drawH = content.height * k;
      offX = (pageW - drawW) / 2;
      offY = (pageH - drawH) / 2;
    } else {
      const k = Math.min(0.75, 842 / Math.max(1, content.width));
      pageW = content.width * k;
      pageH = content.height * k;
      drawW = pageW;
      drawH = pageH;
      offX = 0;
      offY = 0;
    }
    return buildPdf(jpeg, content.width, content.height, pageW, pageH, drawW, drawH, offX, offY, colors.bg);
  }

  async function exportGantt(kind, opts) {
    if (!project || !derived) return false;
    const isPdf = kind === 'pdf';
    const safe = (project.name || 'project').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'project';
    const suggested = safe + (isPdf ? '.pdf' : '.jpg');
    const types = isPdf
      ? [{ description: 'PDF document', accept: { 'application/pdf': ['.pdf'] } }]
      : [{ description: 'JPEG image', accept: { 'image/jpeg': ['.jpg', '.jpeg'] } }];

    // Ask where to save first (File System Access API) while we still have the user gesture.
    let pickerPromise = null;
    if (typeof window.showSaveFilePicker === 'function') {
      try { pickerPromise = window.showSaveFilePicker({ suggestedName: suggested, types: types }); }
      catch (err) { pickerPromise = null; }
    }

    let bytes = null;
    let renderErr = null;
    try { bytes = buildExportBytes(kind, opts || {}); }
    catch (err) { renderErr = err; console.error('Export render failed', err); }

    let handle = null;
    if (pickerPromise) {
      try { handle = await pickerPromise; }
      catch (err) {
        if (err && err.name === 'AbortError') return false;
        console.warn('Save picker failed', err);
        handle = null;
      }
    }

    if (renderErr || !bytes || !bytes.length) {
      toast('Export failed: ' + (renderErr && renderErr.message ? renderErr.message : 'could not render the Gantt'), 'err');
      return false;
    }

    if (handle) {
      try {
        const writable = await handle.createWritable();
        await writable.write(bytes);
        await writable.close();
        toast(`Gantt exported as ${isPdf ? 'PDF' : 'JPG'}`, 'ok');
        return true;
      } catch (err) {
        console.error(err);
        toast('Could not save the file: ' + (err && err.message ? err.message : 'write error'), 'err');
        return false;
      }
    }

    // Fallback when the browser has no save picker: regular download
    const blob = new Blob([bytes], { type: isPdf ? 'application/pdf' : 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = suggested;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast(`Gantt exported as ${isPdf ? 'PDF' : 'JPG'}`, 'ok');
    return true;
  }

  function defaultExportRange() {
    let s = null, e = null;
    for (const t of project.tasks) {
      const sd = dayFromStr(t.start), fd = dayFromStr(t.finish);
      if (sd !== null && (s === null || sd < s)) s = sd;
      if (fd !== null && (e === null || fd > e)) e = fd;
    }
    if (s === null) {
      s = dayFromStr(project.startDate);
      if (s === null) s = todayDay();
      e = s + 20;
    }
    if (e === null || e < s) e = s;
    return { startDay: s, endDay: e };
  }

  function renderExportPreview(state, previewEl) {
    const kind = state.kind === 'pdf' ? 'pdf' : 'jpg';
    const fmt = pageFormatDef(kind, state.pageFormat);
    const theme = state.theme === 'light' ? 'light' : 'dark';
    const colors = getCanvasColors(theme, state.colorMode);
    const content = renderGanttCanvas({
      zoomIdx: state.zoomIdx,
      startDay: state.startDay,
      endDay: state.endDay,
      theme: theme,
      colorMode: state.colorMode,
      columns: state.columns,
      compactColumns: state.compactColumns,
      preview: true,
      dpr: 1,
    });
    let display = content;
    if (fmt.ratio) display = composeCanvasToAspect(content, fmt.ratio, colors.bg);
    display.style.maxWidth = '100%';
    display.style.maxHeight = '56vh';
    display.style.width = 'auto';
    display.style.height = 'auto';
    display.style.display = 'block';
    display.style.borderRadius = '8px';
    display.style.boxShadow = '0 10px 28px rgba(0, 0, 0, 0.28)';
    previewEl.innerHTML = '';
    previewEl.appendChild(display);
  }

  function openExportModal() {
    if (!project || !derived) return;
    const range = defaultExportRange();
    const initialCols = (() => {
      const list = (project.ui.columns || []).filter(c => COLUMN_ORDER.includes(c));
      return list.length ? list : ['name'];
    })();
    const state = {
      kind: 'jpg',
      zoomIdx: clamp(project.ui.zoom, 0, ZOOM_LEVELS.length - 1),
      startDay: range.startDay,
      endDay: range.endDay,
      theme: currentTheme(),
      colorMode: 'theme',
      pageFormat: 'auto',
      columns: initialCols,
      compactColumns: false,
      resolution: 2,
    };

    openModal(card => {
      card.classList.add('export-modal');
      card.innerHTML = `
        <div class="modal-head">
          <span class="modal-ico">${icon('image', 20)}</span>
          <h3 class="modal-title">Export Gantt — Preview</h3>
          <button class="icon-btn" type="button" data-close-modal title="Close">${icon('x', 16)}</button>
        </div>
        <div class="export-layout">
          <div class="export-preview" id="exPreview"></div>
          <div class="export-options">
            <label class="field"><span>File format</span>
              <select id="exKind">
                <option value="jpg">JPG image</option>
                <option value="pdf">PDF document</option>
              </select>
            </label>
            <label class="field"><span>Page / picture format</span>
              <select id="exPageFormat"></select>
            </label>
            <label class="field"><span>Timeline zoom</span>
              <select id="exZoom">
                ${ZOOM_LEVELS.map((z, i) => `<option value="${i}"${i === state.zoomIdx ? ' selected' : ''}>${esc(z.label)}</option>`).join('')}
              </select>
            </label>
            <div class="field"><span>Date range</span>
              <div class="export-dates">
                <label><span>Start</span><input id="exStart" type="date" value="${strFromDay(state.startDay)}"></label>
                <label><span>End</span><input id="exEnd" type="date" value="${strFromDay(state.endDay)}"></label>
              </div>
            </div>
            <div class="field"><span>Columns</span>
              <div class="export-cols" id="exCols">
                ${COLUMN_ORDER.map(c => `<label title="${escAttr(COLUMN_LABELS[c] || COLUMN_HEAD[c] || c)}"><input type="checkbox" data-col="${c}"${state.columns.includes(c) ? ' checked' : ''}><span>${esc(COLUMN_LABELS[c] || COLUMN_HEAD[c] || c)}</span></label>`).join('')}
              </div>
            </div>
            <label class="export-check" title="Narrow every column to fit its content only; column titles may be shortened with an ellipsis">
              <input type="checkbox" id="exCompact"${state.compactColumns ? ' checked' : ''}>
              <span>Narrow columns to content (shorten titles)</span>
            </label>
            <label class="field"><span>Theme</span>
              <select id="exTheme">
                <option value="dark"${state.theme === 'dark' ? ' selected' : ''}>Dark</option>
                <option value="light"${state.theme === 'light' ? ' selected' : ''}>Light</option>
              </select>
            </label>
            <label class="field"><span>Colors</span>
              <select id="exColors">
                <option value="theme">Theme colors</option>
                <option value="blueprint">Blueprint (blue)</option>
                <option value="grayscale">Grayscale</option>
              </select>
            </label>
            <label class="field"><span>Image resolution</span>
              <select id="exRes">
                <option value="1">1× (screen)</option>
                <option value="1.5">1.5×</option>
                <option value="2" selected>2× (sharp)</option>
                <option value="3">3× (print)</option>
              </select>
            </label>
            <div class="inline-note export-note">The preview uses the selected zoom, date range, theme and colors. The exported file keeps the same layout at the chosen resolution.</div>
          </div>
        </div>
        <div class="modal-actions">
          <span class="spacer"></span>
          <button class="btn" type="button" data-close-modal>Cancel</button>
          <button class="btn primary" type="button" id="exExportBtn">${icon('download', 15)} <span id="exExportLabel">Export JPG…</span></button>
        </div>`;

      const previewEl = card.querySelector('#exPreview');
      const kindSel = card.querySelector('#exKind');
      const pageSel = card.querySelector('#exPageFormat');
      const zoomSel = card.querySelector('#exZoom');
      const startInp = card.querySelector('#exStart');
      const endInp = card.querySelector('#exEnd');
      const colsBox = card.querySelector('#exCols');
      const compactCb = card.querySelector('#exCompact');
      const themeSel = card.querySelector('#exTheme');
      const colorsSel = card.querySelector('#exColors');
      const resSel = card.querySelector('#exRes');
      const exportBtn = card.querySelector('#exExportBtn');
      const exportLbl = card.querySelector('#exExportLabel');

      function fillPageFormats() {
        const list = PAGE_FORMATS[state.kind];
        if (!list.some(f => f.id === state.pageFormat)) state.pageFormat = 'auto';
        pageSel.innerHTML = list.map(f => `<option value="${f.id}"${f.id === state.pageFormat ? ' selected' : ''}>${esc(f.label)}</option>`).join('');
      }

      function schedulePreview() {
        if (!document.body.contains(previewEl)) return;
        try { renderExportPreview(state, previewEl); }
        catch (err) {
          console.error(err);
          previewEl.innerHTML = '<div class="export-error">Preview failed — check the date range.</div>';
        }
      }

      fillPageFormats();

      kindSel.addEventListener('change', () => {
        state.kind = kindSel.value === 'pdf' ? 'pdf' : 'jpg';
        state.pageFormat = 'auto';
        fillPageFormats();
        exportLbl.textContent = state.kind === 'pdf' ? 'Export PDF…' : 'Export JPG…';
        schedulePreview();
      });
      pageSel.addEventListener('change', () => { state.pageFormat = pageSel.value; schedulePreview(); });
      zoomSel.addEventListener('change', () => {
        state.zoomIdx = clamp(Number(zoomSel.value) || 0, 0, ZOOM_LEVELS.length - 1);
        schedulePreview();
      });
      function onDates() {
        let s = dayFromStr(startInp.value);
        let e = dayFromStr(endInp.value);
        if (s === null) s = state.startDay;
        if (e === null) e = state.endDay;
        if (e < s) {
          if (document.activeElement === startInp) { e = s; endInp.value = strFromDay(e); }
          else { s = e; startInp.value = strFromDay(s); }
        }
        state.startDay = s;
        state.endDay = e;
        schedulePreview();
      }
      startInp.addEventListener('change', onDates);
      endInp.addEventListener('change', onDates);
      colsBox.addEventListener('change', ev => {
        const cb = ev.target.closest('input[data-col]');
        if (!cb) return;
        const col = cb.dataset.col;
        if (cb.checked) {
          if (!state.columns.includes(col)) state.columns.push(col);
          state.columns.sort((a, b) => COLUMN_ORDER.indexOf(a) - COLUMN_ORDER.indexOf(b));
        } else {
          const next = state.columns.filter(c => c !== col);
          if (!next.length) {
            cb.checked = true;
            toast('Keep at least one column in the export', 'info');
            return;
          }
          state.columns = next;
        }
        schedulePreview();
      });
      compactCb.addEventListener('change', () => { state.compactColumns = compactCb.checked; schedulePreview(); });
      themeSel.addEventListener('change', () => { state.theme = themeSel.value === 'light' ? 'light' : 'dark'; schedulePreview(); });
      colorsSel.addEventListener('change', () => { state.colorMode = colorsSel.value; schedulePreview(); });
      resSel.addEventListener('change', () => { state.resolution = Number(resSel.value) || 2; });

      exportBtn.addEventListener('click', async () => {
        exportBtn.disabled = true;
        const opts = {
          zoomIdx: state.zoomIdx,
          startDay: state.startDay,
          endDay: state.endDay,
          theme: state.theme,
          colorMode: state.colorMode,
          pageFormat: state.pageFormat,
          columns: state.columns,
          compactColumns: state.compactColumns,
          dpr: state.resolution,
        };
        let ok = false;
        try { ok = await exportGantt(state.kind, opts); }
        finally { if (document.body.contains(exportBtn)) exportBtn.disabled = false; }
        if (ok) closeModal();
      });

      schedulePreview();
    });
  }


  // ---------- row reordering (drag the grip in the ID column) ----------

  function clearRowDropMarks() {
    tableRows.querySelectorAll('.drop-before, .drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
  }

  function startRowDrag(ev, taskId) {
    if (!project) return;
    rowDrag = {
      id: taskId,
      startX: ev.clientX,
      startY: ev.clientY,
      active: false,
      targetId: null,
      before: true,
      scale: uiScale || 1,
    };
    document.addEventListener('mousemove', onRowDragMove);
    document.addEventListener('mouseup', onRowDragEnd);
  }

  function onRowDragMove(ev) {
    if (!rowDrag || !project) return;
    if (!rowDrag.active) {
      const dist = Math.hypot(ev.clientX - rowDrag.startX, ev.clientY - rowDrag.startY);
      if (dist < 4 * rowDrag.scale) return;
      rowDrag.active = true;
      closeContextMenu();
      document.body.classList.add('row-dragging');
    }
    clearRowDropMarks();
    rowDrag.targetId = null;
    const tasks = project.tasks;
    const mi = tasks.findIndex(t => t.id === rowDrag.id);
    if (mi < 0) return;
    const [, me] = subtreeRange(tasks, mi);
    const movedIds = new Set(tasks.slice(mi, me).map(t => t.id));
    const rowEls = Array.from(tableRows.querySelectorAll('.trow'));
    for (const el of rowEls) {
      const r = el.getBoundingClientRect();
      if (ev.clientY >= r.top && ev.clientY <= r.bottom) {
        if (movedIds.has(el.dataset.id)) return;
        rowDrag.targetId = el.dataset.id;
        rowDrag.before = ev.clientY < r.top + r.height / 2;
        el.classList.add(rowDrag.before ? 'drop-before' : 'drop-after');
        return;
      }
    }
  }

  function onRowDragEnd() {
    if (!rowDrag) return;
    document.removeEventListener('mousemove', onRowDragMove);
    document.removeEventListener('mouseup', onRowDragEnd);
    document.body.classList.remove('row-dragging');
    clearRowDropMarks();
    const rd = rowDrag;
    rowDrag = null;
    if (!rd.active || !rd.targetId) return;
    moveTaskBlock(rd.id, rd.targetId, rd.before);
  }

  function moveTaskBlock(movedId, targetId, before) {
    if (!project || movedId === targetId) return;
    const tasks = project.tasks;
    const mi = tasks.findIndex(t => t.id === movedId);
    const ti = tasks.findIndex(t => t.id === targetId);
    if (mi < 0 || ti < 0) return;
    const [ms, me] = subtreeRange(tasks, mi);
    const [ts, te] = subtreeRange(tasks, ti);
    if (ti >= ms && ti < me) return; // target is inside the moved subtree
    const movedRootLevel = tasks[ms].level;
    const targetLevel = tasks[ts].level;
    let insertAt = before ? ts : te;
    if (ms < insertAt) insertAt -= (me - ms);

    const remaining = tasks.slice(0, ms).concat(tasks.slice(me));
    const prevTask = insertAt > 0 ? remaining[insertAt - 1] : null;
    const maxLevel = prevTask ? prevTask.level + 1 : 0;
    const newLevel = Math.max(0, Math.min(targetLevel, maxLevel));
    const delta = newLevel - movedRootLevel;

    change(() => {
      const moved = tasks.splice(ms, me - ms);
      for (const t of moved) t.level = Math.max(0, t.level + delta);
      tasks.splice(insertAt, 0, ...moved);
      normalizeLevels(tasks);
      cleanupSummaries();
    });
    scrollToTask(movedId);
  }

  // ---------- column reorder / resize ----------

  function clearColDropMarks() {
    tableHeader.querySelectorAll('.drop-left, .drop-right').forEach(el => el.classList.remove('drop-left', 'drop-right'));
  }

  function startColDrag(ev, col) {
    if (!project) return;
    colDrag = {
      col,
      startX: ev.clientX,
      startY: ev.clientY,
      active: false,
      targetCol: null,
      before: true,
      scale: uiScale || 1,
    };
    document.addEventListener('mousemove', onColDragMove);
    document.addEventListener('mouseup', onColDragEnd);
  }

  function onColDragMove(ev) {
    if (!colDrag || !project) return;
    if (!colDrag.active) {
      const dist = Math.hypot(ev.clientX - colDrag.startX, ev.clientY - colDrag.startY);
      if (dist < 4 * colDrag.scale) return;
      colDrag.active = true;
      closeContextMenu();
      document.body.classList.add('col-ordering');
    }
    clearColDropMarks();
    colDrag.targetCol = null;
    const ths = Array.from(tableHeader.querySelectorAll('.th')).filter(el => el.dataset.col !== colDrag.col);
    for (const el of ths) {
      const r = el.getBoundingClientRect();
      if (ev.clientX < r.left + r.width / 2) {
        colDrag.targetCol = el.dataset.col;
        colDrag.before = true;
        el.classList.add('drop-left');
        return;
      }
    }
    const last = ths.length ? ths[ths.length - 1] : null;
    if (last) {
      colDrag.targetCol = last.dataset.col;
      colDrag.before = false;
      last.classList.add('drop-right');
    }
  }

  function onColDragEnd() {
    if (!colDrag) return;
    document.removeEventListener('mousemove', onColDragMove);
    document.removeEventListener('mouseup', onColDragEnd);
    document.body.classList.remove('col-ordering');
    clearColDropMarks();
    const cd = colDrag;
    colDrag = null;
    if (!cd.active || !cd.targetCol || cd.targetCol === cd.col || !project) return;
    const cols = project.ui.columns.slice();
    const from = cols.indexOf(cd.col);
    if (from < 0) return;
    cols.splice(from, 1);
    const at = cols.indexOf(cd.targetCol);
    if (at < 0) return;
    cols.splice(cd.before ? at : at + 1, 0, cd.col);
    project.ui.columns = cols;
    renderAll();
    scheduleSave();
  }

  function startColResize(ev, col) {
    if (!project) return;
    ev.preventDefault();
    const startX = ev.clientX;
    const startW = colWidth(col);
    const scale = uiScale || 1;
    let moved = false;
    const move = m => {
      const dx = (m.clientX - startX) / scale;
      if (Math.abs(dx) < 1) return;
      moved = true;
      const w = clamp(Math.round(startW + dx), COL_MIN_RESIZE[col] || 34, 900);
      if (!project.ui.colWidths) project.ui.colWidths = {};
      project.ui.colWidths[col] = w;
      applyColWidths();
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.body.classList.remove('col-resizing');
      if (moved) scheduleSave();
    };
    document.body.classList.add('col-resizing');
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }

  // ---------- welcome handlers ----------

  function createBlankProject() {
    const name = (newProjName.value || '').trim() || 'Untitled Project';
    let d = dayFromStr(newProjStart.value);
    if (d === null) d = todayDay();
    d = snapFwd(d);
    const p = {
      id: uid('p'),
      name: name.slice(0, 120),
      startDate: strFromDay(d),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: 2,
      ui: { zoom: DEFAULT_ZOOM_IDX, durationUnit: 'd', criticalPath: false, columns: [...DEFAULT_COLUMNS], colWidths: {}, showLabels: true, tableWidth: 0.54 },
      tasks: [],
    };
    openProject(p);
    toast(`Project “${p.name}” created`, 'ok');
  }

  function createSampleProject() {
    const typed = (newProjName.value || '').trim();
    const name = typed || 'Website Redesign (Sample)';
    let d = dayFromStr(newProjStart.value);
    if (d === null) d = todayDay();
    d = snapFwd(d);
    const p = makeSampleProject(name.slice(0, 120), strFromDay(d));
    openProject(p);
    toast('Sample project loaded — right-click tasks or the column header to explore', 'ok');
  }

  // ---------- event wiring ----------

  function bindEvents() {
    // ----- project name -----
    projectNameInput.addEventListener('change', () => {
      if (!project) return;
      const v = projectNameInput.value.trim() || 'Untitled Project';
      if (v === project.name) { projectNameInput.value = project.name; return; }
      change(() => { project.name = v.slice(0, 120); });
      updateTitle();
    });
    projectNameInput.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); projectNameInput.blur(); }
    });

    // ----- topbar -----
    brandHome.addEventListener('click', goHome);
    btnHome.addEventListener('click', goHome);
    btnUndo.addEventListener('click', undo);
    btnRedo.addEventListener('click', redo);
    btnSaveJson.addEventListener('click', exportProject);
    btnLoadJson.addEventListener('click', () => importFile.click());
    welcomeImportBtn.addEventListener('click', () => importFile.click());
    btnExport.addEventListener('click', () => {
      if (!project || !derived) return;
      openExportModal();
    });
    btnUiOut.addEventListener('click', () => setUiScale(uiScale - UI_SCALE_STEP));
    btnUiIn.addEventListener('click', () => setUiScale(uiScale + UI_SCALE_STEP));
    btnTheme.addEventListener('click', toggleTheme);
    welcomeTheme.addEventListener('click', toggleTheme);
    btnHelp.addEventListener('click', openHelp);

    // ----- toolbar -----
    btnAddTask.addEventListener('click', () => { if (project) addTaskBelow(selectedId, 'task'); });
    btnIndent.addEventListener('click', () => { if (project) indentTasks(selectedTaskIds()); });
    btnOutdent.addEventListener('click', () => { if (project) outdentTasks(selectedTaskIds()); });
    btnLinkPrev.addEventListener('click', () => { if (project && selectedId) linkToPrevious(selectedId); });
    btnUnlink.addEventListener('click', () => { if (project && selectedId) unlinkAll(selectedId); });
    btnDelete.addEventListener('click', () => { if (project && selectedId) deleteTask(selectedId); });
    btnCritical.addEventListener('click', () => {
      if (!project) return;
      project.ui.criticalPath = !project.ui.criticalPath;
      renderAll();
      scheduleSave();
    });
    btnLabels.addEventListener('click', () => {
      if (!project) return;
      project.ui.showLabels = project.ui.showLabels === false;
      renderAll();
      scheduleSave();
    });
    btnZoomIn.addEventListener('click', () => { if (project) setZoom(project.ui.zoom + 1); });
    btnZoomOut.addEventListener('click', () => { if (project) setZoom(project.ui.zoom - 1); });
    zoomSelect.addEventListener('change', () => {
      if (!project) return;
      const idx = ZOOM_LEVELS.findIndex(z => z.id === zoomSelect.value);
      if (idx >= 0) setZoom(idx);
    });
    btnToday.addEventListener('click', scrollToToday);
    btnColumns.addEventListener('click', () => {
      if (!project) return;
      const r = btnColumns.getBoundingClientRect();
      openColumnsMenu(r.left, r.bottom + 4);
    });
    durFormat.addEventListener('change', () => {
      if (!project) return;
      const v = durFormat.value;
      project.ui.durationUnit = (v === 'w' || v === 'm') ? v : 'd';
      renderAll();
      scheduleSave();
    });

    // ----- import -----
    importFile.addEventListener('change', async () => {
      const file = importFile.files && importFile.files[0];
      importFile.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        const p = normalizeProject(data);
        openProject(p);
        toast(`Loaded “${p.name}”`, 'ok');
      } catch (err) {
        console.error(err);
        toast('Could not load JSON: ' + ((err && err.message) ? err.message : 'invalid file'), 'err');
      }
    });

    // ----- welcome -----
    newBlankBtn.addEventListener('click', createBlankProject);
    newSampleBtn.addEventListener('click', createSampleProject);
    [newProjName, newProjStart].forEach(inp => {
      inp.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') { ev.preventDefault(); createBlankProject(); }
      });
    });
    recentList.addEventListener('click', ev => {
      const openBtn = ev.target.closest('[data-open]');
      if (openBtn) { loadProjectById(openBtn.dataset.open); return; }
      const delBtn = ev.target.closest('[data-del]');
      if (delBtn) deleteRecent(delBtn.dataset.del);
    });

    // ----- table -----
    tableHeader.addEventListener('mousedown', ev => {
      if (ev.button !== 0 || !project) return;
      const resizer = ev.target.closest('.th-resize');
      if (resizer) {
        ev.preventDefault();
        ev.stopPropagation();
        startColResize(ev, resizer.dataset.col);
        return;
      }
      const th = ev.target.closest('.th');
      if (th && th.dataset.col) {
        ev.preventDefault();
        startColDrag(ev, th.dataset.col);
      }
    });
    tableHeader.addEventListener('dblclick', ev => {
      const resizer = ev.target.closest('.th-resize');
      if (!resizer || !project) return;
      ev.preventDefault();
      ev.stopPropagation();
      autoFitColumn(resizer.dataset.col);
    });
    tableHeader.addEventListener('contextmenu', ev => {
      if (!project) return;
      ev.preventDefault();
      openColumnsMenu(ev.clientX, ev.clientY);
    });
    tableRows.addEventListener('mousedown', ev => {
      if (ev.button !== 0) return;
      const row = ev.target.closest('.trow');
      if (!row) return;
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
        ev.preventDefault();
        if (ev.shiftKey) setSelected(row.dataset.id, { range: true });
        else setSelected(row.dataset.id, { toggle: true });
        return;
      }
      setSelected(row.dataset.id);
      const grip = ev.target.closest('.row-grip');
      if (grip) {
        ev.preventDefault();
        startRowDrag(ev, row.dataset.id);
        return;
      }
      const fieldEl = ev.target.closest('[data-field]');
      const active = document.activeElement;
      const activeEditable = !!(active && active.matches && active.matches('#tableRows [data-field]'));
      if (fieldEl && activeEditable && active !== fieldEl) {
        pendingFocus = { id: row.dataset.id, field: fieldEl.dataset.field };
      }
      if (fieldEl && fieldEl.matches('input[data-field="dur"]')) {
        if (active !== fieldEl) {
          // First click selects the whole number.
          ev.preventDefault();
          try { fieldEl.focus({ preventScroll: true }); } catch (e) { fieldEl.focus(); }
          try { fieldEl.select(); } catch (e) { /* ignore */ }
        } else {
          // Second click on the focused cell clears the selection; the browser
          // then places the caret at the click position.
          try {
            if (fieldEl.selectionStart !== fieldEl.selectionEnd) fieldEl.setSelectionRange(fieldEl.value.length, fieldEl.value.length);
          } catch (e) { /* ignore */ }
        }
      }
    });
    tableRows.addEventListener('focusin', ev => {
      const row = ev.target.closest('.trow');
      if (row && !selectedIds.has(row.dataset.id)) setSelected(row.dataset.id);
    });
    tableRows.addEventListener('click', ev => {
      const caret = ev.target.closest('[data-action="toggle-collapse"]');
      if (!caret) return;
      const row = caret.closest('.trow');
      if (row) toggleCollapse(row.dataset.id);
    });
    tableRows.addEventListener('change', ev => {
      const inp = ev.target.closest('[data-field]');
      if (!inp) return;
      const row = inp.closest('.trow');
      if (!row) return;
      const t = findTask(row.dataset.id);
      if (!t) return;
      applyFieldEdit(t, inp.dataset.field, inp.value);
    });
    tableRows.addEventListener('keydown', ev => {
      if (!ev.target || !ev.target.matches || !ev.target.matches('input')) return;
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.target.blur();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        const row = ev.target.closest('.trow');
        const t = row ? findTask(row.dataset.id) : null;
        if (t) {
          const f = ev.target.dataset.field;
          const orig = f === 'name' ? t.name
            : f === 'dur' ? durationParts(t.dur, project.ui.durationUnit || 'd').num
            : f === 'start' ? t.start
            : f === 'preds' ? formatPreds(t)
            : f === 'prog' ? String(t.percent)
            : f === 'notes' ? (t.notes || '')
            : ev.target.value;
          ev.target.value = orig;
        }
        pendingFocus = null;
        ev.target.blur();
      }
    });
    tableRows.addEventListener('dblclick', ev => {
      if (ev.target.closest('input, button')) return;
      const row = ev.target.closest('.trow');
      if (row) openDetailsModal(row.dataset.id);
    });
    tableRows.addEventListener('contextmenu', ev => {
      const row = ev.target.closest('.trow');
      if (!row) return;
      ev.preventDefault();
      openTaskMenu(row.dataset.id, ev.clientX, ev.clientY);
    });

    // ----- chart -----
    chartBody.addEventListener('mousedown', ev => {
      if (ev.button !== 0 || !project || !derived) return;
      const row = ev.target.closest('.chart-row');
      if (!row) return;
      const id = row.dataset.id;
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
        ev.preventDefault();
        if (ev.shiftKey) setSelected(id, { range: true });
        else setSelected(id, { toggle: true });
        return;
      }
      setSelected(id);
      const bar = ev.target.closest('.bar, .milestone');
      if (!bar) return;
      const t = findTask(id);
      if (!t) return;
      if (derived.summaryIds.has(id)) return;
      const isMilestone = bar.classList.contains('milestone');
      const isHandle = !!ev.target.closest('.bar-handle');
      const mode = (isHandle && !isMilestone) ? 'resize' : 'move';
      startDrag(ev, t, mode);
      ev.preventDefault();
    });
    chartBody.addEventListener('contextmenu', ev => {
      const row = ev.target.closest('.chart-row');
      if (!row || !project) return;
      ev.preventDefault();
      openTaskMenu(row.dataset.id, ev.clientX, ev.clientY);
    });
    chartBody.addEventListener('dblclick', ev => {
      const row = ev.target.closest('.chart-row');
      if (row) openDetailsModal(row.dataset.id);
    });

    // ----- wheel zoom (ctrl + scroll) -----
    chartPane.addEventListener('wheel', ev => {
      if (!project || !(ev.ctrlKey || ev.metaKey)) return;
      ev.preventDefault();
      const dir = ev.deltaY < 0 ? 1 : -1;
      setZoom(project.ui.zoom + dir, { clientX: ev.clientX });
    }, { passive: false });

    // ----- scroll sync (vertical) -----
    let syncing = false;
    chartPane.addEventListener('scroll', () => {
      if (syncing) return;
      syncing = true;
      tablePane.scrollTop = chartPane.scrollTop;
      syncing = false;
    });
    tablePane.addEventListener('scroll', () => {
      if (syncing) return;
      syncing = true;
      chartPane.scrollTop = tablePane.scrollTop;
      syncing = false;
    });

    // ----- splitter -----
    splitter.addEventListener('mousedown', ev => {
      if (!project || ev.button !== 0) return;
      ev.preventDefault();
      const ws = workspace.getBoundingClientRect();
      splitter.classList.add('dragging');
      document.body.classList.add('col-resizing');
      const move = m => {
        const frac = clamp((m.clientX - ws.left) / Math.max(1, ws.width), 0.22, 0.75);
        project.ui.tableWidth = frac;
        applyTableWidth();
      };
      const up = () => {
        splitter.classList.remove('dragging');
        document.body.classList.remove('col-resizing');
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        if (project) { renderChart(); tablePane.scrollTop = chartPane.scrollTop; }
        scheduleSave();
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });

    // ----- context menu -----
    contextMenu.addEventListener('click', ev => {
      if (!menuCtx) return;
      const itemEl = ev.target.closest('.menu-item');
      if (!itemEl || itemEl.classList.contains('disabled')) return;
      const idx = Number(itemEl.dataset.menuIdx);
      const item = menuCtx.flat[idx];
      if (!item) return;
      ev.stopPropagation();
      if (item.submenu) {
        itemEl.classList.toggle('open');
        return;
      }
      const keepOpen = !!item.keepOpen;
      const ctx = menuCtx;
      if (!keepOpen) closeContextMenu();
      try { if (item.action) item.action(); }
      catch (err) { console.error(err); toast('Something went wrong', 'err'); }
      if (keepOpen && menuCtx === ctx) refreshMenu();
    });
    document.addEventListener('mousedown', ev => {
      if (menuCtx && !contextMenu.contains(ev.target)) closeContextMenu();
      const inTable = !!(ev.target && ev.target.closest && ev.target.closest('#tableRows'));
      if (!inTable) pendingFocus = null;
    }, true);
    contextMenu.addEventListener('contextmenu', ev => ev.preventDefault());

    // ----- modal -----
    modalRoot.addEventListener('click', ev => {
      if (ev.target.closest('[data-close-modal]')) closeModal();
    });

    // ----- keyboard -----
    document.addEventListener('keydown', ev => {
      const key = ev.key;
      if (key === 'Escape') {
        if (menuCtx) { closeContextMenu(); return; }
        if (isModalOpen()) { closeModal(); return; }
        return;
      }
      const mod = ev.ctrlKey || ev.metaKey;
      if (mod && key.toLowerCase() === 's') {
        ev.preventDefault();
        if (project) exportProject();
        return;
      }
      if (!project || isModalOpen()) return;
      const tgt = ev.target;
      const editing = !!(tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT' || tgt.isContentEditable));

      if (mod && key.toLowerCase() === 'z') {
        if (editing) return;
        ev.preventDefault();
        if (ev.shiftKey) redo(); else undo();
        return;
      }
      if (mod && key.toLowerCase() === 'y') {
        if (editing) return;
        ev.preventDefault();
        redo();
        return;
      }
      if (mod && (key === '=' || key === '+')) {
        ev.preventDefault();
        setZoom(project.ui.zoom + 1);
        return;
      }
      if (mod && (key === '-' || key === '_')) {
        ev.preventDefault();
        setZoom(project.ui.zoom - 1);
        return;
      }
      if (mod && key === '0') {
        ev.preventDefault();
        setZoom(DEFAULT_ZOOM_IDX);
        return;
      }
      if (editing) return;

      if (key === 'Delete' || key === 'Backspace') {
        if (selectedId) { ev.preventDefault(); deleteTask(selectedId); }
        return;
      }
      if (key === 'Insert') {
        ev.preventDefault();
        addTaskBelow(selectedId, 'task');
        return;
      }
      if (key === 'F2') {
        if (selectedId) { ev.preventDefault(); scrollToTask(selectedId); focusName(selectedId, true); }
        return;
      }
      if (key === '?') {
        ev.preventDefault();
        openHelp();
        return;
      }
      if (ev.altKey && selectedId) {
        if (key === 'ArrowRight') { ev.preventDefault(); indentTasks(selectedTaskIds()); }
        else if (key === 'ArrowLeft') { ev.preventDefault(); outdentTasks(selectedTaskIds()); }
        else if (key === 'ArrowUp') { ev.preventDefault(); moveTask(selectedId, -1); }
        else if (key === 'ArrowDown') { ev.preventDefault(); moveTask(selectedId, 1); }
      }
    });

    // ----- window -----
    let resizeRaf = 0;
    window.addEventListener('resize', () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        if (!project) return;
        applyTableWidth();
        renderChart();
        tablePane.scrollTop = chartPane.scrollTop;
      });
    });
    window.addEventListener('beforeunload', () => {
      if (project) saveProjectNow();
    });
  }

  // ---------- init ----------

  function init() {
    hydrateIcons();

    const storedTheme = store.get(STORAGE.theme);
    const prefersLight = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
    applyTheme(storedTheme === 'light' || storedTheme === 'dark' ? storedTheme : (prefersLight ? 'light' : 'dark'));

    const storedScale = parseFloat(store.get(STORAGE.uiScale));
    applyUiScale(Number.isFinite(storedScale) ? storedScale : 1);

    if (newProjStart && !newProjStart.value) newProjStart.value = strFromDay(snapFwd(todayDay()));

    bindEvents();
    renderWelcome();
    showWelcome();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
