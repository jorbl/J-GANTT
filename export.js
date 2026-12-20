/*
 * J-GANTT export engine: Canvas JPG, row-aligned multi-page PDF with repeated headers,
 * vector SVG export, and live preview modal.
 */
(function (root) {
  'use strict';

  const JG = root.JGScheduler || (typeof require === 'function' ? require('./scheduler.js') : null);
  const ST = root.JGStorage || (typeof require === 'function' ? require('./storage.js') : null);
  const { DAY_MS, dayFromStr, strFromDay, todayDay, monthStart, addMonths } = JG;
  const { ZOOM_LEVELS, COLUMN_ORDER, COLUMN_LABELS, COLUMN_HEAD, COLOR_PALETTE } = ST;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function dateParts(n) {
    const d = new Date(n * DAY_MS);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), w: d.getUTCDay() };
  }
  function fmtShort(n) { const p = dateParts(n); return `${MONTHS_SHORT[p.m]} ${p.d}`; }
  function escXml(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  // ---------- dependency link geometry (obstacle-avoiding orthogonal + modern dot, shared by screen + canvas + svg) ----------

  function mergeIntervals(intervals) {
    if (!intervals.length) return [];
    intervals.sort((p, q) => p[0] - q[0]);
    const out = [intervals[0].slice()];
    for (let i = 1; i < intervals.length; i++) {
      const cur = intervals[i];
      const last = out[out.length - 1];
      if (cur[0] <= last[1]) {
        if (cur[1] > last[1]) last[1] = cur[1];
      } else {
        out.push(cur.slice());
      }
    }
    return out;
  }

  function simplifyOrthoPoints(rawPts) {
    const out = [];
    for (const pt of rawPts) {
      if (!out.length) { out.push({ x: pt.x, y: pt.y }); continue; }
      const prev = out[out.length - 1];
      if (Math.abs(pt.x - prev.x) < 0.05 && Math.abs(pt.y - prev.y) < 0.05) continue;
      if (out.length >= 2) {
        const p2 = out[out.length - 2];
        const sameX = Math.abs(p2.x - prev.x) < 0.05 && Math.abs(prev.x - pt.x) < 0.05;
        const sameY = Math.abs(p2.y - prev.y) < 0.05 && Math.abs(prev.y - pt.y) < 0.05;
        if (sameX || sameY) {
          out[out.length - 1] = { x: pt.x, y: pt.y };
          continue;
        }
      }
      out.push({ x: pt.x, y: pt.y });
    }
    return out;
  }

  function computeLabelAnchor(pts) {
    if (!pts || pts.length < 2) return { x: 0, y: 0 };
    // Prefer the longest interior horizontal gutter segment when present
    let bestH = null, bestHLen = 0;
    for (let i = 1; i < pts.length - 2; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      if (Math.abs(p0.y - p1.y) < 0.1) {
        const len = Math.abs(p1.x - p0.x);
        if (len > bestHLen) { bestHLen = len; bestH = { x: (p0.x + p1.x) / 2, y: p0.y - 4 }; }
      }
    }
    if (bestH && bestHLen >= 22) return bestH;

    // Otherwise use the midpoint along the total polyline arc length
    let total = 0;
    const lens = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      lens.push(l);
      total += l;
    }
    let acc = 0, half = total / 2;
    for (let i = 0; i < lens.length; i++) {
      if (acc + lens[i] >= half && lens[i] > 0) {
        const t = (half - acc) / lens[i];
        return {
          x: pts[i].x + (pts[i + 1].x - pts[i].x) * t,
          y: pts[i].y + (pts[i + 1].y - pts[i].y) * t - 4,
        };
      }
      acc += lens[i];
    }
    return { x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (pts[0].y + pts[pts.length - 1].y) / 2 - 4 };
  }

  function linkGeometry(a, b, type, opts) {
    const o = opts || {};
    const t = (type === 'SS' || type === 'FF' || type === 'SF') ? type : 'FS';
    const sourceStart = t === 'SS' || t === 'SF';
    const targetStart = t === 'FS' || t === 'SS';
    const dir1 = sourceStart ? -1 : 1;
    const dir2 = targetStart ? -1 : 1;

    const stub = typeof o.stub === 'number' ? o.stub : 12;
    const pad = typeof o.pad === 'number' ? o.pad : 8;
    const dotGap = typeof o.dotGap === 'number' ? o.dotGap : 3.5;
    const radius = typeof o.radius === 'number' ? o.radius : 6;
    const inferredRowH = (typeof a.row === 'number' && typeof b.row === 'number' && a.row !== b.row)
      ? Math.abs(b.y - a.y) / Math.abs(b.row - a.row)
      : 36;
    const rowH = typeof o.rowH === 'number' && o.rowH > 0 ? o.rowH : inferredRowH;

    const x1 = sourceStart ? a.left : a.right;
    const y1 = a.y;
    const edgeX2 = targetStart ? b.left : b.right;
    const y2 = b.y;
    const dotX = edgeX2 + dir2 * dotGap;
    const dotY = y2;

    const exitX = x1 + dir1 * stub;
    const entryX = edgeX2 + dir2 * stub;

    // Collect horizontal intervals of all intermediate bars strictly between y1 and y2
    const yMin = Math.min(y1, y2);
    const yMax = Math.max(y1, y2);
    const rawBlocked = [];
    if (o.obstacles && yMax - yMin > 2) {
      const iter = typeof o.obstacles.values === 'function' ? o.obstacles.values() : o.obstacles;
      for (const bar of iter) {
        if (!bar || bar === a || bar === b) continue;
        if (bar.y > yMin + 1 && bar.y < yMax - 1) {
          const bl = Math.min(bar.left, bar.right) - pad;
          const br = Math.max(bar.left, bar.right) + pad;
          rawBlocked.push([bl, br]);
        }
      }
    }
    const blocked = mergeIntervals(rawBlocked);

    const isBlocked = x => {
      for (let i = 0; i < blocked.length; i++) {
        if (x > blocked[i][0] + 0.01 && x < blocked[i][1] - 0.01) return true;
      }
      return false;
    };

    const nearestClearInRange = (targetX, lo, hi) => {
      if (lo > hi) return null;
      const t0 = clamp(targetX, lo, hi);
      if (!isBlocked(t0)) return t0;
      let best = null, bestDist = Infinity;
      const tryX = x => {
        if (!Number.isFinite(x) || x < lo - 0.01 || x > hi + 0.01) return;
        const cx = clamp(x, lo, hi);
        if (isBlocked(cx)) return;
        const d = Math.abs(cx - targetX);
        if (d < bestDist) { bestDist = d; best = cx; }
      };
      for (let i = 0; i < blocked.length; i++) {
        tryX(blocked[i][0]);
        tryX(blocked[i][1]);
      }
      if (Number.isFinite(lo)) tryX(lo);
      if (Number.isFinite(hi)) tryX(hi);
      return best;
    };

    const bestDetourX = () => {
      let best = null, bestCost = Infinity;
      const tryX = x => {
        if (!Number.isFinite(x) || isBlocked(x)) return;
        const cost = Math.abs(x - exitX) + Math.abs(x - entryX) + Math.abs(x - entryX) * 0.001;
        if (cost < bestCost) { bestCost = cost; best = x; }
      };
      tryX(entryX);
      tryX(exitX);
      for (let i = 0; i < blocked.length; i++) {
        tryX(blocked[i][0]);
        tryX(blocked[i][1]);
      }
      return best !== null ? best : entryX;
    };

    let rawPts;
    if (Math.abs(y2 - y1) < 1) {
      const gy = y1 - rowH / 2;
      rawPts = [
        { x: x1, y: y1 },
        { x: exitX, y: y1 },
        { x: exitX, y: gy },
        { x: entryX, y: gy },
        { x: entryX, y: y2 },
        { x: dotX, y: dotY },
      ];
    } else {
      const dy = y2 > y1 ? 1 : -1;
      const halfRow = Math.min(rowH / 2, Math.abs(y2 - y1) / 2);
      const gutter1 = y1 + dy * halfRow;
      const gutter2 = y2 - dy * halfRow;

      // Route 1: Direct 3-segment Z-route when a single vertical channel clears both bars & intermediate bars
      let directVx = null;
      if (dir1 === 1 && dir2 === -1 && exitX <= entryX) {
        directVx = nearestClearInRange(exitX, exitX, entryX);
      } else if (dir1 === -1 && dir2 === 1 && entryX <= exitX) {
        directVx = nearestClearInRange(entryX, entryX, exitX);
      } else if (dir1 === -1 && dir2 === -1) {
        const hi = Math.min(exitX, entryX);
        directVx = nearestClearInRange(hi, -Infinity, hi);
      } else if (dir1 === 1 && dir2 === 1) {
        const lo = Math.max(exitX, entryX);
        directVx = nearestClearInRange(lo, lo, Infinity);
      }

      if (directVx !== null) {
        rawPts = [
          { x: x1, y: y1 },
          { x: directVx, y: y1 },
          { x: directVx, y: y2 },
          { x: dotX, y: dotY },
        ];
      } else if (Math.abs(gutter2 - gutter1) < 1) {
        // Adjacent rows: single gutter between row a and row b (guaranteed bar-free)
        rawPts = [
          { x: x1, y: y1 },
          { x: exitX, y: y1 },
          { x: exitX, y: gutter1 },
          { x: entryX, y: gutter1 },
          { x: entryX, y: y2 },
          { x: dotX, y: dotY },
        ];
      } else {
        // Non-adjacent rows with obstacle-avoiding vertical channel vx
        const vx = bestDetourX();
        const skipTop = (dir1 > 0 && vx >= exitX - 0.01) || (dir1 < 0 && vx <= exitX + 0.01);
        const skipBot = (dir2 < 0 && vx <= entryX + 0.01) || (dir2 > 0 && vx >= entryX - 0.01);
        rawPts = [{ x: x1, y: y1 }];
        if (skipTop) {
          rawPts.push({ x: vx, y: y1 });
        } else {
          rawPts.push({ x: exitX, y: y1 });
          rawPts.push({ x: exitX, y: gutter1 });
          rawPts.push({ x: vx, y: gutter1 });
        }
        if (skipBot) {
          rawPts.push({ x: vx, y: y2 });
        } else {
          rawPts.push({ x: vx, y: gutter2 });
          rawPts.push({ x: entryX, y: gutter2 });
          rawPts.push({ x: entryX, y: y2 });
        }
        rawPts.push({ x: dotX, y: dotY });
      }
    }

    const points = simplifyOrthoPoints(rawPts);
    const label = computeLabelAnchor(points);
    return {
      x1, y1,
      x2: dotX, y2: dotY,
      dotX, dotY,
      edgeX2,
      targetStart,
      radius,
      points,
      labelX: label.x,
      labelY: label.y,
    };
  }

  function linkPathD(geo) {
    const pts = geo && geo.points;
    if (!pts || pts.length < 2) return '';
    const cornerR = typeof geo.radius === 'number' ? geo.radius : 6;
    const parts = [`M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`];
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1], cur = pts[i], next = pts[i + 1];
      const dx1 = cur.x - prev.x, dy1 = cur.y - prev.y;
      const dx2 = next.x - cur.x, dy2 = next.y - cur.y;
      const len1 = Math.hypot(dx1, dy1), len2 = Math.hypot(dx2, dy2);
      const r = Math.min(cornerR, len1 / 2, len2 / 2);
      if (r <= 0.1) {
        parts.push(`L ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}`);
        continue;
      }
      const ax = cur.x - (dx1 / len1) * r, ay = cur.y - (dy1 / len1) * r;
      const bx = cur.x + (dx2 / len2) * r, by = cur.y + (dy2 / len2) * r;
      parts.push(`L ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${cur.x.toFixed(1)} ${cur.y.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`);
    }
    const last = pts[pts.length - 1];
    parts.push(`L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`);
    return parts.join(' ');
  }

  function traceLinkPath(ctx, geo) {
    const pts = geo && geo.points;
    if (!pts || pts.length < 2) return;
    const cornerR = typeof geo.radius === 'number' ? geo.radius : 6;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1], cur = pts[i], next = pts[i + 1];
      const dx1 = cur.x - prev.x, dy1 = cur.y - prev.y;
      const dx2 = next.x - cur.x, dy2 = next.y - cur.y;
      const len1 = Math.hypot(dx1, dy1), len2 = Math.hypot(dx2, dy2);
      const r = Math.min(cornerR, len1 / 2, len2 / 2);
      if (r <= 0.1) {
        ctx.lineTo(cur.x, cur.y);
        continue;
      }
      const ax = cur.x - (dx1 / len1) * r, ay = cur.y - (dy1 / len1) * r;
      const bx = cur.x + (dx2 / len2) * r, by = cur.y + (dy2 / len2) * r;
      ctx.lineTo(ax, ay);
      ctx.quadraticCurveTo(cur.x, cur.y, bx, by);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
  }

  // ---------- color & drawing utilities ----------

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

    const docRoot = document.documentElement;
    const prev = docRoot.dataset.theme;
    const switched = prev !== theme;
    if (switched) docRoot.dataset.theme = theme;
    let C;
    try {
      C = {
        theme,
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
        holiday: theme === 'dark' ? 'rgba(251, 113, 133, 0.14)' : 'rgba(225, 29, 72, 0.10)',
        overdueBg: theme === 'dark' ? 'rgba(251, 113, 133, 0.08)' : 'rgba(225, 29, 72, 0.06)',
        groupBg: theme === 'dark' ? 'rgba(124, 140, 255, 0.10)' : 'rgba(99, 102, 241, 0.08)',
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
      if (switched) docRoot.dataset.theme = prev;
    }

    if (mode === 'blueprint') {
      Object.assign(C, {
        barBase: 'rgba(37, 99, 235, 0.30)', barBorder: '#60a5fa',
        barFill1: '#2563eb', barFill2: '#38bdf8',
        doneBase: 'rgba(14, 165, 233, 0.30)', doneBorder: '#38bdf8',
        doneFill1: '#0284c7', doneFill2: '#7dd3fc',
        summary: '#60a5fa', link: '#7dabf8',
        accent: '#38bdf8', accent2: '#60a5fa', accent3: '#93c5fd',
        glow: 'rgba(59, 130, 246, 0.3)',
      });
    } else if (mode === 'grayscale') {
      if (theme === 'dark') {
        Object.assign(C, {
          barBase: 'rgba(156, 163, 175, 0.28)', barBorder: '#cbd5e1',
          barFill1: '#94a3b8', barFill2: '#e2e8f0',
          doneBase: 'rgba(203, 213, 225, 0.30)', doneBorder: '#e2e8f0',
          doneFill1: '#cbd5e1', doneFill2: '#f8fafc',
          critBase: 'rgba(243, 244, 246, 0.22)', critBorder: '#f3f4f6',
          critFill1: '#e5e7eb', critFill2: '#f9fafb',
          summary: '#cbd5e1', link: '#9ca3af',
          accent: '#e5e7eb', accent2: '#cbd5e1', accent3: '#f3f4f6',
          crit: '#f3f4f6', critGlow: 'rgba(243, 244, 246, 0.25)',
          glow: 'rgba(203, 213, 225, 0.25)',
          holiday: 'rgba(229, 231, 235, 0.14)', overdueBg: 'rgba(229, 231, 235, 0.08)',
        });
      } else {
        Object.assign(C, {
          barBase: 'rgba(75, 85, 99, 0.22)', barBorder: '#4b5563',
          barFill1: '#6b7280', barFill2: '#9ca3af',
          doneBase: 'rgba(55, 65, 81, 0.22)', doneBorder: '#374151',
          doneFill1: '#4b5563', doneFill2: '#6b7280',
          critBase: 'rgba(17, 24, 39, 0.20)', critBorder: '#111827',
          critFill1: '#111827', critFill2: '#374151',
          summary: '#4b5563', link: '#6b7280',
          accent: '#374151', accent2: '#6b7280', accent3: '#111827',
          crit: '#111827', critGlow: 'rgba(17, 24, 39, 0.2)',
          glow: 'rgba(75, 85, 99, 0.2)',
          holiday: 'rgba(55, 65, 81, 0.14)', overdueBg: 'rgba(55, 65, 81, 0.08)',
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
    svg: [
      { id: 'auto', label: 'Auto — content size' },
    ],
  };

  function pageFormatDef(kind, id) {
    const list = PAGE_FORMATS[kind === 'pdf' ? 'pdf' : kind === 'svg' ? 'svg' : 'jpg'];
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

  function buildPdfMultiPage(pages, pageW, pageH, bgColor) {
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
    const n = pages.length;
    const pageObj = i => 3 + i * 3;
    const imgObj = i => 4 + i * 3;
    const contentObj = i => 5 + i * 3;
    const totalObjs = 2 + n * 3;
    push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34, 0x0A, 0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    beginObj(1); push('<< /Type /Catalog /Pages 2 0 R >>\n'); endObj();
    beginObj(2);
    push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${n} >>\n`);
    endObj();
    for (let i = 0; i < n; i++) {
      const pg = pages[i];
      beginObj(pageObj(i));
      push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(pageW)} ${fmt(pageH)}] /Resources << /XObject << /Im0 ${imgObj(i)} 0 R >> >> /Contents ${contentObj(i)} 0 R >>\n`);
      endObj();
      beginObj(imgObj(i));
      push(`<< /Type /XObject /Subtype /Image /Width ${pg.imgW} /Height ${pg.imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpegBytes.length} >>\nstream\n`);
      push(pg.jpegBytes);
      push('\nendstream\n');
      endObj();
      const content = `q ${fmt(rgb[0])} ${fmt(rgb[1])} ${fmt(rgb[2])} rg 0 0 ${fmt(pageW)} ${fmt(pageH)} re f Q\n` +
        `q ${fmt(pg.drawW)} 0 0 ${fmt(pg.drawH)} ${fmt(pg.offX)} ${fmt(pg.offY)} cm /Im0 Do Q\n`;
      beginObj(contentObj(i));
      const cb = enc.encode(content);
      push(`<< /Length ${cb.length} >>\nstream\n`);
      push(cb);
      push('endstream\n');
      endObj();
    }
    const xref = length;
    push(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
    for (let i = 1; i <= totalObjs; i++) push(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(length);
    let pos = 0;
    for (const part of parts) { out.set(part, pos); pos += part.length; }
    return out;
  }

  // ---------- shared layout calculator (used by Canvas, Multi-page PDF, and SVG) ----------

  function computeExportLayout(host, opts) {
    const project = host.project;
    const derived = host.derived;
    const o = opts || {};
    let zoomIdx = Number.isInteger(o.zoomIdx) ? o.zoomIdx : project.ui.zoom;
    zoomIdx = clamp(zoomIdx, 0, ZOOM_LEVELS.length - 1);
    const z = ZOOM_LEVELS[zoomIdx];
    const zScale = z.scale;
    const themeName = o.theme === 'light' ? 'light' : o.theme === 'dark' ? 'dark' : host.currentTheme();
    const colorMode = (o.colorMode === 'blueprint' || o.colorMode === 'grayscale') ? o.colorMode : 'theme';
    const C = getCanvasColors(themeName, colorMode);
    const allRows = host.displayRows();
    const vtasks = allRows.filter(r => r.type === 'task').map(r => r.task);
    const cols = (() => {
      const src = Array.isArray(o.columns) ? o.columns : project.ui.columns;
      let list = src.filter(c => COLUMN_ORDER.includes(c));
      if (!list.length) list = project.ui.columns.filter(c => COLUMN_ORDER.includes(c));
      if (!list.length) list = ['name'];
      return list;
    })();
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
      rangeStart = host.startOfWeekMonday(taskMin - padD);
      rangeEnd = host.startOfWeekMonday(taskMax + padD) + 6;
    }
    const totalDays = rangeEnd - rangeStart + 1;

    const rowH = 32, hdrH = 46, tierH = 23;
    const outer = 22, titleH = 44, footerH = 26, gap = 14;

    const rowNoMap = new Map(project.tasks.map((t, i) => [t.id, i + 1]));
    const wbsMap = derived.wbs || JG.computeWbsCodes(project.tasks);
    const measure = (text, font) => host.textWidth(String(text == null ? '' : text), font);

    const contentNeed = {};
    for (const c of cols) {
      let need = 0;
      switch (c) {
        case 'id':
          for (const t of vtasks) need = Math.max(need, measure(rowNoMap.get(t.id), `500 11.5px ${fontFam}`) + 18);
          break;
        case 'wbs':
          for (const t of vtasks) need = Math.max(need, measure(wbsMap.get(t.id) || '', `500 11.5px ${fontFam}`) + 18);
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
            if (host.isTaskOverdue(t, isSum)) marks++;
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
          for (const t of vtasks) need = Math.max(need, measure(host.formatDuration(t.dur, durUnit), `500 11.5px ${fontFam}`) + 18);
          break;
        case 'start':
          for (const t of vtasks) need = Math.max(need, measure(host.fmtDateStr(t.start), `500 11.5px ${fontFam}`) + 18);
          break;
        case 'finish':
          for (const t of vtasks) need = Math.max(need, measure(host.fmtDateStr(t.finish), `500 11.5px ${fontFam}`) + 18);
          break;
        case 'preds':
          for (const t of vtasks) {
            const isSum = derived.summaryIds.has(t.id);
            need = Math.max(need, measure(isSum ? '—' : (host.formatPreds(t, rowNoMap) || '—'), `500 11.5px ${fontFam}`) + 18);
          }
          break;
        case 'prog':
          for (const t of vtasks) need = Math.max(need, measure(`${t.percent}%`, `500 11.5px ${fontFam}`) + 18);
          break;
        case 'assignee':
          for (const t of vtasks) need = Math.max(need, measure(t.assignee || '—', `500 11.5px ${fontFam}`) + 18);
          break;
        case 'actualStart':
          for (const t of vtasks) need = Math.max(need, measure(t.actualStart ? host.fmtDateStr(t.actualStart) : '—', `500 11.5px ${fontFam}`) + 18);
          break;
        case 'actualFinish':
          for (const t of vtasks) need = Math.max(need, measure(t.actualFinish ? host.fmtDateStr(t.actualFinish) : '—', `500 11.5px ${fontFam}`) + 18);
          break;
        case 'remaining':
          for (const t of vtasks) need = Math.max(need, measure(host.formatDuration(host.remainingDuration(t), durUnit), `500 11.5px ${fontFam}`) + 18);
          break;
        case 'blStart':
          for (const t of vtasks) { const b = host.taskBaseline(t); need = Math.max(need, measure(b && b.start ? host.fmtDateStr(b.start) : '—', `500 11.5px ${fontFam}`) + 18); }
          break;
        case 'blFinish':
          for (const t of vtasks) { const b = host.taskBaseline(t); need = Math.max(need, measure(b && b.finish ? host.fmtDateStr(b.finish) : '—', `500 11.5px ${fontFam}`) + 18); }
          break;
        case 'blDur':
          for (const t of vtasks) { const b = host.taskBaseline(t); need = Math.max(need, measure(b && b.dur != null ? host.formatDuration(b.dur, durUnit) : '—', `500 11.5px ${fontFam}`) + 18); }
          break;
        case 'varStart':
          for (const t of vtasks) need = Math.max(need, measure(host.fmtSignedDays(host.varianceInfo(t).start), `500 11.5px ${fontFam}`) + 18);
          break;
        case 'varFinish':
          for (const t of vtasks) need = Math.max(need, measure(host.fmtSignedDays(host.varianceInfo(t).finish), `500 11.5px ${fontFam}`) + 18);
          break;
        case 'varDur':
          for (const t of vtasks) need = Math.max(need, measure(host.fmtSignedDays(host.varianceInfo(t).dur), `500 11.5px ${fontFam}`) + 18);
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
      expColW[c] = compactColumns ? contentW : Math.max(contentW, headerNeed, host.colWidth(c));
    }

    let labelPad = 0;
    if (vtasks.length) {
      let maxLabelW = 0;
      for (const t of vtasks) {
        const isSum = derived.summaryIds.has(t.id);
        maxLabelW = Math.max(maxLabelW, host.textWidth(t.name, `${isSum ? '700' : '500'} 11.5px ${fontFam}`));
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
    const calEnd = rangeEnd + Math.max(1, Math.ceil(labelPad / Math.max(px, 0.001)) + 1);

    const slice = o.rowSlice;
    const rowsList = slice ? allRows.slice(slice.start, slice.end) : allRows;
    const chromeH = outer + titleH + hdrH + footerH + outer;
    const cssH = chromeH + rowsList.length * rowH;

    return {
      project, derived, z, zScale, themeName, colorMode, C, allRows, rowsList, vtasks,
      cols, expColW, colX, tableW, px, tlW, cssW, cssH, chromeH,
      rowH, hdrH, tierH, outer, titleH, footerH, gap,
      rangeStart, rangeEnd, calEnd, taskMin, taskMax, today, durUnit, fontFam, cpOn,
      rowNoMap, wbsMap, slice,
    };
  }

  // ---------- Canvas renderer ----------

  function renderGanttCanvas(host, opts) {
    const o = opts || {};
    const L = computeExportLayout(host, o);
    const {
      project, derived, zScale, themeName, colorMode, C, rowsList, vtasks,
      cols, expColW, colX, tableW, px, tlW, cssW, cssH,
      rowH, hdrH, tierH, outer, titleH, gap,
      rangeStart, rangeEnd, calEnd, taskMin, taskMax, today, durUnit, fontFam, cpOn,
      rowNoMap, wbsMap, slice,
    } = L;
    const rows = rowsList.length;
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

    const nameX = lx + ls + 12;
    ctx.font = `700 9.5px ${fontFam}`;
    const brandText = 'J-GANTT';
    const brandW = ctx.measureText(brandText).width;
    const subReserve = 175;
    const availName = Math.max(60, cssW - nameX - outer - subReserve - brandW - 24);
    ctx.font = `800 22px ${fontFam}`;
    ctx.fillStyle = C.text;
    const displayName = clipText(ctx, project.name, availName);
    ctx.fillText(displayName, nameX, ly + ls / 2 - 1);
    const nameW = ctx.measureText(displayName).width;

    const tg = ctx.createLinearGradient(nameX + nameW + 10, 0, nameX + nameW + 10 + brandW, 0);
    if (colorMode === 'grayscale') {
      tg.addColorStop(0, C.accent2); tg.addColorStop(0.55, C.accent); tg.addColorStop(1, C.accent3);
    } else if (colorMode === 'blueprint') {
      tg.addColorStop(0, '#38bdf8'); tg.addColorStop(0.6, '#60a5fa'); tg.addColorStop(1, '#2563eb');
    } else {
      tg.addColorStop(0, '#22d3ee'); tg.addColorStop(0.55, '#a78bfa'); tg.addColorStop(1, '#f472b6');
    }
    ctx.font = `700 9.5px ${fontFam}`;
    ctx.fillStyle = tg;
    ctx.fillText(brandText, nameX + nameW + 10, ly + ls / 2 + 8);

    ctx.font = `11px ${fontFam}`;
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'right';
    ctx.fillText('Gantt chart · ' + host.fmtDay(today), cssW - outer, ly + ls / 2 + 1);
    ctx.textAlign = 'left';

    // header + body backgrounds
    ctx.fillStyle = C.panel2;
    ctx.fillRect(tableX, headerY, tableW, hdrH);
    ctx.fillRect(chartX, headerY, tlW, hdrH);
    ctx.fillStyle = C.panel;
    ctx.fillRect(tableX, rowsY, tableW, rows * rowH);
    ctx.fillStyle = C.chartBg;
    ctx.fillRect(chartX, rowsY, tlW, rows * rowH);

    // weekend + distinct holiday stripes through label margin
    const holidaySet = new Set((project.calendar && project.calendar.holidays) || []);
    ctx.save();
    ctx.beginPath(); ctx.rect(chartX, rowsY, tlW, rows * rowH); ctx.clip();
    for (let d = rangeStart; d <= calEnd; d++) {
      const x1 = chartX + (d - rangeStart) * px;
      if (x1 >= chartX + tlW) break;
      if (!host.isWorkdayDay(d)) {
        ctx.fillStyle = holidaySet.has(strFromDay(d)) ? C.holiday : C.weekend;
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
      for (let d = host.startOfWeekMonday(rangeStart); d <= calEnd; d += 7) tlCell(d, d + 7, fmtShort(d), false, false);
    } else if (zScale === 'days') {
      monthCells(true, 'month-year');
      for (let d = rangeStart; d <= calEnd; d++) {
        const p = dateParts(d);
        const label = px >= 34 ? `${WDAYS[p.w]} ${p.d}` : String(p.d);
        tlCell(d, d + 1, label, false, true);
      }
    } else {
      const hrLabels = host.hoursTickLabels();
      for (let d = rangeStart; d <= calEnd; d++) {
        const p = dateParts(d);
        tlCell(d, d + 1, `${WDAYS[p.w]}, ${MONTHS_SHORT[p.m]} ${p.d}`, true, false);
        for (let k = 0; k < 4; k++) tlCell(d + k / 4, d + (k + 1) / 4, hrLabels[k], false, true);
      }
    }
    ctx.restore();

    // chart positions for visible rows on this page
    const pos = new Map();
    for (let r = 0; r < rowsList.length; r++) {
      const item = rowsList[r];
      if (item.type !== 'task') continue;
      const t = item.task;
      const isSum = derived.summaryIds.has(t.id);
      const isMs = !isSum && (t.milestone || t.dur === 0);
      const sd = dayFromStr(t.start), fd = dayFromStr(t.finish);
      const sDay = sd === null ? taskMin : sd;
      const fDay = fd === null ? sDay : fd;
      const bx1 = chartX + (sDay - rangeStart) * px;
      const bx2 = chartX + (fDay - rangeStart + 1) * px;
      const cy = rowsY + r * rowH + rowH / 2;
      if (isSum) pos.set(t.id, { row: r, y: cy, left: bx1, right: bx2 });
      else if (isMs) {
        const cx = bx1 + px / 2;
        pos.set(t.id, { row: r, y: cy, left: cx - 8.5, right: cx + 8.5 });
      } else pos.set(t.id, { row: r, y: cy, left: bx1, right: bx2 });
    }

    // dependency links + lag labels
    ctx.save();
    ctx.beginPath(); ctx.rect(chartX, rowsY, tlW, rows * rowH); ctx.clip();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const linkOpts = { rowH, obstacles: pos };
    for (const item of rowsList) {
      if (item.type !== 'task') continue;
      const t = item.task;
      for (const p of (t.preds || [])) {
        const a = pos.get(p.id), b = pos.get(t.id);
        if (!a || !b) continue;
        const geo = linkGeometry(a, b, p.type, linkOpts);
        const critLink = cpOn && !!(derived.info.get(p.id) || {}).critical && !!(derived.info.get(t.id) || {}).critical;
        const linkColor = critLink ? C.crit : C.link;
        ctx.globalAlpha = (cpOn && !critLink) ? 0.32 : 0.9;
        ctx.strokeStyle = linkColor;
        ctx.lineWidth = critLink ? 1.65 : 1.35;
        traceLinkPath(ctx, geo);
        ctx.stroke();

        // modern dot termination (halo + crisp dot)
        const dotR = critLink ? 3.5 : 3.2;
        ctx.beginPath();
        ctx.arc(geo.dotX, geo.dotY, dotR + 1.2, 0, Math.PI * 2);
        ctx.fillStyle = C.chartBg;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(geo.dotX, geo.dotY, dotR, 0, Math.PI * 2);
        ctx.fillStyle = linkColor;
        ctx.fill();

        // lag label parity
        const lagLabel = (p.type !== 'FS' || p.lag) ? `${p.type}${p.lag ? (p.lag > 0 ? '+' : '') + p.lag : ''}` : '';
        if (lagLabel) {
          const mx = geo.labelX;
          const my = geo.labelY;
          ctx.save();
          ctx.font = `700 8.5px ${fontFam}`;
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = C.chartBg;
          ctx.strokeText(lagLabel, mx, my);
          ctx.fillStyle = critLink ? C.crit : C.muted;
          ctx.fillText(lagLabel, mx, my);
          ctx.restore();
        }
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // rows, group headers, table text, bars, baselines (for all types!), labels
    for (let r = 0; r < rowsList.length; r++) {
      const item = rowsList[r];
      const rowTop = rowsY + r * rowH;
      const cy = rowTop + rowH / 2;

      if (item.type === 'group') {
        ctx.fillStyle = C.groupBg;
        ctx.fillRect(tableX, rowTop, tableW, rowH);
        ctx.fillRect(chartX, rowTop, tlW, rowH);
        ctx.save();
        ctx.beginPath(); ctx.rect(tableX + 6, rowTop, Math.max(0, tableW - 12), rowH); ctx.clip();
        ctx.font = `700 10.5px ${fontFam}`;
        ctx.fillStyle = C.accent;
        ctx.textAlign = 'left';
        const gLabel = `${String(item.label || '').toUpperCase()} (${item.count} task${item.count === 1 ? '' : 's'})`;
        ctx.fillText(clipText(ctx, gLabel, Math.max(0, tableW - 16)), tableX + 10, cy + 0.5);
        ctx.restore();
        continue;
      }

      const t = item.task;
      const info = derived.info.get(t.id) || {};
      const isSum = derived.summaryIds.has(t.id);
      const isMs = !isSum && (t.milestone || t.dur === 0);
      const crit = cpOn && !!info.critical;
      const overdue = host.isTaskOverdue(t, isSum);
      const pct = clamp(t.percent || 0, 0, 100);
      const rowNo = rowNoMap.get(t.id) || 0;

      if (isSum) {
        ctx.fillStyle = C.panel2;
        ctx.fillRect(tableX, rowTop, tableW, rowH);
      } else if (overdue) {
        ctx.fillStyle = C.overdueBg;
        ctx.fillRect(tableX, rowTop, tableW, rowH);
        ctx.fillRect(chartX, rowTop, tlW, rowH);
        ctx.fillStyle = C.crit;
        ctx.fillRect(tableX, rowTop, 2.5, rowH);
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
          case 'wbs': drawCell(wbsMap.get(t.id) || '', 'wbs', C.muted); break;
          case 'ind': {
            const x = tableX + colX.ind + 6, w = expColW.ind;
            ctx.save();
            ctx.beginPath(); ctx.rect(x, rowTop, Math.max(0, w - 4), rowH); ctx.clip();
            ctx.font = `10px ${fontFam}`;
            ctx.textAlign = 'left';
            const marks = [];
            if (overdue) marks.push({ ch: '!', color: C.crit });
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
            ctx.fillStyle = overdue ? C.crit : C.text;
            ctx.fillText(clipText(ctx, t.name, Math.max(0, w - indent - 10)), x + indent, cy + 0.5);
            ctx.restore();
            break;
          }
          case 'dur': drawCell(host.formatDuration(t.dur, durUnit), 'dur', C.text2, 'right'); break;
          case 'start': drawCell(host.fmtDateStr(t.start), 'start', C.text2); break;
          case 'finish': drawCell(host.fmtDateStr(t.finish), 'finish', C.text2); break;
          case 'preds': drawCell(isSum ? '—' : (host.formatPreds(t, rowNoMap) || '—'), 'preds', C.text2); break;
          case 'prog': drawCell(`${t.percent}%`, 'prog', C.text2, 'right'); break;
          case 'assignee': drawCell(t.assignee || '—', 'assignee', t.assignee ? C.text2 : C.muted); break;
          case 'actualStart': drawCell(t.actualStart ? host.fmtDateStr(t.actualStart) : '—', 'actualStart', C.text2); break;
          case 'actualFinish': drawCell(t.actualFinish ? host.fmtDateStr(t.actualFinish) : '—', 'actualFinish', C.text2); break;
          case 'remaining': drawCell(host.formatDuration(host.remainingDuration(t), durUnit), 'remaining', C.text2, 'right'); break;
          case 'blStart': { const b = host.taskBaseline(t); drawCell(b && b.start ? host.fmtDateStr(b.start) : '—', 'blStart', C.text2); break; }
          case 'blFinish': { const b = host.taskBaseline(t); drawCell(b && b.finish ? host.fmtDateStr(b.finish) : '—', 'blFinish', C.text2); break; }
          case 'blDur': { const b = host.taskBaseline(t); drawCell(b && b.dur != null ? host.formatDuration(b.dur, durUnit) : '—', 'blDur', C.text2, 'right'); break; }
          case 'varStart': { const v = host.varianceInfo(t).start; drawCell(host.fmtSignedDays(v), 'varStart', v > 0 ? C.crit : v < 0 ? C.ok : C.text2, 'right'); break; }
          case 'varFinish': { const v = host.varianceInfo(t).finish; drawCell(host.fmtSignedDays(v), 'varFinish', v > 0 ? C.crit : v < 0 ? C.ok : C.text2, 'right'); break; }
          case 'varDur': { const v = host.varianceInfo(t).dur; drawCell(host.fmtSignedDays(v), 'varDur', v > 0 ? C.crit : v < 0 ? C.ok : C.text2, 'right', v !== 0 && v !== null && v !== undefined); break; }
          case 'slack': drawCell(info.float != null ? `${info.float} d` : '—', 'slack', info.critical ? C.crit : C.text2); break;
          case 'notes': drawCell((t.notes || '').replace(/\s+/g, ' '), 'notes', C.text2); break;
          default: break;
        }
      }

      // bars
      const pal = (colorMode === 'theme' && t.color) ? COLOR_PALETTE.find(cp => cp.key === t.color) : null;
      const sd = dayFromStr(t.start), fd = dayFromStr(t.finish);
      const sDay = sd === null ? taskMin : sd;
      const fDay = fd === null ? sDay : fd;
      const inRange = !(fDay < rangeStart || sDay > rangeEnd);

      ctx.save();
      ctx.beginPath(); ctx.rect(chartX, rowsY, tlW, rows * rowH); ctx.clip();

      if (inRange) {
        const bx1 = chartX + (sDay - rangeStart) * px;
        const bx2 = chartX + (fDay - rangeStart + 1) * px;
        let labelX = bx2 + 8;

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

        // Bar labels (always shown in export)
        ctx.font = `${isSum ? '700' : '500'} 11.5px ${fontFam}`;
        ctx.fillStyle = overdue ? C.crit : isSum ? C.text2 : C.muted;
        ctx.textAlign = 'left';
        ctx.fillText(clipText(ctx, t.name, Math.max(0, chartX + tlW - labelX - 6)), labelX, cy + 0.5);
      }

      // Baseline bar — drawn for ALL task types (regular, milestone, summary) matching live chart!
      if (project.ui.showBaseline !== false && project.baseline) {
        const bl = host.taskBaseline(t);
        if (bl && bl.start && bl.finish) {
          const bs = dayFromStr(bl.start), bf = dayFromStr(bl.finish);
          if (bs !== null && bf !== null && !(bf < rangeStart || bs > rangeEnd)) {
            const blx1 = chartX + (bs - rangeStart) * px;
            const blx2 = chartX + (bf - rangeStart + 1) * px;
            const bw = Math.max(blx2 - blx1, 3);
            ctx.save();
            ctx.globalAlpha = 0.55;
            ctx.fillStyle = C.muted;
            canvasRoundRect(ctx, blx1, cy + 10.5, bw, 3.5, 1.75);
            ctx.fill();
            ctx.restore();
          }
        }
      }

      ctx.restore();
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

    // status date line
    const statusDay = dayFromStr(project.statusDate);
    if (statusDay !== null && statusDay >= rangeStart && statusDay <= rangeEnd) {
      const sx = chartX + (statusDay - rangeStart) * px;
      ctx.save();
      ctx.beginPath(); ctx.rect(chartX, rowsY, tlW, rows * rowH); ctx.clip();
      ctx.strokeStyle = C.accent2;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(sx, rowsY); ctx.lineTo(sx, rowsY + rows * rowH); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // grid separators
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

    // footer (uses configured dateFormat + page number when multi-page)
    ctx.font = `10.5px ${fontFam}`;
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'left';
    const pageTag = (slice && slice.pageCount > 1) ? ` · Page ${slice.pageIndex + 1} / ${slice.pageCount}` : '';
    const meta = `${vtasks.length} task${vtasks.length === 1 ? '' : 's'} · ${host.fmtDay(taskMin)} → ${host.fmtDay(taskMax)}${pageTag} · Generated by J-GANTT`;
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

  // ---------- Vector SVG renderer ----------

  function renderGanttSvg(host, opts) {
    const L = computeExportLayout(host, opts);
    const {
      project, derived, zScale, colorMode, C, rowsList, vtasks,
      cols, expColW, colX, tableW, px, tlW, cssW, cssH,
      rowH, hdrH, tierH, outer, titleH, gap,
      rangeStart, rangeEnd, calEnd, taskMin, taskMax, today, durUnit, fontFam, cpOn,
      rowNoMap, wbsMap,
    } = L;
    const rows = rowsList.length;
    const tableX = outer;
    const chartX = outer + tableW + gap;
    const titleY = outer;
    const headerY = outer + titleH;
    const rowsY = headerY + hdrH;
    const footerY = rowsY + rows * rowH + 14;

    const parts = [];
    parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${cssW}" height="${cssH}" viewBox="0 0 ${cssW} ${cssH}" style="font-family:${escXml(fontFam)}">`);
    parts.push(`<defs>`);
    parts.push(`<clipPath id="chartClip"><rect x="${chartX}" y="${rowsY}" width="${tlW}" height="${rows * rowH}"/></clipPath>`);
    parts.push(`<clipPath id="hdrClip"><rect x="${chartX}" y="${headerY}" width="${tlW}" height="${hdrH}"/></clipPath>`);
    parts.push(`<linearGradient id="brandGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${escXml(C.accent)}"/><stop offset="55%" stop-color="${escXml(C.accent2)}"/><stop offset="100%" stop-color="${escXml(C.accent3)}"/></linearGradient>`);
    parts.push(`<linearGradient id="barDefault" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${escXml(C.barFill1)}"/><stop offset="100%" stop-color="${escXml(C.barFill2)}"/></linearGradient>`);
    parts.push(`<linearGradient id="barDone" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${escXml(C.doneFill1)}"/><stop offset="100%" stop-color="${escXml(C.doneFill2)}"/></linearGradient>`);
    parts.push(`<linearGradient id="barCrit" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${escXml(C.critFill1)}"/><stop offset="100%" stop-color="${escXml(C.critFill2)}"/></linearGradient>`);
    for (const cp of COLOR_PALETTE) {
      parts.push(`<linearGradient id="bar_${cp.key}" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${cp.c1}"/><stop offset="100%" stop-color="${cp.c2}"/></linearGradient>`);
    }
    parts.push(`</defs>`);

    // background card
    parts.push(`<rect x="0" y="0" width="${cssW}" height="${cssH}" fill="${escXml(C.bg)}"/>`);
    parts.push(`<rect x="${outer - 10}" y="${outer - 10}" width="${cssW - outer * 2 + 20}" height="${cssH - outer * 2 + 20}" rx="14" fill="${escXml(C.panel)}"/>`);

    // header title
    parts.push(`<text x="${tableX}" y="${titleY + 18}" font-size="21" font-weight="800" fill="${escXml(C.text)}">${escXml(project.name)}</text>`);
    parts.push(`<text x="${cssW - outer}" y="${titleY + 18}" text-anchor="end" font-size="11" fill="${escXml(C.muted)}">J-GANTT · ${escXml(host.fmtDay(today))}</text>`);

    // table & chart headers + bodies
    parts.push(`<rect x="${tableX}" y="${headerY}" width="${tableW}" height="${hdrH}" fill="${escXml(C.panel2)}"/>`);
    parts.push(`<rect x="${chartX}" y="${headerY}" width="${tlW}" height="${hdrH}" fill="${escXml(C.panel2)}"/>`);
    parts.push(`<rect x="${tableX}" y="${rowsY}" width="${tableW}" height="${rows * rowH}" fill="${escXml(C.panel)}"/>`);
    parts.push(`<rect x="${chartX}" y="${rowsY}" width="${tlW}" height="${rows * rowH}" fill="${escXml(C.chartBg)}"/>`);

    // weekend & holiday stripes
    const holidaySet = new Set((project.calendar && project.calendar.holidays) || []);
    parts.push(`<g clip-path="url(#chartClip)">`);
    for (let d = rangeStart; d <= calEnd; d++) {
      const x1 = chartX + (d - rangeStart) * px;
      if (x1 >= chartX + tlW) break;
      if (!host.isWorkdayDay(d)) {
        const fill = holidaySet.has(strFromDay(d)) ? C.holiday : C.weekend;
        parts.push(`<rect x="${x1.toFixed(1)}" y="${rowsY}" width="${Math.max(1, px).toFixed(1)}" height="${rows * rowH}" fill="${escXml(fill)}"/>`);
      }
    }
    parts.push(`</g>`);

    // table headers
    for (const c of cols) {
      const x = tableX + colX[c], w = expColW[c];
      const headText = (COLUMN_HEAD[c] || COLUMN_LABELS[c] || '').toUpperCase();
      parts.push(`<line x1="${x}" y1="${headerY + 5}" x2="${x}" y2="${headerY + hdrH - 5}" stroke="${escXml(C.borderSoft)}"/>`);
      parts.push(`<text x="${x + 8}" y="${headerY + hdrH / 2 + 4}" font-size="10" font-weight="700" fill="${escXml(C.muted)}">${escXml(headText)}</text>`);
    }

    // timeline headers
    parts.push(`<g clip-path="url(#hdrClip)">`);
    parts.push(`<line x1="${chartX}" y1="${headerY + tierH}" x2="${chartX + tlW}" y2="${headerY + tierH}" stroke="${escXml(C.borderSoft)}"/>`);
    const svgTlCell = (a, b, label, topTier, center) => {
      const ca = Math.max(a, rangeStart), cb = Math.min(b, calEnd + 1);
      if (cb <= ca) return;
      const x1 = chartX + (ca - rangeStart) * px;
      const w = (cb - ca) * px;
      if (w < 1) return;
      const y = topTier ? headerY : headerY + tierH;
      const text = typeof label === 'function' ? label(w) : label;
      parts.push(`<line x1="${x1.toFixed(1)}" y1="${y}" x2="${x1.toFixed(1)}" y2="${y + tierH}" stroke="${escXml(C.borderSoft)}"/>`);
      if (text) {
        const tx = center ? x1 + w / 2 : x1 + 5;
        parts.push(`<text x="${tx.toFixed(1)}" y="${y + tierH / 2 + 4}" ${center ? 'text-anchor="middle"' : ''} font-size="${topTier ? '10.5' : '10'}" font-weight="${topTier ? '700' : '400'}" fill="${escXml(topTier ? C.text : C.muted)}">${escXml(text)}</text>`);
      }
    };
    const svgMonths = (top, mode) => {
      for (let m = monthStart(rangeStart); m <= calEnd; m = addMonths(m, 1)) {
        const next = addMonths(m, 1);
        const p = dateParts(m);
        const label = mode === 'month-year'
          ? w => w >= 130 ? `${MONTHS_LONG[p.m]} ${p.y}` : `${MONTHS_SHORT[p.m]} ${p.y}`
          : w => w >= 70 ? MONTHS_LONG[p.m] : MONTHS_SHORT[p.m];
        svgTlCell(m, next, label, top, false);
      }
    };
    if (zScale === 'quarters') {
      for (let y = dateParts(rangeStart).y; y <= dateParts(calEnd).y; y++) {
        svgTlCell(Math.floor(Date.UTC(y, 0, 1) / DAY_MS), Math.floor(Date.UTC(y + 1, 0, 1) / DAY_MS), String(y), true, false);
      }
      for (let m = monthStart(rangeStart); m <= calEnd;) {
        const p = dateParts(m), q = Math.floor(p.m / 3);
        const qs = Math.floor(Date.UTC(p.y, q * 3, 1) / DAY_MS), qn = Math.floor(Date.UTC(p.y, q * 3 + 3, 1) / DAY_MS);
        svgTlCell(qs, qn, `Q${q + 1}`, false, false);
        m = qn;
      }
    } else if (zScale === 'months') {
      for (let y = dateParts(rangeStart).y; y <= dateParts(calEnd).y; y++) {
        svgTlCell(Math.floor(Date.UTC(y, 0, 1) / DAY_MS), Math.floor(Date.UTC(y + 1, 0, 1) / DAY_MS), String(y), true, false);
      }
      svgMonths(false, 'month');
    } else if (zScale === 'weeks') {
      svgMonths(true, 'month-year');
      for (let d = host.startOfWeekMonday(rangeStart); d <= calEnd; d += 7) svgTlCell(d, d + 7, fmtShort(d), false, false);
    } else if (zScale === 'days') {
      svgMonths(true, 'month-year');
      for (let d = rangeStart; d <= calEnd; d++) {
        const p = dateParts(d);
        svgTlCell(d, d + 1, px >= 34 ? `${WDAYS[p.w]} ${p.d}` : String(p.d), false, true);
      }
    } else {
      const hrLabels = host.hoursTickLabels();
      for (let d = rangeStart; d <= calEnd; d++) {
        const p = dateParts(d);
        svgTlCell(d, d + 1, `${WDAYS[p.w]}, ${MONTHS_SHORT[p.m]} ${p.d}`, true, false);
        for (let k = 0; k < 4; k++) svgTlCell(d + k / 4, d + (k + 1) / 4, hrLabels[k], false, true);
      }
    }
    parts.push(`</g>`);

    // positions & dependency links
    const pos = new Map();
    for (let r = 0; r < rowsList.length; r++) {
      const item = rowsList[r];
      if (item.type !== 'task') continue;
      const t = item.task;
      const isSum = derived.summaryIds.has(t.id);
      const isMs = !isSum && (t.milestone || t.dur === 0);
      const sd = dayFromStr(t.start), fd = dayFromStr(t.finish);
      const sDay = sd === null ? taskMin : sd, fDay = fd === null ? sDay : fd;
      const bx1 = chartX + (sDay - rangeStart) * px, bx2 = chartX + (fDay - rangeStart + 1) * px;
      const cy = rowsY + r * rowH + rowH / 2;
      if (isMs) { const cx = bx1 + px / 2; pos.set(t.id, { row: r, y: cy, left: cx - 8.5, right: cx + 8.5 }); }
      else pos.set(t.id, { row: r, y: cy, left: bx1, right: bx2 });
    }

    const linkOpts = { rowH, obstacles: pos };
    parts.push(`<g clip-path="url(#chartClip)">`);
    for (const item of rowsList) {
      if (item.type !== 'task') continue;
      const t = item.task;
      for (const p of (t.preds || [])) {
        const a = pos.get(p.id), b = pos.get(t.id);
        if (!a || !b) continue;
        const geo = linkGeometry(a, b, p.type, linkOpts);
        const critLink = cpOn && !!(derived.info.get(p.id) || {}).critical && !!(derived.info.get(t.id) || {}).critical;
        const stroke = critLink ? C.crit : C.link;
        const op = (cpOn && !critLink) ? '0.32' : '0.9';
        const dotR = critLink ? 3.5 : 3.2;
        parts.push(`<path d="${linkPathD(geo)}" fill="none" stroke="${escXml(stroke)}" stroke-width="${critLink ? 1.65 : 1.35}" stroke-linejoin="round" stroke-linecap="round" opacity="${op}"/>`);
        parts.push(`<circle cx="${geo.dotX.toFixed(1)}" cy="${geo.dotY.toFixed(1)}" r="${dotR}" fill="${escXml(stroke)}" stroke="${escXml(C.chartBg)}" stroke-width="1.5" opacity="${op}"/>`);
        const lagLabel = (p.type !== 'FS' || p.lag) ? `${p.type}${p.lag ? (p.lag > 0 ? '+' : '') + p.lag : ''}` : '';
        if (lagLabel) {
          const mx = geo.labelX;
          const my = geo.labelY;
          parts.push(`<text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="${escXml(critLink ? C.crit : C.muted)}" stroke="${escXml(C.chartBg)}" stroke-width="3" paint-order="stroke">${escXml(lagLabel)}</text>`);
        }
      }
    }
    parts.push(`</g>`);

    // rows + bars
    for (let r = 0; r < rowsList.length; r++) {
      const item = rowsList[r];
      const rowTop = rowsY + r * rowH;
      const cy = rowTop + rowH / 2;
      if (item.type === 'group') {
        parts.push(`<rect x="${tableX}" y="${rowTop}" width="${tableW}" height="${rowH}" fill="${escXml(C.groupBg)}"/>`);
        parts.push(`<rect x="${chartX}" y="${rowTop}" width="${tlW}" height="${rowH}" fill="${escXml(C.groupBg)}"/>`);
        parts.push(`<text x="${tableX + 10}" y="${cy + 4}" font-size="10.5" font-weight="700" fill="${escXml(C.accent)}">${escXml(String(item.label || '').toUpperCase())} (${item.count})</text>`);
        continue;
      }
      const t = item.task;
      const info = derived.info.get(t.id) || {};
      const isSum = derived.summaryIds.has(t.id);
      const isMs = !isSum && (t.milestone || t.dur === 0);
      const crit = cpOn && !!info.critical;
      const overdue = host.isTaskOverdue(t, isSum);
      const pct = clamp(t.percent || 0, 0, 100);
      const rowNo = rowNoMap.get(t.id) || 0;

      if (isSum) {
        parts.push(`<rect x="${tableX}" y="${rowTop}" width="${tableW}" height="${rowH}" fill="${escXml(C.panel2)}"/>`);
      } else if (overdue) {
        parts.push(`<rect x="${tableX}" y="${rowTop}" width="${tableW}" height="${rowH}" fill="${escXml(C.overdueBg)}"/>`);
        parts.push(`<rect x="${chartX}" y="${rowTop}" width="${tlW}" height="${rowH}" fill="${escXml(C.overdueBg)}"/>`);
        parts.push(`<rect x="${tableX}" y="${rowTop}" width="2.5" height="${rowH}" fill="${escXml(C.crit)}"/>`);
      }

      const cellText = (text, col, color, align, bold) => {
        const x = tableX + colX[col], w = expColW[col];
        const tx = align === 'right' ? x + w - 8 : x + 8;
        parts.push(`<text x="${tx}" y="${cy + 4}" ${align === 'right' ? 'text-anchor="end"' : ''} font-size="${bold ? 12 : 11.5}" font-weight="${bold ? 700 : 500}" fill="${escXml(color)}">${escXml(text)}</text>`);
      };
      for (const c of cols) {
        if (c === 'id') cellText(String(rowNo), c, C.muted);
        else if (c === 'wbs') cellText(wbsMap.get(t.id) || '', c, C.muted);
        else if (c === 'name') {
          const x = tableX + colX.name + 8 + t.level * 14;
          parts.push(`<text x="${x}" y="${cy + 4}" font-size="12" font-weight="${isSum ? 700 : 500}" fill="${escXml(overdue ? C.crit : C.text)}">${escXml(t.name)}</text>`);
        } else if (c === 'dur') cellText(host.formatDuration(t.dur, durUnit), c, C.text2, 'right');
        else if (c === 'start') cellText(host.fmtDateStr(t.start), c, C.text2);
        else if (c === 'finish') cellText(host.fmtDateStr(t.finish), c, C.text2);
        else if (c === 'preds') cellText(isSum ? '—' : (host.formatPreds(t, rowNoMap) || '—'), c, C.text2);
        else if (c === 'prog') cellText(`${t.percent}%`, c, C.text2, 'right');
        else if (c === 'assignee') cellText(t.assignee || '—', c, t.assignee ? C.text2 : C.muted);
        else if (c === 'actualStart') cellText(t.actualStart ? host.fmtDateStr(t.actualStart) : '—', c, C.text2);
        else if (c === 'actualFinish') cellText(t.actualFinish ? host.fmtDateStr(t.actualFinish) : '—', c, C.text2);
        else if (c === 'remaining') cellText(host.formatDuration(host.remainingDuration(t), durUnit), c, C.text2, 'right');
        else if (c === 'blStart') { const b = host.taskBaseline(t); cellText(b && b.start ? host.fmtDateStr(b.start) : '—', c, C.text2); }
        else if (c === 'blFinish') { const b = host.taskBaseline(t); cellText(b && b.finish ? host.fmtDateStr(b.finish) : '—', c, C.text2); }
        else if (c === 'blDur') { const b = host.taskBaseline(t); cellText(b && b.dur != null ? host.formatDuration(b.dur, durUnit) : '—', c, C.text2, 'right'); }
        else if (c === 'varStart') { const v = host.varianceInfo(t).start; cellText(host.fmtSignedDays(v), c, v > 0 ? C.crit : v < 0 ? C.ok : C.text2, 'right'); }
        else if (c === 'varFinish') { const v = host.varianceInfo(t).finish; cellText(host.fmtSignedDays(v), c, v > 0 ? C.crit : v < 0 ? C.ok : C.text2, 'right'); }
        else if (c === 'varDur') { const v = host.varianceInfo(t).dur; cellText(host.fmtSignedDays(v), c, v > 0 ? C.crit : v < 0 ? C.ok : C.text2, 'right'); }
        else if (c === 'slack') cellText(info.float != null ? `${info.float} d` : '—', c, info.critical ? C.crit : C.text2);
        else if (c === 'notes') cellText((t.notes || '').replace(/\s+/g, ' '), c, C.text2);
      }

      // chart bar
      const pal = (colorMode === 'theme' && t.color) ? COLOR_PALETTE.find(cp => cp.key === t.color) : null;
      const sd = dayFromStr(t.start), fd = dayFromStr(t.finish);
      const sDay = sd === null ? taskMin : sd, fDay = fd === null ? sDay : fd;
      parts.push(`<g clip-path="url(#chartClip)">`);
      if (!(fDay < rangeStart || sDay > rangeEnd)) {
        const bx1 = chartX + (sDay - rangeStart) * px;
        const bx2 = chartX + (fDay - rangeStart + 1) * px;
        let labelX = bx2 + 8;
        const fillRef = crit ? 'url(#barCrit)' : pal ? `url(#bar_${pal.key})` : (pct >= 100 ? 'url(#barDone)' : 'url(#barDefault)');
        const border = crit ? C.critBorder : pal ? pal.border : (pct >= 100 ? C.doneBorder : C.barBorder);
        const base = crit ? C.critBase : pal ? pal.base : (pct >= 100 ? C.doneBase : C.barBase);
        if (isSum) {
          const solid = crit ? C.crit : (pal ? pal.border : C.summary);
          const w = Math.max(bx2 - bx1, 2);
          parts.push(`<rect x="${bx1.toFixed(1)}" y="${(cy - 3.5).toFixed(1)}" width="${w.toFixed(1)}" height="7" fill="${escXml(solid)}"/>`);
          parts.push(`<polygon points="${(bx1 - 1).toFixed(1)},${(cy + 3).toFixed(1)} ${(bx1 + 9).toFixed(1)},${(cy + 3).toFixed(1)} ${(bx1 + 4).toFixed(1)},${(cy + 9).toFixed(1)}" fill="${escXml(solid)}"/>`);
          parts.push(`<polygon points="${(bx2 + 1).toFixed(1)},${(cy + 3).toFixed(1)} ${(bx2 - 9).toFixed(1)},${(cy + 3).toFixed(1)} ${(bx2 - 4).toFixed(1)},${(cy + 9).toFixed(1)}" fill="${escXml(solid)}"/>`);
          labelX = bx1 + w + 8;
        } else if (isMs) {
          const cx = bx1 + px / 2;
          labelX = cx + 12;
          parts.push(`<rect x="${(cx - 6.5).toFixed(1)}" y="${(cy - 6.5).toFixed(1)}" width="13" height="13" rx="2" transform="rotate(45 ${cx.toFixed(1)} ${cy.toFixed(1)})" fill="${fillRef}" stroke="${escXml(border)}"/>`);
        } else {
          const w = Math.max(bx2 - bx1, 3);
          labelX = bx1 + w + 8;
          parts.push(`<rect x="${bx1.toFixed(1)}" y="${(cy - 8).toFixed(1)}" width="${w.toFixed(1)}" height="16" rx="8" fill="${escXml(base)}" stroke="${escXml(border)}"/>`);
          if (pct > 0) {
            const pw = w * (pct / 100);
            parts.push(`<rect x="${bx1.toFixed(1)}" y="${(cy - 8).toFixed(1)}" width="${pw.toFixed(1)}" height="16" rx="8" fill="${fillRef}"/>`);
          }
        }
        parts.push(`<text x="${labelX.toFixed(1)}" y="${cy + 4}" font-size="11.5" font-weight="${isSum ? 700 : 500}" fill="${escXml(overdue ? C.crit : isSum ? C.text2 : C.muted)}">${escXml(t.name)}</text>`);
      }
      if (project.ui.showBaseline !== false && project.baseline) {
        const bl = host.taskBaseline(t);
        if (bl && bl.start && bl.finish) {
          const bs = dayFromStr(bl.start), bf = dayFromStr(bl.finish);
          if (bs !== null && bf !== null && !(bf < rangeStart || bs > rangeEnd)) {
            const blx1 = chartX + (bs - rangeStart) * px;
            const bw = Math.max((bf - bs + 1) * px, 3);
            parts.push(`<rect x="${blx1.toFixed(1)}" y="${(cy + 10.5).toFixed(1)}" width="${bw.toFixed(1)}" height="3.5" rx="1.75" fill="${escXml(C.muted)}" opacity="0.55"/>`);
          }
        }
      }
      parts.push(`</g>`);
    }

    // today & status lines
    if (today >= rangeStart && today <= rangeEnd) {
      const tx = chartX + (today - rangeStart) * px;
      parts.push(`<line x1="${tx.toFixed(1)}" y1="${rowsY}" x2="${tx.toFixed(1)}" y2="${rowsY + rows * rowH}" stroke="${escXml(C.accent3)}" stroke-width="2"/>`);
    }
    const statusDay = dayFromStr(project.statusDate);
    if (statusDay !== null && statusDay >= rangeStart && statusDay <= rangeEnd) {
      const sx = chartX + (statusDay - rangeStart) * px;
      parts.push(`<line x1="${sx.toFixed(1)}" y1="${rowsY}" x2="${sx.toFixed(1)}" y2="${rowsY + rows * rowH}" stroke="${escXml(C.accent2)}" stroke-width="1.6" stroke-dasharray="5 4"/>`);
    }

    // grid lines
    for (let r = 0; r <= rows; r++) {
      const y = rowsY + r * rowH + 0.5;
      parts.push(`<line x1="${tableX}" y1="${y}" x2="${tableX + tableW}" y2="${y}" stroke="${escXml(C.grid)}"/>`);
      parts.push(`<line x1="${chartX}" y1="${y}" x2="${chartX + tlW}" y2="${y}" stroke="${escXml(C.grid)}"/>`);
    }
    parts.push(`<line x1="${tableX}" y1="${headerY + 0.5}" x2="${chartX + tlW}" y2="${headerY + 0.5}" stroke="${escXml(C.border)}"/>`);
    parts.push(`<line x1="${tableX}" y1="${headerY + hdrH + 0.5}" x2="${chartX + tlW}" y2="${headerY + hdrH + 0.5}" stroke="${escXml(C.border)}"/>`);

    // footer
    const meta = `${vtasks.length} task${vtasks.length === 1 ? '' : 's'} · ${host.fmtDay(taskMin)} → ${host.fmtDay(taskMax)} · Generated by J-GANTT`;
    parts.push(`<text x="${tableX}" y="${footerY + 11}" font-size="10.5" fill="${escXml(C.muted)}">${escXml(meta)}</text>`);
    parts.push(`</svg>`);
    return parts.join('\n');
  }

  // ---------- Multi-page row-aligned pagination helper ----------

  function computeMultiPageSlices(host, opts, pageW, pageH) {
    const L = computeExportLayout(host, opts);
    const margin = 18;
    const availW = pageW - margin * 2;
    const availH = pageH - margin * 2;
    const scale = availW / Math.max(1, L.cssW);
    const maxCssHPerPage = availH / Math.max(0.01, scale);
    const rowsPerPage = Math.max(1, Math.floor((maxCssHPerPage - L.chromeH) / L.rowH));
    const totalRows = L.allRows.length;
    if (totalRows <= rowsPerPage) {
      return [{ start: 0, end: totalRows, pageIndex: 0, pageCount: 1 }];
    }
    const slices = [];
    for (let s = 0; s < totalRows; s += rowsPerPage) {
      slices.push({ start: s, end: Math.min(totalRows, s + rowsPerPage) });
    }
    for (let i = 0; i < slices.length; i++) {
      slices[i].pageIndex = i;
      slices[i].pageCount = slices.length;
    }
    return slices;
  }

  function buildExportBytes(host, kind, opts) {
    const o = opts || {};
    if (kind === 'svg') {
      const svgStr = renderGanttSvg(host, o);
      return new TextEncoder().encode(svgStr);
    }
    const isPdf = kind === 'pdf';
    const fmt = pageFormatDef(isPdf ? 'pdf' : 'jpg', o.pageFormat || 'auto');
    const theme = o.theme === 'light' ? 'light' : o.theme === 'dark' ? 'dark' : host.currentTheme();
    const colorMode = (o.colorMode === 'blueprint' || o.colorMode === 'grayscale') ? o.colorMode : 'theme';
    const colors = getCanvasColors(theme, colorMode);

    if (!isPdf) {
      const content = renderGanttCanvas(host, Object.assign({}, o, { theme, colorMode, dpr: Number(o.dpr) || 2, preview: false }));
      let outCanvas = content;
      if (fmt.ratio) outCanvas = composeCanvasToAspect(content, fmt.ratio, colors.bg);
      return dataUrlToBytes(outCanvas.toDataURL('image/jpeg', 0.92));
    }

    if (o.multiPage) {
      let pgW, pgH;
      if (fmt.w && fmt.h) { pgW = fmt.w; pgH = fmt.h; }
      else { const a4 = pageFormatDef('pdf', 'a4l'); pgW = a4.w; pgH = a4.h; }
      const margin = 18;
      const availW = pgW - margin * 2;
      const availH = pgH - margin * 2;
      const slices = computeMultiPageSlices(host, Object.assign({}, o, { theme, colorMode }), pgW, pgH);
      if (slices.length === 1) {
        const content = renderGanttCanvas(host, Object.assign({}, o, { theme, colorMode, dpr: Number(o.dpr) || 2, preview: false }));
        const jpeg = dataUrlToBytes(content.toDataURL('image/jpeg', 0.92));
        const k = Math.min(availW / content.width, availH / content.height);
        const drawW = content.width * k, drawH = content.height * k;
        return buildPdf(jpeg, content.width, content.height, pgW, pgH, drawW, drawH, (pgW - drawW) / 2, (pgH - drawH) / 2, colors.bg);
      }
      const pages = [];
      for (const slice of slices) {
        const pageCanvas = renderGanttCanvas(host, Object.assign({}, o, {
          theme, colorMode, dpr: Number(o.dpr) || 2, preview: false, rowSlice: slice,
        }));
        const jb = dataUrlToBytes(pageCanvas.toDataURL('image/jpeg', 0.92));
        const k = Math.min(availW / pageCanvas.width, availH / pageCanvas.height);
        const drawW = pageCanvas.width * k;
        const drawH = pageCanvas.height * k;
        const offX = (pgW - drawW) / 2;
        const offY = pgH - margin - drawH;
        pages.push({ jpegBytes: jb, imgW: pageCanvas.width, imgH: pageCanvas.height, drawW, drawH, offX, offY });
      }
      return buildPdfMultiPage(pages, pgW, pgH, colors.bg);
    }

    const content = renderGanttCanvas(host, Object.assign({}, o, { theme, colorMode, dpr: Number(o.dpr) || 2, preview: false }));
    const jpeg = dataUrlToBytes(content.toDataURL('image/jpeg', 0.92));
    let pageW, pageH, drawW, drawH, offX, offY;
    if (fmt.w && fmt.h) {
      pageW = fmt.w; pageH = fmt.h;
      const margin = 18;
      const k = Math.min((pageW - margin * 2) / content.width, (pageH - margin * 2) / content.height);
      drawW = content.width * k; drawH = content.height * k;
      offX = (pageW - drawW) / 2; offY = (pageH - drawH) / 2;
    } else {
      const k = Math.min(0.75, 842 / Math.max(1, content.width));
      pageW = content.width * k; pageH = content.height * k;
      drawW = pageW; drawH = pageH; offX = 0; offY = 0;
    }
    return buildPdf(jpeg, content.width, content.height, pageW, pageH, drawW, drawH, offX, offY, colors.bg);
  }

  async function exportGantt(host, kind, opts) {
    if (!host.project || !host.derived) return false;
    const isPdf = kind === 'pdf';
    const isSvg = kind === 'svg';
    const safe = (host.project.name || 'project').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'project';
    const ext = isPdf ? '.pdf' : isSvg ? '.svg' : '.jpg';
    const suggested = safe + ext;
    const types = isPdf
      ? [{ description: 'PDF document', accept: { 'application/pdf': ['.pdf'] } }]
      : isSvg
        ? [{ description: 'SVG vector image', accept: { 'image/svg+xml': ['.svg'] } }]
        : [{ description: 'JPEG image', accept: { 'image/jpeg': ['.jpg', '.jpeg'] } }];

    let pickerPromise = null;
    if (typeof window.showSaveFilePicker === 'function') {
      try { pickerPromise = window.showSaveFilePicker({ suggestedName: suggested, types }); }
      catch (err) { pickerPromise = null; }
    }

    let bytes = null;
    let renderErr = null;
    try { bytes = buildExportBytes(host, kind, opts || {}); }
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
      host.toast('Export failed: ' + (renderErr && renderErr.message ? renderErr.message : 'could not render the Gantt'), 'err');
      return false;
    }

    const label = isPdf ? 'PDF' : isSvg ? 'SVG' : 'JPG';
    if (handle) {
      try {
        const writable = await handle.createWritable();
        await writable.write(bytes);
        await writable.close();
        host.toast(`Gantt exported as ${label}`, 'ok');
        return true;
      } catch (err) {
        console.error(err);
        host.toast('Could not save the file: ' + (err && err.message ? err.message : 'write error'), 'err');
        return false;
      }
    }

    const mime = isPdf ? 'application/pdf' : isSvg ? 'image/svg+xml' : 'image/jpeg';
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = suggested;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    host.toast(`Gantt exported as ${label}`, 'ok');
    return true;
  }

  function defaultExportRange(project) {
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

  function renderExportPreview(host, state, previewEl) {
    const kind = state.kind === 'pdf' ? 'pdf' : state.kind === 'svg' ? 'svg' : 'jpg';
    const fmt = pageFormatDef(kind, state.pageFormat);
    const theme = state.theme === 'light' ? 'light' : 'dark';
    const colors = getCanvasColors(theme, state.colorMode);
    let rowSlice = null;
    let pageCount = 1;
    if (kind === 'pdf' && state.multiPage) {
      const pgW = fmt.w || pageFormatDef('pdf', 'a4l').w;
      const pgH = fmt.h || pageFormatDef('pdf', 'a4l').h;
      const slices = computeMultiPageSlices(host, {
        zoomIdx: state.zoomIdx, startDay: state.startDay, endDay: state.endDay,
        theme, colorMode: state.colorMode, columns: state.columns, compactColumns: state.compactColumns,
      }, pgW, pgH);
      pageCount = slices.length;
      rowSlice = slices[0];
    }
    const content = renderGanttCanvas(host, {
      zoomIdx: state.zoomIdx,
      startDay: state.startDay,
      endDay: state.endDay,
      theme,
      colorMode: state.colorMode,
      columns: state.columns,
      compactColumns: state.compactColumns,
      rowSlice,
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
    if (kind === 'pdf' && state.multiPage && pageCount > 1) {
      const badge = document.createElement('div');
      badge.className = 'inline-note';
      badge.style.marginTop = '8px';
      badge.textContent = `Previewing page 1 of ${pageCount} (headers repeat on every page).`;
      previewEl.style.flexDirection = 'column';
      previewEl.appendChild(badge);
    } else {
      previewEl.style.flexDirection = '';
    }
  }

  function openExportModal(host) {
    const project = host.project;
    if (!project || !host.derived) return;
    const range = defaultExportRange(project);
    const tableColsOrder = (project.ui.columns || []).filter(c => COLUMN_ORDER.includes(c));
    const initialCols = tableColsOrder.length ? tableColsOrder.slice() : ['name'];
    const state = {
      kind: 'jpg',
      zoomIdx: clamp(project.ui.zoom, 0, ZOOM_LEVELS.length - 1),
      startDay: range.startDay,
      endDay: range.endDay,
      theme: host.currentTheme(),
      colorMode: 'theme',
      pageFormat: 'auto',
      columns: initialCols,
      compactColumns: false,
      multiPage: false,
      resolution: 2,
    };

    // Preserve user's table column order, followed by remaining columns in COLUMN_ORDER
    const orderedModalCols = [...tableColsOrder, ...COLUMN_ORDER.filter(c => !tableColsOrder.includes(c))];

    host.openModal(card => {
      card.classList.add('export-modal');
      card.innerHTML = `
        <div class="modal-head">
          <span class="modal-ico">${host.icon('image', 20)}</span>
          <h3 class="modal-title">Export Gantt — Preview</h3>
          <button class="icon-btn" type="button" data-close-modal title="Close" aria-label="Close">${host.icon('x', 16)}</button>
        </div>
        <div class="export-layout">
          <div class="export-preview" id="exPreview"></div>
          <div class="export-options">
            <label class="field"><span>File format</span>
              <select id="exKind">
                <option value="jpg">JPG image</option>
                <option value="pdf">PDF document</option>
                <option value="svg">SVG vector</option>
              </select>
            </label>
            <label class="field"><span>Page / picture format</span>
              <select id="exPageFormat"></select>
            </label>
            <label class="field"><span>Timeline zoom</span>
              <select id="exZoom">
                ${ZOOM_LEVELS.map((z, i) => `<option value="${i}"${i === state.zoomIdx ? ' selected' : ''}>${escXml(z.label)}</option>`).join('')}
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
                ${orderedModalCols.map(c => `<label title="${escXml(COLUMN_LABELS[c] || COLUMN_HEAD[c] || c)}"><input type="checkbox" data-col="${c}"${state.columns.includes(c) ? ' checked' : ''}><span>${escXml(COLUMN_LABELS[c] || COLUMN_HEAD[c] || c)}</span></label>`).join('')}
              </div>
            </div>
            <label class="export-check" title="Narrow every column to fit its content only; column titles may be shortened with an ellipsis">
              <input type="checkbox" id="exCompact"${state.compactColumns ? ' checked' : ''}>
              <span>Narrow columns to content (shorten titles)</span>
            </label>
            <label class="export-check" id="exMultiPageWrap" title="Split tall charts across multiple PDF pages at row boundaries with repeated headers" style="display:none">
              <input type="checkbox" id="exMultiPage"${state.multiPage ? ' checked' : ''}>
              <span>Multi-page PDF (split tall charts across pages)</span>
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
            <label class="field" id="exResField"><span>Image resolution</span>
              <select id="exRes">
                <option value="1">1× (screen)</option>
                <option value="1.5">1.5×</option>
                <option value="2" selected>2× (sharp)</option>
                <option value="3">3× (print)</option>
              </select>
            </label>
            <div class="inline-note export-note">The preview uses the selected zoom, date range, theme and colors. Column order matches your task table.</div>
          </div>
        </div>
        <div class="modal-actions">
          <span class="spacer"></span>
          <button class="btn" type="button" data-close-modal>Cancel</button>
          <button class="btn primary" type="button" id="exExportBtn">${host.icon('download', 15)} <span id="exExportLabel">Export JPG…</span></button>
        </div>`;

      const previewEl = card.querySelector('#exPreview');
      const kindSel = card.querySelector('#exKind');
      const pageSel = card.querySelector('#exPageFormat');
      const zoomSel = card.querySelector('#exZoom');
      const startInp = card.querySelector('#exStart');
      const endInp = card.querySelector('#exEnd');
      const colsBox = card.querySelector('#exCols');
      const compactCb = card.querySelector('#exCompact');
      const multiWrap = card.querySelector('#exMultiPageWrap');
      const multiPageCb = card.querySelector('#exMultiPage');
      const themeSel = card.querySelector('#exTheme');
      const colorsSel = card.querySelector('#exColors');
      const resSel = card.querySelector('#exRes');
      const resField = card.querySelector('#exResField');
      const exportBtn = card.querySelector('#exExportBtn');
      const exportLbl = card.querySelector('#exExportLabel');

      function fillPageFormats() {
        const list = PAGE_FORMATS[state.kind] || PAGE_FORMATS.jpg;
        if (!list.some(f => f.id === state.pageFormat)) state.pageFormat = 'auto';
        pageSel.innerHTML = list.map(f => `<option value="${f.id}"${f.id === state.pageFormat ? ' selected' : ''}>${escXml(f.label)}</option>`).join('');
        if (multiWrap) multiWrap.style.display = state.kind === 'pdf' ? '' : 'none';
        if (multiPageCb) multiPageCb.disabled = state.kind !== 'pdf';
        if (resField) resField.style.display = state.kind === 'svg' ? 'none' : '';
      }

      function schedulePreview() {
        if (!document.body.contains(previewEl)) return;
        try { renderExportPreview(host, state, previewEl); }
        catch (err) {
          console.error(err);
          previewEl.innerHTML = '<div class="export-error">Preview failed — check the date range.</div>';
        }
      }

      fillPageFormats();

      kindSel.addEventListener('change', () => {
        state.kind = kindSel.value === 'pdf' ? 'pdf' : kindSel.value === 'svg' ? 'svg' : 'jpg';
        state.pageFormat = 'auto';
        fillPageFormats();
        exportLbl.textContent = state.kind === 'pdf' ? 'Export PDF…' : state.kind === 'svg' ? 'Export SVG…' : 'Export JPG…';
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
          // Preserve custom table column order rather than resetting to COLUMN_ORDER
          state.columns.sort((a, b) => orderedModalCols.indexOf(a) - orderedModalCols.indexOf(b));
        } else {
          const next = state.columns.filter(c => c !== col);
          if (!next.length) {
            cb.checked = true;
            host.toast('Keep at least one column in the export', 'info');
            return;
          }
          state.columns = next;
        }
        schedulePreview();
      });
      compactCb.addEventListener('change', () => { state.compactColumns = compactCb.checked; schedulePreview(); });
      if (multiPageCb) multiPageCb.addEventListener('change', () => {
        state.multiPage = multiPageCb.checked && state.kind === 'pdf';
        schedulePreview();
      });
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
          multiPage: state.multiPage,
          dpr: state.resolution,
        };
        let ok = false;
        try { ok = await exportGantt(host, state.kind, opts); }
        finally { if (document.body.contains(exportBtn)) exportBtn.disabled = false; }
        if (ok) host.closeModal();
      });

      schedulePreview();
    });
  }

  const api = {
    PAGE_FORMATS,
    cssVar,
    linkGeometry, linkPathD, traceLinkPath,
    getCanvasColors,
    buildPdf, buildPdfMultiPage,
    computeMultiPageSlices,
    renderGanttCanvas, renderGanttSvg,
    buildExportBytes, exportGantt, openExportModal,
  };

  root.JGExport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
