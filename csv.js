/*
 * J-GANTT CSV / TSV parsing and export helpers (pure logic, no DOM).
 * Works in both browser (window.JGCsv) and Node (require('./csv.js')).
 */
(function (root) {
  'use strict';

  const JG = root.JGScheduler || (typeof require === 'function' ? require('./scheduler.js') : null);
  const ST = root.JGStorage || (typeof require === 'function' ? require('./storage.js') : null);
  const { DAY_MS, dayFromStr, strFromDay, normalizeLevels, wouldCreateCycle, workdaysPerWeek, normalizeCalendar } = JG;
  const { uid, COLOR_KEYS } = ST;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const pad2 = n => String(n).padStart(2, '0');

  function csvEscape(v) {
    const s = String(v == null ? '' : v);
    return /[",\n\r\t]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function parseDelimitedText(text) {
    const src = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    if (!src.trim()) return { headers: [], rows: [] };
    const firstLine = src.split(/\r?\n/)[0] || '';
    const delim = ((firstLine.match(/\t/g) || []).length >= (firstLine.match(/,/g) || []).length && firstLine.includes('\t')) ? '\t' : ',';
    const rows = [];
    let row = [], cell = '', inQuotes = false;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (inQuotes) {
        if (ch === '"') {
          if (src[i + 1] === '"') { cell += '"'; i++; }
          else inQuotes = false;
        } else cell += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delim) {
        row.push(cell); cell = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && src[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        rows.push(row); row = [];
      } else {
        cell += ch;
      }
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    const cleaned = rows.filter(r => r.some(c => String(c).trim() !== ''));
    if (!cleaned.length) return { headers: [], rows: [] };
    return { headers: cleaned[0].map(h => String(h).trim()), rows: cleaned.slice(1) };
  }

  function mapCsvHeader(h) {
    const k = String(h || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const map = {
      'name': 'name', 'description': 'name', 'task': 'name', 'task name': 'name', 'title': 'name',
      'duration': 'dur', 'dur': 'dur', 'days': 'dur',
      'start': 'start', 'start date': 'start',
      'finish': 'finish', 'finish date': 'finish', 'end': 'finish', 'end date': 'finish',
      'predecessors': 'preds', 'predecessor': 'preds', 'preds': 'preds', 'dependencies': 'preds',
      'complete': 'prog', 'percent complete': 'prog', 'complete percent': 'prog', 'progress': 'prog', 'done': 'prog', 'percent': 'prog',
      'assignee': 'assignee', 'assigned to': 'assignee', 'owner': 'assignee', 'resource': 'assignee', 'resources': 'assignee', 'person': 'assignee',
      'level': 'level', 'indent': 'level', 'outline level': 'level',
      'wbs': 'wbs', 'wbs code': 'wbs',
      'milestone': 'milestone', 'manual': 'manual', 'manually scheduled': 'manual',
      'notes': 'notes', 'note': 'notes', 'comment': 'notes',
      'actual start': 'actualStart', 'actual start date': 'actualStart', 'actualstart': 'actualStart', 'act start': 'actualStart',
      'actual finish': 'actualFinish', 'actual finish date': 'actualFinish', 'actualfinish': 'actualFinish', 'act finish': 'actualFinish',
      'color': 'color', 'bar color': 'color',
      'row': 'row', 'id': 'row', 'row no': 'row', '#': 'row',
    };
    return map[k] || null;
  }

  function parseFlexibleDate(input, dateFormat) {
    const s = String(input == null ? '' : input).trim();
    if (!s) return null;
    let d = dayFromStr(s);
    if (d !== null) return d;
    const m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/.exec(s);
    if (m) {
      const mode = dateFormat || 'locale';
      let a = +m[1], b = +m[2];
      let mm, dd;
      if (mode === 'eu') { dd = a; mm = b; }
      else if (mode === 'us') { mm = a; dd = b; }
      else if (a > 12 && b <= 12) { dd = a; mm = b; }
      else { mm = a; dd = b; }
      let yy = +m[3]; if (yy < 100) yy += 2000;
      d = dayFromStr(`${yy}-${pad2(mm)}-${pad2(dd)}`);
      if (d !== null) return d;
    }
    const parsed = Date.parse(s);
    if (!Number.isNaN(parsed)) {
      const dt = new Date(parsed);
      return Math.floor(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()) / DAY_MS);
    }
    return null;
  }

  function parseDurationString(text, defaultUnit, cal) {
    const m = /^\s*([0-9]+(?:[.,][0-9]+)?)\s*(d|day|days|w|wk|week|weeks|m|mo|month|months)?\s*$/i.exec(String(text == null ? '' : text));
    if (!m) return null;
    const val = parseFloat(m[1].replace(',', '.'));
    if (!Number.isFinite(val)) return null;
    let u = (m[2] || defaultUnit || 'd').toLowerCase()[0];
    if (u !== 'd' && u !== 'w' && u !== 'm') u = 'd';
    const wpw = workdaysPerWeek(cal);
    const factor = u === 'w' ? wpw : u === 'm' ? wpw * 4 : 1;
    return Math.round(val * factor);
  }

  function parseImportTasks(text, opts) {
    const o = opts || {};
    const parsed = parseDelimitedText(text);
    if (!parsed.headers.length || !parsed.rows.length) {
      return { error: 'Paste CSV or TSV data with a header row and at least one task row.' };
    }
    const fieldMap = parsed.headers.map(mapCsvHeader);
    if (!fieldMap.some(f => f === 'name')) {
      return { error: 'Could not find a Description / Name column in the first row.' };
    }
    const cal = normalizeCalendar(o.calendar || null);
    const dateFormat = o.dateFormat || 'locale';
    const defaultStart = o.projectStartDate || strFromDay(JG.snapFwd(JG.todayDay(), cal));
    const tasks = [];

    for (const row of parsed.rows) {
      if (!row.some(v => String(v == null ? '' : v).trim() !== '')) continue;
      const rec = {};
      for (let i = 0; i < parsed.headers.length; i++) {
        const f = fieldMap[i];
        if (f) rec[f] = row[i] == null ? '' : String(row[i]).trim();
      }
      const name = rec.name ? rec.name.slice(0, 300) : `Imported Task ${tasks.length + 1}`;
      let dur = 1;
      if (rec.dur) {
        const di = parseDurationString(rec.dur, 'd', cal);
        if (di !== null) dur = clamp(di, 0, 3650);
      }
      const milestone = /^(1|true|yes|y)$/i.test(rec.milestone || '') || dur === 0;
      if (milestone) dur = 0;
      else if (dur < 1) dur = 1;
      let level = 0;
      if (rec.level) {
        const lv = parseInt(rec.level, 10);
        if (Number.isFinite(lv)) level = clamp(lv, 0, 20);
      } else if (rec.wbs && /^\d+(\.\d+)*$/.test(rec.wbs)) {
        level = clamp(rec.wbs.split('.').length - 1, 0, 20);
      }
      const sd = parseFlexibleDate(rec.start, dateFormat);
      const start = sd !== null ? strFromDay(sd) : defaultStart;
      let pct = 0;
      if (rec.prog) {
        const pv = parseFloat(String(rec.prog).replace('%', '').replace(',', '.'));
        if (Number.isFinite(pv)) pct = clamp(Math.round(pv), 0, 100);
      }
      const asd = parseFlexibleDate(rec.actualStart, dateFormat);
      const afd = parseFlexibleDate(rec.actualFinish, dateFormat);
      const colorKey = (rec.color || '').toLowerCase();
      tasks.push({
        id: uid('t'), name, dur, level, start, finish: start,
        percent: pct, preds: [], manual: /^(1|true|yes|y)$/i.test(rec.manual || ''), milestone,
        constraint: null,
        actualStart: asd !== null ? strFromDay(asd) : null,
        actualFinish: afd !== null ? strFromDay(afd) : null,
        assignee: (rec.assignee || '').slice(0, 120),
        notes: (rec.notes || '').slice(0, 5000),
        collapsed: false,
        color: COLOR_KEYS.has(colorKey) ? colorKey : null,
        _predText: rec.preds || '',
      });
    }

    normalizeLevels(tasks);
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      const txt = String(t._predText || '').trim();
      if (txt) {
        const re = /(\d+)\s*(FS|SS|FF|SF)?\s*([+-]\s*\d+)?/gi;
        const seen = new Set();
        let m;
        while ((m = re.exec(txt))) {
          const idx = parseInt(m[1], 10) - 1;
          if (idx < 0 || idx >= tasks.length || idx === i) continue;
          const pid = tasks[idx].id;
          if (seen.has(pid)) continue;
          seen.add(pid);
          const lag = m[3] ? parseInt(m[3].replace(/\s+/g, ''), 10) : 0;
          if (wouldCreateCycle(tasks, pid, t.id)) continue;
          t.preds.push({
            id: pid,
            type: (m[2] || 'FS').toUpperCase(),
            lag: clamp(Number.isFinite(lag) ? lag : 0, -365, 365),
          });
        }
      }
      delete t._predText;
    }

    return { headers: parsed.headers, fieldMap, tasks };
  }

  const api = {
    csvEscape,
    parseDelimitedText,
    mapCsvHeader,
    parseFlexibleDate,
    parseDurationString,
    parseImportTasks,
  };

  root.JGCsv = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
