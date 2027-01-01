/* Isolated Explore v2 extension:
 * 1. State & District NFHS Reportcard (National/State scorecard map, Biggest Improvements vs Worsenings, full NFHS table, Entity POV)
 * 2. Explore Trends -> State Table (pinned India row, inline change bars, rank movement, 3+ round sparklines, sort, search, region filter, CSV export, row hover/pin)
 * Behind state.exploreReportcardTest feature flag.
 */
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function cleanNumStr(n, maxDec = 1) {
    if (!Number.isFinite(n)) return '–';
    const dec = Math.abs(n) >= 1000 ? 0 : maxDec;
    return n.toFixed(dec).replace(/\.?0+$/, '');
  }

  function fmtSignedDelta(delta, ds, helpers) {
    if (delta == null || !Number.isFinite(delta)) return '–';
    if (Math.abs(delta) <= 1e-12) return ds && ds.unit === '%' ? '0 pp' : '0';
    const sign = delta > 0 ? '+' : '−';
    const abs = Math.abs(delta);
    const u = String((ds && ds.unit) || '').trim();
    if (u === '%') {
      return `${sign}${cleanNumStr(abs, 1)} pp`;
    }
    if (/^per\s+/i.test(u)) {
      return `${sign}${abs.toFixed(1)}`;
    }
    if (helpers && typeof helpers.formatDelta === 'function') {
      return helpers.formatDelta(delta, ds);
    }
    return `${sign}${cleanNumStr(abs, 1)}${u ? ` ${u}` : ''}`;
  }

  function fmtVsIndia(gap, ds, helpers) {
    if (gap == null || !Number.isFinite(gap)) return '–';
    if (Math.abs(gap) <= 1e-12) return '0';
    const sign = gap > 0 ? '+' : '−';
    const abs = Math.abs(gap);
    const u = String((ds && ds.unit) || '').trim();
    if (u === '%' || /^per\s+/i.test(u)) {
      return `${sign}${cleanNumStr(abs, 1)}`;
    }
    if (helpers && typeof helpers.formatDelta === 'function') {
      return helpers.formatDelta(gap, ds);
    }
    return `${sign}${cleanNumStr(abs, 1)}${u ? ` ${u}` : ''}`;
  }

  function outcomeTone(delta, dir) {
    if (dir === 'neutral' || delta == null || !Number.isFinite(delta) || Math.abs(delta) <= 1e-12) {
      return 'neutral';
    }
    if (dir === 'lower_better') return delta < 0 ? 'good' : 'bad';
    return delta > 0 ? 'good' : 'bad';
  }

  function toneDotHtml(tone) {
    if (tone === 'good') return '<span class="est-dot is-good" aria-hidden="true"></span>';
    if (tone === 'bad') return '<span class="est-dot is-bad" aria-hidden="true"></span>';
    return '<span class="est-dot is-neutral" aria-hidden="true"></span>';
  }

  function isNfhsIndicator(ds, geoLevel = 'states') {
    if (!ds || ds.valueType === 'categorical') return false;
    const rawPeriods = (ds.series && Array.isArray(ds.series.periods) && ds.series.periods)
      || (Array.isArray(ds.periods) && ds.periods)
      || [];
    for (let i = 0; i < rawPeriods.length; i++) {
      const p = rawPeriods[i];
      if (!p) continue;
      if (/\bnfhs/i.test(String(p.source || ''))) return true;
      if (Array.isArray(p.sources) && p.sources.some((s) => /\bnfhs/i.test(String(s || '')))) return true;
    }
    if (/\bnfhs/i.test(String(ds.source || ds.default_source || ''))) return true;
    if (geoLevel === 'districts') {
      const nfhsPeriods = new Set(['2005-06', '2015-16', '2019-21', '2023-24']);
      return rawPeriods.some((p) => p && nfhsPeriods.has(String(p.label || '').replace(/[–—−]/g, '-').trim()));
    }
    return false;
  }

  function buildRowSparklineSvg(points, lineColor) {
    const valid = points.filter((v) => v != null && Number.isFinite(v));
    if (valid.length < 2) return '<span class="est-dash">–</span>';
    const W = 74;
    const H = 22;
    const padX = 4;
    const padY = 3.5;
    let minV = Math.min(...valid);
    let maxV = Math.max(...valid);
    if (Math.abs(maxV - minV) < 1e-9) {
      minV -= 1;
      maxV += 1;
    }
    const coords = [];
    points.forEach((v, idx) => {
      if (v == null || !Number.isFinite(v)) return;
      const x = padX + (idx / Math.max(1, points.length - 1)) * (W - padX * 2);
      const y = padY + (1 - (v - minV) / (maxV - minV)) * (H - padY * 2);
      coords.push([x, y]);
    });
    if (coords.length < 2) return '<span class="est-dash">–</span>';
    const d = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const last = coords[coords.length - 1];
    return `
      <svg class="est-mini-spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
        <path d="${d}" fill="none" stroke="${esc(lineColor)}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2.2" fill="${esc(lineColor)}" />
      </svg>`;
  }

  function computeRanksForMap(valsMap, placePaths, dir) {
    const rows = [];
    (placePaths || []).forEach((sp) => {
      const raw = valsMap[sp.fid];
      if (raw == null || raw === '') return;
      const n = Number(raw);
      if (!Number.isFinite(n)) return;
      rows.push({ fid: sp.fid, val: n });
    });
    rows.sort((a, b) => (dir === 'lower_better' ? a.val - b.val : b.val - a.val));
    const rankByFid = {};
    let curRk = 0;
    let prev = null;
    rows.forEach((r, idx) => {
      if (idx === 0 || r.val !== prev) {
        curRk = idx + 1;
        prev = r.val;
      }
      rankByFid[r.fid] = { rank: curRk, total: rows.length };
    });
    return rankByFid;
  }

  function scoreColorForCount(count, maxCount, isLight) {
    if (!maxCount || count == null) return isLight ? '#e2e8f0' : '#1e293b';
    const ratio = Math.max(0, Math.min(1, count / maxCount));
    const stops = isLight
      ? ['#fca5a5', '#fdba74', '#fcd34d', '#5eead4', '#10b981', '#047857']
      : ['#991b1b', '#b45309', '#ca8a04', '#0f766e', '#059669', '#10b981'];
    const idx = Math.min(stops.length - 1, Math.round(ratio * (stops.length - 1)));
    return stops[idx];
  }

  function renderReportcard({
    shell,
    geoLevel = 'states',
    geoScope = '',
    datasets,
    placePaths,
    stateDatasets = [],
    statePaths = [],
    exploreState,
    helpers,
    callbacks
  }) {
    const isDist = geoLevel === 'districts';
    const unitPlural = isDist ? 'districts' : 'states';
    const unitCap = isDist ? 'District' : 'State';
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const borderStroke = isLight ? 'rgba(15, 23, 42, 0.36)' : 'rgba(226, 232, 240, 0.28)';

    // Filter NFHS directional indicators (exclude neutral & categorical)
    const sector = ['total', 'urban', 'rural'].includes(exploreState.rcSector) ? exploreState.rcSector : 'total';
    const nfhsAll = (datasets || []).filter((ds) => {
      if (!isNfhsIndicator(ds, geoLevel)) return false;
      const dir = helpers.getDir(ds);
      if (dir === 'neutral') return false;
      return true;
    });

    const availableSectors = new Set(nfhsAll.map((d) => helpers.getVariantInfo(d).variant || 'total'));
    const nfhsSector = nfhsAll.filter((ds) => (helpers.getVariantInfo(ds).variant || 'total') === sector);
    const activeList = nfhsSector.length
      ? nfhsSector
      : nfhsAll.filter((ds) => (helpers.getVariantInfo(ds).variant || 'total') === 'total');

    // Chronological rounds across filtered NFHS indicators
    const periodMap = new Map();
    activeList.forEach((ds) => {
      helpers.getPeriodsAsc(ds).forEach((p) => {
        if (!p || !p.label || p.label === 'Static') return;
        const prev = periodMap.get(p.label);
        if (!prev || (Number(p.sort) || 0) > prev.sort) {
          periodMap.set(p.label, { label: p.label, sort: Number(p.sort) || 0 });
        }
      });
    });
    const allRoundsAsc = Array.from(periodMap.values()).sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label));
    const roundLabels = allRoundsAsc.map((p) => p.label);

    let toP = roundLabels.includes(exploreState.rcToPeriod)
      ? exploreState.rcToPeriod
      : (roundLabels[roundLabels.length - 1] || '');
    let toIdx = roundLabels.indexOf(toP);
    let fromP = roundLabels.includes(exploreState.rcFromPeriod)
      ? exploreState.rcFromPeriod
      : (toIdx > 0 ? roundLabels[toIdx - 1] : (roundLabels[0] || ''));
    if (roundLabels.indexOf(fromP) >= roundLabels.indexOf(toP) && toIdx > 0) {
      fromP = roundLabels[toIdx - 1];
    }
    exploreState.rcToPeriod = toP;
    exploreState.rcFromPeriod = fromP;

    const selectedSp = exploreState.rcSelectedStateFid
      ? (placePaths || []).find((sp) => sp.fid === exploreState.rcSelectedStateFid) || null
      : null;
    if (!selectedSp && exploreState.rcSelectedStateFid) {
      exploreState.rcSelectedStateFid = '';
    }

    // Lookup helper for official State/India figure when in Districts mode
    const findStateFeatureForName = (stName) => {
      if (!stName || !statePaths.length) return null;
      const k = helpers.canonState ? helpers.canonState(stName) : String(stName).toLowerCase();
      return statePaths.find((sf) => (helpers.canonState ? helpers.canonState(sf.name) : sf.name.toLowerCase()) === k) || null;
    };
    const scopeStatePath = isDist && geoScope ? findStateFeatureForName(geoScope) : null;
    const scopeRefLabel = isDist ? (scopeStatePath ? scopeStatePath.name : 'India') : 'India';

    const getBenchmarkForPeriod = (ds, matchedStateDs, pLabel, valsMap, scopeOnlyArr) => {
      const pMeta = helpers.getPeriodMeta(ds, pLabel);
      if (!isDist) {
        if (pMeta && pMeta.national_value != null && pMeta.national_value !== '' && Number.isFinite(Number(pMeta.national_value))) {
          return { val: Number(pMeta.national_value), official: true };
        }
      } else if (matchedStateDs && matchedStateDs.series) {
        const stVm = helpers.getValuesMap(matchedStateDs, pLabel);
        const stMeta = helpers.getPeriodMeta(matchedStateDs, pLabel);
        if (scopeStatePath && stVm[scopeStatePath.fid] != null && stVm[scopeStatePath.fid] !== '' && Number.isFinite(Number(stVm[scopeStatePath.fid]))) {
          return { val: Number(stVm[scopeStatePath.fid]), official: true };
        }
        if (stMeta && stMeta.national_value != null && stMeta.national_value !== '' && Number.isFinite(Number(stMeta.national_value))) {
          return { val: Number(stMeta.national_value), official: true };
        }
      }
      if (scopeOnlyArr && scopeOnlyArr.length) {
        return { val: scopeOnlyArr.reduce((s, x) => s + x, 0) / scopeOnlyArr.length, official: false };
      }
      return { val: null, official: false };
    };

    const categoriesMap = new Map();

    // Analyze each NFHS indicator across From -> To and all rounds
    const indRecords = activeList.map((ds) => {
      const dir = helpers.getDir(ds);
      const cat = String(ds.category || 'Other').trim() || 'Other';
      categoriesMap.set(cat, (categoriesMap.get(cat) || 0) + 1);

      const matchedStateDs = isDist && helpers.matchStateDs
        ? helpers.matchStateDs(ds, stateDatasets)
        : null;

      const fromMap = fromP ? helpers.getValuesMap(ds, fromP) : {};
      const toMap = toP ? helpers.getValuesMap(ds, toP) : {};
      const hasFromTo = Boolean(fromP && toP && fromP !== toP && Object.keys(fromMap).length && Object.keys(toMap).length);

      const stateDeltasByFid = {};
      let placesImp = 0;
      let placesWor = 0;
      let placesFlat = 0;
      const fromScopeNums = [];
      const toScopeNums = [];

      (placePaths || []).forEach((sp) => {
        const rf = fromMap[sp.fid];
        const rt = toMap[sp.fid];
        const nf = (rf != null && rf !== '' && Number.isFinite(Number(rf))) ? Number(rf) : null;
        const nt = (rt != null && rt !== '' && Number.isFinite(Number(rt))) ? Number(rt) : null;
        if (nf != null) fromScopeNums.push(nf);
        if (nt != null) toScopeNums.push(nt);
        if (!hasFromTo || nf == null || nt == null) return;
        const d = nt - nf;
        const tone = outcomeTone(d, dir);
        stateDeltasByFid[sp.fid] = { fromVal: nf, toVal: nt, delta: d, tone };
        if (tone === 'good') placesImp++;
        else if (tone === 'bad') placesWor++;
        else placesFlat++;
      });

      const bFrom = fromP ? getBenchmarkForPeriod(ds, matchedStateDs, fromP, fromMap, fromScopeNums) : { val: null, official: false };
      const bTo = toP ? getBenchmarkForPeriod(ds, matchedStateDs, toP, toMap, toScopeNums) : { val: null, official: false };
      const natFrom = bFrom.val;
      const natTo = bTo.val;
      const natOfficial = bTo.official;
      const natDelta = (hasFromTo && natFrom != null && natTo != null) ? (natTo - natFrom) : null;

      const toRanks = toP && Object.keys(toMap).length ? computeRanksForMap(toMap, placePaths, dir) : {};
      const fromRanks = fromP && Object.keys(fromMap).length ? computeRanksForMap(fromMap, placePaths, dir) : {};

      const roundValues = {};
      allRoundsAsc.forEach((p) => {
        const vm = helpers.getValuesMap(ds, p.label);
        const sNums = (placePaths || [])
          .map((sp) => vm[sp.fid])
          .filter((x) => x != null && x !== '' && Number.isFinite(Number(x)))
          .map(Number);
        const b = getBenchmarkForPeriod(ds, matchedStateDs, p.label, vm, sNums);
        roundValues[p.label] = {
          nat: b.val,
          natOfficial: b.official,
          stateVal: selectedSp && vm[selectedSp.fid] != null && vm[selectedSp.fid] !== '' && Number.isFinite(Number(vm[selectedSp.fid]))
            ? Number(vm[selectedSp.fid])
            : null
        };
      });

      const natTone = outcomeTone(natDelta, dir);
      const natDirMag = natDelta != null ? (dir === 'lower_better' ? -natDelta : natDelta) : null;

      return {
        ds,
        name: helpers.indName(ds),
        cat,
        dir,
        hasFromTo,
        natFrom,
        natTo,
        natDelta,
        natOfficial,
        natTone,
        natDirMag,
        stateDeltasByFid,
        placesImp,
        placesWor,
        placesFlat,
        toRanks,
        fromRanks,
        roundValues
      };
    });

    const comparableInds = indRecords.filter((r) => r.hasFromTo);

    // Per-place improvement score summary across comparable NFHS indicators
    const placeScoreMap = {};
    let maxPlaceImp = 0;
    (placePaths || []).forEach((sp) => {
      let imp = 0;
      let wor = 0;
      let flat = 0;
      let comp = 0;
      const topImp = [];
      const topWor = [];
      comparableInds.forEach((rec) => {
        const sd = rec.stateDeltasByFid[sp.fid];
        if (!sd) return;
        comp++;
        const dirMag = rec.dir === 'lower_better' ? -sd.delta : sd.delta;
        if (sd.tone === 'good') {
          imp++;
          topImp.push({ name: rec.name, delta: sd.delta, ds: rec.ds, dirMag });
        } else if (sd.tone === 'bad') {
          wor++;
          topWor.push({ name: rec.name, delta: sd.delta, ds: rec.ds, dirMag: -dirMag });
        } else {
          flat++;
        }
      });
      topImp.sort((a, b) => b.dirMag - a.dirMag);
      topWor.sort((a, b) => b.dirMag - a.dirMag);
      if (imp > maxPlaceImp) maxPlaceImp = imp;
      placeScoreMap[sp.fid] = {
        fid: sp.fid,
        name: sp.name,
        parentState: sp.parentState || '',
        imp,
        wor,
        flat,
        comp,
        topImp,
        topWor
      };
    });

    // Left Map SVG polygons
    const polyStrokeW = placePaths.length > 250 ? '0.38' : (placePaths.length > 80 ? '0.65' : '0.9');
    const polysHtml = (placePaths || []).map((sp) => {
      const sc = placeScoreMap[sp.fid];
      const count = sc && sc.comp > 0 ? sc.imp : null;
      const fill = scoreColorForCount(count, Math.max(1, maxPlaceImp), isLight);
      const isSel = selectedSp && selectedSp.fid === sp.fid;
      const cls = `explore-state-poly erc-map-poly${isSel ? ' is-selected' : ''}${selectedSp && !isSel ? ' is-muted' : ''}`;
      return `<path class="${cls}" data-fid="${esc(sp.fid)}" d="${sp.d}" fill="${esc(fill)}" stroke="${borderStroke}" stroke-width="${isSel ? '1.8' : polyStrokeW}"/>`;
    }).join('');

    // Biggest Improvements vs Biggest Worsenings
    const improvedCards = [];
    const worsenedCards = [];
    const missingCount = indRecords.length - comparableInds.length;

    if (selectedSp) {
      comparableInds.forEach((rec) => {
        const sd = rec.stateDeltasByFid[selectedSp.fid];
        if (!sd) return;
        const rkTo = rec.toRanks[selectedSp.fid];
        const rkFrom = rec.fromRanks[selectedSp.fid];
        const rkDiff = (rkTo && rkFrom) ? (rkFrom.rank - rkTo.rank) : null;
        const dirMag = rec.dir === 'lower_better' ? -sd.delta : sd.delta;
        const entry = {
          ds: rec.ds,
          name: rec.name,
          dir: rec.dir,
          fromVal: sd.fromVal,
          toVal: sd.toVal,
          delta: sd.delta,
          tone: sd.tone,
          dirMag,
          metaRight: rkTo
            ? `Rank #${rkTo.rank}/${rkTo.total}${rkDiff ? (rkDiff > 0 ? ` (▲${rkDiff})` : ` (▼${Math.abs(rkDiff)})`) : ''}`
            : ''
        };
        if (sd.tone === 'good') improvedCards.push(entry);
        else if (sd.tone === 'bad') worsenedCards.push(entry);
      });
      improvedCards.sort((a, b) => b.dirMag - a.dirMag);
      worsenedCards.sort((a, b) => a.dirMag - b.dirMag);
    } else {
      comparableInds.forEach((rec) => {
        if (rec.natDelta == null) return;
        const entry = {
          ds: rec.ds,
          name: rec.name,
          dir: rec.dir,
          fromVal: rec.natFrom,
          toVal: rec.natTo,
          delta: rec.natDelta,
          tone: rec.natTone,
          dirMag: rec.natDirMag,
          metaRight: `${rec.placesImp} ${unitPlural} improved · ${rec.placesWor} worsened`
        };
        if (rec.natTone === 'good') improvedCards.push(entry);
        else if (rec.natTone === 'bad') worsenedCards.push(entry);
      });
      improvedCards.sort((a, b) => b.dirMag - a.dirMag);
      worsenedCards.sort((a, b) => a.dirMag - b.dirMag);
    }

    const scopePovLabel = selectedSp ? selectedSp.name : (geoScope ? `${geoScope} Districts` : 'India');
    const renderMoverCard = (item, kindCls) => {
      const valFrom = item.fromVal != null ? helpers.formatValue(item.fromVal, item.ds) : '–';
      const valTo = item.toVal != null ? helpers.formatValue(item.toVal, item.ds) : '–';
      const deltaStr = fmtSignedDelta(item.delta, item.ds, helpers);
      const dirTxt = item.dir === 'lower_better' ? 'Lower is better' : 'Higher is better';
      return `
        <button type="button" class="erc-mover-card ${kindCls}" data-erc-open-ind="${esc(item.ds.id)}" title="Open ${esc(item.name)} in Trends">
          <div class="erc-mover-top">
            <span class="erc-mover-name">${esc(item.name)}</span>
            <strong class="erc-mover-delta ${kindCls}">${esc(deltaStr)}</strong>
          </div>
          <div class="erc-mover-sub">
            <span>${esc(fromP)}: ${esc(valFrom)} → ${esc(toP)}: <strong>${esc(valTo)}</strong></span>
            <span>${esc(item.metaRight || dirTxt)}</span>
          </div>
        </button>`;
    };

    const splitMoversHtml = `
      <div class="erc-split-grid">
        <div class="erc-mover-col">
          <div class="erc-col-hdr is-good">
            <h3>Biggest Improvements (${improvedCards.length})</h3>
            <span>${esc(scopePovLabel)} · ${esc(fromP)} → ${esc(toP)}</span>
          </div>
          <div class="erc-mover-list">
            ${improvedCards.length
              ? improvedCards.map((it) => renderMoverCard(it, 'is-good')).join('')
              : '<div class="erc-empty-note">No NFHS indicators showed improvement in this period.</div>'}
          </div>
        </div>
        <div class="erc-mover-col">
          <div class="erc-col-hdr is-bad">
            <h3>Biggest Worsenings (${worsenedCards.length})</h3>
            <span>${esc(scopePovLabel)} · ${esc(fromP)} → ${esc(toP)}</span>
          </div>
          <div class="erc-mover-list">
            ${worsenedCards.length
              ? worsenedCards.map((it) => renderMoverCard(it, 'is-bad')).join('')
              : '<div class="erc-empty-note">No NFHS indicators worsened in this period.</div>'}
          </div>
        </div>
      </div>`;

    const selectedScore = selectedSp ? placeScoreMap[selectedSp.fid] : null;
    const totalComparable = comparableInds.length;
    const allPlacesSorted = Object.values(placeScoreMap)
      .filter((s) => s.comp > 0)
      .sort((a, b) => (b.imp - a.imp) || (a.wor - b.wor) || a.name.localeCompare(b.name));

    const summaryCardHtml = selectedSp ? `
      <div class="erc-pov-card">
        <div class="erc-pov-hdr">
          <div>
            <span class="erc-pov-eyebrow">${isDist ? `DISTRICT REPORTCARD · ${(selectedSp.parentState || 'NFHS').toUpperCase()}` : 'STATE REPORTCARD · NFHS'}</span>
            <h2 class="erc-pov-title">${esc(selectedSp.name)}${isDist && selectedSp.parentState ? ` <span class="erc-sub-st">(${esc(selectedSp.parentState)})</span>` : ''}</h2>
          </div>
          <div class="erc-pov-actions">
            <button type="button" class="btn btn-sm btn-ghost" id="erc-clear-state-btn">← ${esc(geoScope || 'All India')}</button>
            <button type="button" class="btn btn-sm btn-primary" id="erc-goto-trends-btn">View in Trends →</button>
          </div>
        </div>
        <div class="erc-kpi-row">
          <div class="erc-kpi">
            <span class="erc-kpi-k">Indicators Improved</span>
            <strong class="erc-kpi-v is-good">${selectedScore.imp} / ${selectedScore.comp}</strong>
            <span class="erc-kpi-s">${esc(fromP)} → ${esc(toP)}</span>
          </div>
          <div class="erc-kpi">
            <span class="erc-kpi-k">Worsened</span>
            <strong class="erc-kpi-v ${selectedScore.wor > 0 ? 'is-bad' : ''}">${selectedScore.wor}</strong>
            <span class="erc-kpi-s">${selectedScore.flat ? `${selectedScore.flat} unchanged` : `of ${selectedScore.comp} tracked`}</span>
          </div>
          <div class="erc-kpi">
            <span class="erc-kpi-k">Top Improvement</span>
            <strong class="erc-kpi-v is-good">${selectedScore.topImp[0] ? esc(fmtSignedDelta(selectedScore.topImp[0].delta, selectedScore.topImp[0].ds, helpers)) : '–'}</strong>
            <span class="erc-kpi-s">${selectedScore.topImp[0] ? esc(selectedScore.topImp[0].name) : 'None'}</span>
          </div>
          <div class="erc-kpi">
            <span class="erc-kpi-k">All NFHS Tracked</span>
            <strong class="erc-kpi-v">${indRecords.length}</strong>
            <span class="erc-kpi-s">${missingCount > 0 ? `${missingCount} lack ${esc(toP)} data` : 'Full round match'}</span>
          </div>
        </div>
      </div>` : `
      <div class="erc-pov-card">
        <div class="erc-pov-hdr">
          <div>
            <span class="erc-pov-eyebrow">${isDist ? `${(geoScope || 'ALL INDIA').toUpperCase()} DISTRICT SCORECARD` : 'ALL INDIA NFHS SCORECARD'}</span>
            <h2 class="erc-pov-title">${esc(scopePovLabel)} Performance (${esc(fromP)} → ${esc(toP)})</h2>
          </div>
        </div>
        <div class="erc-kpi-row">
          <div class="erc-kpi">
            <span class="erc-kpi-k">${esc(scopeRefLabel)} Improved</span>
            <strong class="erc-kpi-v is-good">${improvedCards.length} / ${comparableInds.length}</strong>
            <span class="erc-kpi-s">Directional NFHS (${esc(sector)})</span>
          </div>
          <div class="erc-kpi">
            <span class="erc-kpi-k">${esc(scopeRefLabel)} Worsened</span>
            <strong class="erc-kpi-v ${worsenedCards.length > 0 ? 'is-bad' : ''}">${worsenedCards.length}</strong>
            <span class="erc-kpi-s">${esc(fromP)} → ${esc(toP)}</span>
          </div>
          <div class="erc-kpi">
            <span class="erc-kpi-k">Most Improved ${unitCap}s</span>
            <strong class="erc-kpi-v is-good">${allPlacesSorted[0] ? `${allPlacesSorted[0].imp}/${allPlacesSorted[0].comp}` : '–'}</strong>
            <span class="erc-kpi-s">${allPlacesSorted.slice(0, 2).map((s) => esc(s.name)).join(', ') || '–'}</span>
          </div>
          <div class="erc-kpi">
            <span class="erc-kpi-k">NFHS Coverage</span>
            <strong class="erc-kpi-v">${indRecords.length} indicators</strong>
            <span class="erc-kpi-s">${placePaths.length} ${unitPlural} · ${allRoundsAsc.length} rounds</span>
          </div>
        </div>
        <div class="erc-map-hint">Hover any ${unitCap.toLowerCase()} for its NFHS improvement score, or click to switch into <strong>${unitCap} POV</strong>.</div>
      </div>`;

    // Bottom Full NFHS Table
    const roundHeadersHtml = allRoundsAsc.map((p) => `<th class="num">${esc(p.label)}</th>`).join('');
    const fullTableRowsHtml = indRecords.map((rec) => {
      const roundCells = allRoundsAsc.map((p) => {
        const rv = rec.roundValues[p.label];
        const v = selectedSp ? rv.stateVal : rv.nat;
        return `<td class="num">${v != null ? esc(helpers.formatValue(v, rec.ds)) : '<span class="est-dash">–</span>'}</td>`;
      }).join('');

      let chgCell = '<td class="num"><span class="est-dash">–</span></td>';
      if (rec.hasFromTo) {
        const sd = selectedSp ? rec.stateDeltasByFid[selectedSp.fid] : { delta: rec.natDelta, tone: rec.natTone };
        if (sd && sd.delta != null) {
          chgCell = `<td class="num est-chg-${sd.tone}">${toneDotHtml(sd.tone)}<strong>${esc(fmtSignedDelta(sd.delta, rec.ds, helpers))}</strong></td>`;
        }
      }

      let extraCols = '';
      if (selectedSp) {
        const rvTo = rec.roundValues[toP];
        const natLatest = rvTo && rvTo.nat != null ? rvTo.nat : null;
        const stLatest = rvTo && rvTo.stateVal != null ? rvTo.stateVal : null;
        const vsGap = (stLatest != null && natLatest != null) ? (stLatest - natLatest) : null;
        const vsTone = outcomeTone(vsGap, rec.dir);
        const rkTo = rec.toRanks[selectedSp.fid];
        const rkFrom = rec.fromRanks[selectedSp.fid];
        const rkDiff = (rkTo && rkFrom) ? (rkFrom.rank - rkTo.rank) : null;
        let rkHtml = '<span class="est-dash">–</span>';
        if (rkTo) {
          const mvHtml = rkDiff == null
            ? ''
            : (rkDiff > 0 ? ` <span class="est-mv-up">(▲${rkDiff})</span>`
              : (rkDiff < 0 ? ` <span class="est-mv-dn">(▼${Math.abs(rkDiff)})</span>` : ' <span class="est-mv-flat">(–)</span>'));
          rkHtml = `<strong>#${rkTo.rank}</strong>/${rkTo.total}${mvHtml}`;
        }
        extraCols = `
          <td class="num">${natLatest != null ? esc(helpers.formatValue(natLatest, rec.ds)) : '<span class="est-dash">–</span>'}</td>
          <td class="num est-chg-${vsTone}">${vsGap != null ? `${toneDotHtml(vsTone)}${esc(fmtVsIndia(vsGap, rec.ds, helpers))}` : '<span class="est-dash">–</span>'}</td>
          <td class="num">${rkHtml}</td>`;
      } else {
        extraCols = rec.hasFromTo
          ? `<td class="num"><span class="est-good-txt">${rec.placesImp} ▲</span> · <span class="est-bad-txt">${rec.placesWor} ▼</span></td>`
          : '<td class="num"><span class="est-dash">–</span></td>';
      }

      const dirTxt = rec.dir === 'lower_better' ? 'Lower is better' : 'Higher is better';
      const dirCls = rec.dir === 'lower_better' ? 'is-lower' : 'is-higher';
      return `
        <tr class="erc-table-row" data-erc-open-ind="${esc(rec.ds.id)}" data-erc-cat="${esc(rec.cat)}" data-erc-search="${esc(`${rec.name} ${rec.cat}`.toLowerCase())}" title="Click to open ${esc(rec.name)} in Trends">
          <td class="esc-ind-cell">
            <div class="esc-ind-name">${esc(rec.name)}</div>
            <div class="esc-meta-line">
              <span>${esc(rec.cat)}</span>
              <span class="esc-sep">·</span>
              <span class="esc-dir-txt ${dirCls}">${esc(dirTxt)}</span>
            </div>
          </td>
          ${roundCells}
          ${chgCell}
          ${extraCols}
        </tr>`;
    }).join('');

    // Topbar Controls
    const fromOpts = roundLabels.slice(0, Math.max(1, roundLabels.length - 1))
      .map((l) => `<option value="${esc(l)}" ${l === fromP ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const toOpts = roundLabels.slice(Math.min(1, roundLabels.length - 1))
      .map((l) => `<option value="${esc(l)}" ${l === toP ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const placeOpts = `<option value="" ${!selectedSp ? 'selected' : ''}>${esc(isDist ? (geoScope ? `All ${geoScope} (${placePaths.length} Districts)` : `All India (${placePaths.length} Districts)`) : 'All India (National POV)')}</option>` +
      (placePaths || []).slice().sort((a, b) => a.name.localeCompare(b.name))
        .map((sp) => `<option value="${esc(sp.fid)}" ${selectedSp && selectedSp.fid === sp.fid ? 'selected' : ''}>${esc(sp.name)}${isDist && !geoScope && sp.parentState ? ` (${sp.parentState})` : ''}</option>`).join('');

    const showSectorBar = availableSectors.size > 1;
    const sectorHtml = showSectorBar
      ? `<div class="segmented" role="group" aria-label="NFHS Sector">${['total', 'urban', 'rural'].map((sk) =>
          `<button type="button" class="seg-btn ${sector === sk ? 'active' : ''}" data-erc-sector="${sk}" ${availableSectors.has(sk) ? '' : 'disabled'}>${sk.charAt(0).toUpperCase() + sk.slice(1)}</button>`
        ).join('')}</div>`
      : '';

    const legendRampColors = isLight
      ? ['#fca5a5', '#fdba74', '#fcd34d', '#5eead4', '#10b981', '#047857']
      : ['#991b1b', '#b45309', '#ca8a04', '#0f766e', '#059669', '#10b981'];
    const legendHtml = `
      <div class="explore-shared-legend">
        <span>0 improved</span>
        <div class="explore-legend-ramp" style="grid-template-columns:repeat(${legendRampColors.length},1fr)">
          ${legendRampColors.map((c) => `<span style="background:${c}"></span>`).join('')}
        </div>
        <span>${maxPlaceImp} / ${totalComparable} improved</span>
      </div>`;

    const geoScopeSelect = isDist && helpers.resolveGeoSelectHtml
      ? helpers.resolveGeoSelectHtml('districts', geoScope, '')
      : '';

    const dummyDs = activeList[0] || (datasets && datasets[0]);
    const topbarHtml = helpers.buildTopbarHtml({
      geoLevel,
      expMode: 'reportcard',
      ds: dummyDs,
      legendHtml,
      eyebrow: selectedSp
        ? `Explore · ${unitCap} Reportcard · ${selectedSp.name}`
        : (isDist ? `Explore · ${geoScope || 'All India'} Districts NFHS Reportcard` : 'Explore · India NFHS Reportcard'),
      customTitle: selectedSp
        ? `${selectedSp.name} Reportcard`
        : (isDist ? `${geoScope ? `${geoScope} Districts` : 'India Districts'} NFHS Reportcard` : 'India NFHS Health & Development Reportcard'),
      geoSelectHtml: `${geoScopeSelect}<select class="explore-select" id="erc-state-select" aria-label="Select ${unitCap} POV">${placeOpts}</select>`,
      sectorHtml,
      indSelectHtml: `
        <div class="explore-controls">
          <span style="font-size:12px;color:var(--text-3)">From</span>
          <select class="explore-select" id="erc-from-select" aria-label="NFHS From Round">${fromOpts}</select>
          <span style="font-size:12px;color:var(--text-3)">To</span>
          <select class="explore-select" id="erc-to-select" aria-label="NFHS To Round">${toOpts}</select>
        </div>`
    });

    const tblCatOpts = `<option value="">All Categories (${indRecords.length})</option>` +
      Array.from(categoriesMap.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([cName, cnt]) => `<option value="${esc(cName)}">${esc(cName)} (${cnt})</option>`).join('');

    shell.innerHTML = `
      ${topbarHtml}
      <div class="erc-hero-grid">
        <div class="explore-map-card erc-map-card">
          <div class="explore-map-hdr">
            <span style="font-size:12.5px;font-weight:700;color:var(--text)">NFHS Improvement Map (${esc(fromP)} → ${esc(toP)})</span>
            <div class="explore-map-meta"><strong>${totalComparable}</strong><span>comparable metrics</span></div>
          </div>
          <div class="explore-map-svg-wrap erc-map-svg-wrap">
            <svg class="explore-map-svg" viewBox="0 0 400 416" xmlns="http://www.w3.org/2000/svg">${polysHtml}</svg>
          </div>
        </div>
        <div class="erc-hero-right">
          ${summaryCardHtml}
        </div>
      </div>

      <section class="explore-section">
        <div class="explore-sec-hdr">
          <div>
            <h2 class="explore-sec-title">${esc(scopePovLabel)}: Biggest Improvements vs Biggest Worsenings (${esc(fromP)} → ${esc(toP)})</h2>
            <div class="explore-sec-sub">Directional NFHS indicators only (higher is good / higher is bad; neutral metrics excluded). Click any indicator to inspect in Trends.</div>
          </div>
        </div>
        ${splitMoversHtml}
      </section>

      <section class="explore-section">
        <div class="explore-sec-hdr est-hdr">
          <div>
            <h2 class="explore-sec-title">All NFHS Indicators &amp; Survey Rounds <span class="esc-count-badge" id="erc-tbl-count">${indRecords.length} indicators</span></h2>
            <div class="explore-sec-sub">${esc(scopePovLabel)} · all ${indRecords.length} directional NFHS indicators across every available round</div>
          </div>
          ${indRecords.length > 12 ? `
            <div class="explore-controls est-controls">
              <select class="explore-select" id="erc-tbl-cat" aria-label="Filter NFHS table by category">${tblCatOpts}</select>
              <input type="search" class="est-search-input" id="erc-tbl-search" placeholder="Search NFHS indicators..." aria-label="Search NFHS indicators" />
            </div>` : ''}
        </div>
        <div class="explore-cmp-table-wrap esc-full-wrap">
          <table class="explore-cmp-table erc-all-table esc-full-table">
            <thead>
              <tr>
                <th>Indicator</th>
                ${roundHeadersHtml}
                <th class="num">Change (${esc(fromP)} → ${esc(toP)})</th>
                ${selectedSp
                  ? `<th class="num">${esc(scopeRefLabel)} (${esc(toP)})</th><th class="num">vs ${esc(scopeRefLabel)}</th><th class="num">Rank (${esc(toP)})</th>`
                  : `<th class="num">${unitCap}s Improved / Worsened</th>`}
              </tr>
            </thead>
            <tbody id="erc-tbl-tbody">${fullTableRowsHtml}</tbody>
          </table>
        </div>
      </section>
    `;

    // Wire common topbar & Reportcard events
    callbacks.wireCommonTopbar(shell, dummyDs, null);

    const stateSel = shell.querySelector('#erc-state-select');
    if (stateSel) {
      stateSel.addEventListener('change', () => callbacks.onSelectState(stateSel.value));
    }
    const fromSel = shell.querySelector('#erc-from-select');
    if (fromSel) {
      fromSel.addEventListener('change', () => callbacks.onChangeFrom(fromSel.value));
    }
    const toSel = shell.querySelector('#erc-to-select');
    if (toSel) {
      toSel.addEventListener('change', () => callbacks.onChangeTo(toSel.value));
    }
    shell.querySelectorAll('[data-erc-sector]').forEach((btn) => {
      btn.addEventListener('click', () => callbacks.onChangeSector(btn.dataset.ercSector));
    });
    const clearBtn = shell.querySelector('#erc-clear-state-btn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => callbacks.onSelectState(''));
    }
    const gotoTrendsBtn = shell.querySelector('#erc-goto-trends-btn');
    if (gotoTrendsBtn && selectedSp) {
      gotoTrendsBtn.addEventListener('click', () => callbacks.onOpenIndicatorInTrends('', selectedSp.fid));
    }

    const tblCatSel = shell.querySelector('#erc-tbl-cat');
    const tblSearchEl = shell.querySelector('#erc-tbl-search');
    const tblCountEl = shell.querySelector('#erc-tbl-count');
    if (tblCatSel || tblSearchEl) {
      const filterErcTable = () => {
        const cat = tblCatSel ? tblCatSel.value : '';
        const q = tblSearchEl ? String(tblSearchEl.value || '').trim().toLowerCase() : '';
        const rows = shell.querySelectorAll('#erc-tbl-tbody .erc-table-row');
        let shown = 0;
        rows.forEach((tr) => {
          const hit = (!cat || tr.dataset.ercCat === cat) && (!q || (tr.dataset.ercSearch || '').includes(q));
          tr.classList.toggle('hidden', !hit);
          if (hit) shown++;
        });
        if (tblCountEl) {
          tblCountEl.textContent = shown === rows.length ? `${rows.length} indicators` : `${shown} of ${rows.length} indicators`;
        }
      };
      if (tblCatSel) tblCatSel.addEventListener('change', filterErcTable);
      if (tblSearchEl) tblSearchEl.addEventListener('input', filterErcTable);
    }

    shell.querySelectorAll('[data-erc-open-ind]').forEach((el) => {
      el.addEventListener('click', () => {
        callbacks.onOpenIndicatorInTrends(el.dataset.ercOpenInd, selectedSp ? selectedSp.fid : '');
      });
    });

    shell.querySelectorAll('.erc-map-poly').forEach((poly) => {
      poly.addEventListener('mousemove', (e) => {
        const fid = poly.dataset.fid;
        const sc = placeScoreMap[fid];
        if (!sc) return;
        shell.querySelectorAll('.erc-map-poly').forEach((p) => {
          const hit = p.dataset.fid === fid;
          p.classList.toggle('is-hovered', hit);
          p.classList.toggle('is-dim', !hit);
        });
        const lines = [];
        if (sc.comp > 0) {
          lines.push(`<div class="eht-row"><span>Improved (${esc(fromP)}→${esc(toP)})</span><strong style="color:#10b981">${sc.imp} / ${sc.comp}</strong></div>`);
          if (sc.wor > 0) lines.push(`<div class="eht-row"><span>Worsened</span><strong style="color:#ef4444">${sc.wor}</strong></div>`);
          if (sc.topImp[0]) lines.push(`<div class="eht-row"><span>Best</span><strong>${esc(sc.topImp[0].name.slice(0, 26))} (${esc(fmtSignedDelta(sc.topImp[0].delta, sc.topImp[0].ds, helpers))})</strong></div>`);
          if (sc.topWor[0]) lines.push(`<div class="eht-row"><span>Worsened most</span><strong>${esc(sc.topWor[0].name.slice(0, 26))} (${esc(fmtSignedDelta(sc.topWor[0].delta, sc.topWor[0].ds, helpers))})</strong></div>`);
        } else {
          lines.push('<div class="eht-row"><span>Data</span><strong>No overlapping NFHS rounds</strong></div>');
        }
        const titleTxt = sc.parentState && !geoScope ? `${sc.name} (${sc.parentState})` : sc.name;
        helpers.showHoverTip(e.clientX, e.clientY, `<div class="eht-title">${esc(titleTxt)}</div>${lines.join('')}`);
      });
      poly.addEventListener('mouseleave', () => {
        shell.querySelectorAll('.erc-map-poly').forEach((p) => {
          p.classList.remove('is-hovered', 'is-dim');
        });
        helpers.hideHoverTip();
      });
      poly.addEventListener('click', () => {
        const fid = poly.dataset.fid;
        callbacks.onSelectState(exploreState.rcSelectedStateFid === fid ? '' : fid);
      });
    });
  }

  function buildStateTableSection({
    ds,
    periodsAsc,
    fromP,
    toP,
    statePaths,
    exploreState,
    regions,
    helpers
  }) {
    const isCat = ds.valueType === 'categorical';
    const dir = helpers.getDir(ds);
    const isNeutral = dir === 'neutral';
    const singleYear = periodsAsc.length < 2 || fromP === toP;
    const hasTrend = !isCat && periodsAsc.length >= 3;
    const showRankCol = !isCat && !isNeutral;
    const showVsIndiaCol = !isCat;
    const showChangeCol = !isCat && !singleYear;

    const fromVals = fromP ? helpers.getValuesMap(ds, fromP) : {};
    const toVals = toP ? helpers.getValuesMap(ds, toP) : {};
    const fromMeta = fromP ? helpers.getPeriodMeta(ds, fromP) : null;
    const toMeta = toP ? helpers.getPeriodMeta(ds, toP) : null;

    const natFrom = (!isCat && fromMeta && fromMeta.national_value != null && fromMeta.national_value !== '' && Number.isFinite(Number(fromMeta.national_value)))
      ? Number(fromMeta.national_value) : null;
    const natTo = (!isCat && toMeta && toMeta.national_value != null && toMeta.national_value !== '' && Number.isFinite(Number(toMeta.national_value)))
      ? Number(toMeta.national_value) : null;

    const toRanks = showRankCol && toP ? computeRanksForMap(toVals, statePaths, dir) : {};
    const fromRanks = (showRankCol && !singleYear && fromP) ? computeRanksForMap(fromVals, statePaths, dir) : {};

    const regFilterName = exploreState.trendsTableRegion || '';
    const regDef = regFilterName ? (regions || []).find((r) => r.name === regFilterName) : null;
    const regSet = regDef ? new Set(regDef.states.map((s) => helpers.canonState(s))) : null;

    let impCount = 0;
    let worCount = 0;
    let flatCount = 0;
    let noDataCount = 0;
    let incCount = 0;
    let decCount = 0;
    let reportingCount = 0;
    let maxAbsDelta = 1e-9;

    const allPeriodMaps = hasTrend ? periodsAsc.map((p) => helpers.getValuesMap(ds, p.label)) : [];
    const allPeriodNat = hasTrend ? periodsAsc.map((p) => {
      const m = helpers.getPeriodMeta(ds, p.label);
      return (m && m.national_value != null && m.national_value !== '' && Number.isFinite(Number(m.national_value)))
        ? Number(m.national_value) : null;
    }) : [];

    const rawRows = (statePaths || []).map((sp) => {
      const rawF = fromP ? fromVals[sp.fid] : null;
      const rawT = toP ? toVals[sp.fid] : null;
      if (isCat) {
        const valF = (rawF != null && rawF !== '') ? String(rawF) : null;
        const valT = (rawT != null && rawT !== '') ? String(rawT) : null;
        if (valT != null) reportingCount++;
        else noDataCount++;
        return {
          fid: sp.fid,
          name: sp.name,
          canon: helpers.canonState(sp.name),
          valF,
          valT,
          hasData: valT != null
        };
      }
      const numF = (rawF != null && rawF !== '' && Number.isFinite(Number(rawF))) ? Number(rawF) : null;
      const numT = (rawT != null && rawT !== '' && Number.isFinite(Number(rawT))) ? Number(rawT) : null;
      const delta = (!singleYear && numF != null && numT != null) ? (numT - numF) : null;
      if (delta != null && Math.abs(delta) > maxAbsDelta) maxAbsDelta = Math.abs(delta);
      const tone = isNeutral ? 'neutral' : outcomeTone(delta, dir);
      const dirScore = delta != null ? (dir === 'lower_better' ? -delta : delta) : null;
      const rkTo = toRanks[sp.fid] || null;
      const rkFrom = fromRanks[sp.fid] || null;
      const rkMove = (rkTo && rkFrom) ? (rkFrom.rank - rkTo.rank) : null;
      const vsInd = (numT != null && natTo != null) ? (numT - natTo) : null;
      const vsIndTone = isNeutral ? 'neutral' : outcomeTone(vsInd, dir);

      if (singleYear) {
        if (numT != null) reportingCount++;
        else noDataCount++;
      } else if (delta == null) {
        noDataCount++;
      } else if (isNeutral) {
        if (delta > 1e-12) incCount++;
        else if (delta < -1e-12) decCount++;
        else flatCount++;
      } else if (tone === 'good') {
        impCount++;
      } else if (tone === 'bad') {
        worCount++;
      } else {
        flatCount++;
      }

      const sparkPts = hasTrend
        ? allPeriodMaps.map((vm) => {
            const rv = vm[sp.fid];
            return (rv != null && rv !== '' && Number.isFinite(Number(rv))) ? Number(rv) : null;
          })
        : null;

      return {
        fid: sp.fid,
        name: sp.name,
        canon: helpers.canonState(sp.name),
        numF,
        numT,
        delta,
        tone,
        dirScore,
        rkTo,
        rkMove,
        vsInd,
        vsIndTone,
        sparkPts,
        hasData: numT != null
      };
    });

    const filteredRows = regSet ? rawRows.filter((r) => regSet.has(r.canon)) : rawRows.slice();

    const validCols = new Set(['state', 'from', 'to', 'change', 'rank', 'vsIndia']);
    let sortCol = validCols.has(exploreState.trendsTableSortCol) ? exploreState.trendsTableSortCol : (showChangeCol ? 'change' : 'to');
    if (sortCol === 'change' && !showChangeCol) sortCol = 'to';
    if (sortCol === 'rank' && !showRankCol) sortCol = showChangeCol ? 'change' : 'to';
    if (sortCol === 'vsIndia' && !showVsIndiaCol) sortCol = 'to';
    if (sortCol === 'from' && singleYear) sortCol = 'to';
    const sortDir = exploreState.trendsTableSortDir === 'asc' ? 'asc' : 'desc';

    filteredRows.sort((a, b) => {
      if (sortCol !== 'state') {
        const aMissing = sortCol === 'change' ? (a.delta == null) : !a.hasData;
        const bMissing = sortCol === 'change' ? (b.delta == null) : !b.hasData;
        if (aMissing !== bMissing) return aMissing ? 1 : -1;
      }
      let cmp = 0;
      if (sortCol === 'state') {
        cmp = a.name.localeCompare(b.name);
        return sortDir === 'asc' ? cmp : -cmp;
      }
      if (isCat) {
        const av = sortCol === 'from' ? (a.valF || '') : (a.valT || '');
        const bv = sortCol === 'from' ? (b.valF || '') : (b.valT || '');
        if (!av && bv) return 1;
        if (av && !bv) return -1;
        cmp = av.localeCompare(bv);
        return sortDir === 'asc' ? cmp : -cmp;
      }
      if (sortCol === 'change') {
        const av = isNeutral ? a.delta : a.dirScore;
        const bv = isNeutral ? b.delta : b.dirScore;
        if (av == null && bv == null) return a.name.localeCompare(b.name);
        if (av == null) return 1;
        if (bv == null) return -1;
        cmp = av - bv;
        return sortDir === 'desc' ? -cmp : cmp;
      }
      if (sortCol === 'rank') {
        const av = a.rkTo ? a.rkTo.rank : null;
        const bv = b.rkTo ? b.rkTo.rank : null;
        if (av == null && bv == null) return a.name.localeCompare(b.name);
        if (av == null) return 1;
        if (bv == null) return -1;
        cmp = av - bv;
        return sortDir === 'desc' ? cmp : -cmp;
      }
      const key = sortCol === 'from' ? 'numF' : (sortCol === 'vsIndia' ? 'vsInd' : 'numT');
      const av = a[key];
      const bv = b[key];
      if (av == null && bv == null) return a.name.localeCompare(b.name);
      if (av == null) return 1;
      if (bv == null) return -1;
      cmp = av - bv;
      return sortDir === 'desc' ? -cmp : cmp;
    });

    let summaryText = '';
    if (isCat || singleYear) {
      summaryText = `${reportingCount} reporting · ${noDataCount} no data`;
    } else if (isNeutral) {
      summaryText = `${incCount} increased · ${decCount} decreased${flatCount ? ` · ${flatCount} unchanged` : ''} · ${noDataCount} no data`;
    } else {
      summaryText = `${impCount} improved · ${worCount} worsened${flatCount ? ` · ${flatCount} unchanged` : ''} · ${noDataCount} no data`;
    }

    const indDelta = (!isCat && !singleYear && natFrom != null && natTo != null) ? (natTo - natFrom) : null;
    if (indDelta != null && Math.abs(indDelta) > maxAbsDelta) maxAbsDelta = Math.abs(indDelta);
    const indTone = isNeutral ? 'neutral' : outcomeTone(indDelta, dir);
    const indSparkHtml = hasTrend
      ? buildRowSparklineSvg(allPeriodNat, '#14b8a6')
      : '';

    const fmtNumCell = (n) => (n != null ? esc(helpers.formatValue(n, ds)) : '<span class="est-dash">–</span>');
    const fmtCatCell = (v) => (v != null ? esc(v) : '<span class="est-dash">–</span>');

    const renderChangeCell = (delta, tone) => {
      if (delta == null) return '<td class="num"><span class="est-dash">–</span></td>';
      const wPct = Math.max(4, Math.min(100, (Math.abs(delta) / maxAbsDelta) * 100));
      const barCls = isNeutral ? 'is-neutral' : `is-${tone}`;
      const txtCls = isNeutral ? 'est-chg-neutral' : `est-chg-${tone}`;
      return `
        <td class="num ${txtCls}">
          <div class="est-chg-cell">
            <span class="est-chg-lbl">${toneDotHtml(isNeutral ? 'neutral' : tone)}<strong>${esc(fmtSignedDelta(delta, ds, helpers))}</strong></span>
            <span class="est-chg-bar-track"><span class="est-chg-bar-fill ${barCls}" style="width:${wPct.toFixed(1)}%"></span></span>
          </div>
        </td>`;
    };

    const indRowHtml = !isCat ? `
      <tr class="est-row-india">
        <td><strong>India (pinned)</strong></td>
        ${!singleYear ? `<td class="num">${fmtNumCell(natFrom)}</td>` : ''}
        <td class="num"><strong>${fmtNumCell(natTo)}</strong></td>
        ${hasTrend ? `<td class="num">${indSparkHtml}</td>` : ''}
        ${showChangeCol ? renderChangeCell(indDelta, indTone) : ''}
        ${showRankCol ? '<td class="num"><span class="est-dash">–</span></td>' : ''}
        ${showVsIndiaCol ? '<td class="num"><span class="est-dash">–</span></td>' : ''}
      </tr>` : '';

    const pinnedFid = exploreState.trendsPinnedFid || '';
    const stateRowsHtml = filteredRows.map((r) => {
      const isPinned = pinnedFid && r.fid === pinnedFid;
      const searchQ = `${r.name}`.toLowerCase();
      if (isCat) {
        return `
          <tr class="est-state-row ${isPinned ? 'is-pinned' : ''}" data-fid="${esc(r.fid)}" data-search="${esc(searchQ)}">
            <td><span class="est-st-name">${esc(r.name)}</span></td>
            ${!singleYear ? `<td class="num">${fmtCatCell(r.valF)}</td>` : ''}
            <td class="num"><strong>${fmtCatCell(r.valT)}</strong></td>
          </tr>`;
      }
      const sparkColor = isNeutral ? '#64748b' : (r.tone === 'good' ? '#10b981' : (r.tone === 'bad' ? '#ef4444' : '#14b8a6'));
      let rkHtml = '<span class="est-dash">–</span>';
      if (showRankCol && r.rkTo) {
        let mvHtml = '';
        if (!singleYear && r.rkMove != null) {
          mvHtml = r.rkMove > 0
            ? ` <span class="est-mv-up">(▲${r.rkMove})</span>`
            : (r.rkMove < 0 ? ` <span class="est-mv-dn">(▼${Math.abs(r.rkMove)})</span>` : ' <span class="est-mv-flat">(–)</span>');
        }
        rkHtml = `<strong>${r.rkTo.rank}</strong>${mvHtml}`;
      }
      const vsCell = showVsIndiaCol
        ? `<td class="num ${isNeutral ? 'est-chg-neutral' : `est-chg-${r.vsIndTone}`}">${r.vsInd != null ? `${isNeutral ? '' : toneDotHtml(r.vsIndTone)}${esc(fmtVsIndia(r.vsInd, ds, helpers))}` : '<span class="est-dash">–</span>'}</td>`
        : '';

      return `
        <tr class="est-state-row ${isNeutral ? 'is-neutral-row' : ''} ${isPinned ? 'is-pinned' : ''}" data-fid="${esc(r.fid)}" data-search="${esc(searchQ)}">
          <td><span class="est-st-name">${esc(r.name)}</span></td>
          ${!singleYear ? `<td class="num">${fmtNumCell(r.numF)}</td>` : ''}
          <td class="num"><strong>${fmtNumCell(r.numT)}</strong></td>
          ${hasTrend ? `<td class="num">${buildRowSparklineSvg(r.sparkPts, sparkColor)}</td>` : ''}
          ${showChangeCol ? renderChangeCell(r.delta, r.tone) : ''}
          ${showRankCol ? `<td class="num">${rkHtml}</td>` : ''}
          ${vsCell}
        </tr>`;
    }).join('');

    const thSort = (colKey, label, isNum = true) => {
      const active = sortCol === colKey;
      const arrow = active ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';
      return `<th class="${isNum ? 'num ' : ''}est-th-sort ${active ? 'is-active' : ''}" data-est-sort="${esc(colKey)}" title="Sort by ${esc(label)}">${esc(label)}${arrow}</th>`;
    };

    const regionOptsHtml = `<option value="" ${!regFilterName ? 'selected' : ''}>All Regions</option>` +
      (regions || []).map((reg) => `<option value="${esc(reg.name)}" ${reg.name === regFilterName ? 'selected' : ''}>${esc(reg.name)}</option>`).join('');

    const html = `
      <section class="explore-section" id="explore-state-table-section">
        <div class="explore-sec-hdr est-hdr">
          <div>
            <h2 class="explore-sec-title">State Table</h2>
            <div class="explore-sec-sub" id="est-summary-line">${esc(summaryText)}${pinnedFid ? ` · Pinned: <strong>${esc((statePaths.find((p) => p.fid === pinnedFid) || {}).name || '')}</strong>` : ''}</div>
          </div>
          <div class="explore-controls est-controls">
            <select class="explore-select" id="est-region-filter" aria-label="Filter states by region">${regionOptsHtml}</select>
            <input type="search" class="est-search-input" id="est-state-search" placeholder="Search state or UT..." value="${esc(exploreState.trendsTableSearch || '')}" aria-label="Search state or UT" />
            <button type="button" class="btn btn-sm btn-ghost" id="est-export-csv-btn">Download CSV</button>
          </div>
        </div>
        <div class="explore-cmp-table-wrap est-table-wrap">
          <table class="explore-cmp-table est-table">
            <thead>
              <tr>
                ${thSort('state', 'State', false)}
                ${!singleYear ? thSort('from', fromP || 'From', true) : ''}
                ${thSort('to', toP || 'Value', true)}
                ${hasTrend ? '<th class="num">Trend</th>' : ''}
                ${showChangeCol ? thSort('change', 'Change', true) : ''}
                ${showRankCol ? thSort('rank', singleYear ? 'Rank' : 'Rank (movement)', true) : ''}
                ${showVsIndiaCol ? thSort('vsIndia', 'vs India', true) : ''}
              </tr>
            </thead>
            <tbody id="est-tbody">
              ${indRowHtml}
              ${stateRowsHtml}
            </tbody>
          </table>
        </div>
      </section>`;

    return {
      html,
      meta: {
        filteredRows,
        natFrom,
        natTo,
        indDelta,
        fromP,
        toP,
        singleYear,
        isCat,
        isNeutral,
        showChangeCol,
        showRankCol,
        showVsIndiaCol
      }
    };
  }

  function applySearchFilterDom(shell, query) {
    const q = String(query || '').trim().toLowerCase();
    shell.querySelectorAll('#est-tbody .est-state-row').forEach((tr) => {
      const hay = tr.dataset.search || '';
      tr.classList.toggle('hidden', Boolean(q && !hay.includes(q)));
    });
  }

  function wireStateTableEvents({
    shell,
    ds,
    tableMeta,
    exploreState,
    helpers,
    callbacks
  }) {
    const regionSel = shell.querySelector('#est-region-filter');
    if (regionSel) {
      regionSel.addEventListener('change', () => {
        exploreState.trendsTableRegion = regionSel.value;
        callbacks.onReRenderPage();
      });
    }

    const searchInput = shell.querySelector('#est-state-search');
    if (searchInput) {
      applySearchFilterDom(shell, searchInput.value);
      searchInput.addEventListener('input', () => {
        exploreState.trendsTableSearch = searchInput.value;
        applySearchFilterDom(shell, searchInput.value);
      });
    }

    shell.querySelectorAll('[data-est-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const col = th.dataset.estSort;
        if (exploreState.trendsTableSortCol === col) {
          exploreState.trendsTableSortDir = exploreState.trendsTableSortDir === 'desc' ? 'asc' : 'desc';
        } else {
          exploreState.trendsTableSortCol = col;
          exploreState.trendsTableSortDir = col === 'state' ? 'asc' : 'desc';
        }
        callbacks.onReRenderPage();
      });
    });

    const csvBtn = shell.querySelector('#est-export-csv-btn');
    if (csvBtn && tableMeta) {
      csvBtn.addEventListener('click', () => {
        const q = String(exploreState.trendsTableSearch || '').trim().toLowerCase();
        const visibleRows = tableMeta.filteredRows.filter((r) => !q || r.name.toLowerCase().includes(q));
        const cols = ['State'];
        if (!tableMeta.singleYear) cols.push(tableMeta.fromP || 'From');
        cols.push(tableMeta.toP || 'Value');
        if (tableMeta.showChangeCol) cols.push('Change');
        if (tableMeta.showRankCol) cols.push(tableMeta.singleYear ? 'Rank' : 'Rank (movement)');
        if (tableMeta.showVsIndiaCol) cols.push('vs India');

        const csvEsc = (v) => {
          const s = String(v == null ? '' : v);
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const lines = [cols.map(csvEsc).join(',')];
        if (!tableMeta.isCat) {
          const indCells = ['India (pinned)'];
          if (!tableMeta.singleYear) indCells.push(tableMeta.natFrom != null ? helpers.formatValue(tableMeta.natFrom, ds) : '–');
          indCells.push(tableMeta.natTo != null ? helpers.formatValue(tableMeta.natTo, ds) : '–');
          if (tableMeta.showChangeCol) indCells.push(fmtSignedDelta(tableMeta.indDelta, ds, helpers));
          if (tableMeta.showRankCol) indCells.push('–');
          if (tableMeta.showVsIndiaCol) indCells.push('–');
          lines.push(indCells.map(csvEsc).join(','));
        }
        visibleRows.forEach((r) => {
          const cells = [r.name];
          if (tableMeta.isCat) {
            if (!tableMeta.singleYear) cells.push(r.valF != null ? r.valF : '–');
            cells.push(r.valT != null ? r.valT : '–');
          } else {
            if (!tableMeta.singleYear) cells.push(r.numF != null ? helpers.formatValue(r.numF, ds) : '–');
            cells.push(r.numT != null ? helpers.formatValue(r.numT, ds) : '–');
            if (tableMeta.showChangeCol) cells.push(fmtSignedDelta(r.delta, ds, helpers));
            if (tableMeta.showRankCol) {
              let rk = '–';
              if (r.rkTo) {
                rk = String(r.rkTo.rank);
                if (!tableMeta.singleYear && r.rkMove != null) {
                  rk += r.rkMove > 0 ? ` (+${r.rkMove})` : (r.rkMove < 0 ? ` (${r.rkMove})` : ' (0)');
                }
              }
              cells.push(rk);
            }
            if (tableMeta.showVsIndiaCol) cells.push(fmtVsIndia(r.vsInd, ds, helpers));
          }
          lines.push(cells.map(csvEsc).join(','));
        });

        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const slug = helpers.indName(ds).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        a.href = url;
        a.download = `${slug || 'india-atlas'}-state-table.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      });
    }

    shell.querySelectorAll('#est-tbody .est-state-row').forEach((tr) => {
      const fid = tr.dataset.fid;
      tr.addEventListener('mouseenter', () => callbacks.onHoverState(fid));
      tr.addEventListener('mouseleave', () => callbacks.onHoverState(''));
      tr.addEventListener('click', () => callbacks.onTogglePin(fid));
    });
  }

  window.ExploreReportcardV2 = {
    isNfhsIndicator,
    renderReportcard,
    buildStateTableSection,
    wireStateTableEvents
  };
})();
