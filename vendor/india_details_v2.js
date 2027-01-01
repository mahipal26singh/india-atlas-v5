/* Isolated Details v2 panel for the "India Map" (states) tab only.
 * Behind state.indiaDetailsV2 feature flag. Keeps existing Overview intact for all other tabs.
 */
(function () {
  'use strict';

  const ABOUT_SPECS = [
    {
      key: 'population',
      label: 'Population',
      test: (n) => /\b(population|pop)\b/.test(n) && !/\b(density|growth|urban|rural|sex|ratio|rate|share|pct|working|aged|under)\b/.test(n)
    },
    {
      key: 'density',
      label: 'Density /km²',
      test: (n) => /\bdensity\b/.test(n)
    },
    {
      key: 'urban_share',
      label: 'Urban%',
      test: (n) => /\burbani[sz]ation\b|\burban\s*(population\s*)?(%|share|pct|rate)\b/.test(n)
    },
    {
      key: 'literacy',
      label: 'Literacy',
      test: (n) => /\b(literacy|lireacy|lit)\b/.test(n) && !/\b(male|female|gap|rank|women|men|15\s*49)\b/.test(n)
    },
    {
      key: 'sex_ratio',
      label: 'Sex ratio',
      test: (n) => /\bsex\s*ratio\b/.test(n)
    },
    {
      key: 'gdp_per_capita',
      label: 'GDP per capita',
      test: (n) => /\b(gdp|gsdp|income|pci)\b.*\bper\s*capita\b|\bper\s*capita\b.*\b(gdp|gsdp|income)\b/.test(n)
    }
  ];

  const _neighborsCacheByMode = {};
  const _neighborsFeatCountByMode = {};
  let _defOpenKey = '';
  let _aboutDsCacheKey = '';
  let _aboutDsCacheMap = null;
  let _districtsMetaRequested = false;
  let _statesMetaRequested = false;
  const _attemptedLoads = new Set();
  const _pendingLoads = new Map();
  let _flushPendingScheduled = false;
  let _reloadRaf = 0;

  function scheduleNeedReload(onNeedReload) {
    if (!onNeedReload || _reloadRaf) return;
    _reloadRaf = requestAnimationFrame(() => {
      _reloadRaf = 0;
      onNeedReload();
    });
  }

  function queueSeriesLoad(ds, helpers, onNeedReload) {
    if (!ds || ds.series || _attemptedLoads.has(ds.id) || _pendingLoads.has(ds.id)) return;
    _attemptedLoads.add(ds.id);
    const p = Promise.resolve(helpers.ensureSeriesLoaded(ds))
      .catch(() => null)
      .finally(() => {
        _pendingLoads.delete(ds.id);
        if (_pendingLoads.size === 0) {
          scheduleNeedReload(onNeedReload);
        }
      });
    _pendingLoads.set(ds.id, p);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function norm(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function getDir(ds) {
    const raw = (ds && (ds.rankingPref || ds.ranking_preference)) || 'higher_better';
    if (raw === 'lower_better') return 'lower_better';
    if (raw === 'neutral' || raw === 'none') return 'neutral';
    return 'higher_better';
  }

  function dirPlainLabel(dir) {
    if (dir === 'lower_better') return 'Lower is better';
    if (dir === 'neutral') return '';
    return 'Higher is better';
  }

  function parseDefinition(ds) {
    const raw = String((ds && ds.description) || '').trim();
    if (!raw) return null;
    if (raw.startsWith('{')) {
      try {
        const obj = JSON.parse(raw);
        if (obj && (obj.means || obj.definition || obj.read_it_as || obj.readItAs)) {
          return {
            means: String(obj.means || obj.definition || '').trim(),
            readItAs: String(obj.read_it_as || obj.readItAs || '').trim()
          };
        }
      } catch {
        // fall through to plain text parsing
      }
    }
    const meansMatch = raw.match(/(?:^|\n)\s*Means\s*:\s*(.+)/i);
    const readMatch = raw.match(/(?:^|\n)\s*Read\s*it\s*as\s*:\s*(.+)/i);
    if (meansMatch || readMatch) {
      return {
        means: meansMatch ? meansMatch[1].trim() : raw,
        readItAs: readMatch ? readMatch[1].trim() : ''
      };
    }
    return { means: raw, readItAs: '' };
  }

  function cleanNumStr(n, maxDec = 2) {
    if (!Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    const dec = abs >= 100 ? 1 : maxDec;
    const fixed = n.toFixed(dec);
    return fixed.replace(/\.?0+$/, '');
  }

  function fmtVal(val, ds, helpers) {
    if (val == null || val === '') return '—';
    const num = Number(val);
    if (!Number.isFinite(num)) return String(val);
    const u = String((ds && ds.unit) || '').trim();
    if (/^per\s+/i.test(u)) {
      return num.toFixed(1);
    }
    if (helpers && typeof helpers.formatValue === 'function') {
      return helpers.formatValue(num, ds);
    }
    if (u === '%') return `${cleanNumStr(num)}%`;
    if (u === '₹') return `₹${cleanNumStr(num)}`;
    return u ? `${cleanNumStr(num)} ${u}` : cleanNumStr(num);
  }

  function fmtDiff(diff, ds, signed = true, helpers = null) {
    if (diff == null || !Number.isFinite(diff)) return '—';
    const abs = Math.abs(diff);
    const sign = signed ? (diff > 1e-12 ? '+' : (diff < -1e-12 ? '−' : '')) : '';
    const u = String((ds && ds.unit) || '').trim();
    if (u === '%') {
      const nStr = cleanNumStr(abs, 2);
      const word = nStr === '1' ? 'point' : 'points';
      return `${sign}${nStr} ${word}`;
    }
    if (/^per\s+/i.test(u)) {
      return `${sign}${abs.toFixed(1)}`;
    }
    const base = fmtVal(abs, ds, helpers);
    return `${sign}${base}`;
  }

  function fmtGap(gapAbs, ds, helpers) {
    if (gapAbs == null || !Number.isFinite(gapAbs)) return '—';
    return fmtDiff(Math.abs(gapAbs), ds, false, helpers);
  }

  // Classify change/comparison as 'good', 'bad', or 'neutral' respecting Direction
  function outcomeTone(delta, dir) {
    if (dir === 'neutral' || delta == null || !Number.isFinite(delta) || Math.abs(delta) <= 1e-12) {
      return 'neutral';
    }
    if (dir === 'lower_better') return delta < 0 ? 'good' : 'bad';
    return delta > 0 ? 'good' : 'bad';
  }

  function outcomeArrowAndWord(delta, dir, context = 'change') {
    if (delta == null || !Number.isFinite(delta) || Math.abs(delta) <= 1e-12) {
      return { arrow: '→', word: 'unchanged', tone: 'neutral' };
    }
    const up = delta > 0;
    const arrow = up ? '↑' : '↓';
    const tone = outcomeTone(delta, dir);
    if (dir === 'neutral') {
      if (context === 'vsIndia') return { arrow, word: up ? 'above India' : 'below India', tone: 'neutral' };
      return { arrow, word: up ? 'higher' : 'lower', tone: 'neutral' };
    }
    if (context === 'vsIndia') {
      return {
        arrow,
        word: `${up ? 'above' : 'below'} India (${tone === 'good' ? 'better' : 'worse'})`,
        tone
      };
    }
    return { arrow, word: tone === 'good' ? 'improved' : 'worsened', tone };
  }

  function getPeriodObj(ds, periodLabel) {
    if (!ds || !ds.series || !ds.series.periodMap) return null;
    if (ds.series.periodMap[periodLabel]) return ds.series.periodMap[periodLabel];
    const pNorm = String(periodLabel || '').replace(/[–—−]/g, '-').trim().toLowerCase();
    const hit = (ds.series.periods || []).find(
      (p) => String(p.label || '').replace(/[–—−]/g, '-').trim().toLowerCase() === pNorm
    );
    return hit || null;
  }

  function extractSourceInfo(periodObj, ds, fallbackPeriodObj = null, fallbackDs = null) {
    const single = periodObj && typeof periodObj.source === 'string' ? periodObj.source.trim() : '';
    const pSources = periodObj && Array.isArray(periodObj.sources)
      ? periodObj.sources.map((s) => String(s || '').trim()).filter(Boolean)
      : [];
    const fbSingle = fallbackPeriodObj && typeof fallbackPeriodObj.source === 'string' ? fallbackPeriodObj.source.trim() : '';
    const fbSources = fallbackPeriodObj && Array.isArray(fallbackPeriodObj.sources)
      ? fallbackPeriodObj.sources.map((s) => String(s || '').trim()).filter(Boolean)
      : [];
    const raw = single
      || (pSources.length ? pSources.join(', ') : '')
      || String((ds && ds.defaultSource) || '').trim()
      || fbSingle
      || (fbSources.length ? fbSources.join(', ') : '')
      || String((fallbackDs && fallbackDs.defaultSource) || '').trim();
    const url = (periodObj && periodObj.source_url) || (ds && ds.source_url)
      || (fallbackPeriodObj && fallbackPeriodObj.source_url) || (fallbackDs && fallbackDs.source_url) || '';
    return {
      text: raw || 'Source not available',
      known: Boolean(raw),
      url: String(url || '').trim()
    };
  }

  function getPeriodNumericPlaces(periodObj, features, mode, helpers) {
    if (!periodObj || !periodObj.values) return [];
    const rows = [];
    (features || []).forEach((f) => {
      const fid = helpers.fidFn(mode, f);
      const raw = periodObj.values[fid];
      if (raw == null || raw === '') return;
      const n = Number(raw);
      if (!Number.isFinite(n)) return;
      const nm = helpers.featName(mode, f);
      const parentState = mode === 'districts' && helpers.parentStateFn ? helpers.parentStateFn('districts', f) : '';
      const stateCode = mode === 'districts' && helpers.stateCodeByNameFn ? helpers.stateCodeByNameFn(parentState) : '';
      rows.push({ fid, feat: f, name: nm, parentState, stateCode, val: n });
    });
    return rows;
  }

  function resolveMatchedStateDs(ds, geoMode, stateDatasets, helpers, onNeedReload) {
    if (geoMode !== 'districts' || !ds || !helpers.matchStateDs) return null;
    if ((!stateDatasets || !stateDatasets.length) && helpers.ensureStatesReady) {
      if (!_statesMetaRequested) {
        _statesMetaRequested = true;
        Promise.resolve(helpers.ensureStatesReady()).then(() => scheduleNeedReload(onNeedReload));
      }
      return null;
    }
    const stDs = helpers.matchStateDs(ds, stateDatasets || []);
    if (stDs && !stDs.series) {
      queueSeriesLoad(stDs, helpers, onNeedReload);
    }
    return stDs || null;
  }

  function getPeriodsAscWithNationalOrPlace(ds, placeFid = null, matchedStateDs = null, parentStateFid = '') {
    const list = (ds && ds.series && Array.isArray(ds.series.periods)) ? ds.series.periods.slice() : [];
    const filtered = list.filter((p) => p && p.label && p.label !== 'Static');
    filtered.sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0));
    if (placeFid) {
      return filtered.filter((p) => {
        const v = p.values ? p.values[placeFid] : null;
        return v != null && v !== '' && Number.isFinite(Number(v));
      });
    }
    if (parentStateFid && matchedStateDs && matchedStateDs.series) {
      const stList = (matchedStateDs.series.periods || []).filter((p) => p && p.label && p.label !== 'Static')
        .slice()
        .sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0));
      return stList.filter((p) => {
        const v = p.values ? p.values[parentStateFid] : null;
        return v != null && v !== '' && Number.isFinite(Number(v));
      }).map((p) => Object.assign({}, p, { national_value: p.values[parentStateFid] }));
    }
    const direct = filtered.filter((p) => p.national_value != null && Number.isFinite(Number(p.national_value)));
    if (direct.length || !matchedStateDs || !matchedStateDs.series) return direct;
    return (matchedStateDs.series.periods || [])
      .filter((p) => p && p.label && p.label !== 'Static' && p.national_value != null && Number.isFinite(Number(p.national_value)))
      .slice()
      .sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0));
  }

  // Fast O(V) spatial-grid border adjacency computed once per geoMode from GeoJSON polygons
  function getBorderingFeatures(targetFeat, features, mode, fidFn) {
    if (!targetFeat || !Array.isArray(features) || !features.length) return [];
    const mKey = mode || 'states';
    if (!_neighborsCacheByMode[mKey] || _neighborsFeatCountByMode[mKey] !== features.length) {
      const cell = mKey === 'districts' ? 0.02 : 0.025;
      const stride = 100000;
      const parsed = features.map((f) => {
        const cells = new Set();
        const coords = [];
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        const g = f && f.geometry;
        if (g && g.coordinates) {
          const polys = g.type === 'Polygon' ? [g.coordinates] : (g.type === 'MultiPolygon' ? g.coordinates : []);
          for (let p = 0; p < polys.length; p++) {
            const rings = polys[p];
            for (let r = 0; r < rings.length; r++) {
              const ring = rings[r];
              for (let i = 0; i < ring.length; i++) {
                const x = ring[i][0], y = ring[i][1];
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
                const cx = Math.round(x / cell);
                const cy = Math.round(y / cell);
                const k = cx * stride + cy;
                if (!cells.has(k)) {
                  cells.add(k);
                  coords.push(cx, cy);
                }
              }
            }
          }
        }
        return { fid: fidFn(mKey, f), feat: f, cells, coords, box: [minX, minY, maxX, maxY] };
      });

      const tol = cell * 1.6;
      const map = {};
      parsed.forEach((a) => { map[a.fid] = []; });
      for (let i = 0; i < parsed.length; i++) {
        const a = parsed[i];
        for (let j = i + 1; j < parsed.length; j++) {
          const b = parsed[j];
          if (a.box[2] + tol < b.box[0] || b.box[2] + tol < a.box[0] || a.box[3] + tol < b.box[1] || b.box[3] + tol < a.box[1]) {
            continue;
          }
          const small = a.cells.size <= b.cells.size ? a : b;
          const bigCells = a.cells.size <= b.cells.size ? b.cells : a.cells;
          let shared = 0;
          const cr = small.coords;
          outer: for (let ci = 0; ci < cr.length; ci += 2) {
            const cx = cr[ci], cy = cr[ci + 1];
            for (let dx = -1; dx <= 1; dx++) {
              const rowBase = (cx + dx) * stride + cy;
              for (let dy = -1; dy <= 1; dy++) {
                if (bigCells.has(rowBase + dy)) {
                  shared++;
                  if (shared >= 2) break outer;
                  break;
                }
              }
            }
          }
          if (shared >= 2) {
            map[a.fid].push(b.feat);
            map[b.fid].push(a.feat);
          }
        }
      }
      _neighborsCacheByMode[mKey] = map;
      _neighborsFeatCountByMode[mKey] = features.length;
    }
    const tfid = fidFn(mKey, targetFeat);
    return (_neighborsCacheByMode[mKey][tfid] || []).slice();
  }

  function buildDefinitionInnerHtml(ds) {
    const def = parseDefinition(ds);
    if (!def || !def.means) return '';
    const periodObj = getPeriodObj(ds, ds.year);
    const src = extractSourceInfo(periodObj, ds);
    const unitTxt = String((ds && ds.unit) || '').trim() || 'Number';
    return `
      <div class="idv2-def-row"><span class="idv2-def-k">Means</span><span class="idv2-def-v">${esc(def.means)}</span></div>
      ${def.readItAs ? `<div class="idv2-def-row"><span class="idv2-def-k">Read it as</span><span class="idv2-def-v">${esc(def.readItAs)}</span></div>` : ''}
      <div class="idv2-def-row"><span class="idv2-def-k">Unit</span><span class="idv2-def-v">${esc(unitTxt)}</span></div>
      <div class="idv2-def-row"><span class="idv2-def-k">Source</span><span class="idv2-def-v">${esc(src.text)}</span></div>`;
  }

  function renderInfoButtonAndBox(ds, slotKey) {
    const inner = buildDefinitionInnerHtml(ds);
    if (!inner) return { btnHtml: '', boxHtml: '' };
    const isOpen = _defOpenKey === slotKey;
    const btnHtml = `<button type="button" class="idv2-info-btn ${isOpen ? 'active' : ''}" data-idv2-info="${esc(slotKey)}" aria-expanded="${isOpen ? 'true' : 'false'}" aria-label="Indicator definition" title="Definition &amp; unit">i</button>`;
    const boxHtml = isOpen ? `<div class="idv2-def-box" role="region" aria-label="Indicator definition">${inner}</div>` : '';
    return { btnHtml, boxHtml };
  }

  function renderTrendLineSvg(seriesList, ds, helpers) {
    // seriesList: [{ label, color, dashed, pts: [{ xIdx, label, val }] }], xLabels: [...]
    const allPts = [];
    seriesList.forEach((s) => s.pts.forEach((p) => { if (p.val != null) allPts.push(p.val); }));
    if (allPts.length < 2) return '';
    let minV = Math.min(...allPts);
    let maxV = Math.max(...allPts);
    if (minV === maxV) { minV -= 1; maxV += 1; }
    else {
      const m = (maxV - minV) * 0.16;
      minV = minV >= 0 ? Math.max(0, minV - m) : minV - m;
      maxV += m;
    }

    const totalX = seriesList.reduce((mx, s) => Math.max(mx, s.totalCols || 0), 1);
    const W = 320;
    const H = 94;
    const padL = 8;
    const padR = 8;
    const padT = 10;
    const padB = 20;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const toX = (idx) => totalX <= 1 ? padL + plotW / 2 : padL + (idx / (totalX - 1)) * plotW;
    const toY = (v) => padT + (1 - (v - minV) / Math.max(1e-9, maxV - minV)) * plotH;

    let grid = `<line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" class="idv2-tr-grid"/>`;
    grid += `<line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" class="idv2-tr-grid"/>`;

    let paths = '';
    seriesList.forEach((s) => {
      const valid = s.pts.filter((p) => p.val != null).sort((a, b) => a.xIdx - b.xIdx);
      if (!valid.length) return;
      const d = valid.map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(p.xIdx).toFixed(1)},${toY(p.val).toFixed(1)}`).join(' ');
      if (valid.length >= 2) {
        paths += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.dashed ? '1.6' : '2.2'}" ${s.dashed ? 'stroke-dasharray="4 3"' : ''} stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      valid.forEach((p, idx) => {
        const isLast = idx === valid.length - 1;
        const r = isLast ? 3.5 : 2.3;
        paths += `<circle cx="${toX(p.xIdx).toFixed(1)}" cy="${toY(p.val).toFixed(1)}" r="${r}" fill="${s.color}" />`;
      });
    });

    const firstLbl = seriesList[0] && seriesList[0].firstLabel;
    const lastLbl = seriesList[0] && seriesList[0].lastLabel;
    let xText = '';
    if (firstLbl) xText += `<text x="${padL}" y="${H - 4}" class="idv2-tr-lbl" text-anchor="start">${esc(firstLbl)}</text>`;
    if (lastLbl && lastLbl !== firstLbl) xText += `<text x="${W - padR}" y="${H - 4}" class="idv2-tr-lbl" text-anchor="end">${esc(lastLbl)}</text>`;

    return `<svg class="idv2-trend-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${grid}${paths}${xText}</svg>`;
  }

  function renderUrbanRuralBlock(ds, periodLabel, stateFid, natOnly, helpers, onNeedReload) {
    if (!ds || !helpers.getSiblings) return { html: '', usedSources: [] };
    const sibs = helpers.getSiblings(ds);
    const uDs = sibs && sibs.variants && sibs.variants.urban;
    const rDs = sibs && sibs.variants && sibs.variants.rural;
    if (!uDs || !rDs) return { html: '', usedSources: [] };

    const missingSeries = [uDs, rDs].filter((d) => !d.series);
    if (missingSeries.length) {
      missingSeries.forEach((d) => queueSeriesLoad(d, helpers, onNeedReload));
      return { html: '', usedSources: [] };
    }

    const uP = getPeriodObj(uDs, periodLabel);
    const rP = getPeriodObj(rDs, periodLabel);
    if (!uP || !rP) return { html: '', usedSources: [] };

    const natU = uP.national_value != null && Number.isFinite(Number(uP.national_value)) ? Number(uP.national_value) : null;
    const natR = rP.national_value != null && Number.isFinite(Number(rP.national_value)) ? Number(rP.national_value) : null;

    const valU = natOnly ? natU : ((uP.values && uP.values[stateFid] != null && uP.values[stateFid] !== '') ? Number(uP.values[stateFid]) : null);
    const valR = natOnly ? natR : ((rP.values && rP.values[stateFid] != null && rP.values[stateFid] !== '') ? Number(rP.values[stateFid]) : null);
    if (valU == null || valR == null || !Number.isFinite(valU) || !Number.isFinite(valR)) {
      return { html: '', usedSources: [] };
    }

    const gap = Math.abs(valU - valR);
    const gapNote = gap <= 1e-9
      ? 'Equal Urban and Rural values'
      : `Gap: ${fmtGap(gap, ds, helpers)} (${valU > valR ? 'Urban higher' : 'Rural higher'})`;

    const html = `
      <section class="idv2-block">
        <div class="idv2-sec-hdr">
          <span class="idv2-sec-title">Urban vs Rural</span>
          <span class="idv2-sec-note">${esc(gapNote)}</span>
        </div>
        <div class="idv2-ur-grid">
          <div class="idv2-ur-card">
            <span class="idv2-ur-k">Urban</span>
            <strong class="idv2-ur-v">${esc(fmtVal(valU, uDs, helpers))}</strong>
            ${!natOnly && natU != null ? `<span class="idv2-ur-ref">India: ${esc(fmtVal(natU, uDs, helpers))}</span>` : ''}
          </div>
          <div class="idv2-ur-card">
            <span class="idv2-ur-k">Rural</span>
            <strong class="idv2-ur-v">${esc(fmtVal(valR, rDs, helpers))}</strong>
            ${!natOnly && natR != null ? `<span class="idv2-ur-ref">India: ${esc(fmtVal(natR, rDs, helpers))}</span>` : ''}
          </div>
        </div>
      </section>`;
    return { html, usedSources: [] };
  }

  function resolveAboutDatasets(stateDatasets) {
    const list = stateDatasets || [];
    const firstId = list.length ? list[0].id : '';
    const lastId = list.length ? list[list.length - 1].id : '';
    const key = `${list.length}::${firstId}::${lastId}`;
    if (_aboutDsCacheMap && _aboutDsCacheKey === key) return _aboutDsCacheMap;
    const map = {};
    ABOUT_SPECS.forEach((spec) => {
      const ds = list.find((d) => (!d.variant || d.variant === 'total') && spec.test(norm(d.name)) && d.valueType === 'numeric')
        || list.find((d) => spec.test(norm(d.name)) && d.valueType === 'numeric');
      if (ds) map[spec.key] = ds;
    });
    _aboutDsCacheKey = key;
    _aboutDsCacheMap = map;
    return map;
  }

  function renderAboutPlaceBlock(stateDatasets, stateFid, stateName, isNational, helpers, onNeedReload) {
    const items = [];
    const resolvedMap = resolveAboutDatasets(stateDatasets);

    ABOUT_SPECS.forEach((spec) => {
      const ds = resolvedMap[spec.key];
      if (!ds) {
        items.push({ id: '', label: spec.label, year: '', valText: 'NA', indiaBracket: '', isNa: true });
        return;
      }
      if (!ds.series) {
        queueSeriesLoad(ds, helpers, onNeedReload);
        items.push({ id: ds.id, label: spec.label, year: '', valText: 'NA', indiaBracket: '', isNa: true });
        return;
      }

      const periods = (ds.series.periods || []).filter((p) => p && p.label && p.label !== 'Static')
        .slice()
        .sort((a, b) => (Number(b.sort) || 0) - (Number(a.sort) || 0));
      const allP = periods.length ? periods : (ds.series.periods || []);

      if (isNational) {
        const natP = allP.find((p) => p.national_value != null && Number.isFinite(Number(p.national_value)));
        if (!natP) {
          items.push({ id: ds.id, label: spec.label, year: '', valText: 'NA', indiaBracket: '', isNa: true });
          return;
        }
        items.push({
          id: ds.id,
          label: spec.label,
          year: natP.label === 'Static' ? '' : natP.label,
          valText: fmtVal(natP.national_value, ds, helpers),
          indiaBracket: '',
          isNa: false
        });
      } else {
        const stP = allP.find((p) => p.values && p.values[stateFid] != null && p.values[stateFid] !== '' && Number.isFinite(Number(p.values[stateFid])));
        if (!stP) {
          items.push({ id: ds.id, label: spec.label, year: '', valText: 'NA', indiaBracket: '', isNa: true });
          return;
        }
        const natSameOrLatest = (stP.national_value != null && Number.isFinite(Number(stP.national_value)))
          ? { val: stP.national_value, period: stP.label }
          : null;
        items.push({
          id: ds.id,
          label: spec.label,
          year: stP.label === 'Static' ? '' : stP.label,
          valText: fmtVal(stP.values[stateFid], ds, helpers),
          indiaBracket: natSameOrLatest ? `India: ${fmtVal(natSameOrLatest.val, ds, helpers)}` : '',
          isNa: false
        });
      }
    });

    const heading = isNational ? 'About India' : `About ${stateName || 'this state'}`;
    const html = `
      <section class="idv2-block">
        <div class="idv2-sec-hdr">
          <span class="idv2-sec-title">${esc(heading)}</span>
        </div>
        <div class="idv2-kpi-grid">
          ${items.map((it) => {
            if (it.isNa || !it.id) {
              return `
                <div class="idv2-kpi-card is-na">
                  <div class="idv2-kpi-top"><span class="idv2-kpi-k">${esc(it.label)}</span></div>
                  <strong class="idv2-kpi-v is-na">NA</strong>
                </div>`;
            }
            return `
              <button type="button" class="idv2-kpi-card" data-idv2-select-ind="${esc(it.id)}" title="Show ${esc(it.label)} on map">
                <div class="idv2-kpi-top">
                  <span class="idv2-kpi-k">${esc(it.label)}</span>
                  ${it.year ? `<span class="idv2-year-tag">${esc(it.year)}</span>` : ''}
                </div>
                <strong class="idv2-kpi-v">${esc(it.valText)}</strong>
                ${it.indiaBracket ? `<span class="idv2-kpi-ref">(${esc(it.indiaBracket)})</span>` : ''}
              </button>`;
          }).join('')}
        </div>
      </section>`;
    return { html };
  }

  function renderStateDistrictsExtremesBlock(ds, stateName, periodLabel, dir, isNeutral, opts, onNeedReload) {
    const { districtDatasets, districtFeatures, helpers } = opts;
    if (!ds || !helpers.matchDistrictDs) return '';
    if ((!districtDatasets || !districtDatasets.length) && helpers.ensureDistrictsReady) {
      if (!_districtsMetaRequested) {
        _districtsMetaRequested = true;
        Promise.resolve(helpers.ensureDistrictsReady()).then(() => scheduleNeedReload(onNeedReload));
      }
      return '';
    }
    const distDs = helpers.matchDistrictDs(ds, districtDatasets || []);
    if (!distDs || distDs.valueType === 'categorical') return '';
    if (!distDs.series) {
      queueSeriesLoad(distDs, helpers, onNeedReload);
      return '';
    }
    const periodObj = getPeriodObj(distDs, periodLabel);
    if (!periodObj || !periodObj.values || !Array.isArray(districtFeatures) || !districtFeatures.length) return '';

    const targetStateKey = helpers.canonStateFn(stateName);
    const rows = [];
    districtFeatures.forEach((df) => {
      const pState = helpers.canonStateFn(helpers.parentStateFn('districts', df));
      if (pState !== targetStateKey) return;
      const dfid = helpers.fidFn('districts', df);
      const raw = periodObj.values[dfid];
      if (raw == null || raw === '') return;
      const n = Number(raw);
      if (!Number.isFinite(n)) return;
      rows.push({ fid: dfid, name: helpers.featName('districts', df), val: n });
    });
    if (rows.length < 2) return '';

    const sorted = rows.slice().sort((a, b) => (dir === 'lower_better' ? a.val - b.val : b.val - a.val));
    const leftTitle = isNeutral ? 'Highest 5 Districts' : 'Best 5 Districts';
    const rightTitle = isNeutral ? 'Lowest 5 Districts' : 'Worst 5 Districts';
    let top5;
    let bot5;
    if (sorted.length >= 10) {
      top5 = sorted.slice(0, 5);
      bot5 = sorted.slice(-5).reverse();
    } else {
      const split = Math.ceil(sorted.length / 2);
      top5 = sorted.slice(0, split);
      bot5 = sorted.slice(split).reverse();
    }
    const mkRow = (r, idx, toneCls) => `
      <div class="idv2-dist-row">
        <span class="idv2-ext-name" title="${esc(r.name)}"><span class="idv2-ext-idx">${idx + 1}.</span>${esc(r.name)}</span>
        <strong class="${toneCls}">${esc(fmtVal(r.val, distDs, helpers))}</strong>
      </div>`;
    return `
      <section class="idv2-block">
        <div class="idv2-sec-hdr">
          <span class="idv2-sec-title">Districts in ${esc(stateName)}</span>
          <span class="idv2-sec-note">${rows.length} districts</span>
        </div>
        <div class="idv2-ext-grid">
          <div class="idv2-ext-col">
            <div class="idv2-ext-hdr ${isNeutral ? '' : 'is-good'}">${leftTitle}</div>
            ${top5.map((r, i) => mkRow(r, i, isNeutral ? '' : 'is-good')).join('')}
          </div>
          ${bot5.length ? `
            <div class="idv2-ext-col">
              <div class="idv2-ext-hdr ${isNeutral ? '' : 'is-bad'}">${rightTitle}</div>
              ${bot5.map((r, i) => mkRow(r, i, isNeutral ? '' : 'is-bad')).join('')}
            </div>` : ''}
        </div>
      </section>`;
  }

  function buildNationalHtml(opts) {
    const {
      ds,
      geoMode = 'states',
      allFeatures = [],
      scopedFeatures = [],
      stateScopeName = '',
      stateFeatures = [],
      stateDatasets = [],
      viewCtx,
      helpers,
      onNeedReload
    } = opts;
    if (!ds) {
      return '<div class="detail-empty-box"><strong>No indicator selected</strong>Select an indicator above to view details.</div>';
    }
    const isDistricts = geoMode === 'districts';
    const activeFeats = isDistricts ? (scopedFeatures.length ? scopedFeatures : allFeatures) : stateFeatures;
    const matchedStateDs = resolveMatchedStateDs(ds, geoMode, stateDatasets, helpers, onNeedReload);
    const dir = getDir(ds);
    const isNeutral = dir === 'neutral';
    const isCat = ds.valueType === 'categorical';
    const periodLabel = ds.year || '';
    const periodObj = getPeriodObj(ds, periodLabel);
    const stPeriodObj = matchedStateDs ? getPeriodObj(matchedStateDs, periodLabel) : null;
    const srcInfo = extractSourceInfo(periodObj, ds, stPeriodObj, matchedStateDs);

    // Find parent state fid if Districts view is scoped to one state (e.g. Rajasthan)
    let scopeStateFeat = null;
    let scopeStateFid = '';
    if (isDistricts && stateScopeName && helpers.canonStateFn) {
      const targetSk = helpers.canonStateFn(stateScopeName);
      scopeStateFeat = (stateFeatures || []).find((f) => helpers.canonStateFn(helpers.featName('states', f)) === targetSk) || null;
      if (scopeStateFeat) scopeStateFid = helpers.fidFn('states', scopeStateFeat);
    }

    let refRaw = null;
    let refLabel = 'India';
    if (isDistricts && stateScopeName) {
      refLabel = stateScopeName;
      refRaw = (stPeriodObj && stPeriodObj.values && scopeStateFid) ? stPeriodObj.values[scopeStateFid] : null;
    } else {
      refRaw = periodObj && periodObj.national_value != null && periodObj.national_value !== ''
        ? periodObj.national_value
        : (stPeriodObj ? stPeriodObj.national_value : null);
    }
    const hasNat = refRaw != null && refRaw !== '' && (isCat || Number.isFinite(Number(refRaw)));
    const natNum = (!isCat && hasNat) ? Number(refRaw) : null;

    const unitText = String(ds.unit || '').trim();
    const periodBadge = periodLabel && periodLabel !== 'Static' ? periodLabel : 'Static';
    const dirText = dirPlainLabel(dir);
    const infoUI = renderInfoButtonAndBox(ds, `nat::${geoMode}::${ds.id}`);

    const placeRows = isCat ? [] : getPeriodNumericPlaces(periodObj, activeFeats, geoMode, helpers);
    const covCnt = isCat
      ? (viewCtx ? viewCtx.matched : getPeriodNumericPlaces(periodObj, activeFeats, geoMode, helpers).length)
      : placeRows.length;
    const totalDenom = isDistricts
      ? (stateScopeName ? activeFeats.length : (allFeatures.length || 733))
      : 36;
    const covNoun = isDistricts ? 'districts' : 'states and UTs';

    // Trend + inline Headline change across surveys with national/scope reference value
    let trendHtml = '';
    let inlineChange = '';
    const refPeriodsAsc = isCat ? [] : getPeriodsAscWithNationalOrPlace(ds, null, matchedStateDs, scopeStateFid);
    if (!isCat && refPeriodsAsc.length >= 2) {
      const curIdx = refPeriodsAsc.findIndex((p) => p.label === periodLabel);
      const activeIdx = curIdx >= 0 ? curIdx : refPeriodsAsc.length - 1;
      const curP = refPeriodsAsc[activeIdx];
      const prevP = activeIdx > 0 ? refPeriodsAsc[activeIdx - 1] : null;
      const delta = prevP ? Number(curP.national_value) - Number(prevP.national_value) : null;
      const ow = outcomeArrowAndWord(delta, dir, 'change');
      if (delta != null) {
        const chArrow = Math.abs(delta) <= 1e-12 ? '→' : (delta > 0 ? '▲' : '▼');
        inlineChange = `<div class="idv2-hl-sub is-${ow.tone}">${chArrow} ${esc(fmtDiff(delta, ds, true, helpers))} since ${esc(prevP.label)}</div>`;
      }
      const svg = renderTrendLineSvg([{
        label: refLabel,
        color: '#14b8a6',
        dashed: false,
        totalCols: refPeriodsAsc.length,
        firstLabel: refPeriodsAsc[0].label,
        lastLabel: refPeriodsAsc[refPeriodsAsc.length - 1].label,
        pts: refPeriodsAsc.map((p, i) => ({ xIdx: i, label: p.label, val: Number(p.national_value) }))
      }], ds, helpers);
      trendHtml = `
        <section class="idv2-block">
          <div class="idv2-sec-hdr">
            <span class="idv2-sec-title">${esc(refLabel)} Trend (${esc(refPeriodsAsc[0].label)}–${esc(refPeriodsAsc[refPeriodsAsc.length - 1].label)})</span>
            ${delta != null ? `<span class="idv2-outcome is-${ow.tone}">${ow.arrow} ${esc(fmtDiff(delta, ds, true, helpers))} vs ${esc(prevP.label)} (${esc(ow.word)})</span>` : ''}
          </div>
          ${svg}
        </section>`;
    }

    const emptyNatMsg = (isDistricts && stateScopeName) ? `${stateScopeName} figure not recorded` : 'National figure not recorded';

    // Headline
    const headlineHtml = `
      <section class="idv2-headline">
        <div class="idv2-hl-top">
          <span class="idv2-hl-name">${esc(helpers.indName(ds))}</span>
          ${infoUI.btnHtml}
        </div>
        ${infoUI.boxHtml}
        <div class="idv2-hl-val-row">
          <strong class="idv2-hl-val ${hasNat ? '' : 'is-empty'}">${esc(hasNat ? fmtVal(refRaw, ds, helpers) : emptyNatMsg)}</strong>
          <div class="idv2-hl-badges">
            ${unitText && hasNat && unitText !== '%' ? `<span class="idv2-chip">${esc(unitText)}</span>` : ''}
            <span class="idv2-chip">${esc(periodBadge)}</span>
            ${dirText ? `<span class="idv2-chip is-dir">${esc(dirText)}</span>` : ''}
          </div>
        </div>
        ${inlineChange}
        <div class="idv2-hl-source">Source: ${srcInfo.url ? `<a href="${esc(srcInfo.url)}" target="_blank" rel="noopener noreferrer">${esc(srcInfo.text)}</a>` : esc(srcInfo.text)}${periodLabel && periodLabel !== 'Static' ? `, ${esc(periodLabel)}` : ''}</div>
        <div class="idv2-hl-coverage">Data for <strong>${covCnt}</strong> of ${totalDenom} ${covNoun}</div>
      </section>`;

    if (isCat) {
      const aboutRes = (!isDistricts || !stateScopeName || scopeStateFid)
        ? renderAboutPlaceBlock(stateDatasets, scopeStateFid || null, stateScopeName || 'India', !(isDistricts && scopeStateFid), helpers, onNeedReload)
        : { html: '' };
      const cats = (viewCtx && Array.isArray(viewCtx.categories)) ? viewCtx.categories : [];
      const catHtml = cats.length ? `
        <section class="idv2-block">
          <div class="idv2-sec-hdr"><span class="idv2-sec-title">Distribution</span></div>
          <div class="idv2-cat-list">${cats.slice(0, 8).map((c) => `
            <div class="idv2-bar-top">
              <span class="idv2-cat-lbl"><span class="idv2-dot" style="background:${esc((viewCtx.categoryColors && viewCtx.categoryColors[c.label]) || '#14b8a6')}"></span>${esc(c.label)}</span>
              <strong>${c.count} ${isDistricts ? 'districts' : 'states'}</strong>
            </div>`).join('')}
          </div>
        </section>` : '';
      return headlineHtml + catHtml + aboutRes.html;
    }

    const orderedBestToWorst = placeRows.slice().sort((a, b) => (dir === 'lower_better' ? a.val - b.val : b.val - a.val));
    const orderedDesc = placeRows.slice().sort((a, b) => b.val - a.val);
    const fmtPlaceLabel = (r) => (isDistricts && !stateScopeName && r.stateCode) ? `${r.name}, ${r.stateCode}` : r.name;

    // Places vs India / State
    let vsRefBarHtml = '';
    if (natNum != null && placeRows.length > 0) {
      let betterOrAbove = 0;
      let worseOrBelow = 0;
      let equalCnt = 0;
      placeRows.forEach((r) => {
        if (Math.abs(r.val - natNum) <= 1e-12) equalCnt++;
        else if (isNeutral) {
          if (r.val > natNum) betterOrAbove++;
          else worseOrBelow++;
        } else {
          const isBet = dir === 'lower_better' ? r.val < natNum : r.val > natNum;
          if (isBet) betterOrAbove++;
          else worseOrBelow++;
        }
      });
      const totCmp = Math.max(1, betterOrAbove + worseOrBelow);
      const bPct = (betterOrAbove / totCmp) * 100;
      const wPct = (worseOrBelow / totCmp) * 100;
      const leftWord = isNeutral ? `above ${refLabel}` : `better than ${refLabel}`;
      const rightWord = isNeutral ? `below ${refLabel}` : `worse than ${refLabel}`;
      vsRefBarHtml = `
        <section class="idv2-block">
          <div class="idv2-sec-hdr">
            <span class="idv2-sec-title">${isDistricts ? 'Districts' : 'States'} vs ${esc(refLabel)}</span>
            ${equalCnt ? `<span class="idv2-sec-note">${equalCnt} equal to ${esc(refLabel)}</span>` : ''}
          </div>
          <div class="idv2-split-labels">
            <span class="${isNeutral ? 'is-neu-a' : 'is-good'}"><strong>${betterOrAbove}</strong> ${esc(leftWord)}</span>
            <span class="${isNeutral ? 'is-neu-b' : 'is-bad'}"><strong>${worseOrBelow}</strong> ${esc(rightWord)}</span>
          </div>
          <div class="idv2-split-bar" aria-hidden="true">
            ${bPct > 0 ? `<span class="${isNeutral ? 'is-neu-a-bg' : 'is-good-bg'}" style="width:${bPct.toFixed(1)}%"></span>` : ''}
            ${wPct > 0 ? `<span class="${isNeutral ? 'is-neu-b-bg' : 'is-bad-bg'}" style="width:${wPct.toFixed(1)}%"></span>` : ''}
          </div>
        </section>`;
    }

    // Spread Across States / Districts
    let spreadHtml = '';
    if (orderedDesc.length >= 2) {
      const highR = orderedDesc[0];
      const lowR = orderedDesc[orderedDesc.length - 1];
      const gap = highR.val - lowR.val;
      spreadHtml = `
        <section class="idv2-block">
          <div class="idv2-sec-hdr">
            <span class="idv2-sec-title">Spread Across ${isDistricts ? 'Districts' : 'States'}</span>
            <span class="idv2-sec-note">Gap: <strong>${esc(fmtGap(gap, ds, helpers))}</strong></span>
          </div>
          <div class="idv2-spread-row">
            <button type="button" class="idv2-state-pill" data-idv2-state="${esc(highR.fid)}">
              <span class="idv2-sp-k">Highest · ${esc(fmtPlaceLabel(highR))}</span>
              <strong>${esc(fmtVal(highR.val, ds, helpers))}</strong>
            </button>
            <button type="button" class="idv2-state-pill" data-idv2-state="${esc(lowR.fid)}">
              <span class="idv2-sp-k">Lowest · ${esc(fmtPlaceLabel(lowR))}</span>
              <strong>${esc(fmtVal(lowR.val, ds, helpers))}</strong>
            </button>
          </div>
        </section>`;
    }

    // Urban vs Rural (side-by-side cards if available)
    const urRes = renderUrbanRuralBlock(ds, periodLabel, null, true, helpers, onNeedReload);

    // Best 5 and Worst 5 (or Highest 5 / Lowest 5 if Neutral)
    let extremesHtml = '';
    if (orderedBestToWorst.length >= 2) {
      const top5 = orderedBestToWorst.slice(0, 5);
      const rem = Math.max(0, orderedBestToWorst.length - 5);
      const bot5 = rem > 0 ? orderedBestToWorst.slice(-Math.min(5, rem)).reverse() : [];
      const leftTitle = isNeutral ? 'Highest 5' : 'Best 5';
      const rightTitle = isNeutral ? 'Lowest 5' : 'Worst 5';
      const mkBtn = (r, idx, toneCls) => `
        <button type="button" class="idv2-ext-row" data-idv2-state="${esc(r.fid)}" title="Inspect ${esc(fmtPlaceLabel(r))}">
          <span class="idv2-ext-name"><span class="idv2-ext-idx">${idx + 1}.</span>${esc(fmtPlaceLabel(r))}</span>
          <strong class="${toneCls}">${esc(fmtVal(r.val, ds, helpers))}</strong>
        </button>`;
      extremesHtml = `
        <section class="idv2-block">
          <div class="idv2-ext-grid">
            <div class="idv2-ext-col">
              <div class="idv2-ext-hdr ${isNeutral ? '' : 'is-good'}">${leftTitle}</div>
              ${top5.map((r, i) => mkBtn(r, i, isNeutral ? '' : 'is-good')).join('')}
            </div>
            ${bot5.length ? `
              <div class="idv2-ext-col">
                <div class="idv2-ext-hdr ${isNeutral ? '' : 'is-bad'}">${rightTitle}</div>
                ${bot5.map((r, i) => mkBtn(r, i, isNeutral ? '' : 'is-bad')).join('')}
              </div>` : ''}
          </div>
        </section>`;
    }

    // About India (or About <StateScope> when scoped to one state's districts)
    const aboutRes = (!isDistricts || !stateScopeName || scopeStateFid)
      ? renderAboutPlaceBlock(stateDatasets, scopeStateFid || null, stateScopeName || 'India', !(isDistricts && scopeStateFid), helpers, onNeedReload)
      : { html: '' };

    return headlineHtml + trendHtml + vsRefBarHtml + spreadHtml + urRes.html + extremesHtml + aboutRes.html;
  }

  function buildStateHtml(opts) {
    const {
      ds,
      geoMode = 'states',
      feat,
      stateName: placeName,
      allFeatures = [],
      stateFeatures = [],
      stateDatasets = [],
      districtDatasets = [],
      districtFeatures = [],
      helpers,
      onNeedReload
    } = opts;
    if (!ds || !feat) {
      return '<div class="detail-empty-box"><strong>No data available</strong></div>';
    }
    const isDistricts = geoMode === 'districts';
    const fid = helpers.fidFn(geoMode, feat);
    const parentStateName = isDistricts && helpers.parentStateFn ? helpers.parentStateFn('districts', feat) : '';
    const matchedStateDs = resolveMatchedStateDs(ds, geoMode, stateDatasets, helpers, onNeedReload);

    let parentStateFid = '';
    if (isDistricts && parentStateName && helpers.canonStateFn) {
      const pSk = helpers.canonStateFn(parentStateName);
      const pFeat = (stateFeatures || []).find((f) => helpers.canonStateFn(helpers.featName('states', f)) === pSk);
      if (pFeat) parentStateFid = helpers.fidFn('states', pFeat);
    }

    const dir = getDir(ds);
    const isNeutral = dir === 'neutral';
    const isCat = ds.valueType === 'categorical';
    const periodLabel = ds.year || '';
    const periodObj = getPeriodObj(ds, periodLabel);
    const stPeriodObj = matchedStateDs ? getPeriodObj(matchedStateDs, periodLabel) : null;
    const srcInfo = extractSourceInfo(periodObj, ds, stPeriodObj, matchedStateDs);

    const stRaw = periodObj && periodObj.values ? periodObj.values[fid] : null;
    const hasSt = stRaw != null && stRaw !== '' && (isCat || Number.isFinite(Number(stRaw)));
    const stNum = (!isCat && hasSt) ? Number(stRaw) : null;

    const natRaw = periodObj && periodObj.national_value != null && periodObj.national_value !== ''
      ? periodObj.national_value
      : (stPeriodObj ? stPeriodObj.national_value : null);
    const hasNat = natRaw != null && natRaw !== '' && (isCat || Number.isFinite(Number(natRaw)));
    const natNum = (!isCat && hasNat) ? Number(natRaw) : null;

    const pStRaw = (isDistricts && stPeriodObj && stPeriodObj.values && parentStateFid) ? stPeriodObj.values[parentStateFid] : null;
    const parentStateNum = (!isCat && pStRaw != null && pStRaw !== '' && Number.isFinite(Number(pStRaw))) ? Number(pStRaw) : null;

    const unitText = String(ds.unit || '').trim();
    const dirText = dirPlainLabel(dir);
    const infoUI = renderInfoButtonAndBox(ds, `pl::${geoMode}::${ds.id}`);

    // Inline Versus India line inside Headline
    let inlineVsIndia = '';
    if (!isCat && stNum != null && natNum != null) {
      const diff = stNum - natNum;
      const tone = isNeutral ? 'neutral' : outcomeTone(diff, dir);
      const natStr = fmtVal(natNum, ds, helpers);
      if (Math.abs(diff) <= 1e-12) {
        inlineVsIndia = `<div class="idv2-hl-sub is-${tone}">Equal to India (${esc(natStr)})</div>`;
      } else {
        const diffTxt = fmtDiff(Math.abs(diff), ds, false, helpers);
        const dirWord = diff > 0 ? 'above' : 'below';
        const arrow = diff > 0 ? '▲' : '▼';
        inlineVsIndia = `<div class="idv2-hl-sub is-${tone}">${arrow} ${esc(diffTxt)} ${dirWord} India (${esc(natStr)})</div>`;
      }
    }

    // Inline Versus Parent State line inside Headline (District View only)
    let inlineVsParent = '';
    if (isDistricts && !isCat && stNum != null && parentStateNum != null && parentStateName) {
      const diff = stNum - parentStateNum;
      const tone = isNeutral ? 'neutral' : outcomeTone(diff, dir);
      const psStr = fmtVal(parentStateNum, ds, helpers);
      if (Math.abs(diff) <= 1e-12) {
        inlineVsParent = `<div class="idv2-hl-sub is-${tone}">Equal to ${esc(parentStateName)} (${esc(psStr)})</div>`;
      } else {
        const diffTxt = fmtDiff(Math.abs(diff), ds, false, helpers);
        const dirWord = diff > 0 ? 'above' : 'below';
        const arrow = diff > 0 ? '▲' : '▼';
        inlineVsParent = `<div class="idv2-hl-sub is-${tone}">${arrow} ${esc(diffTxt)} ${dirWord} ${esc(parentStateName)} (${esc(psStr)})</div>`;
      }
    }

    // Period series for inline change + Trend chart
    const stPeriodsAsc = isCat ? [] : getPeriodsAscWithNationalOrPlace(ds, fid, matchedStateDs);
    const natByLabel = {};
    if (matchedStateDs && matchedStateDs.series && Array.isArray(matchedStateDs.series.periods)) {
      matchedStateDs.series.periods.forEach((p) => {
        if (p && p.label && p.national_value != null && Number.isFinite(Number(p.national_value))) {
          natByLabel[p.label] = Number(p.national_value);
        }
      });
    }
    const getPeriodNatNum = (p) => {
      if (p && p.national_value != null && p.national_value !== '' && Number.isFinite(Number(p.national_value))) {
        return Number(p.national_value);
      }
      return p && natByLabel[p.label] != null ? natByLabel[p.label] : null;
    };

    let inlineChange = '';
    let paceNote = '';
    if (!isCat && stPeriodsAsc.length >= 2) {
      const curIdx = stPeriodsAsc.findIndex((p) => p.label === periodLabel);
      const activeIdx = curIdx >= 0 ? curIdx : stPeriodsAsc.length - 1;
      const curP = stPeriodsAsc[activeIdx];
      const prevP = activeIdx > 0 ? stPeriodsAsc[activeIdx - 1] : null;
      const stDelta = prevP ? Number(curP.values[fid]) - Number(prevP.values[fid]) : null;
      const indCur = getPeriodNatNum(curP);
      const indPrev = prevP ? getPeriodNatNum(prevP) : null;
      const indDelta = (indCur != null && indPrev != null) ? (indCur - indPrev) : null;

      if (stDelta != null) {
        const stTone = outcomeTone(stDelta, dir);
        const stArrow = Math.abs(stDelta) <= 1e-12 ? '→' : (stDelta > 0 ? '▲' : '▼');
        const stDiffStr = fmtDiff(stDelta, ds, false, helpers);
        let indPart = '';
        if (indDelta != null) {
          const indArrow = Math.abs(indDelta) <= 1e-12 ? '→' : (indDelta > 0 ? '▲' : '▼');
          indPart = ` · India ${indArrow} ${fmtDiff(indDelta, ds, false, helpers)}`;
        }
        inlineChange = `<div class="idv2-hl-sub is-${stTone}">${stArrow} ${esc(stDiffStr)} since ${esc(prevP.label)}${esc(indPart)}</div>`;

        if (indDelta != null && !isNeutral) {
          const stGoodAmt = dir === 'lower_better' ? -stDelta : stDelta;
          const inGoodAmt = dir === 'lower_better' ? -indDelta : indDelta;
          let paceWord = '';
          if (stGoodAmt > 0 && inGoodAmt >= 0) {
            paceWord = stGoodAmt > inGoodAmt + 1e-9 ? 'Improved faster than India' : (stGoodAmt < inGoodAmt - 1e-9 ? 'Improved slower than India' : 'Matched India pace');
          } else if (stGoodAmt > 0 && inGoodAmt < 0) {
            paceWord = 'Improved while India worsened';
          } else if (stGoodAmt < 0 && inGoodAmt > 0) {
            paceWord = 'Worsened while India improved';
          } else if (stGoodAmt < 0) {
            paceWord = 'Worsened';
          }
          if (paceWord) paceNote = `<span class="idv2-outcome is-${stTone}">${esc(paceWord)}</span>`;
        }
      }
    }

    // Headline
    const headlineHtml = `
      <section class="idv2-headline">
        <div class="idv2-hl-top">
          <span class="idv2-hl-name">${esc(helpers.indName(ds))}${periodLabel && periodLabel !== 'Static' ? ` · ${esc(periodLabel)}` : ''}</span>
          ${infoUI.btnHtml}
        </div>
        ${infoUI.boxHtml}
        <div class="idv2-hl-val-row">
          <strong class="idv2-hl-val ${hasSt ? '' : 'is-empty'}">${esc(hasSt ? fmtVal(stRaw, ds, helpers) : 'No data for selected period')}</strong>
          <div class="idv2-hl-badges">
            ${unitText && hasSt && unitText !== '%' ? `<span class="idv2-chip">${esc(unitText)}</span>` : ''}
            ${dirText ? `<span class="idv2-chip is-dir">${esc(dirText)}</span>` : ''}
          </div>
        </div>
        ${inlineVsIndia}
        ${inlineVsParent}
        ${inlineChange}
        <div class="idv2-hl-source">Source: ${srcInfo.url ? `<a href="${esc(srcInfo.url)}" target="_blank" rel="noopener noreferrer">${esc(srcInfo.text)}</a>` : esc(srcInfo.text)}${periodLabel && periodLabel !== 'Static' ? `, ${esc(periodLabel)}` : ''}</div>
      </section>`;

    const rankFeats = isDistricts ? (allFeatures.length ? allFeatures : districtFeatures) : stateFeatures;

    if (isCat) {
      const nbrFeats = getBorderingFeatures(feat, rankFeats, geoMode, helpers.fidFn);
      const nbrRows = nbrFeats.map((nf) => {
        const nfid = helpers.fidFn(geoMode, nf);
        const nv = periodObj && periodObj.values ? periodObj.values[nfid] : null;
        return { fid: nfid, name: helpers.featName(geoMode, nf), val: nv };
      }).filter((x) => x.val != null && x.val !== '');
      const nbrHtml = nbrRows.length ? `
        <section class="idv2-block">
          <div class="idv2-sec-hdr"><span class="idv2-sec-title">Neighbouring ${isDistricts ? 'Districts' : 'States'}</span></div>
          <div class="idv2-nbr-grid">${nbrRows.map((nr) => `
            <button type="button" class="idv2-nbr-row" data-idv2-state="${esc(nr.fid)}">
              <span class="idv2-ext-name">${esc(nr.name)}</span>
              <strong>${esc(String(nr.val))}</strong>
            </button>`).join('')}
          </div>
        </section>` : '';
      const aboutRes = isDistricts
        ? { html: '' }
        : renderAboutPlaceBlock(stateDatasets, fid, placeName, false, helpers, onNeedReload);
      return headlineHtml + nbrHtml + aboutRes.html;
    }

    // Rank bar (State Rank or District Rank)
    let rankHtml = '';
    const placeRows = getPeriodNumericPlaces(periodObj, rankFeats, geoMode, helpers);
    if (!isNeutral && stNum != null && placeRows.length >= 2) {
      const sorted = placeRows.slice().sort((a, b) => (dir === 'lower_better' ? a.val - b.val : b.val - a.val));
      const bestVal = sorted[0].val;
      const worstVal = sorted[sorted.length - 1].val;
      let rank = 1;
      for (let i = 0; i < sorted.length; i++) {
        if (i > 0 && sorted[i].val !== sorted[i - 1].val) rank = i + 1;
        if (sorted[i].fid === fid) break;
      }
      const stIdx = sorted.findIndex((x) => x.fid === fid);
      const span = worstVal - bestVal;
      let stPos = sorted.length <= 1 ? 50 : (stIdx / (sorted.length - 1)) * 100;
      let indPos = null;
      if (Math.abs(span) > 1e-9) {
        stPos = Math.max(0, Math.min(100, ((stNum - bestVal) / span) * 100));
        if (natNum != null) {
          indPos = Math.max(0, Math.min(100, ((natNum - bestVal) / span) * 100));
        }
      }
      let stateRankSub = '';
      if (isDistricts && parentStateName && helpers.canonStateFn) {
        const pSk = helpers.canonStateFn(parentStateName);
        const sameStSorted = sorted.filter((r) => helpers.canonStateFn(r.parentState) === pSk);
        if (sameStSorted.length >= 2) {
          let sRk = 1;
          for (let i = 0; i < sameStSorted.length; i++) {
            if (i > 0 && sameStSorted[i].val !== sameStSorted[i - 1].val) sRk = i + 1;
            if (sameStSorted[i].fid === fid) break;
          }
          stateRankSub = ` · #${sRk} of ${sameStSorted.length} in ${parentStateName}`;
        }
      }
      rankHtml = `
        <section class="idv2-block">
          <div class="idv2-sec-hdr">
            <span class="idv2-sec-title">${isDistricts ? 'District Rank' : 'State Rank'}</span>
            <span class="idv2-rank-badge"><strong>#${rank}</strong> of ${sorted.length} ${isDistricts ? 'districts' : 'states'}${esc(stateRankSub)}</span>
          </div>
          <div class="idv2-rank-bar-wrap">
            <div class="idv2-rank-track">
              ${indPos != null ? `<span class="idv2-rank-india-mark" style="left:${indPos.toFixed(1)}%" title="India: ${esc(fmtVal(natNum, ds, helpers))}"><span class="idv2-rank-india-lbl">India</span></span>` : ''}
              <span class="idv2-rank-dot" style="left:${stPos.toFixed(1)}%" title="${esc(placeName)}: #${rank}"></span>
            </div>
            <div class="idv2-rank-ends">
              <span>Best (${esc(fmtVal(bestVal, ds, helpers))})</span>
              <span>Worst (${esc(fmtVal(worstVal, ds, helpers))})</span>
            </div>
          </div>
        </section>`;
    }

    // Trend (Place + India lines)
    let trendHtml = '';
    if (stPeriodsAsc.length >= 2) {
      const seriesForSvg = [{
        label: placeName,
        color: '#14b8a6',
        dashed: false,
        totalCols: stPeriodsAsc.length,
        firstLabel: stPeriodsAsc[0].label,
        lastLabel: stPeriodsAsc[stPeriodsAsc.length - 1].label,
        pts: stPeriodsAsc.map((p, i) => ({ xIdx: i, label: p.label, val: Number(p.values[fid]) }))
      }];
      const hasAnyInd = stPeriodsAsc.some((p) => getPeriodNatNum(p) != null);
      if (hasAnyInd) {
        seriesForSvg.push({
          label: 'India',
          color: '#94a3b8',
          dashed: true,
          totalCols: stPeriodsAsc.length,
          pts: stPeriodsAsc.map((p, i) => ({
            xIdx: i,
            label: p.label,
            val: getPeriodNatNum(p)
          }))
        });
      }
      const svg = renderTrendLineSvg(seriesForSvg, ds, helpers);
      trendHtml = `
        <section class="idv2-block">
          <div class="idv2-sec-hdr">
            <span class="idv2-sec-title">Trend (${esc(stPeriodsAsc[0].label)}–${esc(stPeriodsAsc[stPeriodsAsc.length - 1].label)})</span>
            ${hasAnyInd ? `<span class="idv2-tr-legend"><i style="background:#14b8a6"></i>${esc(placeName)}<i style="background:#94a3b8;margin-left:6px"></i>India</span>` : ''}
          </div>
          ${paceNote ? `<div class="idv2-tr-pace">${paceNote}</div>` : ''}
          ${svg}
        </section>`;
    }

    // Urban vs Rural
    const urRes = renderUrbanRuralBlock(ds, periodLabel, fid, false, helpers, onNeedReload);

    // Best & Worst 5 Districts inside State View (States mode only)
    const distHtml = !isDistricts
      ? renderStateDistrictsExtremesBlock(ds, placeName, periodLabel, dir, isNeutral, {
          districtDatasets,
          districtFeatures,
          helpers
        }, onNeedReload)
      : '';

    // Neighbouring States / Neighbouring Districts (2-column grid sharing polygon border)
    const nbrFeats = getBorderingFeatures(feat, rankFeats, geoMode, helpers.fidFn);
    const nbrRows = nbrFeats.map((nf) => {
      const nfid = helpers.fidFn(geoMode, nf);
      const raw = periodObj && periodObj.values ? periodObj.values[nfid] : null;
      const val = (raw != null && raw !== '' && Number.isFinite(Number(raw))) ? Number(raw) : null;
      const nm = helpers.featName(geoMode, nf);
      const pSt = isDistricts && helpers.parentStateFn ? helpers.parentStateFn('districts', nf) : '';
      const diffState = Boolean(isDistricts && parentStateName && pSt && helpers.canonStateFn && helpers.canonStateFn(pSt) !== helpers.canonStateFn(parentStateName));
      const sc = diffState && helpers.stateCodeByNameFn ? helpers.stateCodeByNameFn(pSt) : '';
      return { fid: nfid, name: sc ? `${nm}, ${sc}` : nm, val };
    }).filter((r) => r.val != null).sort((a, b) => (dir === 'lower_better' ? a.val - b.val : b.val - a.val));

    const nbrHtml = nbrRows.length ? `
      <section class="idv2-block">
        <div class="idv2-sec-hdr">
          <span class="idv2-sec-title">Neighbouring ${isDistricts ? 'Districts' : 'States'}</span>
          <span class="idv2-sec-note">Sharing a border</span>
        </div>
        <div class="idv2-nbr-grid">
          ${nbrRows.map((nr) => {
            const dVsMe = stNum != null ? (nr.val - stNum) : null;
            const tone = isNeutral || dVsMe == null ? 'neutral' : outcomeTone(dVsMe, dir);
            return `
              <button type="button" class="idv2-nbr-row" data-idv2-state="${esc(nr.fid)}" title="Inspect ${esc(nr.name)}">
                <span class="idv2-ext-name">${esc(nr.name)}</span>
                <strong class="${isNeutral ? '' : (tone === 'good' ? 'is-good' : (tone === 'bad' ? 'is-bad' : ''))}">${esc(fmtVal(nr.val, ds, helpers))}</strong>
              </button>`;
          }).join('')}
        </div>
      </section>` : '';

    // About <Place> (2x3 KPIs for States; hidden for individual Districts since no district KPI data exists)
    const aboutRes = isDistricts
      ? { html: '' }
      : renderAboutPlaceBlock(stateDatasets, fid, placeName, false, helpers, onNeedReload);

    return headlineHtml + rankHtml + trendHtml + urRes.html + distHtml + nbrHtml + aboutRes.html;
  }

  function render(opts) {
    const {
      container,
      activeDs,
      target,
      geoMode = 'states',
      allFeatures = [],
      scopedFeatures = [],
      stateScopeName = '',
      stateFeatures = [],
      stateDatasets = [],
      districtDatasets = [],
      districtFeatures = [],
      viewCtx,
      helpers,
      onSelectStateFid,
      onSelectFeatureFid,
      onSelectIndicatorId,
      onNeedReload
    } = opts || {};
    if (!container) return;
    if (!activeDs && !target) {
      container.innerHTML = `<div class="detail-empty-box"><strong>No indicator data</strong>Upload ${geoMode === 'districts' ? 'district' : 'state'} indicators in Database.</div>`;
      return;
    }

    const selectFn = onSelectFeatureFid || onSelectStateFid;
    const html = target
      ? buildStateHtml({
          ds: activeDs,
          geoMode,
          feat: target.feature,
          stateName: target.label,
          allFeatures: allFeatures.length ? allFeatures : (geoMode === 'districts' ? districtFeatures : stateFeatures),
          stateFeatures,
          stateDatasets,
          districtDatasets,
          districtFeatures,
          helpers,
          onNeedReload
        })
      : buildNationalHtml({
          ds: activeDs,
          geoMode,
          allFeatures: allFeatures.length ? allFeatures : (geoMode === 'districts' ? districtFeatures : stateFeatures),
          scopedFeatures,
          stateScopeName,
          stateFeatures,
          stateDatasets,
          viewCtx,
          helpers,
          onNeedReload
        });

    container.innerHTML = `<div class="idv2-root">${html}</div>`;

    container.querySelectorAll('[data-idv2-info]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const k = btn.dataset.idv2Info;
        _defOpenKey = (_defOpenKey === k) ? '' : k;
        render(opts);
      });
    });

    container.querySelectorAll('[data-idv2-state]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const fid = btn.dataset.idv2State;
        if (fid && selectFn) selectFn(fid);
      });
    });

    container.querySelectorAll('[data-idv2-select-ind]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.idv2SelectInd;
        if (id && onSelectIndicatorId) onSelectIndicatorId(id);
      });
    });
  }

  window.IndiaDetailsV2 = {
    render,
    hasDefinition(ds) {
      const def = parseDefinition(ds);
      return Boolean(def && def.means);
    },
    buildDefinitionInnerHtml,
    resetUi() {
      _defOpenKey = '';
    }
  };
})();
