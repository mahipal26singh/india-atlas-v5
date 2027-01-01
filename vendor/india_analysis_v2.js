/* Isolated Analysis v2 panel for the "India Map" (states) tab only.
 * Behind state.indiaDetailsV2 feature flag. Keeps all other tabs untouched.
 */
(function () {
  'use strict';

  const REGIONS = [
    {
      key: 'East',
      label: 'East',
      states: ['bihar', 'jharkhand', 'west bengal', 'odisha']
    },
    {
      key: 'North-East',
      label: 'North-East',
      states: ['sikkim', 'arunachal pradesh', 'assam', 'nagaland', 'meghalaya', 'manipur', 'mizoram', 'tripura']
    },
    {
      key: 'West',
      label: 'West',
      states: ['gujarat', 'maharashtra', 'goa', 'dadra and nagar haveli and daman and diu']
    },
    {
      key: 'South',
      label: 'South',
      states: ['andhra pradesh', 'telangana', 'karnataka', 'kerala', 'tamil nadu', 'puducherry', 'lakshadweep', 'andaman and nicobar islands']
    },
    {
      key: 'Central',
      label: 'Central',
      states: ['uttar pradesh', 'madhya pradesh', 'chhattisgarh']
    },
    {
      key: 'North',
      label: 'North',
      states: ['ladakh', 'jammu and kashmir', 'chandigarh', 'himachal pradesh', 'punjab', 'haryana', 'delhi', 'uttarakhand', 'rajasthan']
    }
  ];

  // Keyed by exact indicator topic matching regexes
  const REPORT_CARD_TOPICS = {
    adolescent_fertility: {
      test: (n) => /\badolescent fertility\b/.test(n),
      related: ['women_literate', 'institutional_births', 'contraceptive_use', 'iron_folic', 'women_anaemic']
    },
    child_stunting: {
      test: (n) => /\bchildren under 5\b.*\bstunted\b|\bstunted\b/.test(n),
      related: ['sanitation', 'women_literate', 'child_anaemia', 'women_anaemic', 'iron_folic']
    },
    institutional_births: {
      test: (n) => /\binstitutional births\b/.test(n),
      related: ['women_literate', 'iron_folic', 'adolescent_fertility', 'contraceptive_use', 'sanitation']
    },
    women_anaemic: {
      test: (n) => /\ball women\b.*\banaemic\b/.test(n),
      related: ['child_anaemia', 'iron_folic', 'sanitation', 'women_literate', 'adolescent_fertility']
    },
    child_anaemia: {
      test: (n) => /\bchildren\b.*\banaemic\b/.test(n),
      related: ['women_anaemic', 'child_stunting', 'iron_folic', 'sanitation', 'women_literate']
    },
    contraceptive_use: {
      test: (n) => /\bcontraceptive\b/.test(n),
      related: ['adolescent_fertility', 'women_literate', 'institutional_births', 'women_anaemic', 'iron_folic']
    },
    women_literate: {
      test: (n) => /\bwomen aged 15\s*49\b.*\bliterate\b/.test(n),
      related: ['adolescent_fertility', 'institutional_births', 'contraceptive_use', 'child_stunting', 'sanitation']
    },
    sanitation: {
      test: (n) => /\bimproved sanitation\b/.test(n),
      related: ['child_stunting', 'child_anaemia', 'women_literate', 'women_anaemic', 'institutional_births']
    },
    iron_folic: {
      test: (n) => /\biron\b.*\bfolic acid\b/.test(n),
      related: ['women_anaemic', 'child_anaemia', 'institutional_births', 'women_literate', 'adolescent_fertility']
    }
  };

  let _showAllFurthest = false;
  let _lastFurthestKey = '';
  const _attemptedLoads = new Set();
  const _pendingLoads = new Map();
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
        if (_pendingLoads.size === 0) scheduleNeedReload(onNeedReload);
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
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function canonStateForRegion(rawName) {
    let n = norm(rawName);
    if (n === 'nct of delhi') n = 'delhi';
    if (n === 'andaman and nicobar island') n = 'andaman and nicobar islands';
    return n;
  }

  function getRegionForState(stateName) {
    const k = canonStateForRegion(stateName);
    for (let i = 0; i < REGIONS.length; i++) {
      if (REGIONS[i].states.includes(k)) return REGIONS[i];
    }
    return null;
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

  function cleanNumStr(n, maxDec = 2) {
    if (!Number.isFinite(n)) return '—';
    const dec = Math.abs(n) >= 100 ? 1 : maxDec;
    return n.toFixed(dec).replace(/\.?0+$/, '');
  }

  function fmtVal(val, ds, helpers) {
    if (val == null || val === '') return '—';
    const num = Number(val);
    if (!Number.isFinite(num)) return String(val);
    const u = String((ds && ds.unit) || '').trim();
    if (/^per\s+/i.test(u)) return num.toFixed(1);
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
    if (/^per\s+/i.test(u)) return `${sign}${abs.toFixed(1)}`;
    return `${sign}${fmtVal(abs, ds, helpers)}`;
  }

  function outcomeTone(delta, dir) {
    if (dir === 'neutral' || delta == null || !Number.isFinite(delta) || Math.abs(delta) <= 1e-12) {
      return 'neutral';
    }
    if (dir === 'lower_better') return delta < 0 ? 'good' : 'bad';
    return delta > 0 ? 'good' : 'bad';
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

  function getPeriodNumericStates(periodObj, stateFeatures, helpers) {
    if (!periodObj || !periodObj.values) return [];
    const rows = [];
    (stateFeatures || []).forEach((f) => {
      const fid = helpers.fidFn('states', f);
      const raw = periodObj.values[fid];
      if (raw == null || raw === '') return;
      const n = Number(raw);
      if (!Number.isFinite(n)) return;
      const name = helpers.featName('states', f);
      rows.push({ fid, feat: f, name, region: getRegionForState(name), val: n });
    });
    return rows;
  }

  function assignRanks(rows, dir) {
    const sorted = rows.slice().sort((a, b) => (dir === 'lower_better' ? a.val - b.val : b.val - a.val));
    let curRk = 0;
    let prev = null;
    sorted.forEach((r, i) => {
      if (i === 0 || r.val !== prev) {
        curRk = i + 1;
        prev = r.val;
      }
      r.rank = curRk;
    });
    return sorted;
  }

  function findTopicKey(ds) {
    if (!ds) return '';
    const n = norm(ds.variantGroup || ds.name || '');
    const keys = Object.keys(REPORT_CARD_TOPICS);
    for (let i = 0; i < keys.length; i++) {
      if (REPORT_CARD_TOPICS[keys[i]].test(n)) return keys[i];
    }
    return '';
  }

  function findTotalDsForTopic(topicKey, stateDatasets) {
    const spec = REPORT_CARD_TOPICS[topicKey];
    if (!spec) return null;
    const list = stateDatasets || [];
    return list.find((d) => (!d.variant || d.variant === 'total') && d.valueType === 'numeric' && spec.test(norm(d.variantGroup || d.name)))
      || list.find((d) => d.valueType === 'numeric' && spec.test(norm(d.variantGroup || d.name)))
      || null;
  }

  function buildHeaderHtml(ds, helpers) {
    const dir = getDir(ds);
    const dirTxt = dirPlainLabel(dir);
    const periodLabel = ds.year || '';
    return `
      <div class="ianv2-hdr">
        <span class="ianv2-hdr-name">${esc(helpers.indName(ds))}${periodLabel && periodLabel !== 'Static' ? ` · ${esc(periodLabel)}` : ''}</span>
        ${dirTxt ? `<span class="ianv2-dir-badge">${esc(dirTxt)}</span>` : ''}
      </div>`;
  }

  function buildNationalHtml(opts) {
    const { ds, stateFeatures, helpers, onNeedReload } = opts;
    if (!ds) {
      return '<div class="detail-empty-box"><strong>No indicator selected</strong>Select an indicator to view analysis.</div>';
    }
    if (ds.valueType === 'categorical') {
      return buildHeaderHtml(ds, helpers) + '<div class="detail-empty-box"><strong>Categorical indicator</strong>Numeric analysis is not applicable to categorical data.</div>';
    }
    if (!ds.series) {
      queueSeriesLoad(ds, helpers, onNeedReload);
      return buildHeaderHtml(ds, helpers) + '<div class="detail-empty-box">Loading series data...</div>';
    }

    const dir = getDir(ds);
    const isNeutral = dir === 'neutral';
    const periodLabel = ds.year || '';
    const periodObj = getPeriodObj(ds, periodLabel);
    const stateRows = getPeriodNumericStates(periodObj, stateFeatures, helpers);
    if (!stateRows.length) {
      return buildHeaderHtml(ds, helpers) + '<div class="detail-empty-box"><strong>No state data</strong>No numeric records found for this period.</div>';
    }

    const natRaw = periodObj ? periodObj.national_value : null;
    const natNum = (natRaw != null && natRaw !== '' && Number.isFinite(Number(natRaw))) ? Number(natRaw) : null;
    const sortedBest = assignRanks(stateRows, isNeutral ? 'higher_better' : dir);
    const bestR = sortedBest[0];
    const worstR = sortedBest[sortedBest.length - 1];

    // BLOCK 1: Three tiles (India | Best/Highest | Worst/Lowest)
    const block1Html = `
      <section class="ianv2-tiles-3">
        <div class="ianv2-tile">
          <span class="ianv2-tile-k">India</span>
          <strong class="ianv2-tile-v">${natNum != null ? esc(fmtVal(natNum, ds, helpers)) : '—'}</strong>
        </div>
        <button type="button" class="ianv2-tile is-btn" data-ianv2-state="${esc(bestR.fid)}">
          <span class="ianv2-tile-k">${isNeutral ? 'Highest' : 'Best'}</span>
          <strong class="ianv2-tile-v ${isNeutral ? '' : 'is-good'}">${esc(fmtVal(bestR.val, ds, helpers))}</strong>
          <span class="ianv2-tile-sub">${esc(bestR.name)}</span>
        </button>
        <button type="button" class="ianv2-tile is-btn" data-ianv2-state="${esc(worstR.fid)}">
          <span class="ianv2-tile-k">${isNeutral ? 'Lowest' : 'Worst'}</span>
          <strong class="ianv2-tile-v ${isNeutral ? '' : 'is-bad'}">${esc(fmtVal(worstR.val, ds, helpers))}</strong>
          <span class="ianv2-tile-sub">${esc(worstR.name)}</span>
        </button>
      </section>`;

    // BLOCK 2: Furthest from India
    const furthestKey = `${ds.id}::${periodLabel}`;
    if (_lastFurthestKey !== furthestKey) {
      _lastFurthestKey = furthestKey;
      _showAllFurthest = false;
    }
    let block2Html = '';
    if (natNum != null && stateRows.length >= 2) {
      const maxGap = Math.max(...stateRows.map((r) => Math.abs(r.val - natNum)), 1e-9);
      const mkGapRow = (r, toneCls, side) => {
        const pct = Math.max(4, Math.min(100, (Math.abs(r.val - natNum) / maxGap) * 100));
        return `
          <button type="button" class="ianv2-gap-row" data-ianv2-state="${esc(r.fid)}" title="Inspect ${esc(r.name)}">
            <span class="ianv2-gap-name">${esc(r.name)}</span>
            <span class="ianv2-gap-track">
              <span class="ianv2-gap-line ${toneCls}" style="width:${pct.toFixed(1)}%">
                <span class="ianv2-gap-dot ${toneCls}"></span>
              </span>
            </span>
            <strong class="ianv2-gap-val ${toneCls}">${esc(fmtVal(r.val, ds, helpers))}</strong>
          </button>`;
      };

      let rowsHtml = '';
      if (_showAllFurthest) {
        const allWorstToBest = sortedBest.slice().reverse();
        const topList = [];
        const eqList = [];
        const botList = [];
        allWorstToBest.forEach((r) => {
          if (Math.abs(r.val - natNum) <= 1e-12) {
            eqList.push(r);
            return;
          }
          const isBetterSide = isNeutral ? (r.val > natNum) : (dir === 'lower_better' ? r.val < natNum : r.val > natNum);
          if (!isBetterSide) topList.push(r);
          else botList.push(r);
        });
        rowsHtml = `
          ${topList.map((r) => mkGapRow(r, isNeutral ? 'is-neu-a' : 'is-bad')).join('')}
          <div class="ianv2-india-div"><span>India ${esc(fmtVal(natNum, ds, helpers))}</span></div>
          ${eqList.map((r) => mkGapRow(r, 'is-neutral')).join('')}
          ${botList.map((r) => mkGapRow(r, isNeutral ? 'is-neu-b' : 'is-good')).join('')}`;
      } else {
        let topGroup = [];
        let botGroup = [];
        if (isNeutral) {
          topGroup = stateRows.filter((r) => r.val > natNum).sort((a, b) => b.val - a.val).slice(0, 5);
          botGroup = stateRows.filter((r) => r.val < natNum).sort((a, b) => a.val - b.val).slice(0, 5);
        } else {
          // Top group: 5 worst states (strictly on worse side of India), worst first
          topGroup = stateRows.filter((r) => (dir === 'lower_better' ? r.val > natNum : r.val < natNum))
            .sort((a, b) => (dir === 'lower_better' ? b.val - a.val : a.val - b.val))
            .slice(0, 5);
          // Bottom group: 5 best states (strictly on better side of India), best first
          botGroup = stateRows.filter((r) => (dir === 'lower_better' ? r.val < natNum : r.val > natNum))
            .sort((a, b) => (dir === 'lower_better' ? a.val - b.val : b.val - a.val))
            .slice(0, 5);
        }
        rowsHtml = `
          ${topGroup.map((r) => mkGapRow(r, isNeutral ? 'is-neu-a' : 'is-bad')).join('')}
          <div class="ianv2-india-div"><span>India ${esc(fmtVal(natNum, ds, helpers))}</span></div>
          ${botGroup.map((r) => mkGapRow(r, isNeutral ? 'is-neu-b' : 'is-good')).join('')}`;
      }

      block2Html = `
        <section class="ianv2-block">
          <div class="ianv2-sec-hdr">
            <span class="ianv2-sec-title">Furthest from India</span>
            <button type="button" class="ianv2-link-btn" id="ianv2-toggle-all">${_showAllFurthest ? 'Show top 5 & bottom 5' : 'Show all states'}</button>
          </div>
          <div class="ianv2-gap-list">${rowsHtml}</div>
        </section>`;
    }

    // BLOCK 3: By region (East, North-East, West, South, Central, North)
    let block3Html = '';
    const allVals = stateRows.map((r) => r.val);
    if (natNum != null) allVals.push(natNum);
    const minV = Math.min(...allVals);
    const maxV = Math.max(...allVals);
    const rawSpan = maxV - minV;
    const pad = rawSpan > 1e-9 ? rawSpan * 0.05 : 1;
    const scMin = minV - pad;
    const scSpan = (maxV + pad) - scMin;
    const toPct = (v) => Math.max(2, Math.min(98, ((v - scMin) / Math.max(1e-9, scSpan)) * 100));
    const indiaPct = natNum != null ? toPct(natNum) : null;

    const regionRowsHtml = REGIONS.map((reg) => {
      const rStates = stateRows.filter((r) => r.region && r.region.key === reg.key);
      if (!rStates.length) return '';
      const dotsHtml = rStates.map((r) => {
        let dotCls = 'is-neutral';
        if (!isNeutral && natNum != null && Math.abs(r.val - natNum) > 1e-12) {
          const isBet = dir === 'lower_better' ? r.val < natNum : r.val > natNum;
          dotCls = isBet ? 'is-good' : 'is-bad';
        }
        const tip = `${r.name}: ${fmtVal(r.val, ds, helpers)}`;
        return `<button type="button" class="ianv2-reg-dot ${dotCls}" style="left:${toPct(r.val).toFixed(2)}%" data-ianv2-tip="${esc(tip)}" data-ianv2-tip-group="region" data-ianv2-state-peek="${esc(r.fid)}" title="${esc(tip)}" aria-label="${esc(tip)}"></button>`;
      }).join('');
      return `
        <div class="ianv2-reg-row">
          <span class="ianv2-reg-lbl">${esc(reg.label)}</span>
          <div class="ianv2-reg-track">
            <span class="ianv2-reg-rail"></span>
            ${indiaPct != null ? `<span class="ianv2-reg-ind-line" style="left:${indiaPct.toFixed(2)}%"></span>` : ''}
            ${dotsHtml}
          </div>
        </div>`;
    }).filter(Boolean).join('');

    if (regionRowsHtml) {
      block3Html = `
        <section class="ianv2-block">
          <div class="ianv2-sec-hdr">
            <span class="ianv2-sec-title">By region</span>
            <span class="ianv2-tip-readout" id="ianv2-region-readout"></span>
          </div>
          <div class="ianv2-reg-list">${regionRowsHtml}</div>
          <div class="ianv2-reg-caption">${natNum != null ? 'Dot = state, line = India' : 'Dot = state'}</div>
        </section>`;
    }

    // BLOCK 4: Since <previous survey year> (hide if Neutral or < 2 matching surveys)
    let block4Html = '';
    if (!isNeutral) {
      const periodsAsc = ((ds.series && ds.series.periods) || [])
        .filter((p) => p && p.label && p.label !== 'Static')
        .slice()
        .sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0));
      const curIdx = periodsAsc.findIndex((p) => p.label === periodLabel);
      const prevP = curIdx > 0 ? periodsAsc[curIdx - 1] : null;
      if (prevP && prevP.values) {
        let imp = 0;
        let wor = 0;
        let both = 0;
        stateRows.forEach((r) => {
          const rawPrev = prevP.values[r.fid];
          if (rawPrev == null || rawPrev === '') return;
          const pVal = Number(rawPrev);
          if (!Number.isFinite(pVal)) return;
          both++;
          const d = r.val - pVal;
          if (Math.abs(d) <= 1e-12) return;
          const isBet = dir === 'lower_better' ? d < 0 : d > 0;
          if (isBet) imp++;
          else wor++;
        });
        if (both > 0) {
          const prevNat = (prevP.national_value != null && prevP.national_value !== '' && Number.isFinite(Number(prevP.national_value)))
            ? Number(prevP.national_value)
            : null;
          let indText = '—';
          let indTone = 'neutral';
          if (natNum != null && prevNat != null) {
            const indD = natNum - prevNat;
            const arrow = Math.abs(indD) <= 1e-12 ? '→' : (indD > 0 ? '▲' : '▼');
            indTone = outcomeTone(indD, dir);
            indText = `${arrow} ${fmtDiff(Math.abs(indD), ds, false, helpers)}`;
          }
          block4Html = `
            <section class="ianv2-block">
              <div class="ianv2-sec-hdr"><span class="ianv2-sec-title">Since ${esc(prevP.label)}</span></div>
              <div class="ianv2-tiles-3">
                <div class="ianv2-tile">
                  <span class="ianv2-tile-k">Improved</span>
                  <strong class="ianv2-tile-v is-good">${imp}</strong>
                </div>
                <div class="ianv2-tile">
                  <span class="ianv2-tile-k">Worsened</span>
                  <strong class="ianv2-tile-v is-bad">${wor}</strong>
                </div>
                <div class="ianv2-tile">
                  <span class="ianv2-tile-k">India</span>
                  <strong class="ianv2-tile-v is-${indTone}">${esc(indText)}</strong>
                </div>
              </div>
            </section>`;
        }
      }
    }

    // BLOCK 5: Biggest urban-rural gaps
    let block5Html = '';
    if (helpers.getSiblings) {
      const sibs = helpers.getSiblings(ds);
      const uDs = sibs && sibs.variants && sibs.variants.urban;
      const rDs = sibs && sibs.variants && sibs.variants.rural;
      if (uDs && rDs) {
        if (!uDs.series || !rDs.series) {
          if (!uDs.series) queueSeriesLoad(uDs, helpers, onNeedReload);
          if (!rDs.series) queueSeriesLoad(rDs, helpers, onNeedReload);
        } else {
          const uP = getPeriodObj(uDs, periodLabel);
          const rP = getPeriodObj(rDs, periodLabel);
          if (uP && rP && uP.values && rP.values) {
            const gaps = [];
            (stateFeatures || []).forEach((f) => {
              const fid = helpers.fidFn('states', f);
              const uRaw = uP.values[fid];
              const rRaw = rP.values[fid];
              if (uRaw == null || uRaw === '' || rRaw == null || rRaw === '') return;
              const uN = Number(uRaw);
              const rN = Number(rRaw);
              if (!Number.isFinite(uN) || !Number.isFinite(rN)) return;
              gaps.push({
                fid,
                name: helpers.featName('states', f),
                uVal: uN,
                rVal: rN,
                gap: Math.abs(uN - rN)
              });
            });
            gaps.sort((a, b) => b.gap - a.gap);
            const top3 = gaps.slice(0, 3);
            if (top3.length) {
              block5Html = `
                <section class="ianv2-block">
                  <div class="ianv2-sec-hdr"><span class="ianv2-sec-title">Biggest urban-rural gaps</span></div>
                  <div class="ianv2-urgap-list">
                    ${top3.map((g) => `
                      <button type="button" class="ianv2-urgap-row" data-ianv2-state="${esc(g.fid)}" title="Inspect ${esc(g.name)}">
                        <div class="ianv2-urgap-top">
                          <span class="ianv2-urgap-name">${esc(g.name)}</span>
                          <strong class="ianv2-urgap-gap">${esc(fmtDiff(g.gap, ds, false, helpers))} gap</strong>
                        </div>
                        <div class="ianv2-urgap-sub">
                          <span>Urban: <strong>${esc(fmtVal(g.uVal, uDs, helpers))}</strong></span>
                          <span>Rural: <strong>${esc(fmtVal(g.rVal, rDs, helpers))}</strong></span>
                        </div>
                      </button>`).join('')}
                  </div>
                </section>`;
            }
          }
        }
      }
    }

    return buildHeaderHtml(ds, helpers) + block1Html + block2Html + block3Html + block4Html + block5Html;
  }

  function buildStateHtml(opts) {
    const { ds, feat, stateName, stateFeatures, stateDatasets, helpers, onNeedReload } = opts;
    if (!ds || !feat) {
      return '<div class="detail-empty-box"><strong>No data available</strong></div>';
    }
    if (ds.valueType === 'categorical') {
      return buildHeaderHtml(ds, helpers) + '<div class="detail-empty-box"><strong>Categorical indicator</strong>Numeric analysis is not applicable to categorical data.</div>';
    }
    if (!ds.series) {
      queueSeriesLoad(ds, helpers, onNeedReload);
      return buildHeaderHtml(ds, helpers) + '<div class="detail-empty-box">Loading series data...</div>';
    }

    const fid = helpers.fidFn('states', feat);
    const dir = getDir(ds);
    const isNeutral = dir === 'neutral';
    const periodLabel = ds.year || '';
    const periodObj = getPeriodObj(ds, periodLabel);
    const stateRows = getPeriodNumericStates(periodObj, stateFeatures, helpers);
    const sorted = assignRanks(stateRows, isNeutral ? 'higher_better' : dir);
    const meRow = sorted.find((r) => r.fid === fid) || null;
    const stNum = meRow ? meRow.val : null;
    const natRaw = periodObj ? periodObj.national_value : null;
    const natNum = (natRaw != null && natRaw !== '' && Number.isFinite(Number(natRaw))) ? Number(natRaw) : null;

    // BLOCK 1: Three tiles (<State> | India | Rank), omitting Rank when Neutral
    let stTone = 'neutral';
    if (!isNeutral && stNum != null && natNum != null && Math.abs(stNum - natNum) > 1e-12) {
      stTone = outcomeTone(stNum - natNum, dir);
    }
    const block1Html = `
      <section class="${isNeutral ? 'ianv2-tiles-2' : 'ianv2-tiles-3'}">
        <div class="ianv2-tile">
          <span class="ianv2-tile-k">${esc(stateName)}</span>
          <strong class="ianv2-tile-v is-${stTone}">${stNum != null ? esc(fmtVal(stNum, ds, helpers)) : '—'}</strong>
        </div>
        <div class="ianv2-tile">
          <span class="ianv2-tile-k">India</span>
          <strong class="ianv2-tile-v">${natNum != null ? esc(fmtVal(natNum, ds, helpers)) : '—'}</strong>
        </div>
        ${!isNeutral ? `
          <div class="ianv2-tile">
            <span class="ianv2-tile-k">Rank</span>
            <strong class="ianv2-tile-v">${meRow ? `${meRow.rank}/${sorted.length}` : '—'}</strong>
          </div>` : ''}
      </section>`;

    // BLOCK 2: Report card (hide if Neutral or indicator is not one of the 9 report card topics)
    let block2Html = '';
    const topicKey = !isNeutral ? findTopicKey(ds) : '';
    if (topicKey && stNum != null) {
      const spec = REPORT_CARD_TOPICS[topicKey];
      const rcKeys = [topicKey].concat(spec.related);
      const rcRows = [];
      rcKeys.forEach((tk, idx) => {
        const rDs = idx === 0 ? ds : findTotalDsForTopic(tk, stateDatasets);
        if (!rDs) return;
        if (!rDs.series) {
          queueSeriesLoad(rDs, helpers, onNeedReload);
          return;
        }
        const rPeriod = getPeriodObj(rDs, periodLabel);
        if (!rPeriod || !rPeriod.values) return;
        const rDir = getDir(rDs);
        if (rDir === 'neutral') return;
        const rStateRows = getPeriodNumericStates(rPeriod, stateFeatures, helpers);
        const rSorted = assignRanks(rStateRows, rDir);
        const rMe = rSorted.find((x) => x.fid === fid);
        if (!rMe || rSorted.length < 2) return;
        // Rank 1 is at far right ("Best"), worst rank is at far left ("Worst")
        const N = rSorted.length;
        const posPct = N <= 1 ? 50 : ((N - rMe.rank) / (N - 1)) * 100;
        const betterHalf = rMe.rank <= Math.ceil(N / 2);
        rcRows.push({
          label: helpers.indName(rDs),
          isSelected: idx === 0,
          valStr: fmtVal(rMe.val, rDs, helpers),
          rankStr: `${rMe.rank}/${N}`,
          posPct,
          toneCls: betterHalf ? 'is-good' : 'is-bad'
        });
      });

      if (rcRows.length) {
        block2Html = `
          <section class="ianv2-block">
            <div class="ianv2-sec-hdr">
              <span class="ianv2-sec-title">Report card</span>
              <span class="ianv2-tip-readout" id="ianv2-rc-readout"></span>
            </div>
            <div class="ianv2-rc-ends"><span>Worst</span><span>Best</span></div>
            <div class="ianv2-rc-list">
              ${rcRows.map((row) => {
                const tip = `${row.label}: ${row.valStr} · Rank ${row.rankStr}`;
                return `
                  <div class="ianv2-rc-row ${row.isSelected ? 'is-selected' : ''}">
                    <span class="ianv2-rc-lbl" title="${esc(row.label)}">${esc(row.label)}</span>
                    <div class="ianv2-rc-track">
                      <span class="ianv2-rc-rail"></span>
                      <button type="button" class="ianv2-rc-dot ${row.toneCls}" style="left:${row.posPct.toFixed(1)}%" data-ianv2-tip="${esc(tip)}" data-ianv2-tip-group="rc" title="${esc(tip)}" aria-label="${esc(tip)}"></button>
                    </div>
                  </div>`;
              }).join('')}
            </div>
          </section>`;
      }
    }

    // BLOCK 3: Within the <region>
    let block3Html = '';
    const myRegion = getRegionForState(stateName);
    if (myRegion && stateRows.length) {
      const regRows = stateRows.filter((r) => r.region && r.region.key === myRegion.key);
      const regSorted = regRows.slice().sort((a, b) => (isNeutral ? b.val - a.val : (dir === 'lower_better' ? a.val - b.val : b.val - a.val)));
      if (regSorted.length) {
        const regMax = ds.unit === '%' ? 100 : Math.max(...regSorted.map((r) => Math.abs(r.val)), 1e-9);
        block3Html = `
          <section class="ianv2-block">
            <div class="ianv2-sec-hdr"><span class="ianv2-sec-title">Within the ${esc(myRegion.label)}</span></div>
            <div class="ianv2-bar-list">
              ${regSorted.map((r) => {
                const isMe = r.fid === fid;
                const w = Math.max(3, Math.min(100, (Math.abs(r.val) / Math.max(1e-9, regMax)) * 100));
                return `
                  <button type="button" class="ianv2-hbar-row ${isMe ? 'is-me' : ''}" data-ianv2-state="${esc(r.fid)}">
                    <span class="ianv2-hbar-name">${esc(r.name)}</span>
                    <span class="ianv2-hbar-track"><span class="ianv2-hbar-fill ${isMe ? 'is-accent' : 'is-grey'}" style="width:${w.toFixed(1)}%"></span></span>
                    <strong class="ianv2-hbar-val">${esc(fmtVal(r.val, ds, helpers))}</strong>
                  </button>`;
              }).join('')}
            </div>
          </section>`;
      }
    }

    // BLOCK 4: Closest states by value (selected state + 3 nearest)
    let block4Html = '';
    if (stNum != null && stateRows.length >= 2) {
      const others = stateRows.filter((r) => r.fid !== fid)
        .map((r) => Object.assign({}, r, { diff: Math.abs(r.val - stNum) }))
        .sort((a, b) => a.diff - b.diff)
        .slice(0, 3);
      if (others.length) {
        const group = [meRow].concat(others).sort((a, b) => (isNeutral ? b.val - a.val : (dir === 'lower_better' ? a.val - b.val : b.val - a.val)));
        const cMax = ds.unit === '%' ? 100 : Math.max(...group.map((r) => Math.abs(r.val)), 1e-9);
        block4Html = `
          <section class="ianv2-block">
            <div class="ianv2-sec-hdr"><span class="ianv2-sec-title">Closest states by value</span></div>
            <div class="ianv2-bar-list">
              ${group.map((r) => {
                const isMe = r.fid === fid;
                const w = Math.max(3, Math.min(100, (Math.abs(r.val) / Math.max(1e-9, cMax)) * 100));
                return `
                  <button type="button" class="ianv2-hbar-row ${isMe ? 'is-me' : ''}" data-ianv2-state="${esc(r.fid)}">
                    <span class="ianv2-hbar-name">${esc(r.name)}</span>
                    <span class="ianv2-hbar-track"><span class="ianv2-hbar-fill ${isMe ? 'is-accent' : 'is-grey'}" style="width:${w.toFixed(1)}%"></span></span>
                    <strong class="ianv2-hbar-val">${esc(fmtVal(r.val, ds, helpers))}</strong>
                  </button>`;
              }).join('')}
            </div>
          </section>`;
      }
    }

    // BLOCK 5: Rank over time (hide when Neutral or no non-Static surveys)
    let block5Html = '';
    if (!isNeutral) {
      const periodsAsc = ((ds.series && ds.series.periods) || [])
        .filter((p) => p && p.label && p.label !== 'Static')
        .slice()
        .sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0));
      const rankTiles = [];
      periodsAsc.forEach((p) => {
        const pRows = getPeriodNumericStates(p, stateFeatures, helpers);
        if (pRows.length < 2) return;
        const pSorted = assignRanks(pRows, dir);
        const hit = pSorted.find((r) => r.fid === fid);
        if (!hit) return;
        rankTiles.push({
          label: p.label,
          rankStr: `${hit.rank}/${pSorted.length}`,
          isCurrent: p.label === periodLabel
        });
      });
      if (rankTiles.length) {
        block5Html = `
          <section class="ianv2-block">
            <div class="ianv2-sec-hdr"><span class="ianv2-sec-title">Rank over time</span></div>
            <div class="ianv2-rk-grid">
              ${rankTiles.map((rt) => `
                <div class="ianv2-rk-tile ${rt.isCurrent ? 'is-current' : ''}">
                  <span class="ianv2-rk-yr">${esc(rt.label)}</span>
                  <strong class="ianv2-rk-val">${esc(rt.rankStr)}</strong>
                </div>`).join('')}
            </div>
          </section>`;
      }
    }

    // BLOCK 6: Urban vs rural (two rows with bars)
    let block6Html = '';
    if (helpers.getSiblings) {
      const sibs = helpers.getSiblings(ds);
      const uDs = sibs && sibs.variants && sibs.variants.urban;
      const rDs = sibs && sibs.variants && sibs.variants.rural;
      if (uDs && rDs) {
        if (!uDs.series || !rDs.series) {
          if (!uDs.series) queueSeriesLoad(uDs, helpers, onNeedReload);
          if (!rDs.series) queueSeriesLoad(rDs, helpers, onNeedReload);
        } else {
          const uP = getPeriodObj(uDs, periodLabel);
          const rP = getPeriodObj(rDs, periodLabel);
          const uRaw = uP && uP.values ? uP.values[fid] : null;
          const rRaw = rP && rP.values ? rP.values[fid] : null;
          const uVal = (uRaw != null && uRaw !== '' && Number.isFinite(Number(uRaw))) ? Number(uRaw) : null;
          const rVal = (rRaw != null && rRaw !== '' && Number.isFinite(Number(rRaw))) ? Number(rRaw) : null;
          if (uVal != null && rVal != null) {
            const urMax = ds.unit === '%' ? 100 : Math.max(Math.abs(uVal), Math.abs(rVal), 1e-9);
            const uW = Math.max(3, Math.min(100, (Math.abs(uVal) / Math.max(1e-9, urMax)) * 100));
            const rW = Math.max(3, Math.min(100, (Math.abs(rVal) / Math.max(1e-9, urMax)) * 100));
            block6Html = `
              <section class="ianv2-block">
                <div class="ianv2-sec-hdr"><span class="ianv2-sec-title">Urban vs rural</span></div>
                <div class="ianv2-bar-list">
                  <div class="ianv2-hbar-row">
                    <span class="ianv2-hbar-name">${esc(stateName)} urban</span>
                    <span class="ianv2-hbar-track"><span class="ianv2-hbar-fill is-urban" style="width:${uW.toFixed(1)}%"></span></span>
                    <strong class="ianv2-hbar-val">${esc(fmtVal(uVal, uDs, helpers))}</strong>
                  </div>
                  <div class="ianv2-hbar-row">
                    <span class="ianv2-hbar-name">${esc(stateName)} rural</span>
                    <span class="ianv2-hbar-track"><span class="ianv2-hbar-fill is-rural" style="width:${rW.toFixed(1)}%"></span></span>
                    <strong class="ianv2-hbar-val">${esc(fmtVal(rVal, rDs, helpers))}</strong>
                  </div>
                </div>
              </section>`;
          }
        }
      }
    }

    return buildHeaderHtml(ds, helpers) + block1Html + block2Html + block3Html + block4Html + block5Html + block6Html;
  }

  function render({ container, activeDs, target, stateFeatures, stateDatasets, helpers, onSelectStateFid, onNeedReload }) {
    if (!container) return;
    const html = target
      ? buildStateHtml({ ds: activeDs, feat: target.feature, stateName: target.label, stateFeatures, stateDatasets, helpers, onNeedReload })
      : buildNationalHtml({ ds: activeDs, stateFeatures, stateDatasets, helpers, onNeedReload });

    container.innerHTML = `<div class="ianv2-root">${html}</div>`;

    // Toggle Show all states / Top 5 & Bottom 5
    const toggleBtn = container.querySelector('#ianv2-toggle-all');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        _showAllFurthest = !_showAllFurthest;
        render({ container, activeDs, target, stateFeatures, stateDatasets, helpers, onSelectStateFid, onNeedReload });
      });
    }

    // Wire state navigation clicks (tiles, gap rows, region bars, closest states, urban-rural top 3)
    container.querySelectorAll('[data-ianv2-state]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sfid = btn.dataset.ianv2State;
        if (sfid && onSelectStateFid) onSelectStateFid(sfid);
      });
    });

    // Wire dot hover & tap readouts (Region dots & Report card dots)
    const setReadout = (group, text) => {
      const el = container.querySelector(group === 'rc' ? '#ianv2-rc-readout' : '#ianv2-region-readout');
      if (el) el.textContent = text || '';
    };
    container.querySelectorAll('[data-ianv2-tip]').forEach((dot) => {
      const group = dot.dataset.ianv2TipGroup;
      const msg = dot.dataset.ianv2Tip || '';
      const show = () => setReadout(group, msg);
      dot.addEventListener('mouseenter', show);
      dot.addEventListener('focus', show);
      dot.addEventListener('click', (e) => {
        e.stopPropagation();
        show();
        container.querySelectorAll(`[data-ianv2-tip-group="${group}"]`).forEach((d) => d.classList.remove('is-active'));
        dot.classList.add('is-active');
      });
    });
  }

  window.IndiaAnalysisV2 = { render };
})();
