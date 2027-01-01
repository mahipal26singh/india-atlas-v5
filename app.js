(() => {
  'use strict';

  const PREFS_STORAGE_KEY = 'india-atlas-v3-prefs-v2';
  const ACTIVE_METRIC_STORAGE_KEY = 'india-atlas-v3-active-metric';
  const ACTIVE_PERIOD_STORAGE_KEY = 'india-atlas-v3-active-periods';
  const THEME_STORAGE_KEY = 'india-atlas-v3-theme';

  const SOURCES = {
    geo: { script: 'data/states.js', label: 'Physical Geography', singular: 'State' },
    states: { script: 'data/states.js', label: 'States & UTs', singular: 'State' },
    districts: { script: 'data/districts.js', label: 'Districts', singular: 'District' },
    constituencies: { script: 'data/constituencies.js', label: 'Lok Sabha Constituencies', singular: 'Constituency' },
    constituencies_pre2008: { script: 'data/constituencies_pre2008.js', label: 'Lok Sabha Constituencies (1977–2004)', singular: 'Constituency' },
    assembly: { script: 'data/assembly_meta.js', label: 'State Assembly', singular: 'Assembly Seat' },
    assembly_india: { script: 'data/assembly_india.js?v=1.0', label: 'India Assembly', singular: 'Assembly Seat' },
    neighbors: { script: 'data/neighbors.js', label: 'Neighbors', singular: 'Country' },
    layer_relief_meta: { script: 'data/layers/relief_meta.js?v=3', label: 'Elevation Relief', singular: 'Relief' },
    layer_rivers: { script: 'data/layers/rivers.js?v=3', label: 'Major Rivers', singular: 'River' },
    layer_mountains: { script: 'data/layers/mountains.js?v=3', label: 'Mountain Ranges', singular: 'Mountain Range' },
    layer_peaks: { script: 'data/layers/peaks.js?v=1', label: 'Mountain Peaks', singular: 'Peak' },
    layer_deserts: { script: 'data/layers/deserts.js?v=1', label: 'Deserts', singular: 'Desert' },
    layer_highways: { script: 'data/layers/highways.js?v=1', label: 'Highways', singular: 'Highway' },
    layer_national_parks: { script: 'data/layers/national_parks.js?v=2', label: 'National Parks', singular: 'National Park' },
    layer_capitals: { script: 'data/layers/capitals.js?v=1', label: 'Capitals', singular: 'Capital' }
  };

  const MISSING_DATA_COLOR = '#E5E7EB';

  function hexToRgb(hex) {
    const h = String(hex || '#14b8a6').replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(full, 16);
    if (!Number.isFinite(n)) return [20, 184, 166];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHex(r, g, b) {
    const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
    return '#' + [clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  /**
   * Generate a perceptually balanced 7-shade sequential palette from a single base hex:
   * index 0 = lightest (lowest values) -> index 6 = darkest (highest values),
   * anchoring the base color at index 4. Ensures low-chroma hues stay distinct from #E5E7EB.
   */
  function generateSevenShadePalette(baseHex) {
    const [r, g, b] = hexToRgb(baseHex);
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const whiteTint = chroma < 45 ? [232, 240, 250] : [255, 255, 255];
    const darkShade = chroma < 45 ? [8, 16, 28] : [6, 10, 18];
    const mixRgb = (c1, c2, t) => rgbToHex(
      c1[0] + (c2[0] - c1[0]) * t,
      c1[1] + (c2[1] - c1[1]) * t,
      c1[2] + (c2[2] - c1[2]) * t
    );
    return [
      mixRgb([r, g, b], whiteTint, 0.80),
      mixRgb([r, g, b], whiteTint, 0.60),
      mixRgb([r, g, b], whiteTint, 0.40),
      mixRgb([r, g, b], whiteTint, 0.20),
      rgbToHex(r, g, b),
      mixRgb([r, g, b], darkShade, 0.34),
      mixRgb([r, g, b], darkShade, 0.64)
    ];
  }

  // Centralized indicator palette configuration — add new indicator base palettes here
  const INDICATOR_PALETTE_CONFIG = [
    {
      key: 'pop_growth',
      name: 'Population Growth (Burnt Orange)',
      base: '#EA580C',
      match: (n) => /\b(population\s*growth|decadal\s*growth|pop\s*growth)\b/.test(n)
    },
    {
      key: 'population',
      name: 'Population (Violet)',
      base: '#7C3AED',
      match: (n) => /\b(population|pop)\b/.test(n) && !/\b(density|growth|urban|rural|sex|ratio|rate|share|pct|working)\b/.test(n)
    },
    {
      key: 'hdi',
      name: 'HDI (Royal Blue)',
      base: '#2563EB',
      match: (n) => /\b(hdi|human\s*development)\b/.test(n)
    },
    {
      key: 'literacy',
      name: 'Literacy Rate (Cyan)',
      base: '#0891B2',
      match: (n) => /\b(literacy|lireacy|lit)\b/.test(n)
    },
    {
      key: 'sex_ratio',
      name: 'Sex Ratio (Rose)',
      base: '#DB2777',
      match: (n) => /\bsex\s*ratio\b/.test(n)
    },
    {
      key: 'life_expectancy',
      name: 'Life Expectancy (Emerald)',
      base: '#059669',
      match: (n) => /\blife\s*expectancy\b/.test(n)
    },
    {
      key: 'tfr',
      name: 'Total Fertility Rate (Amber)',
      base: '#D97706',
      match: (n) => /\b(total\s*fertility|fertility\s*rate|tfr)\b/.test(n)
    },
    {
      key: 'urbanisation',
      name: 'Urbanization (Slate Blue)',
      base: '#475569',
      match: (n) => /\burbani[sz]ation\b|\burban\s*(population\s*)?(%|share|pct|rate)\b/.test(n)
    },
    {
      key: 'imr',
      name: 'Infant Mortality Rate (Crimson)',
      base: '#DC2626',
      match: (n) => /\b(infant\s*mortality|imr)\b/.test(n)
    },
    {
      key: 'forest_cover',
      name: 'Forest Cover (Forest Green)',
      base: '#15803D',
      match: (n) => /\bforest\s*cover\b|\bforest\b/.test(n)
    }
  ];

  const COLOR_SCHEMES = {
    ...Object.fromEntries(
      INDICATOR_PALETTE_CONFIG.map((cfg) => [
        cfg.key,
        { name: cfg.name, base: cfg.base, stops: generateSevenShadePalette(cfg.base) }
      ])
    ),
    teal: { name: 'Oceanic Teal', base: '#14B8A6', stops: generateSevenShadePalette('#14B8A6') },
    amber: { name: 'Solar Amber', base: '#D97706', stops: generateSevenShadePalette('#D97706') },
    cobalt: { name: 'Deep Cobalt', base: '#2563EB', stops: generateSevenShadePalette('#2563EB') },
    coral: { name: 'Crimson Rose', base: '#DC2626', stops: generateSevenShadePalette('#DC2626') },
    emerald: { name: 'Forest Emerald', base: '#059669', stops: generateSevenShadePalette('#059669') },
    diverging: { name: 'Amber-Teal Diverging', base: '#0F766E', stops: ['#C2410C', '#F59E0B', '#FBBF24', '#E2E8F0', '#5EEAD4', '#14B8A6', '#0F766E'] },
    diverging_inverted: { name: 'Teal-Amber Diverging (Lower is Good)', base: '#0F766E', stops: ['#0F766E', '#14B8A6', '#5EEAD4', '#E2E8F0', '#FBBF24', '#F59E0B', '#C2410C'] },
    diverging_neutral: { name: 'Blue-Violet Neutral Diverging', base: '#64748B', stops: ['#2563EB', '#60A5FA', '#93C5FD', '#E2E8F0', '#C4B5FD', '#A78BFA', '#7C3AED'] }
  };

  function getIndicatorDirection(ds) {
    const pref = cleanStr((ds && (ds.rankingPref || ds.ranking_preference)) || '').toLowerCase();
    if (pref === 'lower_better') return 'lower_better';
    if (pref === 'neutral' || pref === 'none') return 'neutral';
    return 'higher_better';
  }

  function getDeltaSentiment(val, ds) {
    const n = Number(val);
    if (!Number.isFinite(n) || Math.abs(n) < 1e-12) return 'flat';
    const dir = getIndicatorDirection(ds);
    if (dir === 'neutral') return 'neutral';
    if (dir === 'lower_better') return n < 0 ? 'good' : 'bad';
    return n > 0 ? 'good' : 'bad';
  }

  function getDeltaCssClass(val, ds, style = 'hc') {
    const s = getDeltaSentiment(val, ds);
    if (style === 'explore') {
      if (s === 'good') return 'is-up';
      if (s === 'bad') return 'is-down';
      if (s === 'neutral') return 'is-neutral';
      return '';
    }
    if (s === 'good') return 'hc-delta-pos';
    if (s === 'bad') return 'hc-delta-neg';
    if (s === 'neutral') return 'hc-delta-neutral';
    return 'hc-delta-flat';
  }

  function getDeltaTextColor(val, ds) {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const s = getDeltaSentiment(val, ds);
    if (s === 'good') return isLight ? '#059669' : '#34D399';
    if (s === 'bad') return isLight ? '#E11D48' : '#FB7185';
    if (s === 'neutral') return isLight ? '#475569' : '#94A3B8';
    return isLight ? '#64748b' : '#9eb2c7';
  }

  function resolveDefaultSchemeForIndicator(name) {
    const base = String(name || '')
      .replace(/\s+\((?:total|urban|rural)\)\s*$/i, '')
      .replace(/^(?:total|urban|rural)\s+/i, '');
    const n = base.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!n) return 'teal';
    const found = INDICATOR_PALETTE_CONFIG.find((cfg) => cfg.match(n));
    return found ? found.key : 'teal';
  }

  const TIMELINE_SPEED_MS = {
    '0.5': 3000,
    '1': 1500,
    '2': 750
  };

  const CATEGORICAL_PALETTE = [
    '#14b8a6', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6',
    '#22c55e', '#ef4444', '#06b6d4', '#eab308', '#6366f1',
    '#0ea5e9', '#a855f7', '#84cc16', '#f97316', '#e11d48',
    '#10b981', '#2563eb', '#d946ef', '#ca8a04', '#0d9488',
    '#dc2626', '#4f46e5', '#65a30d', '#0284c7'
  ];

  // Official Lok Sabha & India political party colour reference (names + party codes + common aliases)
  const LOK_SABHA_PARTY_DEFS = [
    { hex: '#003B73', name: 'Aam Aadmi Party', keys: ['aam aadmi party', 'aaap', 'aap'] },
    { hex: '#2962FF', name: 'Aazad Samaj Party (Kanshi Ram)', keys: ['aazad samaj party kanshi ram', 'aspkr', 'asp'] },
    { hex: '#FFB300', name: 'AJSU Party', keys: ['ajsu party', 'ajsup', 'ajsu'] },
    { hex: '#008B50', name: 'All India Anna Dravida Munnetra Kazhagam', keys: ['all india anna dravida munnetra kazhagam', 'aiadmk', 'admk'] },
    { hex: '#971C28', name: 'All India Forward Bloc', keys: ['all india forward bloc', 'aifb'] },
    { hex: '#004D40', name: 'All India Majlis-E-Ittehadul Muslimeen', keys: ['all india majlis e ittehadul muslimeen', 'aimim'] },
    { hex: '#F3AB32', name: 'All India N.R. Congress', keys: ['all india n r congress', 'all india nr congress', 'ainrc'] },
    { hex: '#20C646', name: 'All India Trinamool Congress', keys: ['all india trinamool congress', 'aitc', 'tmc'] },
    { hex: '#178E68', name: 'All India United Democratic Front', keys: ['all india united democratic front', 'aiudf'] },
    { hex: '#2955A3', name: 'Apna Dal', keys: ['apna dal', 'ad'] },
    { hex: '#C218A8', name: 'Apna Dal (Soneylal)', keys: ['apna dal soneylal', 'adal', 'ads'] },
    { hex: '#00BCD4', name: 'Asom Gana Parishad', keys: ['asom gana parishad', 'agp'] },
    { hex: '#0000A5', name: 'Bahujan Samaj Party', keys: ['bahujan samaj party', 'bsp'] },
    { hex: '#F5C400', name: 'Bahujan Vikas Aaghadi', keys: ['bahujan vikas aaghadi', 'bva'] },
    { hex: '#D4AC0D', name: 'Bharat Adivasi Party', keys: ['bharat adivasi party', 'bhrtadvsip', 'bap'] },
    { hex: '#FF9933', name: 'Bharatiya Janata Party', keys: ['bharatiya janata party', 'bjp'] },
    { hex: '#00994C', name: 'Biju Janata Dal', keys: ['biju janata dal', 'bjd'] },
    { hex: '#FF1744', name: 'Communist Party of India', keys: ['communist party of india', 'cpi'], code: 'CPI' },
    { hex: '#CC0000', name: 'Communist Party of India (Marxist)', keys: ['communist party of india marxist', 'cpi m', 'cpm', 'cpim'], code: 'CPI(M)' },
    { hex: '#800020', name: 'Communist Party of India (Marxist-Leninist) Liberation', keys: ['communist party of india marxist leninist liberation', 'cpi ml l', 'cpiml'], code: 'CPI(ML)L' },
    { hex: '#E8B100', name: 'Desiya Murpokku Dravida Kazhagam', keys: ['desiya murpokku dravida kazhagam', 'dmdk'] },
    { hex: '#B00020', name: 'Dravida Munnetra Kazhagam', keys: ['dravida munnetra kazhagam', 'dmk'] },
    { hex: '#F09B24', name: 'Haryana Janhit Congress (BL)', keys: ['haryana janhit congress bl', 'hjcbl'] },
    { hex: '#8D6E63', name: 'Hindustani Awam Morcha (Secular)', keys: ['hindustani awam morcha secular', 'hams', 'ham'] },
    { hex: '#94A3B8', name: 'Independent', keys: ['independent', 'independents', 'ind'], code: 'IND' },
    { hex: '#19AAED', name: 'Indian National Congress', keys: ['indian national congress', 'indian national congress i', 'inc i', 'inci', 'inc'], code: 'INC' },
    { hex: '#2E7D32', name: 'Bharatiya Lok Dal', keys: ['bharatiya lok dal', 'bld'], code: 'BLD' },
    { hex: '#43A047', name: 'Janata Party', keys: ['janata party', 'jnp'], code: 'JNP' },
    { hex: '#2E8B57', name: 'Janata Dal', keys: ['janata dal', 'jd'], code: 'JD' },
    { hex: '#0277BD', name: 'Swatantra Party', keys: ['swatantra party', 'swa'], code: 'SWA' },
    { hex: '#E65100', name: 'Bharatiya Jana Sangh', keys: ['bharatiya jana sangh', 'bjs'], code: 'BJS' },
    { hex: '#1E88E5', name: 'Indian Congress (Socialist)', keys: ['indian congress socialist', 'ics'], code: 'ICS' },
    { hex: '#558B2F', name: 'Samata Party', keys: ['samata party', 'sap'], code: 'SAP' },
    { hex: '#F45BA6', name: 'Bharat Rashtra Samithi', keys: ['bharat rashtra samithi', 'telangana rashtra samithi', 'brs', 'trs'], code: 'BRS' },
    { hex: '#278437', name: 'Indian National Lok Dal', keys: ['indian national lok dal', 'inld'] },
    { hex: '#008751', name: 'Indian Union Muslim League', keys: ['indian union muslim league', 'iuml'] },
    { hex: '#73452D', name: 'Jai Bharat Samanta Party', keys: ['jai bharat samanta party', 'jbsp'] },
    { hex: '#D81B60', name: 'Jammu & Kashmir National Conference', keys: ['jammu and kashmir national conference', 'jkn', 'jknc'] },
    { hex: '#05735D', name: 'Jammu and Kashmir Peoples Democratic Party', keys: ['jammu and kashmir peoples democratic party', 'jammu and kashmir people s democratic party', 'jkpdp', 'pdp'] },
    { hex: '#F44336', name: 'Janasena Party', keys: ['janasena party', 'jnp', 'jsp'] },
    { hex: '#66CC66', name: 'Janata Dal (Secular)', keys: ['janata dal secular', 'jd s', 'jds'] },
    { hex: '#7CB342', name: 'Janata Dal (United)', keys: ['janata dal united', 'jd u', 'jdu'] },
    { hex: '#228B22', name: 'Jharkhand Mukti Morcha', keys: ['jharkhand mukti morcha', 'jmm'] },
    { hex: '#176B39', name: 'Jharkhand Party', keys: ['jharkhand party', 'jkp'] },
    { hex: '#E7BC36', name: 'Jharkhand Vikas Morcha (Prajatantrik)', keys: ['jharkhand vikas morcha prajatantrik', 'jharkhand vikas morcha', 'jvm'] },
    { hex: '#A0522D', name: 'Kerala Congress', keys: ['kerala congress', 'kec'] },
    { hex: '#9C3147', name: 'Kerala Congress (M)', keys: ['kerala congress m', 'kec m', 'kcm'] },
    { hex: '#407AC1', name: 'Lok Janshakti Party', keys: ['lok janshakti party', 'ljp'] },
    { hex: '#8E44AD', name: 'Lok Janshakti Party (Ram Vilas)', keys: ['lok janshakti party ram vilas', 'ljprv', 'ljp rv'] },
    { hex: '#762E38', name: 'Manithaneya Makkal Katchi', keys: ['manithaneya makkal katchi', 'mamak'] },
    { hex: '#6D1B1B', name: 'Marumalarchi Dravida Munnetra Kazhagam', keys: ['marumalarchi dravida munnetra kazhagam', 'mdmk'] },
    { hex: '#244A80', name: "Naga People's Front", keys: ['naga people s front', 'naga peoples front', 'npf'] },
    { hex: '#00A6A6', name: "National People's Party", keys: ['national people s party', 'national peoples party', 'npp'] },
    { hex: '#40C4B4', name: 'Nationalist Congress Party', keys: ['nationalist congress party', 'ncp'] },
    { hex: '#008C95', name: 'Nationalist Congress Party – Sharadchandra Pawar', keys: ['nationalist congress party sharadchandra pawar', 'ncpsp', 'ncp sp'] },
    { hex: '#F2CA18', name: 'Pattali Makkal Katchi', keys: ['pattali makkal katchi', 'pmk'] },
    { hex: '#BD2736', name: 'Peasants and Workers Party of India', keys: ['peasants and workers party of india', 'pwpi'] },
    { hex: '#BE303F', name: 'Puthiya Tamilagam', keys: ['puthiya tamilagam', 'pt'] },
    { hex: '#006400', name: 'Rashtriya Janata Dal', keys: ['rashtriya janata dal', 'rjd'] },
    { hex: '#A4C639', name: 'Rashtriya Lok Dal', keys: ['rashtriya lok dal', 'rld'] },
    { hex: '#349C86', name: 'Rashtriya Lok Samta Party', keys: ['rashtriya lok samta party', 'rlsp'] },
    { hex: '#808000', name: 'Rashtriya Loktantrik Party', keys: ['rashtriya loktantrik party', 'rltp', 'rlp'] },
    { hex: '#E6A714', name: 'Rashtriya Samaj Paksha', keys: ['rashtriya samaj paksha', 'rsps'] },
    { hex: '#A52A2A', name: 'Revolutionary Socialist Party', keys: ['revolutionary socialist party', 'rsp'] },
    { hex: '#E30613', name: 'Samajwadi Party', keys: ['samajwadi party', 'sp'] },
    { hex: '#0047AB', name: 'Shiromani Akali Dal', keys: ['shiromani akali dal', 'sad'] },
    { hex: '#FF5722', name: 'Shiv Sena', keys: ['shiv sena', 'shs'] },
    { hex: '#D35400', name: 'Shiv Sena (Uddhav Balasaheb Thackeray)', keys: ['shiv sena uddhav balasaheb thackeray', 'shiv sena uddhav balasaheb thackrey', 'shsubt', 'ssubt', 'shs ubt'] },
    { hex: '#207F48', name: 'Sikkim Democratic Front', keys: ['sikkim democratic front', 'sdf'] },
    { hex: '#FF7043', name: 'Sikkim Krantikari Morcha', keys: ['sikkim krantikari morcha', 'skm'] },
    { hex: '#45864B', name: 'Socialist Janata (Democratic)', keys: ['socialist janata democratic', 'sjd'] },
    { hex: '#619428', name: 'Swabhimani Paksha', keys: ['swabhimani paksha', 'swp'] },
    { hex: '#F45BA6', name: 'Telangana Rashtra Samithi', keys: ['telangana rashtra samithi', 'trs'], code: 'TRS' },
    { hex: '#FFD600', name: 'Telugu Desam Party', keys: ['telugu desam party', 'tdp'] },
    { hex: '#AB79D6', name: "United People's Party, Liberal", keys: ['united people s party liberal', 'united peoples party liberal', 'uppl'] },
    { hex: '#3949AB', name: 'Viduthalai Chiruthaigal Katchi', keys: ['viduthalai chiruthaigal katchi', 'vck'] },
    { hex: '#673AB7', name: 'Voice of the People Party', keys: ['voice of the people party', 'votpp'] },
    { hex: '#1565C0', name: 'Yuvajana Sramika Rythu Congress Party', keys: ['yuvajana sramika rythu congress party', 'ysrcp'] },
    { hex: '#FBC02D', name: "Zoram People's Movement", keys: ['zoram people s movement', 'zoram peoples movement', 'zpm'] }
  ];

  const PARTY_COLOR_BY_KEY = {};
  const PARTY_NAME_BY_KEY = {};
  const PARTY_CODE_BY_KEY = {};
  const PARTY_HEX_OWNERS = {};
  LOK_SABHA_PARTY_DEFS.forEach((p) => {
    PARTY_HEX_OWNERS[p.hex.toUpperCase()] = p.name;
    const derivedCode = p.code || String(p.keys[p.keys.length - 1] || '').toUpperCase().replace(/\s+/g, '');
    p.keys.forEach((k) => {
      PARTY_COLOR_BY_KEY[k] = p.hex;
      PARTY_NAME_BY_KEY[k] = p.name;
      PARTY_CODE_BY_KEY[k] = derivedCode;
    });
  });

  const COLOR_CLASH_THRESHOLD = 28;
  const AUTO_COLOR_MIN_DIST = 45;

  function normalizeCategoryKey(label) {
    return String(label || '')
      .trim()
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function hexToRgbTuple(hex) {
    const clean = String(hex || '').trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16)
    ];
  }

  function colorDistance(hexA, hexB) {
    const a = hexToRgbTuple(hexA);
    const b = hexToRgbTuple(hexB);
    if (!a || !b) return 999;
    return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
  }

  function hslToHex(h, s, l) {
    const sat = s / 100;
    const lig = l / 100;
    const a = sat * Math.min(lig, 1 - lig);
    const f = (n) => {
      const k = (n + h / 30) % 12;
      const c = lig - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return Math.round(255 * c).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
  }

  function isPartyIndicator(dataset, labels = []) {
    const meta = `${(dataset && dataset.name) || ''} ${(dataset && dataset.category) || ''} ${(dataset && dataset.subcategory) || ''}`.toLowerCase();
    const matchedParties = labels.filter((lbl) => PARTY_COLOR_BY_KEY[normalizeCategoryKey(lbl)]).length;
    if (meta.includes('party') || meta.includes('politic') || meta.includes('government')) {
      return matchedParties >= 1 || labels.length > 0;
    }
    return matchedParties >= 2;
  }

  function findNonClashingColor(usedHexes, seedIdx = 0) {
    for (const candidate of CATEGORICAL_PALETTE) {
      if (usedHexes.every((u) => colorDistance(candidate, u) >= AUTO_COLOR_MIN_DIST)) {
        return candidate.toUpperCase();
      }
    }
    // Relax slightly if palette exhausted, then use golden-angle HSL sweep
    for (let step = 0; step < 96; step++) {
      const hue = Math.round(((seedIdx + step) * 137.508) % 360);
      const sat = 64 + ((step % 3) * 10);
      const lig = 44 + ((step % 4) * 7);
      const cand = hslToHex(hue, sat, lig);
      if (usedHexes.every((u) => colorDistance(cand, u) >= AUTO_COLOR_MIN_DIST)) {
        return cand;
      }
    }
    for (let step = 0; step < 96; step++) {
      const hue = Math.round(((seedIdx + step) * 137.508 + 23) % 360);
      const cand = hslToHex(hue, 68, 52);
      if (usedHexes.every((u) => colorDistance(cand, u) >= COLOR_CLASH_THRESHOLD)) {
        return cand;
      }
    }
    return CATEGORICAL_PALETTE[seedIdx % CATEGORICAL_PALETTE.length].toUpperCase();
  }

  function lookupPartyDefaultColor(label) {
    return PARTY_COLOR_BY_KEY[normalizeCategoryKey(label)] || null;
  }

  function resolveCategoryColorPlan(dataset, allCatSet, counts = {}) {
    const usePartyList = isPartyIndicator(dataset, allCatSet);
    const categoryColors = {};
    const sources = {};
    const usedHexes = [];
    const globalColors = state.globalCategoryColors || {};

    // Priority 1: per-indicator override; 2: global saved label color; 3: attached party list
    allCatSet.forEach((label) => {
      const nKey = normalizeCategoryKey(label);
      const indHex = dataset && dataset.categoryColors && dataset.categoryColors[label];
      const globHex = globalColors[nKey];
      const partyHex = usePartyList ? PARTY_COLOR_BY_KEY[nKey] : null;
      if (indHex) {
        categoryColors[label] = indHex.toUpperCase();
        sources[label] = 'custom';
        usedHexes.push(categoryColors[label]);
      } else if (globHex) {
        categoryColors[label] = globHex.toUpperCase();
        sources[label] = 'saved';
        usedHexes.push(categoryColors[label]);
      } else if (partyHex) {
        categoryColors[label] = partyHex.toUpperCase();
        sources[label] = 'party';
        usedHexes.push(categoryColors[label]);
      }
    });

    // Reserve all party-list hexes during auto-assignment for party indicators so new parties don't clash with list parties
    const avoidHexes = usePartyList
      ? usedHexes.concat(Object.keys(PARTY_HEX_OWNERS))
      : usedHexes.slice();

    // Priority 4: assign unseen / new parties highest frequency first without clashing
    const remaining = allCatSet
      .filter((label) => !categoryColors[label])
      .sort((a, b) => (counts[b] || 0) - (counts[a] || 0) || a.localeCompare(b));

    remaining.forEach((label, idx) => {
      const picked = findNonClashingColor(avoidHexes, idx);
      categoryColors[label] = picked;
      sources[label] = 'auto';
      avoidHexes.push(picked);
      usedHexes.push(picked);
    });

    // Detect any clashes among active categories (or unlisted categories clashing with official party list)
    const clashes = {};
    allCatSet.forEach((label) => {
      const hex = categoryColors[label];
      const other = allCatSet.find((o) => o !== label && colorDistance(hex, categoryColors[o]) < COLOR_CLASH_THRESHOLD);
      if (other) {
        clashes[label] = { target: other, hex: categoryColors[other], inDataset: true };
        return;
      }
      if (usePartyList && sources[label] !== 'party') {
        const listHit = LOK_SABHA_PARTY_DEFS.find((p) => colorDistance(hex, p.hex) < COLOR_CLASH_THRESHOLD && !p.keys.includes(normalizeCategoryKey(label)));
        if (listHit) {
          clashes[label] = { target: `${listHit.name} (Party list)`, hex: listHit.hex, inDataset: false };
        }
      }
    });

    return { categoryColors, sources, clashes, usePartyList };
  }

  function findColorClash(ds, viewCtx, targetLabel, candidateHex) {
    const categories = (viewCtx && viewCtx.categories) || [];
    const curColors = (viewCtx && viewCtx.categoryColors) || {};
    const usePartyList = isPartyIndicator(ds, categories.map((c) => c.label));
    for (const c of categories) {
      if (c.label === targetLabel) continue;
      const otherHex = (ds.categoryColors && ds.categoryColors[c.label]) || curColors[c.label];
      if (otherHex && colorDistance(candidateHex, otherHex) < COLOR_CLASH_THRESHOLD) {
        return {
          targetLabel: c.label,
          otherHex,
          otherSource: (viewCtx && viewCtx.categorySources && viewCtx.categorySources[c.label]) || 'auto',
          inDataset: true
        };
      }
    }
    if (usePartyList) {
      const nKey = normalizeCategoryKey(targetLabel);
      const listHit = LOK_SABHA_PARTY_DEFS.find(
        (p) => !p.keys.includes(nKey) && colorDistance(candidateHex, p.hex) < COLOR_CLASH_THRESHOLD
      );
      if (listHit) {
        return {
          targetLabel: listHit.name,
          otherHex: listHit.hex,
          otherSource: 'party',
          inDataset: false
        };
      }
    }
    return null;
  }

  const STATE_CODES = {
    'andaman and nicobar islands': 'AN',
    'andaman and nicobar island': 'AN',
    'andhra pradesh': 'AP',
    'arunachal pradesh': 'AR',
    'assam': 'AS',
    'bihar': 'BR',
    'chandigarh': 'CH',
    'chhattisgarh': 'CG',
    'dadra and nagar haveli and daman and diu': 'DN',
    'delhi': 'DL',
    'nct of delhi': 'DL',
    'goa': 'GA',
    'gujarat': 'GJ',
    'haryana': 'HR',
    'himachal pradesh': 'HP',
    'jammu and kashmir': 'JK',
    'jharkhand': 'JH',
    'karnataka': 'KA',
    'kerala': 'KL',
    'ladakh': 'LA',
    'lakshadweep': 'LD',
    'madhya pradesh': 'MP',
    'maharashtra': 'MH',
    'manipur': 'MN',
    'meghalaya': 'ML',
    'mizoram': 'MZ',
    'nagaland': 'NL',
    'odisha': 'OD',
    'orissa': 'OD',
    'puducherry': 'PY',
    'pondicherry': 'PY',
    'punjab': 'PB',
    'rajasthan': 'RJ',
    'sikkim': 'SK',
    'tamil nadu': 'TN',
    'telangana': 'TS',
    'tripura': 'TR',
    'uttar pradesh': 'UP',
    'uttarakhand': 'UK',
    'uttaranchal': 'UK',
    'west bengal': 'WB'
  };

  const STATE_ALIASES = {
    'orissa': 'odisha',
    'uttaranchal': 'uttarakhand',
    'pondicherry': 'puducherry',
    'delhi': 'nct of delhi',
    'new delhi': 'nct of delhi',
    'national capital territory of delhi': 'nct of delhi',
    'nct delhi': 'nct of delhi',
    'jammu kashmir': 'jammu and kashmir',
    'j and k': 'jammu and kashmir',
    'jk': 'jammu and kashmir',
    'andaman and nicobar': 'andaman and nicobar islands',
    'andaman and nicobar island': 'andaman and nicobar islands',
    'andaman nicobar': 'andaman and nicobar islands',
    'andaman nicobar islands': 'andaman and nicobar islands',
    'a and n islands': 'andaman and nicobar islands',
    'dadra and nagar haveli': 'dadra and nagar haveli and daman and diu',
    'daman and diu': 'dadra and nagar haveli and daman and diu',
    'dadra and nagar haveli and daman and diu': 'dadra and nagar haveli and daman and diu',
    'dadara and nagar havelli': 'dadra and nagar haveli and daman and diu',
    'dnh and dd': 'dadra and nagar haveli and daman and diu',
    'dnh and daman and diu': 'dadra and nagar haveli and daman and diu',
    'dnhdd': 'dadra and nagar haveli and daman and diu',
    'arunanchal pradesh': 'arunachal pradesh',
    'chhatisgarh': 'chhattisgarh',
    'chattisgarh': 'chhattisgarh',
    'telengana': 'telangana',
    'tamilnadu': 'tamil nadu',
    'maharastra': 'maharashtra',
    'gujrat': 'gujarat',
    'westbengal': 'west bengal'
  };

  const CONSTITUENCY_REGIONS = [
    {
      name: 'Hindi Heartland',
      states: ['Uttar Pradesh', 'Bihar', 'Rajasthan', 'Madhya Pradesh', 'Chhattisgarh', 'Jharkhand', 'Haryana', 'Himachal Pradesh', 'Uttarakhand', 'Delhi']
    },
    {
      name: 'North India',
      states: ['Jammu & Kashmir', 'Ladakh', 'Himachal Pradesh', 'Punjab', 'Haryana', 'Chandigarh', 'Delhi', 'Uttarakhand', 'Uttar Pradesh', 'Rajasthan']
    },
    {
      name: 'South India',
      states: ['Andhra Pradesh', 'Telangana', 'Karnataka', 'Kerala', 'Tamil Nadu', 'Puducherry', 'Lakshadweep']
    },
    {
      name: 'East India',
      states: ['Bihar', 'Jharkhand', 'Odisha', 'West Bengal', 'Andaman & Nicobar Islands']
    },
    {
      name: 'Northeast India',
      states: ['Assam', 'Arunachal Pradesh', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Tripura', 'Sikkim']
    },
    {
      name: 'West India',
      states: ['Maharashtra', 'Gujarat', 'Goa', 'Dadra & Nagar Haveli and Daman & Diu']
    },
    {
      name: 'Central India',
      states: ['Madhya Pradesh', 'Chhattisgarh']
    }
  ];

  const EXPLORE_REGIONS = [
    ...CONSTITUENCY_REGIONS,
    {
      name: 'BIMARU',
      states: ['Bihar', 'Madhya Pradesh', 'Rajasthan', 'Uttar Pradesh']
    },
    {
      name: 'Empowered Action Group (EAG) States',
      states: ['Bihar', 'Jharkhand', 'Madhya Pradesh', 'Chhattisgarh', 'Uttar Pradesh', 'Uttarakhand', 'Rajasthan', 'Odisha']
    }
  ];

  const ASSEMBLY_REGIONS_BY_STATE = {
    rajasthan: [
      {
        name: 'Marwar',
        constituencies: [
          'jaitaran', 'sojat', 'pali', 'marwar junction', 'bali', 'sumerpur',
          'phalodi', 'lohawat', 'shergarh', 'osian', 'bhopalgarh', 'sardarpura',
          'jodhpur', 'soorsagar', 'luni', 'bilara',
          'jaisalmer', 'pokaran',
          'sheo', 'barmer', 'baytoo', 'pachpadra', 'siwana', 'gudha malani', 'chohtan',
          'ahore', 'jalore', 'bhinmal', 'sanchore', 'raniwara',
          'sirohi', 'pindwara abu', 'reodar',
          'ladnun', 'deedwana', 'jayal', 'nagaur', 'khinwsar', 'merta', 'degana', 'makrana', 'parbatsar', 'nawan'
        ]
      },
      {
        name: 'Mewar',
        constituencies: [
          'gogunda', 'jhadol', 'kherwara', 'udaipur rural', 'udaipur', 'mavli',
          'vallabhnagar', 'salumber', 'dhariawad',
          'dungarpur', 'aspur', 'sagwara', 'chorasi',
          'ghatol', 'garhi', 'banswara', 'bagidora', 'kushalgarh',
          'kapasan', 'begun', 'chittorgarh', 'nimbahera', 'bari sadri', 'pratapgarh',
          'bhim', 'kumbhalgarh', 'rajsamand', 'nathdwara',
          'asind', 'mandal', 'sahara', 'bhilwara', 'shahpura', 'jahazpur', 'mandalgarh'
        ]
      }
    ]
  };

  function getAssemblyRegionDefs(stateName) {
    if (!stateName) return [];
    return ASSEMBLY_REGIONS_BY_STATE[canonicalStateKey(stateName)] || [];
  }

  const SEA_LABELS = [
    { name: 'ARABIAN SEA', lat: 14.5, lng: 64.5 },
    { name: 'BAY OF BENGAL', lat: 14.5, lng: 88.0 },
    { name: 'INDIAN OCEAN', lat: 4.0, lng: 78.5 }
  ];

  const DEFAULT_MAP_APPEARANCE = {
    showNames: true,
    showCodes: false,
    showNumbers: true,
    showGrid: false,
    scaleMode: 'all_periods',
    vizMode: 'choropleth'
  };

  function createDefaultAppearanceByMode() {
    return {
      geo: Object.assign({}, DEFAULT_MAP_APPEARANCE),
      states: Object.assign({}, DEFAULT_MAP_APPEARANCE),
      districts: Object.assign({}, DEFAULT_MAP_APPEARANCE),
      constituencies: Object.assign({}, DEFAULT_MAP_APPEARANCE),
      assembly: Object.assign({}, DEFAULT_MAP_APPEARANCE)
    };
  }

  const state = {
    indiaDetailsV2: true,
    districtDetailsV2: true,
    exploreReportcardTest: true,
    view: 'map', // 'geo' | 'map' | 'districts' | 'constituencies' | 'assembly' | 'database'
    drilledState: null, // null when viewing All India states, or state ST_NM when drilled into districts
    assemblyState: '', // '' = 26-state Assembly picker; else canonical state display name
    geoLegendCollapsed: false,
    physicalLayers: {
      mountains: true,
      peaks: true,
      rivers: true,
      deserts: true,
      national_parks: true,
      highways: true,
      capitals: true
    },
    hoveredPhysical: null,
    pinnedPhysical: null,
    _physHighlightMap: {},
    _physLeaveTimer: null,
    viewMode: 'value', // 'value' | 'abs_change' | 'pct_change' | 'rank'
    appearanceByMode: createDefaultAppearanceByMode(),
    posterMode: false,
    posterHeroMetric: 'auto',
    posterCustomIndTitle: '',
    posterCustomLabel: '',
    posterCustomValue: '',
    posterCustomSubtitle: '',
    posterCustomSource: '',
    posterVisible: { indicator: true, hero: true, source: true },
    posterFontScale: { indicator: 1, hero: 1, source: 1 },
    posterAlign: { indicator: 'left', hero: 'left', source: 'left' },
    posterEditorBlock: 'hero',
    posterEditorOpen: false,
    posterBounds: {
      indicator: { west: 82, east: 94, north: 34, south: 30 }, // default I3..N4
      hero: { west: 84, east: 90, north: 16, south: 10 },      // default J12..L14
      source: { west: 66, east: 76, north: 10, south: 8 }      // default A15..E15
    },
    posterBoundsByScope: {},
    exploreOpen: false,
    _exploreReturnView: 'map',
    exploreState: {
      geoLevel: 'states',
      mode: 'maps',
      geoScope: '',
      regionScope: '',
      indId: '',
      slots: [],
      fromPeriod: '',
      toPeriod: '',
      corrIndId: '',
      corrXPeriod: '',
      corrYPeriod: '',
      compareBy: 'states',
      compareStates: ['Rajasthan', 'Maharashtra', 'Kerala'],
      compareItems: [],
      compareRegionMode: 'single',
      compareRegion: 'North India',
      compareRegionA: 'North India',
      compareRegionB: 'South India',
      compareGroupA: ['Rajasthan', 'Uttar Pradesh', 'Bihar', 'Madhya Pradesh'],
      compareGroupB: ['Kerala', 'Tamil Nadu', 'Karnataka', 'Andhra Pradesh'],
      compareGroupMenuOpen: '',
      compareGroupSearch: '',
      compareItemGroupMode: 'two_groups',
      compareItemGroupA: '',
      compareItemGroupB: '',
      compareFromPeriod: '',
      compareToPeriod: '',
      rcToPeriod: '',
      rcFromPeriod: '',
      rcSector: 'total',
      rcSelectedStateFid: '',
      trendsPinnedFid: '',
      trendsTableSortCol: 'change',
      trendsTableSortDir: 'desc',
      trendsTableRegion: '',
      trendsTableSearch: ''
    },
    _explorePathCache: {},
    stateFilter: '',
    regionFilter: '',
    indicatorsByMode: {
      states: null,
      districts: null,
      constituencies: null,
      assembly: null
    },
    allGeoIndicators: null,
    seriesByIndicator: {},
    globalCategoryColors: {},
    globalCategoryColorsLoaded: false,
    rememberGlobalCategoryColors: true,
    categoryByMode: {
      states: 'all',
      districts: 'all',
      constituencies: 'all',
      assembly: 'all'
    },
    yearFilterByMode: {
      states: 'all',
      districts: 'all',
      constituencies: 'all',
      assembly: 'all'
    },
    activeMetricByMode: {
      states: '',
      districts: '',
      constituencies: '',
      assembly: ''
    },
    activePeriodByMode: {
      states: '',
      districts: '',
      constituencies: '',
      assembly: ''
    },
    manualYearPrefByMode: {
      states: '',
      districts: ''
    },
    stateBreakdownPref: 'total',
    latestPrefByMode: {
      states: true,
      districts: true,
      constituencies: true,
      assembly: true
    },
    comparePeriodsByInd: {},
    activeValuesByKey: {},
    stateIndicatorPeriodsCache: {},
    locationDetailsCache: {},
    indiaSummaryCache: {},
    constHoverBundles: {},
    assemblyHoverBundles: {},
    constRankCache: {},
    seriesLoadSeq: 0,
    detailsOpen: false,
    detailsTab: 'records', // 'records' | 'rankings'
    pinnedSelection: null, // { mode, feature, label, parentState }
    hoverPreview: null,    // { mode, feature, label, parentState }
    rankingsSort: 'desc',
    colorDrawerDatasetId: null,
    timelineTimer: null,
    timelinePlaying: false,
    timelineSpeed: '1', // '0.5' | '1' | '2'
    indicatorMenuOpen: false,
    indicatorSearchQuery: '',
    indicatorFocusIdx: -1,
    settingsPopoverOpen: false,
    legendCategoriesExpanded: false,
    searchFocusIdx: -1,
    activeViewResult: null,
    historicalByMode: {
      states: null,
      districts: null,
      constituencies: null
    },
    hoverTimer: null,
    hoverRenderTimer: null,
    hoverLeaveTimer: null,
    hoverTarget: null,
    hoveredFid: null,
    _hoverCardSize: null,
    _hitIndex: null,
    _mapMoving: false,
    _hoverMoveRaf: null,
    _pendingHoverEvent: null,
    pointerInPanel: false,
    detailsCollapsed: {
      government: false,
      geography: false
    },
    analysisChartMode: 'value', // 'value' | 'growth' | 'rank'
    analysisCompareIndia: false,
    analysisExtremesMode: 'highest', // 'highest' | 'lowest'
    constituencyExtremesMode: {
      marginPct: 'highest',
      marginAbs: 'highest',
      turnout: 'highest'
    },
    _pcSeriesLoading: false,
    pcHemiMode: 'party', // 'party' | 'alliance'
    pcPartySortCol: 'seats', // 'seats' | 'change' | 'vote'
    pcPartySortDir: 'desc', // 'desc' | 'asc'
    pcShowAllParties: false,
    pcPinnedPartyKey: '',
    pcHoverPartyKey: '',
    pcHoverSeatFid: '',
    _pcSeatLookup: [],
    _pcSeatPartyByFid: {},
    _pcActiveYear: '',
    analysisMetaOpen: false,
    rankingsGeoFilter: 'all', // 'all' | 'states' | 'uts'
    rankingsSearchQuery: '',
    rankingsExpandedCat: null,
    rankingsCache: {},
    _lastFeatureClickAt: 0
  };

  const UNION_TERRITORY_KEYS = new Set([
    'andaman and nicobar islands',
    'chandigarh',
    'dadra and nagar haveli and daman and diu',
    'nct of delhi',
    'jammu and kashmir',
    'ladakh',
    'lakshadweep',
    'puducherry'
  ]);

  const allData = {
    states: null,
    districts: null,
    constituencies: null,
    assemblyByState: {},
    assembly_india: null,
    neighbors: null,
    layer_rivers: null,
    layer_mountains: null,
    layer_peaks: null,
    layer_deserts: null,
    layer_highways: null,
    layer_relief_meta: null,
    layer_national_parks: null,
    layer_capitals: null
  };

  let map = null;
  let neighborsLayer = null;
  let neighborLabelsGroup = null;
  let indiaMaskLayer = null;
  let activeLayer = null;
  let hoverOutlineLayer = null;
  let hoverOutlineRenderer = null;
  let selectedOutlineLayer = null;
  let selectedOutlineRenderer = null;
  let stateOutlineLayer = null;
  let stateBackdropLayer = null;
  let districtBgLayer = null;
  let mountainReliefOverlay = null;
  let physicalStateBorderLayer = null;
  let physicalLayersGroup = null;
  let physicalLayerRenderer = null;
  let geoGridLayer = null;
  let bubblesGroup = null;
  let labelsGroup = null;
  let initialIndiaBounds = null;
  let currentLayerBounds = null;

  const $ = (id) => document.getElementById(id);

  // ---------- Utility & Normalization ----------
  function cleanStr(v) {
    return String(v == null ? '' : v).trim();
  }

  function normText(v) {
    return cleanStr(v)
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function canonicalStateKey(v) {
    const n = normText(v);
    return STATE_ALIASES[n] || n;
  }

  function featureName(mode, feature) {
    const p = (feature && feature.properties) || {};
    if (mode === 'states' || mode === 'geo') {
      const raw = p.ST_NM || p.STNAME || 'Unknown State';
      const n = normText(raw);
      if (n === 'tamil nadu') return 'Tamil Nadu';
      if (n === 'nct of delhi') return 'Delhi';
      return raw;
    }
    if (mode === 'districts') return p.DISTRICT || p.dtname || 'Unknown District';
    if (mode === 'assembly') return p.ac_name || p.AC_NAME || 'Unknown Constituency';
    return p.pc_name || p.PC_NAME || 'Unknown Constituency';
  }

  function featureParentState(mode, feature) {
    const p = (feature && feature.properties) || {};
    const raw = (mode === 'states' || mode === 'geo' || mode === 'districts') ? (p.ST_NM || '') : (p.st_name || p.ST_NM || '');
    return normText(raw) === 'nct of delhi' ? 'Delhi' : raw;
  }

  function featureStateCode(feature) {
    const name = featureName('states', feature);
    const key = normText(name);
    if (STATE_CODES[key]) return STATE_CODES[key];
    const canon = canonicalStateKey(name);
    if (STATE_CODES[canon]) return STATE_CODES[canon];
    const p = (feature && feature.properties) || {};
    return p.STCODE11 ? String(p.STCODE11) : name.slice(0, 2).toUpperCase();
  }

  const TELANGANA_PRE2008_NAMES = new Set([
    'adilabad', 'peddapalli', 'karimnagar', 'hanamkonda', 'warangal',
    'khammam', 'bhadrachalam', 'nalgonda', 'miryalguda', 'siddipet',
    'medak', 'hyderabad', 'secunderabad', 'mahabubnagar', 'nagarkurnool', 'nizamabad'
  ]);

  function isPre2008Period(periodLabel) {
    const yr = extractPeriodYear(periodLabel, null);
    return Boolean(yr && yr >= 1950 && yr <= 2008);
  }

  function activeConstituencyEraPeriod() {
    const m = currentGeoMode() === 'assembly' ? 'assembly' : 'constituencies';
    const yf = state.yearFilterByMode[m];
    if (yf && yf !== 'all' && yf !== 'Static') return yf;
    const ds = activeDatasetForMode(m);
    if (ds && ds.year && ds.year !== 'Static') return ds.year;
    return state.activePeriodByMode[m] || '';
  }

  function isPre2008ConstituenciesActive() {
    return isPre2008Period(activeConstituencyEraPeriod());
  }

  function featureId(mode, feature) {
    const p = (feature && feature.properties) || {};
    if (mode === 'states' || mode === 'geo') return `st:${canonicalStateKey(featureName(mode, feature))}`;
    if (mode === 'districts') {
      const rawCode = p.District_LGD != null
        ? cleanStr(p.District_LGD)
        : (p.DISTRICT_L != null ? cleanStr(p.DISTRICT_L) : (p.censuscode != null ? cleanStr(p.censuscode) : ''));
      const code = rawCode || normText(featureName(mode, feature));
      return `dt:${canonicalStateKey(featureParentState(mode, feature))}:${normText(featureName(mode, feature))}:${code}`;
    }
    if (mode === 'assembly') {
      const stKey = canonicalStateKey(featureParentState('assembly', feature));
      const acNo = String(p.ac_no || 0).padStart(3, '0');
      return `ac:${stKey}:${acNo}`;
    }
    const prefix = p.delimitation === 'pre2008' ? 'pc04' : 'pc';
    return `${prefix}:${canonicalStateKey(featureParentState(mode, feature))}:${normText(featureName(mode, feature))}:${p.pc_id || ''}`;
  }

  function getMapAppearance(modeArg = currentGeoMode()) {
    const key = ['geo', 'states', 'districts', 'constituencies', 'assembly'].includes(modeArg) ? modeArg : 'states';
    if (!state.appearanceByMode || typeof state.appearanceByMode !== 'object') {
      state.appearanceByMode = createDefaultAppearanceByMode();
    }
    if (!state.appearanceByMode[key] || typeof state.appearanceByMode[key] !== 'object') {
      state.appearanceByMode[key] = Object.assign({}, DEFAULT_MAP_APPEARANCE);
    }
    return state.appearanceByMode[key];
  }

  function currentGeoMode() {
    if (state.view === 'geo') return 'geo';
    if (state.view === 'assembly') return 'assembly';
    if (state.view === 'constituencies') return 'constituencies';
    if (state.view === 'districts') return 'districts';
    if (state.view === 'map') return state.drilledState ? 'districts' : 'states';
    return null;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ---------- Lightweight UI Preferences & SQLite Sync ----------
  function loadStoredState() {
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === 'light' || savedTheme === 'dark') {
      document.documentElement.setAttribute('data-theme', savedTheme);
    }
    updateThemeIcon();

    try {
      const rawPrefs = localStorage.getItem(PREFS_STORAGE_KEY);
      if (rawPrefs) {
        const p = JSON.parse(rawPrefs);
        if (p && typeof p === 'object') {
          if (p.categoryByMode) Object.assign(state.categoryByMode, p.categoryByMode);
          if (p.yearFilterByMode) Object.assign(state.yearFilterByMode, p.yearFilterByMode);
          if (p.activeMetricByMode) Object.assign(state.activeMetricByMode, p.activeMetricByMode);
          if (p.activePeriodByMode) Object.assign(state.activePeriodByMode, p.activePeriodByMode);
          if (p.manualYearPrefByMode && typeof p.manualYearPrefByMode === 'object') {
            Object.assign(state.manualYearPrefByMode, p.manualYearPrefByMode);
          }
          if (['total', 'urban', 'rural'].includes(p.stateBreakdownPref)) {
            state.stateBreakdownPref = p.stateBreakdownPref;
          }
          if (p.latestPrefByMode) Object.assign(state.latestPrefByMode, p.latestPrefByMode);
          if (p.comparePeriodsByInd) Object.assign(state.comparePeriodsByInd, p.comparePeriodsByInd);
          if (['value', 'abs_change', 'pct_change', 'rank'].includes(p.viewMode)) state.viewMode = p.viewMode;
          if (typeof p.geoLegendCollapsed === 'boolean') state.geoLegendCollapsed = p.geoLegendCollapsed;
          if (p.physicalLayers && typeof p.physicalLayers === 'object') {
            Object.assign(state.physicalLayers, p.physicalLayers);
          }
          if (['0.5', '1', '2'].includes(String(p.timelineSpeed))) state.timelineSpeed = String(p.timelineSpeed);
          if (p.appearanceByMode && typeof p.appearanceByMode === 'object') {
            ['geo', 'states', 'districts', 'constituencies', 'assembly'].forEach((mk) => {
              const src = p.appearanceByMode[mk];
              if (!src || typeof src !== 'object') return;
              const dst = getMapAppearance(mk);
              if (typeof src.showNames === 'boolean') dst.showNames = src.showNames;
              if (typeof src.showCodes === 'boolean') dst.showCodes = src.showCodes;
              if (typeof src.showNumbers === 'boolean') dst.showNumbers = src.showNumbers;
              if (typeof src.showGrid === 'boolean') dst.showGrid = src.showGrid;
              if (['all_periods', 'current_period'].includes(src.scaleMode)) dst.scaleMode = src.scaleMode;
              if (['choropleth', 'bubbles'].includes(src.vizMode)) dst.vizMode = src.vizMode;
            });
          }
        }
      } else {
        const rawActive = localStorage.getItem(ACTIVE_METRIC_STORAGE_KEY);
        if (rawActive) Object.assign(state.activeMetricByMode, JSON.parse(rawActive) || {});
        const rawPeriods = localStorage.getItem(ACTIVE_PERIOD_STORAGE_KEY);
        if (rawPeriods) Object.assign(state.activePeriodByMode, JSON.parse(rawPeriods) || {});
      }
    } catch {
      // ignore malformed preferences
    }
    state.yearFilterByMode.states = 'all';
    state.categoryByMode.states = 'all';
  }

  function persistActiveMetrics() {
    try {
      localStorage.setItem(ACTIVE_METRIC_STORAGE_KEY, JSON.stringify(state.activeMetricByMode));
      localStorage.setItem(ACTIVE_PERIOD_STORAGE_KEY, JSON.stringify(state.activePeriodByMode));
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({
        categoryByMode: state.categoryByMode,
        yearFilterByMode: state.yearFilterByMode,
        activeMetricByMode: state.activeMetricByMode,
        activePeriodByMode: state.activePeriodByMode,
        manualYearPrefByMode: state.manualYearPrefByMode,
        stateBreakdownPref: state.stateBreakdownPref,
        latestPrefByMode: state.latestPrefByMode,
        comparePeriodsByInd: state.comparePeriodsByInd,
        viewMode: state.viewMode,
        geoLegendCollapsed: state.geoLegendCollapsed,
        physicalLayers: state.physicalLayers,
        timelineSpeed: state.timelineSpeed,
        appearanceByMode: state.appearanceByMode
      }));
    } catch {
      // ignore
    }
  }

  function invalidateDataCaches() {
    state.indicatorsByMode = { states: null, districts: null, constituencies: null, assembly: null };
    state.allGeoIndicators = null;
    state.seriesByIndicator = {};
    state.activeValuesByKey = {};
    state.stateIndicatorPeriodsCache = {};
    state.locationDetailsCache = {};
    state.indiaSummaryCache = {};
    state.constHoverBundles = {};
    state.assemblyHoverBundles = {};
    state.constRankCache = {};
    state.historicalByMode = { states: null, districts: null, constituencies: null, assembly: null };
    state.rankingsCache = {};
  }

  async function ensureConstituencyHoverBundle(delim = 'modern', force = false) {
    const key = delim === 'pre2008' ? 'pre2008' : 'modern';
    if (!force && state.constHoverBundles[key]) {
      return state.constHoverBundles[key];
    }
    try {
      const resp = await fetch(`/api/map/constituency_hover_bundle?delimitation=${encodeURIComponent(key)}`);
      if (!resp.ok) return null;
      const data = await resp.json();
      state.constHoverBundles[key] = data;
      return data;
    } catch {
      return null;
    }
  }

  async function ensureAssemblyHoverBundle(stateName = '', force = false) {
    const rawName = cleanStr(stateName);
    const isIndia = rawName === '__india__' || (!rawName && !state.assemblyState);
    const st = isIndia ? '' : (rawName || cleanStr(state.assemblyState));
    const key = isIndia ? '__india__' : canonicalStateKey(st);
    if (!key) return null;
    if (!force && state.assemblyHoverBundles[key]) {
      return state.assemblyHoverBundles[key];
    }
    try {
      const qs = st ? `&state=${encodeURIComponent(st)}` : '';
      const resp = await fetch(`/api/map/constituency_hover_bundle?geo_type=assembly${qs}`);
      if (!resp.ok) return null;
      const data = await resp.json();
      state.assemblyHoverBundles[key] = data;
      return data;
    } catch {
      return null;
    }
  }

  async function ensureModeIndicatorsLoaded(mode, force = false) {
    if (!mode) return [];
    const scopeKey = mode === 'assembly' ? canonicalStateKey(state.assemblyState || '') : '';
    if (!force && Array.isArray(state.indicatorsByMode[mode]) && (mode !== 'assembly' || state._assemblyIndScope === scopeKey)) {
      return state.indicatorsByMode[mode];
    }
    const qs = (mode === 'assembly' && state.assemblyState)
      ? `&state=${encodeURIComponent(state.assemblyState)}`
      : '';
    const resp = await fetch(`/api/map/indicators?geo_type=${encodeURIComponent(mode)}${qs}`);
    if (!resp.ok) return [];
    const data = await resp.json();
    const mapped = (data.items || [])
      .filter((item) => item.data_type === 'numeric' || item.data_type === 'categorical')
      .map((item) => ({
        id: String(item.id),
        numericId: item.id,
        name: item.name,
        shortName: item.short_name || '',
        slug: item.slug || '',
        mode: item.geo_type,
        categoryId: item.category_id,
        category: item.category_name || 'Other',
        subcategory: item.subcategory || '',
        valueType: item.data_type,
        unit: item.unit || '',
        defaultSource: item.default_source || '',
        description: item.description || '',
        displayFormat: item.display_format || '',
        rankingPref: item.ranking_preference === 'none' ? 'neutral' : (item.ranking_preference || 'higher_better'),
        scheme: (!item.color_scheme || item.color_scheme === 'teal')
          ? resolveDefaultSchemeForIndicator(item.name)
          : item.color_scheme,
        customStops: item.custom_stops || null,
        categoryColors: item.category_colors || null,
        periods: item.periods || [],
        periodRange: item.period_range || '',
        latestPeriod: item.latest_period || '',
        variantGroup: item.variant_group || '',
        variantKey: (item.variant_key || '').toLowerCase(),
        matchedCount: item.matched_count || 0,
        totalLocations: item.total_locations || 0,
        year: '',
        values: {},
        series: null
      }));
    state.indicatorsByMode[mode] = mapped;
    if (mode === 'assembly') state._assemblyIndScope = scopeKey;
    return mapped;
  }

  async function ensureAllGeoIndicatorsLoaded(force = false) {
    if (!force && Array.isArray(state.allGeoIndicators)) {
      return state.allGeoIndicators;
    }
    const resp = await fetch('/api/map/indicators?geo_type=all');
    if (!resp.ok) return [];
    const data = await resp.json();
    state.allGeoIndicators = (data.items || []).filter(
      (item) => item.data_type === 'numeric' || item.data_type === 'categorical'
    );
    return state.allGeoIndicators;
  }

  function getScopeSeriesPeriods(ds) {
    const rawPeriods = (ds && ds.series && ds.series.periods) || (ds && ds.periods) || [];
    if (!ds || ds.mode !== 'assembly') return rawPeriods;
    if (!state.assemblyState) return rawPeriods;
    const prefix = `ac:${canonicalStateKey(state.assemblyState)}:`;
    const filtered = rawPeriods.filter((p) =>
      p && !p.is_latest_composite && p.values && Object.keys(p.values).some((k) => k.startsWith(prefix))
    );
    return filtered.length ? filtered : (ds.periods || rawPeriods).filter((p) => !p.is_latest_composite);
  }

  const _seriesInFlightById = new Map();

  async function ensureSeriesLoaded(ds, force = false) {
    if (!ds) return null;
    if (!force && state.seriesByIndicator[ds.numericId]) {
      const cached = state.seriesByIndicator[ds.numericId];
      if (ds.mode === 'assembly' && state.assemblyState) {
        const prefix = `ac:${canonicalStateKey(state.assemblyState)}:`;
        const scopedPeriods = (cached.periods || []).filter((p) =>
          p && !p.is_latest_composite && p.values && Object.keys(p.values).some((k) => k.startsWith(prefix))
        );
        const scopedMap = {};
        scopedPeriods.forEach((p) => { scopedMap[p.label] = p; });
        ds.series = Object.assign({}, cached, { periods: scopedPeriods, periodMap: scopedMap });
      } else {
        ds.series = cached;
      }
      return ds.series;
    }
    const reqKey = `${ds.numericId}::${ds.mode === 'assembly' ? '1' : '0'}`;
    let reqPromise = !force ? _seriesInFlightById.get(reqKey) : null;
    if (!reqPromise) {
      const ilQs = ds.mode === 'assembly' ? '&include_latest=1' : '';
      reqPromise = (async () => {
        const resp = await fetch(`/api/map/series?indicator_id=${encodeURIComponent(ds.numericId)}${ilQs}`);
        if (!resp.ok) return null;
        const data = await resp.json();
        const periodMap = {};
        (data.periods || []).forEach((p) => {
          periodMap[p.label] = p;
        });
        const series = Object.assign({}, data, { periodMap });
        state.seriesByIndicator[ds.numericId] = series;
        return series;
      })().finally(() => {
        if (_seriesInFlightById.get(reqKey) === reqPromise) {
          _seriesInFlightById.delete(reqKey);
        }
      });
      if (!force) _seriesInFlightById.set(reqKey, reqPromise);
    }
    const series = await reqPromise;
    if (!series) return null;
    const data = series;
    if (ds.mode === 'assembly' && state.assemblyState) {
      const prefix = `ac:${canonicalStateKey(state.assemblyState)}:`;
      const scopedPeriods = (data.periods || []).filter((p) =>
        p && !p.is_latest_composite && p.values && Object.keys(p.values).some((k) => k.startsWith(prefix))
      );
      const scopedMap = {};
      scopedPeriods.forEach((p) => { scopedMap[p.label] = p; });
      ds.series = Object.assign({}, series, { periods: scopedPeriods, periodMap: scopedMap });
      if (scopedPeriods.length) {
        ds.periods = scopedPeriods.map((p) => ({ label: p.label, sort: p.sort, count: p.matched_count }));
        ds.latestPeriod = scopedPeriods[scopedPeriods.length - 1].label;
      }
      return ds.series;
    }
    ds.series = series;
    if (Array.isArray(data.periods) && data.periods.length) {
      ds.periods = data.periods.map((p) => ({ label: p.label, sort: p.sort, count: p.matched_count }));
      ds.latestPeriod = data.periods[data.periods.length - 1].label;
    }
    return series;
  }

  function isIndicatorDrivenFilterMode(mode) {
    return mode === 'states' || mode === 'districts';
  }

  function getStateIndicatorPeriodsDesc(ds) {
    if (!ds) return [];
    const cacheKey = `${ds.id}::${ds.series ? 's' : 'p'}`;
    if (state.stateIndicatorPeriodsCache[cacheKey]) {
      return state.stateIndicatorPeriodsCache[cacheKey];
    }
    const rawPeriods = (ds.series && Array.isArray(ds.series.periods))
      ? ds.series.periods
      : (Array.isArray(ds.periods) ? ds.periods : []);
    const dedup = new Map();
    rawPeriods.forEach((p) => {
      if (!p || !p.label) return;
      if (p.matched_count != null && p.matched_count <= 0) return;
      if (p.count != null && p.count <= 0) return;
      if (p.values && Object.keys(p.values).length === 0) return;
      const lbl = String(p.label);
      const sVal = Number(p.sort) || 0;
      const prev = dedup.get(lbl);
      if (!prev || sVal > prev.sort) {
        dedup.set(lbl, { label: lbl, sort: sVal });
      }
    });
    const sorted = Array.from(dedup.values()).sort((a, b) => {
      if (a.label === 'Static' && b.label !== 'Static') return 1;
      if (b.label === 'Static' && a.label !== 'Static') return -1;
      if (b.sort !== a.sort) return b.sort - a.sort;
      return b.label.localeCompare(a.label);
    });
    state.stateIndicatorPeriodsCache[cacheKey] = sorted;
    return sorted;
  }

  function parseIndicatorVariant(ds) {
    if (!ds) return { groupKey: '', groupName: '', variant: 'total' };
    const vg = cleanStr(ds.variantGroup || '');
    const vk = cleanStr(ds.variantKey || '').toLowerCase();
    if (vg && ['total', 'urban', 'rural'].includes(vk)) {
      return { groupKey: normText(vg), groupName: vg, variant: vk };
    }
    const rawName = cleanStr(ds.name || '');
    if (isIndicatorDrivenFilterMode(ds.mode)) {
      const m = rawName.match(/^(.+?)(?:\s+\((total|urban|rural)\)|\s+[-–—:]\s+(total|urban|rural))$/i);
      if (m) {
        const gName = cleanStr(m[1]);
        const varWord = (m[2] || m[3] || 'total').toLowerCase();
        return { groupKey: normText(gName), groupName: gName, variant: varWord };
      }
      const pm = rawName.match(/^(total|urban|rural)\s+(.+)$/i);
      if (pm) {
        const varWord = pm[1].toLowerCase();
        const rest = cleanStr(pm[2]);
        const restKey = normText(rest);
        if (restKey) {
          const allModeDs = datasetsForMode(ds.mode);
          const hasUrbanOrRuralSibling = allModeDs.some((other) => {
            const oNorm = normText(other.name || '');
            return oNorm === `urban ${restKey}` || oNorm === `rural ${restKey}`;
          });
          if (hasUrbanOrRuralSibling) {
            return { groupKey: restKey, groupName: rest, variant: varWord };
          }
        }
      }
    }
    return { groupKey: normText(rawName), groupName: rawName, variant: 'total' };
  }

  function getStateVariantSiblings(ds) {
    if (!ds) return { groupKey: '', baseName: '', variants: {}, list: [] };
    const info = parseIndicatorVariant(ds);
    const list = datasetsForMode(ds.mode || 'states').filter((d) => parseIndicatorVariant(d).groupKey === info.groupKey);
    const variants = {};
    list.forEach((d) => {
      const v = parseIndicatorVariant(d).variant;
      if (!variants[v]) variants[v] = d;
    });
    const baseName = info.groupName || (variants.total && variants.total.name) || ds.name;
    return { groupKey: info.groupKey, baseName, variants, list: list.length ? list : [ds] };
  }

  function stateVariantHasPeriod(variantDs, periodLabel) {
    if (!variantDs) return false;
    const desc = getStateIndicatorPeriodsDesc(variantDs);
    if (!periodLabel || periodLabel === 'Static') return desc.length > 0;
    return desc.some((p) => p.label === periodLabel);
  }

  function getStateGroupPeriodsDesc(ds) {
    const sibs = getStateVariantSiblings(ds);
    const dedup = new Map();
    sibs.list.forEach((vds) => {
      getStateIndicatorPeriodsDesc(vds).forEach((p) => {
        const prev = dedup.get(p.label);
        if (!prev || p.sort > prev.sort) dedup.set(p.label, { label: p.label, sort: p.sort });
      });
    });
    return Array.from(dedup.values()).sort((a, b) => {
      if (a.label === 'Static' && b.label !== 'Static') return 1;
      if (b.label === 'Static' && a.label !== 'Static') return -1;
      if (b.sort !== a.sort) return b.sort - a.sort;
      return b.label.localeCompare(a.label);
    });
  }

  function resolveStateVariantForGroup(dsOrSibs, desiredBreakdown = 'total', desiredPeriod = '') {
    const sibs = (dsOrSibs && dsOrSibs.variants) ? dsOrSibs : getStateVariantSiblings(dsOrSibs);
    const order = [desiredBreakdown, 'total', 'urban', 'rural'].filter((v, idx, arr) => v && arr.indexOf(v) === idx);
    if (desiredPeriod && desiredPeriod !== 'Static') {
      for (const vk of order) {
        const cand = sibs.variants[vk];
        if (cand && stateVariantHasPeriod(cand, desiredPeriod)) {
          return { ds: cand, variant: vk, sibs };
        }
      }
    }
    for (const vk of order) {
      if (sibs.variants[vk]) {
        return { ds: sibs.variants[vk], variant: vk, sibs };
      }
    }
    const fallback = sibs.list[0] || null;
    return { ds: fallback, variant: fallback ? parseIndicatorVariant(fallback).variant : 'total', sibs };
  }

  async function ensureActiveValuesLoaded(ds, requestedPeriod = '') {
    if (!ds) return;
    const series = await ensureSeriesLoaded(ds);
    const periods = getScopeSeriesPeriods(ds);
    let period = '';

    if (isIndicatorDrivenFilterMode(ds.mode)) {
      const m = ds.mode;
      state.yearFilterByMode[m] = 'all';
      state.categoryByMode[m] = 'all';
      const descAll = getStateIndicatorPeriodsDesc(ds);
      const nonStatic = descAll.filter((p) => p.label !== 'Static');
      const manualYr = state.manualYearPrefByMode[m] || '';
      period = requestedPeriod || '';
      if (!nonStatic.length) {
        period = descAll.length ? descAll[0].label : 'Static';
      } else if (!period || !nonStatic.some((p) => p.label === period)) {
        if (manualYr && nonStatic.some((p) => p.label === manualYr)) {
          period = manualYr;
        } else {
          period = nonStatic[0].label;
        }
      }
    } else {
      const yf = state.yearFilterByMode[ds.mode] || 'all';
      const useLatest = Boolean(state.latestPrefByMode[ds.mode]) && !requestedPeriod && yf === 'all';
      period = useLatest
        ? ''
        : (requestedPeriod || (yf !== 'all' ? yf : '') || state.activePeriodByMode[ds.mode] || '');

      if (!periods.length) {
        period = 'Static';
      } else if (!period || !periods.some((p) => p.label === period)) {
        period = periods[periods.length - 1].label;
      }
    }

    state.activePeriodByMode[ds.mode] = period;
    ds.year = period;

    if (series && series.periodMap && series.periodMap[period]) {
      const pObj = series.periodMap[period];
      ds.values = pObj.values || {};
      ds.matchedCount = pObj.matched_count || 0;
      ds.activePeriodMeta = pObj;
      return;
    }

    const cacheKey = `${ds.numericId}::${period}`;
    if (state.activeValuesByKey[cacheKey]) {
      ds.values = state.activeValuesByKey[cacheKey].values || {};
      return;
    }

    const resp = await fetch(`/api/map/values?indicator_id=${encodeURIComponent(ds.numericId)}&period=${encodeURIComponent(period)}`);
    if (!resp.ok) {
      ds.values = {};
      return;
    }
    const data = await resp.json();
    state.activeValuesByKey[cacheKey] = data;
    ds.values = data.values || {};
    ds.matchedCount = data.matched_count || 0;
    ds.activePeriodMeta = null;
  }

  function activeLocationPeriod(mode) {
    const yf = state.yearFilterByMode[mode];
    if (yf && yf !== 'all' && yf !== 'Static' && yf !== 'Latest') return yf;
    const ds = activeDatasetForMode(mode);
    const yr = (ds && ds.year && ds.year !== 'Static' && ds.year !== 'Latest') ? ds.year : '';
    return yr || '';
  }

  function getCachedLocationDetails(locationId, mode) {
    const p = activeLocationPeriod(mode);
    return state.locationDetailsCache[`${locationId}::${p}`] || null;
  }

  async function fetchLocationDetails(locationId, period = '') {
    const pKey = String(period || '');
    const cacheKey = `${locationId}::${pKey}`;
    if (state.locationDetailsCache[cacheKey]) {
      return state.locationDetailsCache[cacheKey];
    }
    const qs = pKey ? `?period=${encodeURIComponent(pKey)}` : '';
    const resp = await fetch(`/api/map/location/${encodeURIComponent(locationId)}${qs}`);
    if (!resp.ok) return null;
    const data = await resp.json();
    state.locationDetailsCache[cacheKey] = data;
    return data;
  }

  function getCachedIndiaSummary(period = '') {
    const pKey = String(period || '');
    return state.indiaSummaryCache[pKey] || null;
  }

  async function fetchIndiaSummary(period = '') {
    const pKey = String(period || '');
    if (state.indiaSummaryCache[pKey]) {
      return state.indiaSummaryCache[pKey];
    }
    const qs = pKey ? `?period=${encodeURIComponent(pKey)}` : '';
    const resp = await fetch(`/api/map/india_summary${qs}`);
    if (!resp.ok) return null;
    const data = await resp.json();
    state.indiaSummaryCache[pKey] = data;
    return data;
  }

  async function ensureHistoricalContextLoaded(mode, force = false) {
    if (!mode) return {};
    if (!force && state.historicalByMode[mode]) {
      return state.historicalByMode[mode];
    }
    const resp = await fetch(`/api/map/historical_context?geo_type=${encodeURIComponent(mode)}`);
    if (!resp.ok) return {};
    const data = await resp.json();
    state.historicalByMode[mode] = data.by_location || {};
    return state.historicalByMode[mode];
  }

  // ---------- Theme ----------
  function updateThemeIcon() {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const sun = document.querySelector('.icon-sun');
    const moon = document.querySelector('.icon-moon');
    if (sun) sun.classList.toggle('hidden', !isLight);
    if (moon) moon.classList.toggle('hidden', isLight);
  }

  function toggleTheme() {
    const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    const next = cur === 'light' ? 'dark' : 'light';
    document.documentElement.classList.add('theme-switching');
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem(THEME_STORAGE_KEY, next);
    updateThemeIcon();
    styleStaticBaseLayers();
    state._skipNextLayerTween = true;
    if (state.exploreOpen) renderExplorePage();
    else if (state.view !== 'database') renderActiveMapLayer(false);
    void document.documentElement.offsetHeight;
    requestAnimationFrame(() => document.documentElement.classList.remove('theme-switching'));
  }

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  // ---------- Data Script Loader ----------
  const scriptPromises = {};
  const assemblyStatePromises = {};

  function getAssemblyMetaList() {
    return (window.ATLAS_DATA && Array.isArray(window.ATLAS_DATA.assemblyMeta)) ? window.ATLAS_DATA.assemblyMeta : [];
  }

  function getAssemblyMetaItem(stateName) {
    const canon = canonicalStateKey(stateName);
    if (!canon) return null;
    return getAssemblyMetaList().find((m) => canonicalStateKey(m.state) === canon) || null;
  }

  function ensureAssemblyStateData(stateName) {
    const meta = getAssemblyMetaItem(stateName);
    if (!meta) return Promise.resolve(null);
    const canon = canonicalStateKey(meta.state);
    if (allData.assemblyByState[canon]) return Promise.resolve(allData.assemblyByState[canon]);
    const existingGlobal = window.ATLAS_DATA && window.ATLAS_DATA.assemblyByState && window.ATLAS_DATA.assemblyByState[meta.state];
    if (existingGlobal) {
      allData.assemblyByState[canon] = existingGlobal;
      return Promise.resolve(existingGlobal);
    }
    if (assemblyStatePromises[canon]) return assemblyStatePromises[canon];

    assemblyStatePromises[canon] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `data/assembly/${meta.slug}.js?v=1.0`;
      s.async = true;
      s.onload = () => {
        const fc = window.ATLAS_DATA && window.ATLAS_DATA.assemblyByState && window.ATLAS_DATA.assemblyByState[meta.state];
        if (fc) {
          allData.assemblyByState[canon] = fc;
          resolve(fc);
        } else {
          reject(new Error(`Assembly boundary payload missing for "${meta.state}".`));
        }
      };
      s.onerror = () => reject(new Error(`Failed to load assembly map for "${meta.state}".`));
      document.head.appendChild(s);
    });
    return assemblyStatePromises[canon];
  }

  function ensureScriptData(key) {
    const targetKey = key === 'assembly_india' ? 'assemblyIndia' : key;
    if (allData[key]) return Promise.resolve(allData[key]);
    if (window.ATLAS_DATA && window.ATLAS_DATA[targetKey]) {
      allData[key] = window.ATLAS_DATA[targetKey];
      return Promise.resolve(allData[key]);
    }
    if (scriptPromises[key]) return scriptPromises[key];

    scriptPromises[key] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SOURCES[key].script;
      s.async = true;
      s.onload = () => {
        if (window.ATLAS_DATA && window.ATLAS_DATA[targetKey]) {
          allData[key] = window.ATLAS_DATA[targetKey];
          resolve(allData[key]);
        } else {
          reject(new Error(`Data key "${targetKey}" missing after script load.`));
        }
      };
      s.onerror = () => reject(new Error(`Failed to load ${SOURCES[key].script}`));
      document.head.appendChild(s);
    });
    return scriptPromises[key];
  }

  function showLoading(show, text) {
    const el = $('map-loading');
    const txt = $('map-loading-text');
    if (txt && text) txt.textContent = text;
    if (el) el.classList.toggle('hidden', !show);
  }

  // ---------- Leaflet Initialization & Official Masking ----------
  function initMap() {
    map = L.map('map', {
      preferCanvas: true,
      zoomSnap: 0.15,
      zoomDelta: 0.5,
      minZoom: 3.5,
      maxZoom: 11,
      attributionControl: false,
      zoomControl: false,
      maxBounds: [[-4, 48], [46, 118]],
      maxBoundsViscosity: 0.85
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // Layer order:
    // neighborsPane (250) -> indiaMaskPane (350) -> overlayPane (400) -> markers/labels (600)
    const neighborsPane = map.createPane('neighborsPane');
    neighborsPane.style.zIndex = 250;
    neighborsPane.style.pointerEvents = 'none';

    const indiaMaskPane = map.createPane('indiaMaskPane');
    indiaMaskPane.style.zIndex = 350;
    indiaMaskPane.style.pointerEvents = 'none';

    const mountainReliefPane = map.createPane('mountainReliefPane');
    mountainReliefPane.style.zIndex = 404;
    mountainReliefPane.style.pointerEvents = 'none';

    const districtBgPane = map.createPane('districtBgPane');
    districtBgPane.style.zIndex = 408;
    districtBgPane.style.pointerEvents = 'none';

    const physicalStateBorderPane = map.createPane('physicalStateBorderPane');
    physicalStateBorderPane.style.zIndex = 412;
    physicalStateBorderPane.style.pointerEvents = 'none';

    const hoverOutlinePane = map.createPane('hoverOutlinePane');
    hoverOutlinePane.style.zIndex = 430;
    hoverOutlinePane.style.pointerEvents = 'none';
    hoverOutlineRenderer = L.canvas({ pane: 'hoverOutlinePane', padding: 0.25 });

    const selectedOutlinePane = map.createPane('selectedOutlinePane');
    selectedOutlinePane.style.zIndex = 432;
    selectedOutlinePane.style.pointerEvents = 'none';
    selectedOutlineRenderer = L.canvas({ pane: 'selectedOutlinePane', padding: 0.25 });

    const physicalLayerPane = map.createPane('physicalLayerPane');
    physicalLayerPane.style.zIndex = 435;
    physicalLayerRenderer = L.svg({ pane: 'physicalLayerPane' });

    const gridPane = map.createPane('gridPane');
    gridPane.style.zIndex = 445;
    gridPane.style.pointerEvents = 'none';

    bubblesGroup = L.layerGroup().addTo(map);
    physicalLayersGroup = L.layerGroup().addTo(map);
    labelsGroup = L.layerGroup().addTo(map);
    neighborLabelsGroup = L.layerGroup().addTo(map);

    map.on('zoomstart movestart', () => {
      state._mapMoving = true;
      clearActivePhysicalHover();
      if (state._hoverMoveRaf) {
        cancelAnimationFrame(state._hoverMoveRaf);
        state._hoverMoveRaf = null;
      }
      state._pendingHoverEvent = null;
      hideHoverCard(true);
    });

    map.on('zoomanim', () => {
      const ov = $('grid-overlay');
      if (ov && getMapAppearance().showGrid) ov.style.opacity = '0';
      const pov = $('poster-overlay-layer');
      if (pov && state.posterMode) pov.style.opacity = '0';
    });

    map.on('move zoom', () => {
      if (state.view === 'database') return;
      if (getMapAppearance().showGrid) {
        if (geoGridLayer && map.hasLayer(geoGridLayer) && !geoGridLayer._ensureCoversViewport()) {
          geoGridLayer._reset();
        }
        if (!state._gridMoveRaf) {
          state._gridMoveRaf = requestAnimationFrame(() => {
            state._gridMoveRaf = null;
            if (getMapAppearance().showGrid && !map._animatingZoom) renderGridAxisOverlay();
          });
        }
      }
      if (state.posterMode && !state._posterMoveRaf) {
        state._posterMoveRaf = requestAnimationFrame(() => {
          state._posterMoveRaf = null;
          if (state.posterMode && !map._animatingZoom) positionPosterCards();
        });
      }
    });

    map.on('zoomend moveend', () => {
      state._mapMoving = false;
      if (state.view === 'geo') {
        const z = map.getZoom();
        const nextTier = z >= 6.0 ? 'local' : (z >= 4.85 ? 'regional' : 'national');
        if (state._lastGeoZoomTier !== nextTier) {
          state._lastGeoZoomTier = nextTier;
          renderPhysicalLayers();
        }
      }
      if (state.posterMode) {
        const pov = $('poster-overlay-layer');
        if (pov) pov.style.opacity = '';
        positionPosterCards();
      }
      updateMapLabels();
      if (getMapAppearance().showGrid) {
        const ov = $('grid-overlay');
        if (ov) ov.style.opacity = '';
        renderGridAxisOverlay();
      }
    });

    map.on('mousemove', (ev) => {
      if (getMapAppearance().showGrid && state.view !== 'database' && ev && ev.latlng) {
        updateGridCursorReadout(ev.latlng);
      }
      if (state._mapMoving || state.view === 'database' || !state._hitIndex) return;
      const orig = ev && ev.originalEvent;
      if (!orig || !ev.latlng) return;
      const mapEl = map.getContainer();
      if (!mapEl.contains(orig.target) || (orig.target && orig.target.closest && orig.target.closest('.leaflet-control'))) {
        if (state.hoveredFid || state.hoverTarget) {
          clearHoverHighlight();
          hideHoverCard(false);
        }
        mapEl.classList.remove('map-has-hover');
        return;
      }
      state._pendingHoverEvent = { latlng: ev.latlng, clientX: orig.clientX, clientY: orig.clientY, target: orig.target };
      if (!state._hoverMoveRaf) {
        state._hoverMoveRaf = requestAnimationFrame(() => {
          state._hoverMoveRaf = null;
          processMapHoverFrame();
        });
      }
    });

    map.getContainer().addEventListener('mouseleave', () => {
      if ($('grid-coord-pill') && getMapAppearance().showGrid) updateGridCursorReadout(null);
      if (state._hoverMoveRaf) {
        cancelAnimationFrame(state._hoverMoveRaf);
        state._hoverMoveRaf = null;
      }
      state._pendingHoverEvent = null;
      clearActivePhysicalHover();
      map.getContainer().classList.remove('map-has-hover');
      clearHoverHighlight();
      hideHoverCard(false);
      scheduleHoverPreviewClear();
    });

    map.on('click', (ev) => {
      if (performance.now() - (state._lastFeatureClickAt || 0) < 80) {
        return;
      }
      if (state.view !== 'database' && state.view !== 'geo' && state._hitIndex && ev && ev.latlng) {
        const hit = hitTestFeatureAtLatLng(ev.latlng);
        if (hit) {
          state._lastFeatureClickAt = performance.now();
          handleFeatureClick(state._hitIndex.mode, hit.feat);
          return;
        }
      }
      if (state.view === 'geo') {
        if (state.pinnedPhysical) {
          state.pinnedPhysical = null;
          setPhysicalDimming(null);
          restoreAllPhysStyles();
          if (state.detailsOpen) renderDetailsDropdown();
        }
        return;
      }
      if (!state.pinnedSelection && state.pcPinnedPartyKey) {
        state.pcPinnedPartyKey = '';
        state.pcHoverPartyKey = '';
        state.pcHoverSeatFid = '';
        applyConstituencyHighlight();
        if (state.detailsOpen) renderDetailsDropdown();
        return;
      }
      clearPinnedSelection();
    });

    window.addEventListener('resize', () => {
      if (map) map.invalidateSize();
      if (getMapAppearance().showGrid) renderGridOverlay();
      if (state.posterMode) positionPosterCards();
      updateMapLabels();
    });
  }

  function renderNeighborsAndMask() {
    if (neighborsLayer) map.removeLayer(neighborsLayer);
    if (indiaMaskLayer) map.removeLayer(indiaMaskLayer);
    neighborLabelsGroup.clearLayers();

    const nFill = cssVar('--neighbor-fill') || '#12202d';
    const nStroke = cssVar('--neighbor-stroke') || '#1f3346';
    const maskFill = cssVar('--map-bg') || '#08141f';

    if (allData.neighbors) {
      neighborsLayer = L.geoJSON(allData.neighbors, {
        pane: 'neighborsPane',
        interactive: false,
        style: {
          fillColor: nFill,
          fillOpacity: 1,
          color: nStroke,
          weight: 1,
          opacity: 0.9
        }
      }).addTo(map);

      (allData.neighbors.features || []).forEach((feat) => {
        const p = feat.properties || {};
        if (p.labelLat == null || p.labelLng == null) return;
        const m = L.marker([p.labelLat, p.labelLng], {
          interactive: false,
          icon: L.divIcon({
            className: 'neighbor-map-label',
            html: `<span>${escapeHtml(p.name || '')}</span>`,
            iconSize: [120, 16],
            iconAnchor: [60, 8]
          })
        });
        neighborLabelsGroup.addLayer(m);
      });
    }

    SEA_LABELS.forEach((s) => {
      const m = L.marker([s.lat, s.lng], {
        interactive: false,
        icon: L.divIcon({
          className: 'sea-map-label',
          html: `<span>${escapeHtml(s.name)}</span>`,
          iconSize: [140, 16],
          iconAnchor: [70, 8]
        })
      });
      neighborLabelsGroup.addLayer(m);
    });

    // Opaque official India boundary mask guarantees zero neighbor bleed into India's borders
    if (allData.states) {
      indiaMaskLayer = L.geoJSON(allData.states, {
        pane: 'indiaMaskPane',
        interactive: false,
        style: {
          fillColor: maskFill,
          fillOpacity: 1,
          stroke: false
        }
      }).addTo(map);
    }
  }

  function styleStaticBaseLayers() {
    const nFill = cssVar('--neighbor-fill') || '#12202d';
    const nStroke = cssVar('--neighbor-stroke') || '#1f3346';
    const maskFill = cssVar('--map-bg') || '#08141f';

    if (neighborsLayer) {
      neighborsLayer.setStyle({
        fillColor: nFill,
        fillOpacity: 1,
        color: nStroke,
        weight: 1,
        opacity: 0.9
      });
    }
    if (indiaMaskLayer) {
      indiaMaskLayer.setStyle({
        fillColor: maskFill,
        fillOpacity: 1,
        stroke: false
      });
    }
  }

  // ---------- Datasets, Derived Views & Formatting Helpers ----------
  const MISSING_FILL_LIGHT = MISSING_DATA_COLOR;
  const MISSING_FILL_DARK = MISSING_DATA_COLOR;

  function getMissingFill() {
    return MISSING_DATA_COLOR;
  }

  function datasetsForMode(mode) {
    return state.indicatorsByMode[mode] || [];
  }

  function datasetHasPeriod(d, periodLabel) {
    if (!d) return false;
    if (!periodLabel || periodLabel === 'all') return true;
    const periods = (d.series && d.series.periods) || d.periods || [];
    if (!periods.length) return periodLabel === 'Static';
    return periods.some((p) => p.label === periodLabel);
  }

  function periodsForMode(mode) {
    const map = new Map();
    datasetsForMode(mode).forEach((d) => {
      const plist = getScopeSeriesPeriods(d);
      plist.forEach((p) => {
        if (!p || !p.label) return;
        const prev = map.get(p.label);
        const sVal = Number(p.sort) || 0;
        if (!prev || sVal > prev.sort) {
          map.set(p.label, { label: p.label, sort: sVal });
        }
      });
    });
    return Array.from(map.values()).sort((a, b) => {
      if (a.label === 'Static' && b.label !== 'Static') return 1;
      if (b.label === 'Static' && a.label !== 'Static') return -1;
      if (b.sort !== a.sort) return b.sort - a.sort;
      return b.label.localeCompare(a.label);
    });
  }

  function datasetsForModeAndYear(mode) {
    const list = datasetsForMode(mode);
    const yf = state.yearFilterByMode[mode] || 'all';
    if (!yf || yf === 'all') return list;
    return list.filter((d) => datasetHasPeriod(d, yf));
  }

  function categoriesForMode(mode) {
    const map = {};
    datasetsForModeAndYear(mode).forEach((d) => {
      map[d.category] = (map[d.category] || 0) + 1;
    });
    return Object.entries(map)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }

  function filteredDatasetsForMode(mode) {
    const list = datasetsForModeAndYear(mode);
    const cat = state.categoryByMode[mode] || 'all';
    if (!cat || cat === 'all') return list;
    return list.filter((d) => d.category === cat);
  }

  function activeDatasetForMode(mode) {
    const list = datasetsForMode(mode);
    if (!list.length) return null;
    const wantedId = String(state.activeMetricByMode[mode] || '');
    return list.find((d) => d.id === wantedId) || null;
  }

  function resolveFallbackIndicator(mode, preferredName = '') {
    const allList = datasetsForMode(mode);
    if (!allList.length) return null;
    if (isIndicatorDrivenFilterMode(mode)) {
      state.yearFilterByMode[mode] = 'all';
      state.categoryByMode[mode] = 'all';
    }
    let list = datasetsForModeAndYear(mode);
    if (!list.length) {
      state.yearFilterByMode[mode] = 'all';
      list = allList;
    }

    if (preferredName) {
      const compat = findMatchingIndicatorAcrossLevels({ name: preferredName }, list)
        || list.find((d) => normText(d.name) === normText(preferredName));
      if (compat) {
        state.categoryByMode[mode] = 'all';
        state.activeMetricByMode[mode] = compat.id;
        return compat;
      }
    }

    const wantedId = String(state.activeMetricByMode[mode] || '');
    const existing = list.find((d) => d.id === wantedId);
    if (existing) {
      const cat = state.categoryByMode[mode] || 'all';
      if (cat === 'all' || existing.category === cat) return existing;
    }

    const pickPreferred = (arr) => {
      if (mode === 'constituencies' || mode === 'assembly') {
        return arr.find((d) => normText(d.name) === 'winner party abbreviation')
          || arr.find((d) => normText(d.name) === 'winner party name')
          || arr.find((d) => /\bwinner\b.*\bparty\b/.test(normText(d.name)));
      }
      return arr.find((d) => normText(d.name) === 'population');
    };

    const cat = state.categoryByMode[mode] || 'all';
    const inCat = cat === 'all' ? list : list.filter((d) => d.category === cat);
    if (inCat.length) {
      const popInCat = pickPreferred(inCat);
      const pick = popInCat || inCat[0];
      state.activeMetricByMode[mode] = pick.id;
      return pick;
    }

    state.categoryByMode[mode] = 'all';
    const popAny = pickPreferred(list);
    const pick = popAny || list[0];
    state.activeMetricByMode[mode] = pick.id;
    return pick;
  }

  function getAvailableViews(dataset) {
    if (!dataset) return { value: true, abs_change: false, pct_change: false, rank: false };
    if (isIndicatorDrivenFilterMode(dataset.mode)) {
      const descAll = getStateIndicatorPeriodsDesc(dataset);
      const nonStatic = descAll.filter((p) => p.label !== 'Static');
      const isNumeric = dataset.valueType === 'numeric';
      const multiPeriod = isNumeric && nonStatic.length >= 2;
      const unitNorm = normText(dataset.unit || '');
      const nameNorm = normText(dataset.name || '');
      const isPctOrGrowthUnit = unitNorm === '%' || unitNorm.includes('percent')
        || /\b(growth|rate|ratio|index|hdi|tfr|literacy|fertility|mortality|imr|expectancy|urbani[sz]ation|forest cover|per 1000|per 1 000)\b/.test(nameNorm);
      return {
        value: true,
        abs_change: multiPeriod,
        pct_change: multiPeriod && !isPctOrGrowthUnit,
        rank: isNumeric
      };
    }
    const periods = (dataset.series && dataset.series.periods) || dataset.periods || [];
    const isNumeric = dataset.valueType === 'numeric';
    const isStaticOnly = !periods.length || (periods.length === 1 && periods[0].label === 'Static');
    const multiPeriod = isNumeric && !isStaticOnly && periods.length >= 2;
    return {
      value: true,
      abs_change: multiPeriod,
      pct_change: multiPeriod,
      rank: isNumeric
    };
  }

  function effectiveViewMode(dataset) {
    const avail = getAvailableViews(dataset);
    return avail[state.viewMode] ? state.viewMode : 'value';
  }

  function resolveComparePeriods(dataset) {
    const periods = (dataset && ((dataset.series && dataset.series.periods) || dataset.periods)) || [];
    if (periods.length < 2) return null;
    const saved = state.comparePeriodsByInd[dataset.id] || {};
    const labels = periods.map((p) => p.label);
    let toIdx = labels.indexOf(saved.to);
    let fromIdx = labels.indexOf(saved.from);

    if (toIdx < 1) toIdx = periods.length - 1;
    if (fromIdx < 0 || fromIdx >= toIdx) fromIdx = toIdx - 1;

    const resolved = {
      from: periods[fromIdx].label,
      to: periods[toIdx].label,
      fromIdx,
      toIdx
    };
    state.comparePeriodsByInd[dataset.id] = { from: resolved.from, to: resolved.to };
    return resolved;
  }

  function getSchemeStops(dataset, view = 'value') {
    if (view === 'abs_change' || view === 'pct_change') {
      if (dataset && dataset.scheme === 'diverging' && Array.isArray(dataset.customStops) && dataset.customStops.length >= 3) {
        return dataset.customStops;
      }
      const dir = getIndicatorDirection(dataset);
      if (dir === 'lower_better') return COLOR_SCHEMES.diverging_inverted.stops;
      if (dir === 'neutral') return COLOR_SCHEMES.diverging_neutral.stops;
      return COLOR_SCHEMES.diverging.stops;
    }
    if (!dataset) return COLOR_SCHEMES.teal.stops;
    if (Array.isArray(dataset.customStops) && dataset.customStops.length >= 2) {
      return dataset.customStops;
    }
    const resolvedKey = (!dataset.scheme || dataset.scheme === 'teal')
      ? resolveDefaultSchemeForIndicator(dataset.name)
      : dataset.scheme;
    const scheme = COLOR_SCHEMES[resolvedKey] || COLOR_SCHEMES.teal;
    return scheme.stops;
  }

  function getIndicatorAccentColor(dataset, view = 'value') {
    const stops = getSchemeStops(dataset, view);
    const resolvedKey = (!dataset || !dataset.scheme || dataset.scheme === 'teal')
      ? resolveDefaultSchemeForIndicator(dataset && dataset.name)
      : dataset.scheme;
    const schemeObj = COLOR_SCHEMES[resolvedKey] || COLOR_SCHEMES.teal;
    const baseHex = (Array.isArray(dataset && dataset.customStops) && dataset.customStops.length >= 2)
      ? stops[Math.min(stops.length - 1, Math.floor(stops.length * 0.65))]
      : (schemeObj.base || stops[Math.min(stops.length - 1, 4)] || '#14B8A6');
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const [r, g, b] = hexToRgb(baseHex);
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    // Ensure crisp contrast on dark card backgrounds for deep base hues while preserving vibrant indicator identity
    const chartColor = (!isLight && lum < 0.35 && stops.length >= 4)
      ? (stops[3] || baseHex)
      : baseHex;
    const [cr, cg, cb] = hexToRgb(chartColor);
    const [br, bg, bb] = hexToRgb(baseHex);
    return {
      base: baseHex,
      chartColor,
      chartSoft: `rgba(${cr}, ${cg}, ${cb}, 0.72)`,
      gradStop: `rgba(${br}, ${bg}, ${bb}, 0.28)`,
      gradFade: `rgba(${br}, ${bg}, ${bb}, 0.01)`,
      hoverBorder: stops[1] || '#99F6E4',
      stops
    };
  }

  function syncVisualizationAccent(dataset, view = 'value') {
    const pal = getIndicatorAccentColor(dataset, view);
    ['details-dropdown', 'hover-card', 'map-legend'].forEach((elId) => {
      const el = $(elId);
      if (!el) return;
      el.style.setProperty('--viz-accent', pal.chartColor);
      el.style.setProperty('--viz-accent-base', pal.base);
      el.style.setProperty('--viz-accent-soft', pal.chartSoft);
    });
    return pal;
  }

  function interpolateColor(stops, t) {
    const clamped = Math.max(0, Math.min(1, t));
    const scaled = clamped * (stops.length - 1);
    const idx = Math.floor(scaled);
    const frac = scaled - idx;
    if (idx >= stops.length - 1) return stops[stops.length - 1];
    const [r1, g1, b1] = hexToRgb(stops[idx]);
    const [r2, g2, b2] = hexToRgb(stops[idx + 1]);
    const r = Math.round(r1 + (r2 - r1) * frac);
    const g = Math.round(g1 + (g2 - g1) * frac);
    const b = Math.round(b1 + (b2 - b1) * frac);
    return `rgb(${r}, ${g}, ${b})`;
  }

  function quantizeColor(stops, t) {
    if (!Array.isArray(stops) || !stops.length) return '#14B8A6';
    const clamped = Math.max(0, Math.min(1, t));
    const idx = Math.min(stops.length - 1, Math.floor(clamped * stops.length));
    return stops[idx];
  }

  function stripTrailingZeros(numStr) {
    return numStr.includes('.') ? numStr.replace(/\.?0+$/, '') : numStr;
  }

  function formatCleanNumber(num, maxDecimals = 2) {
    if (Number.isInteger(num)) return num.toLocaleString('en-IN');
    const rounded = Number(num.toFixed(maxDecimals));
    return rounded.toLocaleString('en-IN', { maximumFractionDigits: maxDecimals });
  }

  function formatCompactIndianNumber(absVal, unit) {
    const unitLower = String(unit || '').toLowerCase();
    const alreadyScaled = /\b(lakh|lakhs|crore|crores|cr|k)\b/.test(unitLower);
    if (alreadyScaled || unit === '%') {
      return formatCleanNumber(absVal, 2);
    }
    if (absVal >= 1e7) return `${stripTrailingZeros((absVal / 1e7).toFixed(2))} Cr`;
    if (absVal >= 1e5) return `${stripTrailingZeros((absVal / 1e5).toFixed(2))} L`;
    if (absVal >= 1e4) return `${stripTrailingZeros((absVal / 1e3).toFixed(1))}K`;
    return formatCleanNumber(absVal, 2);
  }

  function attachUnitString(numText, unit) {
    if (!unit) return numText;
    if (/^per\s+/i.test(unit)) return numText;
    if (unit === '%') return `${numText}%`;
    if (unit === '₹' || unit === 'Rs' || unit === 'INR') {
      return unit === '₹' ? `₹${numText}` : `${unit} ${numText}`;
    }
    return `${numText} ${unit}`;
  }

  function indDisplayName(ds) {
    if (!ds) return '';
    return (ds.shortName && String(ds.shortName).trim()) ? String(ds.shortName).trim() : (ds.name || '');
  }

  function formatDatasetValue(val, dataset, compact, view = 'value') {
    if (val == null || val === '') return '—';
    if (view === 'value' && dataset && dataset.valueType === 'categorical') return String(val);
    const num = Number(val);
    if (!Number.isFinite(num)) return String(val);

    if (view === 'rank') {
      return `#${Math.round(num)}`;
    }

    const fmt = (dataset && dataset.displayFormat) ? String(dataset.displayFormat).toLowerCase() : 'auto';
    const rawUnit = dataset && dataset.unit ? String(dataset.unit).trim() : '';
    const unit = rawUnit || (fmt === 'percent' || fmt === 'percentage' ? '%' : (fmt === 'currency' ? '₹' : ''));

    const isPerRate = /^per\s+/i.test(unit);

    if (view === 'pct_change') {
      const sign = num > 0 ? '+' : num < 0 ? '-' : '';
      const txt = stripTrailingZeros(Math.abs(num).toFixed(2));
      return `${sign}${txt}%`;
    }

    if (view === 'abs_change') {
      const sign = num > 0 ? '+' : num < 0 ? '-' : '';
      const absNum = Math.abs(num);
      let numText;
      if (isPerRate) numText = absNum.toFixed(1);
      else if (fmt === 'integer') numText = formatCleanNumber(Math.round(absNum), 0);
      else if (fmt === 'decimal' || fmt === 'percent' || fmt === 'percentage') numText = formatCleanNumber(absNum, 2);
      else numText = compact ? formatCompactIndianNumber(absNum, unit) : formatCleanNumber(absNum, 2);
      if (unit === '%') return `${sign}${numText} pp`;
      return `${sign}${attachUnitString(numText, unit)}`;
    }

    const sign = num < 0 ? '-' : '';
    const absNum = Math.abs(num);
    let numText;
    if (isPerRate) {
      numText = absNum.toFixed(1);
    } else if (fmt === 'integer') {
      numText = formatCleanNumber(Math.round(absNum), 0);
    } else if (fmt === 'decimal' || fmt === 'percent' || fmt === 'percentage') {
      numText = formatCleanNumber(absNum, 2);
    } else {
      numText = compact ? formatCompactIndianNumber(absNum, unit) : formatCleanNumber(absNum, 3);
    }
    return `${sign}${attachUnitString(numText, unit)}`;
  }

  function rawRecordForFeature(dataset, mode, feature) {
    if (!dataset || !dataset.values) return undefined;
    const fid = featureId(mode, feature);
    if (dataset.values[fid] !== undefined) return dataset.values[fid];
    const nameKey = normText(featureName(mode, feature));
    if (dataset.byName && dataset.byName[nameKey] !== undefined) return dataset.byName[nameKey];
    return undefined;
  }

  function resolvedFeatureData(viewCtx, mode, feature) {
    if (!viewCtx) return null;
    const fid = featureId(mode, feature);
    return viewCtx.featureData[fid] || null;
  }

  function computeViewData(dataset, features, mode) {
    if (!dataset) return null;
    const view = effectiveViewMode(dataset);
    const featureData = {};

    if (view === 'value' && dataset.valueType === 'categorical') {
      const seriesCats = (dataset.series && Array.isArray(dataset.series.all_categories))
        ? dataset.series.all_categories
        : [];
      const counts = {};
      let matched = 0;

      features.forEach((f) => {
        const fid = featureId(mode, f);
        const v = rawRecordForFeature(dataset, mode, f);
        if (v != null && v !== '') {
          matched++;
          const label = String(v);
          counts[label] = (counts[label] || 0) + 1;
          featureData[fid] = { value: label, display: label };
        }
      });

      const allCatSet = [];
      seriesCats.forEach((c) => {
        if (!allCatSet.includes(c)) allCatSet.push(c);
      });
      Object.keys(counts).sort().forEach((c) => {
        if (!allCatSet.includes(c)) allCatSet.push(c);
      });

      const colorPlan = resolveCategoryColorPlan(dataset, allCatSet, counts);
      const categoryColors = colorPlan.categoryColors;

      const categories = Object.entries(counts)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([label, count]) => ({ label, count }));

      return {
        view,
        type: 'categorical',
        categories,
        categoryColors,
        categorySources: colorPlan.sources,
        categoryClashes: colorPlan.clashes,
        usePartyList: colorPlan.usePartyList,
        featureData,
        matched,
        total: features.length
      };
    }

    if (view === 'abs_change' || view === 'pct_change') {
      const cmp = resolveComparePeriods(dataset);
      if (!cmp || !dataset.series || !dataset.series.periodMap) {
        return {
          view,
          type: 'diverging',
          min: 0,
          max: 0,
          scaleMin: -1,
          scaleMax: 1,
          mean: 0,
          median: 0,
          matched: 0,
          total: features.length,
          compare: null,
          featureData: {}
        };
      }

      const fromValues = (dataset.series.periodMap[cmp.from] && dataset.series.periodMap[cmp.from].values) || {};
      const toValues = (dataset.series.periodMap[cmp.to] && dataset.series.periodMap[cmp.to].values) || {};
      const nums = [];
      let skippedZeroBaseline = 0;

      features.forEach((f) => {
        const fid = featureId(mode, f);
        const rawFrom = fromValues[fid];
        const rawTo = toValues[fid];
        const vFrom = (rawFrom != null && rawFrom !== '') ? Number(rawFrom) : NaN;
        const vTo = (rawTo != null && rawTo !== '') ? Number(rawTo) : NaN;
        if (!Number.isFinite(vFrom) || !Number.isFinite(vTo)) return;

        const diff = vTo - vFrom;
        if (view === 'pct_change') {
          if (vFrom <= 0) {
            skippedZeroBaseline++;
            featureData[fid] = { value: null, fromVal: vFrom, toVal: vTo, diff, baselineInvalid: true };
            return;
          }
          const pct = (diff / vFrom) * 100;
          if (!Number.isFinite(pct)) return;
          nums.push(pct);
          featureData[fid] = { value: pct, fromVal: vFrom, toVal: vTo, diff, pct };
        } else {
          nums.push(diff);
          const pct = vFrom > 0 ? (diff / vFrom) * 100 : null;
          featureData[fid] = { value: diff, fromVal: vFrom, toVal: vTo, diff, pct };
        }
      });

      if (!nums.length) {
        return {
          view,
          type: 'diverging',
          min: 0,
          max: 0,
          scaleMin: -1,
          scaleMax: 1,
          mean: 0,
          median: 0,
          matched: 0,
          total: features.length,
          skippedZeroBaseline,
          compare: cmp,
          featureData
        };
      }

      nums.sort((a, b) => a - b);
      const min = nums[0];
      const max = nums[nums.length - 1];
      const maxAbs = Math.max(Math.abs(min), Math.abs(max), 1e-9);
      const sum = nums.reduce((acc, x) => acc + x, 0);
      const mean = sum / nums.length;
      const mid = Math.floor(nums.length / 2);
      const median = nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;

      return {
        view,
        type: 'diverging',
        min,
        max,
        scaleMin: -maxAbs,
        scaleMax: maxAbs,
        mean,
        median,
        matched: nums.length,
        total: features.length,
        skippedZeroBaseline,
        compare: cmp,
        featureData
      };
    }

    // Standard numeric 'value' or 'rank' view
    const rawItems = [];
    features.forEach((f) => {
      const fid = featureId(mode, f);
      const v = rawRecordForFeature(dataset, mode, f);
      const n = (v != null && v !== '') ? Number(v) : NaN;
      if (Number.isFinite(n)) {
        rawItems.push({ fid, feature: f, v: n });
      }
    });

    // Standard competition ranking (1, 1, 3) honoring DB rankingPref
    const lowerBetter = dataset.rankingPref === 'lower_better';
    const ranked = rawItems.slice().sort((a, b) => (lowerBetter ? a.v - b.v : b.v - a.v));
    let currentRank = 0;
    let prevVal = null;
    ranked.forEach((item, idx) => {
      if (idx === 0 || item.v !== prevVal) {
        currentRank = idx + 1;
        prevVal = item.v;
      }
      const rankTotal = ranked.length;
      featureData[item.fid] = {
        value: view === 'rank' ? currentRank : item.v,
        rawValue: item.v,
        rank: currentRank,
        rankTotal
      };
    });

    if (!rawItems.length) {
      return {
        view,
        type: view === 'rank' ? 'rank' : 'numeric',
        min: 0,
        max: 1,
        scaleMin: 0,
        scaleMax: 1,
        mean: 0,
        median: 0,
        matched: 0,
        total: features.length,
        maxRank: 0,
        featureData
      };
    }

    const nums = rawItems.map((x) => x.v).sort((a, b) => a - b);
    const min = nums[0];
    const max = nums[nums.length - 1];
    const sum = nums.reduce((acc, x) => acc + x, 0);
    const mean = sum / nums.length;
    const mid = Math.floor(nums.length / 2);
    const median = nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;

    const series = dataset.series;
    const useGlobalScale =
      view === 'value' &&
      getMapAppearance(mode).scaleMode === 'all_periods' &&
      series &&
      Number.isFinite(Number(series.global_min)) &&
      Number.isFinite(Number(series.global_max)) &&
      (dataset.periods || []).length > 1;

    const scaleMin = useGlobalScale ? Number(series.global_min) : min;
    const scaleMax = useGlobalScale ? Number(series.global_max) : max;

    return {
      view,
      type: view === 'rank' ? 'rank' : 'numeric',
      min,
      max,
      scaleMin,
      scaleMax,
      useGlobalScale,
      mean,
      median,
      matched: nums.length,
      total: features.length,
      maxRank: ranked.length,
      featureData
    };
  }

  function colorForFeature(dataset, viewCtx, mode, feature) {
    const emptyFill = getMissingFill();
    if (!dataset || !viewCtx) return emptyFill;

    const rec = resolvedFeatureData(viewCtx, mode, feature);
    if (!rec || rec.value == null || rec.value === '') return emptyFill;

    if (viewCtx.type === 'categorical') {
      return viewCtx.categoryColors[String(rec.value)] || '#64748b';
    }

    const num = Number(rec.value);
    if (!Number.isFinite(num)) return emptyFill;

    const stops = getSchemeStops(dataset, viewCtx.view);
    if (viewCtx.type === 'rank') {
      const maxR = Math.max(1, viewCtx.maxRank || 1);
      const t = maxR === 1 ? 1 : 1 - (num - 1) / (maxR - 1);
      return quantizeColor(stops, t);
    }

    const sMin = viewCtx.scaleMin != null ? viewCtx.scaleMin : viewCtx.min;
    const sMax = viewCtx.scaleMax != null ? viewCtx.scaleMax : viewCtx.max;
    const span = sMax - sMin;
    const t = span === 0 ? 0.5 : (num - sMin) / span;
    return viewCtx.type === 'diverging' ? interpolateColor(stops, t) : quantizeColor(stops, t);
  }

  // ---------- Visible Features Resolution (Supports State -> District Drill-Down & Pre-2008 Delimitation) ----------
  function getVisibleMapContext() {
    if (state.view === 'geo') {
      return {
        mode: 'geo',
        features: (allData.states && allData.states.features) || [],
        fallbackStateFeature: null
      };
    }
    if (state.view === 'assembly') {
      if (state.assemblyState) {
        const canon = canonicalStateKey(state.assemblyState);
        const fc = allData.assemblyByState[canon];
        const baseFeats = (fc && fc.features) ? fc.features : [];
        const asmReg = state.regionFilter
          ? getAssemblyRegionDefs(state.assemblyState).find((r) => r.name === state.regionFilter)
          : null;
        const asmSet = asmReg ? new Set(asmReg.constituencies.map((c) => normText(c))) : null;
        const filteredFeats = asmSet
          ? baseFeats.filter((f) => asmSet.has(normText(featureName('assembly', f))))
          : baseFeats;
        return {
          mode: 'assembly',
          features: filteredFeats,
          fallbackStateFeature: null,
          isAllIndiaAssembly: false
        };
      }
      return {
        mode: 'assembly',
        features: (allData.assembly_india && allData.assembly_india.features) ? allData.assembly_india.features : [],
        stateFeatures: (allData.states && allData.states.features) || [],
        fallbackStateFeature: null,
        isAllIndiaAssembly: true
      };
    }

    if (state.view === 'constituencies') {
      const usePre = isPre2008ConstituenciesActive();
      const base = (usePre && allData.constituencies_pre2008 && allData.constituencies_pre2008.features)
        ? allData.constituencies_pre2008.features
        : ((allData.constituencies && allData.constituencies.features) || []);
      const sfCanon = state.stateFilter ? canonicalStateKey(state.stateFilter) : '';
      const regDef = state.regionFilter ? CONSTITUENCY_REGIONS.find((r) => r.name === state.regionFilter) : null;
      const regSet = regDef ? new Set(regDef.states.map((s) => canonicalStateKey(s))) : null;
      const features = (sfCanon || regSet)
        ? base.filter((f) => {
            const pCanon = canonicalStateKey(featureParentState('constituencies', f));
            const matchesState = !sfCanon || pCanon === sfCanon
              || (usePre && sfCanon === 'telangana' && pCanon === 'andhra pradesh' && TELANGANA_PRE2008_NAMES.has(normText(featureName('constituencies', f))))
              || (usePre && sfCanon === 'ladakh' && normText(featureName('constituencies', f)) === 'ladakh');
            const matchesRegion = !regSet || regSet.has(pCanon);
            return matchesState && matchesRegion;
          })
        : base;
      return {
        mode: 'constituencies',
        features,
        fallbackStateFeature: null
      };
    }

    if (state.view === 'districts') {
      const base = (allData.districts && allData.districts.features) || [];
      const features = state.stateFilter
        ? base.filter((f) => canonicalStateKey(featureParentState('districts', f)) === canonicalStateKey(state.stateFilter))
        : base;
      return {
        mode: 'districts',
        features,
        fallbackStateFeature: null
      };
    }

    // India Map tab
    if (state.drilledState) {
      const targetKey = canonicalStateKey(state.drilledState);
      const distBase = (allData.districts && allData.districts.features) || [];
      const filteredDistricts = distBase.filter(
        (f) => canonicalStateKey(featureParentState('districts', f)) === targetKey
      );
      if (filteredDistricts.length > 0) {
        return {
          mode: 'districts',
          features: filteredDistricts,
          fallbackStateFeature: null
        };
      }
      // Fallback if no districts matched
      const stBase = (allData.states && allData.states.features) || [];
      const matchedState = stBase.find((f) => canonicalStateKey(featureName('states', f)) === targetKey);
      return {
        mode: 'districts',
        features: [],
        fallbackStateFeature: matchedState || null
      };
    }

    const stBase = (allData.states && allData.states.features) || [];
    const features = state.stateFilter
      ? stBase.filter((f) => canonicalStateKey(featureName('states', f)) === canonicalStateKey(state.stateFilter))
      : stBase;
    return {
      mode: 'states',
      features,
      fallbackStateFeature: null
    };
  }

  // ---------- Phase 3: Hover Card, Sparklines & Historical Helpers ----------
  function ordinalSuffix(n) {
    const num = Math.round(Number(n));
    if (!Number.isFinite(num)) return String(n);
    const mod100 = num % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${num}th`;
    const mod10 = num % 10;
    if (mod10 === 1) return `${num}st`;
    if (mod10 === 2) return `${num}nd`;
    if (mod10 === 3) return `${num}rd`;
    return `${num}th`;
  }

  function extractPeriodYear(label, sortVal) {
    const s = Number(sortVal);
    if (Number.isFinite(s) && s >= 170000 && s <= 220000) {
      return Math.floor(s / 100);
    }
    const m = String(label || '').match(/\b(1[89]\d{2}|20\d{2})\b/);
    return m ? Number(m[1]) : null;
  }

  function buildSeriesPointsForLocation(dataset, fid) {
    const periods = (dataset && dataset.series && dataset.series.periods) || [];
    if (!periods.length) return [];
    const pts = [];
    periods.forEach((p, idx) => {
      const raw = p.values ? p.values[fid] : undefined;
      if (raw == null || raw === '') return;
      const val = Number(raw);
      if (!Number.isFinite(val)) return;
      pts.push({
        label: p.label,
        sort: p.sort,
        year: extractPeriodYear(p.label, p.sort),
        idx,
        val
      });
    });
    return pts;
  }

  function getPreviousPeriodComparison(dataset, fid, currentLabel) {
    const periods = (dataset && dataset.series && dataset.series.periods) || [];
    if (periods.length < 2) return null;
    const curIdx = periods.findIndex((p) => p.label === currentLabel);
    if (curIdx <= 0) return null;
    const curRaw = periods[curIdx].values ? periods[curIdx].values[fid] : undefined;
    const curVal = (curRaw != null && curRaw !== '') ? Number(curRaw) : NaN;
    if (!Number.isFinite(curVal)) return null;

    // Step backward to find previous valid observation for this location
    for (let i = curIdx - 1; i >= 0; i--) {
      const pRaw = periods[i].values ? periods[i].values[fid] : undefined;
      const pVal = (pRaw != null && pRaw !== '') ? Number(pRaw) : NaN;
      if (!Number.isFinite(pVal)) continue;
      const prevLabel = periods[i].label;
      const diff = curVal - pVal;
      const unit = String(dataset.unit || '').trim();
      if (unit === '%') {
        return { prevLabel, prevVal: pVal, diff, pct: null, isPctPts: true };
      }
      const pct = pVal > 0 ? (diff / pVal) * 100 : null;
      return { prevLabel, prevVal: pVal, diff, pct, isPctPts: false };
    }
    return null;
  }

  function formatDeltaBadge(deltaObj, dataset) {
    if (!deltaObj) return null;
    if (deltaObj.isPctPts) {
      const val = deltaObj.diff;
      const arrow = val > 0 ? '↑' : val < 0 ? '↓' : '→';
      const cls = getDeltaCssClass(val, dataset, 'hc');
      const txt = `${val > 0 ? '+' : val < 0 ? '-' : ''}${stripTrailingZeros(Math.abs(val).toFixed(2))} pp`;
      return { text: `${arrow} ${txt} vs ${deltaObj.prevLabel}`, cls };
    }
    if (deltaObj.pct != null && Number.isFinite(deltaObj.pct)) {
      const val = deltaObj.pct;
      const arrow = val > 0 ? '↑' : val < 0 ? '↓' : '→';
      const cls = getDeltaCssClass(val, dataset, 'hc');
      const txt = `${stripTrailingZeros(Math.abs(val).toFixed(2))}%`;
      return { text: `${arrow} ${txt} vs ${deltaObj.prevLabel}`, cls };
    }
    const diff = deltaObj.diff;
    const arrow = diff > 0 ? '↑' : diff < 0 ? '↓' : '→';
    const cls = getDeltaCssClass(diff, dataset, 'hc');
    return {
      text: `${arrow} ${formatDatasetValue(diff, dataset, true, 'abs_change')} vs ${deltaObj.prevLabel}`,
      cls
    };
  }

  function buildSparklineSvg(points, activeLabel, compareObj, gradId = 'hc-spark-grad', svgHeight = 40, accentPal = null) {
    if (!points || points.length < 2) return '';
    const pal = accentPal || getIndicatorAccentColor(resolveFallbackIndicator(currentGeoMode()));
    const strokeCol = pal.chartColor || '#14B8A6';
    const gradTop = pal.gradStop || 'rgba(20, 184, 166, 0.28)';
    const gradBot = pal.gradFade || 'rgba(20, 184, 166, 0.01)';

    const w = 216;
    const h = svgHeight;
    const padX = 5;
    const padY = 6;
    const innerW = w - padX * 2;
    const innerH = h - padY * 2;

    // Proportional time spacing when all points have calendar years; otherwise uniform ordinal spacing
    const allHaveYears = points.every((p) => p.year != null && p.year >= 1700);
    const minT = allHaveYears ? points[0].year : 0;
    const maxT = allHaveYears ? points[points.length - 1].year : points.length - 1;
    const spanT = Math.max(1, maxT - minT);

    const vals = points.map((p) => p.val);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const spanV = maxV - minV;

    const coords = points.map((p, i) => {
      const tx = allHaveYears ? (p.year - minT) / spanT : i / (points.length - 1);
      const x = padX + tx * innerW;
      const y = spanV === 0 ? padY + innerH * 0.5 : padY + innerH - ((p.val - minV) / spanV) * innerH;
      return Object.assign({}, p, { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) });
    });

    const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x},${c.y}`).join(' ');
    const areaPath = `${linePath} L${coords[coords.length - 1].x},${h - 1} L${coords[0].x},${h - 1} Z`;

    const activeCoord = coords.find((c) => c.label === activeLabel) || coords[coords.length - 1];
    const fromCoord = compareObj ? coords.find((c) => c.label === compareObj.from) : null;
    const toCoord = compareObj ? coords.find((c) => c.label === compareObj.to) : null;

    let markersHtml = '';
    if (fromCoord && toCoord) {
      markersHtml += `<circle cx="${fromCoord.x}" cy="${fromCoord.y}" r="3" fill="var(--bg)" stroke="${escapeHtml(strokeCol)}" stroke-width="1.6"/>`;
      markersHtml += `<circle cx="${toCoord.x}" cy="${toCoord.y}" r="3.6" fill="${escapeHtml(strokeCol)}" stroke="var(--bg)" stroke-width="1.4"/>`;
    } else if (activeCoord) {
      markersHtml += `<circle cx="${activeCoord.x}" cy="${activeCoord.y}" r="3.6" fill="${escapeHtml(strokeCol)}" stroke="var(--bg)" stroke-width="1.4"/>`;
    }

    return `
      <div class="hc-spark-wrap">
        <svg class="hc-spark-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="${escapeHtml(gradId)}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${escapeHtml(strokeCol)}" stop-opacity="0.28" />
              <stop offset="100%" stop-color="${escapeHtml(strokeCol)}" stop-opacity="0.01" />
            </linearGradient>
          </defs>
          <path d="${areaPath}" fill="url(#${escapeHtml(gradId)})" />
          <path d="${linePath}" fill="none" stroke="${escapeHtml(strokeCol)}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
          ${markersHtml}
        </svg>
        <div class="hc-spark-axis">
          <span>${escapeHtml(points[0].label)}</span>
          <span>${escapeHtml(points[points.length - 1].label)}</span>
        </div>
      </div>`;
  }

  function findHistoricalMatchesForPeriod(histList, refPeriodLabel, slugHints = []) {
    if (!Array.isArray(histList) || !histList.length) return [];
    const filtered = slugHints.length
      ? histList.filter((h) => slugHints.some((kw) => normText(h.indicator_name || '').includes(kw)))
      : histList;
    if (!filtered.length) return [];

    const yMatch = String(refPeriodLabel || '').match(/\b(1[89]\d{2}|20\d{2})\b/);
    const refYear = yMatch ? Number(yMatch[1]) : null;
    if (refYear) {
      const refStart = `${refYear}-01-01`;
      const refEnd = `${refYear}-12-31`;
      return filtered
        .filter((h) => {
          const sd = h.start_date || '0000-01-01';
          const ed = h.end_date || '9999-12-31';
          return sd <= refEnd && ed >= refStart;
        })
        .map((h) => Object.assign({}, h, { isHistoricalContext: true }));
    }
    // Undated / Static fallback: show current ongoing record
    const ongoing = filtered.filter((h) => !h.end_date);
    return (ongoing.length ? ongoing : [filtered[0]]).map((h) => Object.assign({}, h, { isHistoricalContext: false }));
  }

  function formatYearOnly(dateStr) {
    if (!dateStr) return 'Present';
    const m = String(dateStr).match(/\b(\d{4})\b/);
    return m ? m[1] : String(dateStr);
  }

  function formatCandidateName(rawName) {
    const s = cleanStr(rawName).replace(/\s+/g, ' ');
    if (!s) return '';
    // Keep mixed-case names that aren't shouty all-caps, while normalizing all-caps ECI records
    const letters = s.replace(/[^a-zA-Z]/g, '');
    const isAllUpper = letters.length > 1 && letters === letters.toUpperCase();
    const isAllLower = letters.length > 1 && letters === letters.toLowerCase();
    if (!isAllUpper && !isAllLower) return s;

    const smallWords = new Set(['of', 'the', 'and', 'de', 'al', 'bin', 'ibn', 'ul']);
    const romanSet = new Set(['ii', 'iii', 'iv']);
    return s.split(' ').map((word, idx, arr) => {
      if (!word) return '';
      // Initials separated by dots like A.K. or N.K.Premachandran -> preserve uppercase initials + title surname
      if (word.includes('.')) {
        const parts = word.split('.');
        return parts.map((part, pIdx) => {
          if (!part) return '';
          if (part.length <= 2 && pIdx < parts.length - 1) return part.toUpperCase();
          if (part.length === 1) return part.toUpperCase();
          return part[0].toUpperCase() + part.slice(1).toLowerCase();
        }).join('.');
      }
      const low = word.toLowerCase();
      if (romanSet.has(low)) return word.toUpperCase();
      // Preserve standalone single-letter initials (e.g., "A K Antony", "K Kamaraj")
      if (word.length === 1 && /[a-zA-Z]/.test(word) && idx < arr.length - 1) {
        return word.toUpperCase();
      }
      // Preserve parenthesized suffixes like (Raju)
      if (word.startsWith('(') && word.length > 1) {
        const inner = word.slice(1);
        return '(' + inner[0].toUpperCase() + inner.slice(1).toLowerCase();
      }
      if (idx > 0 && smallWords.has(low)) return low;
      return word.split('-').map((seg) => (seg ? seg[0].toUpperCase() + seg.slice(1).toLowerCase() : '')).join('-');
    }).join(' ');
  }

  function resolveConstituencyPartyInfo(rawAbbr, rawName, activeDs) {
    const abbrClean = cleanStr(rawAbbr);
    const nameClean = cleanStr(rawName);
    const aKey = normalizeCategoryKey(abbrClean);
    const nKey = normalizeCategoryKey(nameClean);

    const matchedFull = (aKey && PARTY_NAME_BY_KEY[aKey]) || (nKey && PARTY_NAME_BY_KEY[nKey]) || '';
    const matchedCode = (aKey && PARTY_CODE_BY_KEY[aKey]) || (nKey && PARTY_CODE_BY_KEY[nKey]) || '';

    const fullName = matchedFull || nameClean || abbrClean;
    const displayCode = matchedCode || (abbrClean && abbrClean.length <= 14 ? abbrClean.toUpperCase() : '') || (abbrClean || nameClean);
    const canonKey = normalizeCategoryKey(matchedFull || nameClean || matchedCode || abbrClean);
    const isInd = canonKey === 'independent' || aKey === 'ind';
    const color = resolvePartyColorForLabel(abbrClean || fullName, activeDs, abbrClean) || '#64748B';

    return {
      code: displayCode,
      fullName: (fullName && normalizeCategoryKey(fullName) !== normalizeCategoryKey(displayCode)) ? fullName : '',
      canonKey,
      color,
      isInd
    };
  }

  function computeConstituencyPoliticalInsight(fid, bundle, periodLabel, curRec) {
    if (!curRec) return '';
    if (curRec.uncontested) {
      return 'Uncontested victory.';
    }

    // Priority 1 — Extremely close contest (<= 1,000 votes)
    if (curRec.margin != null && Number.isFinite(Number(curRec.margin)) && Number(curRec.margin) >= 0 && Number(curRec.margin) <= 1000) {
      return `Decided by just ${formatCleanNumber(Math.round(Number(curRec.margin)), 0)} votes.`;
    }

    if (!bundle || !Array.isArray(bundle.periods) || !bundle.by_location || !bundle.by_location[fid]) {
      return '';
    }
    const locObj = bundle.by_location[fid];
    const recordsMap = locObj.records || {};
    const curPeriodMeta = bundle.periods.find((p) => p.label === periodLabel);
    if (!curPeriodMeta) return '';
    const curSort = curPeriodMeta.sort;

    // Only consider reliable national elections up to the active year (never future results!)
    const natTimeline = bundle.periods
      .filter((p) => p.sort <= curSort && (p.winner_count >= 100 || p.label === periodLabel))
      .sort((a, b) => a.sort - b.sort);
    const curNatIdx = natTimeline.findIndex((p) => p.label === periodLabel);
    if (curNatIdx < 0) return '';

    const timelineRecords = natTimeline.slice(0, curNatIdx + 1).map((p) => {
      const r = recordsMap[p.label];
      if (!r || (!r.w_party && !r.w_party_name)) return { period: p.label, sort: p.sort, missing: true };
      const pInfo = resolveConstituencyPartyInfo(r.w_party || '', r.w_party_name || '');
      return {
        period: p.label,
        sort: p.sort,
        year: extractPeriodYear(p.label, p.sort),
        missing: false,
        partyKey: pInfo.canonKey,
        partyCode: pInfo.code,
        isInd: pInfo.isInd,
        candKey: normalizeCategoryKey(r.w_name || '')
      };
    });

    const curEntry = timelineRecords[timelineRecords.length - 1];
    if (!curEntry || curEntry.missing || !curEntry.partyKey) return '';

    const priorEntries = timelineRecords.slice(0, -1);
    const validPrior = priorEntries.filter((e) => !e.missing && e.partyKey);
    if (!validPrior.length) return '';

    const prevEntry = priorEntries[priorEntries.length - 1];
    const hasImmediatePrev = Boolean(prevEntry && !prevEntry.missing && prevEntry.partyKey);

    // Priority 2 — First recorded party victory (reliable >= 2 prior elections with >= 75% completeness)
    const completeness = priorEntries.length > 0 ? (validPrior.length / priorEntries.length) : 0;
    if (!curEntry.isInd && validPrior.length >= 2 && completeness >= 0.75) {
      const wonBefore = validPrior.some((e) => e.partyKey === curEntry.partyKey);
      if (!wonBefore) {
        const startLabel = validPrior[0].period;
        return `First recorded victory for ${curEntry.partyCode} since ${startLabel}.`;
      }
    }

    // Priority 3 — Regained constituency (lost immediately preceding election, won earlier)
    if (!curEntry.isInd && hasImmediatePrev && prevEntry.partyKey !== curEntry.partyKey) {
      let lastWin = null;
      for (let i = priorEntries.length - 2; i >= 0; i--) {
        if (!priorEntries[i].missing && priorEntries[i].partyKey === curEntry.partyKey) {
          lastWin = priorEntries[i];
          break;
        }
      }
      if (lastWin && curEntry.year && lastWin.year && curEntry.year > lastWin.year) {
        const yrs = curEntry.year - lastWin.year;
        return `${curEntry.partyCode} regained this seat after ${yrs} ${yrs === 1 ? 'year' : 'years'}.`;
      }
    }

    // Priority 4 — Winning streak (>= 3 consecutive non-missing elections by same party; never merge different INDs)
    if (!curEntry.isInd) {
      let streak = 1;
      for (let i = priorEntries.length - 1; i >= 0; i--) {
        const pe = priorEntries[i];
        if (pe.missing || pe.isInd || pe.partyKey !== curEntry.partyKey) break;
        streak++;
      }
      if (streak >= 3) {
        return `${curEntry.partyCode} has won ${streak} consecutive elections.`;
      }
    }

    // Priority 5 — Party changed
    if (hasImmediatePrev && prevEntry.partyKey !== curEntry.partyKey) {
      if (!curEntry.isInd && !prevEntry.isInd) {
        return `${curEntry.partyCode} gained this seat from ${prevEntry.partyCode}.`;
      }
      if (curEntry.isInd && !prevEntry.isInd) {
        return `Independent gained this seat from ${prevEntry.partyCode}.`;
      }
      if (!curEntry.isInd && prevEntry.isInd) {
        return `${curEntry.partyCode} gained this seat from an Independent.`;
      }
    }

    // Priority 6 — Retained seat
    if (hasImmediatePrev && prevEntry.partyKey === curEntry.partyKey) {
      if (!curEntry.isInd) {
        return `${curEntry.partyCode} retained this seat.`;
      }
      if (curEntry.candKey && prevEntry.candKey && curEntry.candKey === prevEntry.candKey) {
        return `${formatCandidateName(curRec.w_name)} retained this seat.`;
      }
    }

    return '';
  }

  function classifyConstituencyHoverIndicator(activeDs) {
    if (!activeDs) return 'winner_party';
    const n = normText(activeDs.name || '');
    const isPct = String(activeDs.unit || '').trim() === '%' || /\b(pct|percent|share)\b/.test(n) || String(activeDs.name || '').includes('%');
    if (/^runner/.test(n) && (n.includes('party') || n.includes('name'))) return 'runner_up';
    if (!n.includes('runner') && !n.includes('symbol') && !n.includes('gender') && !n.includes('social category') &&
        (n === 'winner name' || n === 'winning candidate' || n === 'winner' || /^winner party/.test(n) || n === 'winning party' || n === 'ruling party' || n === 'party')) {
      return 'winner_party';
    }
    if (n.includes('turnout') || n.includes('poll pct') || n.includes('polling pct')) return 'turnout';
    if (n.includes('margin')) return isPct ? 'margin_pct' : 'margin_votes';
    if ((n.includes('winner') || n.includes('candidate')) && n.includes('vote share')) return 'winner_share';
    if (n.includes('elector') || n.includes('registered voter')) return 'electors';
    if (n.includes('total valid votes') || n.includes('total voters') || n.includes('votes polled') || n === 'valid votes') return 'votes_polled';
    if (/\bnota\b/.test(n)) return 'nota';
    if (n.includes('candidate') && (n.includes('number') || n.includes('count') || n.includes('contested') || n === 'candidates')) return 'candidates_count';
    return 'generic';
  }

  function getConstituencyPreviousRecord(bundle, fid, curPeriodLabel) {
    if (!bundle || !Array.isArray(bundle.periods) || !bundle.by_location || !bundle.by_location[fid]) return null;
    const curMeta = bundle.periods.find((p) => p.label === curPeriodLabel);
    if (!curMeta) return null;
    const nat = bundle.periods
      .filter((p) => p.sort < curMeta.sort && p.winner_count >= 100)
      .sort((a, b) => b.sort - a.sort);
    if (!nat.length) return null;
    const prevMeta = nat[0];
    const recs = bundle.by_location[fid].records || {};
    if (!recs[prevMeta.label]) return null;
    return { period: prevMeta.label, rec: recs[prevMeta.label] };
  }

  function renderConstituencyHoverHtml(feature, activeDs, viewCtx) {
    const gMode = currentGeoMode() === 'assembly' ? 'assembly' : 'constituencies';
    const name = featureName(gMode, feature);
    const parent = featureParentState(gMode, feature);
    const fid = featureId(gMode, feature);
    const props = (feature && feature.properties) || {};
    let bundle = null;
    if (gMode === 'assembly') {
      const bKey = state.assemblyState ? canonicalStateKey(state.assemblyState) : '__india__';
      bundle = state.assemblyHoverBundles[bKey] || state.assemblyHoverBundles[canonicalStateKey(parent)] || null;
      if (!bundle) {
        ensureAssemblyHoverBundle(state.assemblyState || '__india__').then((loaded) => {
          if (loaded) updateHoverCardIfActive();
        });
      }
    } else {
      const delim = isPre2008ConstituenciesActive() ? 'pre2008' : 'modern';
      bundle = state.constHoverBundles[delim] || null;
      if (!bundle) {
        ensureConstituencyHoverBundle(delim).then((loaded) => {
          if (loaded) updateHoverCardIfActive();
        });
      }
    }
    const locObj = bundle && bundle.by_location ? bundle.by_location[fid] : null;

    const rawPYear = (activeDs && activeDs.year && activeDs.year !== 'Static')
      ? activeDs.year
      : (activeConstituencyEraPeriod() || '');

    const recMap = (locObj && locObj.records) || {};
    let curRec = (rawPYear && recMap[rawPYear]) ? recMap[rawPYear] : null;
    if (!curRec && bundle && Array.isArray(bundle.periods)) {
      if (!rawPYear) {
        const latestP = bundle.periods.slice().reverse().find((pm) => recMap[pm.label]);
        if (latestP) curRec = recMap[latestP.label];
      }
    }

    const pYear = (curRec && curRec.actual_period) ? curRec.actual_period : rawPYear;
    const viewPeriodText = (viewCtx && (viewCtx.view === 'abs_change' || viewCtx.view === 'pct_change') && viewCtx.compare)
      ? `${viewCtx.compare.from}–${viewCtx.compare.to}`
      : (pYear === 'Latest' && locObj && locObj.latest_period ? locObj.latest_period : pYear);

    const cType = (curRec && curRec.ctype) || (locObj && locObj.ctype) || props.ac_category || props.pc_category || 'GEN';
    const metaParts = [parent, cType, viewPeriodText].filter(Boolean);
    const headerHtml = `
      <div class="hc-pc-title">${escapeHtml(name)}</div>
      <div class="hc-pc-meta">${escapeHtml(metaParts.join(' · '))}</div>`;

    const kind = classifyConstituencyHoverIndicator(activeDs);
    const recView = (activeDs && viewCtx) ? resolvedFeatureData(viewCtx, gMode, feature) : null;
    const curView = viewCtx ? viewCtx.view : 'value';
    const rankScopeLabel = gMode === 'assembly'
      ? `in ${(state.regionFilter && state.assemblyState) ? `${state.regionFilter} (${state.assemblyState})` : (parent || state.assemblyState)}`
      : (state.stateFilter
          ? `in ${state.stateFilter}`
          : (state.regionFilter ? `in ${state.regionFilter}` : 'nationally'));

    const finishWithInsight = (bodyHtml, insightText) => {
      if (!insightText) return headerHtml + bodyHtml;
      return headerHtml + bodyHtml + `<div class="hc-pc-divider"></div><div class="hc-pc-insight">${escapeHtml(insightText)}</div>`;
    };

    // Rank / Change views for any numeric indicator
    if (activeDs && viewCtx && (curView === 'abs_change' || curView === 'pct_change')) {
      const mLabel = indDisplayName(activeDs);
      if (!recView || recView.baselineInvalid || recView.value == null) {
        return headerHtml + `<div class="hc-pc-metric-lbl">${escapeHtml(mLabel)}</div><div class="hc-pc-sub">No comparison data</div>`;
      }
      const cls = getDeltaCssClass(recView.value, activeDs, 'hc');
      const valStr = formatDatasetValue(recView.value, activeDs, false, curView);
      const cmp = viewCtx.compare;
      const cmpInsight = (cmp && recView.fromVal != null && recView.toVal != null)
        ? `${cmp.from}: ${formatDatasetValue(recView.fromVal, activeDs, true, 'value')} → ${cmp.to}: ${formatDatasetValue(recView.toVal, activeDs, true, 'value')}.`
        : '';
      return finishWithInsight(
        `<div class="hc-pc-metric-lbl">${escapeHtml(mLabel)}</div><div class="hc-pc-metric-val ${cls}">${escapeHtml(valStr)}</div>`,
        cmpInsight
      );
    }

    if (activeDs && viewCtx && curView === 'rank') {
      const mLabel = indDisplayName(activeDs);
      if (!recView || !recView.rank) {
        return headerHtml + `<div class="hc-pc-metric-lbl">${escapeHtml(mLabel)}</div><div class="hc-pc-sub">No data</div>`;
      }
      const insight = `Exact value: ${formatDatasetValue(recView.rawValue, activeDs, false, 'value')}.`;
      return finishWithInsight(
        `<div class="hc-pc-metric-lbl">${escapeHtml(mLabel)}</div><div class="hc-pc-metric-val">${escapeHtml(`${ordinalSuffix(recView.rank)} of ${recView.rankTotal}`)}</div>`,
        insight
      );
    }

    // 1. Default Tooltip — Winning Party / Winner Name
    if (kind === 'winner_party') {
      const rawPartyAbbr = (curRec && curRec.w_party) || (recView && recView.value != null && normText(activeDs && activeDs.name || '').includes('party') ? String(recView.value) : '');
      const rawPartyName = (curRec && curRec.w_party_name) || '';
      const rawCand = (curRec && curRec.w_name) || (recView && recView.value != null && normText(activeDs && activeDs.name || '').includes('name') && !normText(activeDs.name).includes('party') ? String(recView.value) : '');
      if (!rawPartyAbbr && !rawPartyName && !rawCand) {
        return headerHtml + `<div class="hc-pc-sub" style="margin-top:8px;color:var(--text-3);">No election data for ${escapeHtml(viewPeriodText || 'selected period')}</div>`;
      }
      const party = resolveConstituencyPartyInfo(rawPartyAbbr, rawPartyName, activeDs);
      const candDisplay = formatCandidateName(rawCand) || party.fullName || party.code;
      const partyLineHtml = rawPartyAbbr || rawPartyName
        ? `<div class="hc-pc-party"><span class="hc-pc-pcode">${escapeHtml(party.code)}</span>${party.fullName ? ` · ${escapeHtml(party.fullName)}` : ''}</div>`
        : '';
      const hasWinVotes = curRec && curRec.w_votes != null && Number.isFinite(Number(curRec.w_votes)) && Number(curRec.w_votes) > 0;
      const hasWinShare = curRec && curRec.w_share != null && Number.isFinite(Number(curRec.w_share)) && Number(curRec.w_share) > 0;
      const hasMarginPct = curRec && curRec.margin_pct != null && Number.isFinite(Number(curRec.margin_pct));
      const winStatsHtml = (hasWinVotes || hasWinShare || hasMarginPct || (curRec && curRec.uncontested))
        ? `<div class="hc-pc-win-stats">
             <div class="hc-pc-stat-item">
               <div class="hc-pc-stat-lbl">Votes</div>
               <div class="hc-pc-stat-val">${hasWinVotes ? escapeHtml(formatCleanNumber(Math.round(Number(curRec.w_votes)), 0)) : '—'}</div>
             </div>
             <div class="hc-pc-stat-item">
               <div class="hc-pc-stat-lbl">Vote %</div>
               <div class="hc-pc-stat-val">${hasWinShare ? `${escapeHtml(stripTrailingZeros(Number(curRec.w_share).toFixed(2)))}%` : '—'}</div>
             </div>
             <div class="hc-pc-stat-item">
               <div class="hc-pc-stat-lbl">Margin %</div>
               <div class="hc-pc-stat-val">${curRec && curRec.uncontested ? 'Uncontested' : (hasMarginPct ? `${escapeHtml(stripTrailingZeros(Number(curRec.margin_pct).toFixed(2)))}%` : '—')}</div>
             </div>
           </div>`
        : '';
      const bodyHtml = `
        <div class="hc-pc-cand-row">
          <span class="hc-pc-dot" style="background:${escapeHtml(party.color)}"></span>
          <div class="hc-pc-cand-info">
            <div class="hc-pc-cand">${escapeHtml(candDisplay)}</div>
            ${partyLineHtml}
          </div>
        </div>
        ${winStatsHtml}`;
      const insight = computeConstituencyPoliticalInsight(fid, bundle, pYear, curRec);
      return finishWithInsight(bodyHtml, insight);
    }

    // 2. Runner-up Party
    if (kind === 'runner_up') {
      const rawAbbr = (curRec && curRec.r_party) || '';
      const rawFull = (curRec && curRec.r_party_name) || '';
      const rawCand = (curRec && curRec.r_name) || '';
      if (!rawAbbr && !rawFull && !rawCand) {
        return headerHtml + `<div class="hc-pc-sub" style="margin-top:8px;color:var(--text-3);">${curRec && curRec.uncontested ? 'Uncontested election' : 'No runner-up data'}</div>`;
      }
      const rParty = resolveConstituencyPartyInfo(rawAbbr, rawFull, activeDs);
      const candDisplay = formatCandidateName(rawCand) || rParty.fullName || rParty.code;
      let rInsight = '';
      if (bundle && bundle.by_location && bundle.by_location[fid] && pYear && !rParty.isInd) {
        const curMeta = bundle.periods.find((p) => p.label === pYear);
        const recs = bundle.by_location[fid].records || {};
        const prevWins = bundle.periods
          .filter((p) => curMeta && p.sort < curMeta.sort && recs[p.label])
          .filter((p) => resolveConstituencyPartyInfo(recs[p.label].w_party || '', recs[p.label].w_party_name || '').canonKey === rParty.canonKey)
          .sort((a, b) => b.sort - a.sort);
        if (prevWins.length) {
          rInsight = `${rParty.code} previously won this seat in ${prevWins[0].label}.`;
        }
      }
      if (!rInsight && curRec && curRec.margin != null && Number.isFinite(Number(curRec.margin))) {
        rInsight = `Trailed winner by ${formatCleanNumber(Math.round(Number(curRec.margin)), 0)} votes.`;
      }
      return finishWithInsight(
        `<div class="hc-pc-cand-row">
          <span class="hc-pc-dot" style="background:${escapeHtml(rParty.color)}"></span>
          <div class="hc-pc-cand-info">
            <div class="hc-pc-cand">${escapeHtml(candDisplay)}</div>
            <div class="hc-pc-party"><span class="hc-pc-pcode">${escapeHtml(rParty.code)}</span>${rParty.fullName ? ` · ${escapeHtml(rParty.fullName)}` : ''}</div>
          </div>
        </div>`,
        rInsight
      );
    }

    const prevEntry = getConstituencyPreviousRecord(bundle, fid, pYear);
    const prevSeriesDelta = getPreviousPeriodComparison(activeDs, fid, activeDs ? activeDs.year : '');

    // 3. Voter Turnout
    if (kind === 'turnout') {
      const val = (recView && recView.value != null) ? Number(recView.value) : (curRec ? curRec.turnout_pct : null);
      if (val == null || !Number.isFinite(val)) {
        return headerHtml + `<div class="hc-pc-metric-lbl">Voter Turnout</div><div class="hc-pc-sub">No data</div>`;
      }
      const pMeta = bundle && Array.isArray(bundle.periods) ? bundle.periods.find((p) => p.label === pYear) : null;
      const natTurnout = pMeta ? pMeta.weighted_turnout : null;
      let insight = '';
      if (natTurnout != null && Number.isFinite(natTurnout)) {
        const diffPp = val - natTurnout;
        const absPp = stripTrailingZeros(Math.abs(diffPp).toFixed(2));
        insight = Math.abs(diffPp) < 0.05
          ? `Matches national turnout (${stripTrailingZeros(natTurnout.toFixed(1))}%).`
          : `${absPp} pp ${diffPp > 0 ? 'above' : 'below'} national turnout (${stripTrailingZeros(natTurnout.toFixed(1))}%).`;
      }
      return finishWithInsight(
        `<div class="hc-pc-metric-lbl">Voter Turnout</div>
         <div class="hc-pc-metric-val">${escapeHtml(stripTrailingZeros(val.toFixed(2)))}%</div>`,
        insight
      );
    }

    // 4. Victory Margin (Votes)
    if (kind === 'margin_votes') {
      if (curRec && curRec.uncontested) {
        return finishWithInsight(`<div class="hc-pc-metric-lbl">Victory Margin</div><div class="hc-pc-sub">Uncontested</div>`, 'Won uncontested.');
      }
      const val = (recView && recView.value != null) ? Number(recView.value) : (curRec ? curRec.margin : null);
      if (val == null || !Number.isFinite(val)) {
        return headerHtml + `<div class="hc-pc-metric-lbl">Victory Margin</div><div class="hc-pc-sub">No data</div>`;
      }
      const wP = curRec && curRec.w_party ? resolveConstituencyPartyInfo(curRec.w_party, curRec.w_party_name).code : '';
      const rP = curRec && curRec.r_party ? resolveConstituencyPartyInfo(curRec.r_party, curRec.r_party_name).code : '';
      const vsHtml = (wP && rP) ? `<div class="hc-pc-sub"><span><strong>${escapeHtml(wP)}</strong> vs ${escapeHtml(rP)}</span></div>` : '';
      let insight = '';
      if (val <= 1000) {
        insight = `Decided by just ${formatCleanNumber(Math.round(val), 0)} votes.`;
      } else if (prevEntry && prevEntry.rec.margin != null) {
        const diff = val - prevEntry.rec.margin;
        const absD = formatCleanNumber(Math.round(Math.abs(diff)), 0);
        insight = diff === 0
          ? `Unchanged from ${prevEntry.period}.`
          : `${diff > 0 ? 'Up' : 'Down'} ${absD} votes vs ${prevEntry.period}.`;
      } else if (recView && recView.rank && recView.rankTotal) {
        insight = recView.rank === 1
          ? `Largest victory margin ${rankScopeLabel}.`
          : `Ranked ${ordinalSuffix(recView.rank)} of ${recView.rankTotal} ${rankScopeLabel}.`;
      }
      return finishWithInsight(
        `<div class="hc-pc-metric-lbl">Victory Margin</div>
         <div class="hc-pc-metric-val">${escapeHtml(formatCleanNumber(Math.round(val), 0))} <span style="font-size:13px;font-weight:500;color:var(--text-2);">votes</span></div>
         ${vsHtml}`,
        insight
      );
    }

    // 5. Victory Margin (%)
    if (kind === 'margin_pct') {
      if (curRec && curRec.uncontested) {
        return finishWithInsight(`<div class="hc-pc-metric-lbl">Victory Margin</div><div class="hc-pc-sub">Uncontested</div>`, 'Won uncontested.');
      }
      const val = (recView && recView.value != null) ? Number(recView.value) : (curRec ? curRec.margin_pct : null);
      if (val == null || !Number.isFinite(val)) {
        return headerHtml + `<div class="hc-pc-metric-lbl">Victory Margin (%)</div><div class="hc-pc-sub">No data</div>`;
      }
      const wP = curRec && curRec.w_party ? resolveConstituencyPartyInfo(curRec.w_party, curRec.w_party_name).code : '';
      const rP = curRec && curRec.r_party ? resolveConstituencyPartyInfo(curRec.r_party, curRec.r_party_name).code : '';
      const vsHtml = (wP && rP) ? `<div class="hc-pc-sub"><span><strong>${escapeHtml(wP)}</strong> vs ${escapeHtml(rP)}</span></div>` : '';
      let insight = '';
      if (prevEntry && prevEntry.rec.margin_pct != null) {
        const diffPp = val - prevEntry.rec.margin_pct;
        const sign = diffPp > 0 ? '+' : diffPp < 0 ? '-' : '';
        insight = `${sign}${stripTrailingZeros(Math.abs(diffPp).toFixed(2))} pp vs ${prevEntry.period}.`;
      }
      return finishWithInsight(
        `<div class="hc-pc-metric-lbl">Victory Margin</div>
         <div class="hc-pc-metric-val">${escapeHtml(stripTrailingZeros(val.toFixed(2)))}%</div>
         ${vsHtml}`,
        insight
      );
    }

    // 6. Winner Vote Share
    if (kind === 'winner_share') {
      const val = (recView && recView.value != null) ? Number(recView.value) : (curRec ? curRec.w_share : null);
      if (val == null || !Number.isFinite(val)) {
        return headerHtml + `<div class="hc-pc-metric-lbl">Winner Vote Share</div><div class="hc-pc-sub">No data</div>`;
      }
      const wInfo = curRec && (curRec.w_party || curRec.w_party_name)
        ? resolveConstituencyPartyInfo(curRec.w_party || '', curRec.w_party_name || '', activeDs)
        : null;
      const partySub = wInfo
        ? `<div class="hc-pc-sub"><span class="hc-pc-dot" style="margin-top:0;background:${escapeHtml(wInfo.color)}"></span><span><strong>${escapeHtml(wInfo.code)}</strong>${wInfo.fullName ? ` · ${escapeHtml(wInfo.fullName)}` : ''}</span></div>`
        : '';
      let insight = '';
      const prevShare = (prevSeriesDelta && prevSeriesDelta.prevVal != null)
        ? Number(prevSeriesDelta.prevVal)
        : (prevEntry && prevEntry.rec.w_share != null ? prevEntry.rec.w_share : null);
      const prevLab = prevSeriesDelta ? prevSeriesDelta.prevLabel : (prevEntry ? prevEntry.period : '');
      if (prevShare != null && Number.isFinite(prevShare) && prevLab) {
        const dPp = val - prevShare;
        insight = `${dPp >= 0 ? '+' : '-'}${stripTrailingZeros(Math.abs(dPp).toFixed(2))} pp vs ${prevLab}.`;
      }
      return finishWithInsight(
        `<div class="hc-pc-metric-lbl">Winner Vote Share</div>
         <div class="hc-pc-metric-val">${escapeHtml(stripTrailingZeros(val.toFixed(2)))}%</div>
         ${partySub}`,
        insight
      );
    }

    // 7. Total Electors
    if (kind === 'electors') {
      const val = (recView && recView.value != null) ? Number(recView.value) : (curRec ? curRec.electors : null);
      if (val == null || !Number.isFinite(val)) {
        return headerHtml + `<div class="hc-pc-metric-lbl">Total Electors</div><div class="hc-pc-sub">No data</div>`;
      }
      const insight = (recView && recView.rank && recView.rankTotal)
        ? `Ranked ${ordinalSuffix(recView.rank)} of ${recView.rankTotal} ${rankScopeLabel}.`
        : '';
      return finishWithInsight(
        `<div class="hc-pc-metric-lbl">Total Electors</div>
         <div class="hc-pc-metric-val">${escapeHtml(formatCleanNumber(Math.round(val), 0))}</div>`,
        insight
      );
    }

    // 8. Total Votes Polled / Valid Votes
    if (kind === 'votes_polled') {
      const label = indDisplayName(activeDs) || 'Total Votes Polled';
      const val = (recView && recView.value != null) ? Number(recView.value) : (curRec ? (curRec.total_voters ?? curRec.valid_votes) : null);
      if (val == null || !Number.isFinite(val)) {
        return headerHtml + `<div class="hc-pc-metric-lbl">${escapeHtml(label)}</div><div class="hc-pc-sub">No data</div>`;
      }
      let insight = '';
      if (prevSeriesDelta && prevSeriesDelta.prevVal != null && Number(prevSeriesDelta.prevVal) > 0) {
        const diff = val - Number(prevSeriesDelta.prevVal);
        const pct = (diff / Number(prevSeriesDelta.prevVal)) * 100;
        insight = `${diff >= 0 ? '+' : '-'}${formatCleanNumber(Math.round(Math.abs(diff)), 0)} (${pct >= 0 ? '+' : ''}${stripTrailingZeros(pct.toFixed(1))}%) vs ${prevSeriesDelta.prevLabel}.`;
      } else if (recView && recView.rank && recView.rankTotal) {
        insight = `Ranked ${ordinalSuffix(recView.rank)} of ${recView.rankTotal} ${rankScopeLabel}.`;
      }
      return finishWithInsight(
        `<div class="hc-pc-metric-lbl">${escapeHtml(label)}</div>
         <div class="hc-pc-metric-val">${escapeHtml(formatCleanNumber(Math.round(val), 0))}</div>`,
        insight
      );
    }

    // 9. NOTA
    if (kind === 'nota') {
      const val = (recView && recView.value != null) ? Number(recView.value) : (curRec ? curRec.nota_votes : null);
      if (val == null || !Number.isFinite(val)) {
        return headerHtml + `<div class="hc-pc-metric-lbl">NOTA</div><div class="hc-pc-sub">No data</div>`;
      }
      const nVotes = (curRec && curRec.nota_votes != null) ? curRec.nota_votes : (String(activeDs && activeDs.unit || '').trim() !== '%' ? val : null);
      const nPct = (curRec && curRec.nota_pct != null) ? curRec.nota_pct : (String(activeDs && activeDs.unit || '').trim() === '%' ? val : null);
      const primaryText = nVotes != null ? formatCleanNumber(Math.round(nVotes), 0) : `${stripTrailingZeros(val.toFixed(2))}%`;
      const pctSub = (nVotes != null && nPct != null) ? `<div class="hc-pc-sub"><span>${stripTrailingZeros(nPct.toFixed(2))}% of valid votes</span></div>` : '';
      const insight = (recView && recView.rank && recView.rankTotal)
        ? `Ranked ${ordinalSuffix(recView.rank)} of ${recView.rankTotal} ${rankScopeLabel}.`
        : '';
      return finishWithInsight(
        `<div class="hc-pc-metric-lbl">NOTA</div>
         <div class="hc-pc-metric-val">${escapeHtml(primaryText)}</div>
         ${pctSub}`,
        insight
      );
    }

    // 10. Number of Candidates
    if (kind === 'candidates_count') {
      const val = (recView && recView.value != null) ? Number(recView.value) : (curRec ? curRec.cand_count : null);
      if (val == null || !Number.isFinite(val)) {
        return headerHtml + `<div class="hc-pc-metric-lbl">Candidates</div><div class="hc-pc-sub">No data</div>`;
      }
      const pMeta = bundle && Array.isArray(bundle.periods) ? bundle.periods.find((p) => p.label === pYear) : null;
      const avgCand = (pMeta && pMeta.avg_candidates != null) ? pMeta.avg_candidates : (viewCtx ? viewCtx.mean : null);
      let insight = '';
      if (avgCand != null && Number.isFinite(avgCand)) {
        const diff = val - avgCand;
        insight = Math.abs(diff) < 0.25
          ? `Matches national average (${stripTrailingZeros(avgCand.toFixed(1))}).`
          : `${stripTrailingZeros(Math.abs(diff).toFixed(1))} ${diff > 0 ? 'above' : 'below'} national average (${stripTrailingZeros(avgCand.toFixed(1))}).`;
      }
      return finishWithInsight(
        `<div class="hc-pc-metric-lbl">Candidates</div>
         <div class="hc-pc-metric-val">${escapeHtml(formatCleanNumber(Math.round(val), 0))} <span style="font-size:13px;font-weight:500;color:var(--text-2);">candidates</span></div>`,
        insight
      );
    }

    // 11. Generic / Any Other Uploaded Constituency Indicator
    const metricTitle = activeDs ? indDisplayName(activeDs) : 'Constituency Metric';
    if (!recView || recView.value == null || recView.value === '') {
      return headerHtml + `<div class="hc-pc-metric-lbl">${escapeHtml(metricTitle)}</div><div class="hc-pc-sub">No data</div>`;
    }
    if (viewCtx && viewCtx.type === 'categorical') {
      const lbl = String(recView.value);
      const col = (viewCtx.categoryColors && viewCtx.categoryColors[lbl]) || '#64748B';
      const catInfo = (viewCtx.categories || []).find((c) => c.label === lbl);
      const insight = catInfo ? `${catInfo.count} of ${viewCtx.total} constituencies.` : '';
      return finishWithInsight(
        `<div class="hc-pc-metric-lbl">${escapeHtml(metricTitle)}</div>
         <div class="hc-pc-cand-row" style="margin-top:6px;">
           <span class="hc-pc-dot" style="background:${escapeHtml(col)}"></span>
           <div class="hc-pc-cand">${escapeHtml(lbl)}</div>
         </div>`,
        insight
      );
    }

    const numVal = Number(recView.value);
    const valFormatted = Number.isFinite(numVal)
      ? formatDatasetValue(numVal, activeDs, false, 'value')
      : String(recView.value);
    let genInsight = '';
    if (prevSeriesDelta && prevSeriesDelta.prevVal != null) {
      const d = numVal - Number(prevSeriesDelta.prevVal);
      if (String(activeDs && activeDs.unit || '').trim() === '%') {
        genInsight = `${d >= 0 ? '+' : '-'}${stripTrailingZeros(Math.abs(d).toFixed(2))} pp vs ${prevSeriesDelta.prevLabel}.`;
      } else {
        const dFmt = formatDatasetValue(d, activeDs, false, 'abs_change');
        genInsight = `${dFmt} vs ${prevSeriesDelta.prevLabel}.`;
      }
    } else if (recView.rank && recView.rankTotal) {
      genInsight = `Ranked ${ordinalSuffix(recView.rank)} of ${recView.rankTotal} constituencies.`;
    }
    return finishWithInsight(
      `<div class="hc-pc-metric-lbl">${escapeHtml(metricTitle)}</div>
       <div class="hc-pc-metric-val">${escapeHtml(valFormatted)}</div>`,
      genInsight
    );
  }

  function renderHoverCardHtml(mode, feature) {
    if (mode === 'constituencies') {
      const activeDs = activeDatasetForMode('constituencies');
      return renderConstituencyHoverHtml(feature, activeDs, state.activeViewResult);
    }
    if (mode === 'assembly') {
      const activeDs = activeDatasetForMode('assembly');
      return renderConstituencyHoverHtml(feature, activeDs, state.activeViewResult);
    }
    if (mode === 'assembly_picker') {
      const stName = featureName('states', feature);
      const stCode = featureStateCode(feature);
      const acMeta = getAssemblyMetaItem(stName);
      return `
        <div class="hc-top">
          <span class="hc-name">${escapeHtml(stName)}</span>
          <span class="hc-code">${escapeHtml(stCode)}</span>
        </div>
        <div class="hc-ind">${acMeta ? `${acMeta.totalSeats} Assembly Constituencies · Latest ${escapeHtml(acMeta.latestYear)}` : 'Assembly boundaries not added yet'}</div>
        <div class="hc-extra">${acMeta ? 'Click to explore state assembly seats' : 'Select a highlighted state or pick from dropdown'}</div>`;
    }
    const name = featureName(mode, feature);
    const parent = featureParentState(mode, feature);
    const fid = featureId(mode, feature);
    const activeDs = activeDatasetForMode(mode);
    const viewCtx = state.activeViewResult;

    const codeOrParent = mode === 'states' ? featureStateCode(feature) : parent;
    let indLine = '';
    if (activeDs && viewCtx) {
      const hoverIndName = indDisplayName(activeDs);
      if (viewCtx.view === 'abs_change' || viewCtx.view === 'pct_change') {
        indLine = `${hoverIndName} · ${viewCtx.compare ? `${viewCtx.compare.from}–${viewCtx.compare.to}` : ''}`;
      } else {
        const p = activeDs.year || '';
        const dup = !p || p === 'Static' || hoverIndName.toLowerCase().includes(p.toLowerCase());
        indLine = dup ? hoverIndName : `${hoverIndName} · ${p}`;
      }
    } else if (mode === 'districts') {
      const lgd = feature.properties && (feature.properties.District_LGD || feature.properties.censuscode);
      indLine = lgd ? `Survey of India · LGD #${lgd}` : 'Survey of India district';
    } else if (mode === 'constituencies') {
      const p = feature.properties || {};
      indLine = `Lok Sabha Seat #${p.pc_no || '—'} · ${p.pc_category || 'GEN'}`;
    } else {
      indLine = 'India State / UT';
    }

    let html = `
      <div class="hc-top">
        <span class="hc-name">${escapeHtml(name)}</span>
        <span class="hc-code">${escapeHtml(codeOrParent)}</span>
      </div>
      <div class="hc-ind">${escapeHtml(indLine)}</div>`;

    if (!activeDs || !viewCtx) {
      return html + '<div class="hc-extra">No indicator data loaded for this level</div>';
    }

    const rec = resolvedFeatureData(viewCtx, mode, feature);
    const v = viewCtx.view;

    if (viewCtx.type === 'categorical') {
      if (!rec || rec.value == null || rec.value === '') {
        return html + '<div class="hc-val hc-val-empty">No data</div>';
      }
      const catColor = (viewCtx.categoryColors && viewCtx.categoryColors[String(rec.value)]) || '#64748b';
      const catInfo = (viewCtx.categories || []).find((c) => c.label === String(rec.value));
      html += `
        <div class="hc-val hc-val-cat">
          <span class="hc-cat-dot" style="background:${escapeHtml(catColor)}"></span>
          <span>${escapeHtml(String(rec.value))}</span>
        </div>`;

      const histByLoc = state.historicalByMode[mode];
      const histMatches = histByLoc ? findHistoricalMatchesForPeriod(histByLoc[fid], activeDs.year, ['chief minister', 'governor', 'cm']) : [];
      if (histMatches.length) {
        const h = histMatches[0];
        const dates = `${formatYearOnly(h.start_date)}–${formatYearOnly(h.end_date)}`;
        html += `<div class="hc-extra">${escapeHtml(h.indicator_name)}: <strong>${escapeHtml(h.record_title)}</strong> (${escapeHtml(dates)})</div>`;
      } else if (catInfo) {
        html += `<div class="hc-sub"><span>${catInfo.count} of ${viewCtx.total} ${mode === 'states' ? 'states/UTs' : 'regions'}</span></div>`;
      }
      return html;
    }

    if (v === 'abs_change' || v === 'pct_change') {
      const cmp = viewCtx.compare;
      if (!rec || rec.baselineInvalid) {
        return html + `<div class="hc-val hc-val-empty">${rec && rec.baselineInvalid ? 'N/A (0 baseline)' : 'No comparison data'}</div>`;
      }
      const valStr = formatDatasetValue(rec.value, activeDs, true, v);
      const cls = getDeltaCssClass(rec.value, activeDs, 'hc');
      html += `<div class="hc-val ${cls}">${escapeHtml(valStr)}</div>`;
      if (cmp && rec.fromVal != null && rec.toVal != null) {
        const subRight = v === 'abs_change' && rec.pct != null
          ? `${rec.pct > 0 ? '+' : ''}${stripTrailingZeros(rec.pct.toFixed(1))}%`
          : (v === 'pct_change' ? formatDatasetValue(rec.diff, activeDs, true, 'abs_change') : '');
        html += `
          <div class="hc-sub">
            <span>${escapeHtml(cmp.from)}: ${escapeHtml(formatDatasetValue(rec.fromVal, activeDs, true, 'value'))} → ${escapeHtml(formatDatasetValue(rec.toVal, activeDs, true, 'value'))}</span>
            ${subRight ? `<span>${escapeHtml(subRight)}</span>` : ''}
          </div>`;
      }
      return html;
    }

    if (v === 'rank') {
      if (!rec || !rec.rank) {
        return html + '<div class="hc-val hc-val-empty">Unranked (no data)</div>';
      }
      const rankLabel = `${ordinalSuffix(rec.rank)} of ${rec.rankTotal}`;
      const delta = getPreviousPeriodComparison(activeDs, fid, activeDs.year);
      const dBadge = formatDeltaBadge(delta, activeDs);
      html += `<div class="hc-val">${escapeHtml(rankLabel)}</div>`;
      html += `
        <div class="hc-sub">
          <span>Value: <strong>${escapeHtml(formatDatasetValue(rec.rawValue, activeDs, true, 'value'))}</strong></span>
          ${dBadge ? `<span class="${dBadge.cls}">${escapeHtml(dBadge.text)}</span>` : ''}
        </div>`;
      return html;
    }

    // Standard numeric Value view
    if (!rec || rec.value == null || rec.value === '') {
      return html + '<div class="hc-val hc-val-empty">No data</div>';
    }
    const valStr = formatDatasetValue(rec.value, activeDs, true, 'value');
    const rankStr = rec.rank ? `${ordinalSuffix(rec.rank)} of ${rec.rankTotal}` : '';
    const delta = getPreviousPeriodComparison(activeDs, fid, activeDs.year);
    const dBadge = formatDeltaBadge(delta, activeDs);

    let rightSubHtml = '';
    if (dBadge) {
      rightSubHtml = `<span class="${dBadge.cls}">${escapeHtml(dBadge.text)}</span>`;
    } else if ((activeDs.periods || []).length <= 1 && activeDs.activePeriodMeta) {
      const nat = activeDs.activePeriodMeta.national_value;
      const denom = (nat != null && Number(nat) > 0) ? Number(nat) : null;
      if (denom && Number(rec.value) > 0 && String(activeDs.unit || '').trim() !== '%') {
        const share = (Number(rec.value) / denom) * 100;
        rightSubHtml = `<span>${stripTrailingZeros(share.toFixed(1))}% of India</span>`;
      }
    }

    html += `<div class="hc-val">${escapeHtml(valStr)}</div>`;
    if (rankStr || rightSubHtml) {
      html += `<div class="hc-sub"><span>${escapeHtml(rankStr)}</span>${rightSubHtml}</div>`;
    }
    return html;
  }

  function setHoveredLabelHidden(fid) {
    // Keep map labels and values visible during hover instead of hiding them
    state.hoveredFid = fid || null;
  }

  function positionHoverCard(clientX, clientY) {
    const card = $('map-hover-card');
    const stage = $('map-stage');
    if (!card || !stage || card.classList.contains('hidden')) return;
    const sRect = stage.getBoundingClientRect();
    const cachedSize = state._hoverCardSize;
    const w = (cachedSize && cachedSize.w) || card.offsetWidth || 284;
    const h = (cachedSize && cachedSize.h) || card.offsetHeight || 150;
    const cx = clientX - sRect.left;
    const cy = clientY - sRect.top;
    const offset = 16;

    // Respect right-side Details panel when open so tooltip doesn't overlap it
    let rightLimit = sRect.width - 10;
    const detailsEl = $('details-dropdown');
    if (detailsEl && !detailsEl.classList.contains('hidden')) {
      const dRect = detailsEl.getBoundingClientRect();
      if (dRect.width > 0 && dRect.left > sRect.left + 80) {
        rightLimit = Math.min(rightLimit, (dRect.left - sRect.left) - 10);
      }
    }

    let x = cx + offset;
    if (x + w > rightLimit) {
      x = cx - w - offset;
    }
    x = Math.max(10, Math.min(Math.max(10, rightLimit - w), x));

    let y = cy - Math.min(28, h * 0.22);
    if (y + h > sRect.height - 12) {
      y = cy - h - offset;
    }
    y = Math.max(10, Math.min(sRect.height - h - 10, y));

    // Never cover the cursor
    if (cx >= x - 4 && cx <= x + w + 4 && cy >= y - 4 && cy <= y + h + 4) {
      y = cy - h - offset >= 10 ? cy - h - offset : Math.min(sRect.height - h - 10, cy + offset);
    }

    card.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }

  function applyHoverCardRender(mode, feature, clientX, clientY) {
    const card = $('map-hover-card');
    if (!card) return;
    card.classList.toggle('hc-pc-card', mode === 'constituencies' || mode === 'assembly');
    card.innerHTML = renderHoverCardHtml(mode, feature);
    card.classList.remove('hidden');
    card.setAttribute('aria-hidden', 'false');
    state._hoverCardSize = {
      w: card.offsetWidth || 284,
      h: card.offsetHeight || 150
    };
    positionHoverCard(clientX, clientY);
    requestAnimationFrame(() => card.classList.add('visible'));
  }

  function scheduleHoverShow(mode, feature, fid, clientX, clientY) {
    if (state.hoverLeaveTimer) {
      clearTimeout(state.hoverLeaveTimer);
      state.hoverLeaveTimer = null;
    }
    state.hoverTarget = { mode, feature, fid, clientX, clientY };
    setHoveredLabelHidden(fid);

    const card = $('map-hover-card');
    const alreadyVisible = card && !card.classList.contains('hidden') && card.classList.contains('visible');
    if (alreadyVisible) {
      if (state.hoverTimer) {
        clearTimeout(state.hoverTimer);
        state.hoverTimer = null;
      }
      // Keep cursor tracking smooth without forcing rapid DOM/height thrash across dense polygons
      positionHoverCard(clientX, clientY);
      if (state.hoverRenderTimer) clearTimeout(state.hoverRenderTimer);
      state.hoverRenderTimer = setTimeout(() => {
        state.hoverRenderTimer = null;
        if (state.hoverTarget && state.hoverTarget.fid === fid) {
          applyHoverCardRender(mode, feature, state.hoverTarget.clientX, state.hoverTarget.clientY);
        }
      }, 40);
      return;
    }

    if (state.hoverRenderTimer) {
      clearTimeout(state.hoverRenderTimer);
      state.hoverRenderTimer = null;
    }
    if (state.hoverTimer) clearTimeout(state.hoverTimer);
    state.hoverTimer = setTimeout(() => {
      state.hoverTimer = null;
      if (state.hoverTarget && state.hoverTarget.fid === fid) {
        applyHoverCardRender(mode, feature, state.hoverTarget.clientX, state.hoverTarget.clientY);
      }
    }, 150);
  }

  function hideHoverCard(immediate = false) {
    if (state.hoverTimer) {
      clearTimeout(state.hoverTimer);
      state.hoverTimer = null;
    }
    if (state.hoverRenderTimer) {
      clearTimeout(state.hoverRenderTimer);
      state.hoverRenderTimer = null;
    }
    if (state.hoverLeaveTimer) {
      clearTimeout(state.hoverLeaveTimer);
      state.hoverLeaveTimer = null;
    }
    const doHide = () => {
      state.hoverTarget = null;
      state._hoverCardSize = null;
      clearHoverHighlight();
      setHoveredLabelHidden(null);
      const card = $('map-hover-card');
      if (card) {
        card.classList.remove('visible');
        card.classList.add('hidden');
        card.setAttribute('aria-hidden', 'true');
      }
    };
    if (immediate) {
      doHide();
    } else {
      state.hoverLeaveTimer = setTimeout(doHide, 70);
    }
  }

  function clearHoverHighlight(resetState = true) {
    if (hoverOutlineLayer && map) {
      map.removeLayer(hoverOutlineLayer);
      hoverOutlineLayer = null;
    }
    if (resetState) state.hoveredFid = null;
  }

  function setHoverHighlightFeature(mode, feat, fid) {
    if (!map || !feat) return;
    if (state.hoveredFid === fid && hoverOutlineLayer) return;
    clearHoverHighlight(false);
    state.hoveredFid = fid;

    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const isAllIndiaAssembly = mode === 'assembly' && !state.assemblyState;
    const isPinned = state.pinnedSelection &&
      fid === featureId(state.pinnedSelection.mode, state.pinnedSelection.feature);
    let strokeColor;
    let strokeWeight;
    if (mode === 'constituencies' || mode === 'assembly') {
      strokeColor = isLight ? '#0F172A' : '#F8FAFC';
      strokeWeight = isPinned ? 2.5 : (isAllIndiaAssembly ? 1.4 : 2.0);
    } else {
      const curPal = getIndicatorAccentColor(resolveFallbackIndicator(mode));
      strokeColor = curPal.hoverBorder;
      strokeWeight = isPinned ? 2.8 : 2.1;
    }

    let hoverLayer = state._hoverLayerCache && state._hoverLayerCache.get(`${mode}::${fid}`);
    const styleObj = {
      fill: false,
      stroke: true,
      color: strokeColor,
      weight: strokeWeight,
      opacity: 1
    };
    if (!hoverLayer) {
      hoverLayer = L.geoJSON(feat, {
        pane: 'hoverOutlinePane',
        renderer: hoverOutlineRenderer,
        interactive: false,
        smoothFactor: mode === 'states' ? 1.5 : 1.0,
        style: styleObj
      });
      if (!state._hoverLayerCache) state._hoverLayerCache = new Map();
      if (state._hoverLayerCache.size >= 60) {
        const firstKey = state._hoverLayerCache.keys().next().value;
        state._hoverLayerCache.delete(firstKey);
      }
      state._hoverLayerCache.set(`${mode}::${fid}`, hoverLayer);
    } else {
      hoverLayer.setStyle(styleObj);
    }
    hoverOutlineLayer = hoverLayer.addTo(map);
  }

  function scheduleHoverPreviewClear() {
    if (state.pinnedSelection) return;
    if (state._previewClearTimer) clearTimeout(state._previewClearTimer);
    state._previewClearTimer = setTimeout(() => {
      state._previewClearTimer = null;
      if (!state.hoverTarget && !state.pointerInPanel && !state.pinnedSelection && state.hoverPreview) {
        state.hoverPreview = null;
        if (state.detailsOpen) renderDetailsDropdown();
      }
    }, 130);
  }

  function hitTestFeatureAtLatLng(latlng) {
    const idx = state._hitIndex;
    if (!idx || !idx.items || !latlng) return null;
    const lat = latlng.lat;
    const lng = latlng.lng;
    const items = idx.items;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const b = it.bbox;
      if (b && (lat < b[0] || lat > b[2] || lng < b[1] || lng > b[3])) continue;
      if (pointInFeature(latlng, it.feat)) return it;
    }
    return null;
  }

  function processMapHoverFrame() {
    const pending = state._pendingHoverEvent;
    state._pendingHoverEvent = null;
    if (!pending || state._mapMoving || state.view === 'database' || !state._hitIndex || !map) return;

    const { latlng, clientX, clientY, target } = pending;
    if (state.hoveredPhysical) {
      const stillOverPhysical = Boolean(
        target && target.closest && target.closest('.leaflet-physicalLayer-pane')
      );
      if (stillOverPhysical) {
        clearHoverHighlight();
        map.getContainer().classList.add('map-has-hover');
        positionHoverCard(clientX, clientY);
        return;
      }
      if (state._physLeaveTimer) {
        clearTimeout(state._physLeaveTimer);
        state._physLeaveTimer = null;
      }
      clearActivePhysicalHover();
    }
    if (state.view === 'geo') {
      clearHoverHighlight();
      hideHoverCard(false);
      scheduleHoverPreviewClear();
      map.getContainer().classList.remove('map-has-hover');
      return;
    }
    const hit = hitTestFeatureAtLatLng(latlng);
    const mapEl = map.getContainer();
    mapEl.classList.toggle('map-has-hover', Boolean(hit));

    if (!hit) {
      clearHoverHighlight();
      hideHoverCard(false);
      scheduleHoverPreviewClear();
      return;
    }

    const mode = state._hitIndex.mode;
    if (hit.fid !== state.hoveredFid) {
      setHoverHighlightFeature(mode, hit.feat, hit.fid);
      scheduleHoverShow(mode, hit.feat, hit.fid, clientX, clientY);

      if (mode !== 'constituencies' && mode !== 'assembly' && mode !== 'assembly_picker' && mode !== 'geo' && !state.pinnedSelection) {
        if (state._previewClearTimer) {
          clearTimeout(state._previewClearTimer);
          state._previewClearTimer = null;
        }
        if (state._previewHoverTimer) clearTimeout(state._previewHoverTimer);
        state._previewHoverTimer = setTimeout(() => {
          state._previewHoverTimer = null;
          if (state.hoveredFid !== hit.fid || state.pinnedSelection) return;
          state.hoverPreview = {
            mode,
            feature: hit.feat,
            label: featureName(mode, hit.feat),
            parentState: featureParentState(mode, hit.feat)
          };
          if (state.detailsOpen) renderDetailsDropdown();
        }, 150);
      }
    } else if (state.hoverTarget) {
      state.hoverTarget.clientX = clientX;
      state.hoverTarget.clientY = clientY;
      positionHoverCard(clientX, clientY);
    }
  }

  function updateHoverCardIfActive() {
    if (!state.hoverTarget) return;
    const card = $('map-hover-card');
    if (!card || card.classList.contains('hidden')) return;
    applyHoverCardRender(
      state.hoverTarget.mode,
      state.hoverTarget.feature,
      state.hoverTarget.clientX,
      state.hoverTarget.clientY
    );
  }

  function clearSelectedOutline() {
    if (selectedOutlineLayer && map) {
      map.removeLayer(selectedOutlineLayer);
      selectedOutlineLayer = null;
    }
  }

  function refreshLayerOutlines() {
    if (!activeLayer) return;
    const gMode = currentGeoMode();
    const curPinnedFeat = state.pinnedSelection && state.pinnedSelection.feature;
    const curPinnedMode = (state.pinnedSelection && state.pinnedSelection.mode) || gMode;
    const curPinnedFid = curPinnedFeat ? featureId(curPinnedMode, curPinnedFeat) : '';
    const hasPartyHi = Boolean(
      (gMode === 'constituencies' || (gMode === 'assembly' && state.assemblyState)) &&
      (state.pcPinnedPartyKey || state.pcHoverPartyKey || state.pcHoverSeatFid)
    );
    if (!hasPartyHi && state._lastOutlineLayerRef === activeLayer && selectedOutlineRenderer && map) {
      clearSelectedOutline();
      if (curPinnedFeat && curPinnedFid) {
        const isLight = document.documentElement.getAttribute('data-theme') === 'light';
        const activeDs = activeDatasetForMode(gMode);
        const viewCtx = state.activeViewResult;
        const vizPal = getIndicatorAccentColor(activeDs, viewCtx ? viewCtx.view : 'value');
        const pinStroke = activeDs ? vizPal.chartColor : (isLight ? '#0f766e' : '#5eead4');
        const cacheKey = `sel::${curPinnedMode}::${curPinnedFid}`;
        let selLayer = state._hoverLayerCache && state._hoverLayerCache.get(cacheKey);
        const selStyle = { fill: false, stroke: true, color: pinStroke, weight: 2.7, opacity: 1 };
        if (!selLayer) {
          selLayer = L.geoJSON(curPinnedFeat, {
            pane: 'selectedOutlinePane',
            renderer: selectedOutlineRenderer,
            interactive: false,
            smoothFactor: curPinnedMode === 'states' ? 1.4 : 1.0,
            style: selStyle
          });
          if (!state._hoverLayerCache) state._hoverLayerCache = new Map();
          state._hoverLayerCache.set(cacheKey, selLayer);
        } else {
          selLayer.setStyle(selStyle);
        }
        selectedOutlineLayer = selLayer.addTo(map);
      }
      state._lastPinnedOutlineFid = curPinnedFid;
      return;
    }
    clearSelectedOutline();
    activeLayer.eachLayer((l) => {
      activeLayer.resetStyle(l);
    });
    state._lastPinnedOutlineFid = curPinnedFid;
    state._lastOutlineLayerRef = activeLayer;
    if ((gMode === 'constituencies' || (gMode === 'assembly' && state.assemblyState)) && !state.pinnedSelection && (state.pcPinnedPartyKey || state.pcHoverPartyKey || state.pcHoverSeatFid)) {
      applyConstituencyHighlight();
    }
  }

  function highlightMapFeatureByFid(targetFid) {
    if (!activeLayer) return;
    const mode = currentGeoMode();
    activeLayer.eachLayer((l) => {
      if (l.feature && featureId(mode, l.feature) === targetFid) {
        l.setStyle({ weight: 2.8, color: '#99f6e4' });
      } else {
        activeLayer.resetStyle(l);
      }
    });
  }

  function applyConstituencyHighlight() {
    const gMode = currentGeoMode();
    if (!activeLayer || (gMode !== 'constituencies' && gMode !== 'assembly') || state.pinnedSelection) return;
    const seatFid = state.pcHoverSeatFid;
    const partyKey = !seatFid ? (state.pcHoverPartyKey || state.pcPinnedPartyKey) : '';
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const hiStroke = isLight ? '#0F172A' : '#F8FAFC';

    if (!seatFid && !partyKey) {
      activeLayer.eachLayer((l) => {
        activeLayer.resetStyle(l);
      });
      return;
    }

    const partyMap = state._pcSeatPartyByFid || {};
    activeLayer.eachLayer((l) => {
      if (!l.feature) return;
      activeLayer.resetStyle(l);
      const fid = featureId(gMode, l.feature);
      const baseOp = Number((l.options && l.options.fillOpacity) != null ? l.options.fillOpacity : 0.92);
      if (seatFid) {
        if (fid === seatFid) {
          l.setStyle({ weight: 2.8, color: hiStroke, fillOpacity: Math.min(1, baseOp + 0.08) });
          if (l.bringToFront) l.bringToFront();
        } else {
          l.setStyle({ fillOpacity: 0.2 });
        }
      } else if (partyKey) {
        if (partyMap[fid] === partyKey) {
          l.setStyle({ weight: 1.85, color: hiStroke, fillOpacity: Math.min(1, baseOp + 0.06) });
          if (l.bringToFront) l.bringToFront();
        } else {
          l.setStyle({ weight: 0.35, fillOpacity: 0.16 });
        }
      }
    });
  }

  function featureGeoArea(feature) {
    if (!feature || !feature.geometry) return 0;
    const g = feature.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : (g.coordinates || []);
    let total = 0;
    polys.forEach((poly) => {
      if (poly && poly[0] && poly[0].length) {
        total += ringAreaAndCentroid(poly[0]).area;
      }
    });
    return total;
  }

  function clearPinnedSelection() {
    if (!state.pinnedSelection) return;
    state.pinnedSelection = null;
    state.pcHoverSeatFid = '';
    state.pcHoverPartyKey = '';
    refreshLayerOutlines();
    if (state.detailsOpen) renderDetailsDropdown();
  }

  async function ensureGlobalCategoryColorsLoaded(force = false) {
    if (!force && state.globalCategoryColorsLoaded) return state.globalCategoryColors;
    try {
      const resp = await fetch('/api/category-colors');
      if (resp.ok) {
        const data = await resp.json();
        state.globalCategoryColors = data.colors || {};
      }
    } catch {
      // keep existing
    }
    state.globalCategoryColorsLoaded = true;
    return state.globalCategoryColors;
  }

  async function saveGlobalCategoryColor(label, hex) {
    const nKey = normalizeCategoryKey(label);
    if (!nKey) return;
    if (hex) state.globalCategoryColors[nKey] = hex.toUpperCase();
    else delete state.globalCategoryColors[nKey];
    try {
      await fetch('/api/category-colors', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(hex ? { updates: { [nKey]: hex } } : { remove: [nKey] })
      });
    } catch {
      // keep responsive
    }
  }

  // ---------- Map Rendering ----------
  async function loadAndRenderCurrentView(fitView = true, preferredName = '') {
    if (state.view === 'database') return;
    const seq = ++state.seriesLoadSeq;
    showLoading(true, 'Loading boundaries...');
    try {
      const mode = currentGeoMode();
      await Promise.all([
        ensureScriptData('states'),
        ensureScriptData('neighbors'),
        state.view === 'constituencies'
          ? ensureScriptData('constituencies')
          : (state.view === 'assembly'
              ? (state.assemblyState ? ensureAssemblyStateData(state.assemblyState) : ensureScriptData('assembly_india'))
              : ensureScriptData('districts')),
        state.view === 'constituencies' ? ensureScriptData('constituencies_pre2008') : Promise.resolve(null),
        mode === 'geo' ? ensurePhysicalLayerData() : Promise.resolve(null),
        mode === 'geo' ? Promise.resolve(null) : ensureGlobalCategoryColorsLoaded(),
        mode === 'geo' ? Promise.resolve([]) : ensureModeIndicatorsLoaded(mode),
        mode === 'districts' ? ensureModeIndicatorsLoaded('states') : Promise.resolve(null),
        mode === 'geo' ? Promise.resolve(null) : ensureHistoricalContextLoaded(mode),
        mode === 'constituencies'
          ? ensureConstituencyHoverBundle(isPre2008ConstituenciesActive() ? 'pre2008' : 'modern')
          : (mode === 'assembly' ? ensureAssemblyHoverBundle(state.assemblyState || '__india__') : Promise.resolve(null))
      ]);
      if (seq !== state.seriesLoadSeq) return;

      const activeDs = mode === 'geo' ? null : resolveFallbackIndicator(mode, preferredName);
      if (activeDs) {
        await ensureActiveValuesLoaded(activeDs);
        if (seq !== state.seriesLoadSeq) return;
      }
      if (mode === 'constituencies') {
        await ensureConstituencyHoverBundle(isPre2008ConstituenciesActive() ? 'pre2008' : 'modern');
        if (seq !== state.seriesLoadSeq) return;
      } else if (mode === 'assembly') {
        await ensureAssemblyHoverBundle(state.assemblyState || '__india__');
        if (seq !== state.seriesLoadSeq) return;
      }
      persistActiveMetrics();

      if (!neighborsLayer || !indiaMaskLayer) {
        renderNeighborsAndMask();
      }
      populateStateFilter();
      populateRegionFilter();
      renderActiveMapLayer(fitView);
    } catch (err) {
      console.error(err);
    } finally {
      if (seq === state.seriesLoadSeq) {
        showLoading(false);
      }
    }
  }

  async function ensurePhysicalLayerData() {
    await Promise.all([
      ensureScriptData('districts'),
      ensureScriptData('layer_relief_meta'),
      ensureScriptData('layer_mountains'),
      ensureScriptData('layer_peaks'),
      ensureScriptData('layer_rivers'),
      ensureScriptData('layer_deserts'),
      ensureScriptData('layer_highways'),
      ensureScriptData('layer_national_parks'),
      ensureScriptData('layer_capitals')
    ]);
  }

  function physicalKindBadgeInfo(kind, props) {
    const p = props || {};
    if (kind === 'river') return { cls: 'hc-layer-river', label: 'Major River' };
    if (kind === 'mountain') return { cls: 'hc-layer-mountain', label: 'Mountain Range' };
    if (kind === 'peak') return { cls: 'hc-layer-peak', label: 'Mountain Peak' };
    if (kind === 'desert') return { cls: 'hc-layer-desert', label: p.desert_type || 'Desert' };
    if (kind === 'highway') return { cls: 'hc-layer-highway', label: p.category || 'Major Highway' };
    if (kind === 'national_park') return { cls: 'hc-layer-park', label: 'National Park' };
    return { cls: 'hc-layer-capital', label: p.capital_type || 'Capital' };
  }

  function renderPhysicalHoverHtml(kind, props) {
    const p = props || {};
    const badge = physicalKindBadgeInfo(kind, p);
    if (kind === 'river') {
      return `
        <span class="hc-layer-badge ${badge.cls}">${escapeHtml(badge.label)}</span>
        <div class="hc-top"><span class="hc-name">${escapeHtml(p.name || '')}</span></div>
        <div class="hc-ind">${escapeHtml(p.system || '')}</div>
        <div class="hc-layer-facts">
          ${p.length_km ? `<div><strong>Length:</strong> ${formatCleanNumber(p.length_km, 0)} km</div>` : ''}
          ${p.origin ? `<div><strong>Origin:</strong> ${escapeHtml(p.origin)}</div>` : ''}
          ${p.mouth ? `<div><strong>Drains into:</strong> ${escapeHtml(p.mouth)}</div>` : ''}
          ${p.major_cities ? `<div><strong>Major Cities:</strong> ${escapeHtml(p.major_cities)}</div>` : ''}
        </div>`;
    }
    if (kind === 'mountain') {
      return `
        <span class="hc-layer-badge ${badge.cls}">${escapeHtml(badge.label)}</span>
        <div class="hc-top"><span class="hc-name">${escapeHtml(p.name || '')}</span></div>
        <div class="hc-ind">${escapeHtml(p.region || '')}</div>
        <div class="hc-layer-facts">
          ${p.highest_peak ? `<div><strong>Highest Peak:</strong> ${escapeHtml(String(p.highest_peak).replace(/\s*\([^)]*\)/, ''))}</div>` : ''}
          ${p.elevation_m ? `<div><strong>Max Elevation:</strong> ${formatCleanNumber(p.elevation_m, 0)} m</div>` : ''}
          ${p.length_km ? `<div><strong>Length:</strong> ~${formatCleanNumber(p.length_km, 0)} km</div>` : ''}
          ${p.major_cities ? `<div><strong>Key Hubs:</strong> ${escapeHtml(p.major_cities)}</div>` : ''}
        </div>`;
    }
    if (kind === 'peak') {
      return `
        <span class="hc-layer-badge ${badge.cls}">${escapeHtml(badge.label)}</span>
        <div class="hc-top"><span class="hc-name">${escapeHtml(p.name || '')}</span></div>
        <div class="hc-ind">${escapeHtml(p.range_name || '')}</div>
        <div class="hc-layer-facts">
          ${p.elevation_m ? `<div><strong>Elevation:</strong> ${formatCleanNumber(p.elevation_m, 0)} m</div>` : ''}
          ${p.states ? `<div><strong>Location:</strong> ${escapeHtml(p.states)}</div>` : ''}
          ${p.major_cities ? `<div><strong>Nearby Hubs:</strong> ${escapeHtml(p.major_cities)}</div>` : ''}
        </div>`;
    }
    if (kind === 'desert') {
      return `
        <span class="hc-layer-badge ${badge.cls}">${escapeHtml(badge.label)}</span>
        <div class="hc-top"><span class="hc-name">${escapeHtml(p.name || '')}</span></div>
        <div class="hc-ind">${escapeHtml(p.states || '')}</div>
        <div class="hc-layer-facts">
          ${p.area_km2 ? `<div><strong>Area:</strong> ~${formatCleanNumber(p.area_km2, 0)} km²</div>` : ''}
          ${p.major_cities ? `<div><strong>Major Cities:</strong> ${escapeHtml(p.major_cities)}</div>` : ''}
          ${p.fact ? `<div>${escapeHtml(p.fact)}</div>` : ''}
        </div>`;
    }
    if (kind === 'highway') {
      return `
        <span class="hc-layer-badge ${badge.cls}">${escapeHtml(badge.label)}</span>
        <div class="hc-top"><span class="hc-name">${escapeHtml(p.name || '')}</span></div>
        <div class="hc-ind">${escapeHtml(p.route_code || '')}</div>
        <div class="hc-layer-facts">
          ${p.length_km ? `<div><strong>Length:</strong> ${formatCleanNumber(p.length_km, 0)} km</div>` : ''}
          ${p.major_cities ? `<div><strong>Major Cities:</strong> ${escapeHtml(p.major_cities)}</div>` : ''}
          ${p.states ? `<div><strong>States/UTs:</strong> ${escapeHtml(p.states)}</div>` : ''}
        </div>`;
    }
    if (kind === 'national_park') {
      return `
        <span class="hc-layer-badge ${badge.cls}">${escapeHtml(badge.label)}</span>
        <div class="hc-top"><span class="hc-name">${escapeHtml(p.name || '')}</span></div>
        <div class="hc-ind">${escapeHtml(p.state || '')}${p.est_year ? ` · Est. ${p.est_year}` : ''}</div>
        <div class="hc-layer-facts">
          ${p.area_km2 ? `<div><strong>Area:</strong> ${formatCleanNumber(p.area_km2, 0)} km²</div>` : ''}
          ${p.highlight ? `<div><strong>Known for:</strong> ${escapeHtml(p.highlight)}</div>` : ''}
          ${p.major_cities ? `<div><strong>Nearest Hubs:</strong> ${escapeHtml(p.major_cities)}</div>` : ''}
        </div>`;
    }
    return `
      <span class="hc-layer-badge ${badge.cls}">${escapeHtml(badge.label)}</span>
      <div class="hc-top"><span class="hc-name">${escapeHtml(p.name || '')}</span></div>
      <div class="hc-ind">${escapeHtml(p.entity || '')}</div>`;
  }

  function restoreAllPhysStyles(exceptGid = null) {
    const reg = state._physHighlightMap || {};
    Object.keys(reg).forEach((gid) => {
      if (gid === exceptGid) return;
      (reg[gid] || []).forEach((item) => {
        if (item.layer && item.layer.setStyle && item.baseStyle) {
          item.layer.setStyle(item.baseStyle);
        }
      });
    });
  }

  function applyPhysGroupStyle(gid, isHot) {
    const items = (state._physHighlightMap || {})[gid] || [];
    items.forEach((item) => {
      if (item.layer && item.layer.setStyle) {
        item.layer.setStyle(isHot ? item.hoverStyle : item.baseStyle);
      }
    });
  }

  function syncPhysFocusVisuals() {
    const active = state.hoveredPhysical || state.pinnedPhysical;
    const activeGid = active ? active.groupId : null;
    restoreAllPhysStyles(activeGid);
    if (activeGid) {
      applyPhysGroupStyle(activeGid, true);
      setPhysicalDimming(activeGid);
    } else {
      setPhysicalDimming(null);
    }
  }

  function showPhysicalHoverCard(kind, props, clientX, clientY) {
    if (state.hoverLeaveTimer) {
      clearTimeout(state.hoverLeaveTimer);
      state.hoverLeaveTimer = null;
    }
    if (state.hoverTimer) {
      clearTimeout(state.hoverTimer);
      state.hoverTimer = null;
    }
    if (state.hoverRenderTimer) {
      clearTimeout(state.hoverRenderTimer);
      state.hoverRenderTimer = null;
    }
    const card = $('map-hover-card');
    if (!card) return;
    card.classList.remove('hc-pc-card');
    card.innerHTML = renderPhysicalHoverHtml(kind, props);
    card.classList.remove('hidden');
    card.setAttribute('aria-hidden', 'false');
    state._hoverCardSize = {
      w: card.offsetWidth || 268,
      h: card.offsetHeight || 145
    };
    positionHoverCard(clientX, clientY);
    requestAnimationFrame(() => card.classList.add('visible'));
  }

  function clearActivePhysicalHover() {
    if (state._physLeaveTimer) {
      clearTimeout(state._physLeaveTimer);
      state._physLeaveTimer = null;
    }
    const hadHover = Boolean(state.hoveredPhysical);
    state.hoveredPhysical = null;
    syncPhysFocusVisuals();
    hideHoverCard(true);
    if (map && map.getContainer()) {
      map.getContainer().classList.remove('map-has-hover');
    }
    if (hadHover && state.detailsOpen && !state.pinnedPhysical && state.view === 'geo') {
      renderDetailsDropdown();
    }
  }

  function clearPhysicalLayerArtifacts() {
    state.hoveredPhysical = null;
    state._physHighlightMap = {};
    clearActivePhysicalHover();
    if (physicalLayersGroup) physicalLayersGroup.clearLayers();
    if (mountainReliefOverlay && map) {
      map.removeLayer(mountainReliefOverlay);
      mountainReliefOverlay = null;
    }
    if (districtBgLayer && map) {
      map.removeLayer(districtBgLayer);
      districtBgLayer = null;
    }
    if (physicalStateBorderLayer && map) {
      map.removeLayer(physicalStateBorderLayer);
      physicalStateBorderLayer = null;
    }
  }

  function buildDeterministicRidgeSpurs(coords, seedBase, amplitude = 0.14) {
    // Deterministic subtle topographic contour spurs (no dashed roads, no randomness)
    const lines = [];
    if (!Array.isArray(coords) || coords.length < 3) return lines;
    for (let i = 1; i < coords.length - 1; i += 2) {
      const pPrev = coords[i - 1];
      const pCur = coords[i];
      const pNext = coords[i + 1];
      const tx = pNext[0] - pPrev[0];
      const ty = pNext[1] - pPrev[1];
      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len;
      const ny = tx / len;
      const side = ((i + seedBase) % 4 < 2) ? 1 : -1;
      const mag = amplitude * (0.55 + 0.45 * Math.abs(Math.sin(i * 1.7 + seedBase)));
      lines.push([
        [pCur[1], pCur[0]],
        [pCur[1] + ny * mag * side + (ty / len) * mag * 0.35, pCur[0] + nx * mag * side + (tx / len) * mag * 0.35]
      ]);
    }
    return lines;
  }

  function setPhysicalDimming(activeGroupId) {
    if (!physicalLayersGroup) return;
    physicalLayersGroup.eachLayer((lyr) => {
      const gid = lyr._physGroupId || (lyr.options && lyr.options._physGroupId);
      const applyOpacity = (targetLyr) => {
        const el = targetLyr.getElement ? targetLyr.getElement() : null;
        if (!el) return;
        el.style.transition = 'opacity 220ms ease';
        if (!activeGroupId) {
          el.style.opacity = '';
        } else {
          const match = (targetLyr._physGroupId || (targetLyr.options && targetLyr.options._physGroupId)) === activeGroupId;
          el.style.opacity = match ? '1' : '0.28';
        }
      };
      if (lyr.eachLayer) {
        lyr.eachLayer((sub) => applyOpacity(sub));
      } else {
        applyOpacity(lyr);
      }
    });
  }

  function renderPhysicalLayers() {
    if (!map || !physicalLayersGroup) return;
    physicalLayersGroup.clearLayers();
    if (mountainReliefOverlay && map) {
      map.removeLayer(mountainReliefOverlay);
      mountainReliefOverlay = null;
    }

    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const zoom = map.getZoom();
    const isRegional = zoom >= 4.85;
    const isLocal = zoom >= 5.85;
    state._lastGeoZoomTier = isLocal ? 'local' : (isRegional ? 'regional' : 'national');

    if (allData.districts && !districtBgLayer) {
      districtBgLayer = L.geoJSON(allData.districts, {
        pane: 'districtBgPane',
        interactive: false,
        style: {
          fill: false,
          stroke: true,
          color: isLight ? 'rgba(30, 41, 59, 0.045)' : 'rgba(148, 179, 210, 0.042)',
          weight: 0.3,
          opacity: 1
        }
      }).addTo(map);
    }

    if (allData.states && !physicalStateBorderLayer) {
      physicalStateBorderLayer = L.geoJSON(allData.states, {
        pane: 'physicalStateBorderPane',
        interactive: false,
        style: {
          fill: false,
          stroke: true,
          color: isLight ? 'rgba(15, 23, 42, 0.30)' : 'rgba(226, 232, 240, 0.34)',
          weight: 0.95,
          opacity: 1
        }
      }).addTo(map);
    }

    state._physHighlightMap = {};
    const registerPhysVisual = (gid, lyr, baseStyle, hoverStyle) => {
      if (!state._physHighlightMap[gid]) state._physHighlightMap[gid] = [];
      state._physHighlightMap[gid].push({ layer: lyr, baseStyle, hoverStyle });
    };

    const bindPhysicalHover = (layer, groupId, kind, props) => {
      layer._physGroupId = groupId;
      layer.on('mouseover', (ev) => {
        if (state._physLeaveTimer) {
          clearTimeout(state._physLeaveTimer);
          state._physLeaveTimer = null;
        }
        const prevGid = state.hoveredPhysical ? state.hoveredPhysical.groupId : null;
        state.hoveredPhysical = { kind, props, groupId };
        syncPhysFocusVisuals();
        const orig = ev && ev.originalEvent;
        if (orig) showPhysicalHoverCard(kind, props, orig.clientX, orig.clientY);
        if (map && map.getContainer()) map.getContainer().classList.add('map-has-hover');
        if (prevGid !== groupId && state.detailsOpen && !state.pinnedPhysical) {
          renderDetailsDropdown();
        }
      });
      layer.on('mousemove', (ev) => {
        if (state._physLeaveTimer) {
          clearTimeout(state._physLeaveTimer);
          state._physLeaveTimer = null;
        }
        const orig = ev && ev.originalEvent;
        if (orig) positionHoverCard(orig.clientX, orig.clientY);
      });
      layer.on('mouseout', () => {
        if (state._physLeaveTimer) clearTimeout(state._physLeaveTimer);
        state._physLeaveTimer = setTimeout(() => {
          state._physLeaveTimer = null;
          clearActivePhysicalHover();
        }, 42);
      });
      layer.on('click', (ev) => {
        if (ev && ev.originalEvent && L.DomEvent) L.DomEvent.stopPropagation(ev);
        state.pinnedPhysical = { kind, props, groupId };
        state.detailsOpen = true;
        state.detailsTab = 'records';
        syncPhysFocusVisuals();
        renderDetailsDropdown();
      });
    };

    // 1. Mountain Ranges: Real DEM NW-lit Hillshade + Thin Yellow Route Trace + Spurs
    if (state.physicalLayers.mountains) {
      const rMeta = allData.layer_relief_meta;
      if (rMeta && rMeta.bounds) {
        const imgUrl = (isLight ? rMeta.light : rMeta.dark) + '?v=3';
        mountainReliefOverlay = L.imageOverlay(imgUrl, rMeta.bounds, {
          pane: 'mountainReliefPane',
          opacity: isLight ? 0.90 : 0.94,
          interactive: false
        }).addTo(map);
      }

      if (allData.layer_mountains) {
        const mtnRouteCol = isLight ? '#CA8A04' : '#FACC15';
        const mtnRouteHi = isLight ? '#92400E' : '#FEF08A';
        const spurBaseCol = isLight ? 'rgba(146, 84, 48, 0.24)' : 'rgba(250, 204, 21, 0.22)';

        (allData.layer_mountains.features || []).forEach((feat, fIdx) => {
          const p = feat.properties || {};
          if (p.kind === 'peak') return;
          if ((p.tier || 2) > 1 && !isRegional) return;
          const gid = p.id || `mtn_${fIdx}`;
          const g = feat.geometry;
          const lines = g.type === 'LineString' ? [g.coordinates] : (g.coordinates || []);
          const routeW = isLocal ? 1.55 : (isRegional ? 1.3 : 1.12);
          const routeBase = {
            color: mtnRouteCol,
            weight: routeW,
            opacity: isLight ? 0.85 : 0.78,
            lineCap: 'round',
            lineJoin: 'round',
            fill: false
          };
          const routeHover = {
            color: mtnRouteHi,
            weight: routeW + 1.4,
            opacity: 1,
            lineCap: 'round',
            lineJoin: 'round',
            fill: false
          };

          // Thin clear yellow route line showing exact course of the mountain range
          const visibleCrest = L.geoJSON(feat, {
            renderer: physicalLayerRenderer,
            pane: 'physicalLayerPane',
            interactive: false,
            style: routeBase
          });
          visibleCrest.eachLayer((sl) => {
            sl._physGroupId = gid;
            registerPhysVisual(gid, sl, routeBase, routeHover);
          });
          physicalLayersGroup.addLayer(visibleCrest);

          if (isRegional) {
            const spurs = [];
            lines.forEach((ln, lIdx) => {
              buildDeterministicRidgeSpurs(ln, fIdx * 7 + lIdx, isLocal ? 0.22 : 0.14).forEach((s) => spurs.push(s));
            });
            if (spurs.length) {
              const spurLayer = L.polyline(spurs, {
                renderer: physicalLayerRenderer,
                pane: 'physicalLayerPane',
                interactive: false,
                color: spurBaseCol,
                weight: 0.7,
                opacity: isLocal ? 0.48 : 0.30,
                lineCap: 'round'
              });
              spurLayer._physGroupId = gid;
              physicalLayersGroup.addLayer(spurLayer);
            }
          }

          // Wide 24px transparent hit target for effortless hovering anywhere along the range
          const hitLyr = L.geoJSON(feat, {
            renderer: physicalLayerRenderer,
            pane: 'physicalLayerPane',
            style: {
              color: mtnRouteHi,
              weight: 24,
              opacity: 0.001,
              lineCap: 'round',
              lineJoin: 'round',
              fill: false
            },
            onEachFeature: (f2, lyr) => bindPhysicalHover(lyr, gid, 'mountain', p)
          });
          physicalLayersGroup.addLayer(hitLyr);
        });
      }
    }

    // 1b. Dedicated Peaks Layer (Major summits across all mountain ranges)
    if (state.physicalLayers.peaks && allData.layer_peaks) {
      (allData.layer_peaks.features || []).forEach((feat, fIdx) => {
        const p = feat.properties || {};
        const t = p.tier || 2;
        if (t > 1 && !isRegional) return;
        if (t > 2 && !isLocal) return;
        const c = feat.geometry && feat.geometry.coordinates;
        if (!c) return;
        const gid = p.id || `peak_${fIdx}`;
        const ringBase = {
          radius: 9,
          fillColor: '#FDE047',
          fillOpacity: 0.001,
          stroke: false,
          renderer: physicalLayerRenderer,
          pane: 'physicalLayerPane'
        };
        const ringHover = {
          radius: 9,
          fillColor: '#FDE047',
          fillOpacity: 0.24,
          stroke: true,
          color: isLight ? '#475569' : '#F8FAFC',
          weight: 1.3
        };
        const pkHit = L.circleMarker([c[1], c[0]], ringBase);
        registerPhysVisual(gid, pkHit, ringBase, ringHover);
        bindPhysicalHover(pkHit, gid, 'peak', p);
        physicalLayersGroup.addLayer(pkHit);

        const pkMarker = L.marker([c[1], c[0]], {
          pane: 'physicalLayerPane',
          interactive: false,
          icon: L.divIcon({
            className: 'geo-peak-icon-wrap',
            html: `<svg width="11" height="11" viewBox="0 0 12 12" style="display:block;transform:translate(-5.5px,-6.5px);overflow:visible">
              <polygon points="6,1.2 10.6,10 1.4,10" fill="${isLight ? '#334155' : '#E2E8F0'}" stroke="${isLight ? '#F8FAFC' : '#08141F'}" stroke-width="1.2" stroke-linejoin="round"/>
            </svg>`,
            iconSize: [0, 0],
            iconAnchor: [0, 0]
          })
        });
        pkMarker._physGroupId = gid;
        physicalLayersGroup.addLayer(pkMarker);
      });
    }

    // 1c. Dedicated Deserts Layer (Hot Thar sand desert, Seasonal Rann salt marsh, Ladakh & Spiti cold deserts)
    if (state.physicalLayers.deserts && allData.layer_deserts) {
      (allData.layer_deserts.features || []).forEach((feat, dIdx) => {
        const p = feat.properties || {};
        const gid = p.id || `desert_${dIdx}`;
        const isSalt = /Salt/i.test(p.desert_type || '');
        const isCold = /Cold|Alpine/i.test(p.desert_type || '');
        const fillCol = isSalt
          ? (isLight ? '#CBD5E1' : '#94A3B8')
          : (isCold ? (isLight ? '#B8A898' : '#78716C') : (isLight ? '#D97706' : '#F59E0B'));
        const strokeCol = isSalt
          ? (isLight ? 'rgba(100,116,139,0.65)' : 'rgba(226,232,240,0.5)')
          : (isCold ? (isLight ? 'rgba(87,83,78,0.6)' : 'rgba(168,162,158,0.5)') : (isLight ? 'rgba(180,83,9,0.68)' : 'rgba(251,191,36,0.55)'));
        const baseStyle = {
          fillColor: fillCol,
          fillOpacity: isLight ? 0.16 : 0.14,
          color: strokeCol,
          weight: 1.0,
          dashArray: '3,3',
          opacity: 0.85,
          lineJoin: 'round'
        };
        const hoverStyle = {
          fillColor: fillCol,
          fillOpacity: isLight ? 0.30 : 0.28,
          color: strokeCol,
          weight: 1.9,
          dashArray: '3,3',
          opacity: 1
        };
        const dLyr = L.geoJSON(feat, {
          renderer: physicalLayerRenderer,
          pane: 'physicalLayerPane',
          style: baseStyle,
          onEachFeature: (f2, lyr) => {
            registerPhysVisual(gid, lyr, baseStyle, hoverStyle);
            bindPhysicalHover(lyr, gid, 'desert', p);
          }
        });
        physicalLayersGroup.addLayer(dLyr);
      });
    }

    // 2. Major Rivers: Smooth variable-width channels + wide 18px transparent hover corridors
    if (state.physicalLayers.rivers && allData.layer_rivers) {
      const coreColor = isLight ? '#0B74AC' : '#58B9EB';
      const edgeColor = isLight ? 'rgba(7, 89, 133, 0.24)' : 'rgba(14, 116, 144, 0.34)';
      const hiColor = isLight ? '#0369A1' : '#BAE6FD';

      const visibleRivers = (allData.layer_rivers.features || []).filter((f) => {
        const t = (f.properties && f.properties.tier) || 2;
        if (t <= 2) return true;
        return isRegional; // Reveal tier 3 tributaries at regional/local zoom
      });

      visibleRivers.forEach((feat, rIdx) => {
        const p = feat.properties || {};
        const t = p.tier || 2;
        const gid = p.id || `riv_${rIdx}`;
        const coreW = (t === 1 ? 2.6 : (t === 2 ? 1.55 : 1.0)) * (isLocal ? 1.18 : 1.0);
        const coreOp = t === 1 ? 0.94 : (t === 2 ? 0.84 : 0.76);
        const baseRiv = {
          color: coreColor,
          weight: coreW,
          opacity: coreOp,
          lineCap: 'round',
          lineJoin: 'round',
          fill: false
        };
        const hoverRiv = {
          color: hiColor,
          weight: coreW + 1.8,
          opacity: 1,
          lineCap: 'round',
          lineJoin: 'round',
          fill: false
        };

        const edgeLyr = L.geoJSON(feat, {
          renderer: physicalLayerRenderer,
          pane: 'physicalLayerPane',
          interactive: false,
          style: {
            color: edgeColor,
            weight: coreW + 1.8,
            opacity: 1,
            lineCap: 'round',
            lineJoin: 'round',
            fill: false
          }
        });
        edgeLyr.eachLayer((sl) => { sl._physGroupId = gid; });
        physicalLayersGroup.addLayer(edgeLyr);

        const mainLyr = L.geoJSON(feat, {
          renderer: physicalLayerRenderer,
          pane: 'physicalLayerPane',
          interactive: false,
          style: baseRiv
        });
        mainLyr.eachLayer((sl) => {
          sl._physGroupId = gid;
          registerPhysVisual(gid, sl, baseRiv, hoverRiv);
        });
        physicalLayersGroup.addLayer(mainLyr);

        const hitRiv = L.geoJSON(feat, {
          renderer: physicalLayerRenderer,
          pane: 'physicalLayerPane',
          style: {
            color: hiColor,
            weight: 18,
            opacity: 0.001,
            lineCap: 'round',
            lineJoin: 'round',
            fill: false
          },
          onEachFeature: (f2, lyr) => bindPhysicalHover(lyr, gid, 'river', p)
        });
        physicalLayersGroup.addLayer(hitRiv);
      });
    }

    // 3. National Parks (25 Real OSM Boundary Polygons + minimal vector botanical tree markers)
    if (state.physicalLayers.national_parks && allData.layer_national_parks) {
      const parkFill = isLight ? '#166534' : '#2E8B57';
      const parkStroke = isLight ? 'rgba(22, 101, 52, 0.72)' : 'rgba(116, 206, 148, 0.65)';
      const treeColor = isLight ? '#14532D' : '#86EFAC';

      (allData.layer_national_parks.features || []).forEach((feat, pIdx) => {
        const p = feat.properties || {};
        const gid = p.id || `np_${pIdx}`;
        const hasPoly = feat.geometry && (feat.geometry.type === 'Polygon' || feat.geometry.type === 'MultiPolygon');

        if (hasPoly) {
          const baseStyle = {
            fillColor: parkFill,
            fillOpacity: isRegional ? 0.28 : 0.24,
            color: parkStroke,
            weight: isRegional ? 1.25 : 0.95,
            opacity: 0.9,
            lineJoin: 'round'
          };
          const hoverStyle = {
            fillColor: parkFill,
            fillOpacity: 0.44,
            color: isLight ? '#14532D' : '#A7F3D0',
            weight: 1.9,
            opacity: 1
          };
          const polyLyr = L.geoJSON(feat, {
            renderer: physicalLayerRenderer,
            pane: 'physicalLayerPane',
            style: baseStyle,
            onEachFeature: (f2, lyr) => {
              registerPhysVisual(gid, lyr, baseStyle, hoverStyle);
              bindPhysicalHover(lyr, gid, 'national_park', p);
            }
          });
          physicalLayersGroup.addLayer(polyLyr);
        }

        const clat = p.center_lat != null ? p.center_lat : (feat.geometry && feat.geometry.type === 'Point' ? feat.geometry.coordinates[1] : null);
        const clng = p.center_lng != null ? p.center_lng : (feat.geometry && feat.geometry.type === 'Point' ? feat.geometry.coordinates[0] : null);
        if (clat != null && clng != null) {
          const hitCircle = L.circleMarker([clat, clng], {
            radius: 10,
            fillOpacity: 0.001,
            stroke: false,
            renderer: physicalLayerRenderer,
            pane: 'physicalLayerPane'
          });
          bindPhysicalHover(hitCircle, gid, 'national_park', p);
          physicalLayersGroup.addLayer(hitCircle);

          const sz = isRegional ? 14 : 11;
          const treeIcon = L.marker([clat, clng], {
            pane: 'physicalLayerPane',
            interactive: false,
            icon: L.divIcon({
              className: 'geo-park-tree-icon',
              html: `<svg width="${sz}" height="${sz}" viewBox="0 0 16 16" style="display:block;transform:translate(-${sz / 2}px,-${sz / 2}px);filter:drop-shadow(0 1px 2px rgba(0,0,0,0.45))">
                <path d="M8 1.8L4.3 7.2h2L3.5 11.4h9L9.7 7.2h2L8 1.8z" fill="${parkFill}" stroke="${treeColor}" stroke-width="1.2" stroke-linejoin="round"/>
                <line x1="8" y1="11.4" x2="8" y2="14.2" stroke="${treeColor}" stroke-width="1.3" stroke-linecap="round"/>
              </svg>`,
              iconSize: [0, 0],
              iconAnchor: [0, 0]
            })
          });
          treeIcon._physGroupId = gid;
          physicalLayersGroup.addLayer(treeIcon);

          if (isLocal && (p.area_km2 || 0) >= 400) {
            [[-0.08, 0.09], [0.09, -0.07]].forEach(([dlat, dlng]) => {
              const subTree = L.marker([clat + dlat, clng + dlng], {
                pane: 'physicalLayerPane',
                interactive: false,
                icon: L.divIcon({
                  className: 'geo-park-tree-icon',
                  html: `<svg width="9" height="9" viewBox="0 0 16 16" style="display:block;opacity:0.65;transform:translate(-4.5px,-4.5px)">
                    <path d="M8 2L4.5 7.5h2L3.8 11.5h8.4L9.5 7.5h2L8 2z" fill="${treeColor}"/>
                  </svg>`,
                  iconSize: [0, 0],
                  iconAnchor: [0, 0]
                })
              });
              subTree._physGroupId = gid;
              physicalLayersGroup.addLayer(subTree);
            });
          }
        }
      });
    }

    // 3b. Selective Flagship Highways (Golden Quadrilateral, Sagarmala, NS/EW Corridors, Key Alpine/Coastal Highways)
    if (state.physicalLayers.highways && allData.layer_highways) {
      const hwPalette = {
        gq:         isLight ? '#D97706' : '#F59E0B',
        sagarmala:  isLight ? '#0D9488' : '#2DD4BF',
        expressway: isLight ? '#BE123C' : '#FB7185',
        corridor:   isLight ? '#E11D48' : '#F43F5E',
        himalayan:  isLight ? '#B45309' : '#FB923C',
        regional:   isLight ? '#BE185D' : '#F472B6'
      };
      (allData.layer_highways.features || []).forEach((feat, hIdx) => {
        const p = feat.properties || {};
        if ((p.tier || 2) > 1 && !isRegional && p.style_key !== 'expressway' && p.style_key !== 'himalayan' && p.style_key !== 'regional') {
          // Keep all 9 selective corridors crisp; tier-1 are prominent, others slightly thinner
        }
        const gid = p.id || `hwy_${hIdx}`;
        const sk = p.style_key || 'corridor';
        const col = hwPalette[sk] || hwPalette.corridor;
        const w = (p.tier === 1 ? 1.85 : 1.35) * (isLocal ? 1.15 : 1.0);
        const baseStyle = {
          color: col,
          weight: w,
          opacity: p.tier === 1 ? 0.88 : 0.74,
          dashArray: sk === 'sagarmala' ? '5,4' : null,
          lineCap: 'round',
          lineJoin: 'round',
          fill: false
        };
        const hoverStyle = {
          color: isLight ? '#881337' : '#FECDD3',
          weight: w + 1.8,
          opacity: 1,
          dashArray: sk === 'sagarmala' ? '5,4' : null,
          lineCap: 'round',
          lineJoin: 'round',
          fill: false
        };
        const visHw = L.geoJSON(feat, {
          renderer: physicalLayerRenderer,
          pane: 'physicalLayerPane',
          interactive: false,
          style: baseStyle
        });
        visHw.eachLayer((sl) => {
          sl._physGroupId = gid;
          registerPhysVisual(gid, sl, baseStyle, hoverStyle);
        });
        physicalLayersGroup.addLayer(visHw);

        const hitHw = L.geoJSON(feat, {
          renderer: physicalLayerRenderer,
          pane: 'physicalLayerPane',
          style: {
            color: col,
            weight: 18,
            opacity: 0.001,
            lineCap: 'round',
            lineJoin: 'round',
            fill: false
          },
          onEachFeature: (f2, lyr) => bindPhysicalHover(lyr, gid, 'highway', p)
        });
        physicalLayersGroup.addLayer(hitHw);
      });
    }

    // 4. Capitals: Concentric minimalist markers + 10px transparent hit target for effortless hovering
    if (state.physicalLayers.capitals && allData.layer_capitals) {
      (allData.layer_capitals.features || []).forEach((feat, cIdx) => {
        const c = feat.geometry && feat.geometry.coordinates;
        const p = feat.properties || {};
        if (!c) return;
        const gid = p.id || `cap_${cIdx}`;
        const isNat = p.tier === 1;
        const isUt = /UT Capital/i.test(p.capital_type || '') || p.tier === 3;

        if (isNat) {
          const hitNat = L.circleMarker([c[1], c[0]], {
            radius: 11,
            fillColor: '#FDE047',
            fillOpacity: 0.001,
            stroke: false,
            renderer: physicalLayerRenderer,
            pane: 'physicalLayerPane'
          });
          registerPhysVisual(
            gid,
            hitNat,
            { radius: 11, fillOpacity: 0.001, stroke: false },
            { radius: 12, fillOpacity: 0.25, stroke: true, color: '#FACC15', weight: 1.5 }
          );
          bindPhysicalHover(hitNat, gid, 'capital', p);
          physicalLayersGroup.addLayer(hitNat);

          const natMarker = L.marker([c[1], c[0]], {
            pane: 'physicalLayerPane',
            interactive: false,
            icon: L.divIcon({
              className: 'geo-cap-nat-icon',
              html: `<svg width="16" height="16" viewBox="0 0 18 18" style="display:block;transform:translate(-8px,-8px);filter:drop-shadow(0 1px 2px rgba(0,0,0,0.45))">
                <circle cx="9" cy="9" r="6.8" fill="rgba(234,179,8,0.16)" stroke="#EAB308" stroke-width="1.35"/>
                <polygon points="9,4.2 10.3,7.1 13.4,7.4 11,9.5 11.7,12.5 9,10.9 6.3,12.5 7,9.5 4.6,7.4 7.7,7.1" fill="#FDE047" stroke="${isLight ? '#78350F' : '#0B1622'}" stroke-width="0.7"/>
              </svg>`,
              iconSize: [0, 0],
              iconAnchor: [0, 0]
            })
          });
          natMarker._physGroupId = gid;
          physicalLayersGroup.addLayer(natMarker);
          return;
        }

        const base = isUt
          ? {
              radius: 3.3,
              fillColor: isLight ? '#F8FAFC' : '#0F172A',
              fillOpacity: 0.25,
              color: isLight ? '#334155' : '#E2E8F0',
              weight: 1.5,
              renderer: physicalLayerRenderer,
              pane: 'physicalLayerPane',
              interactive: false
            }
          : {
              radius: 3.8,
              fillColor: isLight ? '#FFFFFF' : '#F8FAFC',
              fillOpacity: 0.96,
              color: isLight ? '#1E293B' : '#0F172A',
              weight: 1.35,
              renderer: physicalLayerRenderer,
              pane: 'physicalLayerPane',
              interactive: false
            };
        const hoverStyle = { ...base, radius: base.radius + 2.4, weight: 2.0 };
        const cm = L.circleMarker([c[1], c[0]], base);
        registerPhysVisual(gid, cm, base, hoverStyle);
        cm._physGroupId = gid;
        physicalLayersGroup.addLayer(cm);

        const capHit = L.circleMarker([c[1], c[0]], {
          radius: 10,
          fillOpacity: 0.001,
          stroke: false,
          renderer: physicalLayerRenderer,
          pane: 'physicalLayerPane'
        });
        bindPhysicalHover(capHit, gid, 'capital', p);
        physicalLayersGroup.addLayer(capHit);
      });
    }

    syncPhysFocusVisuals();
  }

  function renderActiveMapLayer(fitView = true) {
    if (state.view === 'database' || !map) return;

    if (fitView && map) map.invalidateSize();

    bubblesGroup.clearLayers();
    labelsGroup.clearLayers();
    clearPhysicalLayerArtifacts();

    const ctx = getVisibleMapContext();
    const { mode, features, fallbackStateFeature, isAllIndiaAssembly } = ctx;
    if (mode === 'constituencies' && state.pinnedSelection && state.pinnedSelection.mode === 'constituencies') {
      const pinId = featureId('constituencies', state.pinnedSelection.feature);
      const stillPresent = features.some((f) => featureId('constituencies', f) === pinId);
      if (!stillPresent) {
        const pinName = normText(state.pinnedSelection.label);
        const pinState = canonicalStateKey(state.pinnedSelection.parentState);
        const remapped = features.find((f) =>
          normText(featureName('constituencies', f)) === pinName &&
          canonicalStateKey(featureParentState('constituencies', f)) === pinState
        ) || features.find((f) => normText(featureName('constituencies', f)) === pinName);
        if (remapped) {
          state.pinnedSelection = {
            mode: 'constituencies',
            feature: remapped,
            label: featureName('constituencies', remapped),
            parentState: featureParentState('constituencies', remapped)
          };
        } else {
          state.pinnedSelection = null;
        }
      }
    }
    const renderMode = fallbackStateFeature ? 'states' : mode;
    const renderFeatures = fallbackStateFeature ? [fallbackStateFeature] : features;
    const activeDs = mode === 'geo' ? null : resolveFallbackIndicator(mode);
    if (mode === 'constituencies') {
      const curDelim = isPre2008ConstituenciesActive() ? 'pre2008' : 'modern';
      if (!state.constHoverBundles[curDelim]) {
        ensureConstituencyHoverBundle(curDelim).then((loaded) => {
          if (loaded) updateHoverCardIfActive();
        });
      }
    } else if (mode === 'assembly') {
      const curStKey = state.assemblyState ? canonicalStateKey(state.assemblyState) : '__india__';
      if (!state.assemblyHoverBundles[curStKey]) {
        ensureAssemblyHoverBundle(curStKey).then((loaded) => {
          if (loaded) updateHoverCardIfActive();
        });
      }
    }
    const viewCtx = activeDs ? computeViewData(activeDs, features, mode) : null;
    state.activeViewResult = viewCtx;
    const vizPal = syncVisualizationAccent(activeDs, viewCtx ? viewCtx.view : 'value');

    // Disable Bubbles automatically when view isn't continuous numeric; Geo tab runs Physical Atlas
    const isGeoMode = renderMode === 'geo';
    const appCfg = getMapAppearance(mode);
    const bubblesAllowed = !isGeoMode && Boolean(activeDs && viewCtx && (viewCtx.type === 'numeric' || viewCtx.type === 'diverging'));
    const effectiveVizMode = isGeoMode ? 'geo' : ((appCfg.vizMode === 'bubbles' && bubblesAllowed) ? 'bubbles' : 'choropleth');

    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const isNationalDistricts = (renderMode === 'districts' && !state.drilledState && !state.stateFilter) || Boolean(isAllIndiaAssembly);
    const baseBorder = isNationalDistricts
      ? (activeDs
          ? (isLight ? 'rgba(15, 23, 42, 0.24)' : 'rgba(226, 232, 240, 0.20)')
          : (isLight ? 'rgba(15, 23, 42, 0.34)' : 'rgba(148, 179, 210, 0.30)'))
      : (activeDs
          ? (isLight ? 'rgba(15, 23, 42, 0.42)' : 'rgba(226, 232, 240, 0.34)')
          : (isLight ? 'rgba(15, 23, 42, 0.55)' : 'rgba(148, 179, 210, 0.52)'));
    const defaultFill = isLight ? '#b8cadb' : '#182b3d';
    const pinStroke = activeDs ? vizPal.chartColor : (isLight ? '#0f766e' : '#5eead4');

    if (neighborsLayer && !map.hasLayer(neighborsLayer)) {
      neighborsLayer.addTo(map);
    }
    if (indiaMaskLayer && !map.hasLayer(indiaMaskLayer)) {
      indiaMaskLayer.addTo(map);
    }
    if (neighborLabelsGroup && !map.hasLayer(neighborLabelsGroup)) {
      neighborLabelsGroup.addTo(map);
    }

    const styleFn = (feat) => {
      const isSelected = state.pinnedSelection &&
        featureId(renderMode, feat) === featureId(state.pinnedSelection.mode, state.pinnedSelection.feature);
      if (effectiveVizMode === 'geo') {
        return {
          fillColor: isLight ? '#ECE8DF' : '#0D1926',
          fillOpacity: 0.96,
          stroke: isSelected ? true : false,
          color: isSelected ? pinStroke : 'transparent',
          weight: isSelected ? 2.4 : 0
        };
      }
      if (effectiveVizMode === 'bubbles' && activeDs) {
        return {
          fillColor: isLight ? '#e2e8f0' : '#101f2d',
          fillOpacity: 0.72,
          color: isSelected ? pinStroke : baseBorder,
          weight: isSelected ? 2.6 : (isNationalDistricts ? 0.55 : 1)
        };
      }
      return {
        fillColor: activeDs ? colorForFeature(activeDs, viewCtx, renderMode, feat) : defaultFill,
        fillOpacity: activeDs ? 0.92 : 0.85,
        color: isSelected ? pinStroke : baseBorder,
        weight: isSelected ? 2.6 : (renderMode === 'states' ? 1.15 : (isNationalDistricts ? 0.45 : 0.85))
      };
    };

    const layerSig = [
      renderMode,
      effectiveVizMode,
      renderFeatures.length,
      state.drilledState || '',
      state.assemblyState || '',
      state.stateFilter || '',
      state.regionFilter || '',
      renderMode === 'constituencies' ? (isPre2008ConstituenciesActive() ? 'pre' : 'mod') : ''
    ].join('::');

    // Reuse existing layer & smoothly animate canvas/SVG polygon fills over 300ms when switching indicators/periods
    const canReuseLayer = Boolean(activeLayer && state._activeLayerSig === layerSig && !fitView);
    if (canReuseLayer) {
      if (!state._hitIndex || state._hitIndex.mode !== renderMode) {
        const orderedReused = renderFeatures.slice().sort((a, b) => featureGeoArea(b) - featureGeoArea(a));
        state._hitIndex = {
          mode: renderMode,
          items: orderedReused.reverse().map((feat) => ({
            feat,
            fid: featureId(renderMode, feat),
            bbox: getFeatureRawBBox(feat)
          }))
        };
      }
      if (state._layerTweenRaf) {
        cancelAnimationFrame(state._layerTweenRaf);
        state._layerTweenRaf = null;
      }
      activeLayer.options.style = styleFn;
      const toRgb = (col) => {
        const s = String(col || '');
        const m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
        if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
        if (s.startsWith('#')) return hexToRgb(s);
        return null;
      };
      const skipTween = Boolean(state._skipNextLayerTween);
      state._skipNextLayerTween = false;
      const jobs = [];
      activeLayer.eachLayer((lyr) => {
        if (!lyr || !lyr.feature) return;
        const fromRgb = toRgb(lyr.options && lyr.options.fillColor);
        const target = styleFn(lyr.feature);
        const destRgb = toRgb(target.fillColor);
        if (!skipTween && fromRgb && destRgb && (fromRgb[0] !== destRgb[0] || fromRgb[1] !== destRgb[1] || fromRgb[2] !== destRgb[2])) {
          jobs.push({ lyr, fromRgb, destRgb, target });
        } else {
          lyr.setStyle(target);
        }
      });
      if (jobs.length) {
        const startTs = performance.now();
        const dur = 300;
        const stepTween = (now) => {
          const raw = Math.min(1, Math.max(0, (now - startTs) / dur));
          const ease = 1 - Math.pow(1 - raw, 3);
          for (let i = 0; i < jobs.length; i++) {
            const jb = jobs[i];
            if (raw >= 1) {
              jb.lyr.setStyle(jb.target);
            } else {
              const cr = Math.round(jb.fromRgb[0] + (jb.destRgb[0] - jb.fromRgb[0]) * ease);
              const cg = Math.round(jb.fromRgb[1] + (jb.destRgb[1] - jb.fromRgb[1]) * ease);
              const cb = Math.round(jb.fromRgb[2] + (jb.destRgb[2] - jb.fromRgb[2]) * ease);
              jb.lyr.setStyle(Object.assign({}, jb.target, { fillColor: `rgb(${cr},${cg},${cb})` }));
            }
          }
          if (raw < 1) {
            state._layerTweenRaf = requestAnimationFrame(stepTween);
          } else {
            state._layerTweenRaf = null;
          }
        };
        state._layerTweenRaf = requestAnimationFrame(stepTween);
      }
    } else {
      if (state._layerTweenRaf) {
        cancelAnimationFrame(state._layerTweenRaf);
        state._layerTweenRaf = null;
      }
      if (activeLayer) {
        map.removeLayer(activeLayer);
        activeLayer = null;
      }
      clearHoverHighlight();
      clearSelectedOutline();
      if (stateOutlineLayer) {
        map.removeLayer(stateOutlineLayer);
        stateOutlineLayer = null;
      }
      if (stateBackdropLayer) {
        map.removeLayer(stateBackdropLayer);
        stateBackdropLayer = null;
      }
      state._activeLayerSig = layerSig;

      if (isAllIndiaAssembly && allData.states && Array.isArray(allData.states.features)) {
        const nonAcStates = allData.states.features.filter((f) => !getAssemblyMetaItem(featureName('states', f)));
        if (nonAcStates.length) {
          stateBackdropLayer = L.geoJSON(
            { type: 'FeatureCollection', features: nonAcStates },
            {
              interactive: false,
              style: {
                fillColor: isLight ? '#e2e8f0' : '#121f2b',
                fillOpacity: 0.55,
                stroke: true,
                color: isLight ? 'rgba(15,23,42,0.22)' : 'rgba(148,179,210,0.22)',
                weight: 0.75
              }
            }
          ).addTo(map);
        }
      }

      // Draw larger regions first and small enclaves (e.g. Delhi, Chandigarh, Puducherry) last; hit-test tests smallest-first
      const orderedFeatures = renderFeatures.slice().sort((a, b) => featureGeoArea(b) - featureGeoArea(a));
      const geoCollection = { type: 'FeatureCollection', features: orderedFeatures };

      activeLayer = L.geoJSON(geoCollection, {
        interactive: false,
        smoothFactor: renderMode === 'states' ? 1.4 : 1.0,
        style: styleFn
      }).addTo(map);
      if (state._hoverLayerCache) state._hoverLayerCache.clear();
      state._lastOutlineLayerRef = activeLayer;
      state._lastPinnedOutlineFid = (state.pinnedSelection && state.pinnedSelection.feature)
        ? featureId(state.pinnedSelection.mode || renderMode, state.pinnedSelection.feature)
        : '';

      if (renderMode === 'geo') {
        state._hitIndex = null;
      } else {
        const hitItems = orderedFeatures.slice().reverse().map((feat) => ({
          feat,
          fid: featureId(renderMode, feat),
          bbox: getFeatureRawBBox(feat)
        }));
        state._hitIndex = { mode: renderMode, items: hitItems };
      }

      if ((renderMode === 'districts' || renderMode === 'assembly') && allData.states && Array.isArray(allData.states.features)) {
        const targetStateKey = renderMode === 'assembly'
          ? (state.assemblyState ? canonicalStateKey(state.assemblyState) : '')
          : (state.drilledState
              ? canonicalStateKey(state.drilledState)
              : (state.stateFilter ? canonicalStateKey(state.stateFilter) : ''));
        const outlineFeats = targetStateKey
          ? allData.states.features.filter((f) => canonicalStateKey(featureName('states', f)) === targetStateKey)
          : allData.states.features;
        if (outlineFeats.length) {
          stateOutlineLayer = L.geoJSON(
            { type: 'FeatureCollection', features: outlineFeats },
            {
              interactive: false,
              style: {
                fill: false,
                stroke: true,
                color: isLight ? 'rgba(15, 23, 42, 0.56)' : 'rgba(226, 232, 240, 0.46)',
                weight: isNationalDistricts ? 1.05 : 1.45,
                opacity: 1
              }
            }
          ).addTo(map);
        }
      }
    }

    if (effectiveVizMode === 'bubbles' && activeDs && viewCtx) {
      renderBubbles(renderFeatures, renderMode, activeDs, viewCtx);
    } else if (effectiveVizMode === 'geo') {
      renderPhysicalLayers();
    }

    const bounds = (renderMode === 'assembly' && !state.regionFilter && stateOutlineLayer && stateOutlineLayer.getBounds().isValid())
      ? stateOutlineLayer.getBounds()
      : activeLayer.getBounds();
    if (bounds && bounds.isValid()) {
      currentLayerBounds = bounds;
      if (renderMode === 'states' && !state.drilledState && !state.stateFilter && !initialIndiaBounds) {
        initialIndiaBounds = bounds;
      }
      if (fitView) {
        map.fitBounds(bounds, {
          paddingTopLeft: [28, 28],
          paddingBottomRight: [28, 28],
          animate: false
        });
      }
    }

    syncMapControlsUI(mode, activeDs, renderFeatures.length, viewCtx, bubblesAllowed, effectiveVizMode);
    renderLegend(activeDs, viewCtx);
    renderPosterOverlay(mode, activeDs, viewCtx, features);
    updateMapLabels();
    updateHoverCardIfActive();
    renderDetailsDropdown();
  }

  function renderBubbles(features, mode, dataset, viewCtx) {
    const stops = getSchemeStops(dataset, viewCtx.view);
    const sMin = viewCtx.scaleMin != null ? viewCtx.scaleMin : viewCtx.min;
    const sMax = viewCtx.scaleMax != null ? viewCtx.scaleMax : viewCtx.max;
    const span = sMax - sMin;
    const maxMag = Math.max(Math.abs(sMin), Math.abs(sMax), 1e-9);

    features.forEach((feat) => {
      const rec = resolvedFeatureData(viewCtx, mode, feat);
      if (!rec || rec.value == null || rec.value === '') return;
      const val = Number(rec.value);
      if (!Number.isFinite(val)) return;
      const center = featureCenter(feat);
      if (!center) return;

      const t = span === 0 ? 0.5 : (val - sMin) / span;
      let areaNorm = 0;
      if (viewCtx.type === 'diverging') {
        areaNorm = Math.abs(val) / maxMag;
      } else {
        const baseMax = Math.max(sMax, 1e-9);
        areaNorm = val <= 0 ? 0 : Math.max(0, Math.min(1, val / baseMax));
      }
      const radius = val === 0 ? 4 : 5 + Math.sqrt(Math.max(0, areaNorm)) * 19;

      const circle = L.circleMarker(center, {
        radius,
        fillColor: viewCtx.type === 'diverging' ? interpolateColor(stops, t) : quantizeColor(stops, t),
        fillOpacity: val === 0 ? 0.55 : 0.85,
        color: '#ffffff',
        weight: val === 0 ? 1.5 : 1.2,
        dashArray: val === 0 ? '2,2' : null,
        interactive: false
      });
      bubblesGroup.addLayer(circle);
    });
  }

  function handleFeatureClick(mode, feat) {
    clearHoverHighlight();
    const name = featureName(mode, feat);
    // Pin clicked region's profile in the right-side panel without zooming/repositioning map
    state.pinnedSelection = {
      mode,
      feature: feat,
      label: name,
      parentState: featureParentState(mode, feat)
    };
    state.hoverPreview = null;
    state.detailsOpen = true;
    state.detailsTab = state.detailsTab || 'records';
    refreshLayerOutlines();
    renderDetailsDropdown();
  }

  async function selectAssemblyState(stateName) {
    stopTimelinePlayback();
    closeToolbarPopovers();
    hideHoverCard(true);
    const prevDs = activeDatasetForMode('assembly');
    const prevName = prevDs ? prevDs.name : '';
    const meta = stateName ? getAssemblyMetaItem(stateName) : null;
    state.assemblyState = meta ? meta.state : '';
    state.stateFilter = state.assemblyState;
    state.regionFilter = '';
    state.pinnedSelection = null;
    state.hoverPreview = null;
    state.pcPinnedPartyKey = '';
    state.pcHoverPartyKey = '';
    state.pcHoverSeatFid = '';
    state.pcShowAllParties = false;
    state.yearFilterByMode.assembly = 'all';
    state.activeMetricByMode.assembly = '';
    state.activePeriodByMode.assembly = '';
    state.latestPrefByMode.assembly = true;
    state.indicatorsByMode.assembly = null;
    if ($('details-body')) $('details-body').scrollTop = 0;
    await loadAndRenderCurrentView(true, prevName);
  }

  const CROSS_LEVEL_INDICATOR_ALIASES = {
    'any contraceptive method use among currently married women aged 15 49': 'any contraceptive method',
    'any contraceptive method': 'any contraceptive method use among currently married women aged 15 49'
  };

  function normalizeCrossLevelIndicatorKey(rawName) {
    let s = cleanStr(rawName || '')
      .replace(/[–—−]/g, '-')
      .replace(/\s+\((total|urban|rural)\)\s*$/i, '')
      .replace(/^(total|urban|rural)\s+/i, '');
    // Strip NFHS footnote numbers attached before (%) or at end (e.g. "height-for-age12 (%)" -> "height-for-age (%)")
    s = s.replace(/([A-Za-z\)])\s*\d{1,2}\s*(\(%\))/g, '$1 $2');
    s = s.replace(/\byears?\b/gi, ' ');
    s = s.replace(/\(%\)/g, ' ');
    return normText(s);
  }

  function findMatchingIndicatorAcrossLevels(sourceDs, targetList) {
    if (!sourceDs || !Array.isArray(targetList) || !targetList.length) return null;
    const rawSourceName = (typeof sourceDs === 'string') ? sourceDs : (sourceDs.variantGroup || sourceDs.name || '');
    const desiredVariant = (typeof sourceDs === 'object' && sourceDs)
      ? (parseIndicatorVariant(sourceDs).variant || 'total')
      : 'total';

    const srcExact = normText(rawSourceName);
    const srcNorm = normalizeCrossLevelIndicatorKey(rawSourceName);
    const aliasNorm = srcNorm ? (CROSS_LEVEL_INDICATOR_ALIASES[srcNorm] || '') : '';

    const pickVariantPreferred = (matches) => {
      if (!matches.length) return null;
      return matches.find((d) => parseIndicatorVariant(d).variant === desiredVariant)
        || matches.find((d) => parseIndicatorVariant(d).variant === 'total')
        || matches[0];
    };

    const exactMatches = targetList.filter((d) => normText(d.name) === srcExact || normText(d.variantGroup || '') === srcExact);
    if (exactMatches.length) return pickVariantPreferred(exactMatches);

    if (srcNorm) {
      const normMatches = targetList.filter((d) => {
        const dn = normalizeCrossLevelIndicatorKey(d.variantGroup || d.name);
        return dn === srcNorm || (aliasNorm && dn === aliasNorm);
      });
      if (normMatches.length) return pickVariantPreferred(normMatches);
    }
    return null;
  }

  async function drillIntoState(stateName, stateFeature) {
    stopTimelinePlayback();
    closeToolbarPopovers();
    hideHoverCard(true);
    const prevStateDs = activeDatasetForMode('states');
    const prevStatePeriod = state.activePeriodByMode.states;
    showLoading(true, `Opening ${stateName} districts...`);
    try {
      await Promise.all([
        ensureScriptData('districts'),
        ensureModeIndicatorsLoaded('districts'),
        ensureHistoricalContextLoaded('districts')
      ]);
      const stFeat = stateFeature || (allData.states.features || []).find(
        (f) => canonicalStateKey(featureName('states', f)) === canonicalStateKey(stateName)
      );
      state.drilledState = stFeat ? featureName('states', stFeat) : stateName;

      const distList = datasetsForMode('districts');
      const matchedDist = findMatchingIndicatorAcrossLevels(prevStateDs, distList);
      if (matchedDist) {
        state.activeMetricByMode.districts = matchedDist.id;
        state._drillIndicatorMatched = true;
        state._drillMissingSourceName = '';
      } else {
        state._drillIndicatorMatched = false;
        state._drillMissingSourceName = prevStateDs ? indDisplayName(prevStateDs) : '';
      }

      const distDs = matchedDist || resolveFallbackIndicator('districts', prevStateDs ? prevStateDs.name : '');
      if (distDs) {
        await ensureSeriesLoaded(distDs);
        const matchPrev = prevStatePeriod && (distDs.periods || []).some((p) => p.label === prevStatePeriod);
        if (matchPrev) {
          state.activePeriodByMode.districts = prevStatePeriod;
          state.latestPrefByMode.districts = Boolean(state.latestPrefByMode.states);
        }
        await ensureActiveValuesLoaded(distDs, matchPrev ? prevStatePeriod : '');
      }
      persistActiveMetrics();

      state.pinnedSelection = null;
      state.hoverPreview = null;
      state.detailsOpen = true;
      state.detailsTab = 'records';
      populateStateFilter();
      renderActiveMapLayer(true);
    } finally {
      showLoading(false);
    }
  }

  async function exitDrillToAllIndia() {
    if (state.view === 'geo') {
      if (state.pinnedPhysical) {
        state.pinnedPhysical = null;
        syncPhysFocusVisuals();
        renderDetailsDropdown();
      }
      return;
    }
    if (state.view === 'assembly') {
      await selectAssemblyState('');
      return;
    }
    stopTimelinePlayback();
    closeToolbarPopovers();
    hideHoverCard(true);
    state.drilledState = null;
    state._drillIndicatorMatched = false;
    state._drillMissingSourceName = '';
    state.pinnedSelection = null;
    state.hoverPreview = null;
    populateStateFilter();
    await ensureModeIndicatorsLoaded('states');
    const stDs = resolveFallbackIndicator('states');
    if (stDs) await ensureActiveValuesLoaded(stDs);
    renderActiveMapLayer(true);
  }

  // ---------- Centroids & Clean Non-Overlapping Labels ----------
  function ringAreaAndCentroid(ring) {
    let area = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x0, y0] = ring[j];
      const [x1, y1] = ring[i];
      const f = x0 * y1 - x1 * y0;
      area += f;
      cx += (x0 + x1) * f;
      cy += (y0 + y1) * f;
    }
    area *= 0.5;
    if (Math.abs(area) < 1e-9) {
      const sum = ring.reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]);
      return { area: 0, lat: sum[1] / ring.length, lng: sum[0] / ring.length };
    }
    return { area: Math.abs(area), lat: cy / (6 * area), lng: cx / (6 * area) };
  }

  function featureCenter(feature) {
    if (!feature || !feature.geometry) return null;
    const g = feature.geometry;
    let best = null;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    polys.forEach((poly) => {
      if (!poly || !poly[0] || !poly[0].length) return;
      const res = ringAreaAndCentroid(poly[0]);
      if (!best || res.area > best.area) best = res;
    });
    return best ? [best.lat, best.lng] : null;
  }

  function pointInRing(lng, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0];
      const yi = ring[i][1];
      const xj = ring[j][0];
      const yj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function getFeatureRawBBox(feature) {
    if (!feature || !feature.geometry) return null;
    if (feature._rawBBox) return feature._rawBBox;
    const g = feature.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : (g.coordinates || []);
    let minLat = Infinity;
    let minLng = Infinity;
    let maxLat = -Infinity;
    let maxLng = -Infinity;
    for (let p = 0; p < polys.length; p++) {
      const outer = polys[p] && polys[p][0];
      if (!outer) continue;
      for (let i = 0; i < outer.length; i++) {
        const pt = outer[i];
        const lng = pt[0];
        const lat = pt[1];
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
      }
    }
    if (!Number.isFinite(minLat)) return null;
    feature._rawBBox = [minLat, minLng, maxLat, maxLng];
    return feature._rawBBox;
  }

  function featureGeoBBox(feature) {
    if (!feature) return null;
    if (feature._cachedBBox) return feature._cachedBBox;
    const raw = getFeatureRawBBox(feature);
    if (!raw) return null;
    try {
      const b = L.latLngBounds([raw[0], raw[1]], [raw[2], raw[3]]);
      feature._cachedBBox = b;
      return b;
    } catch {
      return null;
    }
  }

  function pointInRingWithBBox(lng, lat, ring) {
    if (!ring || !ring.length) return false;
    if (ring.length <= 128) {
      let b = ring._bbox;
      if (!b) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i < ring.length; i++) {
          const x = ring[i][0], y = ring[i][1];
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        b = [minX, minY, maxX, maxY];
        ring._bbox = b;
      }
      if (lng < b[0] || lng > b[2] || lat < b[1] || lat > b[3]) return false;
      return pointInRing(lng, lat, ring);
    }
    let idx = ring._yb;
    if (!idx) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = 0; i < ring.length; i++) {
        const x = ring[i][0], y = ring[i][1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const B = 32;
      const stepY = (maxY - minY) / B || 1e-9;
      const buckets = Array.from({ length: B }, () => []);
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const yi = ring[i][1], yj = ring[j][1];
        if (yi === yj) continue;
        const y0 = yi < yj ? yi : yj;
        const y1 = yi < yj ? yj : yi;
        let b0 = Math.floor((y0 - minY) / stepY);
        let b1 = Math.floor((y1 - minY) / stepY);
        if (b0 < 0) b0 = 0;
        if (b1 >= B) b1 = B - 1;
        for (let b = b0; b <= b1; b++) buckets[b].push(i, j);
      }
      idx = ring._yb = { minX, minY, maxX, maxY, B, stepY, buckets };
    }
    if (lng < idx.minX || lng > idx.maxX || lat < idx.minY || lat > idx.maxY) return false;
    let bi = Math.floor((lat - idx.minY) / idx.stepY);
    if (bi < 0) bi = 0;
    if (bi >= idx.B) bi = idx.B - 1;
    const segs = idx.buckets[bi];
    let inside = false;
    for (let k = 0; k < segs.length; k += 2) {
      const i = segs[k], j = segs[k + 1];
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function pointInFeature(latlng, feature) {
    if (!feature || !feature.geometry || !latlng) return false;
    const lng = Array.isArray(latlng) ? latlng[1] : latlng.lng;
    const lat = Array.isArray(latlng) ? latlng[0] : latlng.lat;
    const rb = getFeatureRawBBox(feature);
    if (rb && (lat < rb[0] || lat > rb[2] || lng < rb[1] || lng > rb[3])) return false;
    const g = feature.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const poly of polys) {
      if (!poly || !poly[0] || !poly[0].length) continue;
      if (pointInRingWithBBox(lng, lat, poly[0])) {
        let inHole = false;
        for (let h = 1; h < poly.length; h++) {
          if (pointInRingWithBBox(lng, lat, poly[h])) {
            inHole = true;
            break;
          }
        }
        if (!inHole) return true;
      }
    }
    return false;
  }

  function rectOverlaps(a, b) {
    return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
  }

  function addLabelLeaderLine(fromLatLng, toLatLng) {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const strokeCol = isLight ? 'rgba(51, 65, 85, 0.55)' : 'rgba(148, 179, 210, 0.55)';
    const dot = L.circleMarker(fromLatLng, {
      radius: 2,
      color: strokeCol,
      weight: 1,
      fillColor: '#14b8a6',
      fillOpacity: 0.9,
      interactive: false
    });
    const line = L.polyline([fromLatLng, toLatLng], {
      color: strokeCol,
      weight: 1,
      dashArray: '2, 3',
      opacity: 0.8,
      interactive: false
    });
    labelsGroup.addLayer(line);
    labelsGroup.addLayer(dot);
  }

  function lineMidLatLng(feat) {
    const g = feat && feat.geometry;
    if (!g) return null;
    const lines = g.type === 'LineString' ? [g.coordinates] : (g.coordinates || []);
    let bestLine = null;
    lines.forEach((ln) => {
      if (ln && ln.length >= 2 && (!bestLine || ln.length > bestLine.length)) bestLine = ln;
    });
    if (!bestLine) return null;
    const pt = bestLine[Math.floor(bestLine.length * 0.5)];
    return [pt[1], pt[0]];
  }

  function smoothScreenPts(rawPts, passes = 4) {
    let pts = rawPts.map((p) => ({ x: p.x, y: p.y }));
    for (let pass = 0; pass < passes; pass++) {
      if (pts.length < 3) break;
      const next = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y });
        next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
      }
      next.push(pts[pts.length - 1]);
      pts = next;
    }
    return pts;
  }

  function addCurvedLabelAlongLine(coords, text, textClass, placed, uid) {
    if (!coords || coords.length < 2) return false;
    const rawPts = coords.map((c) => map.latLngToContainerPoint([c[1], c[0]]));
    const cumLen = [0];
    for (let i = 1; i < rawPts.length; i++) {
      cumLen.push(cumLen[i - 1] + Math.hypot(rawPts[i].x - rawPts[i - 1].x, rawPts[i].y - rawPts[i - 1].y));
    }
    const totalLen = cumLen[cumLen.length - 1];
    const isMtn = textClass.includes('mountain');
    const neededLen = Math.max(60, text.length * (isMtn ? 9.5 : 6.7) + 22);
    if (totalLen < neededLen * 0.85) return false;

    // Pick the smoothest, least-bent arc window near the middle of the feature so glyphs never crowd or clip
    let bestWin = null;
    for (let i = 0; i < rawPts.length - 1; i++) {
      let j = i + 1;
      while (j < rawPts.length - 1 && (cumLen[j] - cumLen[i]) < neededLen * 1.12) j++;
      const arc = cumLen[j] - cumLen[i];
      if (arc < neededLen * 0.94) continue;
      const chord = Math.hypot(rawPts[j].x - rawPts[i].x, rawPts[j].y - rawPts[i].y);
      const straightRatio = chord / Math.max(arc, 1e-6);
      if (straightRatio < 0.78) continue;

      let maxTurn = 0;
      for (let k = i + 1; k < j; k++) {
        const ax = rawPts[k].x - rawPts[k - 1].x;
        const ay = rawPts[k].y - rawPts[k - 1].y;
        const bx = rawPts[k + 1].x - rawPts[k].x;
        const by = rawPts[k + 1].y - rawPts[k].y;
        const la = Math.hypot(ax, ay);
        const lb = Math.hypot(bx, by);
        if (la > 1 && lb > 1) {
          const dot = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)));
          const ang = Math.acos(dot);
          if (ang > maxTurn) maxTurn = ang;
        }
      }
      if (maxTurn > 0.68) continue; // skip jagged turns (> ~39 deg)
      const midFrac = ((cumLen[i] + cumLen[j]) * 0.5) / Math.max(totalLen, 1);
      const centerDist = Math.abs(midFrac - 0.5);
      const score = straightRatio * 2.2 - maxTurn * 0.7 - centerDist * 0.9;
      if (!bestWin || score > bestWin.score) {
        bestWin = { i, j, score };
      }
    }

    if (!bestWin) return false;
    let slicePts = smoothScreenPts(rawPts.slice(bestWin.i, bestWin.j + 1), 4);
    if (slicePts[0].x > slicePts[slicePts.length - 1].x) {
      slicePts = slicePts.slice().reverse();
    }

    // Extend ends tangentially by 12px so textPath has generous slack and never clips end glyphs
    const pFirst = slicePts[0];
    const pSecond = slicePts[Math.min(2, slicePts.length - 1)];
    const d0Len = Math.hypot(pFirst.x - pSecond.x, pFirst.y - pSecond.y) || 1;
    const extStart = {
      x: pFirst.x + ((pFirst.x - pSecond.x) / d0Len) * 12,
      y: pFirst.y + ((pFirst.y - pSecond.y) / d0Len) * 12
    };
    const pLast = slicePts[slicePts.length - 1];
    const pPrev = slicePts[Math.max(0, slicePts.length - 3)];
    const d1Len = Math.hypot(pLast.x - pPrev.x, pLast.y - pPrev.y) || 1;
    const extEnd = {
      x: pLast.x + ((pLast.x - pPrev.x) / d1Len) * 12,
      y: pLast.y + ((pLast.y - pPrev.y) / d1Len) * 12
    };
    const p0 = extStart;
    const pEnd = extEnd;
    const pMid = slicePts[Math.floor(slicePts.length / 2)];
    const chordDx = pEnd.x - p0.x;
    const chordDy = pEnd.y - p0.y;
    const chordLen = Math.hypot(chordDx, chordDy) || 1;
    const chordMidX = (p0.x + pEnd.x) * 0.5;
    const chordMidY = (p0.y + pEnd.y) * 0.5;
    let sagX = (2 * pMid.x - 0.5 * (p0.x + pEnd.x)) - chordMidX;
    let sagY = (2 * pMid.y - 0.5 * (p0.y + pEnd.y)) - chordMidY;
    const sagLen = Math.hypot(sagX, sagY);
    const maxSag = chordLen * 0.16;
    if (sagLen > maxSag && sagLen > 1e-6) {
      sagX = (sagX / sagLen) * maxSag;
      sagY = (sagY / sagLen) * maxSag;
    }
    const qX = chordMidX + sagX;
    const qY = chordMidY + sagY;

    const minX = Math.min(p0.x, qX, pEnd.x);
    const minY = Math.min(p0.y, qY, pEnd.y);
    const maxX = Math.max(p0.x, qX, pEnd.x);
    const maxY = Math.max(p0.y, qY, pEnd.y);
    const pad = 10;
    const box = { left: minX - pad, top: minY - pad, right: maxX + pad, bottom: maxY + pad };
    if (placed.some((r) => rectOverlaps(box, r))) return false;
    placed.push(box);

    const anchorPt = p0;
    const relD = `M0,0 Q${(qX - anchorPt.x).toFixed(1)},${(qY - anchorPt.y).toFixed(1)} ${(pEnd.x - anchorPt.x).toFixed(1)},${(pEnd.y - anchorPt.y).toFixed(1)}`;
    const pathId = `geo-lbl-${uid}`;
    const anchorLL = map.containerPointToLatLng([anchorPt.x, anchorPt.y]);
    const svgHtml = `<svg class="geo-curved-label-svg" width="1" height="1" style="overflow:visible">
      <defs><path id="${pathId}" d="${relD}" /></defs>
      <text class="${textClass}" dominant-baseline="central">
        <textPath href="#${pathId}" startOffset="50%" text-anchor="middle">${escapeHtml(text)}</textPath>
      </text>
    </svg>`;
    const marker = L.marker(anchorLL, {
      interactive: false,
      icon: L.divIcon({
        className: 'physical-map-label',
        html: svgHtml,
        iconSize: [0, 0],
        iconAnchor: [0, 0]
      })
    });
    labelsGroup.addLayer(marker);
    return true;
  }

  function updatePhysicalLabels(placed) {
    if (!getMapAppearance('geo').showNames) return;
    const zoom = map.getZoom();
    const isRegional = zoom >= 4.85;
    const isLocal = zoom >= 5.85;
    const candidates = [];
    let uidSeq = 1;

    // 1. Mountain Ranges (curved along range spines!)
    if (state.physicalLayers.mountains && allData.layer_mountains) {
      (allData.layer_mountains.features || []).forEach((f) => {
        const p = f.properties || {};
        if (p.kind === 'peak') return;
        if ((p.tier || 2) > 1 && !isRegional) return;
        const shortMtn = (p.name || '').replace(/\s*\(.*?\)/g, '').toUpperCase();
        const g = f.geometry;
        const lines = g.type === 'LineString' ? [g.coordinates] : (g.coordinates || []);
        let bestLn = null;
        lines.forEach((ln) => { if (!bestLn || ln.length > bestLn.length) bestLn = ln; });
        if (bestLn) {
          candidates.push({
            kind: 'curved',
            coords: bestLn,
            text: shortMtn,
            cls: 'geo-curved-mountain-text',
            priority: p.tier === 1 ? 94 : 58,
            fallbackLatLng: lineMidLatLng(f),
            fallbackCls: 'physical-label-mountain'
          });
        }
      });
    }

    // 1b. Dedicated Peaks (tier 1 always, tier 2 at regional, tier 3 at local zoom)
    if (state.physicalLayers.peaks && allData.layer_peaks) {
      (allData.layer_peaks.features || []).forEach((f) => {
        const p = f.properties || {};
        const t = p.tier || 2;
        if (t > 1 && !isRegional) return;
        if (t > 2 && !isLocal) return;
        const c = f.geometry && f.geometry.coordinates;
        if (!c) return;
        const shortPk = (p.name || '').replace(/\s*\([^)]*\)/g, '');
        candidates.push({
          kind: 'point',
          latlng: [c[1], c[0]],
          text: `${shortPk} · ${formatCleanNumber(p.elevation_m, 0)}m`,
          cls: 'physical-label-peak',
          priority: t === 1 ? 82 : (t === 2 ? 48 : 26),
          dy: -11
        });
      });
    }

    // 1c. Deserts
    if (state.physicalLayers.deserts && allData.layer_deserts) {
      (allData.layer_deserts.features || []).forEach((f) => {
        const p = f.properties || {};
        const center = featureCenter(f);
        if (!center) return;
        const shortDes = (p.name || '').replace(/\s*\(.*?\)/g, '').replace(/\s+Trans-Himalayan.*$/i, '').toUpperCase();
        candidates.push({
          kind: 'point',
          latlng: center,
          text: shortDes,
          cls: 'physical-label-desert',
          priority: /Thar/i.test(p.name || '') ? 80 : 44,
          dy: 0
        });
      });
    }

    // 3b. Highways (concise corridor shields at regional/local zoom or GQ)
    if (state.physicalLayers.highways && allData.layer_highways && isRegional) {
      (allData.layer_highways.features || []).forEach((f) => {
        const p = f.properties || {};
        const mid = lineMidLatLng(f);
        if (!mid) return;
        const lbl = p.route_code || (p.name || '').replace(/\s*\(.*?\)/g, '');
        candidates.push({
          kind: 'point',
          latlng: mid,
          text: lbl,
          cls: 'physical-label-highway',
          priority: p.tier === 1 ? 36 : 20,
          dy: -9
        });
      });
    }

    // 2. Major Rivers (curved italic labels following river flow!)
    if (state.physicalLayers.rivers && allData.layer_rivers) {
      (allData.layer_rivers.features || []).forEach((f) => {
        const p = f.properties || {};
        const t = p.tier || 2;
        if (t > 1 && !isRegional) return;
        if (t > 2 && !isLocal) return;
        const shortRiv = (p.name || '').replace(/\s*\(.*?\)/g, '');
        const g = f.geometry;
        const lines = g.type === 'LineString' ? [g.coordinates] : (g.coordinates || []);
        let bestLn = null;
        lines.forEach((ln) => { if (!bestLn || ln.length > bestLn.length) bestLn = ln; });
        if (bestLn) {
          candidates.push({
            kind: 'curved',
            coords: bestLn,
            text: shortRiv,
            cls: 'geo-curved-text',
            priority: t === 1 ? 86 : (t === 2 ? 52 : 28),
            fallbackLatLng: lineMidLatLng(f),
            fallbackCls: 'physical-label-river'
          });
        }
      });
    }

    // 3. Capitals
    if (state.physicalLayers.capitals && allData.layer_capitals) {
      (allData.layer_capitals.features || []).forEach((f) => {
        const c = f.geometry && f.geometry.coordinates;
        const p = f.properties || {};
        if (!c) return;
        if (p.tier === 3 && !isRegional) return;
        const isNat = p.tier === 1;
        candidates.push({
          kind: 'point',
          latlng: [c[1], c[0]],
          text: isNat ? 'New Delhi' : (p.name || '').replace('Sri Vijaya Puram (Port Blair)', 'Sri Vijaya Puram'),
          cls: isNat ? 'physical-label-national-cap' : 'physical-label-capital',
          priority: isNat ? 100 : (p.tier === 2 ? 78 : 34),
          dy: -10
        });
      });
    }

    // 4. National Parks (sage-green labels revealed progressively from regional zoom)
    if (state.physicalLayers.national_parks && allData.layer_national_parks) {
      (allData.layer_national_parks.features || []).forEach((f) => {
        const p = f.properties || {};
        if (!isRegional && (p.tier || 2) > 1) return;
        if (!isRegional && zoom < 4.75) return;
        const lat = p.center_lat != null ? p.center_lat : (f.geometry && f.geometry.type === 'Point' ? f.geometry.coordinates[1] : null);
        const lng = p.center_lng != null ? p.center_lng : (f.geometry && f.geometry.type === 'Point' ? f.geometry.coordinates[0] : null);
        if (lat == null || lng == null) return;
        const shortNp = (p.name || '').replace(/\s+National Park$/i, '');
        candidates.push({
          kind: 'point',
          latlng: [lat, lng],
          text: shortNp,
          cls: 'physical-label-park',
          priority: isRegional ? 40 : 22,
          dy: 12
        });
      });
    }

    candidates.sort((a, b) => b.priority - a.priority);
    candidates.forEach((cand) => {
      if (cand.kind === 'curved') {
        if (addCurvedLabelAlongLine(cand.coords, cand.text, cand.cls, placed, uidSeq++)) return;
        if (!cand.fallbackLatLng) return;
        cand.latlng = cand.fallbackLatLng;
        cand.cls = cand.fallbackCls;
        cand.dy = -8;
      }
      const pt = map.latLngToContainerPoint(cand.latlng);
      const px = pt.x;
      const py = pt.y + (cand.dy || 0);
      const w = cand.text.length * 5.7 + 8;
      const h = 14;
      const box = { left: px - w / 2, top: py - h / 2, right: px + w / 2, bottom: py + h / 2 };
      if (placed.some((r) => rectOverlaps(box, r))) return;
      placed.push(box);
      const ll = map.containerPointToLatLng([px, py]);
      const marker = L.marker(ll, {
        interactive: false,
        icon: L.divIcon({
          className: 'physical-map-label',
          html: `<span class="physical-label-pill ${cand.cls}">${escapeHtml(cand.text)}</span>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0]
        })
      });
      labelsGroup.addLayer(marker);
    });
  }

  function updateMapLabels() {
    if (!labelsGroup || !map || state.view === 'database') return;
    labelsGroup.clearLayers();

    const ctx = getVisibleMapContext();
    const mode = ctx.fallbackStateFeature ? 'states' : ctx.mode;
    const features = ctx.fallbackStateFeature ? [ctx.fallbackStateFeature] : ctx.features;
    const activeDs = mode === 'geo' ? null : activeDatasetForMode(mode);
    const viewCtx = state.activeViewResult;

    const placed = [];
    // Reserve overlay boxes so labels don't sit behind Legend, Timeline, or Drill bar
    const stageEl = $('map-stage');
    if (stageEl) {
      const stageRect = stageEl.getBoundingClientRect();
      ['map-legend', 'timeline-bar', 'map-drill-bar', 'details-dropdown', 'poster-indicator-card', 'poster-hero-card', 'poster-source-card'].forEach((id) => {
        const el = $(id);
        if (el && !el.classList.contains('hidden')) {
          const r = el.getBoundingClientRect();
          placed.push({
            left: r.left - stageRect.left - 6,
            top: r.top - stageRect.top - 6,
            right: r.right - stageRect.left + 6,
            bottom: r.bottom - stageRect.top + 6
          });
        }
      });
    }

    const appCfg = getMapAppearance(mode);
    if (mode === 'geo') {
      const anyPhys = Object.values(state.physicalLayers).some(Boolean);
      if (anyPhys) {
        updatePhysicalLabels(placed);
        return;
      }
      if (!appCfg.showNames) return;
    }

    const showNames = appCfg.showNames;
    const showCodes = (mode === 'states' || mode === 'geo') && appCfg.showCodes;
    const showNumbers = Boolean(activeDs) && appCfg.showNumbers && mode !== 'geo';

    if (!showNames && !showCodes && !showNumbers) return;

    // On dense layers (733 districts / 543 constituencies), show labels once drilled/filtered or zoomed in
    if ((mode === 'districts' || mode === 'constituencies') && !state.drilledState && !state.stateFilter && !state.regionFilter && map.getZoom() < 5.6) {
      return;
    }

    const sorted = features.map((f) => {
        const c = featureCenter(f);
        return { f, c, layerArea: estimateScreenBox(f) };
      }).filter((item) => item.c !== null).sort((a, b) => b.layerArea - a.layerArea);

    const radialCandidates = [];
    [10, 18, 26, 35, 45, 56, 68].forEach((r) => {
      const steps = r <= 12 ? 8 : 12;
      for (let k = 0; k < steps; k++) {
        const ang = (k * 2 * Math.PI) / steps;
        radialCandidates.push([Math.round(r * Math.cos(ang)), Math.round(r * Math.sin(ang)), r]);
      }
    });

    const calcBox = (txt, vTxt, px, py) => {
      const nameW = txt ? txt.length * 5.15 : 0;
      const valW = vTxt && vTxt !== '—' ? vTxt.length * 5.85 : 0;
      const w = Math.max(26, Math.max(nameW, valW) + 11);
      const h = txt && vTxt && vTxt !== '—' ? 27 : 15;
      return {
        left: px - w / 2 - 1,
        top: py - h / 2 - 1,
        right: px + w / 2 + 1,
        bottom: py + h / 2 + 1
      };
    };

    const findBestPlacement = (f, c, pt, txt, vTxt) => {
      const centerBox = calcBox(txt, vTxt, pt.x, pt.y);
      if (!placed.some((r) => rectOverlaps(centerBox, r))) {
        return { box: centerBox, latlng: c, dist: 0, insideOwn: true };
      }
      if (mode !== 'states') return null;

      let best = null;
      for (const [dx, dy, dist] of radialCandidates) {
        const altBox = calcBox(txt, vTxt, pt.x + dx, pt.y + dy);
        if (placed.some((r) => rectOverlaps(altBox, r))) continue;
        const altLatLng = map.containerPointToLatLng([pt.x + dx, pt.y + dy]);
        const insideOwn = pointInFeature(altLatLng, f);
        let tier = 0;
        if (!insideOwn) {
          const inOtherState = features.some((other) => other !== f && pointInFeature(altLatLng, other));
          tier = inOtherState ? 2 : 1;
        }
        const score = tier * 1000 + dist;
        if (!best || score < best.score) {
          best = { box: altBox, latlng: altLatLng, dist, insideOwn, score };
          if (tier === 0 && dist <= 12) break;
        }
      }
      return best;
    };

    sorted.forEach(({ f, c }) => {
      const fid = featureId(mode, f);
      const pt = map.latLngToContainerPoint(c);
      let labelText = '';
      if (showCodes) labelText = featureStateCode(f);
      else if (showNames) labelText = featureName(mode, f);

      let valText = '';
      if (showNumbers && activeDs) {
        const rec = viewCtx ? resolvedFeatureData(viewCtx, mode, f) : null;
        const val = rec ? rec.value : rawRecordForFeature(activeDs, mode, f);
        valText = formatDatasetValue(val, activeDs, true, viewCtx ? viewCtx.view : 'value');
      }

      if (!labelText && !valText) return;

      // Always keep full state names; try full name inside/near polygon before any compact fallback
      let chosenText = labelText;
      let placement = findBestPlacement(f, c, pt, chosenText, valText);

      if (!placement && mode === 'states' && showNames && !showCodes) {
        const candidates = [];
        if (labelText.length > 26) candidates.push(labelText.replace('Dadra and Nagar Haveli and Daman and Diu', 'DNH & Daman & Diu'));
        const codeTxt = featureStateCode(f);
        if (codeTxt && codeTxt.length < labelText.length) candidates.push(codeTxt);
        for (const altTxt of candidates) {
          if (altTxt && altTxt !== chosenText) {
            const altPl = findBestPlacement(f, c, pt, altTxt, valText);
            if (altPl) {
              chosenText = altTxt;
              placement = altPl;
              break;
            }
          }
        }
      }

      if (!placement) return;
      placed.push(placement.box);
      if (placement.dist > 14 && !placement.insideOwn) {
        addLabelLeaderLine(c, placement.latlng);
      }
      addLabelMarker(placement.latlng, chosenText, valText, !activeDs, fid);
    });
  }

  function estimateScreenBox(feature) {
    try {
      const b = L.geoJSON(feature).getBounds();
      const sw = map.latLngToContainerPoint(b.getSouthWest());
      const ne = map.latLngToContainerPoint(b.getNorthEast());
      return Math.abs(ne.x - sw.x) * Math.abs(sw.y - ne.y);
    } catch {
      return 0;
    }
  }

  function addLabelMarker(latlng, nameText, valText, plainNameOnly, fid) {
    const html = `<div class="label-pill ${plainNameOnly ? 'plain-name' : ''}" data-fid="${escapeHtml(fid || '')}">` +
      (nameText ? `<span class="lbl-name">${escapeHtml(nameText)}</span>` : '') +
      (valText && valText !== '—' ? `<span class="lbl-val">${escapeHtml(valText)}</span>` : '') +
      '</div>';
    const marker = L.marker(latlng, {
      interactive: false,
      icon: L.divIcon({
        className: 'map-value-label',
        html,
        iconSize: [0, 0],
        iconAnchor: [0, 0]
      })
    });
    labelsGroup.addLayer(marker);
  }

  // ---------- Toolbar Controls, Popovers & Chrome Sync ----------
  function closeToolbarPopovers() {
    setIndicatorMenuOpen(false);
    setSettingsPopoverOpen(false);
  }

  function setIndicatorMenuOpen(open) {
    state.indicatorMenuOpen = Boolean(open);
    const menu = $('indicator-menu');
    const btn = $('indicator-picker-btn');
    if (menu) menu.classList.toggle('hidden', !state.indicatorMenuOpen);
    if (btn) btn.setAttribute('aria-expanded', state.indicatorMenuOpen ? 'true' : 'false');
    if (state.indicatorMenuOpen) {
      setSettingsPopoverOpen(false);
      state.indicatorSearchQuery = '';
      state.indicatorFocusIdx = -1;
      const inp = $('indicator-search-input');
      if (inp) {
        inp.value = '';
        renderIndicatorOptions();
        setTimeout(() => inp.focus(), 10);
      }
    }
  }

  function setSettingsPopoverOpen(open) {
    state.settingsPopoverOpen = Boolean(open);
    const pop = $('map-settings-popover');
    const btn = $('map-settings-btn');
    if (pop) pop.classList.toggle('hidden', !state.settingsPopoverOpen);
    if (btn) btn.setAttribute('aria-expanded', state.settingsPopoverOpen ? 'true' : 'false');
    if (state.settingsPopoverOpen) {
      setIndicatorMenuOpen(false);
    }
  }

  function renderIndicatorOptions() {
    const mode = currentGeoMode();
    const listEl = $('indicator-options-list');
    if (!listEl || !mode) return;

    const query = normText(state.indicatorSearchQuery);
    const isIndicatorToolbar = isIndicatorDrivenFilterMode(mode);
    const sourceDatasets = isIndicatorToolbar ? datasetsForMode(mode) : filteredDatasetsForMode(mode);
    const filtered = sourceDatasets.filter((d) => {
      if (!query) return true;
      return normText(d.name).includes(query) ||
        normText(d.shortName).includes(query) ||
        normText(d.category).includes(query) ||
        normText(d.subcategory).includes(query) ||
        normText(d.unit).includes(query);
    });

    if (!filtered.length) {
      listEl.innerHTML = '<div style="padding:12px;text-align:center;color:var(--text-3);font-size:12px;">No indicators match your search.</div>';
      return;
    }

    const activeId = state.activeMetricByMode[mode];
    const groups = new Map();
    const cat = state.categoryByMode[mode] || 'all';

    if (isIndicatorToolbar) {
      const activeGroupKey = activeId ? parseIndicatorVariant(activeDatasetForMode(mode)).groupKey : '';
      const byGroup = new Map();
      filtered.forEach((d) => {
        const info = parseIndicatorVariant(d);
        if (!byGroup.has(info.groupKey)) {
          byGroup.set(info.groupKey, {
            groupKey: info.groupKey,
            baseName: info.groupName,
            category: d.category || 'Other',
            items: []
          });
        }
        byGroup.get(info.groupKey).items.push(d);
      });
      byGroup.forEach((entry) => {
        const grp = entry.category || 'Other';
        if (!groups.has(grp)) groups.set(grp, []);
        groups.get(grp).push(entry);
      });
      const orderedGroups = Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
      let html = '';
      let idx = 0;
      for (const [grpName, entries] of orderedGroups) {
        if (!entries.length) continue;
        html += `<div class="ind-group-hdr">${escapeHtml(grpName)}</div>`;
        entries.sort((a, b) => a.baseName.localeCompare(b.baseName)).forEach((entry) => {
          const prefVariant = state.stateBreakdownPref || 'total';
          const rep = entry.items.find((x) => parseIndicatorVariant(x).variant === 'total')
            || entry.items.find((x) => parseIndicatorVariant(x).variant === prefVariant)
            || entry.items[0];
          const isSel = activeGroupKey && entry.groupKey === activeGroupKey;
          const nonStatic = getStateGroupPeriodsDesc(rep).filter((p) => p.label !== 'Static');
          const badge = nonStatic.length ? nonStatic[0].label : 'Static';
          html += `
            <button type="button" class="ind-opt-btn ${isSel ? 'selected' : ''}" data-ind-id="${escapeHtml(rep.id)}" data-opt-idx="${idx}" role="option" aria-selected="${isSel ? 'true' : 'false'}" title="${escapeHtml(entry.baseName)}">
              <span class="ind-opt-name">${escapeHtml(entry.baseName)}</span>
              <span class="ind-opt-meta">${escapeHtml(badge)}</span>
            </button>`;
          idx++;
        });
      }
      listEl.innerHTML = html;
      state.indicatorFocusIdx = -1;
      return;
    }

    filtered.forEach((d) => {
      const grp = d.subcategory || (cat === 'all' ? d.category : 'Indicators');
      if (!groups.has(grp)) groups.set(grp, []);
      groups.get(grp).push(d);
    });

    let html = '';
    let idx = 0;
    const showGroupHdrs = groups.size > 1 || cat === 'all';
    for (const [grpName, items] of groups.entries()) {
      if (showGroupHdrs) {
        html += `<div class="ind-group-hdr">${escapeHtml(grpName)}</div>`;
      }
      items.sort((a, b) => a.name.localeCompare(b.name)).forEach((d) => {
        const isSel = d.id === activeId;
        const pCount = (d.periods || []).length;
        const badge = d.periodRange && pCount > 1
          ? `${d.periodRange} (${pCount})`
          : (d.latestPeriod || 'Static');
        html += `
          <button type="button" class="ind-opt-btn ${isSel ? 'selected' : ''}" data-ind-id="${escapeHtml(d.id)}" data-opt-idx="${idx}" role="option" aria-selected="${isSel ? 'true' : 'false'}" title="${escapeHtml(d.name)}">
            <span class="ind-opt-name">${escapeHtml(indDisplayName(d))}</span>
            <span class="ind-opt-meta">${escapeHtml(badge)}</span>
          </button>`;
        idx++;
      });
    }
    listEl.innerHTML = html;
    state.indicatorFocusIdx = -1;
  }

  function syncMapControlsUI(mode, activeDs, visibleCount, viewCtx, bubblesAllowed = false, effectiveVizMode = 'choropleth') {
    const controlsBar = $('map-controls-bar');
    const controlsCenter = controlsBar ? controlsBar.querySelector('.controls-center') : null;
    const explorerControls = $('explorer-controls');
    const viewSelectWrap = $('view-select-wrap');
    const catSelect = $('category-select');
    const indBtnLabel = $('indicator-picker-label');
    const periodSelect = $('period-select');
    const periodStaticLabel = $('period-static-label');
    const compareWrap = $('compare-periods-wrap');
    const fromSelect = $('compare-from-select');
    const toSelect = $('compare-to-select');
    const viewModeSelect = $('view-mode-select');
    const statusPill = $('boundary-status-pill');
    const statusText = $('boundary-status-text');
    const breakdownTabs = $('state-breakdown-tabs');
    const codesWrap = $('toggle-codes-wrap');
    const numbersWrap = $('toggle-numbers-wrap');
    const drillBar = $('map-drill-bar');
    const stateFilterWrap = $('state-filter-wrap');
    const regionFilterWrap = $('region-filter-wrap');

    const layerControls = $('layer-controls');
    const vizGroup = $('viz-mode-group');
    const isGeoView = mode === 'geo';

    if (vizGroup) vizGroup.classList.toggle('hidden', isGeoView);

    const isStatesToolbar = isIndicatorDrivenFilterMode(mode);
    if (controlsBar) controlsBar.classList.toggle('is-states-toolbar', isStatesToolbar);
    if (viewSelectWrap && explorerControls && controlsCenter) {
      if (isStatesToolbar && viewSelectWrap.parentElement !== explorerControls) {
        explorerControls.appendChild(viewSelectWrap);
      } else if (!isStatesToolbar && viewSelectWrap.parentElement !== controlsCenter) {
        controlsCenter.appendChild(viewSelectWrap);
      }
      controlsCenter.classList.toggle('hidden', isStatesToolbar || isGeoView);
    }

    const modeDatasets = isGeoView ? [] : datasetsForMode(mode);
    const hasData = !isGeoView && modeDatasets.length > 0 && Boolean(activeDs);

    if (layerControls) {
      layerControls.classList.toggle('hidden', !isGeoView);
      if (isGeoView) {
        const allOn = Object.values(state.physicalLayers).every(Boolean);
        const allBtn = $('layer-all-btn');
        if (allBtn) allBtn.classList.toggle('active', allOn);
        layerControls.querySelectorAll('[data-layer-key]').forEach((chip) => {
          chip.classList.toggle('active', Boolean(state.physicalLayers[chip.dataset.layerKey]));
        });
      }
    }

    if (explorerControls) explorerControls.classList.toggle('hidden', isGeoView || !hasData);
    if (viewSelectWrap) viewSelectWrap.classList.toggle('hidden', isGeoView || !hasData);
    if (breakdownTabs) breakdownTabs.classList.toggle('hidden', mode !== 'states' || !hasData);
    if (statusPill) statusPill.classList.toggle('hidden', isGeoView || hasData);
    if (catSelect) catSelect.classList.toggle('hidden', isStatesToolbar);

    if (hasData) {
      const yearFilter = state.yearFilterByMode[mode] || 'all';
      const allModePeriods = isStatesToolbar ? [] : periodsForMode(mode);
      const yearFilteredDatasets = isStatesToolbar ? modeDatasets : datasetsForModeAndYear(mode);

      // Analytical View select + option availability
      const avail = getAvailableViews(activeDs);
      const effView = viewCtx ? viewCtx.view : effectiveViewMode(activeDs);
      if (viewModeSelect) {
        Array.from(viewModeSelect.options).forEach((opt) => {
          const allowed = Boolean(avail[opt.value]);
          opt.disabled = !allowed;
          opt.hidden = isStatesToolbar ? !allowed : false;
        });
        viewModeSelect.value = effView;
        if (isStatesToolbar && state.viewMode !== effView) {
          state.viewMode = effView;
        }
      }

      const periods = (activeDs.series && activeDs.series.periods) || activeDs.periods || [];
      const isCompare = effView === 'abs_change' || effView === 'pct_change';

      if (compareWrap) compareWrap.classList.toggle('hidden', !isCompare);

      if (isStatesToolbar) {
        const sibs = getStateVariantSiblings(activeDs);
        const descAll = getStateGroupPeriodsDesc(activeDs);
        const nonStaticDesc = descAll.filter((p) => p.label !== 'Static');
        if (isCompare || !nonStaticDesc.length) {
          if (periodSelect) periodSelect.classList.add('hidden');
          if (periodStaticLabel) periodStaticLabel.classList.add('hidden');
        } else if (nonStaticDesc.length === 1) {
          if (periodSelect) periodSelect.classList.add('hidden');
          if (periodStaticLabel) {
            periodStaticLabel.textContent = nonStaticDesc[0].label;
            periodStaticLabel.title = `Reporting period: ${nonStaticDesc[0].label}`;
            periodStaticLabel.classList.remove('hidden');
          }
        } else {
          if (periodStaticLabel) periodStaticLabel.classList.add('hidden');
          if (periodSelect) {
            periodSelect.classList.remove('hidden');
            periodSelect.disabled = false;
            const curYear = nonStaticDesc.some((p) => p.label === activeDs.year)
              ? activeDs.year
              : nonStaticDesc[0].label;
            periodSelect.innerHTML = nonStaticDesc.map((p) => {
              const isSel = curYear === p.label;
              return `<option value="${escapeHtml(p.label)}" ${isSel ? 'selected' : ''}>${escapeHtml(p.label)}</option>`;
            }).join('');
          }
        }

        if (breakdownTabs) {
          const activeVariant = parseIndicatorVariant(activeDs).variant;
          const activePeriod = isCompare ? '' : (activeDs.year || '');
          const hasUrbanOrRural = Boolean(sibs.variants.urban || sibs.variants.rural);
          if (mode !== 'states' && !hasUrbanOrRural) {
            breakdownTabs.classList.add('hidden');
          } else {
            breakdownTabs.classList.remove('hidden');
            breakdownTabs.querySelectorAll('[data-breakdown]').forEach((btn) => {
              const key = btn.dataset.breakdown;
              if (!hasUrbanOrRural) {
                const isTot = key === 'total';
                btn.classList.toggle('hidden', !isTot);
                btn.disabled = false;
                btn.classList.toggle('active', isTot);
                btn.setAttribute('aria-selected', isTot ? 'true' : 'false');
                btn.title = isTot ? 'Showing Total values (no Rural/Urban split uploaded)' : '';
                return;
              }
              btn.classList.remove('hidden');
              const vds = sibs.variants[key];
              const hasForPeriod = Boolean(vds) && (!activePeriod || activePeriod === 'Static' || isCompare || stateVariantHasPeriod(vds, activePeriod));
              btn.disabled = !hasForPeriod;
              const isActive = key === activeVariant;
              btn.classList.toggle('active', isActive);
              btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
              if (!vds) {
                btn.title = `No ${key} data uploaded for ${sibs.baseName}`;
              } else if (!hasForPeriod) {
                btn.title = `No ${key} data for ${activePeriod}`;
              } else {
                btn.title = `Show ${key.charAt(0).toUpperCase() + key.slice(1)} data`;
              }
            });
          }
        }
      } else {
        if (periodStaticLabel) periodStaticLabel.classList.add('hidden');
        if (periodSelect) {
          periodSelect.classList.toggle('hidden', isCompare);
          if (!isCompare) {
            if (!allModePeriods.length || (allModePeriods.length === 1 && allModePeriods[0].label === 'Static')) {
              periodSelect.innerHTML = '<option value="Static">Static</option>';
              periodSelect.disabled = true;
            } else {
              const validYear = yearFilter === 'all' || allModePeriods.some((p) => p.label === yearFilter);
              const effYear = validYear ? yearFilter : 'all';
              periodSelect.disabled = false;
              periodSelect.innerHTML =
                `<option value="__all__" ${effYear === 'all' ? 'selected' : ''}>All Years</option>` +
                allModePeriods.map((p) => {
                  const isSel = effYear === p.label;
                  return `<option value="${escapeHtml(p.label)}" ${isSel ? 'selected' : ''}>${escapeHtml(p.label)}</option>`;
                }).join('');
            }
          }
        }

        // Category select (filtered by selected Year)
        if (catSelect) {
          const cats = categoriesForMode(mode);
          const curCat = state.categoryByMode[mode] || 'all';
          catSelect.innerHTML = `<option value="all" ${curCat === 'all' ? 'selected' : ''}>All Categories (${yearFilteredDatasets.length})</option>` +
            cats.map((c) => `<option value="${escapeHtml(c.name)}" ${curCat === c.name ? 'selected' : ''}>${escapeHtml(c.name)} (${c.count})</option>`).join('');
        }
      }

      // Indicator picker button
      if (indBtnLabel) {
        if (isStatesToolbar) {
          const sibs = getStateVariantSiblings(activeDs);
          indBtnLabel.textContent = sibs.baseName || indDisplayName(activeDs);
        } else {
          indBtnLabel.textContent = indDisplayName(activeDs);
        }
        indBtnLabel.title = activeDs.name;
      }

      if (isCompare && fromSelect && toSelect && periods.length >= 2) {
        const cmp = resolveComparePeriods(activeDs);
        fromSelect.innerHTML = periods.map((p, idx) => {
          const disabled = idx >= cmp.toIdx ? 'disabled' : '';
          const sel = p.label === cmp.from ? 'selected' : '';
          return `<option value="${escapeHtml(p.label)}" ${sel} ${disabled}>${escapeHtml(p.label)}</option>`;
        }).join('');
        toSelect.innerHTML = periods.map((p, idx) => {
          const disabled = idx <= cmp.fromIdx ? 'disabled' : '';
          const sel = p.label === cmp.to ? 'selected' : '';
          return `<option value="${escapeHtml(p.label)}" ${sel} ${disabled}>${escapeHtml(p.label)}</option>`;
        }).join('');
      }
    } else if (statusText) {
      if (state.view === 'assembly') {
        if (!state.assemblyState) {
          const acMeta = getAssemblyMetaList();
          const totAc = acMeta.reduce((s, m) => s + (m.totalSeats || 0), 0);
          statusText.textContent = `State Assembly · ${acMeta.length} States & UTs (${formatCleanNumber(totAc, 0)} seats) — Upload datasets in Database`;
        } else {
          const meta = getAssemblyMetaItem(state.assemblyState);
          const seatCount = state.regionFilter ? visibleCount : (meta ? meta.totalSeats : visibleCount);
          statusText.textContent = state.regionFilter
            ? `${state.assemblyState} · ${state.regionFilter} · ${seatCount} Assembly Seats`
            : `${state.assemblyState} Assembly · ${seatCount} Seats · Upload datasets in Database`;
        }
      } else if (state.view === 'constituencies') {
        const scopeLabel = state.stateFilter || state.regionFilter;
        statusText.textContent = scopeLabel
          ? `${scopeLabel} · ${visibleCount} Lok Sabha Constituencies`
          : `${visibleCount} Lok Sabha Constituencies · Upload datasets in Database`;
      } else if (state.view === 'districts') {
        statusText.textContent = state.stateFilter
          ? `${state.stateFilter} · ${visibleCount} Districts · Survey of India`
          : `All India · ${visibleCount} Districts · Survey of India`;
      } else if (state.drilledState) {
        const matchNote = state._drillIndicatorMatched && activeDs
          ? ` · ${indDisplayName(activeDs)}`
          : (state._drillMissingSourceName && activeDs
            ? ` · Showing ${indDisplayName(activeDs)} (${state._drillMissingSourceName} is state-only)`
            : ' · Survey of India');
        statusText.textContent = visibleCount > 0
          ? `${state.drilledState} · ${visibleCount} Districts${matchNote}`
          : `${state.drilledState} · 0 districts`;
      } else {
        statusText.textContent = 'India States & UTs (36) · Hover for details, click or pick state for districts';
      }
    }

    // Explore entry button (States, Districts, Constituencies, Assembly — immediately before Poster button)
    const exploreBtn = $('explore-view-btn');
    const isExploreEligible = (state.view !== 'database' && mode !== 'geo') && Boolean(activeDs && viewCtx);
    if (exploreBtn) {
      exploreBtn.classList.toggle('hidden', !isExploreEligible);
      exploreBtn.classList.toggle('active', Boolean(state.exploreOpen && isExploreEligible));
    }

    // Poster / Instagram overlay toggle & PNG download (States & Districts only)
    const posterWrap = $('poster-tools-wrap');
    const posterBtn = $('poster-overlay-btn');
    const posterCustBtn = $('poster-customize-btn');
    const posterDlBtn = $('poster-download-btn');
    const isPosterEligible = (mode === 'states' || mode === 'districts') && Boolean(activeDs && viewCtx);
    if (posterWrap) posterWrap.classList.toggle('hidden', !isPosterEligible);
    if (posterBtn) {
      const isActive = isPosterEligible && Boolean(state.posterMode);
      posterBtn.classList.toggle('active', isActive);
      posterBtn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
    if (posterCustBtn) {
      posterCustBtn.classList.toggle('hidden', !(isPosterEligible && state.posterMode));
      posterCustBtn.classList.toggle('active', Boolean(state.posterEditorOpen));
    }
    if (posterDlBtn) {
      posterDlBtn.classList.toggle('hidden', !(isPosterEligible && state.posterMode));
    }

    // Fill / Bubbles segmented buttons
    document.querySelectorAll('#viz-mode-group .seg-btn').forEach((btn) => {
      const isBub = btn.dataset.viz === 'bubbles';
      btn.disabled = isBub && !bubblesAllowed;
      btn.classList.toggle('active', btn.dataset.viz === effectiveVizMode);
      if (isBub && !bubblesAllowed && activeDs) {
        btn.title = 'Bubble mode is available for continuous numeric indicators';
      } else {
        btn.title = '';
      }
    });

    // Settings checkboxes & scale mode sync (scoped per map mode)
    const appCfg = getMapAppearance(mode);
    if ($('toggle-names')) $('toggle-names').checked = appCfg.showNames;
    if ($('toggle-codes')) $('toggle-codes').checked = appCfg.showCodes;
    if ($('toggle-numbers')) $('toggle-numbers').checked = appCfg.showNumbers;
    if ($('toggle-grid')) $('toggle-grid').checked = appCfg.showGrid;
    if ($('grid-overlay')) $('grid-overlay').classList.toggle('hidden', !appCfg.showGrid);
    if ($('grid-coord-pill')) $('grid-coord-pill').classList.toggle('hidden', !appCfg.showGrid);
    if (appCfg.showGrid) renderGridOverlay();
    else clearGridOverlay();

    document.querySelectorAll('#scale-mode-group .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.scale === appCfg.scaleMode);
    });
    if (codesWrap) codesWrap.classList.toggle('hidden', mode !== 'states');
    if (numbersWrap) numbersWrap.classList.toggle('hidden', !activeDs || isGeoView);
    if ($('open-color-drawer')) $('open-color-drawer').disabled = !activeDs || isGeoView;

    if (stateFilterWrap) {
      stateFilterWrap.classList.toggle('hidden', state.view !== 'map' && state.view !== 'constituencies' && state.view !== 'districts' && state.view !== 'assembly');
      const sfSel = $('state-filter');
      if (sfSel && state.view === 'map') {
        const wantedState = state.drilledState ? canonicalStateKey(state.drilledState) : '';
        const matchedOpt = wantedState
          ? Array.from(sfSel.options).find((o) => canonicalStateKey(o.value) === wantedState)
          : null;
        sfSel.value = matchedOpt ? matchedOpt.value : '';
      }
    }
    const showAsmRegions = state.view === 'assembly' && getAssemblyRegionDefs(state.assemblyState).length > 0;
    if (regionFilterWrap) {
      regionFilterWrap.classList.toggle('hidden', state.view !== 'constituencies' && !showAsmRegions);
    }

    // Drill bar
    if (drillBar) {
      const isAsmDrill = state.view === 'assembly' && Boolean(state.assemblyState);
      const showDrill = (state.view === 'map' && Boolean(state.drilledState)) || isAsmDrill;
      drillBar.classList.toggle('hidden', !showDrill);
      if (showDrill) {
        if (isAsmDrill) {
          const acMeta = getAssemblyMetaItem(state.assemblyState);
          $('drill-state-name').textContent = state.regionFilter
            ? `${state.assemblyState} · ${state.regionFilter}`
            : state.assemblyState;
          const drillSeats = state.regionFilter ? visibleCount : (acMeta ? acMeta.totalSeats : visibleCount);
          $('drill-state-meta').textContent = acMeta
            ? `${drillSeats} Assembly Seats · Latest ${acMeta.latestYear}`
            : `${visibleCount} Assembly Seats`;
        } else {
          $('drill-state-name').textContent = state.drilledState;
          $('drill-state-meta').textContent = visibleCount > 0
            ? `${visibleCount} districts · Survey of India`
            : 'State outline';
        }
      }
    }

    syncTimelineUI(activeDs, viewCtx);
  }

  function syncTimelineUI(activeDs, viewCtx) {
    const bar = $('timeline-bar');
    if (!bar) return;

    const periods = activeDs ? getScopeSeriesPeriods(activeDs) : [];
    const effView = viewCtx ? viewCtx.view : 'value';
    const isCompare = effView === 'abs_change' || effView === 'pct_change';

    const isGeoMode = currentGeoMode() === 'geo';
    if (!activeDs || periods.length < 2 || isCompare || isGeoMode) {
      bar.classList.add('hidden');
      stopTimelinePlayback();
      return;
    }

    bar.classList.remove('hidden');
    const slider = $('timeline-slider');
    slider.min = '0';
    slider.max = String(periods.length - 1);
    const idx = Math.max(0, periods.findIndex((p) => p.label === activeDs.year));
    slider.value = String(idx);
    $('timeline-year').textContent = activeDs.year || periods[idx].label;

    if ($('timeline-prev')) $('timeline-prev').disabled = idx <= 0;
    if ($('timeline-next')) $('timeline-next').disabled = idx >= periods.length - 1;

    // Render clickable period tick markers reflecting actual periods
    const ticksEl = $('timeline-ticks');
    if (ticksEl) {
      const maxVisibleTicks = periods.reduce((s, p) => s + p.label.length, 0) > 42 ? 6 : 10;
      const step = periods.length <= maxVisibleTicks ? 1 : Math.ceil((periods.length - 1) / (maxVisibleTicks - 1));
      const shownIndices = new Set([0, periods.length - 1, idx]);
      for (let i = 0; i < periods.length; i += step) shownIndices.add(i);

      ticksEl.innerHTML = periods.map((p, i) => {
        if (!shownIndices.has(i)) return '';
        return `<button type="button" class="tl-tick-btn ${i === idx ? 'active' : ''}" data-tick-idx="${i}" title="${escapeHtml(p.label)}">${escapeHtml(p.label)}</button>`;
      }).join('');
    }

    // Speed buttons sync
    document.querySelectorAll('#timeline-speed-group .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', String(btn.dataset.speed) === String(state.timelineSpeed));
    });

    syncPlayPauseIcons();
  }

  function syncPlayPauseIcons() {
    const playIcon = $('timeline-play-icon');
    const pauseIcon = $('timeline-pause-icon');
    const playBtn = $('timeline-play');
    if (playIcon) playIcon.classList.toggle('hidden', state.timelinePlaying);
    if (pauseIcon) pauseIcon.classList.toggle('hidden', !state.timelinePlaying);
    if (playBtn) playBtn.title = state.timelinePlaying ? 'Pause timeline' : 'Play timeline';
  }

  function stopTimelinePlayback() {
    if (state.timelineTimer) {
      clearInterval(state.timelineTimer);
      state.timelineTimer = null;
    }
    state.timelinePlaying = false;
    syncPlayPauseIcons();
  }

  async function selectTimelinePeriodIndex(idx) {
    const mode = currentGeoMode();
    const activeDs = activeDatasetForMode(mode);
    const periods = (activeDs && ((activeDs.series && activeDs.series.periods) || activeDs.periods)) || [];
    const chosen = periods[idx];
    if (!chosen || !activeDs) return;
    state.latestPrefByMode[mode] = false;
    state.activePeriodByMode[mode] = chosen.label;
    if (isIndicatorDrivenFilterMode(mode)) {
      state.yearFilterByMode[mode] = 'all';
      if (!state.timelinePlaying) {
        state.manualYearPrefByMode[mode] = chosen.label;
      }
    } else if (state.yearFilterByMode[mode] && state.yearFilterByMode[mode] !== 'all') {
      state.yearFilterByMode[mode] = chosen.label;
    }
    persistActiveMetrics();
    await ensureActiveValuesLoaded(activeDs, chosen.label);
    renderActiveMapLayer(false);
  }

  function startTimelinePlayback() {
    const mode = currentGeoMode();
    const activeDs = activeDatasetForMode(mode);
    const periods = (activeDs && ((activeDs.series && activeDs.series.periods) || activeDs.periods)) || [];
    if (!activeDs || periods.length < 2) return;

    stopTimelinePlayback();
    const curIdx = Math.max(0, periods.findIndex((p) => p.label === activeDs.year));
    if (curIdx >= periods.length - 1) {
      // Replay from beginning cleanly when starting at the final period
      selectTimelinePeriodIndex(0);
    }

    state.timelinePlaying = true;
    syncPlayPauseIcons();
    const intervalMs = TIMELINE_SPEED_MS[String(state.timelineSpeed)] || 1500;
    state.timelineTimer = setInterval(async () => {
      const m = currentGeoMode();
      const ds = activeDatasetForMode(m);
      const plist = (ds && ((ds.series && ds.series.periods) || ds.periods)) || [];
      if (!ds || plist.length < 2) {
        stopTimelinePlayback();
        return;
      }
      const nowIdx = Math.max(0, plist.findIndex((p) => p.label === ds.year));
      const nextIdx = nowIdx + 1;
      if (nextIdx >= plist.length) {
        stopTimelinePlayback();
        return;
      }
      await selectTimelinePeriodIndex(nextIdx);
      if (nextIdx >= plist.length - 1) {
        stopTimelinePlayback();
      }
    }, intervalMs);
  }

  // ---------- Refined Legend ----------
  function renderLegend(activeDs, viewCtx) {
    const box = $('map-legend');
    const body = $('legend-body');
    const statusTag = $('legend-status-tag');
    if (!box || !body) return;

    if (currentGeoMode() === 'geo') {
      box.classList.remove('hidden');
      const titleEl = $('legend-title');
      if (titleEl) {
        titleEl.innerHTML = `<div class="geo-legend-header-row"><span>Physical Atlas</span><button type="button" class="geo-legend-collapse-btn" id="geo-legend-collapse-btn" title="${state.geoLegendCollapsed ? 'Expand legend' : 'Collapse legend'}">${state.geoLegendCollapsed ? '+' : '−'}</button></div>`;
      }
      if (statusTag) statusTag.classList.add('hidden');
      if ($('legend-customize-btn')) $('legend-customize-btn').classList.add('hidden');
      if ($('legend-info-btn')) $('legend-info-btn').classList.add('hidden');
      if ($('legend-def-box')) $('legend-def-box').classList.add('hidden');
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      const rows = [];
      if (state.physicalLayers.mountains) {
        rows.push(`<div class="layer-legend-row"><span class="layer-legend-left"><svg class="geo-mini-svg" viewBox="0 0 24 13"><defs><linearGradient id="gmtn" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${isLight ? '#E2B478' : '#E2E8F0'}" stop-opacity="0.72"/><stop offset="100%" stop-color="${isLight ? '#78350F' : '#1E293B'}" stop-opacity="0.75"/></linearGradient></defs><path d="M1 12L7.5 3.5 12 8.5 16.5 2 23 12Z" fill="url(#gmtn)"/><path d="M1.5 10.5L7.5 4.2 12 8.5 16.5 2.8 22.5 10.5" fill="none" stroke="${isLight ? '#CA8A04' : '#FACC15'}" stroke-width="1.35" stroke-linecap="round"/></svg><span>Mountain Ranges &amp; Route</span></span><span class="layer-legend-count">12</span></div>`);
      }
      if (state.physicalLayers.peaks) {
        const pkCnt = (allData.layer_peaks && Array.isArray(allData.layer_peaks.features)) ? allData.layer_peaks.features.length : 36;
        rows.push(`<div class="layer-legend-row"><span class="layer-legend-left"><svg class="geo-mini-svg" viewBox="0 0 24 13"><polygon points="12,2 17.5,11 6.5,11" fill="${isLight ? '#334155' : '#E2E8F0'}" stroke="${isLight ? '#F8FAFC' : '#08141F'}" stroke-width="1"/></svg><span>Peaks</span></span><span class="layer-legend-count">${pkCnt}</span></div>`);
      }
      if (state.physicalLayers.rivers) {
        const rivCnt = (allData.layer_rivers && Array.isArray(allData.layer_rivers.features)) ? allData.layer_rivers.features.length : 38;
        rows.push(`<div class="layer-legend-row"><span class="layer-legend-left"><svg class="geo-mini-svg" viewBox="0 0 24 13"><path d="M1 10C7 10 8 3 14 3c4 0 5 6 9 6" fill="none" stroke="${isLight ? 'rgba(7,89,133,0.28)' : 'rgba(14,116,144,0.45)'}" stroke-width="4.2" stroke-linecap="round"/><path d="M1 10C7 10 8 3 14 3c4 0 5 6 9 6" fill="none" stroke="${isLight ? '#0B74AC' : '#58B9EB'}" stroke-width="2" stroke-linecap="round"/></svg><span>Major Rivers</span></span><span class="layer-legend-count">${rivCnt}</span></div>`);
      }
      if (state.physicalLayers.deserts) {
        const desCnt = (allData.layer_deserts && Array.isArray(allData.layer_deserts.features)) ? allData.layer_deserts.features.length : 4;
        rows.push(`<div class="layer-legend-row"><span class="layer-legend-left"><svg class="geo-mini-svg" viewBox="0 0 24 13"><path d="M2 10Q7 3.5 12 8T22 7.5L22 11.5L2 11.5Z" fill="${isLight ? 'rgba(217,119,6,0.28)' : 'rgba(245,158,11,0.28)'}" stroke="${isLight ? '#B45309' : '#FBBF24'}" stroke-width="1" stroke-dasharray="2,1.5"/></svg><span>Deserts</span></span><span class="layer-legend-count">${desCnt}</span></div>`);
      }
      if (state.physicalLayers.national_parks) {
        rows.push(`<div class="layer-legend-row"><span class="layer-legend-left"><svg class="geo-mini-svg" viewBox="0 0 24 13"><path d="M2 8.5Q5 2.5 12 3T22 7.5Q18 11.5 10 11T2 8.5Z" fill="${isLight ? 'rgba(22,101,52,0.24)' : 'rgba(46,139,87,0.32)'}" stroke="${isLight ? '#166534' : '#74CE94'}" stroke-width="1"/><path d="M12 3.4L10 6.5h1.2L9.4 9h5.2L12.8 6.5H14L12 3.4z" fill="${isLight ? '#14532D' : '#86EFAC'}"/></svg><span>National Parks</span></span><span class="layer-legend-count">25</span></div>`);
      }
      if (state.physicalLayers.highways) {
        const hwCnt = (allData.layer_highways && Array.isArray(allData.layer_highways.features)) ? allData.layer_highways.features.length : 9;
        rows.push(`<div class="layer-legend-row"><span class="layer-legend-left"><svg class="geo-mini-svg" viewBox="0 0 24 13"><line x1="2" y1="6.5" x2="22" y2="6.5" stroke="${isLight ? '#D97706' : '#F59E0B'}" stroke-width="2" stroke-linecap="round"/></svg><span>Landmark Highways</span></span><span class="layer-legend-count">${hwCnt}</span></div>`);
      }
      if (state.physicalLayers.capitals) {
        rows.push(`<div class="layer-legend-row"><span class="layer-legend-left"><svg class="geo-mini-svg" viewBox="0 0 24 13"><circle cx="7" cy="6.5" r="4.2" fill="rgba(234,179,8,0.2)" stroke="#EAB308" stroke-width="1"/><circle cx="7" cy="6.5" r="1.7" fill="#FDE047"/><circle cx="17" cy="6.5" r="2.7" fill="${isLight ? '#FFFFFF' : '#F8FAFC'}" stroke="${isLight ? '#1E293B' : '#0F172A'}" stroke-width="1"/></svg><span>Capitals (Nat / State / UT)</span></span><span class="layer-legend-count">37</span></div>`);
      }
      rows.push(`<div class="layer-legend-row"><span class="layer-legend-left"><svg class="geo-mini-svg" viewBox="0 0 24 13"><line x1="2" y1="6.5" x2="22" y2="6.5" stroke="${isLight ? 'rgba(30,41,59,0.16)' : 'rgba(148,179,210,0.18)'}" stroke-width="0.7"/></svg><span>District Boundaries</span></span><span class="layer-legend-count">733</span></div>`);
      body.innerHTML = `<div class="layer-legend-list ${state.geoLegendCollapsed ? 'collapsed' : ''}">${rows.join('')}</div>`;
      const colBtn = $('geo-legend-collapse-btn');
      if (colBtn) {
        colBtn.addEventListener('click', () => {
          state.geoLegendCollapsed = !state.geoLegendCollapsed;
          persistActiveMetrics();
          renderLegend(activeDs, viewCtx);
        });
      }
      return;
    }

    if ($('legend-customize-btn')) $('legend-customize-btn').classList.remove('hidden');
    if (!activeDs || !viewCtx) {
      box.classList.add('hidden');
      if ($('legend-info-btn')) $('legend-info-btn').classList.add('hidden');
      if ($('legend-def-box')) $('legend-def-box').classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');

    const legendInfoBtn = $('legend-info-btn');
    const legendDefBox = $('legend-def-box');
    const isIndiaV2 = Boolean(state.indiaDetailsV2 && state.view === 'map' && !state.drilledState && currentGeoMode() === 'states');
    const isDistV2 = Boolean(state.districtDetailsV2 && state.view === 'districts' && currentGeoMode() === 'districts');
    const showLegendInfo = Boolean(
      (isIndiaV2 || isDistV2) &&
      window.IndiaDetailsV2 &&
      window.IndiaDetailsV2.hasDefinition &&
      window.IndiaDetailsV2.hasDefinition(activeDs)
    );
    if (state._legendInfoIndId !== activeDs.id) {
      state._legendInfoIndId = activeDs.id;
      state.legendInfoOpen = false;
    }
    if (legendInfoBtn && legendDefBox) {
      legendInfoBtn.classList.toggle('hidden', !showLegendInfo);
      if (showLegendInfo) {
        const isOpen = Boolean(state.legendInfoOpen);
        legendInfoBtn.classList.toggle('active', isOpen);
        legendInfoBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        legendDefBox.innerHTML = isOpen ? window.IndiaDetailsV2.buildDefinitionInnerHtml(activeDs) : '';
        legendDefBox.classList.toggle('hidden', !isOpen);
      } else {
        legendDefBox.classList.add('hidden');
        legendDefBox.innerHTML = '';
      }
    }

    const v = viewCtx.view;
    const cleanName = indDisplayName(activeDs);
    const p = activeDs.year || '';
    const duplicatePeriod = !p || p === 'Static' || cleanName.toLowerCase().includes(p.toLowerCase());

    if (v === 'abs_change' || v === 'pct_change') {
      const cmp = viewCtx.compare;
      const suffix = v === 'pct_change' ? '% Change' : 'Change';
      $('legend-title').textContent = `${cleanName} ${suffix}${cmp ? ` · ${cmp.from}–${cmp.to}` : ''}`;
    } else if (v === 'rank') {
      $('legend-title').textContent = `${cleanName} Rank${duplicatePeriod ? '' : ` · ${p}`}`;
    } else {
      $('legend-title').textContent = duplicatePeriod ? cleanName : `${cleanName} · ${p}`;
    }

    if (statusTag) {
      const pMeta = activeDs.activePeriodMeta;
      const statuses = (pMeta && Array.isArray(pMeta.statuses)) ? pMeta.statuses : [];
      const notableStatus = v === 'value' ? statuses.find((s) => s === 'estimated' || s === 'projected') : null;
      statusTag.classList.toggle('hidden', !notableStatus);
      if (notableStatus) statusTag.textContent = notableStatus;
    }

    const emptyFill = getMissingFill();
    const coverageText = `${viewCtx.matched}/${viewCtx.total}`;

    if (viewCtx.type === 'categorical') {
      const limit = state.legendCategoriesExpanded ? viewCtx.categories.length : 6;
      const visibleCats = viewCtx.categories.slice(0, limit);
      const remaining = viewCtx.categories.length - visibleCats.length;
      body.innerHTML = `<div class="legend-cat-list">${visibleCats.map((c) => `
        <div class="legend-cat-row">
          <div class="legend-cat-left">
            <span class="legend-swatch" style="background:${escapeHtml(viewCtx.categoryColors[c.label])}"></span>
            <span class="legend-cat-name">${escapeHtml(c.label)}</span>
          </div>
          <span class="legend-cat-count">${c.count}</span>
        </div>`).join('')}</div>` +
        (viewCtx.categories.length > 6
          ? `<button type="button" class="legend-toggle-btn" id="legend-cat-toggle">${remaining > 0 ? `+ Show ${remaining} more` : 'Show fewer'}</button>`
          : '') +
        `<div class="legend-footer-row">
          <span class="legend-nodata"><span class="legend-nodata-box" style="background:${escapeHtml(emptyFill)}"></span> No data</span>
          <span>${coverageText}</span>
        </div>`;

      const toggleBtn = $('legend-cat-toggle');
      if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
          state.legendCategoriesExpanded = !state.legendCategoriesExpanded;
          renderLegend(activeDs, viewCtx);
        });
      }
      return;
    }

    const stops = getSchemeStops(activeDs, v);
    const updateSteppedLegendInPlace = (orderedStops, minLbl, midLbl, maxLbl, footRightText) => {
      const existingSteps = body.querySelectorAll('.legend-ramp-steps .legend-step');
      const scaleSpans = body.querySelectorAll('.legend-scale span');
      const footSpans = body.querySelectorAll('.legend-footer-row > span');
      if (existingSteps.length === orderedStops.length && scaleSpans.length === 3 && footSpans.length === 2) {
        existingSteps.forEach((stepEl, i) => {
          stepEl.style.backgroundColor = orderedStops[i];
        });
        scaleSpans[0].textContent = minLbl;
        scaleSpans[1].textContent = midLbl;
        scaleSpans[2].textContent = maxLbl;
        footSpans[1].textContent = footRightText;
        return true;
      }
      return false;
    };

    if (viewCtx.type === 'rank') {
      const maxR = Math.max(1, viewCtx.maxRank || 1);
      const revStops = stops.slice().reverse();
      const midLbl = `#${Math.max(1, Math.round(maxR / 2))}`;
      const footRight = `${activeDs.rankingPref === 'lower_better' ? 'Lower is #1' : 'Higher is #1'} · ${coverageText}`;
      if (updateSteppedLegendInPlace(revStops, '#1', midLbl, `#${maxR}`, footRight)) {
        return;
      }
      body.innerHTML = `
        <div class="legend-ramp-steps" style="grid-template-columns:repeat(${revStops.length},1fr)">${revStops.map((c) => `<span class="legend-step" style="background-color:${escapeHtml(c)}"></span>`).join('')}</div>
        <div class="legend-scale">
          <span>#1</span>
          <span>${midLbl}</span>
          <span>#${maxR}</span>
        </div>
        <div class="legend-footer-row">
          <span class="legend-nodata"><span class="legend-nodata-box" style="background:${escapeHtml(emptyFill)}"></span> No data</span>
          <span>${escapeHtml(footRight)}</span>
        </div>`;
      return;
    }

    const sMin = viewCtx.scaleMin != null ? viewCtx.scaleMin : viewCtx.min;
    const sMax = viewCtx.scaleMax != null ? viewCtx.scaleMax : viewCtx.max;
    const sMid = viewCtx.type === 'diverging' ? 0 : (sMin + sMax) / 2;
    const scaleHint = viewCtx.type === 'diverging'
      ? (v === 'pct_change' ? 'Relative change (%)' : (activeDs.unit === '%' ? 'Diff (pp)' : (activeDs.unit || 'Absolute diff')))
      : [activeDs.unit || 'Value', viewCtx.useGlobalScale ? 'all periods scale' : null].filter(Boolean).join(' · ');
    const minStr = formatDatasetValue(sMin, activeDs, true, v);
    const midStr = formatDatasetValue(sMid, activeDs, true, v);
    const maxStr = formatDatasetValue(sMax, activeDs, true, v);
    const footRight = scaleHint ? `${scaleHint} · ${coverageText}` : coverageText;

    if (viewCtx.type !== 'diverging') {
      if (updateSteppedLegendInPlace(stops, minStr, midStr, maxStr, footRight)) {
        return;
      }
      body.innerHTML = `
        <div class="legend-ramp-steps" style="grid-template-columns:repeat(${stops.length},1fr)">${stops.map((c) => `<span class="legend-step" style="background-color:${escapeHtml(c)}"></span>`).join('')}</div>
        <div class="legend-scale">
          <span>${escapeHtml(minStr)}</span>
          <span>${escapeHtml(midStr)}</span>
          <span>${escapeHtml(maxStr)}</span>
        </div>
        <div class="legend-footer-row">
          <span class="legend-nodata"><span class="legend-nodata-box" style="background:${escapeHtml(emptyFill)}"></span> No data</span>
          <span>${escapeHtml(footRight)}</span>
        </div>`;
      return;
    }

    body.innerHTML = `
      <div class="legend-ramp" style="background:linear-gradient(to right, ${stops.join(',')})"></div>
      <div class="legend-scale">
        <span>${escapeHtml(minStr)}</span>
        <span>${escapeHtml(midStr)}</span>
        <span>${escapeHtml(maxStr)}</span>
      </div>
      <div class="legend-footer-row">
        <span class="legend-nodata"><span class="legend-nodata-box" style="background:${escapeHtml(emptyFill)}"></span> No data</span>
        <span>${escapeHtml(footRight)}</span>
      </div>`;
  }

  // ---------- Phase 3: Overview & Geographical Profile Panel ----------
  const GLANCE_PATTERNS = [
    'population',
    'geographical area',
    'area',
    'population density',
    'density',
    'literacy',
    'sex ratio',
    'per capita income',
    'gsdp',
    'hdi',
    'total fertility rate',
    'fertility rate',
    'tfr'
  ];

  const STANDING_PATTERNS = [
    'area',
    'geographical area',
    'population',
    'gsdp',
    'literacy',
    'per capita income',
    'hdi',
    'population density',
    'density',
    'sex ratio'
  ];

  function patternScore(name, patterns) {
    const n = normText(name);
    for (let i = 0; i < patterns.length; i++) {
      if (n === patterns[i] || n.includes(patterns[i])) return i;
    }
    return 999;
  }

  function isSummableIndicator(ds) {
    if (!ds || ds.valueType !== 'numeric') return false;
    const unit = String(ds.unit || '').trim();
    if (unit === '%') return false;
    const text = `${ds.name} ${unit}`;
    return !/\b(rate|ratio|density|literacy|fertility|tfr|hdi|per capita|index|share|percent|pp|age|rank|score|temperature)\b/i.test(text);
  }

  function getNationalPreviousComparison(dataset, currentLabel) {
    const periods = (dataset && dataset.series && dataset.series.periods) || [];
    if (periods.length < 2) return null;
    const curIdx = periods.findIndex((p) => p.label === currentLabel);
    if (curIdx <= 0) return null;
    const curNat = periods[curIdx].national_value;
    if (curNat == null || !Number.isFinite(Number(curNat))) return null;
    for (let i = curIdx - 1; i >= 0; i--) {
      const prevNat = periods[i].national_value;
      if (prevNat != null && Number.isFinite(Number(prevNat))) {
        const diff = Number(curNat) - Number(prevNat);
        const unit = String(dataset.unit || '').trim();
        if (unit === '%') {
          return { prevLabel: periods[i].label, diff, pct: null, isPctPts: true };
        }
        const pct = Number(prevNat) > 0 ? (diff / Number(prevNat)) * 100 : null;
        return { prevLabel: periods[i].label, diff, pct, isPctPts: false };
      }
    }
    return null;
  }

  function buildKeyObservations(dataset, fid, curLabel) {
    if (!dataset || dataset.valueType !== 'numeric') return [];
    const pts = buildSeriesPointsForLocation(dataset, fid);
    if (pts.length < 2) return [];
    const curIdx = Math.max(0, pts.findIndex((p) => p.label === curLabel));
    const curPt = pts[curIdx] || pts[pts.length - 1];
    if (!curPt || curIdx === 0) return [];

    const firstPt = pts[0];
    const prevPt = pts[curIdx - 1];
    const isPct = String(dataset.unit || '').trim() === '%';
    const out = [];

    // 1. Long-term span since earliest available period
    if (firstPt.label !== curPt.label) {
      if (!isPct && firstPt.val > 0 && curPt.val > 0) {
        const ratio = curPt.val / firstPt.val;
        if (ratio >= 1.5) {
          out.push(`${dataset.name} increased ${stripTrailingZeros(ratio.toFixed(2))}× between ${firstPt.label} and ${curPt.label}.`);
        } else {
          const dLong = curPt.val - firstPt.val;
          out.push(`${dataset.name} ${dLong >= 0 ? 'increased' : 'decreased'} by ${formatDatasetValue(Math.abs(dLong), dataset, true, 'value')} between ${firstPt.label} and ${curPt.label}.`);
        }
      } else {
        const dLong = curPt.val - firstPt.val;
        out.push(`${dataset.name} shifted by ${dLong >= 0 ? '+' : '-'}${stripTrailingZeros(Math.abs(dLong).toFixed(2))} percentage points between ${firstPt.label} and ${curPt.label}.`);
      }
    }

    // 2. Intermediate milestone span (e.g. 2011 -> 2024) when >= 3 points exist
    if (curIdx >= 2) {
      const midPt = pts[Math.max(1, curIdx - 2)];
      if (midPt && midPt.label !== firstPt.label && midPt.label !== prevPt.label) {
        const dMid = curPt.val - midPt.val;
        if (isPct) {
          out.push(`Changed by ${dMid >= 0 ? '+' : '-'}${stripTrailingZeros(Math.abs(dMid).toFixed(2))} pp between ${midPt.label} and ${curPt.label}.`);
        } else {
          const verb = dMid >= 0 ? 'Added' : 'Declined by';
          out.push(`${verb} ${formatDatasetValue(Math.abs(dMid), dataset, true, 'value')} between ${midPt.label} and ${curPt.label}.`);
        }
      }
    }

    // 3. Most recent single-period step
    if (prevPt && prevPt.label !== curPt.label) {
      const dStep = curPt.val - prevPt.val;
      if (isPct) {
        out.push(`${dStep >= 0 ? 'Rose' : 'Fell'} by ${dStep >= 0 ? '+' : '-'}${stripTrailingZeros(Math.abs(dStep).toFixed(2))} pp between ${prevPt.label} and ${curPt.label}.`);
      } else {
        const pctTxt = prevPt.val > 0
          ? ` (${dStep >= 0 ? '+' : '-'}${stripTrailingZeros(Math.abs((dStep / prevPt.val) * 100).toFixed(2))}%)`
          : '';
        out.push(`${dStep >= 0 ? 'Increased' : 'Decreased'} by ${formatDatasetValue(Math.abs(dStep), dataset, true, 'value')}${pctTxt} between ${prevPt.label} and ${curPt.label}.`);
      }
    }

    return out.slice(0, 3);
  }

  // ---------- Parliamentary & Assembly Constituency Helpers ----------
  function findConstituencyKeyDatasets(preferredPeriod = '', targetMode = currentGeoMode()) {
    const hasPref = Boolean(preferredPeriod && preferredPeriod !== 'all' && preferredPeriod !== 'Static');
    const gMode = targetMode === 'assembly' ? 'assembly' : 'constituencies';
    const rawList = datasetsForMode(gMode);
    const byNorm = rawList.map((d) => ({ d, n: normalizeCategoryKey(d.name), slug: String(d.slug || '').toLowerCase() }));
    const poolPref = hasPref ? byNorm.filter((x) => datasetHasPeriod(x.d, preferredPeriod)) : byNorm;
    const pick = (...fns) => {
      if (hasPref) {
        for (const fn of fns) {
          const hit = poolPref.find(fn);
          if (hit) return hit.d;
        }
      }
      for (const fn of fns) {
        const hit = byNorm.find(fn);
        if (hit) return hit.d;
      }
      return null;
    };

    const partyDs = pick(
      (x) => x.d.valueType === 'categorical' && /\bwinner\b.*\bparty\b.*\bname\b/.test(x.n),
      (x) => x.d.valueType === 'categorical' && /\bwinner\b.*\bparty\b/.test(x.n),
      (x) => x.d.valueType === 'categorical' && /\bruling\b.*\bparty\b/.test(x.n),
      (x) => x.d.valueType === 'categorical' && /\bparty\b/.test(x.n) && !x.n.includes('runner') && !x.n.includes('symbol')
    );

    const partyCodeDs = pick(
      (x) => x.d.valueType === 'categorical' && /\bwinner\b.*\bparty\b.*\b(abbr|abbreviation|code)\b/.test(x.n),
      (x) => x.d.valueType === 'categorical' && /\bparty\b.*\b(abbr|abbreviation|code)\b/.test(x.n) && !x.n.includes('runner')
    );

    const marginPctDs = pick(
      (x) => x.d.valueType === 'numeric' && x.n.includes('margin') && (x.slug.includes('pct') || x.d.unit === '%' || x.n.includes('percent'))
    );

    const marginAbsDs = pick(
      (x) => x.d.valueType === 'numeric' && x.n.includes('margin') && !(x.slug.includes('pct') || x.d.unit === '%' || x.n.includes('percent'))
    );

    const turnoutDs = pick(
      (x) => x.d.valueType === 'numeric' && (x.n.includes('turnout') || /\bpoll(?:ing)?\s*(?:pct|percent|%)/.test(x.n))
    );

    const validVotesDs = pick(
      (x) => x.d.valueType === 'numeric' && !(x.slug.includes('pct') || x.d.unit === '%' || x.n.includes('over total')) && /^(?:total\s*)?valid\s*votes$|^total\s*votes\s*polled(?:\s*in\s*(?:the\s*)?constituency)?$/.test(x.n)
    );

    const electorsDs = pick(
      (x) => x.d.valueType === 'numeric' && (x.n.includes('elector') || x.n.includes('total voter') || x.n.includes('registered voter'))
    );

    return { partyDs, partyCodeDs, marginPctDs, marginAbsDs, turnoutDs, validVotesDs, electorsDs };
  }

  function ensureConstituencySummarySeriesLoaded(preferredPeriod = '') {
    const gMode = currentGeoMode() === 'assembly' ? 'assembly' : 'constituencies';
    const keys = findConstituencyKeyDatasets(preferredPeriod, gMode);
    const needed = [keys.partyDs, keys.partyCodeDs, keys.marginPctDs, keys.marginAbsDs, keys.turnoutDs, keys.validVotesDs, keys.electorsDs]
      .filter((d) => d && !d.series);
    if (!needed.length || state._pcSeriesLoading) return;
    state._pcSeriesLoading = true;
    Promise.all(needed.map((d) => ensureSeriesLoaded(d)))
      .then(() => {
        state._pcSeriesLoading = false;
        if (state.detailsOpen && (state.view === 'constituencies' || (state.view === 'assembly' && state.assemblyState))) {
          renderDetailsDropdown();
        }
      })
      .catch(() => {
        state._pcSeriesLoading = false;
      });
  }

  function getConstituencyPeriodInfo(ds, preferredPeriod) {
    if (!ds) return { periodLabel: '', values: {}, nationalValue: null, source: '' };
    const series = ds.series;
    if (series && series.periodMap) {
      let pKey = '';
      if (preferredPeriod && preferredPeriod !== 'all' && preferredPeriod !== 'Static') {
        if (series.periodMap[preferredPeriod]) {
          pKey = preferredPeriod;
        } else if (series.periods && series.periods.length === 1 && series.periods[0].label === 'Static') {
          pKey = 'Static';
        } else {
          return { periodLabel: preferredPeriod, values: {}, nationalValue: null, source: '' };
        }
      } else {
        pKey = (series.periods && series.periods.length) ? series.periods[series.periods.length - 1].label : '';
      }
      const meta = pKey ? series.periodMap[pKey] : null;
      if (meta) {
        return {
          periodLabel: pKey,
          values: meta.values || {},
          nationalValue: meta.national_value != null ? meta.national_value : null,
          source: meta.source || ds.defaultSource || ''
        };
      }
    }
    if (preferredPeriod && preferredPeriod !== 'all' && preferredPeriod !== 'Static' && ds.year && ds.year !== preferredPeriod && ds.year !== 'Static') {
      return { periodLabel: preferredPeriod, values: {}, nationalValue: null, source: '' };
    }
    return {
      periodLabel: ds.year || '',
      values: ds.values || {},
      nationalValue: null,
      source: ds.defaultSource || ''
    };
  }

  function resolvePartyColorForLabel(label, partyDs, codeFallback = '') {
    const indMap = partyDs && partyDs.categoryColors;
    const nKey = normalizeCategoryKey(label);
    const cKey = normalizeCategoryKey(codeFallback);
    return (
      (indMap && indMap[label]) ||
      (codeFallback && indMap && indMap[codeFallback]) ||
      state.globalCategoryColors[nKey] ||
      (cKey && state.globalCategoryColors[cKey]) ||
      lookupPartyDefaultColor(label) ||
      (codeFallback && lookupPartyDefaultColor(codeFallback)) ||
      '#14b8a6'
    );
  }

  function computeTurnoutSummary(ctx, preferredPeriod, keys) {
    if (keys.turnoutDs) {
      const info = getConstituencyPeriodInfo(keys.turnoutDs, preferredPeriod);
      const validInfo = keys.validVotesDs ? getConstituencyPeriodInfo(keys.validVotesDs, preferredPeriod) : null;
      const rows = [];
      let wSum = 0;
      let wDen = 0;
      let sSum = 0;
      ctx.features.forEach((f) => {
        const fid = featureId(ctx.mode, f);
        const raw = info.values[fid];
        const v = raw != null && raw !== '' ? Number(raw) : NaN;
        if (!Number.isFinite(v)) return;
        rows.push({ f, fid, name: featureName(ctx.mode, f), state: featureParentState(ctx.mode, f), v });
        sSum += v;
        if (validInfo && validInfo.values[fid] != null) {
          const vv = Number(validInfo.values[fid]);
          if (Number.isFinite(vv) && vv > 0) {
            wSum += v * vv;
            wDen += vv;
          }
        }
      });
      const nat = info.nationalValue != null && Number.isFinite(Number(info.nationalValue))
        ? Number(info.nationalValue)
        : (wDen > 0 ? wSum / wDen : (rows.length ? sSum / rows.length : null));
      return {
        available: rows.length > 0,
        overallPct: nat,
        note: info.nationalValue != null ? 'Official national' : (wDen > 0 ? `Weighted (${rows.length} seats)` : `Avg (${rows.length} seats)`),
        rows,
        ds: keys.turnoutDs
      };
    }
    if (keys.validVotesDs && keys.electorsDs) {
      const vInfo = getConstituencyPeriodInfo(keys.validVotesDs, preferredPeriod);
      const eInfo = getConstituencyPeriodInfo(keys.electorsDs, preferredPeriod);
      const rows = [];
      let totV = 0;
      let totE = 0;
      ctx.features.forEach((f) => {
        const fid = featureId(ctx.mode, f);
        const vv = Number(vInfo.values[fid]);
        const ee = Number(eInfo.values[fid]);
        if (Number.isFinite(vv) && Number.isFinite(ee) && ee > 0) {
          totV += vv;
          totE += ee;
          rows.push({ f, fid, name: featureName(ctx.mode, f), state: featureParentState(ctx.mode, f), v: (vv / ee) * 100 });
        }
      });
      return {
        available: rows.length > 0,
        overallPct: totE > 0 ? (totV / totE) * 100 : null,
        note: `Total votes / electors (${rows.length} seats)`,
        rows,
        ds: { valueType: 'numeric', unit: '%', displayFormat: 'percent' }
      };
    }
    return { available: false, overallPct: null, note: '', rows: [], ds: null };
  }

  const PC_PARTY_IDENTITY_EQUIV = {
    'inc': 'inc',
    'inc i': 'inc',
    'inci': 'inc',
    'indian national congress': 'inc',
    'indian national congress i': 'inc',
    'cpm': 'cpim',
    'cpi m': 'cpim',
    'cpim': 'cpim',
    'communist party of india marxist': 'cpim',
    'adk': 'aiadmk',
    'admk': 'aiadmk',
    'aiadmk': 'aiadmk',
    'all india anna dravida munnetra kazhagam': 'aiadmk',
    'mul': 'iuml',
    'iuml': 'iuml',
    'indian union muslim league': 'iuml',
    'wbtc': 'aitc',
    'tmc': 'aitc',
    'aitc': 'aitc',
    'all india trinamool congress': 'aitc',
    'fbl': 'aifb',
    'aifb': 'aifb',
    'all india forward bloc': 'aifb',
    'mim': 'aimim',
    'aimim': 'aimim',
    'all india majlis e ittehadul muslimeen': 'aimim',
    'trs': 'brs',
    'brs': 'brs',
    'telangana rashtra samithi': 'brs',
    'bharat rashtra samithi': 'brs',
    'aaap': 'aap',
    'aap': 'aap',
    'aam aadmi party': 'aap',
    'ajsu party': 'ajsup',
    'ajsu': 'ajsup',
    'ajsup': 'ajsup',
    'rltp': 'rlp',
    'rlp': 'rlp',
    'rashtriya loktantrik party': 'rlp',
    'bhrtadvsip': 'bap',
    'bap': 'bap',
    'bharat adivasi party': 'bap',
    'independent': 'ind',
    'independents': 'ind',
    'ind': 'ind'
  };

  function resolveConstPartyMeta(rawCode, rawName, yrNum = 2024, pDs = null) {
    const rawC = String(rawCode || '').trim();
    const rawN = String(rawName || '').trim();
    const cKey = normalizeCategoryKey(rawC);
    const nKey = normalizeCategoryKey(rawN);

    // Disambiguate historical JNP (Janata Party) vs modern JnP (Janasena Party)
    if ((cKey === 'jnp' && !nKey.includes('janasena') && (rawC === 'JNP' || (yrNum && yrNum < 2010))) || nKey === 'janata party') {
      return {
        canonKey: 'jnp_janata',
        code: 'JNP',
        name: 'Janata Party',
        color: '#43A047',
        isInd: false
      };
    }
    if (nKey === 'janasena party' || cKey === 'jsp' || rawC === 'JnP' || (cKey === 'jnp' && (!yrNum || yrNum >= 2010))) {
      return {
        canonKey: 'jsp_janasena',
        code: rawC === 'JSP' ? 'JSP' : 'JnP',
        name: 'Janasena Party',
        color: '#F44336',
        isInd: false
      };
    }

    const mappedEq = PC_PARTY_IDENTITY_EQUIV[cKey] || PC_PARTY_IDENTITY_EQUIV[nKey];
    const lookupKey = cKey || nKey;
    const defName = PARTY_NAME_BY_KEY[cKey] || PARTY_NAME_BY_KEY[nKey] || (mappedEq ? PARTY_NAME_BY_KEY[mappedEq] : '') || '';
    const defCode = PARTY_CODE_BY_KEY[cKey] || PARTY_CODE_BY_KEY[nKey] || (mappedEq ? PARTY_CODE_BY_KEY[mappedEq] : '') || '';
    const canonKey = mappedEq || (defName ? normalizeCategoryKey(defName) : '') || (defCode ? normalizeCategoryKey(defCode) : '') || lookupKey || 'unknown';
    const isInd = canonKey === 'ind';
    const dispName = defName || rawN || rawC || 'Unknown';
    const dispCode = rawC || defCode || dispName;
    const color = isInd
      ? '#94A3B8'
      : resolvePartyColorForLabel(dispName, pDs, rawC || defCode || rawN);

    return { canonKey, code: dispCode, name: dispName, color, isInd };
  }

  function buildParliamentSemicirclePositions(totalSeats) {
    if (!totalSeats || totalSeats <= 0) return { dots: [], dotR: 3 };
    const cx = 190;
    const cy = 176;
    const rOuter = 165;
    const rInner = totalSeats >= 300 ? 74 : (totalSeats >= 80 ? 70 : 62);
    const numRows = Math.max(2, Math.min(11, Math.round(Math.sqrt(totalSeats / 4.4))));
    const dr = numRows > 1 ? (rOuter - rInner) / (numRows - 1) : 0;

    const radii = [];
    let radSum = 0;
    for (let k = 0; k < numRows; k++) {
      const r = rInner + k * dr;
      radii.push(r);
      radSum += r;
    }

    // Allocate seat counts per concentric ring proportionally to radius
    const rawCounts = radii.map((r) => (r / Math.max(1, radSum)) * totalSeats);
    const counts = rawCounts.map((c) => Math.max(1, Math.floor(c)));
    let diff = totalSeats - counts.reduce((a, b) => a + b, 0);
    if (diff > 0) {
      const order = rawCounts.map((c, i) => ({ i, rem: c - counts[i] })).sort((a, b) => b.rem - a.rem);
      let idx = 0;
      while (diff > 0) {
        counts[order[idx % order.length].i]++;
        diff--;
        idx++;
      }
    } else if (diff < 0) {
      const order = rawCounts.map((c, i) => ({ i, rem: counts[i] - c })).sort((a, b) => b.rem - a.rem);
      let idx = 0;
      while (diff < 0) {
        const ti = order[idx % order.length].i;
        if (counts[ti] > 1) {
          counts[ti]--;
          diff++;
        }
        idx++;
      }
    }

    const minSpacingRing = dr > 0 ? dr : 16;
    let minArcStep = minSpacingRing;
    const pts = [];
    for (let k = 0; k < numRows; k++) {
      const r = radii[k];
      const n = counts[k];
      const arcPad = Math.min(0.055, (Math.PI / Math.max(2, n)) * 0.25);
      const span = Math.PI - 2 * arcPad;
      if (n > 1) {
        minArcStep = Math.min(minArcStep, (r * span) / (n - 1));
      }
      for (let j = 0; j < n; j++) {
        const theta = n === 1 ? Math.PI / 2 : (Math.PI - arcPad - (j / (n - 1)) * span);
        pts.push({
          theta,
          r,
          x: Number((cx + r * Math.cos(theta)).toFixed(2)),
          y: Number((cy - r * Math.sin(theta)).toFixed(2))
        });
      }
    }

    // Sort left-to-right across angular sectors so parties form clean wedges across rows
    pts.sort((a, b) => (b.theta - a.theta) || (b.r - a.r));
    const minDotR = totalSeats > 1000 ? 1.15 : 2.4;
    const dotR = Number(Math.max(minDotR, Math.min(5.2, Math.min(minSpacingRing, minArcStep) * 0.34)).toFixed(2));
    return { dots: pts, dotR };
  }

  function renderParliamentaryOverviewHtml(ctx, activeDs) {
    const gMode = ctx.mode === 'assembly' ? 'assembly' : 'constituencies';
    const isAllIndiaAc = gMode === 'assembly' && !state.assemblyState;
    const modeDatasets = datasetsForMode(gMode);
    if (!modeDatasets.length) {
      if (isAllIndiaAc) {
        return `
          <div class="detail-empty-box" style="margin-bottom:10px;">
            <strong>No Assembly election data uploaded yet</strong>
            Upload State Assembly datasets in the <b>Database</b> tab, or choose any state below to inspect its seats.
          </div>` + renderAssemblyPickerOverviewHtml();
      }
      return `
        <div class="detail-empty-box">
          <strong>No election data uploaded yet</strong>
          ${gMode === 'assembly'
            ? `Upload Assembly datasets for <b>${escapeHtml(state.assemblyState || 'this state')}</b> in the <b>Database</b> tab to populate the Vidhan Sabha overview.`
            : 'Upload constituency datasets in the <b>Database</b> tab to populate the Parliamentary overview.'}
        </div>`;
    }

    let bundle = null;
    if (gMode === 'assembly') {
      const bKey = isAllIndiaAc ? '__india__' : canonicalStateKey(state.assemblyState);
      bundle = state.assemblyHoverBundles[bKey] || null;
      if (!bundle) {
        ensureAssemblyHoverBundle(isAllIndiaAc ? '__india__' : state.assemblyState).then((loaded) => {
          if (loaded && state.detailsOpen && currentGeoMode() === 'assembly' && !(state.pinnedSelection || state.hoverPreview)) {
            renderDetailsDropdown();
          }
        });
        return `<div class="pc-empty-note" style="padding:18px 4px;text-align:center;">Loading election overview...</div>`;
      }
    } else {
      const delim = isPre2008ConstituenciesActive() ? 'pre2008' : 'modern';
      bundle = state.constHoverBundles[delim] || null;
      if (!bundle) {
        ensureConstituencyHoverBundle(delim).then((loaded) => {
          if (loaded && state.detailsOpen && currentGeoMode() === 'constituencies' && !(state.pinnedSelection || state.hoverPreview)) {
            renderDetailsDropdown();
          }
        });
        return `<div class="pc-empty-note" style="padding:18px 4px;text-align:center;">Loading election overview...</div>`;
      }
    }

    const yf = state.yearFilterByMode[gMode];
    let yr = (yf && yf !== 'all' && yf !== 'Static')
      ? yf
      : ((activeDs && activeDs.year && activeDs.year !== 'Static') ? activeDs.year : (activeConstituencyEraPeriod() || ''));
    const allPeriods = (bundle.periods || []).slice().sort((a, b) => (a.sort || 0) - (b.sort || 0));
    if (!yr && allPeriods.length) {
      const latestWithWinners = allPeriods.slice().reverse().find((p) => Number(p.winner_count || 0) > 0) || allPeriods[allPeriods.length - 1];
      yr = latestWithWinners ? latestWithWinners.label : '';
    }
    const yrNum = extractPeriodYear(yr, 2024) || 2024;

    if (state._pcActiveYear && state._pcActiveYear !== yr) {
      state.pcPinnedPartyKey = '';
      state.pcHoverPartyKey = '';
      state.pcHoverSeatFid = '';
    }
    state._pcActiveYear = yr;

    const keys = findConstituencyKeyDatasets(yr === 'Latest' ? '' : yr, gMode);
    const partyColorDs = keys.partyDs || keys.partyCodeDs;
    const acMetaList = isAllIndiaAc ? getAssemblyMetaList() : [];
    const acMeta = (gMode === 'assembly' && !isAllIndiaAc) ? getAssemblyMetaItem(state.assemblyState) : null;
    const totalSeats = isAllIndiaAc
      ? (acMetaList.reduce((s, m) => s + (m.totalSeats || 0), 0) || ctx.features.length)
      : ((acMeta && acMeta.totalSeats) ? acMeta.totalSeats : ctx.features.length);

    const minWinnersForFull = isAllIndiaAc ? 1 : (gMode === 'assembly' ? Math.max(5, Math.floor(totalSeats * 0.25)) : 100);
    const electionPeriods = allPeriods.filter((p) => !p.is_latest_composite && Number(p.winner_count || 0) >= minWinnersForFull);
    const curPeriodMeta = allPeriods.find((p) => p.label === yr) || null;
    const curElecIdx = electionPeriods.findIndex((p) => p.label === yr);
    const prevPeriodMeta = curElecIdx > 0 ? electionPeriods[curElecIdx - 1] : null;

    // Aggregate current election seats & weighted turnout from ctx.features
    const byParty = {};
    const unresolvedSeats = [];
    const seatPartyByFid = {};
    let reportingSeats = 0;
    let sumVoters = 0;
    let sumElecForVoters = 0;
    let sumValid = 0;
    let sumElecForValid = 0;
    let turnoutReporting = 0;
    let contestedSeats = 0;

    const prevSeatsByParty = {};

    ctx.features.forEach((f) => {
      const fid = featureId(gMode, f);
      const name = featureName(gMode, f);
      const st = featureParentState(gMode, f);
      const locObj = bundle.by_location ? bundle.by_location[fid] : null;
      const rec = (locObj && locObj.records && yr) ? locObj.records[yr] : null;
      const ctype = (rec && rec.ctype) || (locObj && locObj.ctype) || (f.properties && (f.properties.ac_category || f.properties.pc_category)) || '';

      if (rec && !rec.uncontested) {
        contestedSeats++;
        let elec = Number(rec.electors);
        const vv = Number(rec.valid_votes);
        const tv = Number(rec.total_voters);
        const tp = Number(rec.turnout_pct);
        if (!(Number.isFinite(elec) && elec > 0) && Number.isFinite(tp) && tp > 0) {
          const basisVotes = (Number.isFinite(tv) && tv > 0) ? tv : ((Number.isFinite(vv) && vv > 0) ? vv : 0);
          if (basisVotes > 0) elec = basisVotes / (tp / 100);
        }
        if (Number.isFinite(elec) && elec > 0) {
          if (Number.isFinite(tv) && tv > 0) {
            sumVoters += tv;
            sumElecForVoters += elec;
            turnoutReporting++;
          } else if (Number.isFinite(tp) && tp > 0) {
            sumVoters += (tp / 100) * elec;
            sumElecForVoters += elec;
            turnoutReporting++;
          }
          if (Number.isFinite(vv) && vv > 0) {
            sumValid += vv;
            sumElecForValid += elec;
          }
        }
      }

      if (rec && (rec.w_party || rec.w_party_name)) {
        reportingSeats++;
        const pm = resolveConstPartyMeta(rec.w_party, rec.w_party_name, yrNum, partyColorDs);
        seatPartyByFid[fid] = pm.canonKey;
        if (!byParty[pm.canonKey]) {
          byParty[pm.canonKey] = {
            canonKey: pm.canonKey,
            code: pm.code,
            name: pm.name,
            color: pm.color,
            isInd: pm.isInd,
            seats: 0,
            votes: 0,
            hasVotes: false,
            codeCounts: {},
            seatItems: []
          };
        }
        const b = byParty[pm.canonKey];
        b.seats++;
        b.codeCounts[pm.code] = (b.codeCounts[pm.code] || 0) + 1;
        b.seatItems.push({
          fid,
          name,
          state: st,
          ctype,
          candName: rec.w_name || '',
          partyCode: pm.code,
          partyName: pm.name,
          canonKey: pm.canonKey,
          color: pm.color,
          uncontested: Boolean(rec.uncontested),
          isMissing: false
        });
      } else {
        unresolvedSeats.push({
          fid,
          name,
          state: st,
          ctype,
          candName: '',
          partyCode: '—',
          partyName: 'Result unavailable',
          canonKey: '__missing__',
          color: document.documentElement.getAttribute('data-theme') === 'light' ? '#CBD5E1' : '#526477',
          uncontested: false,
          isMissing: true
        });
      }

      if (prevPeriodMeta && locObj && locObj.records && locObj.records[prevPeriodMeta.label]) {
        const pRec = locObj.records[prevPeriodMeta.label];
        if (pRec && (pRec.w_party || pRec.w_party_name)) {
          const prevYrNum = extractPeriodYear(prevPeriodMeta.label, yrNum - 5) || (yrNum - 5);
          const pMeta = resolveConstPartyMeta(pRec.w_party, pRec.w_party_name, prevYrNum, partyColorDs);
          prevSeatsByParty[pMeta.canonKey] = (prevSeatsByParty[pMeta.canonKey] || 0) + 1;
        }
      }
    });

    state._pcSeatPartyByFid = seatPartyByFid;

    // Candidate-level national/state vote shares (only when scope matches total election unit and verified complete candidate votes exist)
    const isFilteredScope = (gMode === 'constituencies' && Boolean(state.stateFilter || state.regionFilter))
      || (gMode === 'assembly' && Boolean(state.regionFilter));
    const hasVoteShares = Boolean(!isFilteredScope && curPeriodMeta && curPeriodMeta.has_candidate_votes && Number(curPeriodMeta.total_candidate_votes) > 0 && curPeriodMeta.party_votes);
    const totalCandVotes = hasVoteShares ? Number(curPeriodMeta.total_candidate_votes) : 0;

    if (hasVoteShares) {
      Object.entries(curPeriodMeta.party_votes).forEach(([rawP, vNum]) => {
        const v = Number(vNum || 0);
        if (!Number.isFinite(v) || v <= 0) return;
        const pm = resolveConstPartyMeta(rawP, '', yrNum, partyColorDs);
        if (!byParty[pm.canonKey]) {
          byParty[pm.canonKey] = {
            canonKey: pm.canonKey,
            code: pm.code,
            name: pm.name,
            color: pm.color,
            isInd: pm.isInd,
            seats: 0,
            votes: 0,
            hasVotes: true,
            codeCounts: { [pm.code]: 1 },
            seatItems: []
          };
        }
        byParty[pm.canonKey].votes += v;
        byParty[pm.canonKey].hasVotes = true;
      });
    }

    // Normalize display codes using predominant code in the active election
    const partyList = Object.values(byParty).map((p) => {
      const bestCodeEntry = Object.entries(p.codeCounts || {}).sort((a, b) => b[1] - a[1])[0];
      const bestCode = (bestCodeEntry && bestCodeEntry[0]) || p.code;
      const prevSeats = prevPeriodMeta ? (prevSeatsByParty[p.canonKey] || 0) : null;
      const change = prevPeriodMeta ? (p.seats - prevSeats) : null;
      const votePct = (hasVoteShares && totalCandVotes > 0) ? (p.votes / totalCandVotes) * 100 : null;
      return { ...p, code: bestCode, prevSeats, change, votePct };
    });

    // Weighted national voter turnout (votes polled / registered electors across contested seats with valid data)
    let weightedTurnout = null;
    if (sumElecForVoters > 0) weightedTurnout = (sumVoters / sumElecForVoters) * 100;
    else if (sumElecForValid > 0) weightedTurnout = (sumValid / sumElecForValid) * 100;

    // Biggest Single Party (excluding Independents if named parties won, handling ties)
    const seatWinners = partyList.filter((p) => p.seats > 0).sort((a, b) => (b.seats - a.seats) || ((b.votePct || 0) - (a.votePct || 0)) || a.code.localeCompare(b.code));
    const maxWon = seatWinners.length ? seatWinners[0].seats : 0;
    const tiedWinners = maxWon > 0 ? seatWinners.filter((p) => p.seats === maxWon) : [];

    // 1. KPI SECTION
    let html = `<div class="pc-nat-overview">`;
    html += `<div class="pc-kpi-grid">`;
    html += `
      <div class="pc-kpi-card">
        <span class="pc-kpi-lbl">Total Seats</span>
        <span class="pc-kpi-num">${totalSeats}</span>
        ${(reportingSeats > 0 && reportingSeats < totalSeats)
          ? `<span class="pc-kpi-sub">${reportingSeats} reporting · ${totalSeats - reportingSeats} missing</span>`
          : (reportingSeats === 0 ? `<span class="pc-kpi-sub">No results for ${escapeHtml(yr || 'period')}</span>` : '')}
      </div>
      <div class="pc-kpi-card">
        <span class="pc-kpi-lbl">Voter Turnout</span>
        <span class="pc-kpi-num ${weightedTurnout == null ? 'is-muted' : ''}">${weightedTurnout != null ? `${weightedTurnout.toFixed(2)}%` : '—'}</span>
        ${(weightedTurnout != null && contestedSeats > 0 && turnoutReporting < contestedSeats)
          ? `<span class="pc-kpi-sub">${turnoutReporting} of ${contestedSeats} reporting</span>`
          : (weightedTurnout == null ? `<span class="pc-kpi-sub">Unavailable</span>` : '')}
      </div>
      <div class="pc-kpi-card is-wide">
        <span class="pc-kpi-lbl">Biggest Single Party</span>
        ${tiedWinners.length === 1 ? `
          <div class="pc-kpi-party-row">
            <span class="pc-kpi-party-dot" style="background:${escapeHtml(tiedWinners[0].color)}"></span>
            <span class="pc-kpi-party-name" title="${escapeHtml(tiedWinners[0].name)}">${escapeHtml(tiedWinners[0].name)}${tiedWinners[0].code && tiedWinners[0].code !== tiedWinners[0].name ? ` (${escapeHtml(tiedWinners[0].code)})` : ''}</span>
          </div>
          <span class="pc-kpi-sub">${tiedWinners[0].seats} ${tiedWinners[0].seats === 1 ? 'seat' : 'seats'} · ${((tiedWinners[0].seats / Math.max(1, totalSeats)) * 100).toFixed(2)}% of seats</span>
        ` : (tiedWinners.length > 1 ? `
          <div class="pc-kpi-party-row">
            ${tiedWinners.slice(0, 3).map((t) => `<span class="pc-kpi-party-dot" style="background:${escapeHtml(t.color)}"></span>`).join('')}
            <span class="pc-kpi-party-name">Tied: ${escapeHtml(tiedWinners.map((t) => t.code || t.name).join(' · '))}</span>
          </div>
          <span class="pc-kpi-sub">${maxWon} seats each · ${((maxWon / Math.max(1, totalSeats)) * 100).toFixed(2)}% of seats</span>
        ` : `
          <span class="pc-kpi-num is-muted" style="margin-top:6px;">No party results</span>
        `)}
      </div>`;
    html += `</div>`;

    // 2. INTERACTIVE PARLIAMENT SEMICIRCLE
    const hemiGroups = seatWinners
      .filter((p) => !p.isInd)
      .concat(seatWinners.filter((p) => p.isInd));
    const orderedSeats = [];
    hemiGroups.forEach((grp) => {
      grp.seatItems.slice().sort((a, b) => a.name.localeCompare(b.name)).forEach((item) => {
        orderedSeats.push(item);
      });
    });
    unresolvedSeats.forEach((u) => orderedSeats.push(u));
    state._pcSeatLookup = orderedSeats;

    const hemiGeom = buildParliamentSemicirclePositions(orderedSeats.length || totalSeats);
    const activePartyKey = state.pcHoverPartyKey || state.pcPinnedPartyKey;
    const hasAlliances = Boolean(curPeriodMeta && curPeriodMeta.has_alliances);
    if (!hasAlliances && state.pcHemiMode === 'alliance') state.pcHemiMode = 'party';

    const circlesSvg = orderedSeats.slice(0, hemiGeom.dots.length).map((seat, idx) => {
      const pt = hemiGeom.dots[idx];
      const isDim = Boolean(activePartyKey && seat.canonKey !== activePartyKey);
      return `<circle class="pc-hemi-dot${isDim ? ' is-dim' : ''}" data-seat-idx="${idx}" data-seat-fid="${escapeHtml(seat.fid)}" data-party-key="${escapeHtml(seat.canonKey)}" cx="${pt.x}" cy="${pt.y}" r="${hemiGeom.dotR}" fill="${escapeHtml(seat.color)}"></circle>`;
    }).join('');

    html += `
      <div class="pc-nat-section">
        <div class="pc-nat-section-hdr">
          <span class="pc-nat-section-title">${gMode === 'assembly' ? 'Assembly' : 'Parliament'}</span>
          <div class="pc-hemi-toggle" role="group" aria-label="Legislative seating chart grouping mode">
            <button type="button" class="pc-hemi-toggle-btn ${state.pcHemiMode === 'party' ? 'active' : ''}" data-pc-hemi-mode="party">Party</button>
            <button type="button" class="pc-hemi-toggle-btn ${state.pcHemiMode === 'alliance' ? 'active' : ''}" data-pc-hemi-mode="alliance" ${!hasAlliances ? 'disabled title="Election-year alliance data unavailable"' : ''}>Alliance</button>
          </div>
        </div>
        <div class="pc-hemi-wrap" id="pc-hemi-wrap">
          <svg class="pc-hemi-svg" viewBox="0 0 380 186" aria-label="Lok Sabha Parliamentary Seating Chart">
            ${circlesSvg}
            <text x="190" y="152" class="pc-hemi-center-num">${totalSeats}</text>
            <text x="190" y="169" class="pc-hemi-center-lbl">seats</text>
          </svg>
          <div class="pc-hemi-tip hidden" id="pc-hemi-tip"></div>
        </div>
      </div>`;

    // 3. PARTY PERFORMANCE TABLE
    const sortCol = state.pcPartySortCol || 'seats';
    const sortDir = state.pcPartySortDir === 'asc' ? 'asc' : 'desc';
    const mult = sortDir === 'asc' ? 1 : -1;

    const tableRows = partyList
      .filter((p) => p.seats > 0 || (hasVoteShares && p.votes > 0))
      .slice()
      .sort((a, b) => {
        if (sortCol === 'change') {
          if (a.change == null && b.change == null) return b.seats - a.seats;
          if (a.change == null) return 1;
          if (b.change == null) return -1;
          return ((a.change - b.change) * mult) || (b.seats - a.seats);
        }
        if (sortCol === 'vote') {
          if (a.votePct == null && b.votePct == null) return b.seats - a.seats;
          if (a.votePct == null) return 1;
          if (b.votePct == null) return -1;
          return ((a.votePct - b.votePct) * mult) || (b.seats - a.seats);
        }
        return ((a.seats - b.seats) * mult) || ((b.votePct || 0) - (a.votePct || 0)) || a.code.localeCompare(b.code);
      });

    const visibleRows = state.pcShowAllParties ? tableRows : tableRows.slice(0, 6);
    const sortArrow = (col) => (sortCol === col ? (sortDir === 'desc' ? ' ↓' : ' ↑') : '');
    const pinnedParty = state.pcPinnedPartyKey ? tableRows.find((p) => p.canonKey === state.pcPinnedPartyKey) : null;

    html += `
      <div class="pc-nat-section">
        <div class="pc-nat-section-hdr">
          <span class="pc-nat-section-title">Party performance</span>
          ${pinnedParty ? `<button type="button" class="pc-perf-clear-pill" data-pc-clear-party="1">${escapeHtml(pinnedParty.code)} ×</button>` : ''}
        </div>
        ${visibleRows.length ? `
          <table class="pc-perf-table">
            <thead>
              <tr>
                <th>Party</th>
                <th class="is-sortable ${sortCol === 'seats' ? 'is-sorted' : ''}" data-pc-sort="seats">Seats${sortArrow('seats')}</th>
                <th class="is-sortable ${sortCol === 'change' ? 'is-sorted' : ''}" data-pc-sort="change">Change${sortArrow('change')}</th>
                <th class="is-sortable ${sortCol === 'vote' ? 'is-sorted' : ''}" data-pc-sort="vote">Vote %${sortArrow('vote')}</th>
              </tr>
            </thead>
            <tbody>
              ${visibleRows.map((p) => {
                const isPinned = state.pcPinnedPartyKey === p.canonKey;
                let chgTxt = '—';
                let chgCls = 'pc-chg-na';
                if (p.change != null) {
                  if (p.change > 0) {
                    chgTxt = `+${p.change}`;
                    chgCls = 'pc-chg-pos';
                  } else if (p.change < 0) {
                    chgTxt = `−${Math.abs(p.change)}`;
                    chgCls = 'pc-chg-neg';
                  } else {
                    chgTxt = '0';
                    chgCls = 'pc-chg-zero';
                  }
                }
                const voteTxt = p.votePct != null ? `${p.votePct.toFixed(1)}%` : '—';
                return `
                  <tr class="pc-perf-row${isPinned ? ' is-pinned' : ''}" data-party-key="${escapeHtml(p.canonKey)}" title="${escapeHtml(p.name)}">
                    <td>
                      <span class="pc-perf-party-cell">
                        <span class="pc-perf-dot" style="background:${escapeHtml(p.color)}"></span>
                        <span class="pc-perf-code">${escapeHtml(p.code)}</span>
                      </span>
                    </td>
                    <td class="pc-perf-seats">${p.seats}</td>
                    <td class="${chgCls}">${escapeHtml(chgTxt)}</td>
                    <td class="pc-perf-vote">${escapeHtml(voteTxt)}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
          ${tableRows.length > 6 ? `
            <button type="button" class="pc-view-all-btn" data-pc-toggle-all="1">
              ${state.pcShowAllParties ? 'Show less ↑' : 'View all parties →'}
            </button>` : ''}
        ` : `<div class="pc-empty-note">No party-level results available for ${escapeHtml(yr || 'this period')}.</div>`}
      </div>`;

    if (isAllIndiaAc) {
      html += `
        <details class="ac-jump-details">
          <summary class="ac-jump-summary">Browse by State / UT (${acMetaList.length})</summary>
          <div style="margin-top:8px;">${renderAssemblyPickerOverviewHtml()}</div>
        </details>`;
    }

    html += `</div>`;
    return html;
  }

  function renderConstituencyExtremesBlock(title, extKey, rows, ds, emptyHint) {
    const modeVal = (state.constituencyExtremesMode && state.constituencyExtremesMode[extKey]) || 'highest';
    const isLowest = modeVal === 'lowest';
    if (!rows || !rows.length) {
      return `
        <div class="an-section">
          <div class="an-section-hdr"><span class="an-section-title">${escapeHtml(title)}</span></div>
          <div class="pc-empty-note">${escapeHtml(emptyHint)}</div>
        </div>`;
    }
    const sortedDesc = rows.slice().sort((a, b) => b.v - a.v);
    const subset = isLowest ? sortedDesc.slice(-5).reverse() : sortedDesc.slice(0, 5);
    const minE = Math.min(0, ...subset.map((r) => r.v));
    const maxE = Math.max(0, ...subset.map((r) => r.v));
    const spanE = Math.max(1e-9, maxE - minE);
    const zeroPct = ((-minE) / spanE) * 100;

    return `
      <div class="an-section">
        <div class="an-section-hdr">
          <span class="an-section-title">${escapeHtml(title)}</span>
          <div class="segmented segmented-xs">
            <button type="button" class="seg-btn ${!isLowest ? 'active' : ''}" data-pc-ext="${escapeHtml(extKey)}" data-an-ext="highest">Highest 5</button>
            <button type="button" class="seg-btn ${isLowest ? 'active' : ''}" data-pc-ext="${escapeHtml(extKey)}" data-an-ext="lowest">Lowest 5</button>
          </div>
        </div>
        <div class="an-bars-list">${subset.map((r, i) => {
          const rk = isLowest ? (sortedDesc.length - i) : (i + 1);
          const pctStart = r.v >= 0 ? zeroPct : ((r.v - minE) / spanE) * 100;
          const pctW = Math.max(2, (Math.abs(r.v) / spanE) * 100);
          return `
            <div class="an-hbar-row" data-an-pin-fid="${escapeHtml(r.fid)}" title="${escapeHtml(`${r.name} (${r.state})`)}">
              <span class="an-hbar-rk">${rk}</span>
              <div class="an-hbar-mid">
                <span class="an-hbar-name">${escapeHtml(r.name)}</span>
                <div class="an-hbar-track"><div class="an-hbar-fill ${r.v < 0 ? 'is-neg' : ''}" style="left:${pctStart.toFixed(1)}%;width:${pctW.toFixed(1)}%"></div></div>
              </div>
              <span class="an-hbar-val">${escapeHtml(formatDatasetValue(r.v, ds, true, 'value'))}</span>
            </div>`;
        }).join('')}</div>
      </div>`;
  }

  function renderParliamentaryAnalysisHtml(ctx, activeDs) {
    const gMode = ctx.mode === 'assembly' ? 'assembly' : 'constituencies';
    const modeDatasets = datasetsForMode(gMode);
    if (!modeDatasets.length) {
      return `
        <div class="detail-empty-box">
          <strong>No constituency data uploaded</strong>
          ${gMode === 'assembly'
            ? `Upload Assembly datasets for <b>${escapeHtml(state.assemblyState || 'this state')}</b> in the <b>Database</b> tab to view Margin %, Margin Votes, and Turnout leaders.`
            : 'Upload constituency datasets in the <b>Database</b> tab to view Margin %, Margin Votes, and Turnout leaders.'}
        </div>`;
    }

    const yf = state.yearFilterByMode[gMode];
    const prefPeriod = (yf && yf !== 'all' && yf !== 'Static') ? yf : ((activeDs && activeDs.year) || '');
    ensureConstituencySummarySeriesLoaded(prefPeriod);
    const keys = findConstituencyKeyDatasets(prefPeriod, gMode);

    const buildRowsFromDs = (ds) => {
      if (!ds) return [];
      const info = getConstituencyPeriodInfo(ds, prefPeriod);
      const out = [];
      ctx.features.forEach((f) => {
        const fid = featureId(gMode, f);
        const raw = info.values[fid];
        const v = raw != null && raw !== '' ? Number(raw) : NaN;
        if (Number.isFinite(v)) {
          out.push({ f, fid, name: featureName(gMode, f), state: featureParentState(gMode, f), v });
        }
      });
      return out;
    };

    const marginPctRows = buildRowsFromDs(keys.marginPctDs);
    const marginAbsRows = buildRowsFromDs(keys.marginAbsDs);
    const turnoutSummary = computeTurnoutSummary(ctx, prefPeriod, keys);

    let html = '';
    html += renderConstituencyExtremesBlock(
      'Margin %',
      'marginPct',
      marginPctRows,
      keys.marginPctDs || { valueType: 'numeric', unit: '%' },
      keys.marginPctDs && state._pcSeriesLoading ? 'Loading Margin % data...' : 'Upload a Margin % column to view Highest 5 and Lowest 5.'
    );
    html += renderConstituencyExtremesBlock(
      'Margin (Votes)',
      'marginAbs',
      marginAbsRows,
      keys.marginAbsDs || { valueType: 'numeric', unit: '' },
      keys.marginAbsDs && state._pcSeriesLoading ? 'Loading Margin votes data...' : 'Upload a Margin (votes) column to view Highest 5 and Lowest 5.'
    );
    html += renderConstituencyExtremesBlock(
      'Voter Turnout %',
      'turnout',
      turnoutSummary.rows,
      turnoutSummary.ds || { valueType: 'numeric', unit: '%' },
      keys.turnoutDs && state._pcSeriesLoading ? 'Loading Voter Turnout % data...' : 'No Voter Turnout % dataset uploaded yet.'
    );
    return html;
  }

  function extractSeatParties(cachedLoc, partyDs) {
    const allItems = ((cachedLoc && cachedLoc.observations) || []).concat((cachedLoc && cachedLoc.descriptive) || []);
    const isPctItem = (x) => String(x.unit || '').trim() === '%' || String(x.slug || '').toLowerCase().includes('pct') || /%|percent/.test(String(x.name || '').toLowerCase());
    const findItem = (fn) => allItems.find(fn) || null;

    const totalValidItem =
      findItem((x) => !isPctItem(x) && /^(?:total\s*)?valid\s*votes$/.test(normalizeCategoryKey(x.name))) ||
      findItem((x) => !isPctItem(x) && /^total\s*votes\s*polled(?:\s*in\s*(?:the\s*)?constituency)?$/.test(normalizeCategoryKey(x.name)));
    let totalValidVotes = totalValidItem && totalValidItem.value != null && Number.isFinite(Number(totalValidItem.value))
      ? Number(totalValidItem.value)
      : null;

    const marginAbsItem = findItem((x) => !isPctItem(x) && /^margin$/.test(normalizeCategoryKey(x.name)));
    const marginPctItem = findItem((x) => isPctItem(x) && /\bmargin\b/.test(normalizeCategoryKey(x.name)));
    const turnoutItem = findItem((x) => /\bturnout\b/.test(normalizeCategoryKey(x.name)) && x.value != null && Number.isFinite(Number(x.value)));

    let marginRaw = marginAbsItem ? marginAbsItem.value : null;
    let marginPctRaw = marginPctItem ? marginPctItem.value : null;
    let turnoutRaw = turnoutItem ? turnoutItem.value : null;

    // Prefer dedicated multi-row seat_candidates when available
    const scRows = (cachedLoc && Array.isArray(cachedLoc.seat_candidates) && cachedLoc.seat_candidates.length)
      ? cachedLoc.seat_candidates
      : null;
    if (scRows) {
      const firstTvv = scRows.find((r) => r.total_valid_votes != null && r.total_valid_votes > 0);
      if (totalValidVotes == null && firstTvv) totalValidVotes = Number(firstTvv.total_valid_votes);
      const firstTo = scRows.find((r) => r.turnout_pct != null);
      if (turnoutRaw == null && firstTo) turnoutRaw = Number(firstTo.turnout_pct);

      const parties = scRows.map((c, idx) => {
        const ord = c.rank_pos > 0 ? c.rank_pos : (idx + 1);
        const role = ord === 1 ? 'Winner' : (ord === 2 ? 'Runner Up' : `#${ord}`);
        const lbl = c.party_name || c.party_code || c.candidate_name || 'Unknown';
        const votesNum = c.votes != null ? Number(c.votes) : null;
        const sharePct = c.vote_share_pct != null
          ? Number(c.vote_share_pct)
          : ((votesNum != null && totalValidVotes && totalValidVotes > 0) ? (votesNum / totalValidVotes) * 100 : null);
        return {
          key: `sc_${idx}`,
          role,
          order: ord,
          partyName: c.party_name || '',
          partyCode: c.party_code || '',
          candidate: c.candidate_name || '',
          votes: votesNum,
          gender: c.gender || '',
          category: c.social_category || '',
          symbol: c.party_symbol || '',
          color: resolvePartyColorForLabel(lbl, partyDs, c.party_code || ''),
          voteSharePct: sharePct
        };
      });

      if (marginRaw == null && parties.length >= 2 && parties[0].votes != null && parties[1].votes != null) {
        marginRaw = parties[0].votes - parties[1].votes;
      }
      if (marginPctRaw == null && marginRaw != null && totalValidVotes && totalValidVotes > 0) {
        marginPctRaw = (Number(marginRaw) / totalValidVotes) * 100;
      }
      return { parties, totalValidVotes, marginRaw, marginPctRaw, turnoutRaw };
    }

    // Group candidate/party slots dynamically: Winner, Runner Up, and any 2nd/3rd/4th... prefixes
    const slots = {};
    const ensureSlot = (slotKey, roleLabel, order) => {
      if (!slots[slotKey]) {
        slots[slotKey] = { key: slotKey, role: roleLabel, order, partyName: '', partyCode: '', candidate: '', votes: null, gender: '', category: '', symbol: '' };
      }
      return slots[slotKey];
    };

    allItems.forEach((item) => {
      const n = normalizeCategoryKey(item.name);
      let slotKey = null;
      let roleLabel = '';
      let order = 99;
      let rest = '';

      if (n.startsWith('winner ')) {
        slotKey = 'winner';
        roleLabel = 'Winner';
        order = 1;
        rest = n.slice(7);
      } else if (n.startsWith('runner up ') || n.startsWith('runnerup ')) {
        slotKey = 'runner_up';
        roleLabel = 'Runner Up';
        order = 2;
        rest = n.replace(/^runner\s*up\s+/, '');
      } else {
        const m = n.match(/^(2nd|second|3rd|third|4th|fourth|5th|fifth|6th|sixth)\s+(?:runner\s*up\s+)?(.+)$/);
        if (m) {
          const ordMap = { '2nd': 2, second: 2, '3rd': 3, third: 3, '4th': 4, fourth: 4, '5th': 5, fifth: 5, '6th': 6, sixth: 6 };
          order = ordMap[m[1]] || 9;
          slotKey = `pos_${order}`;
          roleLabel = order === 2 ? 'Runner Up' : `#${order}`;
          rest = m[2];
        } else if (/^party(?: name| abbr| code)?$|^ruling party$/.test(n)) {
          slotKey = 'winner';
          roleLabel = 'Winner';
          order = 1;
          rest = n.includes('abbr') || n.includes('code') ? 'party abbreviation' : 'party name';
        }
      }
      if (!slotKey) return;

      const s = ensureSlot(slotKey, roleLabel, order);
      const vStr = item.value != null ? String(item.value).trim() : '';
      if (!vStr) return;

      if (/^party\s*(?:abbr|abbreviation|code)$/.test(rest)) s.partyCode = vStr;
      else if (/^party(?:\s*name)?$/.test(rest)) s.partyName = vStr;
      else if (/^(?:party\s*)?symbol$/.test(rest)) s.symbol = vStr;
      else if (/^(?:candidate\s*)?name$|^candidate$/.test(rest)) s.candidate = vStr;
      else if (/gender/.test(rest)) s.gender = vStr;
      else if (/social\s*category|category/.test(rest)) s.category = vStr;
      else if (/vote/.test(rest) && Number.isFinite(Number(item.value))) s.votes = Number(item.value);
    });

    const parties = Object.values(slots)
      .filter((s) => s.partyName || s.partyCode || s.candidate || s.votes != null)
      .sort((a, b) => a.order - b.order || ((b.votes || 0) - (a.votes || 0)));

    parties.forEach((p) => {
      const lbl = p.partyName || p.partyCode || p.candidate || 'Unknown';
      p.color = resolvePartyColorForLabel(lbl, partyDs, p.partyCode);
      p.voteSharePct = (p.votes != null && totalValidVotes && totalValidVotes > 0)
        ? (p.votes / totalValidVotes) * 100
        : null;
    });

    return { parties, totalValidVotes, marginRaw, marginPctRaw, turnoutRaw };
  }

  function renderConstituencySeatAnalysisHtml(target, cachedLoc, activeDs) {
    const gMode = (target && target.mode === 'assembly') ? 'assembly' : 'constituencies';
    const keys = findConstituencyKeyDatasets('', gMode);
    const partyDs = keys.partyDs || keys.partyCodeDs || activeDs;
    const seat = extractSeatParties(cachedLoc, partyDs);

    let html = '';
    if (seat.totalValidVotes != null || seat.marginRaw != null || seat.marginPctRaw != null || seat.turnoutRaw != null) {
      html += `<div class="pc-summary-grid">`;
      if (seat.marginRaw != null || seat.marginPctRaw != null) {
        const mTxt = seat.marginRaw != null ? formatCleanNumber(Number(seat.marginRaw), 0) : '';
        const mpTxt = seat.marginPctRaw != null ? `${stripTrailingZeros(Number(seat.marginPctRaw).toFixed(2))}%` : '';
        html += `
          <div class="pc-stat-tile">
            <span class="pc-stat-lbl">Victory Margin</span>
            <span class="pc-stat-val">${escapeHtml(mpTxt || mTxt)}</span>
            ${mpTxt && mTxt ? `<span class="pc-stat-sub">${escapeHtml(mTxt)} votes</span>` : ''}
          </div>`;
      }
      if (seat.totalValidVotes != null) {
        html += `
          <div class="pc-stat-tile">
            <span class="pc-stat-lbl">Total Valid Votes</span>
            <span class="pc-stat-val">${escapeHtml(formatCompactIndianNumber(seat.totalValidVotes, ''))}</span>
            <span class="pc-stat-sub">${escapeHtml(formatCleanNumber(seat.totalValidVotes, 0))}</span>
          </div>`;
      }
      if (seat.turnoutRaw != null && Number.isFinite(Number(seat.turnoutRaw))) {
        html += `
          <div class="pc-stat-tile">
            <span class="pc-stat-lbl">Voter Turnout</span>
            <span class="pc-stat-val">${escapeHtml(`${stripTrailingZeros(Number(seat.turnoutRaw).toFixed(2))}%`)}</span>
          </div>`;
      }
      html += `</div>`;
    }

    if (seat.parties.length) {
      const maxVotes = Math.max(1, ...seat.parties.map((p) => p.votes || 0));
      html += `
        <div class="an-section">
          <div class="an-section-hdr"><span class="an-section-title">Parties on this Seat</span></div>
          <div class="pc-party-list">${seat.parties.map((p) => {
            const title = p.partyName || p.partyCode || 'Candidate';
            const codeTag = p.partyCode && p.partyCode !== title ? ` (${p.partyCode})` : '';
            const voteCompact = p.votes != null ? formatCleanNumber(p.votes, 0) : '';
            const shareTxt = p.voteSharePct != null ? `${stripTrailingZeros(p.voteSharePct.toFixed(1))}%` : '';
            const widthPct = p.voteSharePct != null
              ? Math.max(4, Math.min(100, p.voteSharePct))
              : (p.votes != null ? Math.max(4, Math.round((p.votes / maxVotes) * 100)) : 0);
            const metaBits = [p.gender, p.category, p.symbol ? `Symbol: ${p.symbol}` : ''].filter(Boolean);
            return `
              <div class="pc-party-card">
                <div class="pc-party-top">
                  <div class="pc-party-id">
                    <span class="hc-cat-dot" style="background:${escapeHtml(p.color)}"></span>
                    <span title="${escapeHtml(title + codeTag)}">${escapeHtml(title)}${escapeHtml(codeTag)}</span>
                  </div>
                  <span class="pc-party-role ${p.order === 1 ? 'is-win' : ''}">${escapeHtml(p.role)}</span>
                </div>
                ${p.candidate ? `<div class="pc-party-cand">${escapeHtml(p.candidate)}</div>` : ''}
                ${(voteCompact || shareTxt || metaBits.length) ? `
                  <div class="pc-party-meta">
                    <span>${escapeHtml(metaBits.join(' · ') || ' ')}</span>
                    ${(voteCompact || shareTxt) ? `<strong>${escapeHtml([voteCompact, shareTxt].filter(Boolean).join(' · '))}</strong>` : ''}
                  </div>` : ''}
                ${widthPct > 0 ? `<div class="pc-party-bar-bg"><div class="pc-party-bar-fill" style="width:${widthPct.toFixed(1)}%;background:${escapeHtml(p.color)}"></div></div>` : ''}
              </div>`;
          }).join('')}</div>
        </div>`;
    } else {
      html += `
        <div class="detail-empty-box">
          <strong>No party breakdown stored for ${escapeHtml(target.label)}</strong>
          Upload candidate/party columns for this constituency in the <b>Database</b> tab.
        </div>`;
    }
    return html;
  }

  const STATE_COUNTRY_KPI_SPECS = [
    { key: 'population', label: 'Population', actualNumber: true, additive: true, test: (n) => /\b(population|pop)\b/.test(n) && !/\b(density|growth|urban|rural|sex|ratio|rate|share|pct|working)\b/.test(n) },
    { key: 'literacy', label: 'Literacy', test: (n) => /\b(literacy|lireacy|lit)\b/.test(n) && !/\b(male|female|gap|rank)\b/.test(n), fallback: (n) => /\b(literacy|lireacy|lit)\b/.test(n) },
    { key: 'area', label: 'Area', additive: true, test: (n) => /\barea\b/.test(n) && !/\b(forest|urban|rural|irrigated|sown|crop)\b/.test(n) },
    { key: 'sex_ratio', label: 'Sex Ratio', test: (n) => /\bsex\s*ratio\b/.test(n) },
    { key: 'density', label: 'Density', test: (n) => /\bdensity\b/.test(n) },
    { key: 'gdp_per_capita', label: 'GDP Per Capita', test: (n) => /\b(gdp|gsdp|income|pci)\b.*\bper\s*capita\b|\bper\s*capita\b.*\b(gdp|gsdp|income)\b/.test(n) },
    { key: 'ppp', label: 'PPP', test: (n) => /\bppp\b/.test(n) },
    { key: 'gdp_nominal', label: 'GDP (Nominal)', additive: true, test: (n) => /\b(nominal\s*gdp|total\s*gdp|national\s*gdp|gdp|gsdp)\b/.test(n) && !/\b(per\s*capita|ppp|growth|rate|share)\b/.test(n) }
  ];

  const STATE_COUNTRY_LIST_SPECS = [
    { key: 'hdi', label: 'HDI', test: (n) => /\b(hdi|human\s*development)\b/.test(n) },
    { key: 'life_exp', label: 'Life Expectancy', test: (n) => /\blife\s*expectancy\b/.test(n) },
    { key: 'tfr', label: 'Total Fertility Rate', test: (n) => /\b(total\s*fertility|fertility\s*rate|tfr)\b/.test(n) },
    { key: 'urbanisation', label: 'Urbanisation', test: (n) => /\burbani[sz]ation\b|\burban\s*(population\s*)?(%|share|pct|rate)\b/.test(n) },
    { key: 'imr', label: 'Infant Mortality Rate', test: (n) => /\b(infant\s*mortality|imr)\b/.test(n) },
    { key: 'forest_cover', label: 'Forest Cover', test: (n) => /\bforest\s*cover\b|\bforest\b/.test(n) },
    { key: 'pop_growth', label: 'Population Growth', test: (n) => /\b(population\s*growth|decadal\s*growth|pop\s*growth)\b/.test(n) }
  ];

  const STATE_HOVER_KPI_SPECS = [
    { key: 'population', label: 'Population', actualNumber: true, test: (n) => /\b(population|pop)\b/.test(n) && !/\b(density|growth|urban|rural|sex|ratio|rate|share|pct|working)\b/.test(n) },
    { key: 'literacy', label: 'Literacy', test: (n) => /\b(literacy|lireacy|lit)\b/.test(n) && !/\b(male|female|gap|rank)\b/.test(n), fallback: (n) => /\b(literacy|lireacy|lit)\b/.test(n) },
    { key: 'area', label: 'Area', test: (n) => /\barea\b/.test(n) && !/\b(forest|urban|rural|irrigated|sown|crop)\b/.test(n) },
    { key: 'capital', label: 'Capital', test: (n) => /\bcapital\b/.test(n) && !/\b(per\s*capita|gdp|income)\b/.test(n) },
    { key: 'sex_ratio', label: 'Sex Ratio', test: (n) => /\bsex\s*ratio\b/.test(n) },
    { key: 'lok_sabha_seats', label: 'Lok Sabha Seats', test: (n) => /\blok\s*sabha\b.*\bseats?\b|\blok\s*sabha\b/.test(n) },
    { key: 'assembly_seats', label: 'Assembly Seats', test: (n) => /\b(assembly|vidhan\s*sabha)\b.*\bseats?\b|\bassembly\s*seats?\b/.test(n) },
    { key: 'density', label: 'Density', test: (n) => /\bdensity\b/.test(n) },
    { key: 'gdp_per_capita', label: 'GDP Per Capita', test: (n) => /\b(gdp|gsdp|income|pci)\b.*\bper\s*capita\b|\bper\s*capita\b.*\b(gdp|gsdp|income)\b/.test(n) },
    { key: 'ppp', label: 'PPP', test: (n) => /\bppp\b/.test(n) }
  ];

  const STATE_HOVER_LIST_SPECS = [
    { key: 'gsdp', label: 'GSDP', test: (n) => /\b(gsdp|gdp)\b/.test(n) && !/\b(per\s*capita|ppp|growth|rate|share)\b/.test(n) },
    { key: 'hdi', label: 'HDI', test: (n) => /\b(hdi|human\s*development)\b/.test(n) },
    { key: 'life_exp', label: 'Life Expectancy', test: (n) => /\blife\s*expectancy\b/.test(n) },
    { key: 'tfr', label: 'Total Fertility Rate', test: (n) => /\b(total\s*fertility|fertility\s*rate|tfr)\b/.test(n) },
    { key: 'urbanisation', label: 'Urbanisation', test: (n) => /\burbani[sz]ation\b|\burban\s*(population\s*)?(%|share|pct|rate)\b/.test(n) },
    { key: 'imr', label: 'Infant Mortality Rate', test: (n) => /\b(infant\s*mortality|imr)\b/.test(n) },
    { key: 'forest_cover', label: 'Forest Cover', test: (n) => /\bforest\s*cover\b|\bforest\b/.test(n) },
    { key: 'pop_growth', label: 'Population Growth', test: (n) => /\b(population\s*growth|decadal\s*growth|pop\s*growth)\b/.test(n) }
  ];

  function matchOverviewSpec(records, spec) {
    if (!Array.isArray(records) || !records.length) return null;
    const primary = records.filter((r) => spec.test(normText(r.name)));
    const pool = primary.length ? primary : (spec.fallback ? records.filter((r) => spec.fallback(normText(r.name))) : []);
    if (!pool.length) return null;
    return pool.find((r) => r.data_type === 'numeric') || pool[0];
  }

  function formatOverviewSpecValue(val, rec, spec) {
    if (val == null || val === '') return '—';
    const num = Number(val);
    if (spec && spec.actualNumber && Number.isFinite(num)) {
      return formatCleanNumber(Math.round(num), 0);
    }
    if (!rec || rec.data_type === 'descriptive' || rec.data_type === 'categorical' || !Number.isFinite(num)) {
      return String(val);
    }
    return formatDatasetValue(num, { valueType: rec.data_type || 'numeric', unit: rec.unit || '' }, true, 'value');
  }

  function renderStatesCountryOverviewHtml(ctx, activeDs, viewCtx) {
    const pKey = activeLocationPeriod('states');
    const summary = getCachedIndiaSummary(pKey);
    if (!summary) {
      fetchIndiaSummary(pKey).then((loaded) => {
        if (loaded && state.detailsOpen && state.detailsTab === 'records' && !state.pinnedSelection && !state.hoverPreview && currentGeoMode() === 'states') {
          renderDetailsDropdown();
        }
      });
    }

    const items = (summary && Array.isArray(summary.indicators)) ? summary.indicators : [];
    const matchedIds = new Set();
    const resolveCountryEntry = (spec) => {
      const rec = matchOverviewSpec(items, spec);
      if (!rec) return { label: spec.label, valText: '—', period: '', sub: '', indicatorId: null, isEmpty: true };
      matchedIds.add(rec.indicator_id);
      let chosenVal = null;
      let sub = '';
      if (rec.national_value != null && rec.national_value !== '') {
        chosenVal = rec.national_value;
      } else if (spec.additive && rec.state_sum != null && rec.reporting_count > 0 && !String(rec.unit || '').includes('%')) {
        chosenVal = rec.state_sum;
        sub = rec.reporting_count >= 35 ? `${rec.reporting_count} states/UTs` : `Sum (${rec.reporting_count}/36)`;
      }
      const hasVal = chosenVal != null && chosenVal !== '';
      const valText = hasVal ? formatOverviewSpecValue(chosenVal, rec, spec) : '—';
      const pLbl = (rec.period && rec.period !== 'Static') ? rec.period : '';
      return { label: spec.label, valText, period: pLbl, sub, indicatorId: rec.indicator_id, isEmpty: !hasVal };
    };

    const kpis = STATE_COUNTRY_KPI_SPECS.map(resolveCountryEntry);
    const listRows = STATE_COUNTRY_LIST_SPECS.map(resolveCountryEntry);

    let html = '';
    if (activeDs && viewCtx && !matchedIds.has(activeDs.numericId)) {
      const v = viewCtx.view;
      const p = activeDs.year || '';
      const pTag = (v === 'abs_change' || v === 'pct_change')
        ? (viewCtx.compare ? `${viewCtx.compare.from}–${viewCtx.compare.to}` : '')
        : ((p && p !== 'Static' && !activeDs.name.toLowerCase().includes(p.toLowerCase())) ? p : '');
      const titleStr = [activeDs.name, pTag].filter(Boolean).join(' · ');
      let heroValText = '';
      if (viewCtx.type === 'categorical') {
        heroValText = `${viewCtx.categories.length} Categories`;
      } else if (v === 'value' && activeDs.activePeriodMeta && activeDs.activePeriodMeta.national_value != null) {
        heroValText = formatDatasetValue(activeDs.activePeriodMeta.national_value, activeDs, true, 'value');
      } else if (viewCtx.matched > 0 && viewCtx.median != null) {
        heroValText = `${formatDatasetValue(viewCtx.median, activeDs, true, v === 'rank' ? 'value' : v)} (median)`;
      }
      if (heroValText) {
        html += `
          <div class="pc-winner-bar">
            <span class="pc-winner-lbl">${escapeHtml(titleStr)}</span>
            <span class="pc-winner-name">${escapeHtml(heroValText)}</span>
          </div>`;
      }
    }

    html += `
      <div class="st-kpi-grid">${kpis.map((k) => {
        const clickAttr = k.indicatorId ? `data-select-metric="${escapeHtml(String(k.indicatorId))}" title="Show ${escapeHtml(k.label)} on map"` : '';
        return `
          <div class="st-kpi-tile ${k.indicatorId ? 'is-clickable' : ''}" ${clickAttr}>
            <div class="st-kpi-head">
              <span class="st-kpi-lbl">${escapeHtml(k.label)}</span>
              ${k.period ? `<span class="st-kpi-period">${escapeHtml(k.period)}</span>` : ''}
            </div>
            <div class="st-kpi-val ${k.isEmpty ? 'is-empty' : ''}">${escapeHtml(k.valText)}</div>
            ${k.sub ? `<div class="st-kpi-sub">${escapeHtml(k.sub)}</div>` : ''}
          </div>`;
      }).join('')}</div>
      <div class="pf-section">
        <div class="pf-section-hdr"><span class="pf-section-title">Development &amp; Demographic Indicators</span></div>
        <div class="st-metric-list">${listRows.map((r) => {
          const clickAttr = r.indicatorId ? `data-select-metric="${escapeHtml(String(r.indicatorId))}" title="Show ${escapeHtml(r.label)} on map"` : '';
          return `
            <div class="st-metric-row ${r.indicatorId ? 'is-clickable' : ''}" ${clickAttr}>
              <div class="st-metric-left">
                <span class="st-metric-name">${escapeHtml(r.label)}</span>
                ${r.period ? `<span class="st-metric-per">${escapeHtml(r.period)}</span>` : ''}
              </div>
              <div class="st-metric-right">
                <span class="st-metric-val ${r.isEmpty ? 'is-empty' : ''}">${escapeHtml(r.valText)}</span>
              </div>
            </div>`;
        }).join('')}</div>
      </div>`;

    const sources = Array.from(new Set(items.map((x) => x.source).filter(Boolean)));
    const curYr = (activeDs && activeDs.year) || pKey || '';
    if (sources.length || curYr) {
      html += `<div class="pf-source-foot"><span>${escapeHtml(sources.length === 1 ? `Source: ${sources[0]}` : 'SQLite Atlas')}</span><span>${escapeHtml(curYr)}</span></div>`;
    }
    return html;
  }

  function renderAssemblyPickerOverviewHtml() {
    const list = getAssemblyMetaList();
    if (!list.length) {
      return `
        <div class="detail-empty-box">
          <strong>Assembly boundary metadata unavailable</strong>
          Check that <code>data/assembly_meta.js</code> is loaded properly.
        </div>`;
    }
    const groups = [
      { key: '2026', label: '2026 Elections', items: [] },
      { key: '2025', label: '2025 Elections', items: [] },
      { key: '2024', label: '2024 Elections', items: [] },
      { key: '2022_2023', label: '2022–2023 Cycles', items: [] }
    ];
    list.forEach((item) => {
      const y = String(item.latestYear || '');
      if (y === '2026') groups[0].items.push(item);
      else if (y === '2025') groups[1].items.push(item);
      else if (y === '2024') groups[2].items.push(item);
      else groups[3].items.push(item);
    });
    return `
      <div class="ac-picker-wrap">
        <p class="pf-intro-note" style="margin:0 0 10px 0;font-size:12px;color:var(--text-3);">
          Select a highlighted State/UT on the map or pick below to load its Vidhan Sabha constituencies.
        </p>
        ${groups.filter((g) => g.items.length).map((g) => `
          <div class="ac-picker-group">
            <div class="ac-picker-group-hdr">${escapeHtml(`${g.label} (${g.items.length} ${g.items.length === 1 ? 'State' : 'States / UTs'})`)}</div>
            <div class="ac-picker-grid">
              ${g.items.slice().sort((a, b) => a.state.localeCompare(b.state)).map((item) => `
                <button type="button" class="ac-picker-btn" data-ac-select-state="${escapeHtml(item.state)}" title="${escapeHtml(item.state)} · ${item.totalSeats} Assembly seats">
                  <span class="ac-picker-name">${escapeHtml(item.state)}</span>
                  <span class="ac-picker-seats">${item.totalSeats}</span>
                </button>`).join('')}
            </div>
          </div>`).join('')}
      </div>`;
  }

  function renderPhysicalFeatureDetailsHtml(phys) {
    const p = (phys && phys.props) || {};
    const kind = phys ? phys.kind : '';
    const kpis = [];
    const attrs = [];

    if (p.length_km) kpis.push({ lbl: 'Total Length', val: `${formatCleanNumber(p.length_km, 0)} km` });
    if (p.elevation_m) kpis.push({ lbl: kind === 'mountain' ? 'Max Elevation' : 'Elevation', val: `${formatCleanNumber(p.elevation_m, 0)} m` });
    if (p.area_km2) kpis.push({ lbl: 'Total Area', val: `${formatCleanNumber(p.area_km2, 0)} km²` });
    if (p.est_year) kpis.push({ lbl: 'Established', val: String(p.est_year) });
    if (p.route_code) kpis.push({ lbl: 'Corridor / Route', val: p.route_code });
    if (p.tier && !kpis.length) kpis.push({ lbl: 'Classification', val: p.capital_type || 'Capital' });

    if (p.region) attrs.push({ k: 'Region', v: p.region });
    if (p.system) attrs.push({ k: 'River Basin', v: p.system });
    if (p.range_name) attrs.push({ k: 'Mountain Range', v: p.range_name });
    if (p.desert_type) attrs.push({ k: 'Desert Type', v: p.desert_type });
    if (p.category) attrs.push({ k: 'Category', v: p.category });
    if (p.highest_peak) attrs.push({ k: 'Highest Peak', v: p.highest_peak });
    if (p.origin) attrs.push({ k: 'Origin', v: p.origin });
    if (p.mouth) attrs.push({ k: 'Drains Into', v: p.mouth });
    if (p.highlight) attrs.push({ k: 'Known For', v: p.highlight });
    if (p.states || p.state || p.entity) attrs.push({ k: 'States / Regions', v: p.states || p.state || p.entity });

    const cities = String(p.major_cities || '').split(',').map((s) => s.trim()).filter(Boolean);
    const factText = p.fact || p.highlight || '';

    let html = '';
    if (kpis.length) {
      html += `<div class="st-kpi-grid">${kpis.slice(0, 4).map((k) => `
        <div class="st-kpi-tile">
          <div class="st-kpi-head"><span class="st-kpi-lbl">${escapeHtml(k.lbl)}</span></div>
          <div class="st-kpi-val">${escapeHtml(k.val)}</div>
        </div>`).join('')}</div>`;
    }
    if (attrs.length) {
      html += `
        <div class="pf-section">
          <div class="pf-section-hdr"><span class="pf-section-title">Geographical Profile</span></div>
          <div class="pf-kv-list">${attrs.map((a) => `
            <div class="pf-kv-row"><span class="pf-kv-k">${escapeHtml(a.k)}</span><span class="pf-kv-v">${escapeHtml(a.v)}</span></div>`).join('')}</div>
        </div>`;
    }
    if (cities.length) {
      html += `
        <div class="pf-section">
          <div class="pf-section-hdr"><span class="pf-section-title">Major Cities &amp; Hubs Covered</span></div>
          <div class="geo-cities-wrap">${cities.map((c) => `<span class="geo-city-tag">${escapeHtml(c)}</span>`).join('')}</div>
        </div>`;
    }
    if (factText) {
      html += `
        <div class="pf-section">
          <div class="pf-section-hdr"><span class="pf-section-title">Atlas Notes</span></div>
          <div class="geo-detail-fact">${escapeHtml(factText)}</div>
        </div>`;
    }
    html += `<div class="pf-source-foot"><span>${state.pinnedPhysical ? 'Click map background to return to India Geo' : 'Click feature to pin details'}</span></div>`;
    return html;
  }

  function renderPhysicalGeoOverviewHtml() {
    const activeCount = Object.values(state.physicalLayers).filter(Boolean).length;
    const totalLayers = Object.keys(state.physicalLayers).length;
    const mCount = (allData.layer_mountains && Array.isArray(allData.layer_mountains.features))
      ? allData.layer_mountains.features.length : 12;
    const pkCount = (allData.layer_peaks && Array.isArray(allData.layer_peaks.features))
      ? allData.layer_peaks.features.length : 36;
    const rCount = (allData.layer_rivers && Array.isArray(allData.layer_rivers.features)) ? allData.layer_rivers.features.length : 38;
    const dCount = (allData.layer_deserts && Array.isArray(allData.layer_deserts.features)) ? allData.layer_deserts.features.length : 4;
    const npCount = (allData.layer_national_parks && Array.isArray(allData.layer_national_parks.features)) ? allData.layer_national_parks.features.length : 25;
    const hwCount = (allData.layer_highways && Array.isArray(allData.layer_highways.features)) ? allData.layer_highways.features.length : 9;
    const capCount = (allData.layer_capitals && Array.isArray(allData.layer_capitals.features)) ? allData.layer_capitals.features.length : 37;
    return `
      <div class="st-kpi-grid">
        <div class="st-kpi-tile">
          <div class="st-kpi-head"><span class="st-kpi-lbl">Active Layers</span></div>
          <div class="st-kpi-val">${activeCount} / ${totalLayers}</div>
          <div class="st-kpi-sub">Toggle chips above map</div>
        </div>
        <div class="st-kpi-tile">
          <div class="st-kpi-head"><span class="st-kpi-lbl">Terrain Relief</span></div>
          <div class="st-kpi-val">SRTM DEM</div>
          <div class="st-kpi-sub">NW hillshade · 315°</div>
        </div>
      </div>
      <div class="pf-section">
        <div class="pf-section-hdr"><span class="pf-section-title">Atlas Feature Layers</span></div>
        <div class="st-metric-list">
          <div class="st-metric-row"><div class="st-metric-left"><span class="st-metric-name">Mountain Ranges</span></div><div class="st-metric-right"><span class="st-metric-val">${mCount} ranges</span></div></div>
          <div class="st-metric-row"><div class="st-metric-left"><span class="st-metric-name">Peaks</span></div><div class="st-metric-right"><span class="st-metric-val">${pkCount} summits</span></div></div>
          <div class="st-metric-row"><div class="st-metric-left"><span class="st-metric-name">Major Rivers &amp; Tributaries</span></div><div class="st-metric-right"><span class="st-metric-val">${rCount} courses</span></div></div>
          <div class="st-metric-row"><div class="st-metric-left"><span class="st-metric-name">Deserts</span></div><div class="st-metric-right"><span class="st-metric-val">${dCount} biomes</span></div></div>
          <div class="st-metric-row"><div class="st-metric-left"><span class="st-metric-name">National Parks</span></div><div class="st-metric-right"><span class="st-metric-val">${npCount} reserves</span></div></div>
          <div class="st-metric-row"><div class="st-metric-left"><span class="st-metric-name">Landmark Highways</span></div><div class="st-metric-right"><span class="st-metric-val">${hwCount} corridors</span></div></div>
          <div class="st-metric-row"><div class="st-metric-left"><span class="st-metric-name">National, State &amp; UT Capitals</span></div><div class="st-metric-right"><span class="st-metric-val">${capCount} capitals</span></div></div>
        </div>
      </div>
      <div class="pf-source-foot"><span>Hover or click any mountain, peak, river, desert, park, highway, or capital to inspect length, cities &amp; facts</span></div>`;
  }

  const NFHS_SAMPLE_ROUNDS = [
    {
      round: 'NFHS-5',
      period: '2019–21',
      households: '636,699',
      women: '724,115',
      men: '101,839',
      coverage: '707 districts across 28 States and 8 UTs',
      matchRe: /(?:nfhs[\s\-]*5|2019[\s\-–/]*21)/i
    },
    {
      round: 'NFHS-6',
      period: '2023–24',
      households: '679,238',
      women: '716,397',
      men: '100,977',
      coverage: 'All States and UTs except Manipur',
      matchRe: /(?:nfhs[\s\-]*6|2023[\s\-–/]*24)/i
    }
  ];

  function isNfhsDistrictContext(activeDs) {
    if (!activeDs) return false;
    const pText = [
      activeDs.year,
      activeDs.latestPeriod,
      activeDs.name,
      activeDs.defaultSource,
      activeDs.activePeriodMeta && activeDs.activePeriodMeta.source
    ].filter(Boolean).join(' ');
    if (/(?:nfhs|2019[\s\-–/]*21|2023[\s\-–/]*24)/i.test(pText)) return true;
    const plist = (activeDs.periods || []).map((p) => p && p.label).filter(Boolean);
    return plist.some((lbl) => /(?:nfhs|2019[\s\-–/]*21|2023[\s\-–/]*24)/i.test(lbl));
  }

  function sortedQuantile(sortedNums, q) {
    if (!sortedNums.length) return null;
    if (sortedNums.length === 1) return sortedNums[0];
    const pos = (sortedNums.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    if (lo === hi) return sortedNums[lo];
    return sortedNums[lo] + (sortedNums[hi] - sortedNums[lo]) * (pos - lo);
  }

  function computeDistrictPreviousComparison(ctx, activeDs, viewCtx) {
    if (!activeDs || !viewCtx || viewCtx.type === 'categorical') return null;
    const series = activeDs.series || state.seriesByIndicator[activeDs.numericId];
    if (!series || !series.periodMap) return null;

    let curLabel = '';
    let prevLabel = '';
    if ((viewCtx.view === 'abs_change' || viewCtx.view === 'pct_change') && viewCtx.compare) {
      prevLabel = viewCtx.compare.from;
      curLabel = viewCtx.compare.to;
    } else {
      curLabel = activeDs.year || '';
      if (!curLabel || curLabel === 'Static') return null;
      const desc = getStateIndicatorPeriodsDesc(activeDs).filter((p) => p.label !== 'Static');
      const curIdx = desc.findIndex((p) => p.label === curLabel);
      if (curIdx < 0 || curIdx + 1 >= desc.length) return null;
      prevLabel = desc[curIdx + 1].label;
    }

    const curMap = (series.periodMap[curLabel] && series.periodMap[curLabel].values) || null;
    const prevMap = (series.periodMap[prevLabel] && series.periodMap[prevLabel].values) || null;
    if (!curMap || !prevMap) return null;

    const pairs = [];
    let upCount = 0;
    let downCount = 0;
    let flatCount = 0;
    const prevVals = [];
    const curVals = [];

    (ctx.features || []).forEach((f) => {
      const fid = featureId('districts', f);
      const curRaw = curMap[fid];
      const prevRaw = prevMap[fid];
      const curN = (curRaw != null && curRaw !== '') ? Number(curRaw) : NaN;
      const prevN = (prevRaw != null && prevRaw !== '') ? Number(prevRaw) : NaN;
      if (!Number.isFinite(curN) || !Number.isFinite(prevN)) return;
      const diff = curN - prevN;
      prevVals.push(prevN);
      curVals.push(curN);
      if (Math.abs(diff) < 1e-9) flatCount++;
      else if (diff > 0) upCount++;
      else downCount++;
      pairs.push({
        fid,
        name: featureName('districts', f),
        state: featureParentState('districts', f),
        prevVal: prevN,
        curVal: curN,
        diff
      });
    });

    if (!pairs.length) return null;
    prevVals.sort((a, b) => a - b);
    curVals.sort((a, b) => a - b);
    const prevMedian = sortedQuantile(prevVals, 0.5);
    const curMedian = sortedQuantile(curVals, 0.5);
    const medianDiff = (prevMedian != null && curMedian != null) ? (curMedian - prevMedian) : null;
    pairs.sort((a, b) => b.diff - a.diff);

    return {
      prevLabel,
      curLabel,
      matchedCount: pairs.length,
      prevMedian,
      curMedian,
      medianDiff,
      upCount,
      downCount,
      flatCount,
      topGain: pairs[0].diff > 0 ? pairs[0] : null,
      topDrop: pairs[pairs.length - 1].diff < 0 ? pairs[pairs.length - 1] : null
    };
  }

  const _pendingStateMetricLoads = new Set();

  function normalizePeriodDashKey(lbl) {
    return String(lbl || '').trim().replace(/[–—−]/g, '-').toLowerCase();
  }

  function findMatchedStateMetricForDistrictOverview(activeDs, stateName, viewCtx) {
    if (!activeDs || !stateName) return null;
    if (state.indicatorsByMode.states === null) {
      if (!_pendingStateMetricLoads.has('__list__')) {
        _pendingStateMetricLoads.add('__list__');
        ensureModeIndicatorsLoaded('states').then(() => {
          _pendingStateMetricLoads.delete('__list__');
          if (state.detailsOpen) renderDetailsDropdown();
        });
      }
      return null;
    }

    const stList = datasetsForMode('states');
    if (!stList.length) return null;
    const matchedStateDs = findMatchingIndicatorAcrossLevels(activeDs, stList);
    if (!matchedStateDs) return null;

    if (!matchedStateDs.series) {
      const fetchKey = `ds:${matchedStateDs.numericId}`;
      if (!_pendingStateMetricLoads.has(fetchKey)) {
        _pendingStateMetricLoads.add(fetchKey);
        ensureSeriesLoaded(matchedStateDs).then(() => {
          _pendingStateMetricLoads.delete(fetchKey);
          if (state.detailsOpen) renderDetailsDropdown();
        });
      }
      return { loading: true, stateName, matchedStateDs };
    }

    const stFeat = (allData.states && Array.isArray(allData.states.features))
      ? allData.states.features.find((f) => canonicalStateKey(featureName('states', f)) === canonicalStateKey(stateName))
      : null;
    if (!stFeat) return null;
    const stFid = featureId('states', stFeat);
    const periodsDesc = getStateIndicatorPeriodsDesc(matchedStateDs);
    if (!periodsDesc.length) return null;

    const targetPeriod = activeDs.year || '';
    const targetNorm = normalizePeriodDashKey(targetPeriod);
    const findPeriodObj = (pLabel) => {
      const pNorm = normalizePeriodDashKey(pLabel);
      const hit = periodsDesc.find((p) => p.label === pLabel || normalizePeriodDashKey(p.label) === pNorm);
      return hit ? (matchedStateDs.series.periodMap && matchedStateDs.series.periodMap[hit.label]) : null;
    };

    let periodObj = (targetPeriod && targetPeriod !== 'Static' && targetPeriod !== 'Latest')
      ? findPeriodObj(targetPeriod)
      : null;
    let periodDiffers = false;
    if (!periodObj) {
      const fallbackLbl = periodsDesc[0].label;
      periodObj = matchedStateDs.series.periodMap && matchedStateDs.series.periodMap[fallbackLbl];
      if (targetPeriod && targetPeriod !== 'Static' && normalizePeriodDashKey(fallbackLbl) !== targetNorm) {
        periodDiffers = true;
      }
    }
    if (!periodObj || !periodObj.values) return null;

    const rawVal = periodObj.values[stFid];
    if (rawVal == null || rawVal === '') return null;

    const usedPeriod = periodObj.label || periodsDesc[0].label;
    const isCat = matchedStateDs.valueType === 'categorical';
    let displayVal = isCat ? String(rawVal) : formatDatasetValue(rawVal, matchedStateDs, true, 'value');
    let deltaBadge = null;
    let rank = null;
    let rankTotal = 0;

    const v = viewCtx ? viewCtx.view : 'value';
    if (!isCat && (v === 'abs_change' || v === 'pct_change') && viewCtx && viewCtx.compare) {
      const fromObj = findPeriodObj(viewCtx.compare.from);
      const toObj = findPeriodObj(viewCtx.compare.to);
      const vFrom = fromObj && fromObj.values ? Number(fromObj.values[stFid]) : NaN;
      const vTo = toObj && toObj.values ? Number(toObj.values[stFid]) : NaN;
      if (Number.isFinite(vFrom) && Number.isFinite(vTo)) {
        const diff = vTo - vFrom;
        if (v === 'pct_change' && vFrom > 0) {
          displayVal = formatDatasetValue((diff / vFrom) * 100, matchedStateDs, true, 'pct_change');
        } else {
          displayVal = formatDatasetValue(diff, matchedStateDs, true, 'abs_change');
        }
        periodDiffers = false;
      }
    }

    if (!isCat) {
      const lowerBetter = matchedStateDs.rankingPref === 'lower_better';
      const items = Object.entries(periodObj.values)
        .filter(([, x]) => x != null && x !== '' && Number.isFinite(Number(x)))
        .map(([fid, x]) => ({ fid, val: Number(x) }))
        .sort((a, b) => (lowerBetter ? a.val - b.val : b.val - a.val));
      rankTotal = items.length;
      const idx = items.findIndex((it) => it.fid === stFid);
      if (idx >= 0) {
        let curRank = 1;
        for (let i = 0; i <= idx; i++) {
          if (i > 0 && items[i].val !== items[i - 1].val) curRank = i + 1;
        }
        rank = curRank;
      }
      const prevComp = getPreviousPeriodComparison(matchedStateDs, stFid, usedPeriod);
      if (prevComp) deltaBadge = formatDeltaBadge(prevComp, matchedStateDs);
    }

    const natVal = (periodObj.national_value != null && Number.isFinite(Number(periodObj.national_value)))
      ? Number(periodObj.national_value)
      : null;

    return {
      loading: false,
      stateName: featureName('states', stFeat) || stateName,
      matchedStateDs,
      usedPeriod,
      periodDiffers,
      rawVal,
      displayVal,
      rank,
      rankTotal,
      deltaBadge,
      natVal
    };
  }

  function renderDistrictsOverviewHtml(ctx, activeDs, viewCtx) {
    const modeDatasets = datasetsForMode('districts');
    if (!modeDatasets.length || !activeDs || !viewCtx) {
      const scopeName = state.view === 'districts' ? (state.stateFilter || 'India Districts') : (state.drilledState || 'India Districts');
      return `
        <div class="detail-empty-box">
          <strong>No indicator data for ${escapeHtml(scopeName)}</strong>
          Upload State Districts data in the <b>Database</b> tab to populate interactive map profiles.
        </div>`;
    }

    const v = viewCtx.view;
    const p = activeDs.year || '';
    const dupP = !p || p === 'Static' || activeDs.name.toLowerCase().includes(p.toLowerCase());
    const periodTag = (v === 'abs_change' || v === 'pct_change')
      ? (viewCtx.compare ? `${viewCtx.compare.from} → ${viewCtx.compare.to}` : '')
      : (dupP ? '' : p);
    const headerTitle = periodTag ? `${activeDs.name} — ${periodTag}` : activeDs.name;
    const pMeta = activeDs.activePeriodMeta;
    const sourceText = (pMeta && pMeta.source) || activeDs.defaultSource || '';
    const selectedStateName = state.view === 'districts' ? state.stateFilter : state.drilledState;
    const isScoped = Boolean(selectedStateName);

    let html = `
      <div class="dt-ov-head">
        <div class="dt-ov-title">${escapeHtml(headerTitle)}</div>
        <div class="dt-ov-cov">${viewCtx.matched} out of ${viewCtx.total} reporting</div>
      </div>`;

    if (selectedStateName) {
      const stMetric = findMatchedStateMetricForDistrictOverview(activeDs, selectedStateName, viewCtx);
      if (stMetric && !stMetric.loading) {
        const cmpSuffix = (v === 'abs_change' || v === 'pct_change') && viewCtx.compare
          ? `${viewCtx.compare.from} → ${viewCtx.compare.to}`
          : (stMetric.usedPeriod || 'Static');
        html += `
          <div class="dt-state-metric-card">
            <div class="dt-sm-top">
              <span class="dt-sm-eyebrow">${escapeHtml(stMetric.stateName)} · State Map Metric</span>
              <span class="dt-sm-period ${stMetric.periodDiffers ? 'is-alt' : ''}">${escapeHtml(cmpSuffix)}</span>
            </div>
            <div class="dt-sm-main">
              <strong class="dt-sm-val">${escapeHtml(stMetric.displayVal)}</strong>
              ${stMetric.deltaBadge ? `<span class="hc-delta ${escapeHtml(stMetric.deltaBadge.cls)}">${escapeHtml(stMetric.deltaBadge.text)}</span>` : ''}
            </div>
            ${(stMetric.rank || stMetric.natVal != null) ? `
              <div class="dt-sm-meta">
                ${stMetric.rank ? `<span>India Rank: <strong>#${stMetric.rank}</strong> / ${stMetric.rankTotal} States</span>` : ''}
                ${stMetric.natVal != null ? `<span>India: <strong>${escapeHtml(formatDatasetValue(stMetric.natVal, stMetric.matchedStateDs, true, 'value'))}</strong></span>` : ''}
              </div>` : ''}
            ${stMetric.periodDiffers ? `<div class="dt-sm-note">Latest period in State Map (${escapeHtml(indDisplayName(stMetric.matchedStateDs))})</div>` : ''}
          </div>`;
      }
    }

    if (isNfhsDistrictContext(activeDs)) {
      html += `
        <div class="pf-section dt-sample-section">
          <div class="pf-section-hdr">
            <span class="pf-section-title">Sample Size</span>
            <span class="dt-sample-tag">NFHS National Survey</span>
          </div>
          <div class="dt-nfhs-list">${NFHS_SAMPLE_ROUNDS.map((sr) => {
            const isAct = Boolean(p) && sr.matchRe.test(p);
            return `
              <div class="dt-nfhs-card ${isAct ? 'is-active' : ''}">
                <div class="dt-nfhs-top">
                  <div class="dt-nfhs-round-wrap">
                    <span class="dt-nfhs-round">${escapeHtml(sr.round)}</span>
                    <span class="dt-nfhs-period">${escapeHtml(sr.period)}</span>
                  </div>
                  ${isAct ? '<span class="dt-nfhs-active-pill">Selected</span>' : ''}
                </div>
                <div class="dt-nfhs-stats">
                  <div><span class="dt-nfhs-k">Households</span><strong>${escapeHtml(sr.households)}</strong></div>
                  <div><span class="dt-nfhs-k">Women (Age 15–49)</span><strong>${escapeHtml(sr.women)}</strong></div>
                  <div><span class="dt-nfhs-k">Men (Age 15–54)</span><strong>${escapeHtml(sr.men)}</strong></div>
                </div>
                <div class="dt-nfhs-geo"><span>Geographic Coverage:</span> ${escapeHtml(sr.coverage)}</div>
              </div>`;
          }).join('')}</div>
        </div>`;
    }

    if (viewCtx.type === 'categorical') {
      const cats = Array.isArray(viewCtx.categories) ? viewCtx.categories : [];
      const topCat = cats[0] || null;
      const pctCov = viewCtx.total > 0 ? Math.round((viewCtx.matched / viewCtx.total) * 100) : 0;
      const catKpis = [
        { lbl: 'Top category', val: topCat ? topCat.label : '—', sub: topCat ? `${topCat.count} districts` : 'No data', isEmpty: !topCat },
        { lbl: 'Distinct categories', val: String(cats.length || 0), sub: 'Observed classes', isEmpty: !cats.length },
        { lbl: 'Reporting districts', val: `${viewCtx.matched} / ${viewCtx.total}`, sub: `${pctCov}% map coverage`, isEmpty: !viewCtx.matched },
        { lbl: 'Top share', val: (topCat && viewCtx.matched > 0) ? `${Math.round((topCat.count / viewCtx.matched) * 100)}%` : '—', sub: topCat ? `Share of reporting` : 'No data', isEmpty: !topCat || !viewCtx.matched }
      ];
      html += `
        <div class="st-kpi-grid dt-kpi-grid">${catKpis.map((k) => `
          <div class="st-kpi-tile">
            <div class="st-kpi-head"><span class="st-kpi-lbl">${escapeHtml(k.lbl)}</span></div>
            <div class="st-kpi-val ${k.isEmpty ? 'is-empty' : ''}">${escapeHtml(k.val)}</div>
            <div class="st-kpi-sub">${escapeHtml(k.sub)}</div>
          </div>`).join('')}
        </div>`;
    } else {
      const dispView = v === 'rank' ? 'value' : v;
      const rows = [];
      (ctx.features || []).forEach((f) => {
        const rec = resolvedFeatureData(viewCtx, 'districts', f);
        if (!rec || rec.value == null || rec.value === '') return;
        const valNum = v === 'rank' ? Number(rec.rawValue) : Number(rec.value);
        if (!Number.isFinite(valNum)) return;
        rows.push({
          fid: featureId('districts', f),
          name: featureName('districts', f),
          state: featureParentState('districts', f),
          val: valNum
        });
      });
      rows.sort((a, b) => a.val - b.val);

      const hasRows = rows.length > 0;
      const nums = rows.map((r) => r.val);
      const medVal = hasRows ? sortedQuantile(nums, 0.5) : null;
      const q1Val = hasRows ? sortedQuantile(nums, 0.25) : null;
      const q3Val = hasRows ? sortedQuantile(nums, 0.75) : null;
      const meanVal = hasRows ? (nums.reduce((s, x) => s + x, 0) / nums.length) : null;
      const botRow = hasRows ? rows[0] : null;
      const topRow = hasRows ? rows[rows.length - 1] : null;
      const spreadVal = (topRow && botRow) ? (topRow.val - botRow.val) : null;

      const fmtDistVal = (val) => (val == null ? '—' : formatDatasetValue(val, activeDs, true, dispView));
      const fmtDeltaSpan = (val) => {
        if (val == null) return '—';
        const u = String(activeDs.unit || '').trim();
        if (v === 'pct_change') return `${formatCleanNumber(val, 1)} pp`;
        if (u === '%') return `${formatCleanNumber(val, 1)} pp`;
        return formatDatasetValue(val, activeDs, true, 'value');
      };
      const distLabel = (r) => {
        if (!r) return 'No data available';
        return (!isScoped && r.state) ? `${r.name}, ${r.state}` : r.name;
      };

      const kpiCards = [
        {
          lbl: 'Median district value',
          val: fmtDistVal(medVal),
          sub: hasRows ? `Median across ${rows.length} districts` : 'Median across all districts',
          fid: '',
          isEmpty: !hasRows
        },
        {
          lbl: 'Highest district',
          val: topRow ? fmtDistVal(topRow.val) : '—',
          sub: distLabel(topRow),
          fid: topRow ? topRow.fid : '',
          isEmpty: !topRow
        },
        {
          lbl: 'Lowest district',
          val: botRow ? fmtDistVal(botRow.val) : '—',
          sub: distLabel(botRow),
          fid: botRow ? botRow.fid : '',
          isEmpty: !botRow
        },
        {
          lbl: 'District average',
          val: fmtDistVal(meanVal),
          sub: hasRows
            ? `Spread ${fmtDeltaSpan(spreadVal)} · IQR ${fmtDistVal(q1Val)}–${fmtDistVal(q3Val)}`
            : 'Average & IQR across districts',
          fid: '',
          isEmpty: !hasRows
        }
      ];

      html += `
        <div class="st-kpi-grid dt-kpi-grid">${kpiCards.map((k) => {
          const clickAttr = k.fid ? `data-select-district-fid="${escapeHtml(k.fid)}" title="Inspect ${escapeHtml(k.sub)}"` : '';
          return `
            <div class="st-kpi-tile ${k.fid ? 'is-clickable' : ''}" ${clickAttr}>
              <div class="st-kpi-head"><span class="st-kpi-lbl">${escapeHtml(k.lbl)}</span></div>
              <div class="st-kpi-val ${k.isEmpty ? 'is-empty' : ''}">${escapeHtml(k.val)}</div>
              <div class="st-kpi-sub" title="${escapeHtml(k.sub)}">${escapeHtml(k.sub)}</div>
            </div>`;
        }).join('')}
        </div>`;

      const cmpData = computeDistrictPreviousComparison(ctx, activeDs, viewCtx);
      if (cmpData) {
        const unit = String(activeDs.unit || '').trim();
        const isPctUnit = unit === '%';
        const diffNum = cmpData.medianDiff;
        const diffSign = diffNum > 0 ? '+' : diffNum < 0 ? '−' : '';
        const diffAbsTxt = isPctUnit
          ? `${stripTrailingZeros(Math.abs(diffNum).toFixed(2))} pp`
          : formatDatasetValue(Math.abs(diffNum), activeDs, true, 'value');
        const diffCls = getDeltaCssClass(diffNum, activeDs, 'hc');
        const prevMedTxt = formatDatasetValue(cmpData.prevMedian, activeDs, true, 'value');
        const curMedTxt = formatDatasetValue(cmpData.curMedian, activeDs, true, 'value');
        const totMatched = Math.max(1, cmpData.matchedCount);
        const upPct = (cmpData.upCount / totMatched) * 100;
        const flatPct = (cmpData.flatCount / totMatched) * 100;
        const downPct = (cmpData.downCount / totMatched) * 100;
        const incCls = getDeltaCssClass(1, activeDs, 'explore');
        const decCls = getDeltaCssClass(-1, activeDs, 'explore');
        const topGainCls = cmpData.topGain ? getDeltaCssClass(cmpData.topGain.diff, activeDs, 'hc') : 'hc-delta-pos';
        const topDropCls = cmpData.topDrop ? getDeltaCssClass(cmpData.topDrop.diff, activeDs, 'hc') : 'hc-delta-neg';

        const fmtDiffShort = (d) => {
          const sgn = d > 0 ? '+' : d < 0 ? '−' : '';
          const a = isPctUnit
            ? `${stripTrailingZeros(Math.abs(d).toFixed(2))} pp`
            : formatDatasetValue(Math.abs(d), activeDs, true, 'value');
          return `${sgn}${a}`;
        };

        html += `
          <div class="pf-section dt-cmp-section">
            <div class="pf-section-hdr">
              <span class="pf-section-title">Comparison vs ${escapeHtml(cmpData.prevLabel)}</span>
              <span class="dt-cmp-matched">${cmpData.matchedCount} matched districts</span>
            </div>
            <div class="dt-cmp-summary">
              <div class="dt-cmp-med-row">
                <span class="dt-cmp-med-lbl">Median</span>
                <span class="dt-cmp-med-vals">${escapeHtml(prevMedTxt)} → <strong>${escapeHtml(curMedTxt)}</strong></span>
                <span class="dt-cmp-badge ${diffCls}">${escapeHtml(`${diffSign}${diffAbsTxt}`)}</span>
              </div>
              <div class="dt-cmp-bar" aria-hidden="true">
                ${upPct > 0 ? `<span class="dt-cmp-seg ${incCls}" style="width:${upPct.toFixed(2)}%"></span>` : ''}
                ${flatPct > 0 ? `<span class="dt-cmp-seg is-flat" style="width:${flatPct.toFixed(2)}%"></span>` : ''}
                ${downPct > 0 ? `<span class="dt-cmp-seg ${decCls}" style="width:${downPct.toFixed(2)}%"></span>` : ''}
              </div>
              <div class="dt-cmp-counts">
                <span class="${incCls}">↑ ${cmpData.upCount} increased</span>
                ${cmpData.flatCount ? `<span class="is-flat">= ${cmpData.flatCount} unchanged</span>` : ''}
                <span class="${decCls}">↓ ${cmpData.downCount} decreased</span>
              </div>
            </div>
            ${(cmpData.topGain || cmpData.topDrop) ? `
              <div class="st-metric-list dt-cmp-extremes">
                ${cmpData.topGain ? `
                  <div class="st-metric-row is-clickable" data-select-district-fid="${escapeHtml(cmpData.topGain.fid)}">
                    <div class="st-metric-left">
                      <span class="st-metric-name">${escapeHtml(distLabel(cmpData.topGain))}</span>
                      <span class="st-metric-per">Largest rise</span>
                    </div>
                    <div class="st-metric-right">
                      <span class="st-metric-val ${topGainCls}">${escapeHtml(fmtDiffShort(cmpData.topGain.diff))}</span>
                    </div>
                  </div>` : ''}
                ${cmpData.topDrop ? `
                  <div class="st-metric-row is-clickable" data-select-district-fid="${escapeHtml(cmpData.topDrop.fid)}">
                    <div class="st-metric-left">
                      <span class="st-metric-name">${escapeHtml(distLabel(cmpData.topDrop))}</span>
                      <span class="st-metric-per">Largest decline</span>
                    </div>
                    <div class="st-metric-right">
                      <span class="st-metric-val ${topDropCls}">${escapeHtml(fmtDiffShort(cmpData.topDrop.diff))}</span>
                    </div>
                  </div>` : ''}
              </div>` : ''}
          </div>`;
      }
    }

    if (sourceText || activeDs.year) {
      html += `<div class="pf-source-foot"><span>${escapeHtml(sourceText ? `Source: ${sourceText}` : 'SQLite Atlas')}</span><span>${escapeHtml(activeDs.year || '')}</span></div>`;
    }
    return html;
  }

  function renderIndiaOverviewHtml(ctx, mode, activeDs, viewCtx) {
    if (mode === 'geo') {
      return renderPhysicalGeoOverviewHtml();
    }
    if (mode === 'assembly' || mode === 'constituencies') {
      return renderParliamentaryOverviewHtml(ctx, activeDs);
    }
    if (mode === 'states') {
      return renderStatesCountryOverviewHtml(ctx, activeDs, viewCtx);
    }
    if (mode === 'districts') {
      return renderDistrictsOverviewHtml(ctx, activeDs, viewCtx);
    }
    const modeDatasets = datasetsForMode(mode);
    if (!modeDatasets.length || !activeDs) {
      const scopeName = state.view === 'constituencies'
        ? 'Lok Sabha Constituencies'
        : (state.view === 'districts' ? (state.stateFilter || 'India Districts') : (state.drilledState || 'India'));
      return `
        <div class="detail-empty-box">
          <strong>No indicator data for ${escapeHtml(scopeName)}</strong>
          Upload ${escapeHtml(SOURCES[mode].label)} data in the <b>Database</b> tab to populate interactive map profiles.
        </div>`;
    }

    const v = viewCtx.view;
    const p = activeDs.year || '';
    const dupP = !p || p === 'Static' || activeDs.name.toLowerCase().includes(p.toLowerCase());
    const periodLabel = (v === 'abs_change' || v === 'pct_change')
      ? (viewCtx.compare ? `${viewCtx.compare.from}–${viewCtx.compare.to}` : '')
      : (dupP ? '' : p);
    const titleStr = [activeDs.name, periodLabel].filter(Boolean).join(' · ');
    const pMeta = activeDs.activePeriodMeta;
    const natVal = (v === 'value' && mode === 'states' && pMeta) ? pMeta.national_value : null;
    const sourceText = (pMeta && pMeta.source) || activeDs.defaultSource || '';

    let html = `<div class="pf-hero-label"><span>${escapeHtml(titleStr)}</span></div>`;

    if (viewCtx.type === 'categorical') {
      html += `
        <div class="pf-hero-val-row">
          <span class="pf-hero-val is-cat">${viewCtx.categories.length} Categories</span>
        </div>
        <div class="pf-hero-meta"><span>${viewCtx.matched} of ${viewCtx.total} ${mode === 'states' ? 'states & UTs' : 'regions'} reporting</span></div>`;

      if (viewCtx.categories.length) {
        const denom = Math.max(1, viewCtx.matched);
        html += `<div class="pf-section">
          <div class="pf-section-hdr"><span class="pf-section-title">Distribution</span></div>
          <div class="pf-cat-bars">${viewCtx.categories.slice(0, 8).map((c) => {
            const pct = Math.round((c.count / denom) * 100);
            const col = viewCtx.categoryColors[c.label] || '#14b8a6';
            return `
              <div class="pf-cat-row">
                <div class="pf-cat-top">
                  <span>${escapeHtml(c.label)}</span>
                  <strong>${c.count}</strong>
                </div>
                <div class="pf-cat-bar-bg"><div class="pf-cat-bar-fill" style="width:${pct}%;background:${escapeHtml(col)}"></div></div>
              </div>`;
          }).join('')}</div>
        </div>`;
      }
    } else {
      // Numerical / Change / Rank India Overview
      let heroValText = '';
      let heroExact = '';
      let heroLabelNote = '';
      let natDeltaBadge = null;

      if (natVal != null && Number.isFinite(Number(natVal))) {
        heroValText = formatDatasetValue(natVal, activeDs, true, 'value');
        const exactNat = formatDatasetValue(natVal, activeDs, false, 'value');
        if (exactNat !== heroValText) heroExact = exactNat;
        heroLabelNote = 'Official national figure';
        natDeltaBadge = formatDeltaBadge(getNationalPreviousComparison(activeDs, activeDs.year), activeDs);
      } else if (v === 'value' && isSummableIndicator(activeDs) && viewCtx.matched > 0) {
        let sumVal = 0;
        Object.values(viewCtx.featureData).forEach((item) => {
          const n = Number(item.value);
          if (Number.isFinite(n)) sumVal += n;
        });
        heroValText = formatDatasetValue(sumVal, activeDs, true, 'value');
        heroLabelNote = viewCtx.matched === viewCtx.total
          ? `Combined total (${viewCtx.matched}/${viewCtx.total})`
          : `Reporting subtotal (${viewCtx.matched}/${viewCtx.total})`;
      }

      if (heroValText) {
        html += `
          <div class="pf-hero-val-row">
            <span class="pf-hero-val">${escapeHtml(heroValText)}</span>
            ${heroExact ? `<span class="pf-hero-exact">${escapeHtml(heroExact)}</span>` : ''}
          </div>
          <div class="pf-hero-meta">
            <span>${escapeHtml(heroLabelNote)}</span>
            ${natDeltaBadge ? `<span class="${natDeltaBadge.cls}">${escapeHtml(natDeltaBadge.text)}</span>` : ''}
          </div>`;
      } else {
        html += `
          <div class="pf-hero-meta" style="margin-top:6px;">
            <span>${viewCtx.matched} of ${viewCtx.total} reporting</span>
          </div>`;
      }

      // Compute highest and lowest regions from active viewCtx
      const rankedRows = [];
      ctx.features.forEach((f) => {
        const rec = resolvedFeatureData(viewCtx, mode, f);
        if (!rec || rec.value == null || rec.value === '') return;
        const valNum = v === 'rank' ? Number(rec.rawValue) : Number(rec.value);
        if (Number.isFinite(valNum)) {
          rankedRows.push({ name: featureName(mode, f), val: valNum });
        }
      });
      rankedRows.sort((a, b) => b.val - a.val);
      const topRow = rankedRows[0] || null;
      const botRow = rankedRows.length > 1 ? rankedRows[rankedRows.length - 1] : null;
      const dispView = v === 'rank' ? 'value' : v;

      html += `<div class="pf-section"><div class="pf-kv-list">`;
      if (topRow) {
        html += `<div class="pf-kv-row"><span class="pf-kv-k">Highest</span><span class="pf-kv-v">${escapeHtml(topRow.name)} · <strong>${escapeHtml(formatDatasetValue(topRow.val, activeDs, true, dispView))}</strong></span></div>`;
      }
      if (botRow) {
        html += `<div class="pf-kv-row"><span class="pf-kv-k">Lowest reporting</span><span class="pf-kv-v">${escapeHtml(botRow.name)} · <strong>${escapeHtml(formatDatasetValue(botRow.val, activeDs, true, dispView))}</strong></span></div>`;
      }
      html += `<div class="pf-kv-row"><span class="pf-kv-k">Coverage</span><span class="pf-kv-v">${viewCtx.matched} / ${viewCtx.total}</span></div>`;
      html += `</div></div>`;
    }

    if (sourceText || activeDs.year) {
      html += `<div class="pf-source-foot"><span>${escapeHtml(sourceText ? `Source: ${sourceText}` : 'SQLite Atlas')}</span><span>${escapeHtml(activeDs.year || '')}</span></div>`;
    }

    return html;
  }

  function canonicalPartyIdentity(partyName, partyCode) {
    const cKey = normalizeCategoryKey(partyCode || '');
    const nKey = normalizeCategoryKey(partyName || '');
    const resolved = (nKey && PARTY_NAME_BY_KEY[nKey]) || (cKey && PARTY_NAME_BY_KEY[cKey]) || partyName || partyCode || '';
    return normalizeCategoryKey(resolved);
  }

  function renderConstituencyTimelineSection(cachedDetails, activeDs, currentPeriod) {
    const tl = (cachedDetails && Array.isArray(cachedDetails.seat_timeline)) ? cachedDetails.seat_timeline : [];
    if (tl.length < 2) return '';

    const entries = tl.map((e) => {
      const pName = String(e.party_name || '').trim();
      const pCode = String(e.party_code || '').trim();
      const canon = canonicalPartyIdentity(pName, pCode);
      const dispParty = pCode && pName && pCode.toLowerCase() !== pName.toLowerCase()
        ? `${pName} (${pCode})`
        : (pName || pCode || '—');
      const shortParty = pCode || pName || '—';
      const color = (pName || pCode) ? resolvePartyColorForLabel(pName || pCode, activeDs, pCode) : '#64748b';
      return Object.assign({}, e, { canon, dispParty, shortParty, color });
    });

    const badges = [];
    for (let i = 1; i < entries.length; i++) {
      const prev = entries[i - 1];
      const curr = entries[i];
      if (!prev.canon || !curr.canon) continue;
      const flipped = prev.canon !== curr.canon;
      const prefix = flipped ? 'Flipped' : 'Held';
      const verb = (prev.period === currentPeriod && curr.period !== currentPeriod)
        ? `${prefix} in ${curr.period}`
        : `${prefix} in ${curr.period} from ${prev.period}`;
      const detail = flipped ? `${prev.shortParty} → ${curr.shortParty}` : curr.shortParty;
      badges.push({ flipped, text: `${verb} · ${detail}` });
    }

    const spanLabel = `${entries[0].period}–${entries[entries.length - 1].period}`;

    return `
      <div class="pf-section pc-timeline-section">
        <div class="pf-section-hdr">
          <span class="pf-section-title">Timeline</span>
          <span class="pf-glance-period">${escapeHtml(spanLabel)}</span>
        </div>
        ${badges.length ? `
          <div class="pc-timeline-badges">
            ${badges.map((b) => `<span class="pc-flip-badge ${b.flipped ? 'is-flipped' : 'is-held'}">${escapeHtml(b.text)}</span>`).join('')}
          </div>` : ''}
        <div class="pc-timeline-list">
          ${entries.map((e, idx) => {
            const latestIdx = entries.length - 1;
            const isViewing = currentPeriod ? e.period === currentPeriod : idx === latestIdx;
            const isLatest = idx === latestIdx;
            let rowTag = '';
            if (isLatest) rowTag = 'Current';
            else if (isViewing) rowTag = 'Viewing';
            else rowTag = 'Past';
            const prev = idx > 0 ? entries[idx - 1] : null;
            let shiftHtml = '';
            if (prev && prev.canon && e.canon) {
              const fl = prev.canon !== e.canon;
              shiftHtml = `<span class="pc-tl-shift ${fl ? 'is-flip' : 'is-held'}">${fl ? 'Flipped' : 'Held'}</span>`;
            }
            const candParts = [];
            if (e.winner_name) candParts.push(e.winner_name);
            if (e.margin != null) {
              candParts.push(`Margin ${formatCleanNumber(Number(e.margin), 0)}${e.margin_pct != null ? ` (${stripTrailingZeros(Number(e.margin_pct).toFixed(2))}%)` : ''}`);
            } else if (e.margin_pct != null) {
              candParts.push(`Margin ${stripTrailingZeros(Number(e.margin_pct).toFixed(2))}%`);
            }
            return `
              <button type="button" class="pc-tl-row ${isViewing ? 'is-active' : ''}" data-tl-period="${escapeHtml(e.period)}" title="Switch map to ${escapeHtml(e.period)}">
                <div class="pc-tl-year-col">
                  <span class="pc-tl-year">${escapeHtml(e.period)}</span>
                  ${rowTag ? `<span class="pc-tl-tag">${escapeHtml(rowTag)}</span>` : ''}
                </div>
                <div class="pc-tl-main">
                  <div class="pc-tl-party">
                    <span class="pc-tl-party-left">
                      <span class="hc-cat-dot" style="background:${escapeHtml(e.color)}"></span>
                      <span class="pc-tl-party-lbl">${escapeHtml(e.dispParty)}</span>
                    </span>
                    ${shiftHtml}
                  </div>
                  ${candParts.length ? `<div class="pc-tl-cand">${escapeHtml(candParts.join(' · '))}</div>` : ''}
                </div>
              </button>`;
          }).join('')}
        </div>
      </div>`;
  }

  function renderGeoProfileHtml(target, mode, feat, cachedDetails, activeDs, viewCtx) {
    const fid = featureId(mode, feat);
    const obsList = (cachedDetails && cachedDetails.observations) || [];
    const descList = (cachedDetails && cachedDetails.descriptive) || [];
    const profileList = (cachedDetails && Array.isArray(cachedDetails.profile_observations) && cachedDetails.profile_observations.length)
      ? cachedDetails.profile_observations
      : obsList.concat(descList);
    const histList = (cachedDetails && cachedDetails.historical) || [];

    let html = '';

    // Add Winner Name at top of Overview for Constituencies & Assembly
    if (mode === 'constituencies' || mode === 'assembly') {
      const allLocItems = obsList.concat(descList);
      const winCandRec = allLocItems.find((x) => /^winner\s*name$|^winning\s*candidate$|^winner$/.test(normalizeCategoryKey(x.name)));
      const winPartyRec =
        allLocItems.find((x) => /^winner\s*party\s*(?:abbr|abbreviation|code)$/.test(normalizeCategoryKey(x.name))) ||
        allLocItems.find((x) => /^winner\s*party(?:\s*name)?$|^party$/.test(normalizeCategoryKey(x.name)));
      const topSeatCand = (cachedDetails && Array.isArray(cachedDetails.seat_candidates) && cachedDetails.seat_candidates[0]) || null;
      const winNameVal = (winCandRec && winCandRec.value) ? String(winCandRec.value) : (topSeatCand ? topSeatCand.candidate_name : '');
      const wPartyStr = (winPartyRec && winPartyRec.value)
        ? String(winPartyRec.value).trim()
        : (topSeatCand ? (topSeatCand.party_code || topSeatCand.party_name || '').trim() : '');
      if (winNameVal) {
        const wColor = wPartyStr ? resolvePartyColorForLabel(wPartyStr, activeDs, topSeatCand ? topSeatCand.party_code : '') : '';
        html += `
          <div class="pc-winner-bar">
            <span class="pc-winner-lbl">Winner</span>
            <span class="pc-winner-name" style="display:inline-flex;align-items:center;gap:6px;text-align:right;">
              ${wColor ? `<span class="hc-cat-dot" style="background:${escapeHtml(wColor)}"></span>` : ''}
              <span>${escapeHtml(winNameVal)}${wPartyStr ? ` (${escapeHtml(wPartyStr)})` : ''}</span>
            </span>
          </div>`;
      }
    }

    const activeMatchedInStateProfile = mode === 'states' && activeDs && viewCtx && viewCtx.view === 'value' && viewCtx.type !== 'categorical'
      ? (STATE_HOVER_KPI_SPECS.concat(STATE_HOVER_LIST_SPECS)).some((sp) => {
          const nm = normText(activeDs.name);
          return sp.test(nm) || (sp.fallback && sp.fallback(nm));
        })
      : false;

    // B. Active Indicator Spotlight (skipped on States when Value view already appears in the State KPI grid/list)
    if (activeDs && viewCtx && !activeMatchedInStateProfile) {
      const rec = resolvedFeatureData(viewCtx, mode, feat);
      const v = viewCtx.view;
      const p = activeDs.year || '';
      const dupP = !p || p === 'Static' || activeDs.name.toLowerCase().includes(p.toLowerCase());
      const pTag = (v === 'abs_change' || v === 'pct_change')
        ? (viewCtx.compare ? `${viewCtx.compare.from}–${viewCtx.compare.to}` : '')
        : (dupP ? '' : p);
      const indTitle = [activeDs.name, pTag].filter(Boolean).join(' · ');

      html += `<div class="pf-hero-label"><span>${escapeHtml(indTitle)}</span></div>`;

      if (viewCtx.type === 'categorical') {
        const val = rec && rec.value != null && rec.value !== '' ? String(rec.value) : null;
        if (val) {
          const catCol = (viewCtx.categoryColors && viewCtx.categoryColors[val]) || '#64748b';
          const catInfo = (viewCtx.categories || []).find((c) => c.label === val);
          html += `
            <div class="pf-hero-val-row">
              <span class="pf-hero-val is-cat"><span class="hc-cat-dot" style="background:${escapeHtml(catCol)}"></span>${escapeHtml(val)}</span>
            </div>`;
          if (catInfo) {
            html += `<div class="pf-hero-meta"><span>${catInfo.count} of ${viewCtx.total} ${mode === 'states' ? 'states & UTs' : 'regions'}</span></div>`;
          }
        } else {
          html += `<div class="pf-hero-val-row"><span class="pf-hero-val" style="font-size:17px;color:var(--text-3);">No data for ${escapeHtml(activeDs.year || 'selected period')}</span></div>`;
        }
      } else if (v === 'abs_change' || v === 'pct_change') {
        const cmp = viewCtx.compare;
        if (!rec || rec.baselineInvalid) {
          html += `<div class="pf-hero-val-row"><span class="pf-hero-val" style="font-size:17px;color:var(--text-3);">${rec && rec.baselineInvalid ? 'Not applicable (0 baseline)' : 'No comparison data'}</span></div>`;
        } else {
          html += `<div class="pf-hero-val-row"><span class="pf-hero-val ${getDeltaCssClass(rec.value, activeDs, 'hc')}">${escapeHtml(formatDatasetValue(rec.value, activeDs, true, v))}</span></div>`;
          if (cmp && rec.fromVal != null && rec.toVal != null) {
            html += `<div class="pf-hero-meta"><span>${escapeHtml(cmp.from)}: ${escapeHtml(formatDatasetValue(rec.fromVal, activeDs, true, 'value'))} → ${escapeHtml(cmp.to)}: ${escapeHtml(formatDatasetValue(rec.toVal, activeDs, true, 'value'))}</span></div>`;
          }
        }
        const pts = buildSeriesPointsForLocation(activeDs, fid);
        if (pts.length >= 2) html += buildSparklineSvg(pts, null, cmp, 'pf-spark-grad', 44, getIndicatorAccentColor(activeDs, v));
      } else if (v === 'rank') {
        if (rec && rec.rank) {
          const dBadge = formatDeltaBadge(getPreviousPeriodComparison(activeDs, fid, activeDs.year), activeDs);
          html += `
            <div class="pf-hero-val-row">
              <span class="pf-hero-val">${escapeHtml(`${ordinalSuffix(rec.rank)} of ${rec.rankTotal}`)}</span>
            </div>
            <div class="pf-hero-meta">
              <span>Value: <strong>${escapeHtml(formatDatasetValue(rec.rawValue, activeDs, false, 'value'))}</strong></span>
              ${dBadge ? `<span class="${dBadge.cls}">${escapeHtml(dBadge.text)}</span>` : ''}
            </div>`;
        } else {
          html += `<div class="pf-hero-val-row"><span class="pf-hero-val" style="font-size:17px;color:var(--text-3);">Unranked (no data)</span></div>`;
        }
        const pts = buildSeriesPointsForLocation(activeDs, fid);
        if (pts.length >= 2) html += buildSparklineSvg(pts, activeDs.year, null, 'pf-spark-grad', 44, getIndicatorAccentColor(activeDs, v));
      } else {
        // Numeric Value view
        if (rec && rec.value != null && rec.value !== '') {
          const compact = formatDatasetValue(rec.value, activeDs, true, 'value');
          const exact = formatDatasetValue(rec.value, activeDs, false, 'value');
          const rankTxt = rec.rank ? `${ordinalSuffix(rec.rank)} of ${rec.rankTotal}` : '';
          const dBadge = formatDeltaBadge(getPreviousPeriodComparison(activeDs, fid, activeDs.year), activeDs);
          html += `
            <div class="pf-hero-val-row">
              <span class="pf-hero-val">${escapeHtml(compact)}</span>
              ${exact !== compact ? `<span class="pf-hero-exact">${escapeHtml(exact)}</span>` : ''}
            </div>
            ${rankTxt || dBadge ? `<div class="pf-hero-meta"><span>${escapeHtml(rankTxt)}</span>${dBadge ? `<span class="${dBadge.cls}">${escapeHtml(dBadge.text)}</span>` : ''}</div>` : ''}`;
        } else {
          html += `<div class="pf-hero-val-row"><span class="pf-hero-val" style="font-size:17px;color:var(--text-3);">No data for ${escapeHtml(activeDs.year || 'selected period')}</span></div>`;
        }
        const pts = buildSeriesPointsForLocation(activeDs, fid);
        if (pts.length >= 2) html += buildSparklineSvg(pts, activeDs.year, null, 'pf-spark-grad', 44, getIndicatorAccentColor(activeDs, v));
      }
    }

    if (mode === 'constituencies' || mode === 'assembly') {
      html += renderConstituencyTimelineSection(cachedDetails, activeDs, activeLocationPeriod(mode));
    }

    // C. At a Glance
    const activeIdNum = activeDs ? activeDs.numericId : -1;
    if (mode === 'constituencies' || mode === 'assembly') {
      const allLoc = obsList.concat(descList);
      const isPctRec = (o) => String(o.unit || '').trim() === '%' || String(o.slug || '').toLowerCase().includes('pct') || /%|percent/.test(String(o.name || '').toLowerCase());
      const findLocRec = (fn) => allLoc.find(fn) || null;
      const topSeat = (cachedDetails && Array.isArray(cachedDetails.seat_candidates) && cachedDetails.seat_candidates[0]) || null;
      const runnerSeat = (cachedDetails && Array.isArray(cachedDetails.seat_candidates) && cachedDetails.seat_candidates[1]) || null;

      const cTypeRec = findLocRec((o) => /^(constituency type|seat type|reservation)$/.test(normalizeCategoryKey(o.name)));
      const cTypeVal = (cTypeRec && cTypeRec.value != null && String(cTypeRec.value).trim() !== '')
        ? String(cTypeRec.value).trim()
        : ((feat.properties && (feat.properties.ac_category || feat.properties.pc_category))
          ? String(feat.properties.ac_category || feat.properties.pc_category).trim()
          : '—');

      const turnoutRec = findLocRec((o) => o.data_type === 'numeric' && (normalizeCategoryKey(o.name).includes('turnout') || /\bpoll(?:ing)?\s*(?:pct|percent|%)/.test(normalizeCategoryKey(o.name))));
      const validRec = findLocRec((o) => o.data_type === 'numeric' && !isPctRec(o) && /^(?:total\s*)?valid\s*votes$|^total\s*votes\s*polled/.test(normalizeCategoryKey(o.name)));
      const elecRec = findLocRec((o) => o.data_type === 'numeric' && (normalizeCategoryKey(o.name).includes('elector') || normalizeCategoryKey(o.name).includes('registered voter')));
      let turnoutNum = (turnoutRec && turnoutRec.value != null && Number.isFinite(Number(turnoutRec.value)))
        ? Number(turnoutRec.value)
        : (topSeat && topSeat.turnout_pct != null ? Number(topSeat.turnout_pct) : null);
      if (turnoutNum == null && validRec && elecRec && Number(elecRec.value) > 0 && Number.isFinite(Number(validRec.value))) {
        turnoutNum = (Number(validRec.value) / Number(elecRec.value)) * 100;
      }
      const turnoutVal = turnoutNum != null && Number.isFinite(turnoutNum)
        ? `${stripTrailingZeros(turnoutNum.toFixed(2))}%`
        : '—';

      const wVotesRec = findLocRec((o) => o.data_type === 'numeric' && !isPctRec(o) && !normalizeCategoryKey(o.name).includes('runner') && /^(winner vote secured|winner votes|winning votes|candidate votes|votes secured)$/.test(normalizeCategoryKey(o.name)));
      const wVotesNum = (wVotesRec && wVotesRec.value != null && Number.isFinite(Number(wVotesRec.value)))
        ? Number(wVotesRec.value)
        : (topSeat && topSeat.votes != null ? Number(topSeat.votes) : null);
      const wVotesVal = wVotesNum != null && Number.isFinite(wVotesNum)
        ? formatDatasetValue(wVotesNum, { valueType: 'numeric', unit: '' }, true, 'value')
        : '—';

      const mPctRec = findLocRec((o) => o.data_type === 'numeric' && isPctRec(o) && normalizeCategoryKey(o.name).includes('margin'));
      const mPctVal = (mPctRec && mPctRec.value != null && Number.isFinite(Number(mPctRec.value)))
        ? `${stripTrailingZeros(Number(mPctRec.value).toFixed(2))}%`
        : '—';

      const mAbsRec = findLocRec((o) => o.data_type === 'numeric' && !isPctRec(o) && normalizeCategoryKey(o.name).includes('margin'));
      const mAbsVal = (mAbsRec && mAbsRec.value != null && Number.isFinite(Number(mAbsRec.value)))
        ? formatDatasetValue(Number(mAbsRec.value), { valueType: 'numeric', unit: '' }, true, 'value')
        : '—';

      const rPartyAbbrRec = findLocRec((o) => /\brunner\b.*\bparty\b.*\b(abbr|abbreviation|code)\b/.test(normalizeCategoryKey(o.name)));
      const rPartyNameRec = findLocRec((o) => /\brunner\b.*\bparty\b/.test(normalizeCategoryKey(o.name)) && !/\b(abbr|abbreviation|code|symbol)\b/.test(normalizeCategoryKey(o.name)));
      const rAbbr = rPartyAbbrRec && rPartyAbbrRec.value != null ? String(rPartyAbbrRec.value).trim() : (runnerSeat ? (runnerSeat.party_code || '').trim() : '');
      const rName = rPartyNameRec && rPartyNameRec.value != null ? String(rPartyNameRec.value).trim() : (runnerSeat ? (runnerSeat.party_name || '').trim() : '');
      let rPartyVal = '—';
      if (rName && rAbbr && rName.toLowerCase() !== rAbbr.toLowerCase()) {
        rPartyVal = `${rName} (${rAbbr})`;
      } else if (rName || rAbbr) {
        rPartyVal = rName || rAbbr;
      }

      const pcGlanceFields = [
        { label: 'Constituency Type', val: cTypeVal },
        { label: 'Voter Turnout %', val: turnoutVal },
        { label: 'Winner Votes Secured', val: wVotesVal },
        { label: 'Margin %', val: mPctVal },
        { label: 'Margin', val: mAbsVal },
        { label: 'Runner Up Party', val: rPartyVal }
      ];

      html += `
        <div class="pf-section">
          <div class="pf-section-hdr"><span class="pf-section-title">Constituency at a glance</span></div>
          <div class="pf-glance-grid">${pcGlanceFields.map((fld) => `
            <div class="pf-glance-item is-static">
              <div class="pf-glance-lbl">${escapeHtml(fld.label)}</div>
              <div class="pf-glance-val" ${fld.val === '—' ? 'style="color:var(--text-3);font-weight:500;"' : ''}>${escapeHtml(fld.val)}</div>
            </div>`).join('')}</div>
        </div>`;
    } else if (mode === 'states') {
      const allStatePool = profileList.concat(descList.filter((d) => !profileList.some((p) => p.indicator_id === d.indicator_id)));
      const matchedStateIds = new Set();
      const resolveStateSpec = (spec) => {
        const rec = matchOverviewSpec(allStatePool, spec);
        if (!rec) return { label: spec.label, valText: '—', period: '', rankText: '', indicatorId: null, isEmpty: true };
        matchedStateIds.add(rec.indicator_id);
        const valText = formatOverviewSpecValue(rec.value, rec, spec);
        const hasVal = valText !== '—';
        const pLbl = (rec.period && rec.period !== 'Static') ? rec.period : '';
        const rkTxt = (rec.data_type === 'numeric' && rec.rank && rec.rank_total > 1)
          ? `${ordinalSuffix(rec.rank)} of ${rec.rank_total}`
          : '';
        return { label: spec.label, valText, period: pLbl, rankText: rkTxt, indicatorId: rec.indicator_id, isEmpty: !hasVal };
      };

      const stateKpis = STATE_HOVER_KPI_SPECS.map(resolveStateSpec);
      const stateList = STATE_HOVER_LIST_SPECS.map(resolveStateSpec);

      html += `
        <div class="st-kpi-grid">${stateKpis.map((k) => {
          const clickAttr = (k.indicatorId && !k.isEmpty) ? `data-select-metric="${escapeHtml(String(k.indicatorId))}" title="Show ${escapeHtml(k.label)} on map"` : '';
          return `
            <div class="st-kpi-tile ${clickAttr ? 'is-clickable' : ''}" ${clickAttr}>
              <div class="st-kpi-head">
                <span class="st-kpi-lbl">${escapeHtml(k.label)}</span>
                ${k.period ? `<span class="st-kpi-period">${escapeHtml(k.period)}</span>` : ''}
              </div>
              <div class="st-kpi-val ${k.isEmpty ? 'is-empty' : ''}">${escapeHtml(k.valText)}</div>
              ${k.rankText ? `<div class="st-kpi-sub">${escapeHtml(k.rankText)}</div>` : ''}
            </div>`;
        }).join('')}</div>
        <div class="pf-section">
          <div class="pf-section-hdr"><span class="pf-section-title">Economic &amp; Development Indicators</span></div>
          <div class="st-metric-list">${stateList.map((r) => {
            const clickAttr = r.indicatorId ? `data-select-metric="${escapeHtml(String(r.indicatorId))}" title="Show ${escapeHtml(r.label)} on map"` : '';
            return `
              <div class="st-metric-row ${clickAttr ? 'is-clickable' : ''}" ${clickAttr}>
                <div class="st-metric-left">
                  <span class="st-metric-name">${escapeHtml(r.label)}</span>
                  ${r.period ? `<span class="st-metric-per">${escapeHtml(r.period)}</span>` : ''}
                </div>
                <div class="st-metric-right">
                  <span class="st-metric-val ${r.isEmpty ? 'is-empty' : ''}">${escapeHtml(r.valText)}</span>
                  ${r.rankText ? `<span class="st-metric-rank">${escapeHtml(r.rankText)}</span>` : ''}
                </div>
              </div>`;
          }).join('')}</div>
        </div>`;

      // Extra Government (Chief Minister / Governor / Historical tenure, excluding seats already shown in grid)
      const refPeriodLabel = activeDs ? activeDs.year : '';
      const refYear = extractPeriodYear(refPeriodLabel, null);
      const govKw = ['chief minister', 'governor', 'ruling party', 'government', 'party', 'appointment', 'formation'];
      const govExclude = (n) => /\b(lok\s*sabha|assembly|vidhan\s*sabha)\b.*\bseats?\b/.test(n);
      const govObs = obsList.filter((o) =>
        !matchedStateIds.has(o.indicator_id) && !govExclude(normText(o.name)) &&
        (o.category === 'Politics' || govKw.some((kw) => normText(o.name).includes(kw)))
      );
      const govDesc = descList.filter((d) =>
        !matchedStateIds.has(d.indicator_id) && !govExclude(normText(d.name)) &&
        (d.category === 'Politics' || govKw.some((kw) => normText(d.name).includes(kw)))
      );
      const govHistFiltered = findHistoricalMatchesForPeriod(
        histList.filter((h) => govKw.some((kw) => normText(h.indicator_name).includes(kw)) || true),
        refPeriodLabel
      );

      const govRows = [];
      govHistFiltered.forEach((hr) => {
        const attrs = Object.entries(hr.attributes || {}).map(([k, val]) => `${k}: ${val}`).join(' · ');
        const tenure = `${hr.start_date ? formatYearOnly(hr.start_date) : '?'}–${hr.end_date ? formatYearOnly(hr.end_date) : 'Present'}`;
        const valText = [hr.record_title, attrs, `(${tenure})`].filter(Boolean).join(' · ');
        govRows.push({ label: hr.indicator_name, val: valText });
      });
      govObs.forEach((o) => {
        if (o.indicator_id === activeIdNum) return;
        govRows.push({
          label: `${o.name}${o.period && o.period !== 'Static' ? ` (${o.period})` : ''}`,
          val: formatDatasetValue(o.value, { valueType: o.data_type, unit: o.unit }, false, 'value')
        });
      });
      govDesc.forEach((d) => {
        govRows.push({ label: d.name, val: String(d.value ?? '—') });
      });

      if (govRows.length) {
        const hasHistRef = Boolean(refYear && govHistFiltered.some((h) => h.isHistoricalContext && h.end_date));
        const isLong = govRows.length > 4;
        const shownRows = (isLong && state.detailsCollapsed.government) ? govRows.slice(0, 3) : govRows;
        html += `
          <div class="pf-section">
            <div class="pf-section-hdr">
              <span class="pf-section-title">Government</span>
              ${isLong ? `<button type="button" class="pf-collapse-btn" data-toggle-section="government">${state.detailsCollapsed.government ? `Show all (${govRows.length})` : 'Collapse'}</button>` : ''}
            </div>
            ${hasHistRef ? `<div class="pf-hist-note">Historical record matching ${escapeHtml(String(refPeriodLabel))}</div>` : ''}
            <div class="pf-kv-list">${shownRows.map((row) => `
              <div class="pf-kv-row ${String(row.val).length > 36 ? 'is-stacked' : ''}">
                <span class="pf-kv-k">${escapeHtml(row.label)}</span>
                <span class="pf-kv-v">${escapeHtml(row.val)}</span>
              </div>`).join('')}</div>
          </div>`;
      }

      // Extra Geography descriptive fields (excluding Capital, Region, Forest Cover already shown)
      const geoKw = ['landscape', 'river', 'mountain', 'highest point', 'peak', 'neighbour', 'border', 'climate', 'coastline', 'terrain'];
      const excludeGeo = new Set(['capital', 'region', 'geographical region']);
      const geoRows = [];
      descList.forEach((d) => {
        const n = normText(d.name);
        if (matchedStateIds.has(d.indicator_id) || excludeGeo.has(n)) return;
        if (d.category === 'Geography' || d.category === 'Environment' || geoKw.some((kw) => n.includes(kw))) {
          geoRows.push({ label: d.name, val: String(d.value ?? '—') });
        }
      });
      obsList.forEach((o) => {
        const n = normText(o.name);
        if (matchedStateIds.has(o.indicator_id) || o.indicator_id === activeIdNum || excludeGeo.has(n)) return;
        if ((o.category === 'Geography' || geoKw.some((kw) => n.includes(kw))) && o.data_type === 'categorical') {
          geoRows.push({ label: o.name, val: String(o.value ?? '—') });
        }
      });
      if (geoRows.length) {
        const isLong = geoRows.length > 4;
        const shownGeo = (isLong && state.detailsCollapsed.geography) ? geoRows.slice(0, 3) : geoRows;
        html += `
          <div class="pf-section">
            <div class="pf-section-hdr">
              <span class="pf-section-title">Geography</span>
              ${isLong ? `<button type="button" class="pf-collapse-btn" data-toggle-section="geography">${state.detailsCollapsed.geography ? `Show all (${geoRows.length})` : 'Collapse'}</button>` : ''}
            </div>
            <div class="pf-kv-list">${shownGeo.map((row) => `
              <div class="pf-kv-row ${String(row.val).length > 34 ? 'is-stacked' : ''}">
                <span class="pf-kv-k">${escapeHtml(row.label)}</span>
                <span class="pf-kv-v">${escapeHtml(row.val)}</span>
              </div>`).join('')}</div>
          </div>`;
      }
    } else {
      const glanceCandidates = obsList
        .filter((o) => o.indicator_id !== activeIdNum && !/\b(capital|region)\b/i.test(normText(o.name)))
        .slice()
        .sort((a, b) => patternScore(a.name, GLANCE_PATTERNS) - patternScore(b.name, GLANCE_PATTERNS) || a.name.localeCompare(b.name))
        .slice(0, 6);

      if (glanceCandidates.length) {
        const glanceTitle = mode === 'states' ? 'State at a glance' : 'District at a glance';
        html += `
          <div class="pf-section">
            <div class="pf-section-hdr"><span class="pf-section-title">${glanceTitle}</span></div>
            <div class="pf-glance-grid">${glanceCandidates.map((o) => {
              const val = formatDatasetValue(o.value, { valueType: o.data_type, unit: o.unit }, true, 'value');
              const pLbl = o.period && o.period !== 'Static' ? o.period : '';
              return `
                <div class="pf-glance-item" data-select-metric="${escapeHtml(String(o.indicator_id))}" title="Click to view ${escapeHtml(o.name)} on map">
                  <div class="pf-glance-lbl">${escapeHtml(o.name)}${pLbl ? `<span class="pf-glance-period">${escapeHtml(pLbl)}</span>` : ''}</div>
                  <div class="pf-glance-val">${escapeHtml(val)}</div>
                </div>`;
            }).join('')}</div>
          </div>`;
      }

      // D. Where the region stands (only when >= 2 ranked numeric indicators exist)
      const rankedIndicators = obsList
        .filter((o) => o.data_type === 'numeric' && o.rank && o.rank_total > 1)
        .slice()
        .sort((a, b) => patternScore(a.name, STANDING_PATTERNS) - patternScore(b.name, STANDING_PATTERNS) || a.rank - b.rank)
        .slice(0, 6);

      if (rankedIndicators.length >= 2) {
        const standTitle = mode === 'states' ? 'Where the state stands' : 'District standing';
        html += `
          <div class="pf-section">
            <div class="pf-section-hdr"><span class="pf-section-title">${standTitle}</span></div>
            <div class="pf-stand-list">${rankedIndicators.map((o) => {
              const useParent = mode === 'districts' && o.parent_rank && o.parent_total > 1;
              const rk = useParent ? o.parent_rank : o.rank;
              const tot = useParent ? o.parent_total : o.rank_total;
              const pct = tot > 1 ? Math.max(6, Math.min(94, 94 - ((rk - 1) / (tot - 1)) * 88)) : 50;
              const rankText = `${ordinalSuffix(rk)} of ${tot}`;
              return `
                <div class="pf-stand-row" data-select-metric="${escapeHtml(String(o.indicator_id))}" title="View ${escapeHtml(o.name)} on map">
                  <span class="pf-stand-name">${escapeHtml(o.name)}</span>
                  <div class="pf-stand-track"><span class="pf-stand-dot" style="left:${pct.toFixed(1)}%"></span></div>
                  <span class="pf-stand-rank">${escapeHtml(rankText)}</span>
                </div>`;
            }).join('')}</div>
          </div>`;
      }

      // E. Government (historical-period aware & collapsible if long)
      const refPeriodLabel = activeDs ? activeDs.year : '';
      const refYear = extractPeriodYear(refPeriodLabel, null);
      const govKw = ['chief minister', 'governor', 'ruling party', 'government', 'party', 'lok sabha seats', 'assembly seats', 'vidhan sabha', 'mp', 'mla', 'appointment', 'formation'];
      const govObs = obsList.filter((o) =>
        o.category === 'Politics' || govKw.some((kw) => normText(o.name).includes(kw))
      );
      const govDesc = descList.filter((d) =>
        d.category === 'Politics' || govKw.some((kw) => normText(d.name).includes(kw))
      );
      const govHistFiltered = findHistoricalMatchesForPeriod(
        histList.filter((h) => govKw.some((kw) => normText(h.indicator_name).includes(kw)) || true),
        refPeriodLabel
      );

      const govRows = [];
      govHistFiltered.forEach((hr) => {
        const attrs = Object.entries(hr.attributes || {}).map(([k, val]) => `${k}: ${val}`).join(' · ');
        const tenure = `${hr.start_date ? formatYearOnly(hr.start_date) : '?'}–${hr.end_date ? formatYearOnly(hr.end_date) : 'Present'}`;
        const valText = [hr.record_title, attrs, `(${tenure})`].filter(Boolean).join(' · ');
        govRows.push({ label: hr.indicator_name, val: valText, isHistNote: Boolean(refYear && hr.isHistoricalContext) });
      });
      govObs.forEach((o) => {
        if (o.indicator_id === activeIdNum) return;
        govRows.push({
          label: `${o.name}${o.period && o.period !== 'Static' ? ` (${o.period})` : ''}`,
          val: formatDatasetValue(o.value, { valueType: o.data_type, unit: o.unit }, false, 'value')
        });
      });
      govDesc.forEach((d) => {
        govRows.push({ label: d.name, val: String(d.value ?? '—') });
      });

      if (govRows.length) {
        const hasHistRef = Boolean(refYear && govHistFiltered.some((h) => h.isHistoricalContext && h.end_date));
        const isLong = govRows.length > 4;
        const shownRows = (isLong && state.detailsCollapsed.government) ? govRows.slice(0, 3) : govRows;
        html += `
          <div class="pf-section">
            <div class="pf-section-hdr">
              <span class="pf-section-title">Government</span>
              ${isLong ? `<button type="button" class="pf-collapse-btn" data-toggle-section="government">${state.detailsCollapsed.government ? `Show all (${govRows.length})` : 'Collapse'}</button>` : ''}
            </div>
            ${hasHistRef ? `<div class="pf-hist-note">Historical record matching ${escapeHtml(String(refPeriodLabel))}</div>` : ''}
            <div class="pf-kv-list">${shownRows.map((row) => `
              <div class="pf-kv-row ${String(row.val).length > 36 ? 'is-stacked' : ''}">
                <span class="pf-kv-k">${escapeHtml(row.label)}</span>
                <span class="pf-kv-v">${escapeHtml(row.val)}</span>
              </div>`).join('')}</div>
          </div>`;
      }

      // F. Geography (concise descriptive/static geographical fields, collapsible if > 4)
      const geoKw = ['region', 'landscape', 'river', 'mountain', 'highest point', 'peak', 'neighbour', 'border', 'forest', 'climate', 'coastline', 'terrain'];
      const excludeIdent = new Set(['capital', 'region', 'geographical region']);
      const geoRows = [];
      descList.forEach((d) => {
        const n = normText(d.name);
        if (excludeIdent.has(n)) return;
        if (d.category === 'Geography' || d.category === 'Environment' || geoKw.some((kw) => n.includes(kw))) {
          geoRows.push({ label: d.name, val: String(d.value ?? '—') });
        }
      });
      obsList.forEach((o) => {
        const n = normText(o.name);
        if (o.indicator_id === activeIdNum || excludeIdent.has(n)) return;
        if ((o.category === 'Geography' || geoKw.some((kw) => n.includes(kw))) && o.data_type === 'categorical') {
          geoRows.push({ label: o.name, val: String(o.value ?? '—') });
        }
      });

      if (geoRows.length) {
        const isLong = geoRows.length > 4;
        const shownGeo = (isLong && state.detailsCollapsed.geography) ? geoRows.slice(0, 3) : geoRows;
        html += `
          <div class="pf-section">
            <div class="pf-section-hdr">
              <span class="pf-section-title">Geography</span>
              ${isLong ? `<button type="button" class="pf-collapse-btn" data-toggle-section="geography">${state.detailsCollapsed.geography ? `Show all (${geoRows.length})` : 'Collapse'}</button>` : ''}
            </div>
            <div class="pf-kv-list">${shownGeo.map((row) => `
              <div class="pf-kv-row ${String(row.val).length > 34 ? 'is-stacked' : ''}">
                <span class="pf-kv-k">${escapeHtml(row.label)}</span>
                <span class="pf-kv-v">${escapeHtml(row.val)}</span>
              </div>`).join('')}</div>
          </div>`;
      }

      // G. Key Observations (mathematical, max 3)
      const observations = buildKeyObservations(activeDs, fid, activeDs ? activeDs.year : '');
      if (observations.length) {
        html += `
          <div class="pf-section">
            <div class="pf-section-hdr"><span class="pf-section-title">Key Observations</span></div>
            <div class="pf-obs-list">${observations.map((obs) => `<div class="pf-obs-item">${escapeHtml(obs)}</div>`).join('')}</div>
          </div>`;
      }
    }

    // Fallback when location truly has zero stored observations / attributes
    if (!html) {
      html = `
        <div class="detail-empty-box">
          <strong>No records for ${escapeHtml(target.label)}</strong>
          Upload datasets covering ${escapeHtml(SOURCES[mode].label)} in the <b>Database</b> tab.
        </div>`;
    }

    return html;
  }

  // ---------- Top-Right Overview / Profile Panel ----------
  function syncDetailsButtonState() {
    const btn = $('toggle-details-btn');
    const drop = $('details-dropdown');
    if (!btn || !drop) return;
    btn.classList.toggle('hidden', state.view === 'database');
    btn.setAttribute('aria-expanded', state.detailsOpen ? 'true' : 'false');
    btn.classList.toggle('active', state.detailsOpen);
    drop.classList.toggle('hidden', !state.detailsOpen || state.view === 'database');
  }

  function syncDetailsTabChrome() {
    const target = state.pinnedSelection || state.hoverPreview;
    const isNationalConst = (state.view === 'constituencies' || state.view === 'assembly') && !target;
    const hideRankings = state.view === 'constituencies' || state.view === 'assembly' || state.view === 'geo' || currentGeoMode() === 'states';
    if (hideRankings && state.detailsTab === 'rankings') {
      state.detailsTab = 'records';
    }
    if (!isNationalConst && state.detailsTab === 'history') {
      state.detailsTab = 'records';
    }
    const rkBtn = document.querySelector('.details-tab[data-details-tab="rankings"]');
    if (rkBtn) rkBtn.classList.toggle('hidden', hideRankings);

    const histBtn = document.querySelector('.details-tab[data-details-tab="history"]');
    if (histBtn) histBtn.classList.toggle('hidden', !isNationalConst);

    const dropdownEl = $('details-dropdown');
    const isIndiaV2 = Boolean(state.indiaDetailsV2 && state.view === 'map' && !state.drilledState && currentGeoMode() === 'states');
    const isDistV2 = Boolean(state.districtDetailsV2 && state.view === 'districts' && currentGeoMode() === 'districts');
    const isV2Panel = isIndiaV2 || isDistV2;
    if (dropdownEl) {
      dropdownEl.classList.toggle('is-national-const', isNationalConst);
      dropdownEl.classList.toggle('is-hide-eyebrow', isNationalConst || isV2Panel);
      dropdownEl.classList.toggle('is-india-v2', isV2Panel);
    }

    document.querySelectorAll('.details-tab').forEach((btn) => {
      const isAct = btn.dataset.detailsTab === state.detailsTab;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
    if ($('details-tab-records')) $('details-tab-records').classList.toggle('hidden', state.detailsTab !== 'records');
    if ($('details-tab-analysis')) $('details-tab-analysis').classList.toggle('hidden', state.detailsTab !== 'analysis');
    if ($('details-tab-history')) $('details-tab-history').classList.toggle('hidden', !isNationalConst || state.detailsTab !== 'history');
    if ($('details-tab-rankings')) $('details-tab-rankings').classList.toggle('hidden', hideRankings || state.detailsTab !== 'rankings');
  }

  function switchDetailsTab(nextTab, scrollToPinnedRank = false) {
    state.detailsTab = nextTab;
    hidePanelChartTooltip();
    syncDetailsTabChrome();
    renderDetailsDropdown();
    if (nextTab === 'rankings' && scrollToPinnedRank) {
      requestAnimationFrame(() => {
        const pinnedRow = document.querySelector('#rankings-list .rk-list-row.is-pinned');
        if (pinnedRow) pinnedRow.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
    } else if ($('details-body')) {
      $('details-body').scrollTop = 0;
    }
  }

  function renderDetailsDropdown() {
    syncDetailsButtonState();
    syncDetailsTabChrome();
    if (!state.detailsOpen || state.view === 'database') return;

    const bodyEl = $('details-body');
    const prevScroll = bodyEl ? bodyEl.scrollTop : 0;
    const ctx = getVisibleMapContext();
    const curActiveDs = activeDatasetForMode(ctx.mode);
    syncVisualizationAccent(curActiveDs, state.activeViewResult ? state.activeViewResult.view : 'value');
    const target = state.pinnedSelection || state.hoverPreview;

    const eyebrowEl = $('details-eyebrow');
    const pinBadgeEl = $('details-pin-badge');
    const codeBadgeEl = $('details-code-badge');
    const titleEl = $('details-title');
    const subEl = $('details-subtitle');
    const exploreFooter = $('details-explore-footer');
    const drillBtn = $('details-drill-state-btn');
    const backBtn = $('details-back-india-btn');
    const recordsList = $('details-records-list');

    const isIndiaV2 = Boolean(state.indiaDetailsV2 && state.view === 'map' && !state.drilledState && ctx.mode === 'states');
    const isDistV2 = Boolean(state.districtDetailsV2 && state.view === 'districts' && ctx.mode === 'districts');
    if ((isIndiaV2 || isDistV2) && window.IndiaDetailsV2) {
      const geoMode = ctx.mode;
      const isDist = geoMode === 'districts';
      const stateScopeName = isDist ? (state.stateFilter || '') : '';
      if (target) {
        const isPinned = Boolean(
          state.pinnedSelection &&
          featureId(geoMode, target.feature) === featureId(state.pinnedSelection.mode, state.pinnedSelection.feature)
        );
        if (pinBadgeEl) pinBadgeEl.classList.toggle('hidden', !isPinned);
        if (backBtn) {
          backBtn.classList.remove('hidden');
          backBtn.textContent = isDist && stateScopeName ? `← ${stateScopeName}` : '← India';
        }
        if (eyebrowEl) eyebrowEl.textContent = '';
        if (titleEl) titleEl.textContent = target.label;
        if (codeBadgeEl) {
          const stCode = isDist
            ? (target.parentState ? featureStateCode({ properties: { ST_NM: target.parentState } }) : '')
            : featureStateCode(target.feature);
          codeBadgeEl.textContent = stCode;
          codeBadgeEl.classList.toggle('hidden', !stCode);
        }
        if (subEl) {
          const subTxt = isDist && target.parentState ? target.parentState : '';
          subEl.textContent = subTxt;
          subEl.classList.toggle('hidden', !subTxt);
        }
      } else {
        if (pinBadgeEl) pinBadgeEl.classList.add('hidden');
        if (codeBadgeEl) {
          const scopeCode = isDist && stateScopeName ? featureStateCode({ properties: { ST_NM: stateScopeName } }) : '';
          codeBadgeEl.textContent = scopeCode;
          codeBadgeEl.classList.toggle('hidden', !scopeCode);
        }
        if (backBtn) {
          backBtn.classList.toggle('hidden', !(isDist && stateScopeName));
          if (isDist && stateScopeName) backBtn.textContent = '← India';
        }
        if (eyebrowEl) eyebrowEl.textContent = '';
        if (titleEl) titleEl.textContent = isDist && stateScopeName ? stateScopeName : 'India';
        if (subEl) {
          subEl.textContent = '';
          subEl.classList.add('hidden');
        }
      }
      if (exploreFooter) exploreFooter.classList.add('hidden');

      const allModeFeatures = isDist
        ? ((allData.districts && allData.districts.features) || ctx.features || [])
        : ((allData.states && allData.states.features) || ctx.features || []);

      const selectPlaceByFid = (fid) => {
        const feat = allModeFeatures.find((f) => featureId(geoMode, f) === fid);
        if (!feat) return;
        state.hoverPreview = null;
        if (isDist && state.stateFilter) {
          const featSt = featureParentState('districts', feat);
          if (featSt && canonicalStateKey(featSt) !== canonicalStateKey(state.stateFilter)) {
            state.stateFilter = '';
            const filterEl = $('state-filter');
            if (filterEl) filterEl.value = '';
            renderActiveMapLayer(false);
          }
        }
        const curFid = state.pinnedSelection ? featureId(geoMode, state.pinnedSelection.feature) : '';
        if (curFid !== fid) {
          handleFeatureClick(geoMode, feat);
        } else {
          renderDetailsDropdown();
        }
        if (bodyEl) bodyEl.scrollTop = 0;
      };
      const v2Helpers = {
        fidFn: featureId,
        featName: featureName,
        parentStateFn: featureParentState,
        canonStateFn: canonicalStateKey,
        stateCodeByNameFn: (stNm) => (stNm ? featureStateCode({ properties: { ST_NM: stNm } }) : ''),
        indName: (ds) => {
          const info = parseIndicatorVariant(ds);
          return (info && info.groupName) || (ds && ds.name) || '';
        },
        getSiblings: (ds) => (isDist ? null : getStateVariantSiblings(ds)),
        matchDistrictDs: findMatchingIndicatorAcrossLevels,
        matchStateDs: findMatchingIndicatorAcrossLevels,
        ensureDistrictsReady: async () => {
          await Promise.all([
            ensureScriptData('districts'),
            ensureModeIndicatorsLoaded('districts')
          ]);
        },
        ensureStatesReady: async () => {
          await Promise.all([
            ensureScriptData('states'),
            ensureModeIndicatorsLoaded('states')
          ]);
        },
        ensureSeriesLoaded,
        formatValue: (num, ds) => formatDatasetValue(num, ds || { valueType: 'numeric', unit: '' }, true, 'value')
      };
      const onNeedV2Reload = () => {
        if (state.detailsOpen) renderDetailsDropdown();
      };

      if (state.detailsTab === 'records') {
        const viewCtx = curActiveDs ? (state.activeViewResult || computeViewData(curActiveDs, ctx.features, geoMode)) : null;
        if (curActiveDs && !curActiveDs.series) {
          ensureSeriesLoaded(curActiveDs).then(() => {
            if (state.detailsOpen) renderDetailsDropdown();
          });
        }
        window.IndiaDetailsV2.render({
          container: recordsList,
          activeDs: curActiveDs,
          target,
          geoMode,
          allFeatures: allModeFeatures,
          scopedFeatures: ctx.features || [],
          stateScopeName,
          stateFeatures: (allData.states && allData.states.features) || [],
          stateDatasets: datasetsForMode('states'),
          districtDatasets: datasetsForMode('districts'),
          districtFeatures: (allData.districts && allData.districts.features) || [],
          viewCtx,
          helpers: v2Helpers,
          onSelectStateFid: selectPlaceByFid,
          onSelectFeatureFid: selectPlaceByFid,
          onSelectIndicatorId: async (indId) => {
            const ds = datasetsForMode(geoMode).find((d) => d.id === indId);
            if (!ds) return;
            const seq = ++state.seriesLoadSeq;
            state.activeMetricByMode[geoMode] = ds.id;
            await ensureSeriesLoaded(ds);
            if (seq !== state.seriesLoadSeq) return;
            await ensureActiveValuesLoaded(ds, '');
            if (seq !== state.seriesLoadSeq) return;
            persistActiveMetrics();
            renderActiveMapLayer(false);
          },
          onNeedReload: onNeedV2Reload
        });
      } else if (state.detailsTab === 'analysis') {
        if (window.IndiaAnalysisV2) {
          if (curActiveDs && !curActiveDs.series) {
            ensureSeriesLoaded(curActiveDs).then(() => {
              if (state.detailsOpen) renderDetailsDropdown();
            });
          }
          window.IndiaAnalysisV2.render({
            container: $('analysis-content'),
            activeDs: curActiveDs,
            target,
            geoMode,
            allFeatures: allModeFeatures,
            scopedFeatures: ctx.features || [],
            stateScopeName,
            stateFeatures: (allData.states && allData.states.features) || [],
            stateDatasets: datasetsForMode('states'),
            districtFeatures: (allData.districts && allData.districts.features) || [],
            districtDatasets: datasetsForMode('districts'),
            helpers: v2Helpers,
            onSelectStateFid: selectPlaceByFid,
            onSelectFeatureFid: selectPlaceByFid,
            onNeedReload: onNeedV2Reload
          });
        } else {
          renderAnalysisTab(ctx, target);
        }
      } else if (state.detailsTab === 'rankings' && isDist) {
        renderRankingsTab(ctx);
      }

      if (bodyEl && prevScroll > 0) {
        bodyEl.scrollTop = prevScroll;
      }
      return;
    }

    if (target) {
      const mode = target.mode;
      const feat = target.feature;
      const name = target.label;
      const parent = target.parentState;
      const isPinned = Boolean(
        state.pinnedSelection &&
        featureId(mode, feat) === featureId(state.pinnedSelection.mode, state.pinnedSelection.feature)
      );

      if (pinBadgeEl) pinBadgeEl.classList.toggle('hidden', !isPinned);
      if (backBtn) {
        const showBack = Boolean(state.drilledState || (state.view === 'assembly' && state.assemblyState));
        backBtn.classList.toggle('hidden', !showBack);
        if (showBack) {
          backBtn.textContent = state.view === 'assembly' ? '← All States' : '← Back to India';
        }
      }

      const locId = featureId(mode, feat);
      const periodKey = activeLocationPeriod(mode);
      const cachedDetails = getCachedLocationDetails(locId, mode);

      if (mode === 'states') {
        const stCode = featureStateCode(feat);
        eyebrowEl.textContent = 'STATE / UT';
        titleEl.textContent = name;
        if (codeBadgeEl) {
          codeBadgeEl.textContent = stCode;
          codeBadgeEl.classList.remove('hidden');
        }
        let cap = '';
        let reg = '';
        if (cachedDetails) {
          const allInfo = (cachedDetails.descriptive || []).concat(cachedDetails.observations || []);
          const capRec = allInfo.find((x) => normText(x.name) === 'capital');
          const regRec = allInfo.find((x) => normText(x.name) === 'region' || normText(x.name) === 'geographical region');
          if (capRec && capRec.value) cap = String(capRec.value);
          if (regRec && regRec.value) reg = String(regRec.value);
        }
        const subText = [cap, reg].filter(Boolean).join(' · ');
        subEl.textContent = subText;
        subEl.classList.toggle('hidden', !subText);
      } else if (mode === 'districts') {
        eyebrowEl.textContent = `DISTRICT · ${parent.toUpperCase()}`;
        titleEl.textContent = name;
        if (codeBadgeEl) codeBadgeEl.classList.add('hidden');
        const lgd = feat.properties && (feat.properties.District_LGD || feat.properties.censuscode);
        subEl.textContent = lgd ? `Survey of India · District LGD ${lgd}` : 'Survey of India district';
        subEl.classList.remove('hidden');
      } else if (mode === 'assembly') {
        const p = feat.properties || {};
        eyebrowEl.textContent = `ASSEMBLY · ${parent.toUpperCase()}`;
        titleEl.textContent = name;
        if (codeBadgeEl) codeBadgeEl.classList.add('hidden');
        const distPart = p.dist_name ? ` · ${p.dist_name}` : '';
        subEl.textContent = `AC #${p.ac_no || '—'} · ${p.ac_category || 'GEN'}${distPart}`;
        subEl.classList.remove('hidden');
      } else if (mode === 'geo') {
        const stCode = featureStateCode(feat);
        eyebrowEl.textContent = 'PHYSICAL ATLAS · STATE / UT';
        titleEl.textContent = name;
        if (codeBadgeEl) {
          codeBadgeEl.textContent = stCode;
          codeBadgeEl.classList.toggle('hidden', !stCode);
        }
        subEl.textContent = 'Use toolbar chips or hover features for terrain details';
        subEl.classList.remove('hidden');
      } else {
        const p = feat.properties || {};
        eyebrowEl.textContent = `LOK SABHA · ${parent.toUpperCase()}`;
        titleEl.textContent = name;
        if (codeBadgeEl) codeBadgeEl.classList.add('hidden');
        subEl.textContent = `Seat #${p.pc_no || '—'} · ${p.pc_category || 'GEN'}`;
        subEl.classList.remove('hidden');
      }

      const showExplore = (mode === 'states' && !state.drilledState) || (mode === 'assembly' && !state.assemblyState);
      if (exploreFooter && drillBtn) {
        exploreFooter.classList.toggle('hidden', !showExplore || state.detailsTab !== 'records');
        if (showExplore) {
          drillBtn.textContent = mode === 'assembly' ? `Explore ${parent} Assembly →` : `Explore ${name} Districts →`;
          drillBtn.dataset.stateTarget = mode === 'assembly' ? parent : name;
          drillBtn.dataset.drillMode = mode;
        }
      }

      if (!cachedDetails && state.detailsTab === 'records') {
        recordsList.innerHTML = '<div style="padding:10px 0;color:var(--text-3);font-size:12px;">Loading profile from database...</div>';
        fetchLocationDetails(locId, periodKey).then((loaded) => {
          if (loaded && state.detailsOpen) renderDetailsDropdown();
        });
      } else if (state.detailsTab === 'records') {
        const activeDs = activeDatasetForMode(mode);
        recordsList.innerHTML = renderGeoProfileHtml(target, mode, feat, cachedDetails, activeDs, state.activeViewResult);
      }
    } else {
      if (pinBadgeEl) pinBadgeEl.classList.add('hidden');
      if (codeBadgeEl) codeBadgeEl.classList.add('hidden');
      if (exploreFooter) exploreFooter.classList.add('hidden');
      if (backBtn) {
        const showBack = Boolean(state.drilledState || (state.view === 'assembly' && state.assemblyState));
        backBtn.classList.toggle('hidden', !showBack);
        if (showBack) {
          backBtn.textContent = state.view === 'assembly' ? '← All States' : '← Back to India';
        }
      }

      if (state.view === 'assembly') {
        if (!state.assemblyState) {
          const acMeta = getAssemblyMetaList();
          const totAc = acMeta.reduce((s, m) => s + (m.totalSeats || 0), 0) || ctx.features.length;
          const activeAsmDs = activeDatasetForMode('assembly');
          const yf = state.yearFilterByMode.assembly;
          const b = state.assemblyHoverBundles['__india__'];
          let yr = (yf && yf !== 'all' && yf !== 'Static')
            ? yf
            : ((activeAsmDs && activeAsmDs.year && activeAsmDs.year !== 'Static') ? activeAsmDs.year : '');
          if (!yr && b && Array.isArray(b.periods) && b.periods.length) {
            yr = b.periods[b.periods.length - 1].label;
          }
          const yrMeta = (b && Array.isArray(b.periods)) ? b.periods.find((p) => p.label === yr) : null;
          const repStates = (yrMeta && Array.isArray(yrMeta.reporting_states)) ? yrMeta.reporting_states.length : 0;
          eyebrowEl.textContent = '';
          titleEl.textContent = yr ? (yr === 'Latest' ? 'Vidhan Sabha Elections · Latest' : `Vidhan Sabha Elections ${yr}`) : 'India Assembly Map';
          subEl.textContent = repStates
            ? `India · ${formatCleanNumber(totAc, 0)} Constituencies · ${repStates} ${repStates === 1 ? 'State' : 'States'} Reporting`
            : `India · ${acMeta.length} States & UTs · ${formatCleanNumber(totAc, 0)} Constituencies`;
        } else {
          const activeAsmDs = activeDatasetForMode('assembly');
          const yf = state.yearFilterByMode.assembly;
          const acMeta = getAssemblyMetaItem(state.assemblyState);
          const stKey = canonicalStateKey(state.assemblyState);
          const b = state.assemblyHoverBundles[stKey];
          let yr = (yf && yf !== 'all' && yf !== 'Static')
            ? yf
            : ((activeAsmDs && activeAsmDs.year && activeAsmDs.year !== 'Static') ? activeAsmDs.year : (activeConstituencyEraPeriod() || ''));
          if (!yr && b && Array.isArray(b.periods) && b.periods.length) {
            const lp = b.periods.slice().reverse().find((p) => Number(p.winner_count || 0) > 0) || b.periods[b.periods.length - 1];
            if (lp) yr = lp.label;
          }
          const nSeats = state.regionFilter
            ? ctx.features.length
            : ((acMeta && acMeta.totalSeats) ? acMeta.totalSeats : ctx.features.length);
          const majority = Math.floor(nSeats / 2) + 1;
          const yrTxt = yr || (acMeta ? acMeta.latestYear : '');
          eyebrowEl.textContent = '';
          titleEl.textContent = state.regionFilter
            ? `${state.assemblyState} · ${state.regionFilter} ${yrTxt}`.trim()
            : `${state.assemblyState} Assembly ${yrTxt}`.trim();
          subEl.textContent = state.regionFilter
            ? `${state.regionFilter} · ${nSeats} Constituencies · Majority ${majority}`
            : `${state.assemblyState} · ${nSeats} Constituencies · Majority ${majority}`;
        }
      } else if (state.view === 'constituencies') {
        const activeConstDs = activeDatasetForMode('constituencies');
        const yf = state.yearFilterByMode.constituencies;
        let yr = (yf && yf !== 'all' && yf !== 'Static')
          ? yf
          : ((activeConstDs && activeConstDs.year && activeConstDs.year !== 'Static') ? activeConstDs.year : (activeConstituencyEraPeriod() || ''));
        const curDelim = isPre2008ConstituenciesActive() ? 'pre2008' : 'modern';
        const b = state.constHoverBundles[curDelim];
        if (!yr && b && Array.isArray(b.periods) && b.periods.length) {
          const lp = b.periods.slice().reverse().find((p) => Number(p.winner_count || 0) > 0) || b.periods[b.periods.length - 1];
          if (lp) yr = lp.label;
        }
        const constScope = state.stateFilter || state.regionFilter;
        const nSeats = ctx.features.length;
        const majority = Math.floor(nSeats / 2) + 1;
        eyebrowEl.textContent = '';
        titleEl.textContent = constScope ? `${constScope} · Lok Sabha ${yr}` : `Lok Sabha Election ${yr || '2024'}`;
        subEl.textContent = `${constScope || 'India'} · ${nSeats} Constituencies · Majority ${majority}`;
      } else if (state.view === 'districts') {
        eyebrowEl.textContent = 'DISTRICT OVERVIEW';
        titleEl.textContent = state.stateFilter || 'India Districts';
        subEl.textContent = `${ctx.features.length} districts · Survey of India boundaries`;
      } else if (state.drilledState) {
        eyebrowEl.textContent = 'DISTRICT OVERVIEW';
        titleEl.textContent = state.drilledState;
        subEl.textContent = ctx.features.length > 0
          ? `${ctx.features.length} districts · Survey of India boundaries`
          : 'State boundary';
      } else if (state.view === 'geo') {
        const physTarget = state.pinnedPhysical || state.hoveredPhysical;
        if (physTarget) {
          const pp = physTarget.props || {};
          const badge = physicalKindBadgeInfo(physTarget.kind, pp);
          eyebrowEl.textContent = badge.label.toUpperCase();
          titleEl.textContent = pp.name || 'Physical Feature';
          subEl.textContent = pp.region || pp.system || pp.range_name || pp.route_code || pp.states || pp.entity || '';
          if (pinBadgeEl) pinBadgeEl.classList.toggle('hidden', !state.pinnedPhysical);
          if (backBtn) {
            backBtn.classList.toggle('hidden', !state.pinnedPhysical);
            if (state.pinnedPhysical) backBtn.textContent = '← India Geo Overview';
          }
          if (state.detailsTab === 'records') {
            recordsList.innerHTML = renderPhysicalFeatureDetailsHtml(physTarget);
          }
          subEl.classList.remove('hidden');
          if (bodyEl && prevScroll > 0) bodyEl.scrollTop = prevScroll;
          return;
        }
        eyebrowEl.textContent = 'PHYSICAL ATLAS';
        titleEl.textContent = 'India Geo';
        subEl.textContent = 'SRTM Relief · Peaks · Rivers · Deserts · Parks · Highways';
      } else {
        eyebrowEl.textContent = 'NATIONAL OVERVIEW';
        titleEl.textContent = 'India';
        subEl.textContent = '36 States & Union Territories';
      }
      subEl.classList.remove('hidden');

      if (state.detailsTab === 'records') {
        const mode = ctx.mode;
        const activeDs = activeDatasetForMode(mode);
        const viewCtx = activeDs ? (state.activeViewResult || computeViewData(activeDs, ctx.features, mode)) : null;
        recordsList.innerHTML = renderIndiaOverviewHtml(ctx, mode, activeDs, viewCtx);
      }
    }

    if (state.detailsTab === 'analysis') {
      renderAnalysisTab(ctx, target);
    }

    if (state.view !== 'constituencies' && state.view !== 'geo' && currentGeoMode() !== 'states') {
      renderRankingsTab(ctx);
    }

    if (bodyEl && prevScroll > 0) {
      bodyEl.scrollTop = prevScroll;
    }
  }

  // ---------- Phase 4: Chart Classification, Ranking Cache & Analysis Tab ----------
  function isStateUnionTerritory(feature) {
    return UNION_TERRITORY_KEYS.has(canonicalStateKey(featureName('states', feature)));
  }

  function isAdditiveIndicator(ds) {
    return isSummableIndicator(ds);
  }

  function formatDurationYearsMonths(startStr, endStr) {
    if (!startStr) return '';
    const sDate = new Date(startStr);
    const eDate = endStr ? new Date(endStr) : new Date();
    if (Number.isNaN(sDate.getTime()) || Number.isNaN(eDate.getTime())) return '';
    const days = Math.max(0, Math.round((eDate - sDate) / 86400000));
    const yrs = Math.floor(days / 365.25);
    const mos = Math.floor((days % 365.25) / 30.44);
    if (yrs > 0 && mos > 0) return `${yrs} yr${yrs > 1 ? 's' : ''} ${mos} mo${mos > 1 ? 's' : ''}`;
    if (yrs > 0) return `${yrs} yr${yrs > 1 ? 's' : ''}`;
    if (mos > 0) return `${mos} mo${mos > 1 ? 's' : ''}`;
    return `${days} days`;
  }

  function getSeriesRanksCache(dataset, mode, allFeatures) {
    if (!dataset || !dataset.series || !Array.isArray(dataset.series.periods)) return null;
    const scopeKey = `${dataset.numericId}::${mode}::${allFeatures.length}::${state.drilledState || ''}::${state.stateFilter || ''}::${state.regionFilter || ''}`;
    if (state.rankingsCache[scopeKey]) return state.rankingsCache[scopeKey];

    const featureIds = new Set(allFeatures.map((f) => featureId(mode, f)));
    const lowerBetter = dataset.rankingPref === 'lower_better';
    const byPeriod = {};

    dataset.series.periods.forEach((p) => {
      const items = [];
      Object.entries(p.values || {}).forEach(([fid, rawVal]) => {
        if (!featureIds.has(fid)) return;
        const n = rawVal != null && rawVal !== '' ? Number(rawVal) : NaN;
        if (Number.isFinite(n)) items.push({ fid, v: n });
      });
      items.sort((a, b) => (lowerBetter ? a.v - b.v : b.v - a.v));
      const ranks = {};
      let curRank = 0;
      let prevV = null;
      items.forEach((it, idx) => {
        if (idx === 0 || it.v !== prevV) {
          curRank = idx + 1;
          prevV = it.v;
        }
        ranks[it.fid] = curRank;
      });
      byPeriod[p.label] = { ranks, total: items.length, values: p.values || {} };
    });

    state.rankingsCache[scopeKey] = byPeriod;
    return byPeriod;
  }

  function getComparableMovement(dataset, prevLabel, curLabel, fid, featuresSubset, mode) {
    if (!dataset || !dataset.series || !dataset.series.periodMap || !prevLabel || !curLabel) return null;
    const prevMap = (dataset.series.periodMap[prevLabel] && dataset.series.periodMap[prevLabel].values) || {};
    const curMap = (dataset.series.periodMap[curLabel] && dataset.series.periodMap[curLabel].values) || {};
    const common = [];
    featuresSubset.forEach((f) => {
      const id = featureId(mode, f);
      const pv = prevMap[id] != null && prevMap[id] !== '' ? Number(prevMap[id]) : NaN;
      const cv = curMap[id] != null && curMap[id] !== '' ? Number(curMap[id]) : NaN;
      if (Number.isFinite(pv) && Number.isFinite(cv)) common.push({ id, pv, cv });
    });
    if (common.length < 2) return null;

    const lowerBetter = dataset.rankingPref === 'lower_better';
    const assignRanks = (arr, key) => {
      const sorted = arr.slice().sort((a, b) => (lowerBetter ? a[key] - b[key] : b[key] - a[key]));
      const out = {};
      let rk = 0;
      let prev = null;
      sorted.forEach((it, i) => {
        if (i === 0 || it[key] !== prev) {
          rk = i + 1;
          prev = it[key];
        }
        out[it.id] = rk;
      });
      return out;
    };

    const prevRanks = assignRanks(common, 'pv');
    const curRanks = assignRanks(common, 'cv');
    if (prevRanks[fid] == null || curRanks[fid] == null) return null;
    return { movement: prevRanks[fid] - curRanks[fid], commonCount: common.length };
  }

  function showPanelChartTooltip(html, ev) {
    const tt = $('panel-chart-tooltip');
    const panel = $('details-dropdown');
    if (!tt || !panel || !html) return;
    tt.innerHTML = html;
    tt.classList.remove('hidden');
    tt.setAttribute('aria-hidden', 'false');

    const pRect = panel.getBoundingClientRect();
    const tW = tt.offsetWidth || 180;
    const tH = tt.offsetHeight || 72;
    const cx = ev.clientX - pRect.left;
    const cy = ev.clientY - pRect.top;

    let x = cx + 12;
    if (x + tW > pRect.width - 10) x = cx - tW - 12;
    x = Math.max(8, Math.min(pRect.width - tW - 8, x));

    let y = cy - tH - 12;
    if (y < 42) y = cy + 16;
    y = Math.max(8, Math.min(pRect.height - tH - 8, y));

    tt.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }

  function hidePanelChartTooltip() {
    const tt = $('panel-chart-tooltip');
    if (tt) {
      tt.classList.add('hidden');
      tt.setAttribute('aria-hidden', 'true');
    }
  }

  async function selectPeriodByLabel(periodLabel) {
    const mode = currentGeoMode();
    const activeDs = activeDatasetForMode(mode);
    if (!mode || !activeDs || !periodLabel) return;
    stopTimelinePlayback();
    state.latestPrefByMode[mode] = false;
    state.activePeriodByMode[mode] = periodLabel;
    if (isIndicatorDrivenFilterMode(mode)) {
      state.yearFilterByMode[mode] = 'all';
      state.manualYearPrefByMode[mode] = periodLabel;
    } else if (state.yearFilterByMode[mode] && state.yearFilterByMode[mode] !== 'all') {
      state.yearFilterByMode[mode] = periodLabel;
    }
    persistActiveMetrics();
    await ensureActiveValuesLoaded(activeDs, periodLabel);
    renderActiveMapLayer(false);
  }

  function buildAnalysisTrendSvg(points, natMap, dataset, rankCache, isStateSelected, allowCompareIndia, tooltipStore) {
    const chartMode = isStateSelected ? state.analysisChartMode : (state.analysisChartMode === 'rank' ? 'value' : state.analysisChartMode);
    const compareOn = Boolean(isStateSelected && allowCompareIndia && state.analysisCompareIndia && chartMode !== 'rank');
    const additive = isAdditiveIndicator(dataset);
    const isPct = String(dataset.unit || '').trim() === '%';

    const w = 360;
    const h = 156;
    const padL = 42;
    const padR = 12;
    const padT = 12;
    const padB = 24;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const allHaveYears = points.every((p) => p.year != null && p.year >= 1700);
    const minT = allHaveYears ? points[0].year : 0;
    const maxT = allHaveYears ? points[points.length - 1].year : Math.max(1, points.length - 1);
    const spanT = Math.max(1, maxT - minT);
    const xForPt = (p, i) => {
      const tx = allHaveYears ? (p.year - minT) / spanT : (points.length > 1 ? i / (points.length - 1) : 0.5);
      return padL + tx * plotW;
    };

    // Select collision-free X-axis ticks (prioritize endpoints and avoid overlapping labels)
    const candidateIndices = [];
    if (points.length <= 6) {
      points.forEach((_, idx) => candidateIndices.push(idx));
    } else {
      const step = (points.length - 1) / 4;
      for (let k = 0; k < 5; k++) candidateIndices.push(Math.round(k * step));
    }
    const minTickGap = 36;
    const xLast = points.length > 1 ? xForPt(points[points.length - 1], points.length - 1) : padL;
    const chosenIndices = [];
    let lastShownX = -Infinity;
    Array.from(new Set(candidateIndices)).sort((a, b) => a - b).forEach((idx) => {
      const x = xForPt(points[idx], idx);
      if (idx === 0) {
        chosenIndices.push(idx);
        lastShownX = x;
      } else if (idx === points.length - 1) {
        if (x - lastShownX >= minTickGap) {
          chosenIndices.push(idx);
          lastShownX = x;
        } else if (chosenIndices.length > 1) {
          chosenIndices[chosenIndices.length - 1] = idx;
          lastShownX = x;
        }
      } else if (x - lastShownX >= minTickGap && xLast - x >= minTickGap) {
        chosenIndices.push(idx);
        lastShownX = x;
      }
    });
    const xTicksSvg = chosenIndices.map((idx) => {
      const pt = points[idx];
      const anchor = idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle';
      return `<text x="${xForPt(pt, idx).toFixed(1)}" y="${h - 5}" text-anchor="${anchor}" class="an-axis-txt">${escapeHtml(pt.label)}</text>`;
    }).join('');

    const activeLabel = dataset.year;
    const pal = getIndicatorAccentColor(dataset);
    const vizStroke = pal.chartColor || '#14B8A6';
    const vizSoft = pal.chartSoft || 'rgba(20, 184, 166, 0.72)';

    // 1) GROWTH BAR CHART
    if (chartMode === 'growth') {
      const bars = [];
      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1];
        const cur = points[i];
        const diff = cur.val - prev.val;
        const pct = prev.val > 0 ? (diff / prev.val) * 100 : null;
        const plotVal = isPct ? diff : (pct != null ? pct : diff);
        const unitMode = isPct ? 'pp' : (pct != null ? 'pct' : 'raw');

        let natGrowth = null;
        if (compareOn && natMap[prev.label] != null && natMap[cur.label] != null) {
          const nPrev = Number(natMap[prev.label]);
          const nCur = Number(natMap[cur.label]);
          if (Number.isFinite(nPrev) && Number.isFinite(nCur)) {
            natGrowth = isPct ? (nCur - nPrev) : (nPrev > 0 ? ((nCur - nPrev) / nPrev) * 100 : null);
          }
        }

        const yrSpan = (cur.year != null && prev.year != null && cur.year > prev.year) ? (cur.year - prev.year) : null;
        const cagr = (yrSpan && yrSpan >= 2 && prev.val > 0 && cur.val > 0 && !isPct)
          ? (Math.pow(cur.val / prev.val, 1 / yrSpan) - 1) * 100
          : null;

        bars.push({
          prev, cur, diff, pct, plotVal, unitMode, natGrowth, yrSpan, cagr,
          x: xForPt(cur, i)
        });
      }
      if (!bars.length) return '';

      const allVals = bars.map((b) => b.plotVal);
      if (compareOn) bars.forEach((b) => { if (b.natGrowth != null) allVals.push(b.natGrowth); });
      const vMin = Math.min(0, ...allVals);
      const vMax = Math.max(0, ...allVals);
      const spanV = Math.max(1e-9, vMax - vMin);
      const yForV = (v) => padT + plotH - ((v - vMin) / spanV) * plotH;
      const zeroY = yForV(0);
      const barW = Math.max(10, Math.min(26, (plotW / Math.max(2, bars.length)) * 0.56));

      const gridYs = [vMax, (vMax + vMin) / 2, vMin];
      const gridSvg = gridYs.map((gv) => {
        const gy = yForV(gv).toFixed(1);
        const lbl = bars[0].unitMode === 'raw'
          ? formatDatasetValue(gv, dataset, true, 'abs_change')
          : `${gv > 0 ? '+' : ''}${stripTrailingZeros(gv.toFixed(1))}${bars[0].unitMode === 'pp' ? 'pp' : '%'}`;
        return `<line x1="${padL}" y1="${gy}" x2="${w - padR}" y2="${gy}" class="an-grid-line"/>` +
          `<text x="${padL - 6}" y="${Number(gy) + 3}" text-anchor="end" class="an-axis-txt">${escapeHtml(lbl)}</text>`;
      }).join('');

      const barsSvg = bars.map((b) => {
        const yTop = b.plotVal >= 0 ? yForV(b.plotVal) : zeroY;
        const bh = Math.max(2, Math.abs(yForV(b.plotVal) - zeroY));
        const isPos = b.plotVal >= 0;
        const isAct = b.cur.label === activeLabel;
        const fill = isPos ? (isAct ? vizStroke : vizSoft) : (isAct ? '#f59e0b' : 'rgba(245, 158, 11, 0.72)');

        const ttIdx = tooltipStore.length;
        const rows = [
          `<div class="pct-tt-title">${escapeHtml(b.prev.label)} → ${escapeHtml(b.cur.label)}</div>`,
          `<div class="pct-tt-row"><span>${escapeHtml(b.cur.label)}</span><span class="pct-tt-val">${escapeHtml(formatDatasetValue(b.cur.val, dataset, false, 'value'))}</span></div>`,
          `<div class="pct-tt-row"><span>${escapeHtml(b.prev.label)}</span><span class="pct-tt-val">${escapeHtml(formatDatasetValue(b.prev.val, dataset, false, 'value'))}</span></div>`,
          `<div class="pct-tt-row"><span>Change</span><span class="pct-tt-val">${escapeHtml(formatDatasetValue(b.diff, dataset, true, 'abs_change'))}</span></div>`
        ];
        if (!isPct && b.pct != null) {
          rows.push(`<div class="pct-tt-row"><span>Relative</span><span class="pct-tt-val">${b.pct >= 0 ? '+' : ''}${stripTrailingZeros(b.pct.toFixed(2))}%</span></div>`);
        }
        if (b.cagr != null) {
          rows.push(`<div class="pct-tt-row"><span>CAGR (${b.yrSpan} yrs)</span><span class="pct-tt-val">${b.cagr >= 0 ? '+' : ''}${stripTrailingZeros(b.cagr.toFixed(2))}%/yr</span></div>`);
        }
        if (b.natGrowth != null) {
          rows.push(`<div class="pct-tt-row"><span>India</span><span class="pct-tt-val">${b.natGrowth >= 0 ? '+' : ''}${stripTrailingZeros(b.natGrowth.toFixed(2))}${isPct ? ' pp' : '%'}</span></div>`);
        }
        tooltipStore.push(rows.join(''));

        let markerSvg = '';
        if (b.natGrowth != null) {
          markerSvg = `<circle cx="${b.x.toFixed(1)}" cy="${yForV(b.natGrowth).toFixed(1)}" r="2.6" fill="var(--text-2)" stroke="var(--bg)" stroke-width="1"/>`;
        }
        return `
          <rect x="${(b.x - barW / 2).toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2.5" fill="${fill}" class="an-bar-hit" data-an-period="${escapeHtml(b.cur.label)}" data-tt-idx="${ttIdx}" />
          ${markerSvg}`;
      }).join('');

      return `
        <div class="an-chart-wrap">
          <svg class="an-svg-chart" viewBox="0 0 ${w} ${h}" aria-label="Historical growth bar chart">
            ${gridSvg}
            <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${w - padR}" y2="${zeroY.toFixed(1)}" class="an-zero-line" />
            ${barsSvg}
            ${xTicksSvg}
          </svg>
        </div>`;
    }

    // 2) RANK PROGRESSION LINE CHART (Rank 1 at TOP!)
    if (chartMode === 'rank' && rankCache) {
      const rPts = points
        .map((p, idx) => {
          const entry = rankCache[p.label];
          const rk = entry && entry.ranks ? entry.ranks[p.fid] : null;
          return rk ? Object.assign({}, p, { rank: rk, total: entry.total, idx }) : null;
        })
        .filter(Boolean);
      if (rPts.length < 2) return '<div class="an-sub-note">Insufficient ranked periods for progression chart.</div>';

      const maxRank = Math.max(2, ...rPts.map((r) => r.rank));
      const yForRank = (r) => padT + ((r - 1) / Math.max(1, maxRank - 1)) * plotH;
      const gridRanks = Array.from(new Set([1, Math.max(1, Math.round((1 + maxRank) / 2)), maxRank]));
      const gridSvg = gridRanks.map((gr) => {
        const gy = yForRank(gr).toFixed(1);
        return `<line x1="${padL}" y1="${gy}" x2="${w - padR}" y2="${gy}" class="an-grid-line"/>` +
          `<text x="${padL - 6}" y="${Number(gy) + 3}" text-anchor="end" class="an-axis-txt">#${gr}</text>`;
      }).join('');

      const coords = rPts.map((pt) => Object.assign({}, pt, { x: xForPt(pt, pt.idx), y: yForRank(pt.rank) }));
      const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
      const uniqueTotals = new Set(coords.map((c) => c.total));

      const ptsSvg = coords.map((c, i) => {
        const isAct = c.label === activeLabel;
        const prev = i > 0 ? coords[i - 1] : null;
        const ttIdx = tooltipStore.length;
        const rows = [
          `<div class="pct-tt-title">${escapeHtml(c.label)}</div>`,
          `<div class="pct-tt-row"><span>Rank</span><span class="pct-tt-val">${escapeHtml(ordinalSuffix(c.rank))} of ${c.total}</span></div>`,
          `<div class="pct-tt-row"><span>Value</span><span class="pct-tt-val">${escapeHtml(formatDatasetValue(c.val, dataset, false, 'value'))}</span></div>`
        ];
        if (prev && prev.total === c.total) {
          const mv = prev.rank - c.rank;
          const mvTxt = mv > 0 ? `↑ ${mv}` : mv < 0 ? `↓ ${Math.abs(mv)}` : 'Unchanged';
          rows.push(`<div class="pct-tt-row"><span>vs ${escapeHtml(prev.label)}</span><span class="pct-tt-val">${mvTxt}</span></div>`);
        } else if (prev && prev.total !== c.total) {
          rows.push(`<div class="pct-tt-row"><span>Eligible count</span><span class="pct-tt-val">${prev.total} → ${c.total}</span></div>`);
        }
        tooltipStore.push(rows.join(''));
        return `
          <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${isAct ? 4.4 : 2.8}" fill="${isAct ? escapeHtml(vizStroke) : 'var(--bg)'}" stroke="${escapeHtml(vizStroke)}" stroke-width="1.8" />
          <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="10" class="an-pt-hit" data-an-period="${escapeHtml(c.label)}" data-tt-idx="${ttIdx}" />`;
      }).join('');

      return `
        <div class="an-chart-wrap">
          <svg class="an-svg-chart" viewBox="0 0 ${w} ${h}" aria-label="Historical rank progression chart">
            ${gridSvg}
            <path d="${linePath}" fill="none" stroke="${escapeHtml(vizStroke)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
            ${ptsSvg}
            ${xTicksSvg}
          </svg>
          ${uniqueTotals.size > 1 ? `<div class="an-sub-note" style="margin-top:3px;font-size:10.5px;color:var(--text-3);">Comparison group size varies across periods (${Math.min(...uniqueTotals)}–${Math.max(...uniqueTotals)} locations).</div>` : ''}
        </div>`;
    }

    // 3) VALUE LINE CHART
    const useIndex = Boolean(compareOn && additive);
    let baseStateVal = null;
    let baseNatVal = null;
    let baseLabel = '';
    if (useIndex) {
      const commonFirst = points.find((p) => natMap[p.label] != null && Number(natMap[p.label]) > 0 && p.val > 0);
      if (commonFirst) {
        baseStateVal = commonFirst.val;
        baseNatVal = Number(natMap[commonFirst.label]);
        baseLabel = commonFirst.label;
      }
    }

    const plotted = points.map((p, i) => {
      const natRaw = (compareOn && natMap[p.label] != null) ? Number(natMap[p.label]) : null;
      const plotVal = (useIndex && baseStateVal) ? (p.val / baseStateVal) * 100 : p.val;
      const plotNat = (compareOn && natRaw != null && Number.isFinite(natRaw))
        ? ((useIndex && baseNatVal) ? (natRaw / baseNatVal) * 100 : natRaw)
        : null;
      return Object.assign({}, p, { idx: i, plotVal, natRaw, plotNat });
    });

    const yValues = plotted.map((p) => p.plotVal);
    if (compareOn) plotted.forEach((p) => { if (p.plotNat != null) yValues.push(p.plotNat); });
    const vMin = Math.min(...yValues);
    const vMax = Math.max(...yValues);
    const spanV = vMax - vMin;
    const padLow = spanV === 0 ? vMin * 0.9 : vMin - spanV * 0.08;
    const padHigh = spanV === 0 ? vMax * 1.1 : vMax + spanV * 0.08;
    const spanPadded = Math.max(1e-9, padHigh - padLow);
    const yForV = (v) => padT + plotH - ((v - padLow) / spanPadded) * plotH;

    const gridVs = [vMax, (vMax + vMin) / 2, vMin];
    const gridSvg = gridVs.map((gv) => {
      const gy = yForV(gv).toFixed(1);
      const lbl = (useIndex && baseStateVal)
        ? stripTrailingZeros(gv.toFixed(0))
        : formatDatasetValue(gv, dataset, true, 'value');
      return `<line x1="${padL}" y1="${gy}" x2="${w - padR}" y2="${gy}" class="an-grid-line"/>` +
        `<text x="${padL - 6}" y="${Number(gy) + 3}" text-anchor="end" class="an-axis-txt">${escapeHtml(lbl)}</text>`;
    }).join('');

    const coords = plotted.map((p) => ({
      p,
      x: xForPt(p, p.idx),
      y: yForV(p.plotVal),
      yn: p.plotNat != null ? yForV(p.plotNat) : null
    }));

    const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} L${coords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

    const natCoords = coords.filter((c) => c.yn != null);
    const natLineSvg = natCoords.length >= 2
      ? `<path d="${natCoords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.yn.toFixed(1)}`).join(' ')}" class="an-cmp-line" />`
      : '';

    const ptsSvg = coords.map((c, i) => {
      const isAct = c.p.label === activeLabel;
      const prev = i > 0 ? coords[i - 1].p : null;
      const ttIdx = tooltipStore.length;
      const rows = [
        `<div class="pct-tt-title">${escapeHtml(c.p.label)}</div>`,
        `<div class="pct-tt-row"><span>${escapeHtml(isStateSelected ? 'Value' : 'India')}</span><span class="pct-tt-val">${escapeHtml(formatDatasetValue(c.p.val, dataset, false, 'value'))}</span></div>`
      ];
      if (prev) {
        const d = c.p.val - prev.val;
        rows.push(`<div class="pct-tt-row"><span>vs ${escapeHtml(prev.label)}</span><span class="pct-tt-val">${escapeHtml(formatDatasetValue(d, dataset, true, 'abs_change'))}</span></div>`);
      }
      if (c.p.natRaw != null && isStateSelected) {
        rows.push(`<div class="pct-tt-row"><span>India</span><span class="pct-tt-val">${escapeHtml(formatDatasetValue(c.p.natRaw, dataset, true, 'value'))}</span></div>`);
        if (!useIndex) {
          const gap = c.p.val - c.p.natRaw;
          rows.push(`<div class="pct-tt-row"><span>Difference</span><span class="pct-tt-val">${escapeHtml(formatDatasetValue(gap, dataset, true, 'abs_change'))}</span></div>`);
        } else if (baseStateVal) {
          rows.push(`<div class="pct-tt-row"><span>Index (${escapeHtml(baseLabel)}=100)</span><span class="pct-tt-val">${Math.round(c.p.plotVal)} vs ${Math.round(c.p.plotNat)}</span></div>`);
        }
      }
      if (isStateSelected && rankCache && rankCache[c.p.label]) {
        const rkEntry = rankCache[c.p.label];
        const rk = rkEntry.ranks[c.p.fid];
        if (rk) rows.push(`<div class="pct-tt-row"><span>Standing</span><span class="pct-tt-val">${escapeHtml(ordinalSuffix(rk))} of ${rkEntry.total}</span></div>`);
      }
      tooltipStore.push(rows.join(''));

      return `
        ${c.yn != null ? `<circle cx="${c.x.toFixed(1)}" cy="${c.yn.toFixed(1)}" r="2.2" fill="var(--text-3)" />` : ''}
        <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${isAct ? 4.4 : 2.8}" fill="${isAct ? escapeHtml(vizStroke) : 'var(--bg)'}" stroke="${escapeHtml(vizStroke)}" stroke-width="1.8" />
        <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="10" class="an-pt-hit" data-an-period="${escapeHtml(c.p.label)}" data-tt-idx="${ttIdx}" />`;
    }).join('');

    const legendFoot = (compareOn && natCoords.length >= 2)
      ? `<div class="an-chart-legend">
           <span class="an-leg-items">
             <span class="an-leg-item"><span class="an-leg-swatch" style="background:${escapeHtml(vizStroke)}"></span>${escapeHtml(points[0].locLabel || 'Selected')}</span>
             <span class="an-leg-item"><span class="an-leg-swatch dashed"></span>India${useIndex && baseLabel ? ` (Index ${baseLabel}=100)` : ''}</span>
           </span>
         </div>`
      : '';

    return `
      <div class="an-chart-wrap">
        <svg class="an-svg-chart" viewBox="0 0 ${w} ${h}" aria-label="Historical value trend chart">
          <defs>
            <linearGradient id="an-area-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${escapeHtml(vizStroke)}" stop-opacity="0.26" />
              <stop offset="100%" stop-color="${escapeHtml(vizStroke)}" stop-opacity="0.01" />
            </linearGradient>
          </defs>
          ${gridSvg}
          <path d="${areaPath}" fill="url(#an-area-grad)" />
          ${natLineSvg}
          <path d="${linePath}" fill="none" stroke="${escapeHtml(vizStroke)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
          ${ptsSvg}
          ${xTicksSvg}
        </svg>
        ${legendFoot}
      </div>`;
  }

  function renderPoliticalTenureTimeline(histList, partyDs, tooltipStore) {
    if (!histList || !histList.length) return '';
    const ordered = histList
      .filter((h) => h.start_date)
      .slice()
      .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
    if (!ordered.length) return '';

    const catColors = (partyDs && partyDs.categoryColors) || {};
    const nowMs = Date.now();
    const minMs = new Date(ordered[0].start_date).getTime();
    if (Number.isNaN(minMs)) return '';

    const segs = ordered.map((h, idx) => {
      const sMs = new Date(h.start_date).getTime();
      const eMs = h.end_date ? new Date(h.end_date).getTime() : nowMs;
      const durMs = Math.max(86400000 * 30, (Number.isNaN(eMs) ? nowMs : eMs) - sMs);
      const party = (h.attributes && (h.attributes.Party || h.attributes.party)) || 'Other';
      const color = catColors[party] || lookupPartyDefaultColor(party) || CATEGORICAL_PALETTE[idx % CATEGORICAL_PALETTE.length];
      const durStr = formatDurationYearsMonths(h.start_date, h.end_date);

      const ttIdx = tooltipStore.length;
      tooltipStore.push(
        `<div class="pct-tt-title">${escapeHtml(h.record_title)}</div>` +
        `<div class="pct-tt-row"><span>Party</span><span class="pct-tt-val">${escapeHtml(party)}</span></div>` +
        `<div class="pct-tt-row"><span>Term</span><span class="pct-tt-val">${escapeHtml(h.start_date)} → ${escapeHtml(h.end_date || 'Present')}</span></div>` +
        (durStr ? `<div class="pct-tt-row"><span>Duration</span><span class="pct-tt-val">${escapeHtml(durStr)}</span></div>` : '')
      );
      return { h, durMs, party, color, durStr, ttIdx };
    });

    const totalDurMs = Math.max(1, segs.reduce((acc, s) => acc + s.durMs, 0));
    const current = ordered[ordered.length - 1];
    const prev = ordered.length > 1 ? ordered[ordered.length - 2] : null;
    const longest = segs.slice().sort((a, b) => b.durMs - a.durMs)[0];
    const distinctHolders = new Set(ordered.map((h) => h.record_title)).size;

    const barsHtml = segs.map((s) => {
      const pct = ((s.durMs / totalDurMs) * 100).toFixed(2);
      return `<div class="an-tenure-seg" style="width:${pct}%;background:${escapeHtml(s.color)}" data-tt-idx="${s.ttIdx}"></div>`;
    }).join('');

    return `
      <div class="an-section">
        <div class="an-section-hdr"><span class="an-section-title">Officeholder Tenure Timeline</span></div>
        <div style="font-size:12px;color:var(--text-2);margin-bottom:8px;">
          Current: <strong style="color:var(--text)">${escapeHtml(current.record_title)}</strong>
          ${current.attributes && current.attributes.Party ? ` · ${escapeHtml(current.attributes.Party)}` : ''}
          ${prev ? `<span style="color:var(--text-3)"> (Previous: ${escapeHtml(prev.record_title)})</span>` : ''}
        </div>
        <div class="an-tenure-bar">${barsHtml}</div>
        <div class="an-tenure-axis">
          <span>${escapeHtml(formatYearOnly(ordered[0].start_date))}</span>
          <span>${escapeHtml(current.end_date ? formatYearOnly(current.end_date) : 'Present')}</span>
        </div>
        <div class="an-tenure-stats">
          <span>Recorded holders: <strong>${distinctHolders}</strong></span>
          <span>Terms: <strong>${ordered.length}</strong></span>
          ${longest ? `<span>Longest single term: <strong>${escapeHtml(longest.h.record_title)} (${escapeHtml(longest.durStr)})</strong></span>` : ''}
        </div>
      </div>`;
  }

  function buildAnalysisObservations(opts) {
    const { ds, mode, isStateSelected, fid, curLabel, pts, viewCtx, natMap, sortedAll, locRankObj } = opts;
    const out = [];
    if (!ds || ds.valueType !== 'numeric') return out;
    const isPct = String(ds.unit || '').trim() === '%';
    const additive = isAdditiveIndicator(ds);

    if (isStateSelected && pts && pts.length >= 2) {
      const curIdx = pts.findIndex((p) => p.label === curLabel);
      const curPt = pts[curIdx >= 0 ? curIdx : pts.length - 1];
      const firstPt = pts[0];
      const prevPt = curIdx > 0 ? pts[curIdx - 1] : null;

      if (curIdx > 0 && !isPct && firstPt.val > 0 && curPt.val > 0 && (curPt.val / firstPt.val) >= 1.5) {
        out.push(`${ds.name} increased ${stripTrailingZeros((curPt.val / firstPt.val).toFixed(2))}× since ${firstPt.label}.`);
      } else if (prevPt) {
        const d = curPt.val - prevPt.val;
        if (isPct) {
          out.push(`${ds.name} changed by ${d >= 0 ? '+' : '-'}${stripTrailingZeros(Math.abs(d).toFixed(2))} percentage points between ${prevPt.label} and ${curPt.label}.`);
        } else {
          const pctTxt = prevPt.val > 0 ? ` (${d >= 0 ? '+' : '-'}${stripTrailingZeros(Math.abs((d / prevPt.val) * 100).toFixed(2))}%)` : '';
          out.push(`${ds.name} ${d >= 0 ? 'increased' : 'decreased'} by ${formatDatasetValue(Math.abs(d), ds, true, 'value')}${pctTxt} from ${prevPt.label} to ${curPt.label}.`);
        }
      }

      const natCur = natMap[curPt.label];
      if (natCur != null && Number.isFinite(Number(natCur))) {
        const nVal = Number(natCur);
        if (!additive && isPct) {
          const diff = curPt.val - nVal;
          out.push(`${ds.name} is ${stripTrailingZeros(Math.abs(diff).toFixed(2))} percentage points ${diff >= 0 ? 'above' : 'below'} India (${formatDatasetValue(nVal, ds, true, 'value')}).`);
        } else if (!additive) {
          const diff = curPt.val - nVal;
          out.push(`Stands ${formatDatasetValue(Math.abs(diff), ds, true, 'value')} ${diff >= 0 ? 'above' : 'below'} India (${formatDatasetValue(nVal, ds, true, 'value')}).`);
        } else if (prevPt && natMap[prevPt.label] != null && Number(natMap[prevPt.label]) > 0 && prevPt.val > 0) {
          const stPct = ((curPt.val - prevPt.val) / prevPt.val) * 100;
          const inPct = ((nVal - Number(natMap[prevPt.label])) / Number(natMap[prevPt.label])) * 100;
          const relDiff = stPct - inPct;
          if (Math.abs(relDiff) >= 0.05) {
            out.push(`Growth rate (${prevPt.label}–${curPt.label}) was ${stripTrailingZeros(Math.abs(relDiff).toFixed(2))} pp ${relDiff >= 0 ? 'above' : 'below'} the national pace.`);
          }
        }
      }

      if (pts.length >= 3 && curIdx >= 2) {
        const d1 = pts[curIdx].val - pts[curIdx - 1].val;
        const d2 = pts[curIdx - 1].val - pts[curIdx - 2].val;
        if (d1 > 0 && d2 > 0) out.push(`Recorded consecutive increases across the last three observations.`);
        else if (d1 < 0 && d2 < 0) out.push(`Declined across the last three consecutive observations.`);
        else {
          const maxV = Math.max(...pts.map((p) => p.val));
          const minV = Math.min(...pts.map((p) => p.val));
          if (curPt.val === maxV && pts.length > 2) out.push(`${curPt.label} is the highest recorded level in the available series.`);
          else if (curPt.val === minV && pts.length > 2) out.push(`${curPt.label} is the lowest recorded level in the available series.`);
        }
      }

      if (out.length < 3 && locRankObj && sortedAll && sortedAll.length > 1) {
        const idx = sortedAll.findIndex((r) => r.fid === fid);
        if (idx > 0) {
          const higher = sortedAll[idx - 1];
          const gap = Math.abs(higher.v - sortedAll[idx].v);
          out.push(`${formatDatasetValue(gap, ds, true, 'value')} from #${higher.rank} ${higher.name}.`);
        }
      }
      return out.slice(0, 3);
    }

    if (!isStateSelected && sortedAll && sortedAll.length >= 2) {
      const valsDesc = sortedAll.slice().sort((a, b) => b.v - a.v);
      const highest = valsDesc[0];
      const lowest = valsDesc[valsDesc.length - 1];

      if (additive) {
        const denom = (natMap[curLabel] != null && Number(natMap[curLabel]) > 0)
          ? Number(natMap[curLabel])
          : valsDesc.reduce((s, r) => s + Math.max(0, r.v), 0);
        if (denom > 0 && valsDesc.length >= 5) {
          const top5 = valsDesc.slice(0, 5).reduce((s, r) => s + Math.max(0, r.v), 0);
          out.push(`The top five ${mode === 'states' ? 'states' : 'locations'} account for ${stripTrailingZeros(((top5 / denom) * 100).toFixed(1))}% of the ${natMap[curLabel] ? 'national' : 'available'} total.`);
        }
      } else {
        const spread = highest.v - lowest.v;
        out.push(`The gap between ${highest.name} and ${lowest.name} is ${isPct ? `${stripTrailingZeros(spread.toFixed(2))} percentage points` : formatDatasetValue(spread, ds, true, 'value')}.`);
      }

      const bench = natMap[curLabel] != null && Number.isFinite(Number(natMap[curLabel])) ? Number(natMap[curLabel]) : null;
      if (bench != null && !additive) {
        const above = sortedAll.filter((r) => r.v >= bench).length;
        const below = sortedAll.length - above;
        out.push(`${below} of ${sortedAll.length} reporting ${mode === 'states' ? 'states/UTs' : 'regions'} sit below the national figure (${formatDatasetValue(bench, ds, true, 'value')}).`);
      }

      if (natMap && pts && pts.length >= 2) {
        const ci = pts.findIndex((p) => p.label === curLabel);
        if (ci > 0) {
          const curN = pts[ci].val;
          const prevN = pts[ci - 1].val;
          const d = curN - prevN;
          const pTxt = (!isPct && prevN > 0) ? ` (${d >= 0 ? '+' : '-'}${stripTrailingZeros(Math.abs((d / prevN) * 100).toFixed(2))}%)` : '';
          out.push(`National figure changed by ${formatDatasetValue(d, ds, true, 'abs_change')}${pTxt} from ${pts[ci - 1].label} to ${curLabel}.`);
        }
      }
    }

    return out.slice(0, 3);
  }

  function renderAnalysisTab(ctx, target) {
    const container = $('analysis-content');
    if (!container) return;
    const mode = ctx.mode;
    const activeDs = activeDatasetForMode(mode);
    const tooltipStore = [];
    state._analysisTooltips = tooltipStore;

    if (!activeDs && mode !== 'constituencies' && mode !== 'assembly') {
      container.innerHTML = mode === 'geo'
        ? `<div class="detail-empty-box"><strong>Physical Geography Atlas</strong>Hover any mountain range, peak, river, national park, or capital on the map, or zoom in to inspect tributaries and park boundaries.</div>`
        : `
        <div class="detail-empty-box">
          <strong>No indicator selected</strong>
          Select an indicator from the top toolbar or upload datasets in the <b>Database</b> tab.
        </div>`;
      return;
    }

    if (mode === 'constituencies' || mode === 'assembly') {
      if (!target) {
        container.innerHTML = renderParliamentaryAnalysisHtml(ctx, activeDs);
        return;
      }
      const fid = featureId(mode, target.feature);
      const periodKey = activeLocationPeriod(mode);
      const cachedLoc = getCachedLocationDetails(fid, mode);
      if (!cachedLoc) {
        container.innerHTML = '<div style="padding:10px 0;color:var(--text-3);font-size:12px;">Loading seat details from database...</div>';
        fetchLocationDetails(fid, periodKey).then((loaded) => {
          if (loaded && state.detailsOpen && state.detailsTab === 'analysis') renderDetailsDropdown();
        });
        return;
      }
      container.innerHTML = renderConstituencySeatAnalysisHtml(target, cachedLoc, activeDs);
      return;
    }

    const viewCtx = state.activeViewResult || computeViewData(activeDs, ctx.features, mode);
    const series = activeDs.series || {};
    const periods = series.periods || activeDs.periods || [];
    const curLabel = activeDs.year || (periods.length ? periods[periods.length - 1].label : 'Static');
    const pMeta = activeDs.activePeriodMeta || (series.periodMap && series.periodMap[curLabel]) || {};
    const statusList = (pMeta.statuses || []).filter((s) => s && s !== 'actual');
    const dataStatus = statusList[0] || '';
    const sourceName = pMeta.source || activeDs.defaultSource || '';
    const prevPeriodIdx = periods.findIndex((p) => p.label === curLabel) - 1;
    const prevLabel = prevPeriodIdx >= 0 ? periods[prevPeriodIdx].label : '';

    const natMap = {};
    const natPts = [];
    periods.forEach((p, idx) => {
      if (p.national_value != null && p.national_value !== '' && Number.isFinite(Number(p.national_value))) {
        const nv = Number(p.national_value);
        natMap[p.label] = nv;
        natPts.push({ label: p.label, sort: p.sort, year: extractPeriodYear(p.label, p.sort), idx, val: nv, locLabel: 'India' });
      }
    });

    const lowerBetter = activeDs.rankingPref === 'lower_better';
    const curValues = pMeta.values || activeDs.values || {};
    const sortedAll = [];
    ctx.features.forEach((f) => {
      const id = featureId(mode, f);
      const raw = curValues[id];
      const n = raw != null && raw !== '' ? Number(raw) : NaN;
      if (Number.isFinite(n)) sortedAll.push({ f, fid: id, name: featureName(mode, f), v: n });
    });
    sortedAll.sort((a, b) => (lowerBetter ? a.v - b.v : b.v - a.v));
    let curRk = 0;
    let prevV = null;
    sortedAll.forEach((it, idx) => {
      if (idx === 0 || it.v !== prevV) {
        curRk = idx + 1;
        prevV = it.v;
      }
      it.rank = curRk;
    });

    let html = '';

    // CATEGORICAL ANALYSIS
    if (activeDs.valueType === 'categorical') {
      const catInfo = viewCtx || computeViewData(activeDs, ctx.features, mode);
      const isPolitics = activeDs.category === 'Politics' || /\b(party|minister|governor|government)\b/i.test(activeDs.name);

      if (target) {
        const fid = featureId(mode, target.feature);
        const rec = resolvedFeatureData(catInfo, mode, target.feature);
        const val = rec && rec.value != null && rec.value !== '' ? String(rec.value) : null;
        const catCol = val ? ((catInfo.categoryColors && catInfo.categoryColors[val]) || '#64748b') : '';
        const groupInfo = val ? (catInfo.categories || []).find((c) => c.label === val) : null;

        html += `
          <div class="pf-hero-label"><span>${escapeHtml(activeDs.name)}${curLabel !== 'Static' ? ` · ${escapeHtml(curLabel)}` : ''}</span></div>
          <div class="pf-hero-val-row">
            ${val ? `<span class="pf-hero-val is-cat"><span class="hc-cat-dot" style="background:${escapeHtml(catCol)}"></span>${escapeHtml(val)}</span>` : `<span class="pf-hero-val" style="font-size:17px;color:var(--text-3)">No data</span>`}
          </div>
          ${groupInfo ? `<div class="an-sum-meta"><span>Shared by ${groupInfo.count} of ${catInfo.total} ${mode === 'states' ? 'states & UTs' : 'locations'}</span></div>` : ''}`;

        if (periods.length >= 2) {
          const catHistory = periods
            .map((p) => ({ label: p.label, val: p.values ? p.values[fid] : null }))
            .filter((x) => x.val != null && x.val !== '');
          if (catHistory.length >= 2) {
            html += `<div class="an-section"><div class="an-section-hdr"><span class="an-section-title">Historical Classification</span></div>
              <div class="pf-kv-list">${catHistory.map((ch) => `
                <div class="pf-kv-row">
                  <span class="pf-kv-k">${escapeHtml(ch.label)}</span>
                  <span class="pf-kv-v"><span class="an-dot-swatch" style="background:${escapeHtml((catInfo.categoryColors && catInfo.categoryColors[String(ch.val)]) || '#64748b')};margin-right:6px;"></span>${escapeHtml(String(ch.val))}</span>
                </div>`).join('')}</div></div>`;
          }
        }

        const periodKey = activeLocationPeriod(mode);
        const cachedLoc = getCachedLocationDetails(fid, mode);
        if (!cachedLoc) {
          fetchLocationDetails(fid, periodKey).then((loaded) => {
            if (loaded && state.detailsOpen && state.detailsTab === 'analysis') renderDetailsDropdown();
          });
        } else if (cachedLoc.historical && cachedLoc.historical.length && isPolitics) {
          html += renderPoliticalTenureTimeline(cachedLoc.historical, activeDs, tooltipStore);
        }
      } else {
        html += `
          <div class="pf-hero-label"><span>${escapeHtml(activeDs.name)}${curLabel !== 'Static' ? ` · ${escapeHtml(curLabel)}` : ''}</span></div>
          <div class="pf-hero-val-row"><span class="pf-hero-val is-cat">${catInfo.categories.length} Categories</span></div>
          <div class="an-sum-meta"><span>${catInfo.matched} of ${catInfo.total} reporting</span></div>
          <div class="an-section">
            <div class="an-section-hdr"><span class="an-section-title">Category Distribution</span></div>
            <div class="an-bars-list">${catInfo.categories.slice(0, 8).map((c) => {
              const col = (catInfo.categoryColors && catInfo.categoryColors[c.label]) || '#14b8a6';
              const pct = ((c.count / Math.max(1, catInfo.matched)) * 100).toFixed(1);
              return `
                <div class="an-hbar-row" style="grid-template-columns:minmax(0,1fr) auto;cursor:default;">
                  <div class="an-hbar-mid">
                    <span class="an-hbar-name">${escapeHtml(c.label)}</span>
                    <div class="an-hbar-track"><div class="an-hbar-fill" style="width:${pct}%;background:${escapeHtml(col)};opacity:0.9"></div></div>
                  </div>
                  <span class="an-hbar-val">${c.count}</span>
                </div>`;
            }).join('')}</div>
          </div>`;

        if (prevLabel && periods.length >= 2) {
          const prevVals = (series.periodMap[prevLabel] && series.periodMap[prevLabel].values) || {};
          const prevCounts = {};
          Object.values(prevVals).forEach((v) => {
            if (v != null && v !== '') prevCounts[String(v)] = (prevCounts[String(v)] || 0) + 1;
          });
          const shifts = catInfo.categories
            .map((c) => ({ label: c.label, diff: c.count - (prevCounts[c.label] || 0) }))
            .filter((x) => x.diff !== 0)
            .slice(0, 3);
          if (shifts.length) {
            html += `<div class="an-section"><div class="an-section-hdr"><span class="an-section-title">Change vs ${escapeHtml(prevLabel)}</span></div>
              <div class="pf-obs-list">${shifts.map((s) => `<div class="pf-obs-item">${escapeHtml(s.label)}: ${s.diff > 0 ? `+${s.diff}` : s.diff} ${mode === 'states' ? 'states/UTs' : 'regions'}.</div>`).join('')}</div></div>`;
          }
        }
      }

      html += renderSourceTransparencyFooter(sourceName, curLabel, dataStatus, catInfo.matched, catInfo.total, prevLabel);
      container.innerHTML = html;
      return;
    }

    // NUMERICAL ANALYSIS
    const additive = isAdditiveIndicator(activeDs);
    const ascVals = sortedAll.map((r) => r.v).sort((a, b) => a - b);
    const qVal = (p) => {
      if (!ascVals.length) return null;
      const pos = (ascVals.length - 1) * p;
      const lo = Math.floor(pos);
      const hi = Math.ceil(pos);
      if (lo === hi) return ascVals[lo];
      return ascVals[lo] + (ascVals[hi] - ascVals[lo]) * (pos - lo);
    };
    const meanVal = ascVals.length ? (ascVals.reduce((a, b) => a + b, 0) / ascVals.length) : null;
    const medVal = qVal(0.5);
    const q1Val = qVal(0.25);
    const q3Val = qVal(0.75);
    const minAsc = ascVals.length ? ascVals[0] : null;
    const maxAsc = ascVals.length ? ascVals[ascVals.length - 1] : null;

    if (target) {
      const fid = featureId(mode, target.feature);
      const pts = buildSeriesPointsForLocation(activeDs, fid).map((p) => Object.assign({}, p, { fid, locLabel: target.label }));
      const curPt = pts.find((p) => p.label === curLabel);
      const rankObj = sortedAll.find((r) => r.fid === fid) || null;
      const rankCache = getSeriesRanksCache(activeDs, mode, ctx.features);
      const delta = getPreviousPeriodComparison(activeDs, fid, curLabel);
      const dBadge = formatDeltaBadge(delta, activeDs);
      const periodKey = activeLocationPeriod(mode);
      let cachedLoc = getCachedLocationDetails(fid, mode);
      if (mode === 'states' && !cachedLoc) {
        fetchLocationDetails(fid, periodKey).then((loaded) => {
          if (loaded && state.detailsOpen && state.detailsTab === 'analysis') renderDetailsDropdown();
        });
      }

      const compactVal = curPt ? formatDatasetValue(curPt.val, activeDs, true, 'value') : 'No data';
      const exactVal = curPt ? formatDatasetValue(curPt.val, activeDs, false, 'value') : '';
      html += `
        <div class="pf-hero-label">
          <span>${escapeHtml(activeDs.name)}${curLabel !== 'Static' ? ` · ${escapeHtml(curLabel)}` : ''}</span>
          ${dataStatus ? `<span class="an-status-pill">${escapeHtml(dataStatus)}</span>` : ''}
        </div>
        <div class="pf-hero-val-row">
          <span class="pf-hero-val" ${exactVal ? `title="${escapeHtml(exactVal)}"` : ''} style="${!curPt ? 'font-size:17px;color:var(--text-3)' : ''}">${escapeHtml(compactVal)}</span>
          ${curPt && exactVal !== compactVal ? `<span class="pf-hero-exact">${escapeHtml(exactVal)}</span>` : ''}
        </div>`;

      if (curPt) {
        const rkTxt = rankObj ? `${ordinalSuffix(rankObj.rank)} of ${sortedAll.length}` : '';
        const absDiffTxt = delta ? formatDatasetValue(delta.diff, activeDs, true, 'abs_change') : '';
        html += `
          <div class="an-sum-meta">
            ${rkTxt ? `<strong>${escapeHtml(rkTxt)}</strong>` : ''}
            ${dBadge ? `<span class="${dBadge.cls}">${escapeHtml(dBadge.text)}</span>` : ''}
            ${absDiffTxt && !delta.isPctPts ? `<span style="color:var(--text-3)">(${escapeHtml(absDiffTxt)})</span>` : ''}
          </div>`;

        if (rankObj && sortedAll.length >= 3) {
          const pctFromTop = Math.round(((sortedAll.length - rankObj.rank) / Math.max(1, sortedAll.length - 1)) * 100);
          const tierTxt = rankObj.rank === 1
            ? 'Highest nationally'
            : (pctFromTop >= 75 ? 'Top quartile' : (pctFromTop >= 50 ? 'Upper half' : (pctFromTop >= 25 ? 'Lower half' : 'Bottom quartile')));
          const officialNatNow = (mode === 'states' && natMap[curLabel] != null) ? Number(natMap[curLabel]) : null;
          const benchVal = (additive && meanVal != null) ? meanVal : (officialNatNow != null ? officialNatNow : medVal);
          const benchLbl = (additive && meanVal != null) ? 'vs State Avg' : (officialNatNow != null ? 'vs India' : 'vs Median');
          let benchDiff = '—';
          let benchSub = '';
          if (benchVal != null && Number.isFinite(benchVal)) {
            const dVal = curPt.val - benchVal;
            benchDiff = String(activeDs.unit || '').trim() === '%'
              ? `${dVal >= 0 ? '+' : '-'}${stripTrailingZeros(Math.abs(dVal).toFixed(2))} pp`
              : formatDatasetValue(dVal, activeDs, true, 'abs_change');
            benchSub = `Ref: ${formatDatasetValue(benchVal, activeDs, true, 'value')}`;
          }

          let cell3K = 'Quartile Tier';
          let cell3V = curPt.val >= q3Val ? 'Above Q3' : (curPt.val <= q1Val ? 'Below Q1' : 'IQR (Q1–Q3)');
          let cell3S = `IQR: ${formatDatasetValue(q1Val, activeDs, true, 'value')}–${formatDatasetValue(q3Val, activeDs, true, 'value')}`;
          if (pts.length >= 2 && pts[0].label !== curLabel) {
            const basePt = pts[0];
            cell3K = `Since ${basePt.label}`;
            if (String(activeDs.unit || '').trim() === '%') {
              const d = curPt.val - basePt.val;
              cell3V = `${d >= 0 ? '+' : '-'}${stripTrailingZeros(Math.abs(d).toFixed(2))} pp`;
              cell3S = `${basePt.label}: ${formatDatasetValue(basePt.val, activeDs, true, 'value')}`;
            } else if (basePt.val > 0) {
              const g = ((curPt.val - basePt.val) / basePt.val) * 100;
              cell3V = `${g >= 0 ? '+' : ''}${stripTrailingZeros(g.toFixed(1))}%`;
              cell3S = `${basePt.label}: ${formatDatasetValue(basePt.val, activeDs, true, 'value')}`;
            } else {
              const d = curPt.val - basePt.val;
              cell3V = formatDatasetValue(d, activeDs, true, 'abs_change');
              cell3S = `${basePt.label}: ${formatDatasetValue(basePt.val, activeDs, true, 'value')}`;
            }
          }

          let cell4K = 'vs Leader';
          let cell4V = 'National #1';
          let cell4S = `Bottom: ${sortedAll[sortedAll.length - 1].name}`;
          const calcSumNow = sortedAll.reduce((acc, r) => acc + Math.max(0, r.v), 0);
          const denomNow = (officialNatNow != null && officialNatNow > 0) ? officialNatNow : (calcSumNow > 0 ? calcSumNow : null);
          if (additive && denomNow && curPt.val >= 0) {
            const shareNow = (curPt.val / denomNow) * 100;
            cell4K = 'India Share';
            cell4V = `${stripTrailingZeros(shareNow.toFixed(1))}%`;
            cell4S = `${ordinalSuffix(rankObj.rank)} contributor`;
          } else if (rankObj.rank > 1) {
            const leader = sortedAll[0];
            cell4V = formatDatasetValue(Math.abs(curPt.val - leader.v), activeDs, true, 'value');
            cell4S = `Gap to #1 ${leader.name}`;
          }

          html += `
            <div class="an-mini-grid">
              <div class="an-mini-cell">
                <div class="an-mini-k">Standing</div>
                <div class="an-mini-v">${escapeHtml(tierTxt)}</div>
                <div class="an-mini-sub">${escapeHtml(`${pctFromTop}th percentile`)}</div>
              </div>
              <div class="an-mini-cell">
                <div class="an-mini-k">${escapeHtml(benchLbl)}</div>
                <div class="an-mini-v">${escapeHtml(benchDiff)}</div>
                <div class="an-mini-sub">${escapeHtml(benchSub)}</div>
              </div>
              <div class="an-mini-cell">
                <div class="an-mini-k">${escapeHtml(cell3K)}</div>
                <div class="an-mini-v">${escapeHtml(cell3V)}</div>
                <div class="an-mini-sub">${escapeHtml(cell3S)}</div>
              </div>
              <div class="an-mini-cell">
                <div class="an-mini-k">${escapeHtml(cell4K)}</div>
                <div class="an-mini-v">${escapeHtml(cell4V)}</div>
                <div class="an-mini-sub">${escapeHtml(cell4S)}</div>
              </div>
            </div>`;
        }
      }

      if (pts.length >= 2) {
        const hasNatSeries = natPts.length >= 2;
        const chartMode = state.analysisChartMode;
        html += `
          <div class="an-section">
            <div class="an-section-hdr">
              <span class="an-section-title">Historical Trend</span>
              <div class="an-ctrl-row">
                ${hasNatSeries && chartMode !== 'rank' ? `<button type="button" class="an-cmp-btn ${state.analysisCompareIndia ? 'active' : ''}" id="an-compare-india-btn" title="Compare with India series"><span class="an-cmp-dash"></span>India</button>` : ''}
                <div class="segmented segmented-xs" id="an-chart-mode-group" role="group" aria-label="Historical chart mode">
                  <button type="button" class="seg-btn ${chartMode === 'value' ? 'active' : ''}" data-an-mode="value">Value</button>
                  <button type="button" class="seg-btn ${chartMode === 'growth' ? 'active' : ''}" data-an-mode="growth">Growth</button>
                  <button type="button" class="seg-btn ${chartMode === 'rank' ? 'active' : ''}" data-an-mode="rank">Rank</button>
                </div>
              </div>
            </div>
            ${buildAnalysisTrendSvg(pts, natMap, activeDs, rankCache, true, hasNatSeries, tooltipStore)}
          </div>`;
      }

      if (rankObj && sortedAll.length >= 2) {
        const selIdx = sortedAll.findIndex((r) => r.fid === fid);
        let start = Math.max(0, selIdx - 2);
        let end = Math.min(sortedAll.length, start + 5);
        if (end - start < 5) start = Math.max(0, end - 5);
        const windowRows = sortedAll.slice(start, end);

        const minV = Math.min(0, ...windowRows.map((r) => r.v));
        const maxV = Math.max(0, ...windowRows.map((r) => r.v));
        const spanV = Math.max(1e-9, maxV - minV);
        const zeroPct = ((-minV) / spanV) * 100;

        const barsHtml = windowRows.map((r) => {
          const isSel = r.fid === fid;
          const pctStart = r.v >= 0 ? zeroPct : ((r.v - minV) / spanV) * 100;
          const pctW = Math.max(2, (Math.abs(r.v) / spanV) * 100);
          return `
            <div class="an-hbar-row ${isSel ? 'is-selected' : ''}" data-an-pin-fid="${escapeHtml(r.fid)}">
              <span class="an-hbar-rk">${r.rank}</span>
              <div class="an-hbar-mid">
                <span class="an-hbar-name">${escapeHtml(r.name)}</span>
                <div class="an-hbar-track"><div class="an-hbar-fill ${r.v < 0 ? 'is-neg' : ''}" style="left:${pctStart.toFixed(1)}%;width:${pctW.toFixed(1)}%"></div></div>
              </div>
              <span class="an-hbar-val">${escapeHtml(formatDatasetValue(r.v, activeDs, true, 'value'))}</span>
            </div>`;
        }).join('');

        let peerNote = '';
        if (selIdx > 0) {
          const above = sortedAll[selIdx - 1];
          const gap = Math.abs(above.v - rankObj.v);
          if (gap > 0) {
            peerNote = `${target.label} is ${formatDatasetValue(gap, activeDs, true, 'value')} ${lowerBetter ? 'above' : 'below'} #${above.rank} ${above.name}.`;
          } else {
            peerNote = `${target.label} is tied at #${rankObj.rank} with ${above.name}.`;
          }
        } else if (sortedAll.length > 1) {
          const second = sortedAll[1];
          const lead = Math.abs(rankObj.v - second.v);
          if (lead > 0) peerNote = `${target.label} leads #${second.rank} ${second.name} by ${formatDatasetValue(lead, activeDs, true, 'value')}.`;
        }

        const hideRankingsLink = state.view === 'constituencies' || mode === 'states';
        html += `
          <div class="an-section">
            <div class="an-section-hdr"><span class="an-section-title">${mode === 'states' ? 'National Standing' : 'Peer Standing'}</span></div>
            <div class="an-bars-list">${barsHtml}</div>
            ${peerNote ? `<div class="an-sub-note">${escapeHtml(peerNote)}</div>` : ''}
            ${hideRankingsLink ? '' : '<button type="button" class="an-link-btn" id="an-view-all-ranks">View all rankings &rarr;</button>'}
          </div>`;
      }

      if (curPt) {
        const officialNat = (mode === 'states' && natMap[curLabel] != null) ? Number(natMap[curLabel]) : null;
        if (additive) {
          const calcSum = sortedAll.reduce((acc, r) => acc + Math.max(0, r.v), 0);
          const denom = (officialNat != null && officialNat > 0) ? officialNat : (calcSum > 0 ? calcSum : null);
          if (denom && curPt.val >= 0) {
            const sharePct = (curPt.val / denom) * 100;
            let shareLabel = officialNat != null
              ? 'Share of India'
              : (sortedAll.length === ctx.features.length ? `Share of ${mode === 'states' ? 'India' : 'total'}` : `Share of available total (${sortedAll.length}/${ctx.features.length})`);
            let shareDeltaTxt = '';
            if (prevPeriodIdx >= 0 && natMap[prevLabel] != null && Number(natMap[prevLabel]) > 0) {
              const pStRaw = (series.periodMap[prevLabel] && series.periodMap[prevLabel].values && series.periodMap[prevLabel].values[fid]);
              if (pStRaw != null && Number(pStRaw) >= 0) {
                const prevShare = (Number(pStRaw) / Number(natMap[prevLabel])) * 100;
                const dShare = sharePct - prevShare;
                if (Math.abs(dShare) >= 0.01) {
                  shareDeltaTxt = ` · ${dShare > 0 ? '+' : ''}${stripTrailingZeros(dShare.toFixed(2))} pp vs ${prevLabel}`;
                }
              }
            }
            html += `
              <div class="an-section">
                <div class="an-section-hdr"><span class="an-section-title">${escapeHtml(shareLabel)}</span></div>
                <div class="an-contrib-head">
                  <span class="an-contrib-pct">${stripTrailingZeros(sharePct.toFixed(1))}%</span>
                  <span class="an-contrib-sub">${escapeHtml(formatDatasetValue(curPt.val, activeDs, true, 'value'))} of ${escapeHtml(formatDatasetValue(denom, activeDs, true, 'value'))} · ${escapeHtml(curLabel)}${escapeHtml(shareDeltaTxt)}</span>
                </div>
                <div class="an-prop-track"><div class="an-prop-fill" style="width:${Math.min(100, sharePct).toFixed(2)}%"></div></div>
              </div>`;
          }
        } else {
          const med = viewCtx ? viewCtx.median : null;
          const refVal = officialNat != null ? officialNat : (sortedAll.length >= 2 ? med : null);
          const refLabel = officialNat != null ? 'India' : `Median (${sortedAll.length} reporting)`;
          if (refVal != null && Number.isFinite(refVal)) {
            const minScale = Math.min(0, curPt.val, refVal, ...(sortedAll.length ? [sortedAll[sortedAll.length - 1].v] : []));
            const maxScale = Math.max(curPt.val, refVal, ...(sortedAll.length ? [sortedAll[0].v] : []), 1e-9);
            const spanS = Math.max(1e-9, maxScale - minScale);
            const stPct = Math.max(2, Math.min(100, ((curPt.val - minScale) / spanS) * 100));
            const refPct = Math.max(2, Math.min(98, ((refVal - minScale) / spanS) * 100));
            const diff = curPt.val - refVal;
            const diffTxt = String(activeDs.unit || '').trim() === '%'
              ? `${diff >= 0 ? '+' : '-'}${stripTrailingZeros(Math.abs(diff).toFixed(2))} pp`
              : formatDatasetValue(diff, activeDs, true, 'abs_change');

            html += `
              <div class="an-section">
                <div class="an-section-hdr"><span class="an-section-title">National Benchmark</span></div>
                <div class="an-bench-wrap">
                  <div class="an-bench-nums">
                    <span>${escapeHtml(target.label)}: <strong>${escapeHtml(formatDatasetValue(curPt.val, activeDs, true, 'value'))}</strong></span>
                    <span>${escapeHtml(refLabel)}: <strong>${escapeHtml(formatDatasetValue(refVal, activeDs, true, 'value'))}</strong></span>
                  </div>
                  <div class="an-bench-track">
                    <div class="an-bench-bg">
                      <div class="an-bench-state-bar" style="width:${stPct.toFixed(1)}%"></div>
                      <div class="an-bench-nat-marker" style="left:${refPct.toFixed(1)}%" title="${escapeHtml(refLabel)}: ${escapeHtml(formatDatasetValue(refVal, activeDs, false, 'value'))}"></div>
                    </div>
                  </div>
                  <div class="an-bench-axis">
                    <span>${escapeHtml(formatDatasetValue(minScale, activeDs, true, 'value'))}</span>
                    <span>Difference: ${escapeHtml(diffTxt)} ${diff >= 0 ? 'above' : 'below'} ${escapeHtml(officialNat != null ? 'India' : 'median')}</span>
                    <span>${escapeHtml(formatDatasetValue(maxScale, activeDs, true, 'value'))}</span>
                  </div>
                </div>
              </div>`;
          }
        }
      }

      if (cachedLoc && cachedLoc.historical && cachedLoc.historical.length && (activeDs.category === 'Politics' || /\b(party|minister|governor|government)\b/i.test(activeDs.name))) {
        html += renderPoliticalTenureTimeline(cachedLoc.historical, activeDs, tooltipStore);
      }

      if (mode === 'states' && cachedLoc && Array.isArray(cachedLoc.profile_observations)) {
        const otherRanked = cachedLoc.profile_observations
          .filter((o) => o.data_type === 'numeric' && o.rank && o.rank_total > 1 && o.indicator_id !== activeDs.numericId)
          .slice()
          .sort((a, b) => (a.rank / a.rank_total) - (b.rank / b.rank_total) || a.rank - b.rank);
        if (otherRanked.length >= 2) {
          const picked = [];
          const seenIds = new Set();
          otherRanked.slice(0, 2).forEach((o) => { seenIds.add(o.indicator_id); picked.push(o); });
          otherRanked.slice(-2).reverse().forEach((o) => { if (!seenIds.has(o.indicator_id)) { seenIds.add(o.indicator_id); picked.push(o); } });
          html += `
            <div class="an-section">
              <div class="an-section-hdr"><span class="an-section-title">Cross-Metric Standing</span></div>
              <div class="st-metric-list">${picked.map((o) => `
                <div class="st-metric-row is-clickable" data-select-metric="${escapeHtml(String(o.indicator_id))}" title="Show ${escapeHtml(o.name)} on map">
                  <div class="st-metric-left">
                    <span class="st-metric-name">${escapeHtml(o.name)}</span>
                    ${o.period && o.period !== 'Static' ? `<span class="st-metric-per">${escapeHtml(o.period)}</span>` : ''}
                  </div>
                  <div class="st-metric-right">
                    <span class="st-metric-val">${escapeHtml(formatDatasetValue(o.value, { valueType: o.data_type, unit: o.unit }, true, 'value'))}</span>
                    <span class="st-metric-rank">${escapeHtml(`${ordinalSuffix(o.rank)} of ${o.rank_total}`)}</span>
                  </div>
                </div>`).join('')}</div>
            </div>`;
        }
      }

      const obsList = buildAnalysisObservations({
        ds: activeDs, mode, isStateSelected: true, fid, curLabel, pts, viewCtx, natMap, sortedAll, locRankObj: rankObj
      });
      if (obsList.length) {
        html += `
          <div class="an-section">
            <div class="an-section-hdr"><span class="an-section-title">Key Observations</span></div>
            <div class="pf-obs-list">${obsList.map((o) => `<div class="pf-obs-item">${escapeHtml(o)}</div>`).join('')}</div>
          </div>`;
      }

      html += renderSourceTransparencyFooter(sourceName, curLabel, dataStatus, sortedAll.length, ctx.features.length, prevLabel);
      container.innerHTML = html;
      return;
    }

    // INDIA OVERVIEW ANALYSIS (Section 5)
    const natCur = natMap[curLabel] != null ? Number(natMap[curLabel]) : null;
    const natDelta = formatDeltaBadge(getNationalPreviousComparison(activeDs, curLabel), activeDs);
    const calcSum = sortedAll.reduce((acc, r) => acc + Math.max(0, r.v), 0);

    let natHeroVal = '';
    let natHeroNote = '';
    if (natCur != null && Number.isFinite(natCur)) {
      natHeroVal = formatDatasetValue(natCur, activeDs, true, 'value');
      natHeroNote = 'Official national figure';
    } else if (additive && sortedAll.length > 0) {
      natHeroVal = formatDatasetValue(calcSum, activeDs, true, 'value');
      natHeroNote = sortedAll.length === ctx.features.length
        ? `Combined total (${sortedAll.length}/${ctx.features.length})`
        : `Reporting subtotal (${sortedAll.length}/${ctx.features.length})`;
    } else if (sortedAll.length > 0 && viewCtx) {
      natHeroVal = formatDatasetValue(viewCtx.median, activeDs, true, 'value');
      natHeroNote = `Median of ${sortedAll.length} reporting`;
    }

    html += `
      <div class="pf-hero-label">
        <span>${escapeHtml(activeDs.name)}${curLabel !== 'Static' ? ` · ${escapeHtml(curLabel)}` : ''}</span>
        ${dataStatus ? `<span class="an-status-pill">${escapeHtml(dataStatus)}</span>` : ''}
      </div>
      <div class="pf-hero-val-row">
        <span class="pf-hero-val">${escapeHtml(natHeroVal || 'No data')}</span>
      </div>
      <div class="an-sum-meta">
        <span>${escapeHtml(natHeroNote)}</span>
        ${natDelta ? `<span class="${natDelta.cls}">${escapeHtml(natDelta.text)}</span>` : ''}
      </div>`;

    if (sortedAll.length >= 3 && meanVal != null && medVal != null) {
      const iqrTxt = (q1Val != null && q3Val != null)
        ? `${formatDatasetValue(q1Val, activeDs, true, 'value')}–${formatDatasetValue(q3Val, activeDs, true, 'value')}`
        : '—';
      const spreadTxt = `${formatDatasetValue(minAsc, activeDs, true, 'value')}–${formatDatasetValue(maxAsc, activeDs, true, 'value')}`;
      const ratioSub = (minAsc > 0 && maxAsc > minAsc && (maxAsc / minAsc) >= 2 && String(activeDs.unit || '').trim() !== '%')
        ? `${stripTrailingZeros((maxAsc / minAsc).toFixed(1))}× highest to lowest`
        : `Span: ${formatDatasetValue(maxAsc - minAsc, activeDs, true, 'abs_change').replace(/^\+/, '')}`;
      const refCmp = natCur != null ? natCur : medVal;
      const aboveCnt = sortedAll.filter((r) => r.v > refCmp).length;
      const belowCnt = sortedAll.filter((r) => r.v < refCmp).length;
      html += `
        <div class="an-mini-grid">
          <div class="an-mini-cell">
            <div class="an-mini-k">State Mean</div>
            <div class="an-mini-v">${escapeHtml(formatDatasetValue(meanVal, activeDs, true, 'value'))}</div>
            <div class="an-mini-sub">${escapeHtml(`${aboveCnt} above · ${belowCnt} below ${natCur != null ? 'India' : 'median'}`)}</div>
          </div>
          <div class="an-mini-cell">
            <div class="an-mini-k">Median (Q2)</div>
            <div class="an-mini-v">${escapeHtml(formatDatasetValue(medVal, activeDs, true, 'value'))}</div>
            <div class="an-mini-sub">${escapeHtml(`${sortedAll.length} reporting ${mode === 'states' ? 'states/UTs' : 'regions'}`)}</div>
          </div>
          <div class="an-mini-cell">
            <div class="an-mini-k">Middle 50% (Q1–Q3)</div>
            <div class="an-mini-v">${escapeHtml(iqrTxt)}</div>
            <div class="an-mini-sub">Interquartile spread</div>
          </div>
          <div class="an-mini-cell">
            <div class="an-mini-k">Full Range</div>
            <div class="an-mini-v">${escapeHtml(spreadTxt)}</div>
            <div class="an-mini-sub">${escapeHtml(ratioSub)}</div>
          </div>
        </div>`;
    }

    if (natPts.length >= 2) {
      const nMode = state.analysisChartMode === 'rank' ? 'value' : state.analysisChartMode;
      html += `
        <div class="an-section">
          <div class="an-section-hdr">
            <span class="an-section-title">National Historical Trend</span>
            <div class="segmented segmented-xs" id="an-chart-mode-group">
              <button type="button" class="seg-btn ${nMode === 'value' ? 'active' : ''}" data-an-mode="value">Value</button>
              <button type="button" class="seg-btn ${nMode === 'growth' ? 'active' : ''}" data-an-mode="growth">Growth</button>
            </div>
          </div>
          ${buildAnalysisTrendSvg(natPts, natMap, activeDs, null, false, false, tooltipStore)}
        </div>`;
    }

    if (sortedAll.length >= 2) {
      const valsDesc = sortedAll.slice().sort((a, b) => b.v - a.v);
      const isLowest = state.analysisExtremesMode === 'lowest';
      const subset = isLowest ? valsDesc.slice(-5).reverse() : valsDesc.slice(0, 5);
      const minE = Math.min(0, ...subset.map((r) => r.v));
      const maxE = Math.max(0, ...subset.map((r) => r.v));
      const spanE = Math.max(1e-9, maxE - minE);
      const zeroPct = ((-minE) / spanE) * 100;

      html += `
        <div class="an-section">
          <div class="an-section-hdr">
            <span class="an-section-title">${isLowest ? 'Lowest 5' : 'Highest 5'}</span>
            <div class="segmented segmented-xs" id="an-extremes-group">
              <button type="button" class="seg-btn ${!isLowest ? 'active' : ''}" data-an-ext="highest">Highest 5</button>
              <button type="button" class="seg-btn ${isLowest ? 'active' : ''}" data-an-ext="lowest">Lowest 5</button>
            </div>
          </div>
          <div class="an-bars-list">${subset.map((r) => {
            const pctStart = r.v >= 0 ? zeroPct : ((r.v - minE) / spanE) * 100;
            const pctW = Math.max(2, (Math.abs(r.v) / spanE) * 100);
            return `
              <div class="an-hbar-row" data-an-pin-fid="${escapeHtml(r.fid)}">
                <span class="an-hbar-rk">${r.rank}</span>
                <div class="an-hbar-mid">
                  <span class="an-hbar-name">${escapeHtml(r.name)}</span>
                  <div class="an-hbar-track"><div class="an-hbar-fill ${r.v < 0 ? 'is-neg' : ''}" style="left:${pctStart.toFixed(1)}%;width:${pctW.toFixed(1)}%"></div></div>
                </div>
                <span class="an-hbar-val">${escapeHtml(formatDatasetValue(r.v, activeDs, true, 'value'))}</span>
              </div>`;
          }).join('')}</div>
        </div>`;
    }

    if (sortedAll.length >= 4) {
      if (additive) {
        const valsDesc = sortedAll.slice().sort((a, b) => Math.max(0, b.v) - Math.max(0, a.v));
        const totalAvail = valsDesc.reduce((s, r) => s + Math.max(0, r.v), 0);
        if (totalAvail > 0) {
          const top5Val = valsDesc.slice(0, 5).reduce((s, r) => s + Math.max(0, r.v), 0);
          const next5Val = valsDesc.slice(5, 10).reduce((s, r) => s + Math.max(0, r.v), 0);
          const remVal = Math.max(0, totalAvail - top5Val - next5Val);
          const analysisPal = getIndicatorAccentColor(activeDs, viewCtx ? viewCtx.view : 'value');
          const segs = [
            { label: 'Top 5', val: top5Val, pct: (top5Val / totalAvail) * 100, col: analysisPal.chartColor },
            { label: 'Next 5', val: next5Val, pct: (next5Val / totalAvail) * 100, col: analysisPal.stops[2] || '#3b82f6' },
            { label: `Remaining (${Math.max(0, valsDesc.length - 10)})`, val: remVal, pct: (remVal / totalAvail) * 100, col: '#64748b' }
          ].filter((s) => s.val > 0);

          html += `
            <div class="an-section">
              <div class="an-section-hdr"><span class="an-section-title">National Concentration</span></div>
              <div class="an-stack-bar">${segs.map((s) => {
                const ttIdx = tooltipStore.length;
                tooltipStore.push(`<div class="pct-tt-title">${escapeHtml(s.label)}</div><div class="pct-tt-row"><span>Share</span><span class="pct-tt-val">${stripTrailingZeros(s.pct.toFixed(1))}%</span></div><div class="pct-tt-row"><span>Total</span><span class="pct-tt-val">${escapeHtml(formatDatasetValue(s.val, activeDs, true, 'value'))}</span></div>`);
                return `<div class="an-stack-seg" style="width:${s.pct.toFixed(2)}%;background:${s.col}" data-tt-idx="${ttIdx}"></div>`;
              }).join('')}</div>
              <div class="an-stack-legend">${segs.map((s) => `
                <div class="an-stack-leg-row">
                  <span class="an-stack-leg-left"><span class="an-dot-swatch" style="background:${s.col}"></span>${escapeHtml(s.label)}</span>
                  <strong>${stripTrailingZeros(s.pct.toFixed(1))}%</strong>
                </div>`).join('')}</div>
            </div>`;
        }
      } else {
        const vals = sortedAll.map((r) => r.v);
        const minV = Math.min(...vals);
        const maxV = Math.max(...vals);
        if (maxV > minV) {
          const binCount = 5;
          const step = (maxV - minV) / binCount;
          const bins = Array.from({ length: binCount }, (_, i) => ({
            lo: minV + i * step,
            hi: minV + (i + 1) * step,
            count: 0
          }));
          vals.forEach((v) => {
            const idx = Math.min(binCount - 1, Math.floor((v - minV) / step));
            bins[idx].count++;
          });
          const maxC = Math.max(1, ...bins.map((b) => b.count));
          const w = 360;
          const h = 104;
          const padL = 8;
          const padR = 8;
          const padT = 14;
          const padB = 22;
          const plotW = w - padL - padR;
          const plotH = h - padT - padB;
          const slotW = plotW / binCount;

          const histPal = getIndicatorAccentColor(activeDs, viewCtx ? viewCtx.view : 'value');
          const barsSvg = bins.map((b, i) => {
            const bw = slotW - 6;
            const x = padL + i * slotW + 3;
            const bh = b.count > 0 ? Math.max(3, (b.count / maxC) * plotH) : 0;
            const y = padT + plotH - bh;
            const ttIdx = tooltipStore.length;
            tooltipStore.push(
              `<div class="pct-tt-title">${escapeHtml(formatDatasetValue(b.lo, activeDs, true, 'value'))} – ${escapeHtml(formatDatasetValue(b.hi, activeDs, true, 'value'))}</div>` +
              `<div class="pct-tt-row"><span>Locations</span><span class="pct-tt-val">${b.count}</span></div>`
            );
            return `
              <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${escapeHtml(histPal.chartSoft)}" class="an-bar-hit" data-tt-idx="${ttIdx}" />
              ${b.count > 0 ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(y - 3).toFixed(1)}" text-anchor="middle" class="an-axis-txt">${b.count}</text>` : ''}`;
          }).join('');

          html += `
            <div class="an-section">
              <div class="an-section-hdr"><span class="an-section-title">Value Distribution</span></div>
              <svg class="an-hist-svg" viewBox="0 0 ${w} ${h}" aria-label="Distribution histogram">
                <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" class="an-grid-line" />
                ${barsSvg}
                <text x="${padL}" y="${h - 4}" text-anchor="start" class="an-axis-txt">${escapeHtml(formatDatasetValue(minV, activeDs, true, 'value'))}</text>
                <text x="${w / 2}" y="${h - 4}" text-anchor="middle" class="an-axis-txt">${escapeHtml(formatDatasetValue((minV + maxV) / 2, activeDs, true, 'value'))}</text>
                <text x="${w - padR}" y="${h - 4}" text-anchor="end" class="an-axis-txt">${escapeHtml(formatDatasetValue(maxV, activeDs, true, 'value'))}</text>
              </svg>
            </div>`;
        }
      }
    }

    const natObs = buildAnalysisObservations({
      ds: activeDs, mode, isStateSelected: false, fid: null, curLabel, pts: natPts, viewCtx, natMap, sortedAll, locRankObj: null
    });
    if (natObs.length) {
      html += `
        <div class="an-section">
          <div class="an-section-hdr"><span class="an-section-title">Key Observations</span></div>
          <div class="pf-obs-list">${natObs.map((o) => `<div class="pf-obs-item">${escapeHtml(o)}</div>`).join('')}</div>
        </div>`;
    }

    html += renderSourceTransparencyFooter(sourceName, curLabel, dataStatus, sortedAll.length, ctx.features.length, prevLabel);
    container.innerHTML = html;
  }

  function renderSourceTransparencyFooter(sourceName, curLabel, dataStatus, matched, total, prevLabel) {
    const isOpen = state.analysisMetaOpen;
    return `
      <div class="an-section">
        <button type="button" class="an-meta-toggle" id="an-meta-toggle-btn" aria-expanded="${isOpen ? 'true' : 'false'}">
          <span>Source &amp; Coverage · ${matched} of ${total}</span>
          <span>${isOpen ? 'Hide' : 'Details'}</span>
        </button>
        <div class="an-meta-table ${isOpen ? '' : 'hidden'}" id="an-meta-table">
          ${sourceName ? `<div class="an-meta-row"><span>Source</span><span>${escapeHtml(sourceName)}</span></div>` : ''}
          ${curLabel ? `<div class="an-meta-row"><span>Reference period</span><span>${escapeHtml(curLabel)}</span></div>` : ''}
          <div class="an-meta-row"><span>Data status</span><span style="text-transform:capitalize">${escapeHtml(dataStatus || 'actual')}</span></div>
          <div class="an-meta-row"><span>Coverage</span><span>${matched} of ${total} reporting</span></div>
          ${prevLabel ? `<div class="an-meta-row"><span>Previous period</span><span>${escapeHtml(prevLabel)}</span></div>` : ''}
        </div>
      </div>`;
  }

  function computeRank(dataset, mode, feature, features) {
    const val = Number(rawRecordForFeature(dataset, mode, feature));
    if (!Number.isFinite(val)) return null;
    const vals = [];
    features.forEach((f) => {
      const v = Number(rawRecordForFeature(dataset, mode, f));
      if (Number.isFinite(v)) vals.push({ id: featureId(mode, f), v });
    });
    const lowerBetter = dataset.rankingPref === 'lower_better';
    vals.sort((a, b) => (lowerBetter ? a.v - b.v : b.v - a.v));
    let curRank = 0;
    let prev = null;
    const targetId = featureId(mode, feature);
    for (let i = 0; i < vals.length; i++) {
      if (i === 0 || vals[i].v !== prev) {
        curRank = i + 1;
        prev = vals[i].v;
      }
      if (vals[i].id === targetId) return { rank: curRank, total: vals.length };
    }
    return null;
  }

  // ---------- Phase 4: Redesigned Rankings Leaderboard Tab ----------
  function renderRankingsTab(ctx) {
    const mode = ctx.mode;
    const activeDs = activeDatasetForMode(mode);
    const listEl = $('rankings-list');
    const countEl = $('details-rankings-count');
    const nameEl = $('rankings-metric-name');
    const eligEl = $('rankings-elig-meta');
    const geoFilterWrap = $('rankings-geo-filter');
    const sortSel = $('rankings-sort');

    if (!activeDs) {
      if (nameEl) nameEl.textContent = 'No indicator selected';
      if (eligEl) eligEl.textContent = '';
      if (countEl) countEl.textContent = '0';
      if (geoFilterWrap) geoFilterWrap.classList.add('hidden');
      if (listEl) listEl.innerHTML = '<div class="detail-empty-box">Select an indicator to view rankings.</div>';
      return;
    }

    const viewCtx = state.activeViewResult || computeViewData(activeDs, ctx.features, mode);
    const view = viewCtx ? viewCtx.view : 'value';
    const curLabel = activeDs.year || '';
    const periods = (activeDs.series && activeDs.series.periods) || activeDs.periods || [];
    const curIdx = periods.findIndex((p) => p.label === curLabel);
    const prevLabel = curIdx > 0 ? periods[curIdx - 1].label : '';

    const showGeoFilter = mode === 'states' && !state.stateFilter;
    if (geoFilterWrap) {
      geoFilterWrap.classList.toggle('hidden', !showGeoFilter);
      if (showGeoFilter) {
        geoFilterWrap.querySelectorAll('.seg-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.rkGeo === state.rankingsGeoFilter);
        });
      }
    }

    const scopeFeatures = ctx.features.filter((f) => {
      if (!showGeoFilter || state.rankingsGeoFilter === 'all') return true;
      const isUt = isStateUnionTerritory(f);
      return state.rankingsGeoFilter === 'uts' ? isUt : !isUt;
    });

    const scopeSuffix = showGeoFilter && state.rankingsGeoFilter !== 'all'
      ? (state.rankingsGeoFilter === 'states' ? 'States only' : 'UTs only')
      : '';
    if (nameEl) {
      nameEl.textContent = view === 'abs_change' || view === 'pct_change'
        ? `${activeDs.name} · ${viewCtx.compare ? `${viewCtx.compare.from}–${viewCtx.compare.to}` : ''}`
        : `${activeDs.name}${curLabel && curLabel !== 'Static' ? ` · ${curLabel}` : ''}`;
    }

    if (activeDs.valueType === 'categorical') {
      if (sortSel) sortSel.classList.add('hidden');
      const groups = {};
      const missingLocs = [];
      let reporting = 0;

      scopeFeatures.forEach((f) => {
        const rec = resolvedFeatureData(viewCtx, mode, f);
        if (!rec || rec.value == null || rec.value === '') {
          missingLocs.push({ f, fid: featureId(mode, f), name: featureName(mode, f) });
          return;
        }
        reporting++;
        const lbl = String(rec.value);
        (groups[lbl] = groups[lbl] || []).push({ f, fid: featureId(mode, f), name: featureName(mode, f) });
      });

      if (countEl) countEl.textContent = String(reporting);
      if (eligEl) eligEl.textContent = `${reporting} of ${scopeFeatures.length}${scopeSuffix ? ` (${scopeSuffix})` : ''}`;

      if (state.detailsTab !== 'rankings') return;

      const q = normText(state.rankingsSearchQuery);
      const sortedCats = Object.entries(groups).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
      const pinnedFid = state.pinnedSelection ? featureId(state.pinnedSelection.mode, state.pinnedSelection.feature) : '';

      let html = sortedCats.map(([catLbl, members]) => {
        const filteredMembers = q ? members.filter((m) => normText(m.name).includes(q)) : members;
        if (q && !filteredMembers.length && !normText(catLbl).includes(q)) return '';
        const col = (viewCtx && viewCtx.categoryColors && viewCtx.categoryColors[catLbl]) || '#64748b';
        const isExp = state.rankingsExpandedCat === catLbl || Boolean(q);
        return `
          <div class="rk-cat-group">
            <button type="button" class="rk-cat-hdr" data-rk-cat="${escapeHtml(catLbl)}">
              <span class="rk-cat-left">
                <span class="hc-cat-dot" style="background:${escapeHtml(col)}"></span>
                <span>${escapeHtml(catLbl)}</span>
              </span>
              <span class="an-hbar-val">${members.length}</span>
            </button>
            ${isExp ? `<div class="rk-cat-members">${filteredMembers.sort((a, b) => a.name.localeCompare(b.name)).map((m) => `
              <button type="button" class="rk-cat-chip ${m.fid === pinnedFid ? 'is-pinned' : ''}" data-rank-id="${escapeHtml(m.fid)}">${escapeHtml(m.name)}</button>
            `).join('')}</div>` : ''}
          </div>`;
      }).join('');

      if (missingLocs.length) {
        const filteredMiss = q ? missingLocs.filter((m) => normText(m.name).includes(q)) : missingLocs;
        if (filteredMiss.length) {
          html += `<div class="rk-missing-hdr">No data (${filteredMiss.length})</div>` +
            filteredMiss.map((m) => `<div class="rk-missing-row"><span>${escapeHtml(m.name)}</span><span>No data</span></div>`).join('');
        }
      }
      listEl.innerHTML = html || '<div class="detail-empty-box">No matching categories.</div>';
      return;
    }

    if (sortSel) sortSel.classList.remove('hidden');

    const lowerBetter = activeDs.rankingPref === 'lower_better';
    const validRows = [];
    const missingRows = [];

    scopeFeatures.forEach((f) => {
      const fid = featureId(mode, f);
      const rec = resolvedFeatureData(viewCtx, mode, f);
      if (!rec || rec.value == null || rec.value === '') {
        missingRows.push({ f, fid, name: featureName(mode, f) });
        return;
      }
      const sortNum = view === 'rank' ? Number(rec.rawValue) : Number(rec.value);
      if (!Number.isFinite(sortNum)) {
        missingRows.push({ f, fid, name: featureName(mode, f) });
        return;
      }
      validRows.push({
        f,
        fid,
        name: featureName(mode, f),
        raw: view === 'rank' ? rec.rawValue : rec.value,
        num: sortNum
      });
    });

    if (countEl) countEl.textContent = String(validRows.length);
    const dirTxt = (view === 'value' || view === 'rank') ? (lowerBetter ? 'Lowest is #1' : 'Highest is #1') : 'Rank order';
    if (eligEl) {
      eligEl.textContent = `${validRows.length}/${scopeFeatures.length} reporting · ${scopeSuffix || dirTxt}`;
    }

    if (state.detailsTab !== 'rankings') return;

    const rankSorted = validRows.slice().sort((a, b) => (lowerBetter ? a.num - b.num : b.num - a.num) || a.name.localeCompare(b.name));
    let curRank = 0;
    let prevV = null;
    rankSorted.forEach((r, idx) => {
      if (idx === 0 || r.num !== prevV) {
        curRank = idx + 1;
        prevV = r.num;
      }
      r.rank = curRank;
    });

    const ordered = rankSorted.slice();
    if (state.rankingsSort === 'alpha') {
      ordered.sort((a, b) => a.name.localeCompare(b.name));
    } else if (state.rankingsSort === 'asc') {
      ordered.reverse();
    }

    const q = normText(state.rankingsSearchQuery);
    const filteredValid = q ? ordered.filter((r) => normText(r.name).includes(q)) : ordered;
    const filteredMiss = q ? missingRows.filter((m) => normText(m.name).includes(q)) : missingRows;

    if (!filteredValid.length && !filteredMiss.length) {
      listEl.innerHTML = '<div class="detail-empty-box">No matching locations.</div>';
      return;
    }

    const minV = Math.min(0, ...validRows.map((r) => r.num));
    const maxV = Math.max(0, ...validRows.map((r) => r.num));
    const spanV = Math.max(1e-9, maxV - minV);
    const pinnedFid = state.pinnedSelection ? featureId(state.pinnedSelection.mode, state.pinnedSelection.feature) : '';
    const displayView = view === 'rank' ? 'value' : view;
    const canShowMovement = (view === 'value' || view === 'rank') && Boolean(prevLabel);

    let html = filteredValid.slice(0, 150).map((r) => {
      const barPct = Math.max(2, Math.min(100, ((Math.abs(r.num)) / spanV) * 100));
      let mvHtml = '<span></span>';
      if (canShowMovement) {
        const mvObj = getComparableMovement(activeDs, prevLabel, curLabel, r.fid, scopeFeatures, mode);
        if (mvObj) {
          const mv = mvObj.movement;
          if (mv > 0) mvHtml = `<span class="rk-list-mv rk-mv-up">↑ ${mv}</span>`;
          else if (mv < 0) mvHtml = `<span class="rk-list-mv rk-mv-dn">↓ ${Math.abs(mv)}</span>`;
          else mvHtml = `<span class="rk-list-mv">—</span>`;
        }
      }
      return `
        <button type="button" class="rk-list-row ${r.fid === pinnedFid ? 'is-pinned' : ''}" data-rank-id="${escapeHtml(r.fid)}">
          <span class="rk-list-rk">${r.rank}</span>
          <span class="rk-list-mid">
            <span class="rk-list-name">${escapeHtml(r.name)}</span>
            <span class="rk-list-bar-bg"><span class="rk-list-bar-fill" style="width:${barPct.toFixed(1)}%"></span></span>
          </span>
          <span class="rk-list-val">${escapeHtml(formatDatasetValue(r.raw, activeDs, true, displayView))}</span>
          ${mvHtml}
        </button>`;
    }).join('');

    if (filteredMiss.length) {
      html += `<div class="rk-missing-hdr">No data (${filteredMiss.length})</div>` +
        filteredMiss.slice(0, 60).map((m) => `
          <div class="rk-missing-row"><span>${escapeHtml(m.name)}</span><span>No data</span></div>`).join('');
    }

    listEl.innerHTML = html;
  }

  // ---------- Search & State Filter ----------
  function populateStateFilter() {
    const sel = $('state-filter');
    if (!sel) return;
    if (state.view === 'assembly') {
      const acMeta = getAssemblyMetaList().slice().sort((a, b) => a.state.localeCompare(b.state));
      const curAc = canonicalStateKey(state.assemblyState || '');
      sel.innerHTML = `<option value="">Select State / UT (${acMeta.length})</option>` +
        acMeta.map((m) => `<option value="${escapeHtml(m.state)}" ${curAc && canonicalStateKey(m.state) === curAc ? 'selected' : ''}>${escapeHtml(m.state)} (${m.totalSeats})</option>`).join('');
      return;
    }
    if (!allData.states) return;
    let names = (allData.states.features || [])
      .map((f) => featureName('states', f))
      .sort((a, b) => a.localeCompare(b));
    if (state.view === 'constituencies' && state.regionFilter) {
      const regDef = CONSTITUENCY_REGIONS.find((r) => r.name === state.regionFilter);
      if (regDef) {
        const regSet = new Set(regDef.states.map((s) => canonicalStateKey(s)));
        names = names.filter((n) => regSet.has(canonicalStateKey(n)));
      }
    }
    const curMapState = state.view === 'map' ? canonicalStateKey(state.drilledState || '') : '';
    sel.innerHTML = '<option value="">All States &amp; UTs</option>' +
      names.map((n) => {
        const selAttr = state.view === 'map'
          ? (curMapState && canonicalStateKey(n) === curMapState ? 'selected' : '')
          : (state.stateFilter === n ? 'selected' : '');
        return `<option value="${escapeHtml(n)}" ${selAttr}>${escapeHtml(n)}</option>`;
      }).join('');
  }

  function populateRegionFilter() {
    const sel = $('region-filter');
    if (!sel) return;
    const list = state.view === 'assembly'
      ? getAssemblyRegionDefs(state.assemblyState)
      : CONSTITUENCY_REGIONS;
    if (state.regionFilter && !list.some((r) => r.name === state.regionFilter)) {
      state.regionFilter = '';
    }
    sel.innerHTML = '<option value="">Region</option>' +
      list.map((r) => `<option value="${escapeHtml(r.name)}" ${state.regionFilter === r.name ? 'selected' : ''}>${escapeHtml(r.name)}</option>`).join('');
  }

  async function handleSearchInput() {
    const rawQuery = $('search-input').value;
    const q = normText(rawQuery);
    const box = $('search-results');
    $('search-clear').classList.toggle('hidden', !rawQuery);
    state.searchFocusIdx = -1;
    if (!q || q.length < 2) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }

    const allInds = await ensureAllGeoIndicatorsLoaded();
    if (normText($('search-input').value) !== q) return;

    const indHits = [];
    for (const ind of allInds) {
      if (
        normText(ind.name).includes(q) ||
        normText(ind.category_name || '').includes(q) ||
        normText(ind.subcategory || '').includes(q) ||
        normText(ind.unit || '').includes(q)
      ) {
        indHits.push({
          kind: 'indicator',
          ind,
          name: ind.name,
          sub: `${ind.category_name || 'Other'} · ${(SOURCES[ind.geo_type] && SOURCES[ind.geo_type].label) || ind.geo_type}`,
          tag: 'Indicator'
        });
        if (indHits.length >= 8) break;
      }
    }

    const geoGroups = [];
    const checkGeo = (mode, tag, limit) => {
      const fc = (mode === 'constituencies' && isPre2008ConstituenciesActive() && allData.constituencies_pre2008)
        ? allData.constituencies_pre2008
        : allData[mode];
      if (!fc || !fc.features) return;
      const groupHits = [];
      for (const f of fc.features) {
        const nm = featureName(mode, f);
        const parent = featureParentState(mode, f);
        if (normText(nm).includes(q) || (parent && normText(parent).includes(q))) {
          groupHits.push({
            kind: 'geo',
            mode,
            tag,
            feature: f,
            name: nm,
            sub: mode === 'states' ? 'India State / UT' : parent,
            parent
          });
          if (groupHits.length >= limit) break;
        }
      }
      if (groupHits.length) geoGroups.push({ label: tag === 'State' ? 'States & UTs' : tag === 'District' ? 'Districts' : 'Parliamentary Constituencies', items: groupHits });
    };

    checkGeo('states', 'State', 6);
    checkGeo('districts', 'District', 6);
    checkGeo('constituencies', 'Lok Sabha', 6);
    const acSearchFc = state.assemblyState
      ? allData.assemblyByState[canonicalStateKey(state.assemblyState)]
      : allData.assembly_india;
    if (acSearchFc && acSearchFc.features) {
      const acHits = [];
      for (const f of acSearchFc.features) {
        const nm = featureName('assembly', f);
        const parent = featureParentState('assembly', f);
        if (normText(nm).includes(q) || (parent && normText(parent).includes(q))) {
          acHits.push({
            kind: 'geo',
            mode: 'assembly',
            tag: 'Assembly',
            feature: f,
            name: nm,
            sub: `${parent} · AC #${(f.properties && f.properties.ac_no) || ''}`,
            parent
          });
          if (acHits.length >= 8) break;
        }
      }
      if (acHits.length) geoGroups.push({ label: state.assemblyState ? `${state.assemblyState} Assembly` : 'Assembly Constituencies', items: acHits });
    }

    const flatHits = [];
    let html = '';

    if (indHits.length) {
      html += '<div class="search-group-hdr">Indicators</div>';
      indHits.forEach((h) => {
        const idx = flatHits.length;
        flatHits.push(h);
        html += `
          <button type="button" class="search-item" data-hit-idx="${idx}">
            <span class="search-item-main">
              <span class="search-item-name">${escapeHtml(h.name)}</span>
              <span class="search-item-sub">${escapeHtml(h.sub)}</span>
            </span>
            <span class="search-item-tag">${escapeHtml(h.tag)}</span>
          </button>`;
      });
    }

    geoGroups.forEach((grp) => {
      html += `<div class="search-group-hdr">${escapeHtml(grp.label)}</div>`;
      grp.items.forEach((h) => {
        const idx = flatHits.length;
        flatHits.push(h);
        html += `
          <button type="button" class="search-item" data-hit-idx="${idx}">
            <span class="search-item-main">
              <span class="search-item-name">${escapeHtml(h.name)}</span>
              <span class="search-item-sub">${escapeHtml(h.sub)}</span>
            </span>
            <span class="search-item-tag">${escapeHtml(h.tag)}</span>
          </button>`;
      });
    });

    if (!flatHits.length) {
      box.innerHTML = '<div style="padding:10px;color:var(--text-3);font-size:12px;">No matching indicators, states, districts, or constituencies.</div>';
      box.classList.remove('hidden');
      return;
    }

    box.innerHTML = html;
    box.classList.remove('hidden');

    const activateSearchHit = async (hit) => {
      if (!hit) return;
      stopTimelinePlayback();
      box.classList.add('hidden');
      $('search-input').value = hit.name;
      if (hit.kind === 'indicator') {
        const ind = hit.ind;
        state.categoryByMode[ind.geo_type] = 'all';
        state.activeMetricByMode[ind.geo_type] = String(ind.id);
        state.latestPrefByMode[ind.geo_type] = true;
        if (ind.latest_period) state.activePeriodByMode[ind.geo_type] = ind.latest_period;
        persistActiveMetrics();
        if (ind.geo_type === 'constituencies') {
          await switchView('constituencies');
        } else if (ind.geo_type === 'assembly') {
          await switchView('assembly');
        } else if (ind.geo_type === 'districts') {
          await switchView('districts');
        } else {
          state.drilledState = null;
          await switchView('map');
        }
        return;
      }

      if (hit.mode === 'states') {
        await switchView('map');
        handleFeatureClick('states', hit.feature);
      } else if (hit.mode === 'districts') {
        state.stateFilter = '';
        await switchView('districts');
        state.pinnedSelection = { mode: 'districts', feature: hit.feature, label: hit.name, parentState: hit.parent };
        state.detailsOpen = true;
        renderActiveMapLayer(true);
      } else if (hit.mode === 'assembly') {
        if (canonicalStateKey(hit.parent) !== canonicalStateKey(state.assemblyState)) {
          await selectAssemblyState(hit.parent);
        }
        await switchView('assembly');
        state.pinnedSelection = { mode: 'assembly', feature: hit.feature, label: hit.name, parentState: hit.parent };
        state.detailsOpen = true;
        renderActiveMapLayer(false);
      } else {
        state.regionFilter = '';
        state.stateFilter = '';
        populateRegionFilter();
        populateStateFilter();
        await switchView('constituencies');
        state.pinnedSelection = { mode: 'constituencies', feature: hit.feature, label: hit.name, parentState: hit.parent };
        state.detailsOpen = true;
        renderActiveMapLayer(true);
      }
    };

    box._flatHits = flatHits;
    box._activateSearchHit = activateSearchHit;

    box.querySelectorAll('.search-item').forEach((el) => {
      el.addEventListener('click', () => activateSearchHit(flatHits[Number(el.dataset.hitIdx)]));
    });
  }

  // ---------- Color Drawer ----------
  async function openColorDrawer(datasetOrId) {
    const mode = currentGeoMode();
    let ds = null;
    if (datasetOrId && typeof datasetOrId === 'object') {
      const geo = datasetOrId.geo_type || datasetOrId.mode;
      await ensureModeIndicatorsLoaded(geo);
      ds = (state.indicatorsByMode[geo] || []).find((d) => d.numericId === (datasetOrId.id || datasetOrId.numericId));
    } else if (datasetOrId) {
      ds = datasetsForMode(mode).find((d) => d.id === String(datasetOrId));
    } else {
      ds = activeDatasetForMode(mode);
    }
    if (!ds) return;
    await ensureActiveValuesLoaded(ds);
    state.colorDrawerDatasetId = ds;
    $('color-drawer-sub').textContent = `${ds.name} (${SOURCES[ds.mode].label})`;

    const grid = $('scheme-grid');
    grid.innerHTML = Object.entries(COLOR_SCHEMES).map(([key, sc]) => `
      <button type="button" class="scheme-card ${ds.scheme === key ? 'active' : ''}" data-scheme="${key}">
        <div class="scheme-bar" style="background:linear-gradient(to right, ${sc.stops.join(',')})"></div>
        <span class="scheme-name">${escapeHtml(sc.name)}</span>
      </button>`).join('');

    renderStopEditor(ds);
    $('color-drawer-backdrop').classList.remove('hidden');
  }

  function renderStopEditor(ds) {
    const editor = $('stop-editor');
    if (ds.valueType === 'categorical') {
      const features = (allData[ds.mode] && allData[ds.mode].features) || [];
      const viewCtx = computeViewData(ds, features, ds.mode);
      const catList = viewCtx && viewCtx.categories ? viewCtx.categories : [];
      const sources = (viewCtx && viewCtx.categorySources) || {};
      const clashes = (viewCtx && viewCtx.categoryClashes) || {};
      const clashKeys = Object.keys(clashes);

      const toolbarHtml = `
        <div class="stop-toolbar">
          <label class="stop-global-toggle">
            <input type="checkbox" id="stop-remember-global" ${state.rememberGlobalCategoryColors ? 'checked' : ''} />
            <span>Remember label colours across indicators</span>
          </label>
        </div>
        ${clashKeys.length ? `
          <div class="stop-clash-banner">
            <span>${clashKeys.length} colour clash${clashKeys.length === 1 ? '' : 'es'} detected</span>
            <button type="button" class="btn btn-sm btn-ghost" id="stop-autofix-clashes">Auto-fix</button>
          </div>` : ''}`;

      const rowsHtml = catList.map((c) => {
        const col = viewCtx.categoryColors[c.label] || '#64748b';
        const src = sources[c.label] || 'auto';
        const clash = clashes[c.label];
        const srcLabel = src === 'party' ? 'Party list' : (src === 'custom' ? 'Custom' : (src === 'saved' ? 'Saved' : 'Auto'));
        const canResetOne = src === 'custom' || src === 'saved';
        return `
          <div class="stop-row ${clash ? 'is-clash' : ''}">
            <div class="stop-row-info">
              <span class="stop-row-title" title="${escapeHtml(c.label)}">${escapeHtml(c.label)} (${c.count})</span>
              <div class="stop-row-meta">
                <span class="stop-src-badge is-${src}">${srcLabel}</span>
                ${clash ? `<span class="stop-clash-tag">Clashes with ${escapeHtml(clash.target)}</span>` : ''}
              </div>
            </div>
            <div class="stop-row-actions">
              ${canResetOne ? `<button type="button" class="stop-reset-one" data-reset-cat="${escapeHtml(c.label)}" title="Revert to default colour">&#8634;</button>` : ''}
              <input type="color" value="${escapeHtml(col)}" data-cat="${escapeHtml(c.label)}" data-prev-color="${escapeHtml(col)}" data-prev-src="${escapeHtml(src)}" />
            </div>
          </div>`;
      }).join('');
      editor.innerHTML = toolbarHtml + rowsHtml;
    } else {
      const stops = getSchemeStops(ds, effectiveViewMode(ds));
      editor.innerHTML = stops.map((hex, i) => `
        <div class="stop-row">
          <span>Color Stop ${i + 1}</span>
          <input type="color" value="${escapeHtml(hex)}" data-stop-idx="${i}" />
        </div>`).join('');
    }
  }

  async function saveIndicatorColors(ds) {
    try {
      await fetch(`/api/indicators/${ds.numericId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          color_scheme: ds.scheme,
          custom_stops: ds.customStops || null,
          category_colors: ds.categoryColors || null
        })
      });
    } catch {
      // keep responsive
    }
  }

  // ---------- View Switching ----------
  async function switchView(nextView) {
    stopTimelinePlayback();
    closeToolbarPopovers();
    if (state.exploreOpen) closeExploreView(false);
    state.view = nextView;
    document.querySelectorAll('.view-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === nextView);
    });

    const isDb = nextView === 'database';
    $('map-workspace').classList.toggle('hidden', isDb);
    $('map-controls-bar').classList.toggle('hidden', isDb);
    $('map-search-wrap').classList.toggle('hidden', isDb);
    $('export-png').classList.toggle('hidden', isDb);
    $('database-view').classList.toggle('hidden', !isDb);

    if (isDb) {
      state._hitIndex = null;
      clearHoverHighlight();
      clearSelectedOutline();
      clearPhysicalLayerArtifacts();
      hideHoverCard(true);
      syncDetailsButtonState();
      if (window.AtlasDbUI) window.AtlasDbUI.refresh();
      return;
    }

    if (nextView === 'geo') {
      state.pinnedSelection = null;
      state.pinnedPhysical = null;
      state.hoverPreview = null;
      state.drilledState = null;
      state.stateFilter = '';
      state.regionFilter = '';
      state.detailsOpen = false;
    }

    if (nextView === 'constituencies' || nextView === 'assembly' || nextView === 'districts' || nextView === 'map') {
      clearPhysicalLayerArtifacts();
      state.pinnedPhysical = null;
      state.pinnedSelection = null;
      state.hoverPreview = null;
      state.regionFilter = '';
      if (nextView === 'map' || nextView === 'districts' || nextView === 'constituencies') {
        state.stateFilter = '';
      } else if (nextView === 'assembly') {
        state.stateFilter = state.assemblyState || '';
        if (!state.assemblyState) state.detailsOpen = true;
      }
      populateRegionFilter();
      populateStateFilter();
    }

    syncDetailsButtonState();
    setTimeout(() => map && map.invalidateSize(), 20);
    await loadAndRenderCurrentView(true);
  }

  // ---------- Geographic Coordinate Grid & PNG Export ----------
  function gridColumnLabel(colIdx) {
    if (colIdx >= 0 && colIdx < 26) return String.fromCharCode(65 + colIdx);
    if (colIdx >= 26) return `A${String.fromCharCode(65 + ((colIdx - 26) % 26))}`;
    return `W${Math.abs(colIdx)}`;
  }

  function gridCellCode(lat, lng) {
    const colIdx = Math.floor((lng - 66) / 2);
    const rowIdx = Math.floor((38 - lat) / 2) + 1;
    const rowLabel = rowIdx >= 1 ? String(rowIdx) : `N${1 - rowIdx}`;
    return `${gridColumnLabel(colIdx)}${rowLabel}`;
  }

  function formatCoordLabel(val, isLat) {
    const hemi = isLat ? (val >= 0 ? 'N' : 'S') : (val >= 0 ? 'E' : 'W');
    const abs = Math.abs(val);
    const txt = Number.isInteger(abs) ? String(abs) : String(Number(abs.toFixed(1)));
    return `${txt}°${hemi}`;
  }

  function updateGridCursorReadout(latlng) {
    const pill = $('grid-coord-pill');
    if (!pill) return;
    if (!getMapAppearance().showGrid || state.view === 'database') {
      pill.classList.add('hidden');
      return;
    }
    pill.classList.remove('hidden');
    const target = latlng || (map ? map.getCenter() : null);
    if (!target) return;
    const lat = Number(target.lat);
    const lng = Number(target.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const latTxt = `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}`;
    const lngTxt = `${Math.abs(lng).toFixed(2)}° ${lng >= 0 ? 'E' : 'W'}`;
    const cell = gridCellCode(lat, lng);
    const prefix = latlng ? '' : 'Center ';
    pill.innerHTML = `${prefix}${latTxt}, ${lngTxt}<span class="grid-pill-sep">·</span><span class="grid-pill-cell">Grid ${escapeHtml(cell)}</span>`;
  }

  const LeafletGeoGridLayer = L.Layer.extend({
    onAdd(targetMap) {
      this._map = targetMap;
      const pane = targetMap.getPane('gridPane') || targetMap.getPane('overlayPane');
      if (!this._svg) {
        this._svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        this._svg.setAttribute('class', 'leaflet-zoom-animated geo-grid-svg');
        this._svg.style.position = 'absolute';
        this._svg.style.left = '0';
        this._svg.style.top = '0';
        this._svg.style.pointerEvents = 'none';
      }
      pane.appendChild(this._svg);
      this._reset();
    },

    onRemove() {
      if (this._svg && this._svg.parentNode) {
        this._svg.parentNode.removeChild(this._svg);
      }
    },

    getEvents() {
      return {
        viewreset: this._reset,
        zoomend: this._reset,
        moveend: this._reset,
        zoomanim: this._animateZoom,
        zoom: this._onZoom
      };
    },

    _onZoom() {
      if (this._map && !this._map._animatingZoom) {
        this._reset();
      }
    },

    _ensureCoversViewport() {
      if (!this._map || !this._bounds) return false;
      const cur = this._map.getBounds();
      return Boolean(cur && this._bounds.contains(cur));
    },

    _animateZoom(ev) {
      if (!this._svg || !this._bounds || !this._map) return;
      const scale = this._map.getZoomScale(ev.zoom);
      const offset = this._map._latLngBoundsToNewLayerBounds(this._bounds, ev.zoom, ev.center).min;
      L.DomUtil.setTransform(this._svg, offset, scale);
    },

    _reset() {
      if (!this._map || !this._svg || !getMapAppearance().showGrid) return;
      const rawBounds = this._map.getBounds();
      if (!rawBounds || !rawBounds.isValid()) return;
      const padded = rawBounds.pad(0.65);
      const southBound = Math.max(-85, padded.getSouth());
      const northBound = Math.min(85, padded.getNorth());
      const westBound = Math.max(-180, padded.getWest());
      const eastBound = Math.min(180, padded.getEast());
      this._bounds = L.latLngBounds([southBound, westBound], [northBound, eastBound]);

      const nw = this._map.latLngToLayerPoint(this._bounds.getNorthWest());
      const se = this._map.latLngToLayerPoint(this._bounds.getSouthEast());
      const w = Math.max(1, se.x - nw.x);
      const h = Math.max(1, se.y - nw.y);

      L.DomUtil.setPosition(this._svg, nw);
      this._svg.setAttribute('width', String(w));
      this._svg.setAttribute('height', String(h));
      this._svg.setAttribute('viewBox', `0 0 ${w.toFixed(1)} ${h.toFixed(1)}`);

      const z = this._map.getZoom();
      const majorStep = 2;
      const step = z >= 8.2 ? 0.5 : (z >= 6.2 ? 1 : 2);
      const refLat = rawBounds.getCenter().lat;
      const refLng = rawBounds.getCenter().lng;

      let south = Math.max(-85, Math.floor(southBound / majorStep) * majorStep);
      let north = Math.min(85, Math.ceil(northBound / majorStep) * majorStep);
      let west = Math.max(-180, Math.floor(westBound / majorStep) * majorStep);
      let east = Math.min(180, Math.ceil(eastBound / majorStep) * majorStep);

      if ((north - south) / step > 140 || (east - west) / step > 140) {
        south = Math.max(south, 0);
        north = Math.min(north, 44);
        west = Math.max(west, 58);
        east = Math.min(east, 108);
      }

      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      const majorStroke = isLight ? 'rgba(15, 23, 42, 0.22)' : 'rgba(148, 179, 210, 0.24)';
      const minor1Stroke = isLight ? 'rgba(15, 23, 42, 0.11)' : 'rgba(148, 179, 210, 0.12)';
      const minorHalfStroke = isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(148, 179, 210, 0.07)';

      let linesHtml = '';
      for (let lat = south; lat <= north + 1e-6; lat = Number((lat + step).toFixed(4))) {
        const py = this._map.latLngToLayerPoint([lat, refLng]).y - nw.y;
        if (py < -2 || py > h + 2) continue;
        const isMajor = Math.abs((lat / 2) - Math.round(lat / 2)) < 1e-4;
        const isOneDeg = !isMajor && Math.abs(lat - Math.round(lat)) < 1e-4;
        const stroke = isMajor ? majorStroke : (isOneDeg ? minor1Stroke : minorHalfStroke);
        const dash = isMajor ? '' : (isOneDeg ? ' stroke-dasharray="4 4"' : ' stroke-dasharray="2 4"');
        linesHtml += `<line x1="0" y1="${py.toFixed(1)}" x2="${w.toFixed(1)}" y2="${py.toFixed(1)}" stroke="${stroke}" stroke-width="${isMajor ? 1 : 0.8}"${dash}/>`;
      }

      for (let lng = west; lng <= east + 1e-6; lng = Number((lng + step).toFixed(4))) {
        const px = this._map.latLngToLayerPoint([refLat, lng]).x - nw.x;
        if (px < -2 || px > w + 2) continue;
        const isMajor = Math.abs((lng / 2) - Math.round(lng / 2)) < 1e-4;
        const isOneDeg = !isMajor && Math.abs(lng - Math.round(lng)) < 1e-4;
        const stroke = isMajor ? majorStroke : (isOneDeg ? minor1Stroke : minorHalfStroke);
        const dash = isMajor ? '' : (isOneDeg ? ' stroke-dasharray="4 4"' : ' stroke-dasharray="2 4"');
        linesHtml += `<line x1="${px.toFixed(1)}" y1="0" x2="${px.toFixed(1)}" y2="${h.toFixed(1)}" stroke="${stroke}" stroke-width="${isMajor ? 1 : 0.8}"${dash}/>`;
      }

      // Label fixed 2°×2° India reference cells (A1..P16) locked inside map coordinate space
      let cellHtml = '';
      for (let c = 66; c <= 96; c += 2) {
        const x1 = this._map.latLngToLayerPoint([refLat, c]).x - nw.x;
        const x2 = this._map.latLngToLayerPoint([refLat, c + 2]).x - nw.x;
        const cw = x2 - x1;
        if (cw < 15 || x2 < 0 || x1 > w) continue;
        const ultraCompact = cw < 24;
        const compact = cw < 40;
        for (let r = 6; r <= 36; r += 2) {
          const yTop = this._map.latLngToLayerPoint([r + 2, refLng]).y - nw.y;
          const yBot = this._map.latLngToLayerPoint([r, refLng]).y - nw.y;
          const ch = yBot - yTop;
          if (ch < 13 || yBot < 0 || yTop > h) continue;
          const lx = x1 + (ultraCompact ? 2 : (compact ? 3 : 5));
          const ly = yTop + (ultraCompact ? 8.5 : (compact ? 10 : 13));
          const cls = ultraCompact ? 'grid-cell-lbl is-micro' : (compact ? 'grid-cell-lbl is-compact' : 'grid-cell-lbl');
          cellHtml += `<text class="${cls}" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}">${escapeHtml(gridCellCode(r + 1, c + 1))}</text>`;
        }
      }

      this._svg.innerHTML = `${linesHtml}${cellHtml}`;
    }
  });

  function clearGridOverlay() {
    if (geoGridLayer && map && map.hasLayer(geoGridLayer)) {
      map.removeLayer(geoGridLayer);
    }
    const ov = $('grid-overlay');
    if (ov) {
      ov.style.opacity = '';
      ov.innerHTML = '';
      ov.classList.add('hidden');
    }
    if ($('grid-coord-pill')) $('grid-coord-pill').classList.add('hidden');
  }

  function renderGridAxisOverlay() {
    const overlay = $('grid-overlay');
    if (!overlay || !getMapAppearance().showGrid || !map) return;
    const rect = overlay.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    if (w <= 0 || h <= 0) return;

    const bounds = map.getBounds();
    const refLng = bounds.getCenter().lng;
    const refLat = bounds.getCenter().lat;
    const pxPer2Deg = Math.abs(
      map.latLngToContainerPoint([refLat, refLng + 2]).x -
      map.latLngToContainerPoint([refLat, refLng]).x
    );
    const labelStep = pxPer2Deg >= 52 ? 2 : (pxPer2Deg >= 26 ? 4 : (pxPer2Deg >= 16 ? 6 : 10));

    let south = Math.max(-84, Math.floor(bounds.getSouth() / 2) * 2 - 2);
    let north = Math.min(84, Math.ceil(bounds.getNorth() / 2) * 2 + 2);
    let west = Math.max(-180, Math.floor(bounds.getWest() / 2) * 2 - 2);
    let east = Math.min(180, Math.ceil(bounds.getEast() / 2) * 2 + 2);

    const legendEl = $('map-legend');
    let legendRight = 0;
    let legendTop = h;
    if (legendEl && !legendEl.classList.contains('hidden')) {
      const lr = legendEl.getBoundingClientRect();
      if (lr.width > 0 && lr.height > 0) {
        legendRight = (lr.right - rect.left) + 10;
        legendTop = (lr.top - rect.top) - 10;
      }
    }

    const timelineEl = $('timeline-bar');
    let tlLeft = w + 1;
    let tlRight = -1;
    let tlTop = h;
    if (timelineEl && !timelineEl.classList.contains('hidden')) {
      const tr = timelineEl.getBoundingClientRect();
      if (tr.width > 0 && tr.height > 0) {
        tlLeft = (tr.left - rect.left) - 10;
        tlRight = (tr.right - rect.left) + 10;
        tlTop = (tr.top - rect.top) - 6;
      }
    }

    let rightEdgeClear = w - 260;
    const creditsBtn = $('open-credits');
    if (creditsBtn) {
      const cr = creditsBtn.getBoundingClientRect();
      if (cr.width > 0) rightEdgeClear = Math.min(rightEdgeClear, (cr.left - rect.left) - 12);
    }

    let axisHtml = '';
    for (let lat = south; lat <= north + 1e-6; lat += 2) {
      if (Math.abs(Math.round(lat / labelStep) * labelStep - lat) > 1e-4) continue;
      const py = map.latLngToContainerPoint([lat, refLng]).y;
      if (py < 24 || py > h - 24) continue;
      if (legendRight > 0 && py >= legendTop) continue;
      axisHtml += `<text class="grid-axis-lbl" x="8" y="${(py - 4).toFixed(1)}">${escapeHtml(formatCoordLabel(lat, true))}</text>`;
    }

    for (let lng = west; lng <= east + 1e-6; lng += 2) {
      if (Math.abs(Math.round(lng / labelStep) * labelStep - lng) > 1e-4) continue;
      const px = map.latLngToContainerPoint([refLat, lng]).x;
      if (px < 40 || px > rightEdgeClear - 24) continue;
      if (legendRight > 0 && px <= legendRight) continue;
      if (h - 20 >= tlTop && px >= tlLeft - 24 && px <= tlRight) continue;
      axisHtml += `<text class="grid-axis-lbl" x="${(px + 4).toFixed(1)}" y="${(h - 8).toFixed(1)}">${escapeHtml(formatCoordLabel(lng, false))}</text>`;
    }

    overlay.innerHTML = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">${axisHtml}</svg>`;
  }

  function renderGridOverlay() {
    if (!getMapAppearance().showGrid || !map) {
      clearGridOverlay();
      return;
    }
    if (!geoGridLayer) {
      geoGridLayer = new LeafletGeoGridLayer();
    }
    if (!map.hasLayer(geoGridLayer)) {
      geoGridLayer.addTo(map);
    } else {
      geoGridLayer._reset();
    }
    const ov = $('grid-overlay');
    if (ov) {
      ov.classList.remove('hidden');
      ov.style.opacity = '';
    }
    renderGridAxisOverlay();
    updateGridCursorReadout(null);
  }

  function exportMapPng() {
    const canvas = document.querySelector('#map canvas');
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    const suffix = state.drilledState ? state.drilledState.toLowerCase().replace(/\s+/g, '-') : state.view;
    a.download = `india-atlas-${suffix}.png`;
    a.click();
  }

  // ---------- Poster Cards (I3–N4 & J12–L14) + A1–P15 Instagram PNG Export ----------
  function isPosterEligibleView() {
    const mode = currentGeoMode();
    return state.view !== 'database' && (mode === 'states' || mode === 'districts');
  }

  function buildPosterIndicatorData(activeDs, viewCtx) {
    if (!activeDs || !viewCtx) return null;
    const v = viewCtx.view;
    const cleanName = indDisplayName(activeDs);
    const p = activeDs.year || '';
    const dupP = !p || p === 'Static' || cleanName.toLowerCase().includes(p.toLowerCase());
    let title = cleanName;
    if (v === 'abs_change' || v === 'pct_change') {
      const cmp = viewCtx.compare;
      const suffix = v === 'pct_change' ? '% Change' : 'Change';
      title = `${cleanName} ${suffix}${cmp ? ` (${cmp.from}–${cmp.to})` : ''}`;
    } else if (v === 'rank') {
      title = `${cleanName} Rank${dupP ? '' : ` (${p})`}`;
    } else {
      title = dupP ? cleanName : `${cleanName} (${p})`;
    }
    const autoTitle = title;
    const customInd = cleanStr(state.posterCustomIndTitle);
    if (customInd) title = customInd;

    if (viewCtx.type === 'categorical') {
      return {
        type: 'categorical',
        autoTitle,
        title,
        categories: (viewCtx.categories || []).slice(0, 6).map((c) => ({
          label: c.label,
          color: (viewCtx.categoryColors && viewCtx.categoryColors[c.label]) || '#14b8a6'
        }))
      };
    }

    const stops = getSchemeStops(activeDs, v);
    if (viewCtx.type === 'rank') {
      const maxR = Math.max(1, viewCtx.maxRank || 1);
      const revStops = stops.slice().reverse();
      return {
        type: 'rank',
        autoTitle,
        title,
        stops: revStops,
        minLabel: `#${maxR}`,
        maxLabel: '#1',
        unitNote: 'Low → High'
      };
    }

    const sMin = viewCtx.scaleMin != null ? viewCtx.scaleMin : viewCtx.min;
    const sMax = viewCtx.scaleMax != null ? viewCtx.scaleMax : viewCtx.max;
    const minLabel = formatDatasetValue(sMin, activeDs, true, v);
    const maxLabel = formatDatasetValue(sMax, activeDs, true, v);
    const unitNote = viewCtx.type === 'diverging'
      ? (v === 'pct_change' ? '% change' : (activeDs.unit === '%' ? 'pp diff' : (activeDs.unit || 'Diff')))
      : (activeDs.unit || '');
    return {
      type: 'ramp',
      autoTitle,
      title,
      stops,
      minLabel,
      maxLabel,
      unitNote
    };
  }

  function buildPosterHeroData(activeDs, viewCtx, mode, features) {
    if (!activeDs || !viewCtx) return null;
    const v = viewCtx.view;
    const dispView = v === 'rank' ? 'value' : v;
    const rows = [];
    (features || []).forEach((f) => {
      const rec = resolvedFeatureData(viewCtx, mode, f);
      if (!rec || rec.value == null || rec.value === '') return;
      const valNum = v === 'rank' ? Number(rec.rawValue) : Number(rec.value);
      if (!Number.isFinite(valNum)) return;
      rows.push({
        name: featureName(mode, f),
        state: mode === 'districts' ? featureParentState(mode, f) : '',
        val: valNum
      });
    });
    rows.sort((a, b) => a.val - b.val);

    const nums = rows.map((r) => r.val);
    const hasRows = nums.length > 0;
    const sumVal = hasRows ? nums.reduce((s, x) => s + x, 0) : null;
    const avgVal = hasRows ? (sumVal / nums.length) : null;
    const medVal = hasRows ? sortedQuantile(nums, 0.5) : null;
    const lowRow = hasRows ? rows[0] : null;
    const highRow = hasRows ? rows[rows.length - 1] : null;

    const pMeta = activeDs.activePeriodMeta;
    const natVal = (v === 'value' && mode === 'states' && pMeta && pMeta.national_value != null && Number.isFinite(Number(pMeta.national_value)))
      ? Number(pMeta.national_value)
      : null;

    const scopeStateName = (mode === 'districts' || mode === 'states') ? (state.drilledState || state.stateFilter || '') : '';
    const stMetric = (mode === 'districts' && scopeStateName)
      ? findMatchedStateMetricForDistrictOverview(activeDs, scopeStateName, viewCtx)
      : null;
    const stateFigVal = (v === 'value' && stMetric && !stMetric.loading && stMetric.rawVal != null && Number.isFinite(Number(stMetric.rawVal)))
      ? Number(stMetric.rawVal)
      : null;
    const hasRefFig = natVal != null || stateFigVal != null;

    const scopeLabel = (mode === 'districts' && scopeStateName)
      ? scopeStateName
      : 'India';
    const regionWord = mode === 'states' ? 'states/UTs' : 'districts';
    const covSub = `${viewCtx.matched}/${viewCtx.total} ${regionWord}`;

    let reqMode = state.posterHeroMetric || 'auto';
    if (reqMode === 'national' && !hasRefFig) reqMode = 'auto';
    if (reqMode === 'auto') {
      if (natVal != null) reqMode = 'national';
      else if (v === 'value' && isSummableIndicator(activeDs)) reqMode = 'total';
      else reqMode = mode === 'districts' ? 'median' : 'average';
    }

    let autoLabel = '';
    let autoValue = '—';
    let autoSub = covSub;

    if (reqMode === 'national' && hasRefFig) {
      if (natVal != null) {
        autoLabel = 'National Figure';
        autoValue = formatDatasetValue(natVal, activeDs, true, 'value');
        autoSub = covSub;
      } else {
        autoLabel = `${stMetric.stateName} (State)`;
        autoValue = stMetric.displayVal;
        autoSub = `${stMetric.usedPeriod || 'Latest'} · ${covSub}`;
      }
    } else if (reqMode === 'total') {
      autoLabel = scopeLabel === 'India' ? 'India Total' : `${scopeLabel} Total`;
      autoValue = sumVal != null ? formatDatasetValue(sumVal, activeDs, true, dispView) : '—';
      autoSub = covSub;
    } else if (reqMode === 'average') {
      autoLabel = mode === 'states' ? 'State Average' : 'District Average';
      autoValue = avgVal != null ? formatDatasetValue(avgVal, activeDs, true, dispView) : '—';
      autoSub = covSub;
    } else if (reqMode === 'median') {
      autoLabel = mode === 'states' ? 'State Median' : 'District Median';
      autoValue = medVal != null ? formatDatasetValue(medVal, activeDs, true, dispView) : '—';
      autoSub = covSub;
    } else if (reqMode === 'highest') {
      autoLabel = mode === 'states' ? 'Highest State' : 'Highest District';
      autoValue = highRow ? formatDatasetValue(highRow.val, activeDs, true, dispView) : '—';
      autoSub = highRow ? (highRow.state && !state.drilledState && !state.stateFilter ? `${highRow.name}, ${highRow.state}` : highRow.name) : covSub;
    } else if (reqMode === 'lowest') {
      autoLabel = mode === 'states' ? 'Lowest State' : 'Lowest District';
      autoValue = lowRow ? formatDatasetValue(lowRow.val, activeDs, true, dispView) : '—';
      autoSub = lowRow ? (lowRow.state && !state.drilledState && !state.stateFilter ? `${lowRow.name}, ${lowRow.state}` : lowRow.name) : covSub;
    } else if (reqMode === 'custom') {
      autoLabel = 'Highlight';
      autoValue = cleanStr(state.posterCustomValue) || (avgVal != null ? formatDatasetValue(avgVal, activeDs, true, dispView) : '—');
      autoSub = covSub;
    }

    const customLbl = cleanStr(state.posterCustomLabel);
    const customVal = cleanStr(state.posterCustomValue);
    const customSub = cleanStr(state.posterCustomSubtitle);
    return {
      resolvedMode: reqMode,
      hasNational: hasRefFig,
      hasStateRef: stateFigVal != null,
      autoValue,
      label: customLbl || autoLabel,
      value: customVal || autoValue,
      subtitle: customSub || autoSub
    };
  }

  function buildPosterSourceData(activeDs) {
    if (!activeDs) return '';
    const customSrc = cleanStr(state.posterCustomSource);
    if (customSrc) return customSrc;
    const pMeta = activeDs.activePeriodMeta;
    const rawSrc = cleanStr((pMeta && pMeta.source) || activeDs.defaultSource || '');
    if (!rawSrc) return 'Source: India Atlas Database';
    return /^source\s*:/i.test(rawSrc) ? rawSrc : `Source: ${rawSrc}`;
  }

  function getPosterScopeKey(modeArg = currentGeoMode()) {
    if (modeArg === 'districts' && (state.drilledState || state.stateFilter)) {
      return `dist::${canonicalStateKey(state.drilledState || state.stateFilter)}`;
    }
    if (modeArg === 'states' && state.stateFilter) {
      return `state::${canonicalStateKey(state.stateFilter)}`;
    }
    return '__india__';
  }

  function computePosterGeoFrame(modeArg, featuresArg) {
    const scopeKey = getPosterScopeKey(modeArg);
    if (scopeKey === '__india__' || !Array.isArray(featuresArg) || !featuresArg.length) {
      return { west: 66, east: 98, north: 38, south: 8, isIndia: true };
    }
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    featuresArg.forEach((f) => {
      const geom = f && f.geometry;
      if (!geom || !geom.coordinates) return;
      const polys = geom.type === 'Polygon' ? [geom.coordinates] : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
      for (let p = 0; p < polys.length; p++) {
        const rings = polys[p];
        for (let r = 0; r < rings.length; r++) {
          const ring = rings[r];
          for (let i = 0; i < ring.length; i++) {
            const lng = ring[i][0];
            const lat = ring[i][1];
            if (lng < minLng) minLng = lng;
            if (lng > maxLng) maxLng = lng;
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
          }
        }
      }
    });
    if (!Number.isFinite(minLng)) {
      return { west: 66, east: 98, north: 38, south: 8, isIndia: true };
    }
    const rawSpanW = Math.max(0.4, maxLng - minLng);
    const rawSpanH = Math.max(0.4, maxLat - minLat);
    let west = minLng - rawSpanW * 0.16;
    let east = maxLng + rawSpanW * 0.34;
    let south = minLat - rawSpanH * 0.18;
    let north = maxLat + rawSpanH * 0.20;

    const mercY = (lat) => {
      const c = Math.max(-85, Math.min(85, lat));
      return Math.log(Math.tan(Math.PI / 4 + (c * Math.PI) / 360));
    };
    const lonRad = ((east - west) * Math.PI) / 180;
    const mNorth = mercY(north);
    const mSouth = mercY(south);
    const mSpanY = mNorth - mSouth;
    const aspect = mSpanY / Math.max(1e-6, lonRad);
    if (aspect > 1.18) {
      const targetLonDeg = ((mSpanY / 1.15) * 180) / Math.PI;
      const extra = targetLonDeg - (east - west);
      west -= extra * 0.35;
      east += extra * 0.65;
    } else if (aspect < 0.82) {
      const targetMY = lonRad * 0.85;
      const extraM = targetMY - mSpanY;
      const newMN = mNorth + extraM * 0.5;
      const newMS = mSouth - extraM * 0.5;
      north = (2 * Math.atan(Math.exp(newMN)) - Math.PI / 2) * (180 / Math.PI);
      south = (2 * Math.atan(Math.exp(newMS)) - Math.PI / 2) * (180 / Math.PI);
    }
    return { west, east, north, south, isIndia: false };
  }

  function getDefaultPosterBoundsForFrame(frame) {
    if (!frame || frame.isIndia) {
      return {
        indicator: { west: 82, east: 94, north: 34, south: 30 },
        hero: { west: 84, east: 90, north: 16, south: 10 },
        source: { west: 66, east: 76, north: 10, south: 8 }
      };
    }
    const stageEl = $('map-stage');
    if (map && stageEl) {
      const sr = stageEl.getBoundingClientRect();
      if (sr.width > 360 && sr.height > 260) {
        const pxBox = (x1, y1, x2, y2) => {
          const nw = map.containerPointToLatLng([x1, y1]);
          const se = map.containerPointToLatLng([x2, y2]);
          return { west: nw.lng, east: se.lng, north: nw.lat, south: se.lat };
        };
        const legEl = $('map-legend');
        const legR = (legEl && !legEl.classList.contains('hidden')) ? legEl.getBoundingClientRect() : null;
        const srcBottomY = (legR && legR.height > 0)
          ? Math.max(150, (legR.top - sr.top) - 12)
          : Math.max(150, sr.height - 102);
        return {
          indicator: pxBox(sr.width - 356, 18, sr.width - 24, 112),
          hero: pxBox(sr.width - 266, Math.max(150, sr.height - 222), sr.width - 24, Math.max(240, sr.height - 96)),
          source: pxBox(24, Math.max(115, srcBottomY - 34), 336, srcBottomY)
        };
      }
    }
    const w = frame.east - frame.west;
    const h = frame.north - frame.south;
    return {
      indicator: {
        west: frame.west + w * 0.55,
        east: frame.west + w * 0.96,
        north: frame.north - h * 0.10,
        south: frame.north - h * 0.25
      },
      hero: {
        west: frame.west + w * 0.62,
        east: frame.west + w * 0.96,
        north: frame.south + h * 0.25,
        south: frame.south + h * 0.08
      },
      source: {
        west: frame.west + w * 0.04,
        east: frame.west + w * 0.44,
        north: frame.south + h * 0.14,
        south: frame.south + h * 0.08
      }
    };
  }

  function getActivePosterBounds(modeArg, featuresArg) {
    const scopeKey = getPosterScopeKey(modeArg);
    if (scopeKey === '__india__') {
      if (!state.posterBounds) resetPosterBounds();
      return state.posterBounds;
    }
    if (!state.posterBoundsByScope) state.posterBoundsByScope = {};
    if (!state.posterBoundsByScope[scopeKey]) {
      const ctx = getVisibleMapContext();
      const feats = featuresArg || ctx.features;
      const frame = computePosterGeoFrame(modeArg || ctx.mode, feats);
      state.posterBoundsByScope[scopeKey] = getDefaultPosterBoundsForFrame(frame);
    }
    return state.posterBoundsByScope[scopeKey];
  }

  function resetPosterBounds() {
    const ctx = getVisibleMapContext();
    const scopeKey = getPosterScopeKey(ctx.mode);
    if (scopeKey === '__india__') {
      state.posterBounds = {
        indicator: { west: 82, east: 94, north: 34, south: 30 },
        hero: { west: 84, east: 90, north: 16, south: 10 },
        source: { west: 66, east: 76, north: 10, south: 8 }
      };
      return;
    }
    if (!state.posterBoundsByScope) state.posterBoundsByScope = {};
    const frame = computePosterGeoFrame(ctx.mode, ctx.features);
    state.posterBoundsByScope[scopeKey] = getDefaultPosterBoundsForFrame(frame);
  }

  function positionPosterCards() {
    const layer = $('poster-overlay-layer');
    const indCard = $('poster-indicator-card');
    const heroCard = $('poster-hero-card');
    const srcCard = $('poster-source-card');
    if (!layer || !indCard || !heroCard || !map || !state.posterMode || !isPosterEligibleView()) return;
    if (layer.classList.contains('hidden')) return;

    const stageRect = layer.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) return;

    const vis = state.posterVisible || { indicator: true, hero: true, source: true };
    const fScale = state.posterFontScale || { indicator: 1, hero: 1, source: 1 };
    const alignMap = state.posterAlign || { indicator: 'left', hero: 'left', source: 'left' };
    const ctx = getVisibleMapContext();
    const boundsObj = getActivePosterBounds(ctx.mode, ctx.features);

    const bInd = boundsObj.indicator || { west: 82, east: 94, north: 34, south: 30 };
    const indTL = map.latLngToContainerPoint([bInd.north, bInd.west]);
    const indBR = map.latLngToContainerPoint([bInd.south, bInd.east]);
    const indW = Math.max(96, indBR.x - indTL.x);
    const indH = Math.max(46, indBR.y - indTL.y);
    const indScale = Math.max(0.65, Math.min(3.5, Math.min(indW / 245, indH / 72))) * (Number(fScale.indicator) || 1);
    indCard.classList.toggle('hidden', !vis.indicator);
    indCard.dataset.align = alignMap.indicator || 'left';
    indCard.style.left = `${indTL.x.toFixed(1)}px`;
    indCard.style.top = `${indTL.y.toFixed(1)}px`;
    indCard.style.width = `${indW.toFixed(1)}px`;
    indCard.style.height = `${indH.toFixed(1)}px`;
    indCard.style.setProperty('--ind-scale', indScale.toFixed(3));

    const bHero = boundsObj.hero || { west: 84, east: 90, north: 16, south: 10 };
    const heroTL = map.latLngToContainerPoint([bHero.north, bHero.west]);
    const heroBR = map.latLngToContainerPoint([bHero.south, bHero.east]);
    const heroW = Math.max(88, heroBR.x - heroTL.x);
    const heroH = Math.max(54, heroBR.y - heroTL.y);
    const heroScale = Math.max(0.6, Math.min(4.0, Math.min(heroW / 140, heroH / 92))) * (Number(fScale.hero) || 1);
    heroCard.classList.toggle('hidden', !vis.hero);
    heroCard.dataset.align = alignMap.hero || 'left';
    heroCard.style.left = `${heroTL.x.toFixed(1)}px`;
    heroCard.style.top = `${heroTL.y.toFixed(1)}px`;
    heroCard.style.width = `${heroW.toFixed(1)}px`;
    heroCard.style.height = `${heroH.toFixed(1)}px`;
    heroCard.style.setProperty('--hero-scale', heroScale.toFixed(3));

    if (srcCard) {
      const bSrc = boundsObj.source || { west: 66, east: 76, north: 10, south: 8 };
      const srcTL = map.latLngToContainerPoint([bSrc.north, bSrc.west]);
      const srcBR = map.latLngToContainerPoint([bSrc.south, bSrc.east]);
      const srcW = Math.max(120, srcBR.x - srcTL.x);
      const srcH = Math.max(24, srcBR.y - srcTL.y);
      const srcScale = Math.max(0.7, Math.min(3.0, Math.min(srcW / 200, srcH / 32))) * (Number(fScale.source) || 1);
      srcCard.classList.toggle('hidden', !vis.source);
      srcCard.dataset.align = alignMap.source || 'left';
      srcCard.style.left = `${srcTL.x.toFixed(1)}px`;
      srcCard.style.top = `${srcTL.y.toFixed(1)}px`;
      srcCard.style.width = `${srcW.toFixed(1)}px`;
      srcCard.style.height = `${srcH.toFixed(1)}px`;
      srcCard.style.setProperty('--src-scale', srcScale.toFixed(3));
    }

    const ed = $('poster-hero-editor');
    if (ed && !ed.classList.contains('hidden')) {
      const edW = 286;
      const edH = ed.offsetHeight || 390;
      const tlEl = $('timeline-bar');
      let maxBottom = stageRect.height - 12;
      if (tlEl && !tlEl.classList.contains('hidden')) {
        const tlR = tlEl.getBoundingClientRect();
        if (tlR.width > 0) maxBottom = Math.min(maxBottom, (tlR.top - stageRect.top) - 10);
      }
      const anchorTL = vis.hero ? heroTL : { x: stageRect.width - 310, y: 18 };
      const anchorW = vis.hero ? heroW : 0;
      let edLeft = anchorTL.x - edW - 10;
      if (edLeft < 12) edLeft = Math.min(stageRect.width - edW - 12, anchorTL.x + anchorW + 10);
      let edTop = Math.max(12, Math.min(maxBottom - edH, anchorTL.y));
      ed.style.left = `${edLeft.toFixed(1)}px`;
      ed.style.top = `${edTop.toFixed(1)}px`;
    }
  }

  function bindPosterBoxInteractions(cardEl, key) {
    if (!cardEl || cardEl.dataset.posterBound === '1') return;
    cardEl.dataset.posterBound = '1';

    const stopProp = (e) => e.stopPropagation();
    cardEl.addEventListener('dblclick', stopProp);
    cardEl.addEventListener('wheel', stopProp, { passive: true });

    cardEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest('.poster-hero-edit-btn')) return;
      e.stopPropagation();
      e.preventDefault();
      const ctx = getVisibleMapContext();
      const boundsObj = getActivePosterBounds(ctx.mode, ctx.features);
      if (!map || !boundsObj || !boundsObj[key]) return;

      const handleEl = e.target && e.target.closest ? e.target.closest('[data-resize-dir]') : null;
      const dir = handleEl ? handleEl.dataset.resizeDir : 'move';
      const startX = e.clientX;
      const startY = e.clientY;
      const b = boundsObj[key];
      const origTL = map.latLngToContainerPoint([b.north, b.west]);
      const origBR = map.latLngToContainerPoint([b.south, b.east]);
      const origW = Math.max(88, origBR.x - origTL.x);
      const origH = Math.max(46, origBR.y - origTL.y);
      const minW = key === 'indicator' ? 110 : (key === 'source' ? 120 : 88);
      const minH = key === 'indicator' ? 48 : (key === 'source' ? 24 : 54);

      cardEl.classList.add('is-interacting');
      if (map.dragging && map.dragging.enabled()) map.dragging.disable();

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        let x1 = origTL.x;
        let y1 = origTL.y;
        let x2 = origTL.x + origW;
        let y2 = origTL.y + origH;

        if (dir === 'move') {
          x1 += dx;
          x2 += dx;
          y1 += dy;
          y2 += dy;
        } else {
          if (dir.includes('e')) x2 = Math.max(x1 + minW, x2 + dx);
          if (dir.includes('s')) y2 = Math.max(y1 + minH, y2 + dy);
          if (dir.includes('w')) x1 = Math.min(x2 - minW, x1 + dx);
          if (dir.includes('n')) y1 = Math.min(y2 - minH, y1 + dy);
        }

        const nw = map.containerPointToLatLng([x1, y1]);
        const se = map.containerPointToLatLng([x2, y2]);
        boundsObj[key] = {
          west: nw.lng,
          east: se.lng,
          north: nw.lat,
          south: se.lat
        };
        positionPosterCards();
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        cardEl.classList.remove('is-interacting');
        if (map.dragging && !map.dragging.enabled()) map.dragging.enable();
        updateMapLabels();
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  function setPosterEditorOpen(open, focusField = '', targetBlock = '') {
    state.posterEditorOpen = Boolean(open);
    if (targetBlock) state.posterEditorBlock = targetBlock;
    const activeBlock = state.posterEditorBlock || 'hero';
    const ed = $('poster-hero-editor');
    const indCard = $('poster-indicator-card');
    const heroCard = $('poster-hero-card');
    const srcCard = $('poster-source-card');
    const custBtn = $('poster-customize-btn');
    if (indCard) indCard.classList.toggle('is-editing', state.posterEditorOpen && activeBlock === 'indicator');
    if (heroCard) heroCard.classList.toggle('is-editing', state.posterEditorOpen && activeBlock === 'hero');
    if (srcCard) srcCard.classList.toggle('is-editing', state.posterEditorOpen && activeBlock === 'source');
    if (custBtn) custBtn.classList.toggle('active', state.posterEditorOpen);
    if (!ed) return;
    ed.classList.toggle('hidden', !state.posterEditorOpen);
    if (state.posterEditorOpen) {
      const ctx = getVisibleMapContext();
      const mode = ctx.mode;
      const activeDs = resolveFallbackIndicator(mode);
      const viewCtx = state.activeViewResult;
      const indData = buildPosterIndicatorData(activeDs, viewCtx);
      const heroData = buildPosterHeroData(activeDs, viewCtx, mode, ctx.features);
      const curPreset = state.posterHeroMetric || 'auto';
      const vis = state.posterVisible || { indicator: true, hero: true, source: true };
      const fScale = state.posterFontScale || { indicator: 1, hero: 1, source: 1 };
      const alignMap = state.posterAlign || { indicator: 'left', hero: 'left', source: 'left' };

      if ($('poster-vis-indicator')) $('poster-vis-indicator').checked = vis.indicator !== false;
      if ($('poster-vis-hero')) $('poster-vis-hero').checked = vis.hero !== false;
      if ($('poster-vis-source')) $('poster-vis-source').checked = vis.source !== false;

      ed.querySelectorAll('[data-ed-block]').forEach((tabBtn) => {
        tabBtn.classList.toggle('active', tabBtn.dataset.edBlock === activeBlock);
      });
      ['indicator', 'hero', 'source'].forEach((k) => {
        const pane = $(`poster-pane-${k}`);
        if (pane) pane.classList.toggle('hidden', k !== activeBlock);
      });

      const pct = Math.round((Number(fScale[activeBlock]) || 1) * 100);
      if ($('poster-ed-fontsize')) $('poster-ed-fontsize').value = String(pct);
      if ($('poster-ed-fontsize-val')) $('poster-ed-fontsize-val').textContent = `${pct}%`;

      const curAlign = alignMap[activeBlock] || 'left';
      ed.querySelectorAll('[data-ed-align]').forEach((aBtn) => {
        aBtn.classList.toggle('active', aBtn.dataset.edAlign === curAlign);
      });

      ed.querySelectorAll('[data-hero-mode]').forEach((btn) => {
        const bm = btn.dataset.heroMode;
        btn.classList.toggle('active', bm === curPreset);
        if (bm === 'national') {
          btn.disabled = !(heroData && heroData.hasNational);
          btn.textContent = (heroData && heroData.hasStateRef) ? 'State Metric' : 'National';
        }
      });
      if ($('poster-ed-ind-title')) {
        $('poster-ed-ind-title').value = state.posterCustomIndTitle || '';
        $('poster-ed-ind-title').placeholder = indData && indData.autoTitle ? `Auto (${indData.autoTitle})` : 'Auto indicator title';
      }
      if ($('poster-ed-label')) $('poster-ed-label').value = state.posterCustomLabel || '';
      if ($('poster-ed-val')) {
        $('poster-ed-val').value = state.posterCustomValue || '';
        $('poster-ed-val').placeholder = heroData && heroData.autoValue ? `Auto (${heroData.autoValue})` : 'e.g. 142.8 Cr';
      }
      if ($('poster-ed-sub')) $('poster-ed-sub').value = state.posterCustomSubtitle || '';
      if ($('poster-ed-source')) $('poster-ed-source').value = state.posterCustomSource || '';
      if ($('poster-ed-val-wrap')) $('poster-ed-val-wrap').classList.remove('hidden');
      positionPosterCards();
      if (focusField && $(focusField)) {
        setTimeout(() => {
          const inp = $(focusField);
          if (inp) { inp.focus(); inp.select(); }
        }, 15);
      }
    }
  }

  function renderPosterOverlay(modeArg, activeDsArg, viewCtxArg, featuresArg) {
    const layer = $('poster-overlay-layer');
    const indCard = $('poster-indicator-card');
    const heroCard = $('poster-hero-card');
    const srcCard = $('poster-source-card');
    if (!layer || !indCard || !heroCard) return;

    const ctx = getVisibleMapContext();
    const mode = modeArg || ctx.mode;
    const activeDs = activeDsArg || (mode === 'geo' ? null : resolveFallbackIndicator(mode));
    const viewCtx = viewCtxArg || state.activeViewResult;
    const features = featuresArg || ctx.features;

    const canShow = Boolean(
      state.posterMode &&
      state.view !== 'database' &&
      (mode === 'states' || mode === 'districts') &&
      activeDs &&
      viewCtx
    );
    layer.classList.toggle('hidden', !canShow);
    if (!canShow) {
      setPosterEditorOpen(false);
      return;
    }

    const resizeHandlesHtml = `
      <span class="poster-resize-handle poster-rh-n" data-resize-dir="n" aria-hidden="true"></span>
      <span class="poster-resize-handle poster-rh-s" data-resize-dir="s" aria-hidden="true"></span>
      <span class="poster-resize-handle poster-rh-w" data-resize-dir="w" aria-hidden="true"></span>
      <span class="poster-resize-handle poster-rh-e" data-resize-dir="e" aria-hidden="true"></span>
      <span class="poster-resize-handle poster-rh-se" data-resize-dir="se" title="Drag to resize" aria-hidden="true"></span>`;

    const makeHoverActions = (blockKey, labelWord) => `
      <div class="poster-hover-actions">
        <button type="button" class="poster-act-btn" data-poster-edit="${blockKey}" title="Customize ${labelWord} font, alignment &amp; text" aria-label="Edit ${labelWord}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="11" height="11" aria-hidden="true">
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
          </svg>
        </button>
        <button type="button" class="poster-act-btn" data-poster-hide="${blockKey}" title="Hide ${labelWord}" aria-label="Hide ${labelWord}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="11" height="11" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>`;

    const indData = buildPosterIndicatorData(activeDs, viewCtx);
    if (indData) {
      if (indData.type === 'categorical') {
        indCard.innerHTML = `
          ${resizeHandlesHtml}
          ${makeHoverActions('indicator', 'Indicator')}
          <div class="poster-ind-title">${escapeHtml(indData.title)}</div>
          <div class="poster-ind-cats">${indData.categories.map((c) => `
            <span class="poster-ind-cat-item"><span class="poster-ind-cat-dot" style="background:${escapeHtml(c.color)}"></span><span>${escapeHtml(c.label)}</span></span>`).join('')}
          </div>`;
      } else {
        indCard.innerHTML = `
          ${resizeHandlesHtml}
          ${makeHoverActions('indicator', 'Indicator')}
          <div class="poster-ind-title">${escapeHtml(indData.title)}</div>
          <div class="poster-ind-ramp" style="grid-template-columns:repeat(${indData.stops.length},1fr)">${indData.stops.map((c) => `<span class="poster-ind-step" style="background:${escapeHtml(c)}"></span>`).join('')}</div>
          <div class="poster-ind-scale">
            <span>${escapeHtml(indData.minLabel)}</span>
            ${indData.unitNote ? `<span class="poster-ind-unit">${escapeHtml(indData.unitNote)}</span>` : ''}
            <span>${escapeHtml(indData.maxLabel)}</span>
          </div>`;
      }
    }

    const heroData = buildPosterHeroData(activeDs, viewCtx, mode, features);
    if (heroData) {
      heroCard.innerHTML = `
        ${resizeHandlesHtml}
        ${makeHoverActions('hero', 'Hero Metric')}
        <div class="poster-hero-lbl">${escapeHtml(heroData.label)}</div>
        <div class="poster-hero-val" id="poster-hero-val-txt" title="Double-click to edit value">${escapeHtml(heroData.value)}</div>
        <div class="poster-hero-sub">${escapeHtml(heroData.subtitle)}</div>`;
      const valTxt = $('poster-hero-val-txt');
      if (valTxt) {
        valTxt.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          setPosterEditorOpen(true, 'poster-ed-val', 'hero');
        });
      }
    }

    if (srcCard) {
      const srcTxt = buildPosterSourceData(activeDs);
      srcCard.innerHTML = `
        ${resizeHandlesHtml}
        ${makeHoverActions('source', 'Source')}
        <div class="poster-source-txt">${escapeHtml(srcTxt)}</div>`;
      bindPosterBoxInteractions(srcCard, 'source');
    }

    [indCard, heroCard, srcCard].forEach((cardEl) => {
      if (!cardEl) return;
      cardEl.querySelectorAll('[data-poster-edit]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const blk = btn.dataset.posterEdit;
          const focusId = blk === 'hero' ? 'poster-ed-val' : (blk === 'source' ? 'poster-ed-source' : 'poster-ed-ind-title');
          setPosterEditorOpen(true, focusId, blk);
        });
      });
      cardEl.querySelectorAll('[data-poster-hide]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const blk = btn.dataset.posterHide;
          if (!state.posterVisible) state.posterVisible = { indicator: true, hero: true, source: true };
          state.posterVisible[blk] = false;
          renderPosterOverlay();
          if (state.posterEditorOpen) setPosterEditorOpen(true);
          updateMapLabels();
        });
      });
    });

    bindPosterBoxInteractions(indCard, 'indicator');
    bindPosterBoxInteractions(heroCard, 'hero');
    layer.style.opacity = '';
    positionPosterCards();
  }

  function exportPosterInstagramPng() {
    if (!isPosterEligibleView()) return;
    const ctx = getVisibleMapContext();
    const mode = ctx.mode;
    const activeDs = resolveFallbackIndicator(mode);
    const viewCtx = state.activeViewResult;
    if (!activeDs || !viewCtx || !allData.states) return;

    const frame = computePosterGeoFrame(mode, ctx.features);
    const scopeBounds = getActivePosterBounds(mode, ctx.features);
    if (!frame.isIndia && scopeBounds) {
      ['indicator', 'hero', 'source'].forEach((k) => {
        const b = scopeBounds[k];
        if (!b) return;
        const padLon = Math.max(0.15, (frame.east - frame.west) * 0.04);
        const padLat = Math.max(0.15, (frame.north - frame.south) * 0.04);
        frame.west = Math.min(frame.west, b.west - padLon);
        frame.east = Math.max(frame.east, b.east + padLon);
        frame.south = Math.min(frame.south, b.south - padLat);
        frame.north = Math.max(frame.north, b.north + padLat);
      });
    }
    const WEST = frame.west;
    const EAST = frame.east;
    const NORTH = frame.north;
    const SOUTH = frame.south;
    const mercY = (lat) => {
      const clamped = Math.max(-85, Math.min(85, lat));
      return Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360));
    };
    const mNorth = mercY(NORTH);
    const mSouth = mercY(SOUTH);
    const mSpanY = mNorth - mSouth;
    const lonSpanRad = ((EAST - WEST) * Math.PI) / 180;

    const W = 2160;
    const H = Math.round(W * (mSpanY / lonSpanRad)); // 2245 px
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d');
    if (!g) return;

    const toPt = (lng, lat) => [
      ((lng - WEST) / (EAST - WEST)) * W,
      ((mNorth - mercY(lat)) / mSpanY) * H
    ];

    // Exact fonts matching the live map (var(--font-sans) & var(--font-mono)) on a clean white background
    const rootStyle = getComputedStyle(document.documentElement);
    const sansFontFamily = getComputedStyle(document.body).fontFamily || '"Inter", "Segoe UI", sans-serif';
    const monoFontFamily = rootStyle.getPropertyValue('--font-mono').trim() || '"JetBrains Mono", "Cascadia Mono", Consolas, monospace';

    const mapBg = '#FFFFFF';
    const neighborFill = '#F1F5F9';
    const neighborStroke = '#CBD5E1';
    const textPrimary = '#0F172A';
    const textSecondary = '#475569';
    const pillBg = 'rgba(255, 255, 255, 0.78)';
    const pillBorder = 'rgba(15, 23, 42, 0.12)';
    const pillNameColor = 'rgba(15, 23, 42, 0.80)';
    const accentText = '#0F766E';

    g.fillStyle = mapBg;
    g.fillRect(0, 0, W, H);

    const traceGeoPolygon = (geom) => {
      if (!geom || !geom.coordinates) return;
      g.beginPath();
      const polys = geom.type === 'Polygon' ? [geom.coordinates] : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
      for (let p = 0; p < polys.length; p++) {
        const rings = polys[p];
        for (let r = 0; r < rings.length; r++) {
          const ring = rings[r];
          for (let i = 0; i < ring.length; i++) {
            const [px, py] = toPt(ring[i][0], ring[i][1]);
            if (i === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
          }
          g.closePath();
        }
      }
    };

    const drawRoundRect = (x, y, w, h, r) => {
      const rad = Math.min(r, w / 2, h / 2);
      g.beginPath();
      g.moveTo(x + rad, y);
      g.lineTo(x + w - rad, y);
      g.quadraticCurveTo(x + w, y, x + w, y + rad);
      g.lineTo(x + w, y + h - rad);
      g.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
      g.lineTo(x + rad, y + h);
      g.quadraticCurveTo(x, y + h, x, y + h - rad);
      g.lineTo(x, y + rad);
      g.quadraticCurveTo(x, y, x + rad, y);
      g.closePath();
    };

    // 1. Muted neighboring countries on crisp white canvas
    if (allData.neighbors && Array.isArray(allData.neighbors.features)) {
      g.fillStyle = neighborFill;
      g.strokeStyle = neighborStroke;
      g.lineWidth = 1.5;
      for (const nf of allData.neighbors.features) {
        traceGeoPolygon(nf.geometry);
        g.fill('evenodd');
        g.stroke();
      }
    }

    // 2. Active India layer (States or Districts) with exact choropleth colors
    const appCfg = getMapAppearance(mode);
    const bubblesAllowed = Boolean(activeDs && viewCtx && (viewCtx.type === 'numeric' || viewCtx.type === 'diverging'));
    const effectiveVizMode = (appCfg.vizMode === 'bubbles' && bubblesAllowed) ? 'bubbles' : 'choropleth';
    const isNationalDistricts = mode === 'districts' && !state.drilledState && !state.stateFilter;
    const activeIds = new Set((ctx.features || []).map((f) => featureId(mode, f)));

    // When scoped to a specific state, draw subtle context states behind its districts
    if (!frame.isIndia && allData.states && Array.isArray(allData.states.features)) {
      const scopeStateKey = canonicalStateKey(state.drilledState || state.stateFilter || '');
      g.fillStyle = '#F8FAFC';
      g.strokeStyle = 'rgba(15, 23, 42, 0.14)';
      g.lineWidth = 1.25;
      for (const sf of allData.states.features) {
        if (canonicalStateKey(featureName('states', sf)) === scopeStateKey) continue;
        traceGeoPolygon(sf.geometry);
        g.fill('evenodd');
        g.stroke();
      }
    }

    const baseFeatures = (!frame.isIndia && mode === 'districts')
      ? (ctx.features || [])
      : ((mode === 'districts' && allData.districts && Array.isArray(allData.districts.features))
          ? allData.districts.features
          : (allData.states.features || []));
    const ordered = baseFeatures.slice().sort((a, b) => featureGeoArea(b) - featureGeoArea(a));

    const baseBorder = (mode === 'states' || !frame.isIndia) ? 'rgba(15, 23, 42, 0.42)' : 'rgba(15, 23, 42, 0.24)';
    const missingLightFill = '#E2E8F0';
    const mutedPolyFill = '#EEF2F6';

    const resolvePngFill = (feat) => {
      const rec = resolvedFeatureData(viewCtx, mode, feat);
      const col = colorForFeature(activeDs, viewCtx, mode, feat);
      if (!rec) return missingLightFill;
      return col;
    };

    for (const feat of ordered) {
      const fid = featureId(mode, feat);
      const isInScope = activeIds.has(fid);
      traceGeoPolygon(feat.geometry);
      if (effectiveVizMode === 'bubbles') {
        g.fillStyle = '#E2E8F0';
        g.globalAlpha = 0.72;
        g.fill('evenodd');
        g.globalAlpha = 1;
        g.strokeStyle = baseBorder;
        g.lineWidth = mode === 'states' ? 1.9 : 1.0;
        g.stroke();
      } else {
        g.fillStyle = isInScope ? resolvePngFill(feat) : mutedPolyFill;
        g.globalAlpha = isInScope ? 0.94 : 0.48;
        g.fill('evenodd');
        g.globalAlpha = 1;
        g.strokeStyle = baseBorder;
        g.lineWidth = mode === 'states' ? 2.0 : (isNationalDistricts ? 0.85 : 1.15);
        g.stroke();
      }
    }

    if (mode === 'districts' && allData.states && Array.isArray(allData.states.features)) {
      const scopeStateKey = !frame.isIndia ? canonicalStateKey(state.drilledState || state.stateFilter || '') : '';
      const outlineList = scopeStateKey
        ? allData.states.features.filter((sf) => canonicalStateKey(featureName('states', sf)) === scopeStateKey)
        : allData.states.features;
      g.strokeStyle = !frame.isIndia ? 'rgba(15, 23, 42, 0.68)' : 'rgba(15, 23, 42, 0.56)';
      g.lineWidth = !frame.isIndia ? 2.8 : 2.0;
      for (const sf of outlineList) {
        traceGeoPolygon(sf.geometry);
        g.stroke();
      }
    }

    if (effectiveVizMode === 'bubbles') {
      const stops = getSchemeStops(activeDs, viewCtx.view);
      const sMin = viewCtx.scaleMin != null ? viewCtx.scaleMin : viewCtx.min;
      const sMax = viewCtx.scaleMax != null ? viewCtx.scaleMax : viewCtx.max;
      const span = sMax - sMin;
      const maxMag = Math.max(Math.abs(sMin), Math.abs(sMax), 1e-9);
      for (const feat of (ctx.features || [])) {
        const rec = resolvedFeatureData(viewCtx, mode, feat);
        if (!rec || rec.value == null || rec.value === '') continue;
        const val = Number(rec.value);
        if (!Number.isFinite(val)) continue;
        const center = featureCenter(feat);
        if (!center) continue;
        const [cx, cy] = toPt(center[1], center[0]);
        const t = span === 0 ? 0.5 : (val - sMin) / span;
        let areaNorm = 0;
        if (viewCtx.type === 'diverging') areaNorm = Math.abs(val) / maxMag;
        else areaNorm = val <= 0 ? 0 : Math.max(0, Math.min(1, val / Math.max(sMax, 1e-9)));
        const r = (val === 0 ? 4 : 5 + Math.sqrt(Math.max(0, areaNorm)) * 19) * 3.1;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fillStyle = viewCtx.type === 'diverging' ? interpolateColor(stops, t) : quantizeColor(stops, t);
        g.globalAlpha = val === 0 ? 0.58 : 0.86;
        g.fill();
        g.globalAlpha = 1;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2.2;
        g.stroke();
      }
    }

    const vis = state.posterVisible || { indicator: true, hero: true, source: true };
    const fScale = state.posterFontScale || { indicator: 1, hero: 1, source: 1 };
    const alignMap = state.posterAlign || { indicator: 'left', hero: 'left', source: 'left' };

    // Reserve exact rects of visible indicator, hero & source blocks (respecting custom resize/drag bounds)
    const bInd = scopeBounds.indicator || { west: 82, east: 94, north: 34, south: 30 };
    const [indX1, indY1] = toPt(bInd.west, bInd.north);
    const [indX2, indY2] = toPt(bInd.east, bInd.south);
    const indBox = { x: indX1, y: indY1, w: Math.max(240, indX2 - indX1), h: Math.max(120, indY2 - indY1) };

    const bHero = scopeBounds.hero || { west: 84, east: 90, north: 16, south: 10 };
    const [heroX1, heroY1] = toPt(bHero.west, bHero.north);
    const [heroX2, heroY2] = toPt(bHero.east, bHero.south);
    const heroBox = { x: heroX1, y: heroY1, w: Math.max(220, heroX2 - heroX1), h: Math.max(140, heroY2 - heroY1) };

    const bSrc = scopeBounds.source || { west: 66, east: 76, north: 10, south: 8 };
    const [srcX1, srcY1] = toPt(bSrc.west, bSrc.north);
    const [srcX2, srcY2] = toPt(bSrc.east, bSrc.south);
    const srcBox = { x: srcX1, y: srcY1, w: Math.max(240, srcX2 - srcX1), h: Math.max(60, srcY2 - srcY1) };

    const placed = [];
    if (vis.indicator !== false) placed.push({ left: indBox.x - 16, top: indBox.y - 16, right: indBox.x + indBox.w + 16, bottom: indBox.y + indBox.h + 16 });
    if (vis.hero !== false) placed.push({ left: heroBox.x - 16, top: heroBox.y - 16, right: heroBox.x + heroBox.w + 16, bottom: heroBox.y + heroBox.h + 16 });
    if (vis.source !== false) placed.push({ left: srcBox.x - 12, top: srcBox.y - 12, right: srcBox.x + srcBox.w + 12, bottom: srcBox.y + srcBox.h + 12 });

    // 3. Draw .label-pill badges matching exact live map fonts & layout
    const showNames = appCfg.showNames;
    const showCodes = mode === 'states' && appCfg.showCodes;
    const showNumbers = appCfg.showNumbers;
    if (showNames || showCodes || showNumbers) {
      const labelFeats = (ctx.features || []).map((f) => {
        const c = featureCenter(f);
        return { f, c, area: featureGeoArea(f) };
      }).filter((item) => item.c !== null).sort((a, b) => b.area - a.area);

      const isStateMode = mode === 'states' || !frame.isIndia;
      const namePx = isStateMode ? 19 : 15;
      const valPx = isStateMode ? 22 : 18;
      const nameFont = `500 ${namePx}px ${sansFontFamily}`;
      const valFont = `700 ${valPx}px ${monoFontFamily}`;
      const pillPadX = isStateMode ? 11 : 8;
      const pillPadY = isStateMode ? 5 : 4;
      const rowGap = isStateMode ? 3 : 2;

      const measureLblBox = (txt, vTxt, px, py) => {
        g.font = nameFont;
        const nw = txt ? g.measureText(txt).width : 0;
        const hasV = Boolean(vTxt && vTxt !== '—');
        g.font = valFont;
        const vw = hasV ? g.measureText(vTxt).width : 0;
        const bw = Math.max(40, Math.max(nw, vw) + pillPadX * 2);
        const bh = (txt && hasV)
          ? (namePx + rowGap + valPx + pillPadY * 2)
          : ((hasV ? valPx : namePx) + pillPadY * 2);
        return { left: px - bw / 2, top: py - bh / 2, right: px + bw / 2, bottom: py + bh / 2, bw, bh };
      };

      const radialCands = [];
      [28, 48, 70, 94, 120, 148, 180].forEach((rad) => {
        const steps = rad <= 30 ? 8 : 12;
        for (let k = 0; k < steps; k++) {
          const ang = (k * 2 * Math.PI) / steps;
          radialCands.push([Math.round(rad * Math.cos(ang)), Math.round(rad * Math.sin(ang)), rad]);
        }
      });

      const unprojPt = (px, py) => {
        const lng = WEST + (px / W) * (EAST - WEST);
        const mY = mNorth - (py / H) * mSpanY;
        const lat = (2 * Math.atan(Math.exp(mY)) - Math.PI / 2) * (180 / Math.PI);
        return { lat, lng };
      };

      const findCanvasPlacement = (f, px, py, txt, vTxt) => {
        const cBox = measureLblBox(txt, vTxt, px, py);
        if (cBox.left >= 12 && cBox.right <= W - 12 && cBox.top >= 12 && cBox.bottom <= H - 12 &&
            !placed.some((r) => rectOverlaps(cBox, r))) {
          return { x: px, y: py, box: cBox, dist: 0, insideOwn: true };
        }
        if (!isStateMode) return null;
        let best = null;
        for (const [dx, dy, dist] of radialCands) {
          const ax = px + dx;
          const ay = py + dy;
          const altBox = measureLblBox(txt, vTxt, ax, ay);
          if (altBox.left < 12 || altBox.right > W - 12 || altBox.top < 12 || altBox.bottom > H - 12) continue;
          if (placed.some((r) => rectOverlaps(altBox, r))) continue;
          const ll = unprojPt(ax, ay);
          const insideOwn = pointInFeature(ll, f);
          const tier = insideOwn ? 0 : (labelFeats.some((o) => o.f !== f && pointInFeature(ll, o.f)) ? 2 : 1);
          const cand = { x: ax, y: ay, box: altBox, dist, insideOwn, tier };
          if (!best || cand.tier < best.tier || (cand.tier === best.tier && cand.dist < best.dist)) {
            best = cand;
            if (cand.tier === 0 && cand.dist <= 30) break;
          }
        }
        return best;
      };

      for (const { f, c } of labelFeats) {
        const [px, py] = toPt(c[1], c[0]);
        let labelText = '';
        if (showCodes) labelText = featureStateCode(f);
        else if (showNames) labelText = featureName(mode, f);

        let valText = '';
        if (showNumbers) {
          const rec = resolvedFeatureData(viewCtx, mode, f);
          const rawV = rec ? rec.value : rawRecordForFeature(activeDs, mode, f);
          valText = formatDatasetValue(rawV, activeDs, true, viewCtx.view);
        }
        if (!labelText && (!valText || valText === '—')) continue;

        let chosenText = labelText;
        let pl = findCanvasPlacement(f, px, py, chosenText, valText);
        if (!pl && isStateMode && showNames && !showCodes) {
          const alts = [];
          if (chosenText.length > 24) alts.push(chosenText.replace('Dadra and Nagar Haveli and Daman and Diu', 'DNH & DD'));
          const stCode = featureStateCode(f);
          if (stCode) alts.push(stCode);
          for (const alt of alts) {
            const altPl = findCanvasPlacement(f, px, py, alt, valText);
            if (altPl) {
              chosenText = alt;
              pl = altPl;
              break;
            }
          }
        }
        if (!pl) continue;
        placed.push(pl.box);

        if (pl.dist > 28 && !pl.insideOwn) {
          g.beginPath();
          g.moveTo(px, py);
          g.lineTo(pl.x, pl.y);
          g.strokeStyle = 'rgba(15, 23, 42, 0.38)';
          g.lineWidth = 1.6;
          g.stroke();
        }

        // Draw .label-pill rounded background & border matching live map
        drawRoundRect(pl.box.left, pl.box.top, pl.box.bw, pl.box.bh, isStateMode ? 9 : 7);
        g.fillStyle = pillBg;
        g.fill();
        g.strokeStyle = pillBorder;
        g.lineWidth = 1.2;
        g.stroke();

        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const hasVal = Boolean(valText && valText !== '—');
        if (chosenText && hasVal) {
          const nameY = pl.box.top + pillPadY + namePx * 0.5;
          const valY = pl.box.top + pillPadY + namePx + rowGap + valPx * 0.52;
          g.font = nameFont;
          g.fillStyle = pillNameColor;
          g.fillText(chosenText, pl.x, nameY);

          g.font = valFont;
          g.fillStyle = accentText;
          g.fillText(valText, pl.x, valY);
        } else if (hasVal) {
          g.font = valFont;
          g.fillStyle = accentText;
          g.fillText(valText, pl.x, pl.y);
        } else if (chosenText) {
          g.font = nameFont;
          g.fillStyle = pillNameColor;
          g.fillText(chosenText, pl.x, pl.y);
        }
      }
    }

    // Word-wrap helper for Canvas
    const wrapLines = (text, maxW, font) => {
      g.font = font;
      const words = String(text || '').split(/\s+/).filter(Boolean);
      const lines = [];
      let cur = '';
      for (const word of words) {
        const next = cur ? `${cur} ${word}` : word;
        if (g.measureText(next).width <= maxW) {
          cur = next;
        } else {
          if (cur) lines.push(cur);
          cur = word;
        }
      }
      if (cur) lines.push(cur);
      return lines;
    };

    // 4. Draw Borderless (Text-only) Indicator + Color Bar directly on white canvas
    const indData = vis.indicator !== false ? buildPosterIndicatorData(activeDs, viewCtx) : null;
    if (indData) {
      const indScale = Math.max(0.55, Math.min(4.0, Math.min(indBox.w / 810, indBox.h / 260))) * (Number(fScale.indicator) || 1);
      const indAlign = alignMap.indicator || 'left';
      const innerW = indBox.w - 16;
      const titleX = indAlign === 'center' ? (indBox.x + indBox.w / 2) : (indAlign === 'right' ? (indBox.x + indBox.w - 8) : (indBox.x + 8));
      const titleSize = Math.round(42 * indScale);
      const titleFont = `700 ${titleSize}px ${sansFontFamily}`;
      const titleLines = wrapLines(indData.title, innerW, titleFont).slice(0, 3);

      g.textAlign = indAlign;
      g.textBaseline = 'top';
      g.fillStyle = textPrimary;
      g.font = titleFont;
      let curY = indBox.y + 8;
      const titleLH = titleSize * 1.18;
      titleLines.forEach((ln) => {
        g.fillText(ln, titleX, curY);
        curY += titleLH;
      });

      if (indData.type === 'categorical') {
        let sx = indBox.x + 8;
        let sy = curY + Math.round(16 * indScale);
        const catPx = Math.round(24 * indScale);
        g.font = `600 ${catPx}px ${sansFontFamily}`;
        g.textAlign = 'left';
        for (const cat of indData.categories) {
          const itemW = catPx + g.measureText(cat.label).width + 26;
          if (sx + itemW > indBox.x + indBox.w - 8) {
            sx = indBox.x + 8;
            sy += Math.round(34 * indScale);
          }
          g.fillStyle = cat.color;
          drawRoundRect(sx, sy + 2, Math.round(18 * indScale), Math.round(18 * indScale), 4);
          g.fill();
          g.fillStyle = textSecondary;
          g.fillText(cat.label, sx + Math.round(26 * indScale), sy);
          sx += itemW;
        }
      } else {
        const barY = curY + Math.round(18 * indScale);
        const barH = Math.max(12, Math.round(22 * indScale));
        const nStops = indData.stops.length;
        const stepW = innerW / Math.max(1, nStops);
        g.save();
        drawRoundRect(indBox.x + 8, barY, innerW, barH, barH / 2);
        g.clip();
        indData.stops.forEach((col, i) => {
          g.fillStyle = col;
          g.fillRect(indBox.x + 8 + i * stepW, barY, stepW + 1, barH);
        });
        g.restore();

        const lblY = barY + barH + Math.round(12 * indScale);
        const scalePx = Math.round(26 * indScale);
        g.font = `700 ${scalePx}px ${monoFontFamily}`;
        g.fillStyle = textPrimary;
        g.textAlign = 'left';
        g.fillText(indData.minLabel, indBox.x + 8, lblY);

        if (indData.unitNote) {
          g.font = `500 ${Math.round(22 * indScale)}px ${sansFontFamily}`;
          g.fillStyle = textSecondary;
          g.textAlign = 'center';
          g.fillText(indData.unitNote, indBox.x + indBox.w / 2, lblY + 2);
        }

        g.font = `700 ${scalePx}px ${monoFontFamily}`;
        g.fillStyle = textPrimary;
        g.textAlign = 'right';
        g.fillText(indData.maxLabel, indBox.x + indBox.w - 8, lblY);
      }
    }

    // 5. Draw Borderless (Text-only) Hero Metric directly on white canvas
    const heroData = vis.hero !== false ? buildPosterHeroData(activeDs, viewCtx, mode, ctx.features) : null;
    if (heroData) {
      const heroScale = Math.max(0.55, Math.min(4.0, Math.min(heroBox.w / 405, heroBox.h / 360))) * (Number(fScale.hero) || 1);
      const heroAlign = alignMap.hero || 'left';
      const innerW = heroBox.w - 16;
      const cx = heroAlign === 'center' ? (heroBox.x + heroBox.w / 2) : (heroAlign === 'right' ? (heroBox.x + heroBox.w - 8) : (heroBox.x + 8));

      g.textAlign = heroAlign;
      g.textBaseline = 'top';
      g.fillStyle = accentText;
      const lblPx = Math.round(23 * heroScale);
      g.font = `700 ${lblPx}px ${sansFontFamily}`;
      const lblLines = wrapLines(heroData.label.toUpperCase(), innerW, g.font).slice(0, 2);
      let hy = heroBox.y + 8;
      lblLines.forEach((ln) => {
        g.fillText(ln, cx, hy);
        hy += Math.round(lblPx * 1.24);
      });

      let valSize = Math.round(72 * heroScale);
      while (valSize > 26) {
        g.font = `800 ${valSize}px ${monoFontFamily}`;
        if (g.measureText(heroData.value).width <= innerW) break;
        valSize -= 4;
      }
      hy += Math.round(12 * heroScale);
      g.fillStyle = textPrimary;
      g.fillText(heroData.value, cx, hy);
      hy += Math.round(valSize * 1.12) + Math.round(12 * heroScale);

      g.fillStyle = textSecondary;
      const subPx = Math.round(24 * heroScale);
      const subFont = `500 ${subPx}px ${sansFontFamily}`;
      const subLines = wrapLines(heroData.subtitle, innerW, subFont).slice(0, 3);
      g.font = subFont;
      subLines.forEach((ln) => {
        g.fillText(ln, cx, hy);
        hy += Math.round(subPx * 1.28);
      });
    }

    // 6. Draw Borderless Source row (A15–E15) directly on white canvas (smaller font than Hero & Indicator)
    const srcText = vis.source !== false ? buildPosterSourceData(activeDs) : '';
    if (srcText) {
      const srcScale = Math.max(0.65, Math.min(3.0, Math.min(srcBox.w / 675, srcBox.h / 120))) * (Number(fScale.source) || 1);
      const srcAlign = alignMap.source || 'left';
      const srcPx = Math.round(18 * srcScale);
      const srcFont = `500 ${srcPx}px ${sansFontFamily}`;
      const srcInnerW = srcBox.w - 16;
      const sx = srcAlign === 'center' ? (srcBox.x + srcBox.w / 2) : (srcAlign === 'right' ? (srcBox.x + srcBox.w - 8) : (srcBox.x + 8));
      const srcLines = wrapLines(srcText, srcInnerW, srcFont).slice(0, 2);
      const srcLH = Math.round(srcPx * 1.3);
      let sy = srcBox.y + Math.max(8, srcBox.h - srcLines.length * srcLH - 10);
      g.textAlign = srcAlign;
      g.textBaseline = 'top';
      g.fillStyle = '#64748B';
      g.font = srcFont;
      srcLines.forEach((ln) => {
        g.fillText(ln, sx, sy);
        sy += srcLH;
      });
    }

    const scopeSlug = !frame.isIndia
      ? cleanStr(state.drilledState || state.stateFilter || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      : '';
    const slug = cleanStr(indDisplayName(activeDs)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || mode;
    const yrSlug = cleanStr(activeDs.year || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const fileName = ['india-atlas', scopeSlug, slug, yrSlug, 'ig'].filter(Boolean).join('-') + '.png';

    if (canvas.toBlob) {
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, 'image/png');
    } else {
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = fileName;
      a.click();
    }
  }

  // ---------- Explore Multi-Map, Multi-Level (States/Districts/Constituencies/Assembly), Compare & Correlation Page ----------
  const EXPLORE_LEVEL_META = {
    states: { label: 'States', unitTitle: 'States', unitNoun: 'states', unitSingular: 'State', backLabel: 'India Map' },
    districts: { label: 'Districts', unitTitle: 'Districts', unitNoun: 'districts', unitSingular: 'District', backLabel: 'Districts' },
    constituencies: { label: 'Lok Sabha', unitTitle: 'Constituencies', unitNoun: 'constituencies', unitSingular: 'Constituency', backLabel: 'Constituencies' },
    assembly: { label: 'Assembly', unitTitle: 'Assembly Seats', unitNoun: 'assembly seats', unitSingular: 'Assembly Seat', backLabel: 'Assembly' }
  };

  function inferExploreFeatureMode(feat, modeArg) {
    if (modeArg) return modeArg;
    const p = (feat && feat.properties) || {};
    if (p.DISTRICT || p.dtname || p.district) return 'districts';
    if (p.ac_no != null || p.AC_NAME || p.ac_name) return 'assembly';
    if (p.pc_id != null || p.pc_no != null || p.PC_NAME || p.pc_name) return 'constituencies';
    return 'states';
  }

  function projectExploreFeatures(features, cacheKey, fixedBounds = null, boxW = 400, boxH = 416, padRatio = 0.05, modeArg = '') {
    if (cacheKey && state._explorePathCache && state._explorePathCache[cacheKey]) {
      return state._explorePathCache[cacheKey];
    }
    const list = Array.isArray(features) ? features : [];
    if (!list.length) return [];

    const mercX = (lng) => (lng * Math.PI) / 180;
    const mercY = (lat) => {
      const clamped = Math.max(-85, Math.min(85, lat));
      return Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360));
    };

    let minMX = Infinity;
    let maxMX = -Infinity;
    let minMY = Infinity;
    let maxMY = -Infinity;

    if (fixedBounds) {
      minMX = mercX(fixedBounds.west);
      maxMX = mercX(fixedBounds.east);
      minMY = mercY(fixedBounds.south);
      maxMY = mercY(fixedBounds.north);
    } else {
      list.forEach((feat) => {
        const geom = feat && feat.geometry;
        if (!geom || !geom.coordinates) return;
        const polys = geom.type === 'Polygon' ? [geom.coordinates] : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
        for (let p = 0; p < polys.length; p++) {
          const rings = polys[p];
          for (let r = 0; r < rings.length; r++) {
            const ring = rings[r];
            for (let i = 0; i < ring.length; i++) {
              const mx = mercX(ring[i][0]);
              const my = mercY(ring[i][1]);
              if (mx < minMX) minMX = mx;
              if (mx > maxMX) maxMX = mx;
              if (my < minMY) minMY = my;
              if (my > maxMY) maxMY = my;
            }
          }
        }
      });
      if (!Number.isFinite(minMX)) {
        minMX = mercX(66); maxMX = mercX(98); minMY = mercY(8); maxMY = mercY(38);
      }
    }

    const minSpan = 0.02 * (Math.PI / 180);
    const spanX = Math.max(minSpan, maxMX - minMX);
    const spanY = Math.max(minSpan, maxMY - minMY);
    const padX = boxW * padRatio;
    const padY = boxH * padRatio;
    const scale = fixedBounds
      ? null
      : Math.min((boxW - 2 * padX) / spanX, (boxH - 2 * padY) / spanY);
    const offsetX = fixedBounds ? 0 : (boxW - spanX * scale) / 2;
    const offsetY = fixedBounds ? 0 : (boxH - spanY * scale) / 2;

    const toPt = (lng, lat) => {
      if (fixedBounds) {
        return [
          ((mercX(lng) - minMX) / spanX) * boxW,
          ((maxMY - mercY(lat)) / spanY) * boxH
        ];
      }
      return [
        offsetX + (mercX(lng) - minMX) * scale,
        offsetY + (maxMY - mercY(lat)) * scale
      ];
    };

    const dedupVerts = list.length > 350;
    const out = list.map((feat) => {
      const modeKind = inferExploreFeatureMode(feat, modeArg);
      const geom = feat && feat.geometry;
      let d = '';
      if (geom && geom.coordinates) {
        const polys = geom.type === 'Polygon' ? [geom.coordinates] : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
        for (let p = 0; p < polys.length; p++) {
          const rings = polys[p];
          for (let r = 0; r < rings.length; r++) {
            const ring = rings[r];
            let prevRx = null;
            let prevRy = null;
            let ptsWritten = 0;
            for (let i = 0; i < ring.length; i++) {
              const [px, py] = toPt(ring[i][0], ring[i][1]);
              if (dedupVerts && i > 0 && i < ring.length - 1) {
                const rx = Math.round(px * 4) / 4;
                const ry = Math.round(py * 4) / 4;
                if (rx === prevRx && ry === prevRy) continue;
                prevRx = rx;
                prevRy = ry;
              }
              d += (ptsWritten === 0 ? `M${px.toFixed(1)},${py.toFixed(1)}` : `L${px.toFixed(1)},${py.toFixed(1)}`);
              ptsWritten++;
            }
            if (ptsWritten > 0) d += 'Z';
          }
        }
      }
      const c = featureCenter(feat);
      const [cx, cy] = c ? toPt(c[1], c[0]) : [boxW / 2, boxH / 2];
      const fName = featureName(modeKind, feat);
      const fParent = modeKind === 'states' ? '' : featureParentState(modeKind, feat);
      return {
        feat,
        fid: featureId(modeKind, feat),
        name: fName,
        code: modeKind === 'states' ? featureStateCode(feat) : fName.slice(0, 8),
        parentState: fParent,
        d,
        cx,
        cy,
        area: featureGeoArea(feat)
      };
    }).sort((a, b) => b.area - a.area);

    if (cacheKey) {
      if (!state._explorePathCache) state._explorePathCache = {};
      state._explorePathCache[cacheKey] = out;
    }
    return out;
  }

  function getExploreStatePaths() {
    if (!allData.states || !Array.isArray(allData.states.features)) return [];
    return projectExploreFeatures(
      allData.states.features,
      'states::__india__',
      { west: 66, east: 98, north: 38, south: 8 },
      400,
      416,
      0,
      'states'
    );
  }

  function getExploreDistrictPaths(stateName) {
    if (!allData.districts || !Array.isArray(allData.districts.features)) return [];
    if (!stateName) {
      return projectExploreFeatures(
        allData.districts.features,
        'districts::__india__',
        { west: 66, east: 98, north: 38, south: 8 },
        400,
        416,
        0,
        'districts'
      );
    }
    const targetKey = canonicalStateKey(stateName);
    const list = allData.districts.features.filter(
      (f) => canonicalStateKey(featureParentState('districts', f)) === targetKey
    );
    return projectExploreFeatures(list, `districts::${targetKey}`, null, 400, 416, 0.06, 'districts');
  }

  function getExploreConstituencyPaths(geoScope = '', regionScope = '', delim = 'modern') {
    const isPre = delim === 'pre2008';
    const base = (isPre && allData.constituencies_pre2008 && allData.constituencies_pre2008.features)
      ? allData.constituencies_pre2008.features
      : ((allData.constituencies && allData.constituencies.features) || []);
    if (!base.length) return [];
    const sfCanon = geoScope ? canonicalStateKey(geoScope) : '';
    const regDef = regionScope ? CONSTITUENCY_REGIONS.find((r) => r.name === regionScope) : null;
    const regSet = regDef ? new Set(regDef.states.map((s) => canonicalStateKey(s))) : null;
    const filtered = (sfCanon || regSet)
      ? base.filter((f) => {
          const pCanon = canonicalStateKey(featureParentState('constituencies', f));
          const matchesSt = !sfCanon || pCanon === sfCanon
            || (isPre && sfCanon === 'telangana' && pCanon === 'andhra pradesh' && TELANGANA_PRE2008_NAMES.has(normText(featureName('constituencies', f))))
            || (isPre && sfCanon === 'ladakh' && normText(featureName('constituencies', f)) === 'ladakh');
          const matchesReg = !regSet || regSet.has(pCanon);
          return matchesSt && matchesReg;
        })
      : base;
    const isInd = !sfCanon && !regSet;
    const key = `constituencies::${delim}::${sfCanon || '__all__'}::${regionScope || '__all__'}`;
    return projectExploreFeatures(
      filtered,
      key,
      isInd ? { west: 66, east: 98, north: 38, south: 8 } : null,
      400,
      416,
      isInd ? 0 : 0.06,
      'constituencies'
    );
  }

  function getExploreAssemblyPaths(geoScope = '', regionScope = '') {
    if (!geoScope) {
      const base = (allData.assembly_india && allData.assembly_india.features) || [];
      if (!base.length) return [];
      return projectExploreFeatures(
        base,
        'assembly::__india__',
        { west: 66, east: 98, north: 38, south: 8 },
        400,
        416,
        0,
        'assembly'
      );
    }
    const canon = canonicalStateKey(geoScope);
    const fc = allData.assemblyByState && allData.assemblyByState[canon];
    const base = (fc && fc.features) || [];
    if (!base.length) return [];
    const asmReg = regionScope ? getAssemblyRegionDefs(geoScope).find((r) => r.name === regionScope) : null;
    const asmSet = asmReg ? new Set(asmReg.constituencies.map((c) => normText(c))) : null;
    const list = asmSet ? base.filter((f) => asmSet.has(normText(featureName('assembly', f)))) : base;
    return projectExploreFeatures(
      list,
      `assembly::${canon}::${regionScope || '__all__'}`,
      null,
      400,
      416,
      0.06,
      'assembly'
    );
  }

  function getStateRegionName(stateName) {
    const sk = canonicalStateKey(stateName);
    for (let i = 0; i < CONSTITUENCY_REGIONS.length; i++) {
      const reg = CONSTITUENCY_REGIONS[i];
      if (reg.name === 'Hindi Heartland') continue;
      if (reg.states.some((s) => canonicalStateKey(s) === sk)) return reg.name;
    }
    return 'India';
  }

  function getExplorePeriodsAsc(ds) {
    if (!ds) return [];
    const desc = getStateIndicatorPeriodsDesc(ds);
    return desc.slice().reverse();
  }

  function pickExploreDefaultSlots(periodsAsc) {
    const n = periodsAsc.length;
    if (!n) return ['Static'];
    if (n <= 4) return periodsAsc.map((p) => p.label);
    const idxs = [
      0,
      Math.round((n - 1) / 3),
      Math.round((2 * (n - 1)) / 3),
      n - 1
    ];
    const unique = [];
    idxs.forEach((ix) => {
      const lbl = periodsAsc[ix] && periodsAsc[ix].label;
      if (lbl && !unique.includes(lbl)) unique.push(lbl);
    });
    return unique;
  }

  function getExplorePeriodValuesMap(ds, periodLabel) {
    if (!ds) return {};
    const pMap = ds.series && ds.series.periodMap;
    if (pMap && pMap[periodLabel] && pMap[periodLabel].values) {
      return pMap[periodLabel].values;
    }
    if (ds.year === periodLabel && ds.values) return ds.values;
    return {};
  }

  function getExplorePeriodMeta(ds, periodLabel) {
    const pMap = ds && ds.series && ds.series.periodMap;
    return (pMap && pMap[periodLabel]) || null;
  }

  function computeExploreGlobalScale(ds, periodsAsc, allowedFids = null) {
    let gMin = Infinity;
    let gMax = -Infinity;
    (periodsAsc || []).forEach((p) => {
      const vals = getExplorePeriodValuesMap(ds, p.label);
      Object.entries(vals).forEach(([fid, raw]) => {
        if (allowedFids && !allowedFids.has(fid)) return;
        if (raw == null || raw === '') return;
        const num = Number(raw);
        if (!Number.isFinite(num)) return;
        if (num < gMin) gMin = num;
        if (num > gMax) gMax = num;
      });
    });
    if (!Number.isFinite(gMin) || !Number.isFinite(gMax)) {
      return { min: 0, max: 1 };
    }
    return { min: gMin, max: gMax };
  }

  function exploreColorForVal(ds, rawVal, scaleMin, scaleMax, stops, catColorMap) {
    if (rawVal == null || rawVal === '') return getMissingFill();
    if (ds && ds.valueType === 'categorical') {
      return (catColorMap && catColorMap[String(rawVal)]) || '#14b8a6';
    }
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return getMissingFill();
    const span = scaleMax - scaleMin;
    const t = span === 0 ? 0.5 : (num - scaleMin) / span;
    return quantizeColor(stops, t);
  }

  function hideExploreHoverTip() {
    const tip = $('explore-hover-tip');
    if (tip) tip.classList.add('hidden');
  }

  function showExploreHoverTip(clientX, clientY, html) {
    const tip = $('explore-hover-tip');
    if (!tip) return;
    tip.innerHTML = html;
    tip.classList.remove('hidden');
    const pad = 14;
    const tw = tip.offsetWidth || 200;
    const th = tip.offsetHeight || 80;
    let left = clientX + pad;
    let top = clientY + pad;
    if (left + tw > window.innerWidth - 10) left = Math.max(10, clientX - tw - pad);
    if (top + th > window.innerHeight - 10) top = Math.max(10, clientY - th - pad);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  async function openExploreView() {
    const curMode = currentGeoMode();
    if (state.view === 'database' || !curMode || curMode === 'geo') return;
    stopTimelinePlayback();
    closeToolbarPopovers();
    hideHoverCard(true);
    state.detailsOpen = false;
    state.exploreOpen = true;
    state._exploreReturnView = state.view;

    state.exploreState.geoLevel = curMode;
    state.exploreState.slots = [];
    state.exploreState.fromPeriod = '';
    state.exploreState.toPeriod = '';
    state.exploreState.corrIndId = '';
    state.exploreState.corrXPeriod = '';
    state.exploreState.corrYPeriod = '';
    state.exploreState.compareItems = [];
    state.exploreState.compareFromPeriod = '';
    state.exploreState.compareToPeriod = '';
    state.exploreState.compareGroupMenuOpen = '';
    state.exploreState.rcToPeriod = '';
    state.exploreState.rcFromPeriod = '';
    state.exploreState.rcSector = 'total';
    state.exploreState.rcSelectedStateFid = '';
    state.exploreState.trendsPinnedFid = '';
    state.exploreState.trendsTableSortCol = 'change';
    state.exploreState.trendsTableSortDir = 'desc';
    state.exploreState.trendsTableRegion = '';
    state.exploreState.trendsTableSearch = '';

    if (curMode === 'states') {
      state.exploreState.mode = state.exploreReportcardTest ? 'reportcard' : 'maps';
      state.exploreState.geoScope = '';
      state.exploreState.regionScope = '';
      const activeDs = activeDatasetForMode('states') || resolveFallbackIndicator('states');
      if (activeDs) state.exploreState.indId = activeDs.id;
    } else if (curMode === 'districts') {
      state.exploreState.mode = state.exploreReportcardTest ? 'reportcard' : 'maps';
      state.exploreState.geoScope = state.drilledState || state.stateFilter || '';
      state.exploreState.regionScope = '';
      const distDs = activeDatasetForMode('districts') || resolveFallbackIndicator('districts');
      if (distDs) state.exploreState.indId = distDs.id;
    } else if (curMode === 'constituencies') {
      state.exploreState.mode = 'maps';
      state.exploreState.geoScope = state.stateFilter || '';
      state.exploreState.regionScope = state.regionFilter || '';
      const constDs = activeDatasetForMode('constituencies') || resolveFallbackIndicator('constituencies');
      if (constDs) state.exploreState.indId = constDs.id;
    } else if (curMode === 'assembly') {
      state.exploreState.mode = 'maps';
      state.exploreState.geoScope = state.assemblyState || '';
      state.exploreState.regionScope = state.regionFilter || '';
      const asmDs = activeDatasetForMode('assembly') || resolveFallbackIndicator('assembly');
      if (asmDs) state.exploreState.indId = asmDs.id;
    }

    $('map-workspace').classList.add('hidden');
    $('map-controls-bar').classList.add('hidden');
    $('map-search-wrap').classList.add('hidden');
    $('export-png').classList.add('hidden');
    $('database-view').classList.add('hidden');
    if ($('explore-view')) $('explore-view').classList.remove('hidden');
    if ($('explore-view-btn')) $('explore-view-btn').classList.add('active');
    syncDetailsButtonState();

    await renderExplorePage();
  }

  function closeExploreView(restoreMap = true) {
    state.exploreOpen = false;
    hideExploreHoverTip();
    if ($('explore-view')) $('explore-view').classList.add('hidden');
    if ($('explore-view-btn')) $('explore-view-btn').classList.remove('active');
    if (restoreMap && state.view !== 'database') {
      $('map-workspace').classList.remove('hidden');
      $('map-controls-bar').classList.remove('hidden');
      $('map-search-wrap').classList.remove('hidden');
      $('export-png').classList.remove('hidden');
      syncDetailsButtonState();
      setTimeout(() => map && map.invalidateSize(), 20);
      renderActiveMapLayer(false);
    }
  }

  function formatExploreDelta(delta, ds) {
    if (delta == null || !Number.isFinite(delta)) return '—';
    return formatDatasetValue(delta, ds, true, 'abs_change');
  }

  function renderExploreTrendSvg(ds, periodsAsc, highlightedLabels, statePaths, pinnedSp = null) {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const pts = periodsAsc.map((p) => {
      const pMeta = getExplorePeriodMeta(ds, p.label);
      const vals = getExplorePeriodValuesMap(ds, p.label);
      const nums = [];
      statePaths.forEach((sp) => {
        const raw = vals[sp.fid];
        if (raw == null || raw === '') return;
        const n = Number(raw);
        if (Number.isFinite(n)) nums.push(n);
      });
      nums.sort((a, b) => a - b);
      const nat = (pMeta && pMeta.national_value != null && Number.isFinite(Number(pMeta.national_value)))
        ? Number(pMeta.national_value)
        : null;
      const sum = nums.length ? nums.reduce((s, x) => s + x, 0) : null;
      const mean = nums.length ? (sum / nums.length) : null;
      const primary = nat != null ? nat : (isSummableIndicator(ds) ? sum : mean);
      const minV = nums.length ? nums[0] : null;
      const maxV = nums.length ? nums[nums.length - 1] : null;
      const rawPin = pinnedSp ? vals[pinnedSp.fid] : null;
      const pinnedVal = (rawPin != null && rawPin !== '' && Number.isFinite(Number(rawPin))) ? Number(rawPin) : null;
      return {
        label: p.label,
        primary,
        primaryKind: nat != null ? 'National' : (isSummableIndicator(ds) ? 'Total' : 'State Avg'),
        pinnedName: pinnedSp ? pinnedSp.name : '',
        pinnedVal,
        mean,
        minV,
        maxV,
        count: nums.length,
        isMapped: highlightedLabels.includes(p.label)
      };
    }).filter((pt) => pt.primary != null || pt.pinnedVal != null);

    if (pts.length < 2) {
      return `<div class="explore-chart-note">Trend graph requires at least 2 numeric reporting periods (currently ${pts.length}).</div>`;
    }

    const W = 540;
    const H = 248;
    const padL = 62;
    const padR = 20;
    const padT = 20;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const allVals = [];
    pts.forEach((p) => {
      if (p.primary != null) allVals.push(p.primary);
      if (p.pinnedVal != null) allVals.push(p.pinnedVal);
    });
    let yMin = Math.min(...allVals);
    let yMax = Math.max(...allVals);
    if (yMin === yMax) {
      yMin -= 1;
      yMax += 1;
    } else {
      const margin = (yMax - yMin) * 0.14;
      yMin = yMin >= 0 ? Math.max(0, yMin - margin) : yMin - margin;
      yMax += margin;
    }

    const toX = (idx) => padL + (idx / Math.max(1, pts.length - 1)) * plotW;
    const toY = (val) => padT + (1 - (val - yMin) / Math.max(1e-9, yMax - yMin)) * plotH;

    const gridColor = isLight ? 'rgba(15,23,42,0.09)' : 'rgba(148,179,210,0.12)';
    const lblColor = isLight ? '#64748b' : '#9eb2c7';
    const lineColor = '#14b8a6';
    const pinColor = '#f59e0b';
    const areaFill = isLight ? 'rgba(20,184,166,0.14)' : 'rgba(20,184,166,0.18)';

    let gridHtml = '';
    for (let i = 0; i <= 4; i++) {
      const frac = i / 4;
      const yv = yMin + (yMax - yMin) * (1 - frac);
      const py = padT + plotH * frac;
      gridHtml += `<line x1="${padL}" y1="${py.toFixed(1)}" x2="${W - padR}" y2="${py.toFixed(1)}" stroke="${gridColor}" stroke-width="1"/>`;
      gridHtml += `<text x="${padL - 8}" y="${(py + 3.5).toFixed(1)}" text-anchor="end" fill="${lblColor}" font-size="10" font-family="var(--font-mono)">${escapeHtml(formatDatasetValue(yv, ds, true, 'value'))}</text>`;
    }

    const primCoords = [];
    const pinCoords = [];
    const xLabelStep = pts.length > 8 ? Math.ceil(pts.length / 6) : 1;
    let dotsHtml = '';
    const dotStroke = isLight ? '#ffffff' : '#0f1924';

    pts.forEach((p, idx) => {
      const cx = toX(idx);
      if (idx % xLabelStep === 0 || idx === pts.length - 1) {
        gridHtml += `<text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="${lblColor}" font-size="10" font-family="var(--font-mono)">${escapeHtml(p.label)}</text>`;
      }
      if (p.primary != null) {
        const cy = toY(p.primary);
        primCoords.push([cx, cy]);
        const r = p.isMapped ? 5 : 3.5;
        const fill = p.isMapped ? '#14b8a6' : (isLight ? '#0f172a' : '#e2e8f0');
        dotsHtml += `<circle class="explore-trend-pt" data-pt-idx="${idx}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${fill}" stroke="${dotStroke}" stroke-width="1.8" style="cursor:pointer"/>`;
      }
      if (p.pinnedVal != null) {
        const py = toY(p.pinnedVal);
        pinCoords.push([cx, py]);
        dotsHtml += `<circle class="explore-trend-pt is-pinned" data-pt-idx="${idx}" cx="${cx.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="${pinColor}" stroke="${dotStroke}" stroke-width="1.8" style="cursor:pointer"/>`;
      }
    });

    const linePath = primCoords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const areaPath = (!pinnedSp && primCoords.length >= 2)
      ? `${linePath} L${primCoords[primCoords.length - 1][0].toFixed(1)},${(padT + plotH).toFixed(1)} L${primCoords[0][0].toFixed(1)},${(padT + plotH).toFixed(1)} Z`
      : '';
    const pinLinePath = pinCoords.length >= 2
      ? pinCoords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
      : '';

    const svg = `
      <svg class="explore-svg-chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
        ${gridHtml}
        ${areaPath ? `<path d="${areaPath}" fill="${areaFill}" />` : ''}
        ${linePath ? `<path d="${linePath}" fill="none" stroke="${lineColor}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />` : ''}
        ${pinLinePath ? `<path d="${pinLinePath}" fill="none" stroke="${pinColor}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />` : ''}
        ${dotsHtml}
      </svg>`;
    return { svg, pts };
  }

  function renderExploreUpDownSvg(changes, ds) {
    if (!changes.length) {
      return '<div class="explore-chart-note">No overlapping states with numeric values in both periods.</div>';
    }
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const zeroColor = isLight ? 'rgba(15,23,42,0.28)' : 'rgba(148,179,210,0.35)';
    const textColor = isLight ? '#1e293b' : '#cbd5e1';

    const maxAbs = Math.max(...changes.map((c) => Math.abs(c.delta)), 1e-9);
    const hasNeg = changes.some((c) => c.delta < 0);
    const hasPos = changes.some((c) => c.delta > 0);

    const rowH = 21;
    const W = 560;
    const padL = 132;
    const padR = 86;
    const H = Math.max(120, changes.length * rowH + 22);
    const barAreaW = W - padL - padR;
    const zeroX = (hasNeg && hasPos) ? (padL + barAreaW * 0.45) : (hasNeg ? (padL + barAreaW) : padL);
    const scalePos = hasPos ? ((padL + barAreaW - zeroX) / maxAbs) : 0;
    const scaleNeg = hasNeg ? ((zeroX - padL) / maxAbs) : 0;

    let barsHtml = `<line x1="${zeroX.toFixed(1)}" y1="6" x2="${zeroX.toFixed(1)}" y2="${H - 8}" stroke="${zeroColor}" stroke-width="1.2" />`;
    changes.forEach((c, idx) => {
      const y = 10 + idx * rowH;
      const isUp = c.delta > 0;
      const isDown = c.delta < 0;
      const bw = isUp ? Math.max(2, c.delta * scalePos) : (isDown ? Math.max(2, Math.abs(c.delta) * scaleNeg) : 2);
      const bx = isDown ? (zeroX - bw) : zeroX;
      const fill = Math.abs(c.delta) <= 1e-9 ? zeroColor : getDeltaTextColor(c.delta, ds);
      const shortName = c.name.length > 18 ? `${c.name.slice(0, 17)}…` : c.name;
      const deltaTxt = formatExploreDelta(c.delta, ds);
      const lblX = isDown ? (padL + barAreaW + 8) : Math.min(W - 6, zeroX + bw + 6);

      barsHtml += `
        <g class="explore-updown-row" data-fid="${escapeHtml(c.fid)}" style="cursor:pointer">
          <rect x="0" y="${y - 2}" width="${W}" height="${rowH}" fill="transparent" />
          <text x="${padL - 8}" y="${y + 11.5}" text-anchor="end" fill="${textColor}" font-size="10.5" font-weight="500" font-family="var(--font-sans)">${escapeHtml(shortName)}</text>
          <rect x="${bx.toFixed(1)}" y="${y + 2}" width="${bw.toFixed(1)}" height="12" rx="3" fill="${fill}" opacity="0.88" />
          <text x="${(isDown ? (zeroX + 8) : lblX).toFixed(1)}" y="${y + 11.5}" text-anchor="start" fill="${fill}" font-size="10" font-weight="700" font-family="var(--font-mono)">${escapeHtml(deltaTxt)}</text>
        </g>`;
    });

    return `<svg class="explore-svg-chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${barsHtml}</svg>`;
  }

  function computePearsonAndRegression(points) {
    const n = points.length;
    if (n < 3) return null;
    const meanX = points.reduce((s, p) => s + p.x, 0) / n;
    const meanY = points.reduce((s, p) => s + p.y, 0) / n;
    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    points.forEach((p) => {
      const dx = p.x - meanX;
      const dy = p.y - meanY;
      sxx += dx * dx;
      syy += dy * dy;
      sxy += dx * dy;
    });
    if (sxx <= 1e-12 || syy <= 1e-12) return null;
    const r = sxy / Math.sqrt(sxx * syy);
    const slope = sxy / sxx;
    const intercept = meanY - slope * meanX;
    return { r, r2: r * r, slope, intercept, n, meanX, meanY };
  }

  function renderExploreScatterSvg(points, reg, dsX, dsY) {
    if (points.length < 3) {
      return '<div class="explore-chart-note">Select two numeric indicators with at least 3 matched states to visualize correlation.</div>';
    }
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const W = 580;
    const H = 310;
    const padL = 68;
    const padR = 24;
    const padT = 22;
    const padB = 46;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    let xMin = Math.min(...xs);
    let xMax = Math.max(...xs);
    let yMin = Math.min(...ys);
    let yMax = Math.max(...ys);
    const xPad = (xMax - xMin || 1) * 0.1;
    const yPad = (yMax - yMin || 1) * 0.12;
    xMin -= xPad; xMax += xPad;
    yMin -= yPad; yMax += yPad;

    const toX = (v) => padL + ((v - xMin) / Math.max(1e-9, xMax - xMin)) * plotW;
    const toY = (v) => padT + (1 - (v - yMin) / Math.max(1e-9, yMax - yMin)) * plotH;

    const gridColor = isLight ? 'rgba(15,23,42,0.09)' : 'rgba(148,179,210,0.12)';
    const lblColor = isLight ? '#64748b' : '#9eb2c7';
    const dotFill = '#14b8a6';
    const regColor = isLight ? '#0f766e' : '#5eead4';

    let gridHtml = '';
    for (let i = 0; i <= 4; i++) {
      const frac = i / 4;
      const yv = yMin + (yMax - yMin) * (1 - frac);
      const py = padT + plotH * frac;
      gridHtml += `<line x1="${padL}" y1="${py.toFixed(1)}" x2="${W - padR}" y2="${py.toFixed(1)}" stroke="${gridColor}" stroke-width="1"/>`;
      gridHtml += `<text x="${padL - 8}" y="${(py + 3.5).toFixed(1)}" text-anchor="end" fill="${lblColor}" font-size="9.5" font-family="var(--font-mono)">${escapeHtml(formatDatasetValue(yv, dsY, true, 'value'))}</text>`;

      const xv = xMin + (xMax - xMin) * frac;
      const px = padL + plotW * frac;
      gridHtml += `<line x1="${px.toFixed(1)}" y1="${padT}" x2="${px.toFixed(1)}" y2="${padT + plotH}" stroke="${gridColor}" stroke-width="1"/>`;
      gridHtml += `<text x="${px.toFixed(1)}" y="${H - 24}" text-anchor="middle" fill="${lblColor}" font-size="9.5" font-family="var(--font-mono)">${escapeHtml(formatDatasetValue(xv, dsX, true, 'value'))}</text>`;
    }

    gridHtml += `<text x="${(padL + plotW / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${lblColor}" font-size="10.5" font-weight="600" font-family="var(--font-sans)">${escapeHtml(indDisplayName(dsX))}</text>`;

    let regHtml = '';
    if (reg) {
      const x1 = xMin;
      const y1 = Math.max(yMin, Math.min(yMax, reg.slope * x1 + reg.intercept));
      const x2 = xMax;
      const y2 = Math.max(yMin, Math.min(yMax, reg.slope * x2 + reg.intercept));
      regHtml = `<line x1="${toX(x1).toFixed(1)}" y1="${toY(y1).toFixed(1)}" x2="${toX(x2).toFixed(1)}" y2="${toY(y2).toFixed(1)}" stroke="${regColor}" stroke-width="1.8" stroke-dasharray="5 4" opacity="0.85"/>`;
    }

    const rankedLabels = points.slice().sort((a, b) => (Math.abs(b.x - (xMin + xMax) / 2) / (xMax - xMin) + Math.abs(b.y - (yMin + yMax) / 2) / (yMax - yMin)) - (Math.abs(a.x - (xMin + xMax) / 2) / (xMax - xMin) + Math.abs(a.y - (yMin + yMax) / 2) / (yMax - yMin)));
    const placedBoxes = [];
    let lblHtml = '';
    rankedLabels.slice(0, 12).forEach((pt) => {
      const px = toX(pt.x);
      const py = toY(pt.y);
      const codeTxt = pt.code || pt.name.slice(0, 8);
      const bw = codeTxt.length * 6 + 6;
      const box = { left: px + 6, top: py - 12, right: px + 6 + bw, bottom: py + 2 };
      if (box.right > W - 8 || box.top < padT) return;
      if (placedBoxes.some((b) => rectOverlaps(b, box))) return;
      placedBoxes.push(box);
      lblHtml += `<text x="${(px + 7).toFixed(1)}" y="${(py - 3).toFixed(1)}" fill="${lblColor}" font-size="9.5" font-weight="600" font-family="var(--font-sans)">${escapeHtml(codeTxt)}</text>`;
    });

    const dotsHtml = points.map((pt, idx) => `
      <circle class="explore-scatter-pt" data-sc-idx="${idx}" cx="${toX(pt.x).toFixed(1)}" cy="${toY(pt.y).toFixed(1)}" r="5" fill="${dotFill}" fill-opacity="0.84" stroke="${isLight ? '#ffffff' : '#0f1924'}" stroke-width="1.5" style="cursor:pointer"/>`).join('');

    return `
      <svg class="explore-svg-chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
        ${gridHtml}
        ${regHtml}
        ${dotsHtml}
        ${lblHtml}
      </svg>`;
  }

  const EXPLORE_CMP_PALETTE = ['#14b8a6', '#f59e0b', '#8b5cf6', '#38bdf8', '#f472b6', '#a3e635', '#fb7185', '#2dd4bf', '#c084fc', '#fbbf24'];

  function computeExploreStateRankMap(ds, periodLabel, statePaths) {
    const vals = getExplorePeriodValuesMap(ds, periodLabel);
    const items = [];
    statePaths.forEach((sp) => {
      const raw = vals[sp.fid];
      if (raw == null || raw === '') return;
      const n = Number(raw);
      if (Number.isFinite(n)) items.push({ fid: sp.fid, val: n });
    });
    items.sort((a, b) => b.val - a.val);
    const ranks = {};
    items.forEach((it, idx) => {
      ranks[it.fid] = { rank: idx + 1, total: items.length };
    });
    return ranks;
  }

  function renderExploreCompareTrajectorySvg(ds, periodsAsc, seriesList, allIndiaSeries) {
    if (periodsAsc.length < 2) {
      return '<div class="explore-chart-note">Trajectory comparison requires at least 2 reporting periods.</div>';
    }
    const validSeries = seriesList.filter((s) => s.points.some((v) => v != null));
    if (!validSeries.length) {
      return '<div class="explore-chart-note">No historical numeric values found for the selected states.</div>';
    }
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const W = 560;
    const H = 264;
    const padL = 62;
    const padR = 20;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const allVals = [];
    validSeries.forEach((s) => s.points.forEach((v) => { if (v != null && Number.isFinite(v)) allVals.push(v); }));
    if (allIndiaSeries) allIndiaSeries.forEach((v) => { if (v != null && Number.isFinite(v)) allVals.push(v); });
    if (!allVals.length) return '<div class="explore-chart-note">No numeric values available across periods.</div>';

    let yMin = Math.min(...allVals);
    let yMax = Math.max(...allVals);
    if (yMin === yMax) { yMin -= 1; yMax += 1; }
    else {
      const margin = (yMax - yMin) * 0.12;
      yMin = yMin >= 0 ? Math.max(0, yMin - margin) : yMin - margin;
      yMax += margin;
    }

    const toX = (idx) => padL + (idx / Math.max(1, periodsAsc.length - 1)) * plotW;
    const toY = (val) => padT + (1 - (val - yMin) / Math.max(1e-9, yMax - yMin)) * plotH;
    const gridColor = isLight ? 'rgba(15,23,42,0.09)' : 'rgba(148,179,210,0.12)';
    const lblColor = isLight ? '#64748b' : '#9eb2c7';
    const dotStroke = isLight ? '#ffffff' : '#0f1924';

    let gridHtml = '';
    for (let i = 0; i <= 4; i++) {
      const frac = i / 4;
      const yv = yMin + (yMax - yMin) * (1 - frac);
      const py = padT + plotH * frac;
      gridHtml += `<line x1="${padL}" y1="${py.toFixed(1)}" x2="${W - padR}" y2="${py.toFixed(1)}" stroke="${gridColor}" stroke-width="1"/>`;
      gridHtml += `<text x="${padL - 8}" y="${(py + 3.5).toFixed(1)}" text-anchor="end" fill="${lblColor}" font-size="10" font-family="var(--font-mono)">${escapeHtml(formatDatasetValue(yv, ds, true, 'value'))}</text>`;
    }
    const xStep = periodsAsc.length > 8 ? Math.ceil(periodsAsc.length / 6) : 1;
    periodsAsc.forEach((p, idx) => {
      if (idx % xStep === 0 || idx === periodsAsc.length - 1) {
        gridHtml += `<text x="${toX(idx).toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="${lblColor}" font-size="10" font-family="var(--font-mono)">${escapeHtml(p.label)}</text>`;
      }
    });

    let refHtml = '';
    if (allIndiaSeries && allIndiaSeries.some((v) => v != null)) {
      const refSegs = [];
      let cur = [];
      allIndiaSeries.forEach((v, idx) => {
        if (v != null && Number.isFinite(v)) cur.push([toX(idx), toY(v)]);
        else if (cur.length) { refSegs.push(cur); cur = []; }
      });
      if (cur.length) refSegs.push(cur);
      refSegs.forEach((seg) => {
        const d = seg.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
        refHtml += `<path d="${d}" fill="none" stroke="${lblColor}" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.7" />`;
      });
    }

    const ptMeta = [];
    let linesHtml = '';
    let dotsHtml = '';
    validSeries.forEach((s) => {
      const segs = [];
      let cur = [];
      s.points.forEach((v, idx) => {
        if (v != null && Number.isFinite(v)) {
          const cx = toX(idx);
          const cy = toY(v);
          cur.push([cx, cy]);
          const metaIdx = ptMeta.length;
          ptMeta.push({ name: s.name, color: s.color, period: periodsAsc[idx].label, value: v });
          dotsHtml += `<circle class="explore-cmp-pt" data-cmp-pt="${metaIdx}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.2" fill="${s.color}" stroke="${dotStroke}" stroke-width="1.6" style="cursor:pointer"/>`;
        } else if (cur.length) {
          segs.push(cur);
          cur = [];
        }
      });
      if (cur.length) segs.push(cur);
      segs.forEach((seg) => {
        const d = seg.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
        linesHtml += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />`;
      });
    });

    return {
      svg: `<svg class="explore-svg-chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${gridHtml}${refHtml}${linesHtml}${dotsHtml}</svg>`,
      ptMeta
    };
  }

  function renderExploreCompareBarsSvg(rows, ds, showDelta) {
    if (!rows.length) return '<div class="explore-chart-note">No numeric values for the selected period.</div>';
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const textColor = isLight ? '#1e293b' : '#cbd5e1';
    const trackColor = isLight ? 'rgba(15,23,42,0.06)' : 'rgba(148,179,210,0.08)';
    const maxVal = Math.max(...rows.map((r) => Math.abs(r.val || 0)), 1e-9);
    const rowH = rows.length <= 4 ? 38 : 26;
    const W = 540;
    const padL = 136;
    const padR = showDelta ? 150 : 90;
    const barMaxW = W - padL - padR;
    const H = Math.max(120, rows.length * rowH + 18);

    const barsHtml = rows.map((r, idx) => {
      const y = 10 + idx * rowH;
      const bw = r.val != null ? Math.max(4, (Math.abs(r.val) / maxVal) * barMaxW) : 0;
      const shortName = r.name.length > 18 ? `${r.name.slice(0, 17)}…` : r.name;
      const valTxt = r.val != null ? formatDatasetValue(r.val, ds, true, 'value') : 'No data';
      const deltaTxt = (showDelta && r.delta != null) ? ` (${formatExploreDelta(r.delta, ds)})` : '';
      const deltaColor = r.delta != null ? getDeltaTextColor(r.delta, ds) : textColor;
      const barH = rows.length <= 4 ? 16 : 13;
      const ty = y + (rowH * 0.56);
      return `
        <g class="explore-cmp-bar-row" data-fid="${escapeHtml(r.fid)}" style="cursor:pointer">
          <rect x="0" y="${y - 2}" width="${W}" height="${rowH}" fill="transparent" />
          <text x="${padL - 8}" y="${ty.toFixed(1)}" text-anchor="end" fill="${textColor}" font-size="11" font-weight="600" font-family="var(--font-sans)">${escapeHtml(shortName)}</text>
          <rect x="${padL}" y="${(y + (rowH - barH) / 2 - 2).toFixed(1)}" width="${barMaxW}" height="${barH}" rx="4" fill="${trackColor}" />
          ${bw > 0 ? `<rect x="${padL}" y="${(y + (rowH - barH) / 2 - 2).toFixed(1)}" width="${bw.toFixed(1)}" height="${barH}" rx="4" fill="${r.color}" opacity="0.9" />` : ''}
          <text x="${(padL + barMaxW + 8).toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="start" fill="${textColor}" font-size="10.5" font-weight="700" font-family="var(--font-mono)">${escapeHtml(valTxt)}<tspan fill="${deltaColor}">${escapeHtml(deltaTxt)}</tspan></text>
        </g>`;
    }).join('');

    return `<svg class="explore-svg-chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${barsHtml}</svg>`;
  }

  function summarizeExploreGroupStats(groupPaths, ds, toVals, fromVals, multiPeriod, isCat, summable, indiaVal) {
    const valsTo = [];
    const valsFrom = [];
    const items = [];
    groupPaths.forEach((sp) => {
      const vTo = toVals[sp.fid];
      const vFrom = fromVals[sp.fid];
      const nTo = (vTo != null && vTo !== '' && Number.isFinite(Number(vTo))) ? Number(vTo) : null;
      const nFrom = (vFrom != null && vFrom !== '' && Number.isFinite(Number(vFrom))) ? Number(vFrom) : null;
      if (nTo != null) {
        valsTo.push(nTo);
        items.push({ fid: sp.fid, name: sp.name, val: nTo, delta: (nFrom != null ? nTo - nFrom : null) });
      }
      if (nFrom != null) valsFrom.push(nFrom);
    });
    items.sort((a, b) => b.val - a.val);
    const sumTo = valsTo.reduce((s, x) => s + x, 0);
    const sumFrom = valsFrom.reduce((s, x) => s + x, 0);
    const statTo = valsTo.length ? (summable ? sumTo : sumTo / valsTo.length) : null;
    const statFrom = valsFrom.length ? (summable ? sumFrom : sumFrom / valsFrom.length) : null;
    const delta = (multiPeriod && !isCat && statTo != null && statFrom != null) ? (statTo - statFrom) : null;
    const vsIndiaText = (!isCat && statTo != null && indiaVal != null)
      ? (summable && indiaVal > 0
        ? `${stripTrailingZeros(((statTo / indiaVal) * 100).toFixed(1))}% of India total`
        : `${formatExploreDelta(statTo - indiaVal, ds)} vs India Avg`)
      : `${valsTo.length}/${groupPaths.length} states`;
    return {
      reportingCount: valsTo.length,
      totalStates: groupPaths.length,
      statTo,
      statFrom,
      delta,
      vsIndiaText,
      top: items[0] || null,
      low: items.length ? items[items.length - 1] : null
    };
  }

  function getExploreBackLabel() {
    const rv = state._exploreReturnView || state.view || 'map';
    if (rv === 'districts') return 'Districts';
    if (rv === 'constituencies') return 'Constituencies';
    if (rv === 'assembly') return 'Assembly';
    return 'India Map';
  }

  function buildExploreIndOptionsHtml(indList, selectedId) {
    const byCat = new Map();
    (indList || []).forEach((item) => {
      const cat = item.category || 'Other';
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(item);
    });
    return Array.from(byCat.entries()).map(([cat, list]) => `
      <optgroup label="${escapeHtml(cat)}">
        ${list.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === selectedId ? 'selected' : ''}>${escapeHtml(indDisplayName(item))}</option>`).join('')}
      </optgroup>`).join('');
  }

  function buildExploreSectorHtml(ds) {
    const sibs = getStateVariantSiblings(ds);
    const hasSectorVariants = ['total', 'urban', 'rural'].filter((k) => Boolean(sibs.variants[k])).length > 1;
    const activeVariantKey = parseIndicatorVariant(ds).variant || 'total';
    const html = hasSectorVariants ? `
      <div class="segmented" id="explore-sector-group" role="group" aria-label="Sector">
        ${['total', 'urban', 'rural'].map((vk) => {
          const target = sibs.variants[vk];
          const lbl = vk.charAt(0).toUpperCase() + vk.slice(1);
          return `<button type="button" class="seg-btn ${vk === activeVariantKey ? 'active' : ''}" data-exp-variant="${vk}" ${target ? '' : 'disabled'}>${lbl}</button>`;
        }).join('')}
      </div>` : '';
    return { sibs, html };
  }

  function buildExploreLegendHtml(ds, isCat, globalScale, stops) {
    if (isCat) return '';
    return `
      <div class="explore-shared-legend">
        <span>${escapeHtml(formatDatasetValue(globalScale.min, ds, true, 'value'))}</span>
        <div class="explore-legend-ramp" style="grid-template-columns:repeat(${stops.length},1fr)">
          ${stops.map((c) => `<span style="background:${escapeHtml(c)}"></span>`).join('')}
        </div>
        <span>${escapeHtml(formatDatasetValue(globalScale.max, ds, true, 'value'))}</span>
      </div>`;
  }

  function buildExploreTopbarHtml({ geoLevel, expMode, ds, legendHtml, eyebrow, geoSelectHtml = '', sectorHtml = '', indOptionsHtml = '', customTitle = '', indSelectHtml = '' }) {
    const cmpLabel = geoLevel === 'states'
      ? 'Compare States'
      : (geoLevel === 'districts' ? 'Compare Districts' : 'Compare Seats');
    const levelBtns = ['states', 'districts', 'constituencies', 'assembly'].map((lvl) => {
      const lm = EXPLORE_LEVEL_META[lvl];
      return `<button type="button" class="seg-btn ${geoLevel === lvl ? 'active' : ''}" data-exp-level="${lvl}">${escapeHtml(lm.label)}</button>`;
    }).join('');
    const showReportcardTab = Boolean(state.exploreReportcardTest && (geoLevel === 'states' || geoLevel === 'districts'));
    const modeBtnsHtml = `
      ${showReportcardTab ? `<button type="button" class="seg-btn ${expMode === 'reportcard' ? 'active' : ''}" data-exp-mode="reportcard">Reportcard</button>` : ''}
      <button type="button" class="seg-btn ${expMode === 'maps' ? 'active' : ''}" data-exp-mode="maps">Trends</button>
      <button type="button" class="seg-btn ${expMode === 'compare' ? 'active' : ''}" data-exp-mode="compare">${escapeHtml(cmpLabel)}</button>`;
    const titleStr = customTitle || indDisplayName(ds);
    const rightIndHtml = indSelectHtml || `<select class="explore-select" id="explore-ind-select" aria-label="Primary indicator" title="${escapeHtml(titleStr)}">${indOptionsHtml}</select>`;
    return `
      <div class="explore-topbar">
        <div class="explore-tb-row1">
          <div class="explore-tb-nav">
            <button type="button" class="btn btn-sm btn-ghost" id="explore-back-btn">← Back to ${escapeHtml(getExploreBackLabel())}</button>
            <div class="explore-mode-seg" role="group" aria-label="Map level">${levelBtns}</div>
            <div class="explore-mode-seg" role="group" aria-label="Explore mode">${modeBtnsHtml}</div>
          </div>
          ${legendHtml || '<div class="explore-shared-legend" style="visibility:hidden"></div>'}
        </div>
        <div class="explore-tb-row2">
          <div class="explore-title-block">
            <span class="explore-eyebrow" title="${escapeHtml(eyebrow)}">${escapeHtml(eyebrow)}</span>
            <h1 class="explore-title" title="${escapeHtml(titleStr)}">${escapeHtml(titleStr)}</h1>
          </div>
          <div class="explore-controls">
            ${geoSelectHtml}
            ${sectorHtml}
            ${rightIndHtml}
          </div>
        </div>
      </div>`;
  }

  async function ensureExploreLevelAssets(geoLevel, geoScope = '') {
    const tasks = [ensureScriptData('states'), ensureModeIndicatorsLoaded(geoLevel)];
    if (geoLevel === 'districts') {
      tasks.push(ensureScriptData('districts'));
    } else if (geoLevel === 'constituencies') {
      tasks.push(ensureScriptData('constituencies'), ensureScriptData('constituencies_pre2008'));
    } else if (geoLevel === 'assembly') {
      tasks.push(geoScope ? ensureAssemblyStateData(geoScope) : ensureScriptData('assembly_india'));
    }
    await Promise.all(tasks);
  }

  function resolveExploreGeoSelectHtml(geoLevel, geoScope, regionScope) {
    if (geoLevel === 'states') {
      const allGeoNames = getExploreStatePaths().map((s) => s.name).sort((a, b) => a.localeCompare(b));
      const opts = `<option value="" selected>All India (States &amp; UTs)</option>` +
        `<optgroup label="State Districts (${allGeoNames.length})">` +
        allGeoNames.map((nm) => `<option value="dist::${escapeHtml(nm)}">${escapeHtml(nm)} (Districts)</option>`).join('') +
        `</optgroup>`;
      return `<select class="explore-select" id="explore-geo-select" aria-label="Select Country or State Districts">${opts}</select>`;
    }
    if (geoLevel === 'districts') {
      const allGeoNames = getExploreStatePaths().map((s) => s.name).sort((a, b) => a.localeCompare(b));
      const curKey = geoScope ? canonicalStateKey(geoScope) : '';
      const opts = `<option value="" ${!curKey ? 'selected' : ''}>All India (Districts)</option>` +
        `<optgroup label="State Districts (${allGeoNames.length})">` +
        allGeoNames.map((nm) => `<option value="st::${escapeHtml(nm)}" ${curKey === canonicalStateKey(nm) ? 'selected' : ''}>${escapeHtml(nm)} (Districts)</option>`).join('') +
        `</optgroup>`;
      return `<select class="explore-select" id="explore-geo-select" aria-label="Select All India or State Districts">${opts}</select>`;
    }
    if (geoLevel === 'constituencies') {
      const allGeoNames = getExploreStatePaths().map((s) => s.name).sort((a, b) => a.localeCompare(b));
      const curKey = geoScope ? canonicalStateKey(geoScope) : '';
      const opts = `<option value="" ${!curKey && !regionScope ? 'selected' : ''}>All India (543 Seats)</option>` +
        `<optgroup label="Regions">` +
        CONSTITUENCY_REGIONS.map((r) => `<option value="reg::${escapeHtml(r.name)}" ${!curKey && regionScope === r.name ? 'selected' : ''}>${escapeHtml(r.name)}</option>`).join('') +
        `</optgroup>` +
        `<optgroup label="States &amp; UTs (${allGeoNames.length})">` +
        allGeoNames.map((nm) => `<option value="st::${escapeHtml(nm)}" ${curKey === canonicalStateKey(nm) ? 'selected' : ''}>${escapeHtml(nm)}</option>`).join('') +
        `</optgroup>`;
      return `<select class="explore-select" id="explore-geo-select" aria-label="Select India, Region, or State">${opts}</select>`;
    }
    if (geoLevel === 'assembly') {
      const acStates = getAssemblyMetaList().slice().sort((a, b) => a.state.localeCompare(b.state));
      const curKey = geoScope ? canonicalStateKey(geoScope) : '';
      const asmRegs = geoScope ? getAssemblyRegionDefs(geoScope) : [];
      let opts = `<option value="" ${!curKey ? 'selected' : ''}>All India Assembly</option>`;
      if (asmRegs.length) {
        opts += `<optgroup label="${escapeHtml(geoScope)} Regions">` +
          asmRegs.map((r) => `<option value="asmreg::${escapeHtml(geoScope)}::${escapeHtml(r.name)}" ${regionScope === r.name ? 'selected' : ''}>${escapeHtml(geoScope)} · ${escapeHtml(r.name)}</option>`).join('') +
          `</optgroup>`;
      }
      opts += `<optgroup label="States &amp; UTs (${acStates.length})">` +
        acStates.map((m) => `<option value="st::${escapeHtml(m.state)}" ${curKey === canonicalStateKey(m.state) && !regionScope ? 'selected' : ''}>${escapeHtml(m.state)} (${m.totalSeats})</option>`).join('') +
        `</optgroup>`;
      return `<select class="explore-select" id="explore-geo-select" aria-label="Select Assembly State or Region">${opts}</select>`;
    }
    return '';
  }

  function getExploreScopePathsForLevel(geoLevel, geoScope, regionScope, periodLabel = '') {
    if (geoLevel === 'states') return getExploreStatePaths();
    if (geoLevel === 'districts') return getExploreDistrictPaths(geoScope);
    if (geoLevel === 'constituencies') {
      const delim = (periodLabel && isPre2008Period(periodLabel)) ? 'pre2008' : 'modern';
      return getExploreConstituencyPaths(geoScope, regionScope, delim);
    }
    if (geoLevel === 'assembly') return getExploreAssemblyPaths(geoScope, regionScope);
    return [];
  }

  function getExploreScopePeriodsAsc(ds, geoLevel, geoScope, regionScope, scopePaths) {
    if (!ds) return [];
    if (geoLevel === 'states') return getExplorePeriodsAsc(ds);
    const rawPeriods = (ds.series && Array.isArray(ds.series.periods))
      ? ds.series.periods
      : (Array.isArray(ds.periods) ? ds.periods : []);
    const scopeFids = new Set((scopePaths || []).map((p) => p.fid));
    const dedup = new Map();
    rawPeriods.forEach((p) => {
      if (!p || !p.label) return;
      if (geoLevel === 'assembly' && geoScope && p.is_latest_composite) return;
      let hasData = false;
      if (p.values) {
        let checkSet = scopeFids;
        if (geoLevel === 'constituencies' && isPre2008Period(p.label)) {
          const prePaths = getExploreConstituencyPaths(geoScope, regionScope, 'pre2008');
          checkSet = new Set(prePaths.map((x) => x.fid));
        }
        for (const fid of checkSet) {
          const v = p.values[fid];
          if (v != null && v !== '') {
            hasData = true;
            break;
          }
        }
      } else {
        hasData = (p.matched_count == null || p.matched_count > 0) && (p.count == null || p.count > 0);
      }
      if (!hasData) return;
      const lbl = String(p.label);
      const sVal = Number(p.sort) || 0;
      const prev = dedup.get(lbl);
      if (!prev || sVal > prev.sort) {
        dedup.set(lbl, { label: lbl, sort: sVal, isLatestComposite: Boolean(p.is_latest_composite) });
      }
    });
    return Array.from(dedup.values()).sort((a, b) => {
      if (a.label === 'Static' && b.label !== 'Static') return 1;
      if (b.label === 'Static' && a.label !== 'Static') return -1;
      if (a.isLatestComposite && !b.isLatestComposite) return 1;
      if (b.isLatestComposite && !a.isLatestComposite) return -1;
      if (a.sort !== b.sort) return a.sort - b.sort;
      return a.label.localeCompare(b.label);
    });
  }

  function wireExploreCommonTopbarEvents(shell, ds, sibs) {
    if ($('explore-back-btn')) $('explore-back-btn').addEventListener('click', () => closeExploreView(true));
    shell.querySelectorAll('[data-exp-level]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextLevel = btn.dataset.expLevel;
        if (!nextLevel || nextLevel === state.exploreState.geoLevel) return;
        const prevDs = ds;
        let nextGeo = state.exploreState.geoScope || '';
        if (nextLevel === 'states') {
          nextGeo = '';
        } else if (nextLevel === 'assembly' && nextGeo && !getAssemblyMetaItem(nextGeo)) {
          nextGeo = '';
        }
        await ensureExploreLevelAssets(nextLevel, nextGeo);
        const nextList = datasetsForMode(nextLevel);
        const matched = findMatchingIndicatorAcrossLevels(prevDs, nextList);
        state.exploreState.geoLevel = nextLevel;
        state.exploreState.geoScope = nextGeo;
        state.exploreState.regionScope = '';
        state.exploreState.indId = (matched && matched.id) || (activeDatasetForMode(nextLevel) || nextList[0] || {}).id || '';
        if (nextLevel === 'states') {
          if (state.exploreState.compareBy !== 'states' && state.exploreState.compareBy !== 'region') {
            state.exploreState.compareBy = 'states';
          }
        } else {
          if (state.exploreState.mode === 'reportcard' && !(state.exploreReportcardTest && nextLevel === 'districts')) {
            state.exploreState.mode = 'maps';
          }
          state.exploreState.compareBy = 'items';
        }
        state.exploreState.rcSelectedStateFid = '';
        state.exploreState.slots = [];
        state.exploreState.fromPeriod = '';
        state.exploreState.toPeriod = '';
        state.exploreState.corrIndId = '';
        state.exploreState.corrXPeriod = '';
        state.exploreState.corrYPeriod = '';
        state.exploreState.compareItems = [];
        state.exploreState.compareItemGroupA = '';
        state.exploreState.compareItemGroupB = '';
        state.exploreState.compareFromPeriod = '';
        state.exploreState.compareToPeriod = '';
        state.exploreState.compareGroupMenuOpen = '';
        await renderExplorePage();
      });
    });
    shell.querySelectorAll('[data-exp-mode]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.exploreState.compareGroupMenuOpen = '';
        state.exploreState.mode = btn.dataset.expMode;
        if (state.exploreState.geoLevel === 'states' && state.exploreState.mode === 'compare') {
          const stList = datasetsForMode('states');
          const matchedSt = findMatchingIndicatorAcrossLevels(ds, stList);
          if (matchedSt) state.exploreState.indId = matchedSt.id;
        }
        state.exploreState.compareFromPeriod = '';
        state.exploreState.compareToPeriod = '';
        await renderExplorePage();
      });
    });
    if ($('explore-geo-select')) {
      $('explore-geo-select').addEventListener('change', async (e) => {
        const val = String(e.target.value || '');
        const prevDs = ds;
        let nextLevel = state.exploreState.geoLevel || 'states';
        let nextGeo = '';
        let nextReg = '';
        if (val.startsWith('dist::')) {
          nextLevel = 'districts';
          nextGeo = val.slice(6);
        } else if (val.startsWith('st::')) {
          nextGeo = val.slice(4);
        } else if (val.startsWith('reg::')) {
          nextReg = val.slice(5);
        } else if (val.startsWith('asmreg::')) {
          const parts = val.slice(8).split('::');
          nextGeo = parts[0] || '';
          nextReg = parts.slice(1).join('::');
        }
        const levelChanged = nextLevel !== state.exploreState.geoLevel;
        state.exploreState.geoLevel = nextLevel;
        state.exploreState.geoScope = nextGeo;
        state.exploreState.regionScope = nextReg;
        state.exploreState.rcSelectedStateFid = '';
        await ensureExploreLevelAssets(nextLevel, nextGeo);
        if (levelChanged || (prevDs && prevDs.mode !== nextLevel)) {
          const nextList = datasetsForMode(nextLevel);
          const matched = findMatchingIndicatorAcrossLevels(prevDs, nextList);
          const pref = nextList.find((d) => (d.periods || []).length >= 2);
          state.exploreState.indId = (matched && matched.id) || (activeDatasetForMode(nextLevel) || pref || nextList[0] || {}).id || '';
        }
        state.exploreState.slots = [];
        state.exploreState.fromPeriod = '';
        state.exploreState.toPeriod = '';
        state.exploreState.corrIndId = '';
        state.exploreState.corrXPeriod = '';
        state.exploreState.corrYPeriod = '';
        state.exploreState.compareItems = [];
        state.exploreState.compareItemGroupA = '';
        state.exploreState.compareItemGroupB = '';
        state.exploreState.compareFromPeriod = '';
        state.exploreState.compareToPeriod = '';
        await renderExplorePage();
      });
    }
    if ($('explore-ind-select')) {
      $('explore-ind-select').addEventListener('change', async (e) => {
        state.exploreState.indId = e.target.value;
        state.exploreState.slots = [];
        state.exploreState.fromPeriod = '';
        state.exploreState.toPeriod = '';
        state.exploreState.corrXPeriod = '';
        state.exploreState.compareFromPeriod = '';
        state.exploreState.compareToPeriod = '';
        state.exploreState.trendsTableSortCol = 'change';
        state.exploreState.trendsTableSortDir = 'desc';
        await renderExplorePage();
      });
    }
    shell.querySelectorAll('[data-exp-variant]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = sibs.variants[btn.dataset.expVariant];
        if (!target) return;
        state.exploreState.indId = target.id;
        await renderExplorePage();
      });
    });
  }

  function resolveCompareScopeGroups(geoLevel, geoScope, allPaths) {
    if (geoLevel === 'constituencies' && !geoScope) {
      return CONSTITUENCY_REGIONS.map((r) => {
        const sSet = new Set(r.states.map((s) => canonicalStateKey(s)));
        return {
          key: r.name,
          label: r.name,
          paths: allPaths.filter((p) => sSet.has(canonicalStateKey(p.parentState)))
        };
      }).filter((g) => g.paths.length > 0);
    }
    if (geoLevel === 'assembly' && geoScope) {
      const asmRegs = getAssemblyRegionDefs(geoScope);
      if (asmRegs.length) {
        return asmRegs.map((r) => {
          const cSet = new Set(r.constituencies.map((c) => normText(c)));
          return {
            key: r.name,
            label: `${geoScope} · ${r.name}`,
            paths: allPaths.filter((p) => cSet.has(normText(p.name)))
          };
        }).filter((g) => g.paths.length > 0);
      }
    }
    const bySt = new Map();
    allPaths.forEach((p) => {
      const st = p.parentState || '';
      if (!st) return;
      if (!bySt.has(st)) bySt.set(st, []);
      bySt.get(st).push(p);
    });
    if (bySt.size < 2) return [];
    return Array.from(bySt.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([st, paths]) => ({ key: st, label: st, paths }));
  }

  function renderExploreCategoricalAnalysisHtml(ds, periodsAsc, fromP, toP, geoLevel, geoScope, regionScope, scopePaths, catColorMap, lvlMeta) {
    const getSlotPaths = (pLbl) => (geoLevel === 'constituencies' && isPre2008Period(pLbl))
      ? getExploreConstituencyPaths(geoScope, regionScope, 'pre2008')
      : scopePaths;
    const tallyPeriod = (pLbl) => {
      const vm = getExplorePeriodValuesMap(ds, pLbl);
      const pts = getSlotPaths(pLbl);
      const counts = {};
      let matched = 0;
      pts.forEach((sp) => {
        const raw = vm[sp.fid];
        if (raw == null || raw === '') return;
        const k = String(raw);
        counts[k] = (counts[k] || 0) + 1;
        matched++;
      });
      return { counts, matched, total: pts.length };
    };

    const toTally = tallyPeriod(toP);
    const hasMulti = periodsAsc.length >= 2 && fromP !== toP;
    const fromTally = hasMulti ? tallyPeriod(fromP) : null;
    const allKeys = Array.from(new Set([
      ...Object.keys(toTally.counts),
      ...(fromTally ? Object.keys(fromTally.counts) : [])
    ]));
    const rows = allKeys.map((k) => {
      const toC = toTally.counts[k] || 0;
      const fromC = fromTally ? (fromTally.counts[k] || 0) : null;
      const diff = fromC != null ? (toC - fromC) : null;
      const share = toTally.matched > 0 ? (toC / toTally.matched) * 100 : 0;
      return { key: k, toC, fromC, diff, share, color: (catColorMap && catColorMap[k]) || '#14b8a6' };
    }).sort((a, b) => b.toC - a.toC || a.key.localeCompare(b.key));

    const leader = rows[0] || null;
    const runner = rows[1] || null;
    const gainers = rows.slice().filter((r) => r.diff != null).sort((a, b) => b.diff - a.diff);
    const topGain = gainers[0] && gainers[0].diff > 0 ? gainers[0] : null;
    const maxCount = Math.max(1, ...rows.map((r) => r.toC));

    const fromOpts = periodsAsc.map((p) => `<option value="${escapeHtml(p.label)}" ${p.label === fromP ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('');
    const toOpts = periodsAsc.map((p) => `<option value="${escapeHtml(p.label)}" ${p.label === toP ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('');

    const tableRowsHtml = rows.slice(0, 16).map((r) => {
      const pctW = (r.toC / maxCount) * 100;
      const diffStr = r.diff == null ? '—' : (r.diff > 0 ? `+${r.diff}` : (r.diff < 0 ? `${r.diff}` : '0'));
      const diffCls = r.diff == null || r.diff === 0 ? '' : (r.diff > 0 ? 'explore-delta-pos' : 'explore-delta-neg');
      return `
        <tr>
          <td>
            <div class="explore-cat-cell">
              <span class="explore-cat-swatch" style="background:${escapeHtml(r.color)}"></span>
              <strong>${escapeHtml(r.key)}</strong>
            </div>
          </td>
          <td style="min-width:140px"><div class="explore-cat-bar-track"><span style="width:${pctW.toFixed(1)}%;background:${escapeHtml(r.color)}"></span></div></td>
          ${hasMulti ? `<td class="num">${r.fromC}</td>` : ''}
          <td class="num"><strong>${r.toC}</strong></td>
          <td class="num">${r.share.toFixed(1)}%</td>
          ${hasMulti ? `<td class="num ${diffCls}"><strong>${diffStr}</strong></td>` : ''}
        </tr>`;
    }).join('');

    return `
      <section class="explore-section">
        <div class="explore-sec-hdr">
          <div>
            <h2 class="explore-sec-title">${hasMulti ? `Category Shift (${escapeHtml(fromP)} → ${escapeHtml(toP)})` : `Category Breakdown (${escapeHtml(toP)})`}</h2>
            <div class="explore-sec-sub">Distribution of ${escapeHtml(indDisplayName(ds))} across ${toTally.total} ${escapeHtml(lvlMeta.unitNoun)}</div>
          </div>
          ${periodsAsc.length >= 2 ? `
            <div class="explore-controls">
              <span style="font-size:12px;color:var(--text-3)">From</span>
              <select class="explore-select" id="explore-from-select" aria-label="From period">${fromOpts}</select>
              <span style="font-size:12px;color:var(--text-3)">To</span>
              <select class="explore-select" id="explore-to-select" aria-label="To period">${toOpts}</select>
            </div>` : ''}
        </div>

        <div class="explore-kpi-grid">
          <div class="explore-kpi-card">
            <div class="explore-kpi-lbl">Leading (${escapeHtml(toP)})</div>
            <div class="explore-kpi-val">${escapeHtml(leader ? leader.key : '—')}</div>
            <div class="explore-kpi-sub">${leader ? `${leader.toC} ${lvlMeta.unitNoun} (${leader.share.toFixed(1)}%)` : 'No data'}</div>
          </div>
          <div class="explore-kpi-card">
            <div class="explore-kpi-lbl">Runner-Up</div>
            <div class="explore-kpi-val">${escapeHtml(runner ? runner.key : '—')}</div>
            <div class="explore-kpi-sub">${runner ? `${runner.toC} ${lvlMeta.unitNoun} (${runner.share.toFixed(1)}%)` : '—'}</div>
          </div>
          <div class="explore-kpi-card">
            <div class="explore-kpi-lbl">${hasMulti ? 'Largest Gain' : 'Distinct Classes'}</div>
            <div class="explore-kpi-val ${topGain ? 'explore-delta-pos' : ''}">${hasMulti ? (topGain ? `+${topGain.diff}` : '0') : String(rows.length)}</div>
            <div class="explore-kpi-sub">${hasMulti ? (topGain ? `${topGain.key} (${topGain.fromC} → ${topGain.toC})` : 'No net gainers') : `Observed in ${toP}`}</div>
          </div>
          <div class="explore-kpi-card">
            <div class="explore-kpi-lbl">Reporting Coverage</div>
            <div class="explore-kpi-val">${toTally.matched} / ${toTally.total}</div>
            <div class="explore-kpi-sub">${toTally.total ? Math.round((toTally.matched / toTally.total) * 100) : 0}% in ${escapeHtml(toP)}</div>
          </div>
        </div>

        <div class="explore-cmp-table-wrap">
          <table class="explore-cmp-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Share Bar</th>
                ${hasMulti ? `<th class="num">${escapeHtml(fromP)}</th>` : ''}
                <th class="num">${escapeHtml(toP)}</th>
                <th class="num">Share</th>
                ${hasMulti ? `<th class="num">Change</th>` : ''}
              </tr>
            </thead>
            <tbody>${tableRowsHtml}</tbody>
          </table>
        </div>
      </section>`;
  }

  function collectScorecardIndicators(scopeIndicators, primaryDs) {
    const numInds = (scopeIndicators || []).filter((d) => d.valueType !== 'categorical');
    const picked = [];
    const seenGroups = new Set();
    const addItem = (d) => {
      if (!d) return;
      const vInfo = parseIndicatorVariant(d);
      const gk = normText((vInfo && vInfo.groupName) || indDisplayName(d));
      if (picked.some((x) => x.id === d.id) || (gk && seenGroups.has(gk))) return;
      picked.push(d);
      if (gk) seenGroups.add(gk);
    };
    if (primaryDs && primaryDs.valueType !== 'categorical') addItem(primaryDs);
    numInds.forEach((d) => {
      const v = (parseIndicatorVariant(d).variant || 'total');
      if (v === 'total') addItem(d);
    });
    numInds.forEach((d) => addItem(d));
    return picked;
  }

  async function ensureScorecardSeriesLoaded(pickedScore) {
    const need = (pickedScore || []).filter((d) => d && !d.series);
    if (!need.length) return;
    const batchSize = 20;
    for (let i = 0; i < need.length; i += batchSize) {
      await Promise.all(need.slice(i, i + batchSize).map((item) => ensureSeriesLoaded(item)));
    }
  }

  function resolveIndicatorSourceLabel(item, pm) {
    if (pm && typeof pm.source === 'string' && pm.source.trim()) return pm.source.trim();
    if (pm && Array.isArray(pm.sources) && pm.sources.length) {
      const hit = pm.sources.map((s) => String(s || '').trim()).filter(Boolean);
      if (hit.length) return hit.join(', ');
    }
    const rawPeriods = (item && item.series && Array.isArray(item.series.periods)) ? item.series.periods : [];
    for (let i = rawPeriods.length - 1; i >= 0; i--) {
      if (rawPeriods[i] && typeof rawPeriods[i].source === 'string' && rawPeriods[i].source.trim()) {
        return rawPeriods[i].source.trim();
      }
    }
    return String((item && (item.source || item.default_source)) || '').trim();
  }

  async function buildFullCrossIndicatorScorecard({
    pickedScore,
    geoLevel,
    geoScope = '',
    regionScope = '',
    allPaths = [],
    colEntities = null,
    dualGroups = null,
    subTitle = ''
  }) {
    if (!pickedScore || !pickedScore.length) return '';
    await ensureScorecardSeriesLoaded(pickedScore);

    const isDual = Boolean(dualGroups && dualGroups.groupA && dualGroups.groupB);
    const categoriesMap = new Map();
    const rowsHtml = pickedScore.map((item) => {
      const pList = geoLevel === 'states'
        ? getExplorePeriodsAsc(item)
        : getExploreScopePeriodsAsc(item, geoLevel, geoScope, regionScope, allPaths);
      const latestP = (pList[pList.length - 1] && pList[pList.length - 1].label) || item.year || 'Static';
      const prevP = pList.length >= 2 ? pList[pList.length - 2].label : '';
      const vm = getExplorePeriodValuesMap(item, latestP);
      const vmPrev = prevP ? getExplorePeriodValuesMap(item, prevP) : null;
      const pm = getExplorePeriodMeta(item, latestP);
      const pmPrev = prevP ? getExplorePeriodMeta(item, prevP) : null;

      const cat = String(item.category || 'Other').trim() || 'Other';
      categoriesMap.set(cat, (categoriesMap.get(cat) || 0) + 1);
      const dir = getIndicatorDirection(item);
      const isNeutral = dir === 'neutral';
      const dirTxt = dir === 'lower_better' ? 'Lower is better' : (isNeutral ? 'Neutral' : 'Higher is better');
      const dirCls = dir === 'lower_better' ? 'is-lower' : (isNeutral ? 'is-neutral' : 'is-higher');
      const srcStr = resolveIndicatorSourceLabel(item, pm);
      const unitStr = String(item.unit || '').trim();
      const dispName = indDisplayName(item);
      const showUnitBadge = Boolean(unitStr && !dispName.includes(`(${unitStr})`));
      const itSum = isSummableIndicator(item);

      const allNums = allPaths
        .map((sp) => vm[sp.fid])
        .filter((v) => v != null && v !== '' && Number.isFinite(Number(v)))
        .map(Number);

      let benchVal = null;
      if (geoLevel === 'states' && pm && pm.national_value != null && Number.isFinite(Number(pm.national_value))) {
        benchVal = Number(pm.national_value);
      } else if (allNums.length) {
        benchVal = itSum
          ? allNums.reduce((s, x) => s + x, 0)
          : allNums.reduce((s, x) => s + x, 0) / allNums.length;
      }
      let benchPrev = null;
      if (prevP) {
        if (geoLevel === 'states' && pmPrev && pmPrev.national_value != null && Number.isFinite(Number(pmPrev.national_value))) {
          benchPrev = Number(pmPrev.national_value);
        } else if (vmPrev) {
          const prevNums = allPaths
            .map((sp) => vmPrev[sp.fid])
            .filter((v) => v != null && v !== '' && Number.isFinite(Number(v)))
            .map(Number);
          if (prevNums.length) {
            benchPrev = itSum
              ? prevNums.reduce((s, x) => s + x, 0)
              : prevNums.reduce((s, x) => s + x, 0) / prevNums.length;
          }
        }
      }
      const benchDelta = (benchVal != null && benchPrev != null) ? (benchVal - benchPrev) : null;

      let valueCellsHtml = '';
      if (isDual) {
        const aggFor = (paths, map) => {
          if (!map) return null;
          const arr = paths.map((sp) => map[sp.fid]).filter((x) => x != null && x !== '' && Number.isFinite(Number(x))).map(Number);
          if (!arr.length) return null;
          const s = arr.reduce((a, b) => a + b, 0);
          return itSum ? s : s / arr.length;
        };
        const valA = aggFor(dualGroups.groupA.paths, vm);
        const valB = aggFor(dualGroups.groupB.paths, vm);
        const prevA = vmPrev ? aggFor(dualGroups.groupA.paths, vmPrev) : null;
        const prevB = vmPrev ? aggFor(dualGroups.groupB.paths, vmPrev) : null;
        const dA = (valA != null && prevA != null) ? (valA - prevA) : null;
        const dB = (valB != null && prevB != null) ? (valB - prevB) : null;
        const diffAB = (valA != null && valB != null) ? (valA - valB) : null;

        const fmtGrpCell = (v, d) => `
          <td class="num">
            <div class="esc-val-main">${v != null ? escapeHtml(formatDatasetValue(v, item, true, 'value')) : '<span class="est-dash">—</span>'}</div>
            ${d != null ? `<div class="esc-val-sub" style="color:${getDeltaTextColor(d, item)}">${d > 0 ? '▲' : (d < 0 ? '▼' : '→')} ${escapeHtml(formatExploreDelta(d, item))} <span class="esc-prev-yr">vs ${escapeHtml(prevP)}</span></div>` : ''}
          </td>`;

        valueCellsHtml = `
          ${fmtGrpCell(valA, dA)}
          ${fmtGrpCell(valB, dB)}
          <td class="num">
            <div class="esc-val-main" style="color:${diffAB != null ? getDeltaTextColor(diffAB, item) : 'var(--text-2)'}">${escapeHtml(diffAB != null ? formatExploreDelta(diffAB, item) : '—')}</div>
          </td>
          ${dualGroups.showBenchmark ? `
            <td class="num">
              <div class="esc-val-main" style="color:var(--text-2)">${benchVal != null ? escapeHtml(formatDatasetValue(benchVal, item, true, 'value')) : '—'}</div>
              ${benchDelta != null ? `<div class="esc-val-sub" style="color:${getDeltaTextColor(benchDelta, item)}">${benchDelta > 0 ? '▲' : (benchDelta < 0 ? '▼' : '→')} ${escapeHtml(formatExploreDelta(benchDelta, item))}</div>` : ''}
            </td>` : ''}`;
      } else {
        const list = colEntities || [];
        let rankMap = null;
        if (!isNeutral && allPaths.length) {
          const rkRows = [];
          allPaths.forEach((sp) => {
            const rv = vm[sp.fid];
            if (rv == null || rv === '' || !Number.isFinite(Number(rv))) return;
            rkRows.push({ fid: sp.fid, val: Number(rv) });
          });
          rkRows.sort((a, b) => (dir === 'lower_better' ? a.val - b.val : b.val - a.val));
          rankMap = {};
          let rk = 0;
          let prev = null;
          rkRows.forEach((r, i) => {
            if (i === 0 || r.val !== prev) {
              rk = i + 1;
              prev = r.val;
            }
            rankMap[r.fid] = { rank: rk, total: rkRows.length };
          });
        }

        const colNums = list.map((sp) => {
          const raw = vm[sp.fid];
          return (raw != null && raw !== '' && Number.isFinite(Number(raw))) ? Number(raw) : null;
        });
        let bestVal = null;
        if (!isNeutral) {
          const validCol = colNums.filter((n) => n != null);
          if (validCol.length >= 2) {
            bestVal = dir === 'lower_better' ? Math.min(...validCol) : Math.max(...validCol);
          }
        }

        valueCellsHtml = list.map((sp, idx) => {
          const val = colNums[idx];
          const prevRaw = vmPrev ? vmPrev[sp.fid] : null;
          const prevNum = (prevRaw != null && prevRaw !== '' && Number.isFinite(Number(prevRaw))) ? Number(prevRaw) : null;
          const delta = (val != null && prevNum != null) ? (val - prevNum) : null;
          const rkInfo = rankMap ? rankMap[sp.fid] : null;
          const isBest = bestVal != null && val != null && Math.abs(val - bestVal) <= 1e-12;
          return `
            <td class="num${isBest ? ' esc-best-cell' : ''}">
              <div class="esc-val-main">${isBest ? '<span class="esc-best-dot" title="Best among compared"></span>' : ''}${val != null ? escapeHtml(formatDatasetValue(val, item, true, 'value')) : '<span class="est-dash">—</span>'}</div>
              ${(delta != null || rkInfo) ? `
                <div class="esc-val-sub">
                  ${rkInfo ? `<span class="esc-rk-pill">#${rkInfo.rank}/${rkInfo.total}</span>` : ''}
                  ${delta != null ? `<span style="color:${getDeltaTextColor(delta, item)}">${delta > 0 ? '▲' : (delta < 0 ? '▼' : '→')} ${escapeHtml(formatExploreDelta(delta, item))} <span class="esc-prev-yr">vs ${escapeHtml(prevP)}</span></span>` : ''}
                </div>` : ''}
            </td>`;
        }).join('') + `
          <td class="num">
            <div class="esc-val-main" style="color:var(--text-2)">${benchVal != null ? escapeHtml(formatDatasetValue(benchVal, item, true, 'value')) : '—'}</div>
            ${benchDelta != null ? `<div class="esc-val-sub" style="color:${getDeltaTextColor(benchDelta, item)}">${benchDelta > 0 ? '▲' : (benchDelta < 0 ? '▼' : '→')} ${escapeHtml(formatExploreDelta(benchDelta, item))} <span class="esc-prev-yr">vs ${escapeHtml(prevP)}</span></div>` : ''}
          </td>`;
      }

      const periodMetaTxt = prevP ? `${latestP} vs ${prevP}` : latestP;
      const periodSrcTxt = srcStr ? `${periodMetaTxt} (${srcStr})` : periodMetaTxt;
      return `
        <tr class="esc-row" data-sc-cat="${escapeHtml(cat)}" data-sc-search="${escapeHtml(`${dispName} ${cat} ${srcStr}`.toLowerCase())}">
          <td class="esc-ind-cell">
            <div class="esc-ind-name">${escapeHtml(dispName)}</div>
            <div class="esc-meta-line">
              <span>${escapeHtml(cat)}</span>
              <span class="esc-sep">·</span>
              <span>${escapeHtml(periodSrcTxt)}</span>
              <span class="esc-sep">·</span>
              <span class="esc-dir-txt ${dirCls}">${escapeHtml(dirTxt)}</span>
              ${showUnitBadge ? `<span class="esc-sep">·</span><span>${escapeHtml(unitStr)}</span>` : ''}
            </div>
          </td>
          ${valueCellsHtml}
        </tr>`;
    }).join('');

    const catOpts = `<option value="">All Categories (${pickedScore.length})</option>` +
      Array.from(categoriesMap.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([cat, cnt]) => `<option value="${escapeHtml(cat)}">${escapeHtml(cat)} (${cnt})</option>`)
        .join('');

    const headerColsHtml = isDual
      ? `
        <th class="num"><span class="explore-cmp-dot" style="display:inline-block;background:${dualGroups.groupA.color};margin-right:5px"></span>${escapeHtml(dualGroups.groupA.label)}</th>
        <th class="num"><span class="explore-cmp-dot" style="display:inline-block;background:${dualGroups.groupB.color};margin-right:5px"></span>${escapeHtml(dualGroups.groupB.label)}</th>
        <th class="num">Gap (A − B)</th>
        ${dualGroups.showBenchmark ? `<th class="num">${escapeHtml(dualGroups.benchmarkLabel || 'India')}</th>` : ''}`
      : `
        ${(colEntities || []).map((sp, i) => `<th class="num"><span class="explore-cmp-dot" style="display:inline-block;background:${EXPLORE_CMP_PALETTE[i % EXPLORE_CMP_PALETTE.length]};margin-right:5px"></span>${escapeHtml(sp.name)}</th>`).join('')}
        <th class="num">${geoLevel === 'states' ? 'India' : 'Scope Avg'}</th>`;

    return `
      <section class="explore-section" id="explore-scorecard-section">
        <div class="explore-sec-hdr est-hdr">
          <div>
            <h2 class="explore-sec-title">Cross-Indicator Scorecard <span class="esc-count-badge" id="explore-sc-count">${pickedScore.length} indicators</span></h2>
            <div class="explore-sec-sub">${escapeHtml(subTitle || 'Full indicator details: category, survey period, source, direction, rank, and shift vs previous round')}</div>
          </div>
          <div class="explore-controls est-controls">
            <select class="explore-select" id="explore-sc-cat" aria-label="Filter scorecard by category">${catOpts}</select>
            <input type="search" class="est-search-input" id="explore-sc-search" placeholder="Search indicators..." aria-label="Search scorecard indicators" />
          </div>
        </div>
        <div class="explore-cmp-table-wrap esc-full-wrap">
          <table class="explore-cmp-table esc-full-table">
            <thead>
              <tr>
                <th>Indicator Details</th>
                ${headerColsHtml}
              </tr>
            </thead>
            <tbody id="explore-sc-tbody">${rowsHtml}</tbody>
          </table>
        </div>
      </section>`;
  }

  function wireFullScorecardEvents(shell) {
    const catSel = shell.querySelector('#explore-sc-cat');
    const searchEl = shell.querySelector('#explore-sc-search');
    const countEl = shell.querySelector('#explore-sc-count');
    if (!catSel && !searchEl) return;

    const applyFilter = () => {
      const cat = catSel ? catSel.value : '';
      const q = searchEl ? String(searchEl.value || '').trim().toLowerCase() : '';
      const rows = shell.querySelectorAll('#explore-sc-tbody .esc-row');
      let shown = 0;
      rows.forEach((tr) => {
        const matchCat = !cat || tr.dataset.scCat === cat;
        const matchQ = !q || (tr.dataset.scSearch || '').includes(q);
        const vis = matchCat && matchQ;
        tr.classList.toggle('hidden', !vis);
        if (vis) shown++;
      });
      if (countEl) {
        countEl.textContent = shown === rows.length ? `${rows.length} indicators` : `${shown} of ${rows.length} indicators`;
      }
    };

    if (catSel) catSel.addEventListener('change', applyFilter);
    if (searchEl) searchEl.addEventListener('input', applyFilter);
  }

  async function renderExploreGenericComparePage(shell, { geoLevel, geoScope, regionScope, scopeIndicators }) {
    const lvlMeta = EXPLORE_LEVEL_META[geoLevel] || EXPLORE_LEVEL_META.districts;
    const allPaths = getExploreScopePathsForLevel(geoLevel, geoScope, regionScope);
    if (!allPaths.length) {
      shell.innerHTML = `<div class="explore-topbar"><div class="explore-tb-row1"><div class="explore-tb-nav"><button type="button" class="btn btn-sm btn-ghost" id="explore-back-btn">← Back to ${escapeHtml(getExploreBackLabel())}</button></div></div><div>No boundaries loaded for ${escapeHtml(lvlMeta.label)}.</div></div>`;
      if ($('explore-back-btn')) $('explore-back-btn').addEventListener('click', () => closeExploreView(true));
      return;
    }

    let ds = scopeIndicators.find((d) => d.id === state.exploreState.indId)
      || activeDatasetForMode(geoLevel)
      || scopeIndicators[0];
    state.exploreState.indId = ds.id;
    await ensureSeriesLoaded(ds);

    const periodsAsc = getExploreScopePeriodsAsc(ds, geoLevel, geoScope, regionScope, allPaths);
    const validLabels = new Set(periodsAsc.map((p) => p.label));
    if (!validLabels.has(state.exploreState.compareFromPeriod)) {
      state.exploreState.compareFromPeriod = (periodsAsc[0] && periodsAsc[0].label) || '';
    }
    if (!validLabels.has(state.exploreState.compareToPeriod)) {
      state.exploreState.compareToPeriod = (periodsAsc[periodsAsc.length - 1] && periodsAsc[periodsAsc.length - 1].label) || '';
    }
    const fromP = state.exploreState.compareFromPeriod;
    const toP = state.exploreState.compareToPeriod;
    const multiPeriod = periodsAsc.length >= 2 && fromP !== toP;
    const isCat = ds.valueType === 'categorical';

    const byFidMap = new Map(allPaths.map((sp) => [sp.fid, sp]));
    const showParentSuffix = !geoScope && allPaths.some((p) => Boolean(p.parentState));
    const displayItemTitle = (sp) => (showParentSuffix && sp.parentState) ? `${sp.name} (${sp.parentState})` : sp.name;
    const sortedPaths = allPaths.slice().sort((a, b) => displayItemTitle(a).localeCompare(displayItemTitle(b)));
    const toVals = getExplorePeriodValuesMap(ds, toP);
    const fromVals = getExplorePeriodValuesMap(ds, fromP);

    const scopeGroups = resolveCompareScopeGroups(geoLevel, geoScope, allPaths);
    const hasGroupCompare = scopeGroups.length >= 2;
    const cmpBy = (hasGroupCompare && state.exploreState.compareBy === 'region') ? 'region' : 'items';
    state.exploreState.compareBy = cmpBy;

    const reportedPool = sortedPaths.filter((sp) => toVals[sp.fid] != null && toVals[sp.fid] !== '');
    const pickPool = reportedPool.length >= 2 ? reportedPool : sortedPaths;
    let rawItems = Array.isArray(state.exploreState.compareItems) ? state.exploreState.compareItems.filter((fid) => byFidMap.has(fid)) : [];
    if (rawItems.length < 2) {
      rawItems = pickPool.slice(0, 3).map((sp) => sp.fid);
    }
    rawItems = rawItems.slice(0, 5);
    state.exploreState.compareItems = rawItems;
    const targetPaths = rawItems.map((fid) => byFidMap.get(fid)).filter(Boolean);

    const allowedFidSet = new Set(allPaths.map((p) => p.fid));
    const stops = getSchemeStops(ds, 'value');
    const globalScale = isCat ? { min: 0, max: 1 } : computeExploreGlobalScale(ds, periodsAsc, allowedFidSet);
    let catColorMap = null;
    if (isCat) {
      const catCounts = {};
      periodsAsc.forEach((p) => {
        const vm = getExplorePeriodValuesMap(ds, p.label);
        allPaths.forEach((sp) => {
          const v = vm[sp.fid];
          if (v != null && v !== '') catCounts[String(v)] = (catCounts[String(v)] || 0) + 1;
        });
      });
      const allCats = (ds.series && Array.isArray(ds.series.all_categories) && ds.series.all_categories.length)
        ? ds.series.all_categories
        : Object.keys(catCounts).sort();
      catColorMap = resolveCategoryColorPlan(ds, allCats, catCounts).categoryColors;
    }

    const rankMap = isCat ? {} : computeExploreStateRankMap(ds, toP, allPaths);
    const scopeNums = [];
    allPaths.forEach((sp) => {
      const v = toVals[sp.fid];
      if (v != null && v !== '' && Number.isFinite(Number(v))) scopeNums.push(Number(v));
    });
    const summable = isSummableIndicator(ds);
    const scopeAvg = scopeNums.length ? (scopeNums.reduce((s, x) => s + x, 0) / scopeNums.length) : null;
    const scopeTotOrAvg = scopeNums.length ? (summable ? scopeNums.reduce((s, x) => s + x, 0) : scopeAvg) : null;
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const borderStroke = isLight ? 'rgba(15, 23, 42, 0.36)' : 'rgba(226, 232, 240, 0.28)';

    const indOptionsHtml = buildExploreIndOptionsHtml(scopeIndicators, ds.id);
    const geoSelectHtml = resolveExploreGeoSelectHtml(geoLevel, geoScope, regionScope);
    const { sibs, html: sectorHtml } = buildExploreSectorHtml(ds);

    let pickersHtml = '';
    let topBandHtml = '';
    let chartsBandHtml = '';
    let scorecardHtml = '';
    let regNameByFid = {};

    const pickedScore = collectScorecardIndicators(scopeIndicators, ds);

    if (cmpBy === 'region' && hasGroupCompare) {
      const findGrp = (k, fallbackIdx) => scopeGroups.find((g) => g.key === k) || scopeGroups[fallbackIdx] || scopeGroups[0];
      const grpA = findGrp(state.exploreState.compareItemGroupA, 0);
      const grpB = findGrp(state.exploreState.compareItemGroupB, Math.min(1, scopeGroups.length - 1));
      state.exploreState.compareItemGroupA = grpA.key;
      state.exploreState.compareItemGroupB = grpB.key;
      const gA = { key: 'A', label: grpA.label, color: '#14b8a6', paths: grpA.paths };
      const gB = { key: 'B', label: grpB.label, color: '#f59e0b', paths: grpB.paths };

      const optsA = scopeGroups.map((g) => `<option value="${escapeHtml(g.key)}" ${g.key === grpA.key ? 'selected' : ''}>${escapeHtml(g.label)} (${g.paths.length})</option>`).join('');
      const optsB = scopeGroups.map((g) => `<option value="${escapeHtml(g.key)}" ${g.key === grpB.key ? 'selected' : ''}>${escapeHtml(g.label)} (${g.paths.length})</option>`).join('');
      pickersHtml = `
        <label class="explore-cmp-slot"><span class="explore-cmp-dot" style="background:#14b8a6"></span><select class="explore-select" id="explore-cmp-itemgrp-a">${optsA}</select></label>
        <span style="font-size:11.5px;color:var(--text-3);font-weight:700">vs</span>
        <label class="explore-cmp-slot"><span class="explore-cmp-dot" style="background:#f59e0b"></span><select class="explore-select" id="explore-cmp-itemgrp-b">${optsB}</select></label>`;

      const renderDual = (grp) => {
        const stats = summarizeExploreGroupStats(grp.paths, ds, toVals, fromVals, multiPeriod, isCat, summable, scopeTotOrAvg);
        const proj = projectExploreFeatures(grp.paths.map((s) => s.feat), `cmpitemgrp::${geoLevel}::${grp.label}::${grp.paths.length}`, null, 280, 220, 0.08, geoLevel);
        const polysHtml = proj.map((rp) => {
          const fill = exploreColorForVal(ds, toVals[rp.fid], globalScale.min, globalScale.max, stops, catColorMap);
          return `<path class="explore-state-poly explore-cmp-reg-poly" data-fid="${escapeHtml(rp.fid)}" d="${rp.d}" fill="${escapeHtml(fill)}" stroke="${borderStroke}" stroke-width="0.9"/>`;
        }).join('');
        grp.paths.forEach((sp) => { regNameByFid[sp.fid] = sp.name; });
        const shiftColor = stats.delta != null ? getDeltaTextColor(stats.delta, ds) : 'var(--text)';
        return `
          <div class="explore-cmp-dual-card" style="border-top-color:${grp.color}">
            <div class="explore-cmp-card-hdr">
              <div class="explore-cmp-card-title"><span class="explore-cmp-dot" style="background:${grp.color}"></span><span>${escapeHtml(grp.label)}</span></div>
              <span class="explore-cmp-region-pill">${stats.reportingCount}/${stats.totalStates} ${escapeHtml(lvlMeta.unitNoun)} · ${escapeHtml(toP || 'Latest')}</span>
            </div>
            <div class="explore-cmp-dual-body">
              <div class="explore-cmp-dual-map"><svg viewBox="0 0 280 220" xmlns="http://www.w3.org/2000/svg">${polysHtml}</svg></div>
              <div class="explore-cmp-metrics">
                <div class="explore-kpi-lbl">${summable ? 'Group Total' : 'Group Average'} (${escapeHtml(toP || 'Latest')})</div>
                <div class="explore-cmp-main-val">${escapeHtml(!isCat && stats.statTo != null ? formatDatasetValue(stats.statTo, ds, true, 'value') : `${stats.reportingCount} ${lvlMeta.unitNoun}`)}</div>
                ${!isCat && stats.delta != null ? `<div class="explore-cmp-sub-row"><span>${escapeHtml(fromP)} → ${escapeHtml(toP)}</span><strong style="color:${shiftColor}">${escapeHtml(formatExploreDelta(stats.delta, ds))}</strong></div>` : ''}
                ${stats.top ? `<div class="explore-cmp-sub-row"><span>Highest</span><strong>${escapeHtml(stats.top.name)} (${escapeHtml(formatDatasetValue(stats.top.val, ds, true, 'value'))})</strong></div>` : ''}
                ${stats.low && stats.low.fid !== (stats.top && stats.top.fid) ? `<div class="explore-cmp-sub-row"><span>Lowest</span><strong>${escapeHtml(stats.low.name)} (${escapeHtml(formatDatasetValue(stats.low.val, ds, true, 'value'))})</strong></div>` : ''}
              </div>
            </div>
          </div>`;
      };
      topBandHtml = `<div class="explore-cmp-dual-grid">${renderDual(gA)}${renderDual(gB)}</div>`;

      if (!isCat) {
        const grpSeries = [gA, gB].map((grp) => ({
          fid: grp.key,
          name: grp.label,
          color: grp.color,
          points: periodsAsc.map((p) => {
            const vm = getExplorePeriodValuesMap(ds, p.label);
            const nums = grp.paths.map((sp) => vm[sp.fid]).filter((x) => x != null && x !== '' && Number.isFinite(Number(x))).map(Number);
            if (!nums.length) return null;
            const s = nums.reduce((acc, x) => acc + x, 0);
            return summable ? s : s / nums.length;
          })
        }));
        const trajRes = renderExploreCompareTrajectorySvg(ds, periodsAsc, grpSeries, null);
        state._exploreCmpPtMeta = (trajRes && trajRes.ptMeta) ? trajRes.ptMeta : [];
        const barRows = [...gA.paths.map((sp) => ({ sp, c: gA.color })), ...gB.paths.map((sp) => ({ sp, c: gB.color }))].slice(0, 60).map(({ sp, c }) => {
          const nTo = (toVals[sp.fid] != null && toVals[sp.fid] !== '' && Number.isFinite(Number(toVals[sp.fid]))) ? Number(toVals[sp.fid]) : null;
          const nFrom = (fromVals[sp.fid] != null && fromVals[sp.fid] !== '' && Number.isFinite(Number(fromVals[sp.fid]))) ? Number(fromVals[sp.fid]) : null;
          return { fid: sp.fid, name: sp.name, val: nTo, delta: (multiPeriod && nTo != null && nFrom != null) ? (nTo - nFrom) : null, color: c };
        }).sort((a, b) => (b.val ?? -Infinity) - (a.val ?? -Infinity));
        state._exploreCmpBarRowsByFid = Object.fromEntries(barRows.map((r) => [r.fid, r]));
        chartsBandHtml = `
          <section class="explore-section">
            <div class="explore-charts-grid">
              <div class="explore-chart-panel">
                <div class="explore-chart-hdr"><span class="explore-chart-title">${escapeHtml(gA.label)} vs ${escapeHtml(gB.label)} Trajectory</span></div>
                <div>${typeof trajRes === 'string' ? trajRes : trajRes.svg}</div>
              </div>
              <div class="explore-chart-panel">
                <div class="explore-chart-hdr"><span class="explore-chart-title">${escapeHtml(lvlMeta.unitTitle)} Ranked (${escapeHtml(toP || 'Latest')})</span></div>
                <div class="explore-updown-scroll">${renderExploreCompareBarsSvg(barRows, ds, multiPeriod)}</div>
              </div>
            </div>
          </section>`;
      }

      scorecardHtml = await buildFullCrossIndicatorScorecard({
        pickedScore,
        geoLevel,
        geoScope,
        regionScope,
        allPaths,
        dualGroups: {
          groupA: { label: gA.label, paths: gA.paths, color: '#14b8a6' },
          groupB: { label: gB.label, paths: gB.paths, color: '#f59e0b' },
          showBenchmark: true,
          benchmarkLabel: 'Scope Avg'
        },
        subTitle: `${gA.label} vs ${gB.label} across all ${pickedScore.length} available indicators`
      });
    } else {
      const slotsHtml = targetPaths.map((curSp, idx) => {
        const opts = sortedPaths.map((sp) => `<option value="${escapeHtml(sp.fid)}" ${sp.fid === curSp.fid ? 'selected' : ''}>${escapeHtml(displayItemTitle(sp))}</option>`).join('');
        const rmBtn = targetPaths.length > 2 ? `<button type="button" class="explore-cmp-rm-btn" data-cmp-rm="${idx}" title="Remove" aria-label="Remove">&times;</button>` : '';
        return `
          <label class="explore-cmp-slot">
            <span class="explore-cmp-dot" style="background:${EXPLORE_CMP_PALETTE[idx % EXPLORE_CMP_PALETTE.length]}"></span>
            <select class="explore-select explore-cmp-item-sel" data-cmp-slot="${idx}">${opts}</select>
            ${rmBtn}
          </label>`;
      }).join('');
      const addBtn = targetPaths.length < 5 ? `<button type="button" class="btn btn-sm btn-ghost explore-cmp-add-btn" id="explore-cmp-add-item">+ Add (${targetPaths.length}/5)</button>` : '';
      pickersHtml = slotsHtml + addBtn;

      const cardsHtml = targetPaths.map((sp, idx) => {
        const accent = EXPLORE_CMP_PALETTE[idx % EXPLORE_CMP_PALETTE.length];
        const rawTo = toVals[sp.fid];
        const rawFrom = fromVals[sp.fid];
        const numTo = (rawTo != null && rawTo !== '' && Number.isFinite(Number(rawTo))) ? Number(rawTo) : null;
        const numFrom = (rawFrom != null && rawFrom !== '' && Number.isFinite(Number(rawFrom))) ? Number(rawFrom) : null;
        const delta = (multiPeriod && !isCat && numTo != null && numFrom != null) ? (numTo - numFrom) : null;
        const vsScope = (!isCat && numTo != null && scopeAvg != null) ? (numTo - scopeAvg) : null;
        const rInfo = rankMap[sp.fid];
        const mini = projectExploreFeatures([sp.feat], `cmp1::${geoLevel}::${sp.fid}`, null, 220, 180, 0.08, geoLevel)[0];
        const fill = exploreColorForVal(ds, rawTo, globalScale.min, globalScale.max, stops, catColorMap);
        return `
          <div class="explore-cmp-state-card" style="border-top-color:${accent}">
            <div class="explore-cmp-card-hdr">
              <div class="explore-cmp-card-title"><span class="explore-cmp-dot" style="background:${accent}"></span><span>${escapeHtml(sp.name)}</span></div>
              ${sp.parentState ? `<span class="explore-cmp-region-pill">${escapeHtml(sp.parentState)}</span>` : ''}
            </div>
            <div class="explore-cmp-card-body">
              <div class="explore-cmp-mini-map"><svg viewBox="0 0 220 180" xmlns="http://www.w3.org/2000/svg"><path d="${mini ? mini.d : ''}" fill="${escapeHtml(fill)}" stroke="${borderStroke}" stroke-width="1.3"/></svg></div>
              <div class="explore-cmp-metrics">
                <div class="explore-kpi-lbl">${escapeHtml(toP || 'Latest')} Value</div>
                <div class="explore-cmp-main-val">${escapeHtml(rawTo != null && rawTo !== '' ? (isCat ? String(rawTo) : formatDatasetValue(rawTo, ds, true, 'value')) : 'No data')}</div>
                ${rInfo ? `<div class="explore-cmp-sub-row"><span>Scope Rank</span><strong>#${rInfo.rank} / ${rInfo.total}</strong></div>` : ''}
                ${delta != null ? `<div class="explore-cmp-sub-row"><span>${escapeHtml(fromP)} → ${escapeHtml(toP)}</span><strong style="color:${getDeltaTextColor(delta, ds)}">${escapeHtml(formatExploreDelta(delta, ds))}</strong></div>` : ''}
                ${vsScope != null ? `<div class="explore-cmp-sub-row"><span>vs Scope Avg</span><strong style="color:${getDeltaTextColor(vsScope, ds)}">${escapeHtml(formatExploreDelta(vsScope, ds))}</strong></div>` : ''}
              </div>
            </div>
          </div>`;
      }).join('');
      topBandHtml = `<div class="explore-cmp-cards cols-${targetPaths.length}">${cardsHtml}</div>`;

      if (isCat) {
        state._exploreCmpPtMeta = [];
        state._exploreCmpBarRowsByFid = {};
        if (periodsAsc.length >= 2) {
          const histRows = periodsAsc.slice().reverse().map((p) => {
            const vm = getExplorePeriodValuesMap(ds, p.label);
            const cells = targetPaths.map((sp) => {
              const val = vm[sp.fid];
              if (val == null || val === '') return `<td class="num">—</td>`;
              const col = (catColorMap && catColorMap[String(val)]) || '#14b8a6';
              return `<td class="num"><span class="explore-cat-pill"><span class="explore-cat-swatch" style="background:${escapeHtml(col)}"></span>${escapeHtml(String(val))}</span></td>`;
            }).join('');
            return `<tr><td><strong>${escapeHtml(p.label)}</strong></td>${cells}</tr>`;
          }).join('');
          chartsBandHtml = `
            <section class="explore-section">
              <div class="explore-sec-hdr"><h2 class="explore-sec-title">Historical Comparison (${escapeHtml(indDisplayName(ds))})</h2></div>
              <div class="explore-cmp-table-wrap">
                <table class="explore-cmp-table">
                  <thead><tr><th>Period</th>${targetPaths.map((sp, i) => `<th class="num"><span class="explore-cmp-dot" style="display:inline-block;background:${EXPLORE_CMP_PALETTE[i % EXPLORE_CMP_PALETTE.length]};margin-right:5px"></span>${escapeHtml(sp.name)}</th>`).join('')}</tr></thead>
                  <tbody>${histRows}</tbody>
                </table>
              </div>
            </section>`;
        }
      } else {
        const seriesList = targetPaths.map((sp, idx) => ({
          fid: sp.fid,
          name: sp.name,
          color: EXPLORE_CMP_PALETTE[idx % EXPLORE_CMP_PALETTE.length],
          points: periodsAsc.map((p) => {
            const v = getExplorePeriodValuesMap(ds, p.label)[sp.fid];
            return (v != null && v !== '' && Number.isFinite(Number(v))) ? Number(v) : null;
          })
        }));
        const avgLine = periodsAsc.map((p) => {
          const vm = getExplorePeriodValuesMap(ds, p.label);
          const arr = allPaths.map((sp) => vm[sp.fid]).filter((x) => x != null && x !== '' && Number.isFinite(Number(x))).map(Number);
          return arr.length ? (arr.reduce((s, x) => s + x, 0) / arr.length) : null;
        });
        const trajRes = renderExploreCompareTrajectorySvg(ds, periodsAsc, seriesList, avgLine);
        state._exploreCmpPtMeta = (trajRes && trajRes.ptMeta) ? trajRes.ptMeta : [];
        const barRows = targetPaths.map((sp, idx) => {
          const nTo = (toVals[sp.fid] != null && toVals[sp.fid] !== '' && Number.isFinite(Number(toVals[sp.fid]))) ? Number(toVals[sp.fid]) : null;
          const nFrom = (fromVals[sp.fid] != null && fromVals[sp.fid] !== '' && Number.isFinite(Number(fromVals[sp.fid]))) ? Number(fromVals[sp.fid]) : null;
          return { fid: sp.fid, name: sp.name, val: nTo, delta: (multiPeriod && nTo != null && nFrom != null) ? (nTo - nFrom) : null, color: EXPLORE_CMP_PALETTE[idx % EXPLORE_CMP_PALETTE.length] };
        }).sort((a, b) => (b.val ?? -Infinity) - (a.val ?? -Infinity));
        state._exploreCmpBarRowsByFid = Object.fromEntries(barRows.map((r) => [r.fid, r]));
        chartsBandHtml = `
          <section class="explore-section">
            <div class="explore-charts-grid">
              <div class="explore-chart-panel">
                <div class="explore-chart-hdr"><span class="explore-chart-title">Multi-Year Comparison Trajectory</span></div>
                <div>${typeof trajRes === 'string' ? trajRes : trajRes.svg}</div>
              </div>
              <div class="explore-chart-panel">
                <div class="explore-chart-hdr"><span class="explore-chart-title">Ranked Snapshot (${escapeHtml(toP || 'Latest')})</span></div>
                <div class="explore-updown-scroll">${renderExploreCompareBarsSvg(barRows, ds, multiPeriod)}</div>
              </div>
            </div>
          </section>`;
      }

      scorecardHtml = await buildFullCrossIndicatorScorecard({
        pickedScore,
        geoLevel,
        geoScope,
        regionScope,
        allPaths,
        colEntities: targetPaths,
        subTitle: `Full indicator details, scope ranks, and previous-round shifts across ${pickedScore.length} indicators`
      });
    }

    const fromOpts = periodsAsc.map((p) => `<option value="${escapeHtml(p.label)}" ${p.label === fromP ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('');
    const toOpts = periodsAsc.map((p) => `<option value="${escapeHtml(p.label)}" ${p.label === toP ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('');
    const periodControlsHtml = multiPeriod
      ? `<span style="font-size:12px;color:var(--text-3)">From</span><select class="explore-select" id="explore-cmp-from">${fromOpts}</select><span style="font-size:12px;color:var(--text-3)">To</span><select class="explore-select" id="explore-cmp-to">${toOpts}</select>`
      : `<span class="explore-cmp-region-pill">${escapeHtml(toP || 'Static')}</span>`;

    const scopeDesc = geoScope ? `${geoScope} · ${lvlMeta.unitTitle}` : (regionScope ? `${regionScope} · ${lvlMeta.unitTitle}` : `All India · ${lvlMeta.unitTitle}`);
    const eyebrowText = cmpBy === 'region'
      ? `Explore · ${scopeDesc} · Group Comparison`
      : `Explore · ${scopeDesc} · ${targetPaths.length}-${lvlMeta.unitSingular} Comparison`;

    shell.innerHTML = buildExploreTopbarHtml({
      geoLevel,
      expMode: 'compare',
      ds,
      legendHtml: buildExploreLegendHtml(ds, isCat, globalScale, stops),
      eyebrow: eyebrowText,
      geoSelectHtml,
      sectorHtml,
      indOptionsHtml
    }) + `
      <div class="explore-compare-bar" id="explore-compare-bar">
        <div class="explore-cmp-pickers">
          ${hasGroupCompare ? `
            <div class="explore-mode-seg" role="group" aria-label="Compare type">
              <button type="button" class="seg-btn ${cmpBy === 'items' ? 'active' : ''}" data-exp-cmpby="items">Pick ${escapeHtml(lvlMeta.unitTitle)}</button>
              <button type="button" class="seg-btn ${cmpBy === 'region' ? 'active' : ''}" data-exp-cmpby="region">${escapeHtml((geoLevel === 'constituencies' || (geoLevel === 'assembly' && geoScope)) ? 'By Region' : 'By State')}</button>
            </div>` : ''}
          ${pickersHtml}
        </div>
        <div class="explore-controls">${periodControlsHtml}</div>
      </div>
      ${topBandHtml}
      ${chartsBandHtml}
      ${scorecardHtml}`;

    wireExploreCommonTopbarEvents(shell, ds, sibs);
    wireFullScorecardEvents(shell);
    shell.querySelectorAll('[data-exp-cmpby]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.exploreState.compareBy = btn.dataset.expCmpby;
        await renderExplorePage();
      });
    });
    if ($('explore-cmp-itemgrp-a')) $('explore-cmp-itemgrp-a').addEventListener('change', async (e) => { state.exploreState.compareItemGroupA = e.target.value; await renderExplorePage(); });
    if ($('explore-cmp-itemgrp-b')) $('explore-cmp-itemgrp-b').addEventListener('change', async (e) => { state.exploreState.compareItemGroupB = e.target.value; await renderExplorePage(); });
    shell.querySelectorAll('.explore-cmp-item-sel').forEach((sel) => {
      sel.addEventListener('change', async () => {
        state.exploreState.compareItems[Number(sel.dataset.cmpSlot)] = sel.value;
        await renderExplorePage();
      });
    });
    shell.querySelectorAll('[data-cmp-rm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (state.exploreState.compareItems.length <= 2) return;
        state.exploreState.compareItems.splice(Number(btn.dataset.cmpRm), 1);
        await renderExplorePage();
      });
    });
    if ($('explore-cmp-add-item')) {
      $('explore-cmp-add-item').addEventListener('click', async () => {
        if (state.exploreState.compareItems.length >= 5) return;
        const used = new Set(state.exploreState.compareItems);
        const nxt = pickPool.find((sp) => !used.has(sp.fid)) || sortedPaths.find((sp) => !used.has(sp.fid));
        if (nxt) state.exploreState.compareItems.push(nxt.fid);
        await renderExplorePage();
      });
    }
    if ($('explore-cmp-from')) $('explore-cmp-from').addEventListener('change', async (e) => { state.exploreState.compareFromPeriod = e.target.value; await renderExplorePage(); });
    if ($('explore-cmp-to')) $('explore-cmp-to').addEventListener('change', async (e) => { state.exploreState.compareToPeriod = e.target.value; await renderExplorePage(); });

    shell.querySelectorAll('.explore-cmp-reg-poly').forEach((poly) => {
      poly.addEventListener('mousemove', (e) => {
        const fid = poly.dataset.fid;
        shell.querySelectorAll('.explore-cmp-reg-poly').forEach((p) => {
          p.classList.toggle('is-hovered', p.dataset.fid === fid);
          p.classList.toggle('is-dim', p.dataset.fid !== fid);
        });
        const html = `<div class="eht-title">${escapeHtml(regNameByFid[fid] || fid)}</div>` +
          `<div class="eht-row"><span>${escapeHtml(toP || 'Latest')}</span><strong>${escapeHtml(formatDatasetValue(toVals[fid], ds, true, 'value'))}</strong></div>`;
        showExploreHoverTip(e.clientX, e.clientY, html);
      });
      poly.addEventListener('mouseleave', () => {
        shell.querySelectorAll('.explore-cmp-reg-poly').forEach((p) => p.classList.remove('is-hovered', 'is-dim'));
        hideExploreHoverTip();
      });
    });
    shell.querySelectorAll('.explore-cmp-pt').forEach((ptEl) => {
      ptEl.addEventListener('mousemove', (e) => {
        const pt = (state._exploreCmpPtMeta || [])[Number(ptEl.dataset.cmpPt)];
        if (!pt) return;
        showExploreHoverTip(e.clientX, e.clientY, `<div class="eht-title">${escapeHtml(pt.name)}</div><div class="eht-row"><span>${escapeHtml(pt.period)}</span><strong>${escapeHtml(formatDatasetValue(pt.value, ds, true, 'value'))}</strong></div>`);
      });
      ptEl.addEventListener('mouseleave', hideExploreHoverTip);
    });
    shell.querySelectorAll('.explore-cmp-bar-row').forEach((rowEl) => {
      rowEl.addEventListener('mousemove', (e) => {
        const r = (state._exploreCmpBarRowsByFid || {})[rowEl.dataset.fid];
        if (!r) return;
        showExploreHoverTip(e.clientX, e.clientY, `<div class="eht-title">${escapeHtml(r.name)}</div><div class="eht-row"><span>${escapeHtml(toP || 'Latest')}</span><strong>${escapeHtml(formatDatasetValue(r.val, ds, true, 'value'))}</strong></div>`);
      });
      rowEl.addEventListener('mouseleave', hideExploreHoverTip);
    });
  }

  async function renderExploreComparePage(shell, stateIndicators) {
    const allStatePaths = getExploreStatePaths();
    if (!allStatePaths.length) return;

    let ds = stateIndicators.find((d) => d.id === state.exploreState.indId)
      || activeDatasetForMode('states')
      || stateIndicators[0];
    state.exploreState.indId = ds.id;
    await ensureSeriesLoaded(ds);

    const periodsAsc = getExplorePeriodsAsc(ds);
    const validLabels = new Set(periodsAsc.map((p) => p.label));
    if (!validLabels.has(state.exploreState.compareFromPeriod)) {
      state.exploreState.compareFromPeriod = (periodsAsc[0] && periodsAsc[0].label) || '';
    }
    if (!validLabels.has(state.exploreState.compareToPeriod)) {
      state.exploreState.compareToPeriod = (periodsAsc[periodsAsc.length - 1] && periodsAsc[periodsAsc.length - 1].label) || '';
    }
    const fromP = state.exploreState.compareFromPeriod;
    const toP = state.exploreState.compareToPeriod;
    const multiPeriod = periodsAsc.length >= 2;
    const isCat = ds.valueType === 'categorical';

    const byNameMap = new Map(allStatePaths.map((sp) => [canonicalStateKey(sp.name), sp]));
    const sortedNames = allStatePaths.map((sp) => sp.name).sort((a, b) => a.localeCompare(b));
    const toVals = getExplorePeriodValuesMap(ds, toP);
    const fromVals = getExplorePeriodValuesMap(ds, fromP);
    const toMeta = getExplorePeriodMeta(ds, toP);

    if (!Array.isArray(state.exploreState.compareStates) || state.exploreState.compareStates.length < 2) {
      state.exploreState.compareStates = ['Rajasthan', 'Maharashtra', 'Kerala'];
    }
    const clampedRawStates = state.exploreState.compareStates.slice(0, 5);
    const resolvedStates = clampedRawStates.map((nm, idx) => {
      const hit = byNameMap.get(canonicalStateKey(nm));
      if (hit) return hit.name;
      const fallbackPool = ['Rajasthan', 'Maharashtra', 'Kerala', 'Gujarat', 'Tamil Nadu', 'Uttar Pradesh'];
      for (let i = 0; i < fallbackPool.length; i++) {
        const cand = byNameMap.get(canonicalStateKey(fallbackPool[i]));
        if (cand) return cand.name;
      }
      return sortedNames[idx] || sortedNames[0];
    });
    state.exploreState.compareStates = resolvedStates;

    const regNames = EXPLORE_REGIONS.map((r) => r.name);
    if (!regNames.includes(state.exploreState.compareRegion)) state.exploreState.compareRegion = 'North India';
    if (!regNames.includes(state.exploreState.compareRegionA)) state.exploreState.compareRegionA = 'North India';
    if (!regNames.includes(state.exploreState.compareRegionB)) state.exploreState.compareRegionB = 'South India';

    const compareBy = state.exploreState.compareBy === 'region' ? 'region' : 'states';
    state.exploreState.compareBy = compareBy;
    const regionMode = ['single', 'two_regions', 'custom_groups'].includes(state.exploreState.compareRegionMode)
      ? state.exploreState.compareRegionMode
      : 'single';
    state.exploreState.compareRegionMode = regionMode;
    const isDualCompare = compareBy === 'region' && (regionMode === 'two_regions' || regionMode === 'custom_groups');

    const resolveGroupPaths = (nameList) => {
      const seen = new Set();
      const res = [];
      (nameList || []).forEach((nm) => {
        const sp = byNameMap.get(canonicalStateKey(nm));
        if (sp && !seen.has(sp.fid)) {
          seen.add(sp.fid);
          res.push(sp);
        }
      });
      return res;
    };

    const activeRegionDef = EXPLORE_REGIONS.find((r) => r.name === state.exploreState.compareRegion) || EXPLORE_REGIONS[0];
    const regDefA = EXPLORE_REGIONS.find((r) => r.name === state.exploreState.compareRegionA) || EXPLORE_REGIONS[0];
    const regDefB = EXPLORE_REGIONS.find((r) => r.name === state.exploreState.compareRegionB) || EXPLORE_REGIONS[2] || EXPLORE_REGIONS[0];

    let groupA = null;
    let groupB = null;
    if (isDualCompare) {
      if (regionMode === 'two_regions') {
        groupA = { key: 'A', label: regDefA.name, color: '#14b8a6', paths: resolveGroupPaths(regDefA.states) };
        groupB = { key: 'B', label: regDefB.name, color: '#f59e0b', paths: resolveGroupPaths(regDefB.states) };
      } else {
        groupA = { key: 'A', label: 'Group A', color: '#14b8a6', paths: resolveGroupPaths(state.exploreState.compareGroupA) };
        groupB = { key: 'B', label: 'Group B', color: '#f59e0b', paths: resolveGroupPaths(state.exploreState.compareGroupB) };
      }
    }

    const targetStatePaths = compareBy === 'states'
      ? resolveGroupPaths(resolvedStates)
      : (isDualCompare ? [] : resolveGroupPaths(activeRegionDef.states));

    const stops = getSchemeStops(ds, 'value');
    const globalScale = isCat ? { min: 0, max: 1 } : computeExploreGlobalScale(ds, periodsAsc);
    let catColorMap = null;
    if (isCat) {
      const catCounts = {};
      Object.values(toVals).forEach((v) => {
        if (v != null && v !== '') catCounts[String(v)] = (catCounts[String(v)] || 0) + 1;
      });
      const allCats = (ds.series && Array.isArray(ds.series.all_categories) && ds.series.all_categories.length)
        ? ds.series.all_categories
        : Object.keys(catCounts).sort();
      catColorMap = resolveCategoryColorPlan(ds, allCats, catCounts).categoryColors;
    }

    const rankMap = isCat ? {} : computeExploreStateRankMap(ds, toP, allStatePaths);
    const natNums = [];
    allStatePaths.forEach((sp) => {
      const v = toVals[sp.fid];
      if (v != null && v !== '' && Number.isFinite(Number(v))) natNums.push(Number(v));
    });
    const summable = isSummableIndicator(ds);
    const indiaAvg = natNums.length ? (natNums.reduce((s, x) => s + x, 0) / natNums.length) : null;
    const indiaTotOrAvg = toMeta && toMeta.national_value != null && Number.isFinite(Number(toMeta.national_value))
      ? Number(toMeta.national_value)
      : (summable ? natNums.reduce((s, x) => s + x, 0) : indiaAvg);
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const borderStroke = isLight ? 'rgba(15, 23, 42, 0.36)' : 'rgba(226, 232, 240, 0.28)';

    // Primary indicator options + urban/rural variants
    const byCat = new Map();
    stateIndicators.forEach((item) => {
      const cat = item.category || 'Other';
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(item);
    });
    const indOptionsHtml = Array.from(byCat.entries()).map(([cat, list]) => `
      <optgroup label="${escapeHtml(cat)}">
        ${list.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === ds.id ? 'selected' : ''}>${escapeHtml(indDisplayName(item))}</option>`).join('')}
      </optgroup>`).join('');

    const sibs = getStateVariantSiblings(ds);
    const hasSectorVariants = ['total', 'urban', 'rural'].filter((k) => Boolean(sibs.variants[k])).length > 1;
    const activeVariantKey = parseIndicatorVariant(ds).variant || 'total';
    const sectorHtml = hasSectorVariants ? `
      <div class="segmented" id="explore-sector-group" role="group" aria-label="Sector">
        ${['total', 'urban', 'rural'].map((vk) => {
          const target = sibs.variants[vk];
          const lbl = vk.charAt(0).toUpperCase() + vk.slice(1);
          return `<button type="button" class="seg-btn ${vk === activeVariantKey ? 'active' : ''}" data-exp-variant="${vk}" ${target ? '' : 'disabled'}>${lbl}</button>`;
        }).join('')}
      </div>` : '';

    // Pickers bar HTML
    let pickersHtml = '';
    if (compareBy === 'states') {
      const slotsHtml = resolvedStates.map((curName, idx) => {
        const opts = sortedNames.map((nm) => `<option value="${escapeHtml(nm)}" ${nm === curName ? 'selected' : ''}>${escapeHtml(nm)}</option>`).join('');
        const rmBtn = resolvedStates.length > 2
          ? `<button type="button" class="explore-cmp-rm-btn" data-cmp-rm="${idx}" title="Remove state" aria-label="Remove state">&times;</button>`
          : '';
        return `
          <label class="explore-cmp-slot">
            <span class="explore-cmp-dot" style="background:${EXPLORE_CMP_PALETTE[idx % EXPLORE_CMP_PALETTE.length]}"></span>
            <select class="explore-select explore-cmp-state-sel" data-cmp-slot="${idx}" aria-label="Compare State ${idx + 1}">${opts}</select>
            ${rmBtn}
          </label>`;
      }).join('');
      const addBtn = resolvedStates.length < 5
        ? `<button type="button" class="btn btn-sm btn-ghost explore-cmp-add-btn" id="explore-cmp-add-state">+ Add State (${resolvedStates.length}/5)</button>`
        : '';
      pickersHtml = slotsHtml + addBtn;
    } else {
      const regModeSeg = `
        <div class="explore-mode-seg" role="group" aria-label="Region comparison mode">
          <button type="button" class="seg-btn ${regionMode === 'single' ? 'active' : ''}" data-exp-regmode="single">Single Region</button>
          <button type="button" class="seg-btn ${regionMode === 'two_regions' ? 'active' : ''}" data-exp-regmode="two_regions">Two Regions</button>
          <button type="button" class="seg-btn ${regionMode === 'custom_groups' ? 'active' : ''}" data-exp-regmode="custom_groups">Custom Groups</button>
        </div>`;

      if (regionMode === 'single') {
        const regOpts = EXPLORE_REGIONS.map((r) =>
          `<option value="${escapeHtml(r.name)}" ${r.name === activeRegionDef.name ? 'selected' : ''}>${escapeHtml(r.name)} (${r.states.length})</option>`
        ).join('');
        pickersHtml = regModeSeg + `
          <label class="explore-cmp-slot">
            <span class="explore-cmp-dot" style="background:var(--accent)"></span>
            <select class="explore-select" id="explore-cmp-region-sel" aria-label="Select Region">${regOpts}</select>
          </label>`;
      } else if (regionMode === 'two_regions') {
        const optsA = EXPLORE_REGIONS.map((r) =>
          `<option value="${escapeHtml(r.name)}" ${r.name === regDefA.name ? 'selected' : ''}>${escapeHtml(r.name)} (${r.states.length})</option>`
        ).join('');
        const optsB = EXPLORE_REGIONS.map((r) =>
          `<option value="${escapeHtml(r.name)}" ${r.name === regDefB.name ? 'selected' : ''}>${escapeHtml(r.name)} (${r.states.length})</option>`
        ).join('');
        pickersHtml = regModeSeg + `
          <label class="explore-cmp-slot">
            <span class="explore-cmp-dot" style="background:#14b8a6"></span>
            <select class="explore-select" id="explore-cmp-reg-a" aria-label="First region">${optsA}</select>
          </label>
          <span style="font-size:11.5px;color:var(--text-3);font-weight:700">vs</span>
          <label class="explore-cmp-slot">
            <span class="explore-cmp-dot" style="background:#f59e0b"></span>
            <select class="explore-select" id="explore-cmp-reg-b" aria-label="Second region">${optsB}</select>
          </label>`;
      } else {
        const buildGroupPicker = (key, color, selectedNames) => {
          const isOpen = state.exploreState.compareGroupMenuOpen === key;
          const selSet = new Set(selectedNames.map((n) => canonicalStateKey(n)));
          const q = normText(state.exploreState.compareGroupSearch || '');
          const filteredNames = q ? sortedNames.filter((n) => normText(n).includes(q)) : sortedNames;
          const presetOpts = `<option value="">Load Region…</option>` +
            EXPLORE_REGIONS.map((r) => `<option value="${escapeHtml(r.name)}">${escapeHtml(r.name)}</option>`).join('');
          const listHtml = filteredNames.map((nm) => {
            const chk = selSet.has(canonicalStateKey(nm)) ? 'checked' : '';
            return `<label class="explore-grp-item"><input type="checkbox" class="explore-grp-cb" data-grp-key="${key}" value="${escapeHtml(nm)}" ${chk}/><span>${escapeHtml(nm)}</span></label>`;
          }).join('');
          const menuHtml = isOpen ? `
            <div class="explore-grp-menu" data-grp-menu="${key}">
              <input type="search" class="explore-grp-search" data-grp-search="${key}" placeholder="Filter states..." value="${escapeHtml(state.exploreState.compareGroupSearch || '')}" autocomplete="off" />
              <div class="explore-grp-tools">
                <select class="explore-grp-preset" data-grp-preset="${key}" aria-label="Load region into Group ${key}">${presetOpts}</select>
                <button type="button" class="btn btn-sm btn-ghost" data-grp-clear="${key}">Clear</button>
              </div>
              <div class="explore-grp-list" data-grp-list="${key}">${listHtml || '<div style="padding:8px;color:var(--text-3);font-size:11.5px;">No matching states</div>'}</div>
              <div class="explore-grp-footer">
                <span>${selectedNames.length} selected</span>
                <button type="button" class="btn btn-sm btn-primary" data-grp-done="${key}">Done</button>
              </div>
            </div>` : '';
          return `
            <div class="explore-grp-picker" data-grp-wrap="${key}">
              <button type="button" class="explore-grp-btn" data-grp-toggle="${key}">
                <span class="explore-cmp-dot" style="background:${color}"></span>
                <span>Group ${key} (${selectedNames.length})</span>
                <span aria-hidden="true">&#9662;</span>
              </button>
              ${menuHtml}
            </div>`;
        };
        pickersHtml = regModeSeg +
          buildGroupPicker('A', '#14b8a6', state.exploreState.compareGroupA || []) +
          `<span style="font-size:11.5px;color:var(--text-3);font-weight:700">vs</span>` +
          buildGroupPicker('B', '#f59e0b', state.exploreState.compareGroupB || []);
      }
    }

    const fromOpts = periodsAsc.map((p) => `<option value="${escapeHtml(p.label)}" ${p.label === fromP ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('');
    const toOpts = periodsAsc.map((p) => `<option value="${escapeHtml(p.label)}" ${p.label === toP ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('');
    const periodControlsHtml = multiPeriod
      ? `<span style="font-size:12px;color:var(--text-3)">From</span>
         <select class="explore-select" id="explore-cmp-from" aria-label="Compare From period">${fromOpts}</select>
         <span style="font-size:12px;color:var(--text-3)">To</span>
         <select class="explore-select" id="explore-cmp-to" aria-label="Compare To period">${toOpts}</select>`
      : `<span class="explore-cmp-region-pill">${escapeHtml(toP || 'Static')}</span>`;

    // Band 1 & Band 2 & Band 3 Builders
    let topBandHtml = '';
    let chartsBandHtml = '';
    let scorecardHtml = '';
    let regNameByFid = {};

    const pickedScore = collectScorecardIndicators(stateIndicators, ds);

    if (isDualCompare) {
      // ----- DUAL GROUP COMPARISON (Two Regions OR Custom Groups Bunch vs Bunch) -----
      const renderDualCard = (grp) => {
        const stats = summarizeExploreGroupStats(grp.paths, ds, toVals, fromVals, multiPeriod, isCat, summable, indiaTotOrAvg);
        const proj = grp.paths.length
          ? projectExploreFeatures(grp.paths.map((s) => s.feat), `cmpgrp::${grp.key}::${grp.paths.map((p) => p.fid).join(',')}`, null, 280, 220, 0.08)
          : [];
        const polysHtml = proj.map((rp) => {
          const fill = exploreColorForVal(ds, toVals[rp.fid], globalScale.min, globalScale.max, stops, catColorMap);
          return `<path class="explore-state-poly explore-cmp-reg-poly" data-fid="${escapeHtml(rp.fid)}" d="${rp.d}" fill="${escapeHtml(fill)}" stroke="${borderStroke}" stroke-width="1"/>`;
        }).join('');
        grp.paths.forEach((sp) => { regNameByFid[sp.fid] = sp.name; });

        const shiftColor = stats.delta != null ? getDeltaTextColor(stats.delta, ds) : 'var(--text)';
        const emptyHint = !grp.paths.length
          ? '<div style="font-size:12px;color:var(--text-3);padding:12px 0">Select 1 or more states above to compare.</div>'
          : '';
        return `
          <div class="explore-cmp-dual-card" style="border-top-color:${grp.color}">
            <div class="explore-cmp-card-hdr">
              <div class="explore-cmp-card-title">
                <span class="explore-cmp-dot" style="background:${grp.color}"></span>
                <span>${escapeHtml(grp.label)}</span>
              </div>
              <span class="explore-cmp-region-pill">${stats.reportingCount}/${stats.totalStates} states · ${escapeHtml(toP || 'Static')}</span>
            </div>
            <div class="explore-cmp-dual-body">
              <div class="explore-cmp-dual-map">
                <svg viewBox="0 0 280 220" xmlns="http://www.w3.org/2000/svg">${polysHtml}</svg>
              </div>
              <div class="explore-cmp-metrics">
                ${emptyHint || `
                  <div class="explore-kpi-lbl">${summable ? 'Group Total' : 'Group Average'} (${escapeHtml(toP || 'Latest')})</div>
                  <div class="explore-cmp-main-val">${escapeHtml(!isCat && stats.statTo != null ? formatDatasetValue(stats.statTo, ds, true, 'value') : `${stats.reportingCount} states`)}</div>
                  <div class="explore-cmp-sub-row"><span>vs India</span><strong>${escapeHtml(stats.vsIndiaText)}</strong></div>
                  ${stats.delta != null ? `<div class="explore-cmp-sub-row"><span>${escapeHtml(fromP)} → ${escapeHtml(toP)}</span><strong style="color:${shiftColor}">${escapeHtml(formatExploreDelta(stats.delta, ds))}</strong></div>` : ''}
                  ${stats.top ? `<div class="explore-cmp-sub-row"><span>Highest</span><strong>${escapeHtml(stats.top.name)} (${escapeHtml(formatDatasetValue(stats.top.val, ds, true, 'value'))})</strong></div>` : ''}
                  ${stats.low && stats.low.fid !== (stats.top && stats.top.fid) ? `<div class="explore-cmp-sub-row"><span>Lowest</span><strong>${escapeHtml(stats.low.name)} (${escapeHtml(formatDatasetValue(stats.low.val, ds, true, 'value'))})</strong></div>` : ''}
                `}
              </div>
            </div>
            <div class="explore-cmp-dual-states"><strong>States (${grp.paths.length}):</strong> ${escapeHtml(grp.paths.length ? grp.paths.map((s) => s.name).join(', ') : 'None selected')}</div>
          </div>`;
      };

      topBandHtml = `<div class="explore-cmp-dual-grid">${renderDualCard(groupA)}${renderDualCard(groupB)}</div>`;

      if (isCat) {
        chartsBandHtml = `
          <section class="explore-section">
            <div class="explore-sec-hdr">
              <div><h2 class="explore-sec-title">Group Trajectory &amp; State Comparison</h2><div class="explore-sec-sub">Switch to a numeric indicator to plot group trajectories and ranked state comparisons.</div></div>
            </div>
          </section>`;
        state._exploreCmpPtMeta = [];
        state._exploreCmpBarRowsByFid = {};
      } else {
        const computeGroupSeries = (grp) => periodsAsc.map((p) => {
          const vm = getExplorePeriodValuesMap(ds, p.label);
          const nums = [];
          grp.paths.forEach((sp) => {
            const v = vm[sp.fid];
            if (v != null && v !== '' && Number.isFinite(Number(v))) nums.push(Number(v));
          });
          if (!nums.length) return null;
          const sum = nums.reduce((s, x) => s + x, 0);
          return summable ? sum : sum / nums.length;
        });
        const dualSeries = [
          { fid: 'grpA', name: groupA.label, color: groupA.color, points: computeGroupSeries(groupA) },
          { fid: 'grpB', name: groupB.label, color: groupB.color, points: computeGroupSeries(groupB) }
        ];
        const allIndiaLine = periodsAsc.map((p) => {
          const pm = getExplorePeriodMeta(ds, p.label);
          if (pm && pm.national_value != null && Number.isFinite(Number(pm.national_value))) return Number(pm.national_value);
          const vm = getExplorePeriodValuesMap(ds, p.label);
          const arr = Object.values(vm).filter((x) => x != null && x !== '' && Number.isFinite(Number(x))).map(Number);
          if (!arr.length) return null;
          const s = arr.reduce((acc, x) => acc + x, 0);
          return summable ? s : s / arr.length;
        });
        const trajRes = renderExploreCompareTrajectorySvg(ds, periodsAsc, dualSeries, allIndiaLine);
        state._exploreCmpPtMeta = (trajRes && trajRes.ptMeta) ? trajRes.ptMeta : [];

        const seenBar = new Map();
        const pushGrpBars = (grp) => {
          grp.paths.forEach((sp) => {
            if (seenBar.has(sp.fid)) {
              const prev = seenBar.get(sp.fid);
              prev.color = '#a855f7';
              prev.name = `${sp.name} (Both)`;
              return;
            }
            const vTo = toVals[sp.fid];
            const vFrom = fromVals[sp.fid];
            const nTo = (vTo != null && vTo !== '' && Number.isFinite(Number(vTo))) ? Number(vTo) : null;
            const nFrom = (vFrom != null && vFrom !== '' && Number.isFinite(Number(vFrom))) ? Number(vFrom) : null;
            seenBar.set(sp.fid, {
              fid: sp.fid,
              name: sp.name,
              val: nTo,
              delta: (multiPeriod && nTo != null && nFrom != null) ? (nTo - nFrom) : null,
              color: grp.color
            });
          });
        };
        pushGrpBars(groupA);
        pushGrpBars(groupB);
        const barRows = Array.from(seenBar.values()).sort((a, b) => (b.val ?? -Infinity) - (a.val ?? -Infinity));
        state._exploreCmpBarRowsByFid = Object.fromEntries(barRows.map((r) => [r.fid, r]));

        const trajLegendHtml =
          `<span class="explore-cmp-legend-item"><span class="explore-cmp-dot" style="background:${groupA.color}"></span><span>${escapeHtml(groupA.label)}</span></span>` +
          `<span class="explore-cmp-legend-item"><span class="explore-cmp-dot" style="background:${groupB.color}"></span><span>${escapeHtml(groupB.label)}</span></span>` +
          `<span class="explore-cmp-legend-item"><span style="display:inline-block;width:14px;border-top:2px dashed var(--text-3)"></span><span>${summable ? 'India Total' : 'India Avg'}</span></span>`;

        chartsBandHtml = `
          <section class="explore-section">
            <div class="explore-charts-grid">
              <div class="explore-chart-panel">
                <div class="explore-chart-hdr">
                  <span class="explore-chart-title">${escapeHtml(groupA.label)} vs ${escapeHtml(groupB.label)} Trajectory</span>
                  <span class="explore-chart-note">Hover points for values</span>
                </div>
                <div class="explore-cmp-legend">${trajLegendHtml}</div>
                <div>${typeof trajRes === 'string' ? trajRes : trajRes.svg}</div>
              </div>
              <div class="explore-chart-panel">
                <div class="explore-chart-hdr">
                  <span class="explore-chart-title">All States Ranked (${escapeHtml(toP || 'Latest')})</span>
                  <span class="explore-chart-note">Teal = ${escapeHtml(groupA.label)} · Amber = ${escapeHtml(groupB.label)}</span>
                </div>
                <div class="explore-updown-scroll">${renderExploreCompareBarsSvg(barRows, ds, multiPeriod)}</div>
              </div>
            </div>
          </section>`;
      }

      scorecardHtml = await buildFullCrossIndicatorScorecard({
        pickedScore,
        geoLevel: 'states',
        allPaths: allStatePaths,
        dualGroups: {
          groupA,
          groupB,
          showBenchmark: true,
          benchmarkLabel: 'India'
        },
        subTitle: `${groupA.label} vs ${groupB.label} (${summable ? 'Totals / Averages by indicator' : 'Group averages'}) across ${pickedScore.length} indicators`
      });
    } else {
      // ----- PICK STATES (2–5) OR SINGLE REGION -----
      if (compareBy === 'states') {
        const cardsHtml = targetStatePaths.map((sp, idx) => {
          const accent = EXPLORE_CMP_PALETTE[idx % EXPLORE_CMP_PALETTE.length];
          const rawTo = toVals[sp.fid];
          const rawFrom = fromVals[sp.fid];
          const numTo = (rawTo != null && rawTo !== '' && Number.isFinite(Number(rawTo))) ? Number(rawTo) : null;
          const numFrom = (rawFrom != null && rawFrom !== '' && Number.isFinite(Number(rawFrom))) ? Number(rawFrom) : null;
          const delta = (multiPeriod && !isCat && numTo != null && numFrom != null) ? (numTo - numFrom) : null;
          const pct = (delta != null && Math.abs(numFrom) > 1e-9) ? (delta / Math.abs(numFrom)) * 100 : null;
          const vsInd = (!isCat && numTo != null && indiaAvg != null) ? (numTo - indiaAvg) : null;
          const rInfo = rankMap[sp.fid];
          const mini = projectExploreFeatures([sp.feat], `cmp1::${sp.fid}`, null, 220, 180, 0.08)[0];
          const fill = exploreColorForVal(ds, rawTo, globalScale.min, globalScale.max, stops, catColorMap);

          return `
            <div class="explore-cmp-state-card" style="border-top-color:${accent}">
              <div class="explore-cmp-card-hdr">
                <div class="explore-cmp-card-title">
                  <span class="explore-cmp-dot" style="background:${accent}"></span>
                  <span>${escapeHtml(sp.name)}</span>
                </div>
                <span class="explore-cmp-region-pill">${escapeHtml(getStateRegionName(sp.name))}</span>
              </div>
              <div class="explore-cmp-card-body">
                <div class="explore-cmp-mini-map">
                  <svg viewBox="0 0 220 180" xmlns="http://www.w3.org/2000/svg">
                    ${mini ? `<path d="${mini.d}" fill="${escapeHtml(fill)}" stroke="${borderStroke}" stroke-width="1.2"/>` : ''}
                  </svg>
                </div>
                <div class="explore-cmp-metrics">
                  <div class="explore-kpi-lbl">${escapeHtml(toP || 'Latest')} Value</div>
                  <div class="explore-cmp-main-val">${escapeHtml(formatDatasetValue(rawTo, ds, true, 'value'))}</div>
                  ${rInfo ? `<div class="explore-cmp-sub-row"><span>India Rank</span><strong>#${rInfo.rank} / ${rInfo.total}</strong></div>` : ''}
                  ${vsInd != null ? `<div class="explore-cmp-sub-row"><span>vs India Avg</span><strong style="color:${getDeltaTextColor(vsInd, ds)}">${escapeHtml(formatExploreDelta(vsInd, ds))}</strong></div>` : ''}
                  ${delta != null ? `<div class="explore-cmp-sub-row"><span>${escapeHtml(fromP)} → ${escapeHtml(toP)}</span><strong style="color:${getDeltaTextColor(delta, ds)}">${escapeHtml(formatExploreDelta(delta, ds))}${pct != null ? ` (${pct >= 0 ? '+' : ''}${stripTrailingZeros(pct.toFixed(1))}%)` : ''}</strong></div>` : ''}
                </div>
              </div>
            </div>`;
        }).join('');
        topBandHtml = `<div class="explore-cmp-cards cols-${targetStatePaths.length}">${cardsHtml}</div>`;
      } else {
        const regProj = projectExploreFeatures(
          targetStatePaths.map((s) => s.feat),
          `cmpreg::${activeRegionDef.name}`,
          null,
          400,
          320,
          0.07
        );
        const regPolysHtml = regProj.map((rp) => {
          const fill = exploreColorForVal(ds, toVals[rp.fid], globalScale.min, globalScale.max, stops, catColorMap);
          return `<path class="explore-state-poly explore-cmp-reg-poly" data-fid="${escapeHtml(rp.fid)}" d="${rp.d}" fill="${escapeHtml(fill)}" stroke="${borderStroke}" stroke-width="1"/>`;
        }).join('');
        regNameByFid = Object.fromEntries(targetStatePaths.map((sp) => [sp.fid, sp.name]));

        const regStats = summarizeExploreGroupStats(targetStatePaths, ds, toVals, fromVals, multiPeriod, isCat, summable, indiaTotOrAvg);
        topBandHtml = `
          <div class="explore-cmp-region-grid">
            <div class="explore-cmp-region-map-card">
              <div class="explore-map-hdr">
                <span style="font-size:13px;font-weight:700;color:var(--text)">${escapeHtml(activeRegionDef.name)}</span>
                <span class="explore-map-meta">${regStats.reportingCount}/${targetStatePaths.length} reporting · ${escapeHtml(toP || 'Static')}</span>
              </div>
              <div class="explore-cmp-region-svg-wrap">
                <svg viewBox="0 0 400 320" xmlns="http://www.w3.org/2000/svg">${regPolysHtml}</svg>
              </div>
            </div>
            <div class="explore-cmp-region-right">
              <div class="explore-kpi-grid">
                <div class="explore-kpi-card">
                  <div class="explore-kpi-lbl">Region ${summable ? 'Total' : 'Average'} (${escapeHtml(toP || 'Latest')})</div>
                  <div class="explore-kpi-val">${escapeHtml(!isCat && regStats.statTo != null ? formatDatasetValue(regStats.statTo, ds, true, 'value') : `${regStats.reportingCount} states`)}</div>
                  <div class="explore-kpi-sub">${escapeHtml(regStats.vsIndiaText)}</div>
                </div>
                <div class="explore-kpi-card">
                  <div class="explore-kpi-lbl">${multiPeriod ? `Region Shift (${escapeHtml(fromP)} → ${escapeHtml(toP)})` : 'States in Region'}</div>
                  <div class="explore-kpi-val ${multiPeriod && !isCat ? getDeltaCssClass(regStats.delta, ds, 'explore') : ''}">${escapeHtml(multiPeriod && !isCat ? formatExploreDelta(regStats.delta, ds) : String(targetStatePaths.length))}</div>
                  <div class="explore-kpi-sub">${multiPeriod && regStats.statFrom != null && regStats.statTo != null ? `${formatDatasetValue(regStats.statFrom, ds, true, 'value')} → ${formatDatasetValue(regStats.statTo, ds, true, 'value')}` : activeRegionDef.states.slice(0, 3).join(', ') + '…'}</div>
                </div>
                <div class="explore-kpi-card">
                  <div class="explore-kpi-lbl">Highest in Region</div>
                  <div class="explore-kpi-val ${getIndicatorDirection(ds) === 'lower_better' ? 'is-down' : (getIndicatorDirection(ds) === 'neutral' ? 'is-neutral' : 'is-up')}">${escapeHtml(regStats.top ? formatDatasetValue(regStats.top.val, ds, true, 'value') : '—')}</div>
                  <div class="explore-kpi-sub">${escapeHtml(regStats.top ? regStats.top.name : '—')}</div>
                </div>
                <div class="explore-kpi-card">
                  <div class="explore-kpi-lbl">Lowest in Region</div>
                  <div class="explore-kpi-val ${getIndicatorDirection(ds) === 'lower_better' ? 'is-up' : ''}">${escapeHtml(regStats.low ? formatDatasetValue(regStats.low.val, ds, true, 'value') : '—')}</div>
                  <div class="explore-kpi-sub">${escapeHtml(regStats.low ? regStats.low.name : '—')}</div>
                </div>
              </div>
              <div class="explore-insights-list">
                <span><strong>Included States (${targetStatePaths.length}):</strong> ${escapeHtml(targetStatePaths.map((s) => s.name).join(', '))}</span>
              </div>
            </div>
          </div>`;
      }

      if (isCat) {
        chartsBandHtml = `
          <section class="explore-section">
            <div class="explore-sec-hdr">
              <div><h2 class="explore-sec-title">Trajectory &amp; Bar Comparison</h2><div class="explore-sec-sub">Switch to a numeric indicator to plot multi-year state trajectories and bar comparisons.</div></div>
            </div>
          </section>`;
        state._exploreCmpPtMeta = [];
        state._exploreCmpBarRowsByFid = {};
      } else {
        const seriesList = targetStatePaths.map((sp, idx) => ({
          fid: sp.fid,
          name: sp.name,
          color: EXPLORE_CMP_PALETTE[idx % EXPLORE_CMP_PALETTE.length],
          points: periodsAsc.map((p) => {
            const v = getExplorePeriodValuesMap(ds, p.label)[sp.fid];
            return (v != null && v !== '' && Number.isFinite(Number(v))) ? Number(v) : null;
          })
        }));
        const allIndiaLine = periodsAsc.map((p) => {
          const pm = getExplorePeriodMeta(ds, p.label);
          if (!summable && pm && pm.national_value != null && Number.isFinite(Number(pm.national_value))) {
            return Number(pm.national_value);
          }
          const vm = getExplorePeriodValuesMap(ds, p.label);
          const arr = Object.values(vm).filter((x) => x != null && x !== '' && Number.isFinite(Number(x))).map(Number);
          return arr.length ? (arr.reduce((s, x) => s + x, 0) / arr.length) : null;
        });
        const trajRes = renderExploreCompareTrajectorySvg(ds, periodsAsc, seriesList, allIndiaLine);
        state._exploreCmpPtMeta = (trajRes && trajRes.ptMeta) ? trajRes.ptMeta : [];

        const barRows = targetStatePaths.map((sp, idx) => {
          const vTo = toVals[sp.fid];
          const vFrom = fromVals[sp.fid];
          const nTo = (vTo != null && vTo !== '' && Number.isFinite(Number(vTo))) ? Number(vTo) : null;
          const nFrom = (vFrom != null && vFrom !== '' && Number.isFinite(Number(vFrom))) ? Number(vFrom) : null;
          return {
            fid: sp.fid,
            name: sp.name,
            val: nTo,
            delta: (multiPeriod && nTo != null && nFrom != null) ? (nTo - nFrom) : null,
            color: EXPLORE_CMP_PALETTE[idx % EXPLORE_CMP_PALETTE.length]
          };
        }).sort((a, b) => (b.val ?? -Infinity) - (a.val ?? -Infinity));
        state._exploreCmpBarRowsByFid = Object.fromEntries(barRows.map((r) => [r.fid, r]));

        const trajLegendHtml = seriesList.map((s) =>
          `<span class="explore-cmp-legend-item"><span class="explore-cmp-dot" style="background:${s.color}"></span><span>${escapeHtml(s.name)}</span></span>`
        ).join('') + `<span class="explore-cmp-legend-item"><span style="display:inline-block;width:14px;border-top:2px dashed var(--text-3)"></span><span>India Avg</span></span>`;

        chartsBandHtml = `
          <section class="explore-section">
            <div class="explore-charts-grid">
              <div class="explore-chart-panel">
                <div class="explore-chart-hdr">
                  <span class="explore-chart-title">Multi-Year Comparison Trajectory</span>
                  <span class="explore-chart-note">Hover points for exact values</span>
                </div>
                <div class="explore-cmp-legend">${trajLegendHtml}</div>
                <div>${typeof trajRes === 'string' ? trajRes : trajRes.svg}</div>
              </div>
              <div class="explore-chart-panel">
                <div class="explore-chart-hdr">
                  <span class="explore-chart-title">Ranked Snapshot (${escapeHtml(toP || 'Latest')})${multiPeriod ? ` &amp; Shift (${escapeHtml(fromP)} → ${escapeHtml(toP)})` : ''}</span>
                </div>
                <div class="explore-updown-scroll">${renderExploreCompareBarsSvg(barRows, ds, multiPeriod)}</div>
              </div>
            </div>
          </section>`;
      }

      const colStates = targetStatePaths;
      scorecardHtml = await buildFullCrossIndicatorScorecard({
        pickedScore,
        geoLevel: 'states',
        allPaths: allStatePaths,
        colEntities: colStates,
        subTitle: compareBy === 'region'
          ? `All ${colStates.length} states in ${activeRegionDef.name} side by side across ${pickedScore.length} indicators · ▲/▼ shifts compare latest vs prior round`
          : `Latest values, India ranks, and shifts vs prior round across ${pickedScore.length} indicators`
      });
    }

    const legendHtml = buildExploreLegendHtml(ds, isCat, globalScale, stops);
    const geoSelectHtml = resolveExploreGeoSelectHtml('states', '', '');

    const eyebrowText = compareBy === 'states'
      ? `Explore · ${targetStatePaths.length}-State Comparison`
      : (regionMode === 'two_regions'
        ? `Explore · ${regDefA.name} vs ${regDefB.name}`
        : (regionMode === 'custom_groups'
          ? `Explore · Custom Groups (${groupA.paths.length} vs ${groupB.paths.length} states)`
          : `Explore · ${activeRegionDef.name} Region`));

    shell.innerHTML = buildExploreTopbarHtml({
      geoLevel: 'states',
      expMode: 'compare',
      ds,
      legendHtml,
      eyebrow: eyebrowText,
      geoSelectHtml,
      sectorHtml,
      indOptionsHtml
    }) + `
      <div class="explore-compare-bar" id="explore-compare-bar">
        <div class="explore-cmp-pickers">
          <div class="explore-mode-seg" role="group" aria-label="Compare type">
            <button type="button" class="seg-btn ${compareBy === 'states' ? 'active' : ''}" data-exp-cmpby="states">Pick States</button>
            <button type="button" class="seg-btn ${compareBy === 'region' ? 'active' : ''}" data-exp-cmpby="region">By Region</button>
          </div>
          ${pickersHtml}
        </div>
        <div class="explore-controls">${periodControlsHtml}</div>
      </div>

      ${topBandHtml}
      ${chartsBandHtml}
      ${scorecardHtml}
    `;

    // Wire compare page events
    wireExploreCommonTopbarEvents(shell, ds, sibs);
    wireFullScorecardEvents(shell);
    shell.querySelectorAll('[data-exp-cmpby]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.exploreState.compareGroupMenuOpen = '';
        state.exploreState.compareBy = btn.dataset.expCmpby;
        await renderExplorePage();
      });
    });
    shell.querySelectorAll('[data-exp-regmode]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.exploreState.compareGroupMenuOpen = '';
        state.exploreState.compareRegionMode = btn.dataset.expRegmode;
        await renderExplorePage();
      });
    });
    shell.querySelectorAll('.explore-cmp-state-sel').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const idx = Number(sel.dataset.cmpSlot);
        state.exploreState.compareStates[idx] = sel.value;
        await renderExplorePage();
      });
    });
    shell.querySelectorAll('[data-cmp-rm]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        if (state.exploreState.compareStates.length <= 2) return;
        state.exploreState.compareStates.splice(Number(btn.dataset.cmpRm), 1);
        await renderExplorePage();
      });
    });
    if ($('explore-cmp-add-state')) {
      $('explore-cmp-add-state').addEventListener('click', async () => {
        if (state.exploreState.compareStates.length >= 5) return;
        const used = new Set(state.exploreState.compareStates.map((s) => canonicalStateKey(s)));
        const prefOrder = ['Gujarat', 'Tamil Nadu', 'Uttar Pradesh', 'West Bengal', 'Karnataka', 'Bihar', 'Assam'];
        const nextName = prefOrder.find((n) => !used.has(canonicalStateKey(n)) && byNameMap.has(canonicalStateKey(n)))
          || sortedNames.find((n) => !used.has(canonicalStateKey(n)))
          || sortedNames[0];
        if (nextName) state.exploreState.compareStates.push(nextName);
        await renderExplorePage();
      });
    }
    if ($('explore-cmp-region-sel')) {
      $('explore-cmp-region-sel').addEventListener('change', async (e) => {
        state.exploreState.compareRegion = e.target.value;
        await renderExplorePage();
      });
    }
    if ($('explore-cmp-reg-a')) {
      $('explore-cmp-reg-a').addEventListener('change', async (e) => {
        state.exploreState.compareRegionA = e.target.value;
        await renderExplorePage();
      });
    }
    if ($('explore-cmp-reg-b')) {
      $('explore-cmp-reg-b').addEventListener('change', async (e) => {
        state.exploreState.compareRegionB = e.target.value;
        await renderExplorePage();
      });
    }
    if ($('explore-cmp-from')) {
      $('explore-cmp-from').addEventListener('change', async (e) => {
        state.exploreState.compareFromPeriod = e.target.value;
        await renderExplorePage();
      });
    }
    if ($('explore-cmp-to')) {
      $('explore-cmp-to').addEventListener('change', async (e) => {
        state.exploreState.compareToPeriod = e.target.value;
        await renderExplorePage();
      });
    }

    // Custom Group multi-select menu wiring
    shell.querySelectorAll('.explore-grp-menu').forEach((menu) => {
      menu.addEventListener('click', (e) => e.stopPropagation());
    });
    shell.querySelectorAll('[data-grp-toggle]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const k = btn.dataset.grpToggle;
        state.exploreState.compareGroupSearch = '';
        state.exploreState.compareGroupMenuOpen = (state.exploreState.compareGroupMenuOpen === k) ? '' : k;
        await renderExplorePage();
      });
    });
    shell.querySelectorAll('[data-grp-done]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.exploreState.compareGroupMenuOpen = '';
        state.exploreState.compareGroupSearch = '';
        await renderExplorePage();
      });
    });
    shell.querySelectorAll('[data-grp-clear]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const k = btn.dataset.grpClear;
        if (k === 'A') state.exploreState.compareGroupA = [];
        else state.exploreState.compareGroupB = [];
        await renderExplorePage();
      });
    });
    shell.querySelectorAll('[data-grp-preset]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const reg = EXPLORE_REGIONS.find((r) => r.name === sel.value);
        if (!reg) return;
        const k = sel.dataset.grpPreset;
        if (k === 'A') state.exploreState.compareGroupA = reg.states.slice();
        else state.exploreState.compareGroupB = reg.states.slice();
        await renderExplorePage();
      });
    });
    shell.querySelectorAll('[data-grp-search]').forEach((inp) => {
      inp.addEventListener('input', () => {
        state.exploreState.compareGroupSearch = inp.value;
        const q = normText(inp.value);
        const listEl = shell.querySelector(`[data-grp-list="${inp.dataset.grpSearch}"]`);
        if (!listEl) return;
        listEl.querySelectorAll('.explore-grp-item').forEach((row) => {
          const nm = normText(row.textContent || '');
          row.style.display = (!q || nm.includes(q)) ? '' : 'none';
        });
      });
    });
    shell.querySelectorAll('.explore-grp-cb').forEach((cb) => {
      cb.addEventListener('change', async () => {
        const k = cb.dataset.grpKey;
        const listKey = k === 'A' ? 'compareGroupA' : 'compareGroupB';
        const curList = (state.exploreState[listKey] || []).slice();
        const nmKey = canonicalStateKey(cb.value);
        const existingIdx = curList.findIndex((x) => canonicalStateKey(x) === nmKey);
        if (cb.checked && existingIdx < 0) curList.push(cb.value);
        else if (!cb.checked && existingIdx >= 0) curList.splice(existingIdx, 1);
        state.exploreState[listKey] = curList;
        const listEl = shell.querySelector(`[data-grp-list="${k}"]`);
        const prevScroll = listEl ? listEl.scrollTop : 0;
        await renderExplorePage();
        const newListEl = shell.querySelector(`[data-grp-list="${k}"]`);
        if (newListEl) newListEl.scrollTop = prevScroll;
      });
    });

    shell.querySelectorAll('.explore-cmp-reg-poly').forEach((poly) => {
      poly.addEventListener('mousemove', (e) => {
        const fid = poly.dataset.fid;
        shell.querySelectorAll('.explore-cmp-reg-poly').forEach((p) => {
          p.classList.toggle('is-hovered', p.dataset.fid === fid);
          p.classList.toggle('is-dim', p.dataset.fid !== fid);
        });
        const rInfo = rankMap[fid];
        const html = `<div class="eht-title">${escapeHtml(regNameByFid[fid] || fid)}</div>` +
          `<div class="eht-row"><span>${escapeHtml(toP || 'Latest')}</span><strong>${escapeHtml(formatDatasetValue(toVals[fid], ds, true, 'value'))}</strong></div>` +
          (multiPeriod ? `<div class="eht-row"><span>${escapeHtml(fromP)}</span><strong>${escapeHtml(formatDatasetValue(fromVals[fid], ds, true, 'value'))}</strong></div>` : '') +
          (rInfo ? `<div class="eht-row"><span>India Rank</span><strong>#${rInfo.rank} / ${rInfo.total}</strong></div>` : '');
        showExploreHoverTip(e.clientX, e.clientY, html);
      });
      poly.addEventListener('mouseleave', () => {
        shell.querySelectorAll('.explore-cmp-reg-poly').forEach((p) => {
          p.classList.remove('is-hovered', 'is-dim');
        });
        hideExploreHoverTip();
      });
    });

    shell.querySelectorAll('.explore-cmp-pt').forEach((ptEl) => {
      ptEl.addEventListener('mousemove', (e) => {
        const pt = (state._exploreCmpPtMeta || [])[Number(ptEl.dataset.cmpPt)];
        if (!pt) return;
        const html = `<div class="eht-title">${escapeHtml(pt.name)}</div>` +
          `<div class="eht-row"><span>${escapeHtml(pt.period)}</span><strong>${escapeHtml(formatDatasetValue(pt.value, ds, true, 'value'))}</strong></div>`;
        showExploreHoverTip(e.clientX, e.clientY, html);
      });
      ptEl.addEventListener('mouseleave', hideExploreHoverTip);
    });

    shell.querySelectorAll('.explore-cmp-bar-row').forEach((rowEl) => {
      rowEl.addEventListener('mousemove', (e) => {
        const r = (state._exploreCmpBarRowsByFid || {})[rowEl.dataset.fid];
        if (!r) return;
        const html = `<div class="eht-title">${escapeHtml(r.name)}</div>` +
          `<div class="eht-row"><span>${escapeHtml(toP || 'Latest')}</span><strong>${escapeHtml(formatDatasetValue(r.val, ds, true, 'value'))}</strong></div>` +
          (r.delta != null ? `<div class="eht-row"><span>${escapeHtml(fromP)} → ${escapeHtml(toP)}</span><strong>${escapeHtml(formatExploreDelta(r.delta, ds))}</strong></div>` : '');
        showExploreHoverTip(e.clientX, e.clientY, html);
      });
      rowEl.addEventListener('mouseleave', hideExploreHoverTip);
    });
  }

  async function renderExplorePage() {
    const shell = $('explore-shell');
    if (!shell || !state.exploreOpen) return;
    hideExploreHoverTip();

    const geoLevel = ['states', 'districts', 'constituencies', 'assembly'].includes(state.exploreState.geoLevel)
      ? state.exploreState.geoLevel
      : 'states';
    state.exploreState.geoLevel = geoLevel;
    const lvlMeta = EXPLORE_LEVEL_META[geoLevel] || EXPLORE_LEVEL_META.states;
    const geoScope = geoLevel === 'states' ? '' : cleanStr(state.exploreState.geoScope || '');
    const regionScope = geoLevel === 'states' ? '' : cleanStr(state.exploreState.regionScope || '');

    await ensureExploreLevelAssets(geoLevel, geoScope);
    const scopeIndicators = (state.indicatorsByMode[geoLevel] || []).slice();

    if (!scopeIndicators.length) {
      shell.innerHTML = `<div class="explore-topbar"><div class="explore-tb-row1"><div class="explore-tb-nav"><button type="button" class="btn btn-sm btn-ghost" id="explore-back-btn">← Back to ${escapeHtml(getExploreBackLabel())}</button></div></div><div>No ${escapeHtml(lvlMeta.unitNoun)} indicators available. Upload data in the Database tab.</div></div>`;
      if ($('explore-back-btn')) $('explore-back-btn').addEventListener('click', () => closeExploreView(true));
      return;
    }

    if (state.exploreState.mode === 'compare') {
      if (geoLevel === 'states') {
        await renderExploreComparePage(shell, scopeIndicators);
      } else {
        await renderExploreGenericComparePage(shell, { geoLevel, geoScope, regionScope, scopeIndicators });
      }
      return;
    }

    if (state.exploreReportcardTest && (geoLevel === 'states' || geoLevel === 'districts') && state.exploreState.mode === 'reportcard' && window.ExploreReportcardV2) {
      const candList = scopeIndicators.filter((d) => d.valueType !== 'categorical' && getIndicatorDirection(d) !== 'neutral' && !d.series);
      if (candList.length) {
        await ensureScorecardSeriesLoaded(candList);
      }
      let stateDatasetsForRc = datasetsForMode('states');
      if (geoLevel === 'districts') {
        await ensureModeIndicatorsLoaded('states');
        stateDatasetsForRc = datasetsForMode('states');
        const matchedStateItems = candList
          .map((d) => findMatchingIndicatorAcrossLevels(d, stateDatasetsForRc))
          .filter(Boolean);
        await ensureScorecardSeriesLoaded(matchedStateItems);
      }
      const statePaths = getExploreStatePaths();
      const placePaths = geoLevel === 'districts' ? getExploreDistrictPaths(geoScope) : statePaths;
      window.ExploreReportcardV2.renderReportcard({
        shell,
        geoLevel,
        geoScope,
        datasets: scopeIndicators,
        placePaths,
        stateDatasets: stateDatasetsForRc,
        statePaths,
        exploreState: state.exploreState,
        helpers: {
          indName: indDisplayName,
          formatValue: (num, d) => formatDatasetValue(num, d, true, 'value'),
          formatDelta: (delta, d) => formatExploreDelta(delta, d),
          getDir: getIndicatorDirection,
          getPeriodsAsc: (d) => (geoLevel === 'districts'
            ? getExploreScopePeriodsAsc(d, 'districts', geoScope, '', placePaths)
            : getExplorePeriodsAsc(d)),
          getValuesMap: getExplorePeriodValuesMap,
          getPeriodMeta: getExplorePeriodMeta,
          getVariantInfo: parseIndicatorVariant,
          matchStateDs: findMatchingIndicatorAcrossLevels,
          canonState: canonicalStateKey,
          resolveGeoSelectHtml: resolveExploreGeoSelectHtml,
          buildTopbarHtml: buildExploreTopbarHtml,
          showHoverTip: showExploreHoverTip,
          hideHoverTip: hideExploreHoverTip
        },
        callbacks: {
          wireCommonTopbar: wireExploreCommonTopbarEvents,
          onSelectState: async (fid) => {
            state.exploreState.rcSelectedStateFid = fid || '';
            if (geoLevel === 'states') {
              state.exploreState.trendsPinnedFid = fid || '';
            }
            await renderExplorePage();
          },
          onChangeFrom: async (p) => {
            state.exploreState.rcFromPeriod = p;
            await renderExplorePage();
          },
          onChangeTo: async (p) => {
            state.exploreState.rcToPeriod = p;
            await renderExplorePage();
          },
          onChangeSector: async (sec) => {
            state.exploreState.rcSector = sec;
            await renderExplorePage();
          },
          onOpenIndicatorInTrends: async (indId, pinnedFid) => {
            if (indId) {
              state.exploreState.indId = indId;
              state.exploreState.slots = [];
              state.exploreState.fromPeriod = '';
              state.exploreState.toPeriod = '';
              state.exploreState.corrXPeriod = '';
            }
            if (geoLevel === 'states') {
              state.exploreState.trendsPinnedFid = pinnedFid || state.exploreState.rcSelectedStateFid || '';
            }
            state.exploreState.trendsTableSortCol = 'change';
            state.exploreState.trendsTableSortDir = 'desc';
            state.exploreState.mode = 'maps';
            await renderExplorePage();
          }
        }
      });
      return;
    }

    let ds = scopeIndicators.find((d) => d.id === state.exploreState.indId)
      || activeDatasetForMode(geoLevel)
      || scopeIndicators[0];
    state.exploreState.indId = ds.id;
    await ensureSeriesLoaded(ds);

    const scopePaths = getExploreScopePathsForLevel(geoLevel, geoScope, regionScope);
    const periodsAsc = getExploreScopePeriodsAsc(ds, geoLevel, geoScope, regionScope, scopePaths);
    const validLabels = new Set(periodsAsc.map((p) => p.label));
    let slots = Array.isArray(state.exploreState.slots) ? state.exploreState.slots.filter((lbl) => validLabels.has(lbl)) : [];
    const targetMax = Math.min(4, Math.max(1, periodsAsc.length));
    if (slots.length !== targetMax) {
      slots = pickExploreDefaultSlots(periodsAsc);
    }
    state.exploreState.slots = slots;

    if (!validLabels.has(state.exploreState.fromPeriod)) {
      state.exploreState.fromPeriod = slots[0] || (periodsAsc[0] && periodsAsc[0].label) || '';
    }
    if (!validLabels.has(state.exploreState.toPeriod)) {
      state.exploreState.toPeriod = slots[slots.length - 1] || (periodsAsc[periodsAsc.length - 1] && periodsAsc[periodsAsc.length - 1].label) || '';
    }

    const numericInds = scopeIndicators.filter((d) => d.valueType !== 'categorical');
    let corrDs = numericInds.find((d) => d.id === state.exploreState.corrIndId && d.id !== ds.id)
      || numericInds.find((d) => d.id !== ds.id)
      || ds;
    if (corrDs) {
      state.exploreState.corrIndId = corrDs.id;
      await ensureSeriesLoaded(corrDs);
    }

    const corrXPeriods = periodsAsc;
    if (!validLabels.has(state.exploreState.corrXPeriod)) {
      state.exploreState.corrXPeriod = state.exploreState.toPeriod || (corrXPeriods[corrXPeriods.length - 1] && corrXPeriods[corrXPeriods.length - 1].label) || '';
    }
    const corrYPeriodsAsc = corrDs ? getExploreScopePeriodsAsc(corrDs, geoLevel, geoScope, regionScope, scopePaths) : [];
    const validYLabels = new Set(corrYPeriodsAsc.map((p) => p.label));
    if (!validYLabels.has(state.exploreState.corrYPeriod)) {
      state.exploreState.corrYPeriod = validYLabels.has(state.exploreState.corrXPeriod)
        ? state.exploreState.corrXPeriod
        : ((corrYPeriodsAsc[corrYPeriodsAsc.length - 1] && corrYPeriodsAsc[corrYPeriodsAsc.length - 1].label) || '');
    }

    const isDistrictScope = Boolean(geoLevel === 'districts' && geoScope);
    const isNational = geoLevel === 'states' || (!geoScope && !regionScope);
    const allowedFidSet = isNational && geoLevel === 'states' ? null : new Set(scopePaths.map((p) => p.fid));
    const totalScopeCount = scopePaths.length || (geoLevel === 'states' ? 36 : 0);
    const isCat = ds.valueType === 'categorical';
    const stops = getSchemeStops(ds, 'value');
    const globalScale = isCat ? { min: 0, max: 1 } : computeExploreGlobalScale(ds, periodsAsc, allowedFidSet);

    let catColorMap = null;
    if (isCat) {
      const catCounts = {};
      periodsAsc.forEach((p) => {
        const vals = getExplorePeriodValuesMap(ds, p.label);
        Object.values(vals).forEach((v) => {
          if (v != null && v !== '') catCounts[String(v)] = (catCounts[String(v)] || 0) + 1;
        });
      });
      const allCats = (ds.series && Array.isArray(ds.series.all_categories) && ds.series.all_categories.length)
        ? ds.series.all_categories
        : Object.keys(catCounts).sort();
      catColorMap = resolveCategoryColorPlan(ds, allCats, catCounts).categoryColors;
    }

    const indOptionsHtml = buildExploreIndOptionsHtml(scopeIndicators, ds.id);
    const geoSelectHtml = resolveExploreGeoSelectHtml(geoLevel, geoScope, regionScope);
    const { sibs, html: sectorHtml } = buildExploreSectorHtml(ds);
    const legendHtml = buildExploreLegendHtml(ds, isCat, globalScale, stops);

    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const borderStroke = isLight ? 'rgba(15, 23, 42, 0.36)' : 'rgba(226, 232, 240, 0.28)';

    const mapsHtml = slots.map((pLabel, slotIdx) => {
      const slotPaths = (geoLevel === 'constituencies' && isPre2008Period(pLabel))
        ? getExploreConstituencyPaths(geoScope, regionScope, 'pre2008')
        : scopePaths;
      const strokeW = slotPaths.length > 250 ? '0.42' : (slotPaths.length > 80 ? '0.65' : '0.9');
      const vals = getExplorePeriodValuesMap(ds, pLabel);
      const pMeta = getExplorePeriodMeta(ds, pLabel);
      let matched = 0;
      let sumV = 0;
      const polysHtml = slotPaths.map((sp) => {
        const raw = vals[sp.fid];
        if (raw != null && raw !== '') {
          matched++;
          const num = Number(raw);
          if (Number.isFinite(num)) sumV += num;
        }
        const fill = exploreColorForVal(ds, raw, globalScale.min, globalScale.max, stops, catColorMap);
        return `<path class="explore-state-poly" data-fid="${escapeHtml(sp.fid)}" data-slot="${slotIdx}" d="${sp.d}" fill="${escapeHtml(fill)}" stroke="${borderStroke}" stroke-width="${strokeW}"/>`;
      }).join('');

      const slotTotal = slotPaths.length || totalScopeCount;
      let headStat = `${matched}/${slotTotal}`;
      if (!isCat && matched > 0) {
        if (geoLevel === 'states' && pMeta && pMeta.national_value != null && Number.isFinite(Number(pMeta.national_value))) {
          headStat = formatDatasetValue(pMeta.national_value, ds, true, 'value');
        } else if (isSummableIndicator(ds)) {
          headStat = formatDatasetValue(sumV, ds, true, 'value');
        } else {
          headStat = `Avg ${formatDatasetValue(sumV / matched, ds, true, 'value')}`;
        }
      }

      const slotOpts = periodsAsc.map((p) => `<option value="${escapeHtml(p.label)}" ${p.label === pLabel ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('');
      return `
        <div class="explore-map-card" data-slot-card="${slotIdx}">
          <div class="explore-map-hdr">
            <select class="explore-slot-select" data-slot-idx="${slotIdx}" aria-label="Period for map ${slotIdx + 1}">${slotOpts}</select>
            <div class="explore-map-meta"><strong>${escapeHtml(headStat)}</strong><span>· ${matched}/${slotTotal}</span></div>
          </div>
          <div class="explore-map-svg-wrap">
            <svg class="explore-map-svg" viewBox="0 0 400 416" xmlns="http://www.w3.org/2000/svg">${polysHtml}</svg>
          </div>
        </div>`;
    }).join('');

    const fromP = state.exploreState.fromPeriod;
    const toP = state.exploreState.toPeriod;
    let analysisSectionHtml = '';

    if (isCat) {
      analysisSectionHtml = renderExploreCategoricalAnalysisHtml(ds, periodsAsc, fromP, toP, geoLevel, geoScope, regionScope, scopePaths, catColorMap, lvlMeta);
      state._exploreTrendPts = [];
      state._exploreChangesByFid = {};
    } else if (periodsAsc.length < 2) {
      analysisSectionHtml = `
        <section class="explore-section">
          <div class="explore-sec-hdr">
            <div><h2 class="explore-sec-title">Historical Analysis &amp; Trend</h2><div class="explore-sec-sub">This indicator currently has only 1 reporting period in this scope. Upload additional periods to view From → To Up/Down analysis and trend graphs.</div></div>
          </div>
        </section>`;
      state._exploreTrendPts = [];
      state._exploreChangesByFid = {};
    } else {
      const fromVals = getExplorePeriodValuesMap(ds, fromP);
      const toVals = getExplorePeriodValuesMap(ds, toP);
      const fromMeta = getExplorePeriodMeta(ds, fromP);
      const toMeta = getExplorePeriodMeta(ds, toP);

      const changes = [];
      let sumFrom = 0;
      let sumTo = 0;
      scopePaths.forEach((sp) => {
        const a = fromVals[sp.fid];
        const b = toVals[sp.fid];
        if (a == null || a === '' || b == null || b === '') return;
        const na = Number(a);
        const nb = Number(b);
        if (!Number.isFinite(na) || !Number.isFinite(nb)) return;
        sumFrom += na;
        sumTo += nb;
        const delta = nb - na;
        const pct = Math.abs(na) > 1e-9 ? (delta / Math.abs(na)) * 100 : null;
        changes.push({ fid: sp.fid, name: sp.name, code: sp.code, fromVal: na, toVal: nb, delta, pct });
      });
      changes.sort((a, b) => b.delta - a.delta);

      const upList = changes.filter((c) => c.delta > 1e-9);
      const downList = changes.filter((c) => c.delta < -1e-9);
      const flatCount = changes.length - upList.length - downList.length;

      const natFrom = (geoLevel === 'states' && fromMeta && fromMeta.national_value != null && Number.isFinite(Number(fromMeta.national_value))) ? Number(fromMeta.national_value) : null;
      const natTo = (geoLevel === 'states' && toMeta && toMeta.national_value != null && Number.isFinite(Number(toMeta.national_value))) ? Number(toMeta.national_value) : null;
      const useNat = natFrom != null && natTo != null;
      const summable = isSummableIndicator(ds);
      const aggFrom = useNat ? natFrom : (changes.length ? (summable ? sumFrom : sumFrom / changes.length) : null);
      const aggTo = useNat ? natTo : (changes.length ? (summable ? sumTo : sumTo / changes.length) : null);
      const aggDelta = (aggFrom != null && aggTo != null) ? (aggTo - aggFrom) : null;
      const aggPct = (aggDelta != null && Math.abs(aggFrom) > 1e-9) ? (aggDelta / Math.abs(aggFrom)) * 100 : null;

      const expDir = getIndicatorDirection(ds);
      const topGainer = changes[0] || null;
      const bottomMover = changes.length ? changes[changes.length - 1] : null;
      const aggClass = getDeltaCssClass(aggDelta, ds, 'explore');
      const upArrowColor = getDeltaTextColor(1, ds);
      const downArrowColor = getDeltaTextColor(-1, ds);
      const topGainerClass = topGainer ? getDeltaCssClass(topGainer.delta, ds, 'explore') : '';
      const bottomMoverClass = bottomMover ? getDeltaCssClass(bottomMover.delta, ds, 'explore') : '';
      const topGainerLbl = expDir === 'neutral'
        ? (topGainer && topGainer.delta > 0 ? 'Highest Increase' : 'Smallest Shift')
        : (expDir === 'lower_better'
          ? (topGainer && topGainer.delta > 0 ? 'Largest Rise (Worsened)' : 'Smallest Drop')
          : 'Top Gainer');
      const bottomMoverLbl = expDir === 'neutral'
        ? (bottomMover && bottomMover.delta < 0 ? 'Highest Decrease' : 'Smallest Shift')
        : (expDir === 'lower_better'
          ? (bottomMover && bottomMover.delta < 0 ? 'Biggest Improvement' : 'Smallest Shift')
          : (bottomMover && bottomMover.delta < 0 ? 'Biggest Decline' : 'Smallest Shift'));
      const dirWord = aggDelta > 0 ? 'Increased' : (aggDelta < 0 ? 'Decreased' : 'Unchanged');
      const aggSub = (aggFrom != null && aggTo != null)
        ? `${dirWord} · ${formatDatasetValue(aggFrom, ds, true, 'value')} → ${formatDatasetValue(aggTo, ds, true, 'value')}${aggPct != null ? ` (${aggPct >= 0 ? '+' : ''}${stripTrailingZeros(aggPct.toFixed(1))}%)` : ''}`
        : 'Insufficient matched data';

      const fromOpts = periodsAsc.map((p) => `<option value="${escapeHtml(p.label)}" ${p.label === fromP ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('');
      const toOpts = periodsAsc.map((p) => `<option value="${escapeHtml(p.label)}" ${p.label === toP ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('');
      const pinnedSp = (state.exploreReportcardTest && geoLevel === 'states' && state.exploreState.trendsPinnedFid)
        ? (scopePaths.find((sp) => sp.fid === state.exploreState.trendsPinnedFid) || null)
        : null;
      const trendRes = renderExploreTrendSvg(ds, periodsAsc, slots, scopePaths, pinnedSp);
      const displayChanges = changes.length > 80 ? [...changes.slice(0, 40), ...changes.slice(-40)] : changes;
      const upDownSvg = renderExploreUpDownSvg(displayChanges, ds);

      const insights = [];
      if (changes.length) {
        insights.push(`<span><strong>Direction (${escapeHtml(fromP)} → ${escapeHtml(toP)}):</strong> ${upList.length} of ${changes.length} ${escapeHtml(lvlMeta.unitNoun)} increased, ${downList.length} decreased${flatCount ? `, ${flatCount} unchanged` : ''}.</span>`);
      }
      if (topGainer) {
        insights.push(`<span><strong>Biggest increase:</strong> ${escapeHtml(topGainer.name)} (${escapeHtml(formatExploreDelta(topGainer.delta, ds))}).</span>`);
      }
      if (bottomMover && bottomMover !== topGainer) {
        const lbl = bottomMover.delta < 0 ? 'Biggest decrease' : 'Smallest change';
        insights.push(`<span><strong>${lbl}:</strong> ${escapeHtml(bottomMover.name)} (${escapeHtml(formatExploreDelta(bottomMover.delta, ds))}).</span>`);
      }

      const scopeTitlePrefix = geoScope || regionScope || (geoLevel === 'states' ? 'India' : 'All India');
      const aggLabel = useNat
        ? 'National Change'
        : `${scopeTitlePrefix} ${summable ? 'Total' : 'Avg'} Change`;
      const unitAxisTitle = `${lvlMeta.unitSingular}-by-${lvlMeta.unitSingular} Up & Down`;

      analysisSectionHtml = `
        <section class="explore-section">
          <div class="explore-sec-hdr">
            <div>
              <h2 class="explore-sec-title">Change Analysis (${escapeHtml(fromP)} → ${escapeHtml(toP)})</h2>
              <div class="explore-sec-sub">Track whether ${escapeHtml(indDisplayName(ds))} increased or decreased across ${escapeHtml(geoScope || regionScope || 'India')} ${escapeHtml(lvlMeta.unitNoun)}</div>
            </div>
            <div class="explore-controls">
              <span style="font-size:12px;color:var(--text-3)">From</span>
              <select class="explore-select" id="explore-from-select" aria-label="From period">${fromOpts}</select>
              <span style="font-size:12px;color:var(--text-3)">To</span>
              <select class="explore-select" id="explore-to-select" aria-label="To period">${toOpts}</select>
            </div>
          </div>

          <div class="explore-kpi-grid">
            <div class="explore-kpi-card">
              <div class="explore-kpi-lbl">${escapeHtml(aggLabel)}</div>
              <div class="explore-kpi-val ${aggClass}">${escapeHtml(formatExploreDelta(aggDelta, ds))}</div>
              <div class="explore-kpi-sub">${escapeHtml(aggSub)}</div>
            </div>
            <div class="explore-kpi-card">
              <div class="explore-kpi-lbl">${escapeHtml(lvlMeta.unitTitle)} Up vs Down</div>
              <div class="explore-kpi-val"><span style="color:${upArrowColor}">${upList.length} ↑</span> · <span style="color:${downArrowColor}">${downList.length} ↓</span></div>
              <div class="explore-kpi-sub">${changes.length} ${escapeHtml(lvlMeta.unitNoun)} compared${flatCount ? ` · ${flatCount} flat` : ''}</div>
            </div>
            <div class="explore-kpi-card">
              <div class="explore-kpi-lbl">${escapeHtml(topGainerLbl)}</div>
              <div class="explore-kpi-val ${topGainerClass}">${escapeHtml(topGainer ? formatExploreDelta(topGainer.delta, ds) : '—')}</div>
              <div class="explore-kpi-sub">${escapeHtml(topGainer ? `${topGainer.name} (${formatDatasetValue(topGainer.fromVal, ds, true, 'value')} → ${formatDatasetValue(topGainer.toVal, ds, true, 'value')})` : '—')}</div>
            </div>
            <div class="explore-kpi-card">
              <div class="explore-kpi-lbl">${escapeHtml(bottomMoverLbl)}</div>
              <div class="explore-kpi-val ${bottomMoverClass}">${escapeHtml(bottomMover ? formatExploreDelta(bottomMover.delta, ds) : '—')}</div>
              <div class="explore-kpi-sub">${escapeHtml(bottomMover ? `${bottomMover.name} (${formatDatasetValue(bottomMover.fromVal, ds, true, 'value')} → ${formatDatasetValue(bottomMover.toVal, ds, true, 'value')})` : '—')}</div>
            </div>
          </div>

          <div class="explore-charts-grid">
            <div class="explore-chart-panel">
              <div class="explore-chart-hdr">
                <span class="explore-chart-title">Historical Trend (${escapeHtml(periodsAsc[0].label)}–${escapeHtml(periodsAsc[periodsAsc.length - 1].label)})</span>
                <span class="explore-chart-note">${pinnedSp ? `<span class="est-trend-pin-pill"><span><span class="est-dot-ind"></span>India</span><span><span class="est-dot-pin"></span>${escapeHtml(pinnedSp.name)}</span><button type="button" class="est-unpin-btn" id="est-unpin-trend-btn" title="Unpin state">×</button></span>` : 'Teal dots = mapped periods'}</span>
              </div>
              <div id="explore-trend-wrap">${typeof trendRes === 'string' ? trendRes : trendRes.svg}</div>
            </div>
            <div class="explore-chart-panel">
              <div class="explore-chart-hdr">
                <span class="explore-chart-title">${escapeHtml(unitAxisTitle)} (${escapeHtml(fromP)} → ${escapeHtml(toP)})${changes.length > 80 ? ' · Top 80 Movers' : ''}</span>
                <span class="explore-chart-note">${expDir === 'lower_better' ? 'Green = decreased (good) · Red = increased (bad)' : (expDir === 'neutral' ? 'Neutral indicator (direction-agnostic)' : 'Green = increased (good) · Red = decreased (bad)')}</span>
              </div>
              <div class="explore-updown-scroll" id="explore-updown-wrap">${upDownSvg}</div>
            </div>
          </div>

          ${insights.length ? `<div class="explore-insights-list">${insights.join('')}</div>` : ''}
        </section>`;
      state._exploreTrendPts = (trendRes && trendRes.pts) ? trendRes.pts : [];
      state._exploreChangesByFid = Object.fromEntries(changes.map((c) => [c.fid, c]));
    }

    let corrSectionHtml = '';
    if (isCat || numericInds.length < 2) {
      corrSectionHtml = `
        <section class="explore-section">
          <div class="explore-sec-hdr">
            <div>
              <h2 class="explore-sec-title">Correlation Between Two Indicators</h2>
              <div class="explore-sec-sub">${isCat ? 'Switch to a numeric primary indicator to compute correlation.' : `Upload at least 2 numeric ${escapeHtml(lvlMeta.unitTitle)} indicators to correlate.`}</div>
            </div>
          </div>
        </section>`;
      state._exploreCorrPts = [];
    } else {
      const cxP = state.exploreState.corrXPeriod;
      const cyP = state.exploreState.corrYPeriod;
      const xVals = getExplorePeriodValuesMap(ds, cxP);
      const yVals = getExplorePeriodValuesMap(corrDs, cyP);

      const scatterPts = [];
      scopePaths.forEach((sp) => {
        const vx = xVals[sp.fid];
        const vy = yVals[sp.fid];
        if (vx == null || vx === '' || vy == null || vy === '') return;
        const nx = Number(vx);
        const ny = Number(vy);
        if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
        scatterPts.push({ fid: sp.fid, name: sp.name, code: sp.code, x: nx, y: ny });
      });

      const reg = computePearsonAndRegression(scatterPts);
      state._exploreCorrPts = scatterPts;

      const corrYIndOpts = numericInds.filter((d) => d.id !== ds.id).map((item) =>
        `<option value="${escapeHtml(item.id)}" ${item.id === corrDs.id ? 'selected' : ''}>${escapeHtml(indDisplayName(item))}</option>`
      ).join('');
      const corrXPOpts = corrXPeriods.map((p) => `<option value="${escapeHtml(p.label)}" ${p.label === cxP ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('');
      const corrYPOpts = corrYPeriodsAsc.map((p) => `<option value="${escapeHtml(p.label)}" ${p.label === cyP ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('');

      let rBadge = 'Insufficient data';
      let rDesc = `Need at least 3 matched ${lvlMeta.unitNoun} with values in both indicators.`;
      if (reg) {
        const absR = Math.abs(reg.r);
        const strength = absR >= 0.7 ? 'Strong' : (absR >= 0.4 ? 'Moderate' : (absR >= 0.2 ? 'Weak' : 'Very weak / No'));
        const signWord = absR < 0.2 ? '' : (reg.r > 0 ? ' positive' : ' negative');
        rBadge = `${strength}${signWord} correlation`;
        const subj = geoScope ? `${lvlMeta.unitTitle} in ${geoScope}` : lvlMeta.unitTitle;
        if (absR < 0.2) {
          rDesc = `No clear linear relationship between ${indDisplayName(ds)} (${cxP}) and ${indDisplayName(corrDs)} (${cyP}) across ${reg.n} ${lvlMeta.unitNoun}.`;
        } else if (reg.r > 0) {
          rDesc = `${subj} with higher ${indDisplayName(ds)} (${cxP}) generally show higher ${indDisplayName(corrDs)} (${cyP}).`;
        } else {
          rDesc = `${subj} with higher ${indDisplayName(ds)} (${cxP}) generally show lower ${indDisplayName(corrDs)} (${cyP}).`;
        }
      }

      const topX = scatterPts.slice().sort((a, b) => b.x - a.x)[0] || null;
      const topY = scatterPts.slice().sort((a, b) => b.y - a.y)[0] || null;
      const lowY = scatterPts.slice().sort((a, b) => a.y - b.y)[0] || null;

      corrSectionHtml = `
        <section class="explore-section">
          <div class="explore-sec-hdr">
            <div>
              <h2 class="explore-sec-title">Correlation: ${escapeHtml(indDisplayName(ds))} vs ${escapeHtml(indDisplayName(corrDs))}</h2>
              <div class="explore-sec-sub">Compare how any two ${escapeHtml(geoScope || regionScope || '')} ${escapeHtml(lvlMeta.unitSingular)} indicators move together</div>
            </div>
            <div class="explore-controls">
              <span style="font-size:11.5px;color:var(--text-3)">X Year:</span>
              <select class="explore-select" id="explore-corr-x-period" aria-label="X indicator period">${corrXPOpts}</select>
              <span style="font-size:11.5px;color:var(--text-3)">Compare with:</span>
              <select class="explore-select" id="explore-corr-y-ind" aria-label="Second indicator">${corrYIndOpts}</select>
              <select class="explore-select" id="explore-corr-y-period" aria-label="Second indicator period">${corrYPOpts}</select>
            </div>
          </div>

          <div class="explore-corr-grid">
            <div class="explore-chart-panel">
              <div class="explore-chart-hdr">
                <span class="explore-chart-title">Scatter Plot &amp; Linear Trendline</span>
                <span class="explore-chart-note">${scatterPts.length} matched ${escapeHtml(lvlMeta.unitNoun)} · Hover dots for exact values</span>
              </div>
              <div id="explore-scatter-wrap">${renderExploreScatterSvg(scatterPts, reg, ds, corrDs)}</div>
            </div>

            <div class="explore-corr-stats">
              <div class="explore-corr-r-box">
                <div class="explore-kpi-lbl">Pearson Correlation (r)</div>
                <div class="explore-corr-r-val">${reg ? `${reg.r >= 0 ? '+' : '−'}${Math.abs(reg.r).toFixed(2)}` : '—'}</div>
                <span class="explore-corr-badge">${escapeHtml(rBadge)}</span>
                <div class="explore-sec-sub" style="margin-top:4px">${escapeHtml(rDesc)}</div>
              </div>
              <div class="explore-corr-list">
                <div class="explore-corr-row"><span>R² (variance explained)</span><strong>${reg ? `${Math.round(reg.r2 * 100)}%` : '—'}</strong></div>
                <div class="explore-corr-row"><span>Matched ${escapeHtml(lvlMeta.unitTitle)}</span><strong>${scatterPts.length} / ${totalScopeCount}</strong></div>
                ${topX ? `<div class="explore-corr-row"><span>Highest ${escapeHtml(indDisplayName(ds))}</span><strong>${escapeHtml(topX.name)} (${escapeHtml(formatDatasetValue(topX.x, ds, true, 'value'))})</strong></div>` : ''}
                ${topY ? `<div class="explore-corr-row"><span>Highest ${escapeHtml(indDisplayName(corrDs))}</span><strong>${escapeHtml(topY.name)} (${escapeHtml(formatDatasetValue(topY.y, corrDs, true, 'value'))})</strong></div>` : ''}
                ${lowY ? `<div class="explore-corr-row"><span>Lowest ${escapeHtml(indDisplayName(corrDs))}</span><strong>${escapeHtml(lowY.name)} (${escapeHtml(formatDatasetValue(lowY.y, corrDs, true, 'value'))})</strong></div>` : ''}
              </div>
            </div>
          </div>
        </section>`;
    }

    const eyebrowLabel = geoLevel === 'states'
      ? 'Explore · All India · Multi-Year & Correlation'
      : (geoScope && regionScope
        ? `Explore · ${geoScope} · ${regionScope} (${lvlMeta.label})`
        : (geoScope
          ? `Explore · ${geoScope} ${lvlMeta.unitTitle}`
          : (regionScope
            ? `Explore · ${regionScope} · ${lvlMeta.unitTitle}`
            : `Explore · All India · ${lvlMeta.unitTitle}`)));

    let stateTableRes = null;
    if (state.exploreReportcardTest && geoLevel === 'states' && window.ExploreReportcardV2) {
      stateTableRes = window.ExploreReportcardV2.buildStateTableSection({
        ds,
        periodsAsc,
        fromP,
        toP,
        statePaths: scopePaths,
        exploreState: state.exploreState,
        regions: EXPLORE_REGIONS,
        helpers: {
          indName: indDisplayName,
          formatValue: (num, d) => formatDatasetValue(num, d, true, 'value'),
          formatDelta: (delta, d) => formatExploreDelta(delta, d),
          getDir: getIndicatorDirection,
          getValuesMap: getExplorePeriodValuesMap,
          getPeriodMeta: getExplorePeriodMeta,
          canonState: canonicalStateKey
        }
      });
    }

    const exploreScrollEl = $('explore-view');
    const prevExploreScroll = exploreScrollEl ? exploreScrollEl.scrollTop : 0;

    shell.innerHTML = buildExploreTopbarHtml({
      geoLevel,
      expMode: 'maps',
      ds,
      legendHtml,
      eyebrow: eyebrowLabel,
      geoSelectHtml,
      sectorHtml,
      indOptionsHtml
    }) + `
      <div class="explore-maps-row cols-${slots.length}">
        ${mapsHtml}
      </div>

      ${analysisSectionHtml}
      ${stateTableRes ? stateTableRes.html : ''}
      ${corrSectionHtml}
    `;

    if (state._explorePreserveScroll && exploreScrollEl) {
      state._explorePreserveScroll = false;
      exploreScrollEl.scrollTop = prevExploreScroll;
    }

    wireExploreCommonTopbarEvents(shell, ds, sibs);
    shell.querySelectorAll('.explore-slot-select').forEach((sel) => {
      sel.addEventListener('change', async (e) => {
        const idx = Number(sel.dataset.slotIdx);
        state.exploreState.slots[idx] = e.target.value;
        await renderExplorePage();
      });
    });
    if ($('explore-from-select')) {
      $('explore-from-select').addEventListener('change', async (e) => {
        state.exploreState.fromPeriod = e.target.value;
        await renderExplorePage();
      });
    }
    if ($('explore-to-select')) {
      $('explore-to-select').addEventListener('change', async (e) => {
        state.exploreState.toPeriod = e.target.value;
        await renderExplorePage();
      });
    }
    if ($('explore-corr-x-period')) {
      $('explore-corr-x-period').addEventListener('change', async (e) => {
        state.exploreState.corrXPeriod = e.target.value;
        await renderExplorePage();
      });
    }
    if ($('explore-corr-y-ind')) {
      $('explore-corr-y-ind').addEventListener('change', async (e) => {
        state.exploreState.corrIndId = e.target.value;
        state.exploreState.corrYPeriod = '';
        await renderExplorePage();
      });
    }
    if ($('explore-corr-y-period')) {
      $('explore-corr-y-period').addEventListener('change', async (e) => {
        state.exploreState.corrYPeriod = e.target.value;
        await renderExplorePage();
      });
    }

    const stateNameByFid = Object.fromEntries(scopePaths.map((sp) => [sp.fid, sp.name]));
    const setHoveredFid = (fid) => {
      shell.querySelectorAll('.explore-state-poly').forEach((poly) => {
        const match = fid && poly.dataset.fid === fid;
        poly.classList.toggle('is-hovered', Boolean(match));
        poly.classList.toggle('is-dim', Boolean(fid && !match));
      });
    };
    shell.querySelectorAll('.explore-state-poly').forEach((poly) => {
      poly.addEventListener('mousemove', (e) => {
        const fid = poly.dataset.fid;
        setHoveredFid(fid);
        const stName = stateNameByFid[fid] || fid;
        const rowsHtml = slots.map((pLbl) => {
          const vMap = getExplorePeriodValuesMap(ds, pLbl);
          const formatted = formatDatasetValue(vMap[fid], ds, true, 'value');
          return `<div class="eht-row"><span>${escapeHtml(pLbl)}</span><strong>${escapeHtml(formatted)}</strong></div>`;
        }).join('');
        showExploreHoverTip(e.clientX, e.clientY, `<div class="eht-title">${escapeHtml(stName)}</div>${rowsHtml}`);
      });
      poly.addEventListener('mouseleave', () => {
        setHoveredFid('');
        hideExploreHoverTip();
      });
    });

    shell.querySelectorAll('.explore-trend-pt').forEach((ptEl) => {
      ptEl.addEventListener('mousemove', (e) => {
        const pt = (state._exploreTrendPts || [])[Number(ptEl.dataset.ptIdx)];
        if (!pt) return;
        const h = `<div class="eht-title">${escapeHtml(pt.label)}</div>` +
          (pt.primary != null ? `<div class="eht-row"><span>${escapeHtml(pt.primaryKind)}</span><strong>${escapeHtml(formatDatasetValue(pt.primary, ds, true, 'value'))}</strong></div>` : '') +
          (pt.pinnedVal != null ? `<div class="eht-row"><span style="color:#f59e0b">${escapeHtml(pt.pinnedName)}</span><strong>${escapeHtml(formatDatasetValue(pt.pinnedVal, ds, true, 'value'))}</strong></div>` : '') +
          (pt.minV != null ? `<div class="eht-row"><span>Min / Max</span><strong>${escapeHtml(formatDatasetValue(pt.minV, ds, true, 'value'))} – ${escapeHtml(formatDatasetValue(pt.maxV, ds, true, 'value'))}</strong></div>` : '');
        showExploreHoverTip(e.clientX, e.clientY, h);
      });
      ptEl.addEventListener('mouseleave', hideExploreHoverTip);
    });

    if ($('est-unpin-trend-btn')) {
      $('est-unpin-trend-btn').addEventListener('click', async () => {
        state.exploreState.trendsPinnedFid = '';
        state._explorePreserveScroll = true;
        await renderExplorePage();
      });
    }

    if (stateTableRes && window.ExploreReportcardV2) {
      window.ExploreReportcardV2.wireStateTableEvents({
        shell,
        ds,
        tableMeta: stateTableRes.meta,
        exploreState: state.exploreState,
        helpers: {
          indName: indDisplayName,
          formatValue: (num, d) => formatDatasetValue(num, d, true, 'value'),
          formatDelta: (delta, d) => formatExploreDelta(delta, d)
        },
        callbacks: {
          onHoverState: (fid) => setHoveredFid(fid),
          onTogglePin: async (fid) => {
            state.exploreState.trendsPinnedFid = (state.exploreState.trendsPinnedFid === fid) ? '' : fid;
            state._explorePreserveScroll = true;
            await renderExplorePage();
          },
          onReRenderPage: async () => {
            state._explorePreserveScroll = true;
            await renderExplorePage();
          }
        }
      });
    }

    shell.querySelectorAll('.explore-updown-row').forEach((rowEl) => {
      rowEl.addEventListener('mousemove', (e) => {
        const c = (state._exploreChangesByFid || {})[rowEl.dataset.fid];
        if (!c) return;
        setHoveredFid(c.fid);
        const pctStr = c.pct != null ? ` (${c.pct >= 0 ? '+' : ''}${stripTrailingZeros(c.pct.toFixed(1))}%)` : '';
        const h = `<div class="eht-title">${escapeHtml(c.name)}</div>` +
          `<div class="eht-row"><span>${escapeHtml(fromP)} → ${escapeHtml(toP)}</span><strong>${escapeHtml(formatDatasetValue(c.fromVal, ds, true, 'value'))} → ${escapeHtml(formatDatasetValue(c.toVal, ds, true, 'value'))}</strong></div>` +
          `<div class="eht-row"><span>Change</span><strong>${escapeHtml(formatExploreDelta(c.delta, ds))}${escapeHtml(pctStr)}</strong></div>`;
        showExploreHoverTip(e.clientX, e.clientY, h);
      });
      rowEl.addEventListener('mouseleave', () => {
        setHoveredFid('');
        hideExploreHoverTip();
      });
    });

    shell.querySelectorAll('.explore-scatter-pt').forEach((dotEl) => {
      dotEl.addEventListener('mousemove', (e) => {
        const pt = (state._exploreCorrPts || [])[Number(dotEl.dataset.scIdx)];
        if (!pt) return;
        const h = `<div class="eht-title">${escapeHtml(pt.name)}</div>` +
          `<div class="eht-row"><span>${escapeHtml(indDisplayName(ds))}</span><strong>${escapeHtml(formatDatasetValue(pt.x, ds, true, 'value'))}</strong></div>` +
          `<div class="eht-row"><span>${escapeHtml(indDisplayName(corrDs))}</span><strong>${escapeHtml(formatDatasetValue(pt.y, corrDs, true, 'value'))}</strong></div>`;
        showExploreHoverTip(e.clientX, e.clientY, h);
      });
      dotEl.addEventListener('mouseleave', hideExploreHoverTip);
    });
  }

  // ---------- Event Wiring ----------
  function wireEvents() {
    // Primary 3 tabs
    document.querySelectorAll('.view-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    // Top-right Details button & dropdown close
    $('toggle-details-btn').addEventListener('click', () => {
      state.detailsOpen = !state.detailsOpen;
      renderDetailsDropdown();
    });
    $('close-details-btn').addEventListener('click', () => {
      state.detailsOpen = false;
      renderDetailsDropdown();
    });

    // Drill-down actions inside map and Details dropdown
    $('back-to-india').addEventListener('click', exitDrillToAllIndia);
    $('details-back-india-btn').addEventListener('click', () => {
      const isIndiaV2 = state.indiaDetailsV2 && state.view === 'map' && !state.drilledState && currentGeoMode() === 'states';
      const isDistV2 = state.districtDetailsV2 && state.view === 'districts' && currentGeoMode() === 'districts';
      if (isIndiaV2 || isDistV2) {
        state.hoverPreview = null;
        if (state.pinnedSelection) {
          clearPinnedSelection();
        } else if (isDistV2 && state.stateFilter) {
          state.stateFilter = '';
          const filterEl = $('state-filter');
          if (filterEl) filterEl.value = '';
          renderActiveMapLayer(true);
        } else if (state.detailsOpen) {
          renderDetailsDropdown();
        }
        return;
      }
      exitDrillToAllIndia();
    });
    $('details-drill-state-btn').addEventListener('click', (e) => {
      const target = e.currentTarget.dataset.stateTarget;
      const drillMode = e.currentTarget.dataset.drillMode || 'states';
      if (!target) return;
      if (drillMode === 'assembly') selectAssemblyState(target);
      else drillIntoState(target);
    });

    // Panel tabs (Overview | Analysis | Rankings)
    document.querySelectorAll('.details-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        switchDetailsTab(btn.dataset.detailsTab, btn.dataset.detailsTab === 'rankings');
      });
    });

    // National Constituencies Overview: Interactive Semicircle & Party Performance Events
    const recListEl = $('details-records-list');
    if (recListEl) {
      const syncHemiDotsDim = (targetPartyKey, hoveredDotEl = null) => {
        recListEl.querySelectorAll('.pc-hemi-dot').forEach((dot) => {
          const pk = dot.dataset.partyKey || '';
          dot.classList.toggle('is-dim', Boolean(targetPartyKey && pk !== targetPartyKey) || Boolean(hoveredDotEl && dot !== hoveredDotEl));
          dot.classList.toggle('is-hover', dot === hoveredDotEl);
        });
      };

      const hideHemiTip = () => {
        const tipEl = $('pc-hemi-tip');
        if (tipEl) tipEl.classList.add('hidden');
      };

      recListEl.addEventListener('mouseover', (e) => {
        const dotEl = e.target.closest('.pc-hemi-dot');
        if (dotEl && state._pcSeatLookup) {
          const idx = Number(dotEl.dataset.seatIdx);
          const seat = state._pcSeatLookup[idx];
          if (!seat) return;
          state.pcHoverSeatFid = seat.fid;
          state.pcHoverPartyKey = '';
          syncHemiDotsDim('', dotEl);
          applyConstituencyHighlight();

          const wrap = $('pc-hemi-wrap');
          const tip = $('pc-hemi-tip');
          if (wrap && tip) {
            const subMeta = [seat.state, seat.ctype].filter(Boolean).join(' · ');
            const candTxt = seat.isMissing ? 'Result unavailable' : (seat.candName ? `${seat.candName} · ` : '') + (seat.partyCode || '');
            tip.innerHTML = `
              <div class="pc-hemi-tip-title">${escapeHtml(seat.name)}</div>
              ${subMeta ? `<div class="pc-hemi-tip-sub">${escapeHtml(subMeta)}</div>` : ''}
              <div class="pc-hemi-tip-party">
                <span class="pc-perf-dot" style="background:${escapeHtml(seat.color)}"></span>
                <span>${escapeHtml(candTxt)}</span>
              </div>`;
            tip.classList.remove('hidden');
            const wr = wrap.getBoundingClientRect();
            const dr = dotEl.getBoundingClientRect();
            const tw = tip.offsetWidth || 180;
            const th = tip.offsetHeight || 54;
            let left = (dr.left - wr.left) + dr.width / 2 - tw / 2;
            let top = (dr.top - wr.top) - th - 8;
            if (top < 2) top = (dr.top - wr.top) + dr.height + 8;
            left = Math.max(4, Math.min(wr.width - tw - 4, left));
            tip.style.left = `${Math.round(left)}px`;
            tip.style.top = `${Math.round(top)}px`;
          }
          return;
        }
      });

      recListEl.addEventListener('mouseout', (e) => {
        const dotEl = e.target.closest('.pc-hemi-dot');
        if (dotEl) {
          const nextDot = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('.pc-hemi-dot') : null;
          if (!nextDot) {
            state.pcHoverSeatFid = '';
            hideHemiTip();
            syncHemiDotsDim(state.pcPinnedPartyKey, null);
            applyConstituencyHighlight();
          }
          return;
        }
      });

      recListEl.addEventListener('mouseleave', () => {
        if (state.pcHoverSeatFid || state.pcHoverPartyKey) {
          state.pcHoverSeatFid = '';
          state.pcHoverPartyKey = '';
          hideHemiTip();
          syncHemiDotsDim(state.pcPinnedPartyKey, null);
          applyConstituencyHighlight();
        }
      });

      recListEl.addEventListener('click', (e) => {
        const acBtn = e.target.closest('[data-ac-select-state]');
        if (acBtn && acBtn.dataset.acSelectState) {
          selectAssemblyState(acBtn.dataset.acSelectState);
          return;
        }

        const dotEl = e.target.closest('.pc-hemi-dot');
        if (dotEl) {
          const fid = dotEl.dataset.seatFid;
          const ctx = getVisibleMapContext();
          const gMode = ctx.mode === 'assembly' ? 'assembly' : 'constituencies';
          const found = ctx.features.find((f) => featureId(gMode, f) === fid);
          if (found) {
            state.pcHoverSeatFid = '';
            state.pcHoverPartyKey = '';
            hideHemiTip();
            handleFeatureClick(gMode, found);
          }
          return;
        }

        const sortTh = e.target.closest('[data-pc-sort]');
        if (sortTh) {
          const col = sortTh.dataset.pcSort;
          if (state.pcPartySortCol === col) {
            state.pcPartySortDir = state.pcPartySortDir === 'desc' ? 'asc' : 'desc';
          } else {
            state.pcPartySortCol = col;
            state.pcPartySortDir = 'desc';
          }
          renderDetailsDropdown();
          return;
        }

        if (e.target.closest('[data-pc-toggle-all]')) {
          state.pcShowAllParties = !state.pcShowAllParties;
          renderDetailsDropdown();
          return;
        }

        if (e.target.closest('[data-pc-clear-party]')) {
          state.pcPinnedPartyKey = '';
          state.pcHoverPartyKey = '';
          applyConstituencyHighlight();
          renderDetailsDropdown();
          return;
        }

        const rowEl = e.target.closest('.pc-perf-row');
        if (rowEl) {
          const pk = rowEl.dataset.partyKey || '';
          state.pcPinnedPartyKey = (state.pcPinnedPartyKey === pk) ? '' : pk;
          applyConstituencyHighlight();
          renderDetailsDropdown();
        }
      });
    }

    // Preserve unpinned hover preview & prevent map zoom when scrolling inside panel
    const panelEl = $('details-dropdown');
    if (panelEl) {
      if (window.L && L.DomEvent && L.DomEvent.disableScrollPropagation) {
        L.DomEvent.disableScrollPropagation(panelEl);
      }
      panelEl.addEventListener('mouseenter', () => {
        state.pointerInPanel = true;
      });
      panelEl.addEventListener('mouseleave', () => {
        state.pointerInPanel = false;
        hidePanelChartTooltip();
        setTimeout(() => {
          if (!state.hoverTarget && !state.pointerInPanel && !state.pinnedSelection && state.hoverPreview) {
            state.hoverPreview = null;
            if (state.detailsOpen) renderDetailsDropdown();
          }
        }, 120);
      });
    }

    // Analysis Tab Delegated Events
    const analysisEl = $('analysis-content');
    if (analysisEl) {
      analysisEl.addEventListener('click', async (e) => {
        const modeBtn = e.target.closest('[data-an-mode]');
        if (modeBtn) {
          state.analysisChartMode = modeBtn.dataset.anMode;
          hidePanelChartTooltip();
          renderDetailsDropdown();
          return;
        }
        if (e.target.closest('#an-compare-india-btn')) {
          state.analysisCompareIndia = !state.analysisCompareIndia;
          hidePanelChartTooltip();
          renderDetailsDropdown();
          return;
        }
        const extBtn = e.target.closest('[data-an-ext]');
        if (extBtn) {
          if (extBtn.dataset.pcExt) {
            state.constituencyExtremesMode[extBtn.dataset.pcExt] = extBtn.dataset.anExt;
          } else {
            state.analysisExtremesMode = extBtn.dataset.anExt;
          }
          renderDetailsDropdown();
          return;
        }
        if (e.target.closest('#an-meta-toggle-btn')) {
          state.analysisMetaOpen = !state.analysisMetaOpen;
          renderDetailsDropdown();
          return;
        }
        if (e.target.closest('#an-view-all-ranks')) {
          switchDetailsTab('rankings', true);
          return;
        }
        const periodHit = e.target.closest('[data-an-period]');
        if (periodHit) {
          hidePanelChartTooltip();
          await selectPeriodByLabel(periodHit.dataset.anPeriod);
          return;
        }
        const pinRow = e.target.closest('[data-an-pin-fid]');
        if (pinRow) {
          const ctx = getVisibleMapContext();
          const found = ctx.features.find((f) => featureId(ctx.mode, f) === pinRow.dataset.anPinFid);
          if (found) handleFeatureClick(ctx.mode, found);
        }
      });

      analysisEl.addEventListener('mouseover', (e) => {
        const ttEl = e.target.closest('[data-tt-idx]');
        if (!ttEl || !state._analysisTooltips) return;
        const html = state._analysisTooltips[Number(ttEl.dataset.ttIdx)];
        if (html) showPanelChartTooltip(html, e);
      });
      analysisEl.addEventListener('mousemove', (e) => {
        const ttEl = e.target.closest('[data-tt-idx]');
        if (!ttEl || !state._analysisTooltips) {
          hidePanelChartTooltip();
          return;
        }
        const html = state._analysisTooltips[Number(ttEl.dataset.ttIdx)];
        if (html) showPanelChartTooltip(html, e);
      });
      analysisEl.addEventListener('mouseout', (e) => {
        const ttEl = e.target.closest('[data-tt-idx]');
        if (ttEl && (!e.relatedTarget || !ttEl.contains(e.relatedTarget))) {
          hidePanelChartTooltip();
        }
      });
    }

    // Rankings Tab Controls & Interactive Rows
    if ($('rankings-search')) {
      $('rankings-search').addEventListener('input', (e) => {
        state.rankingsSearchQuery = e.target.value;
        renderRankingsTab(getVisibleMapContext());
      });
    }

    if ($('rankings-geo-filter')) {
      $('rankings-geo-filter').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-rk-geo]');
        if (!btn) return;
        state.rankingsGeoFilter = btn.dataset.rkGeo;
        renderRankingsTab(getVisibleMapContext());
      });
    }

    const rankingsListEl = $('rankings-list');
    if (rankingsListEl) {
      rankingsListEl.addEventListener('click', (e) => {
        const catHdr = e.target.closest('[data-rk-cat]');
        if (catHdr) {
          const cat = catHdr.dataset.rkCat;
          state.rankingsExpandedCat = state.rankingsExpandedCat === cat ? null : cat;
          renderRankingsTab(getVisibleMapContext());
          return;
        }
        const row = e.target.closest('[data-rank-id]');
        if (!row) return;
        const ctx = getVisibleMapContext();
        const found = ctx.features.find((f) => featureId(ctx.mode, f) === row.dataset.rankId);
        if (found) handleFeatureClick(ctx.mode, found);
      });

      rankingsListEl.addEventListener('mouseover', (e) => {
        const row = e.target.closest('[data-rank-id]');
        if (row) highlightMapFeatureByFid(row.dataset.rankId);
      });
      rankingsListEl.addEventListener('mouseleave', () => {
        refreshLayerOutlines();
      });
      rankingsListEl.addEventListener('keydown', (e) => {
        const items = Array.from(rankingsListEl.querySelectorAll('.rk-list-row, .rk-cat-hdr'));
        const curIdx = items.indexOf(document.activeElement);
        if (curIdx < 0) return;
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          const next = items[Math.min(items.length - 1, curIdx + 1)];
          if (next) next.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          const prev = items[Math.max(0, curIdx - 1)];
          if (prev) prev.focus();
        }
      });
    }

    // Click indicator inside At a Glance / Standing, Timeline year switch, OR collapsible sections in Overview
    $('details-records-list').addEventListener('click', async (e) => {
      const colBtn = e.target.closest('[data-toggle-section]');
      if (colBtn) {
        const key = colBtn.dataset.toggleSection;
        state.detailsCollapsed[key] = !state.detailsCollapsed[key];
        renderDetailsDropdown();
        return;
      }
      const tlBtn = e.target.closest('[data-tl-period]');
      if (tlBtn) {
        const pLbl = tlBtn.dataset.tlPeriod;
        if (pLbl) await selectPeriodByLabel(pLbl);
        return;
      }
      const distCard = e.target.closest('[data-select-district-fid]');
      if (distCard) {
        const targetFid = distCard.dataset.selectDistrictFid;
        const ctxNow = getVisibleMapContext();
        const feat = (ctxNow.features || []).find((f) => featureId('districts', f) === targetFid);
        if (feat) handleFeatureClick('districts', feat);
        return;
      }
      const card = e.target.closest('[data-select-metric]');
      if (!card) return;
      const mode = currentGeoMode();
      if (!mode) return;
      stopTimelinePlayback();
      state.categoryByMode[mode] = 'all';
      state.activeMetricByMode[mode] = card.dataset.selectMetric;
      const activeDs = activeDatasetForMode(mode);
      if (activeDs) await ensureActiveValuesLoaded(activeDs);
      persistActiveMetrics();
      renderActiveMapLayer(false);
    });

    $('rankings-sort').addEventListener('change', (e) => {
      state.rankingsSort = e.target.value;
      renderRankingsTab(getVisibleMapContext());
    });

    // Category filter -> filters available indicators & selects first indicator cleanly
    $('category-select').addEventListener('change', async (e) => {
      const mode = currentGeoMode();
      if (!mode) return;
      stopTimelinePlayback();
      const seq = ++state.seriesLoadSeq;
      state.categoryByMode[mode] = e.target.value;
      const ds = resolveFallbackIndicator(mode);
      if (ds) {
        await ensureActiveValuesLoaded(ds);
        if (seq !== state.seriesLoadSeq) return;
      }
      persistActiveMetrics();
      renderActiveMapLayer(false);
    });

    // Searchable Indicator Picker popover
    $('indicator-picker-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      setIndicatorMenuOpen(!state.indicatorMenuOpen);
    });

    $('indicator-menu').addEventListener('click', (e) => {
      e.stopPropagation();
    });

    $('indicator-search-input').addEventListener('input', (e) => {
      state.indicatorSearchQuery = e.target.value;
      renderIndicatorOptions();
    });

    $('indicator-search-input').addEventListener('keydown', (e) => {
      const opts = Array.from($('indicator-options-list').querySelectorAll('.ind-opt-btn'));
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!opts.length) return;
        state.indicatorFocusIdx = Math.min(opts.length - 1, state.indicatorFocusIdx + 1);
        opts.forEach((b, idx) => b.classList.toggle('kbd-active', idx === state.indicatorFocusIdx));
        opts[state.indicatorFocusIdx].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!opts.length) return;
        state.indicatorFocusIdx = Math.max(0, state.indicatorFocusIdx - 1);
        opts.forEach((b, idx) => b.classList.toggle('kbd-active', idx === state.indicatorFocusIdx));
        opts[state.indicatorFocusIdx].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const picked = opts[Math.max(0, state.indicatorFocusIdx)];
        if (picked) picked.click();
      } else if (e.key === 'Escape') {
        setIndicatorMenuOpen(false);
        $('indicator-picker-btn').focus();
      }
    });

    $('indicator-options-list').addEventListener('click', async (e) => {
      const optBtn = e.target.closest('[data-ind-id]');
      if (!optBtn) return;
      const mode = currentGeoMode();
      if (!mode) return;
      stopTimelinePlayback();
      setIndicatorMenuOpen(false);
      const seq = ++state.seriesLoadSeq;
      const prevPeriod = state.activePeriodByMode[mode];
      state.activeMetricByMode[mode] = optBtn.dataset.indId;
      state.legendCategoriesExpanded = false;
      const activeDs = activeDatasetForMode(mode);
      if (activeDs) {
        if (isIndicatorDrivenFilterMode(mode)) {
          const sibs = getStateVariantSiblings(activeDs);
          const groupDesc = getStateGroupPeriodsDesc(activeDs);
          const nonStaticGroup = groupDesc.filter((p) => p.label !== 'Static');
          const manualYr = state.manualYearPrefByMode[mode] || '';
          const nextPeriod = (manualYr && nonStaticGroup.some((p) => p.label === manualYr)) ? manualYr : '';
          state.latestPrefByMode[mode] = !manualYr;
          const resolved = resolveStateVariantForGroup(sibs, state.stateBreakdownPref || 'total', nextPeriod);
          const targetDs = resolved.ds || activeDs;
          state.activeMetricByMode[mode] = targetDs.id;
          await ensureSeriesLoaded(targetDs);
          if (seq !== state.seriesLoadSeq) return;
          if (!getAvailableViews(targetDs)[state.viewMode]) {
            state.viewMode = 'value';
          }
          await ensureActiveValuesLoaded(targetDs, nextPeriod);
          if (seq !== state.seriesLoadSeq) return;
        } else {
          await ensureSeriesLoaded(activeDs);
          if (seq !== state.seriesLoadSeq) return;
          const periods = (activeDs.series && activeDs.series.periods) || activeDs.periods || [];
          const keepPrevPeriod = !state.latestPrefByMode[mode] && prevPeriod && periods.some((p) => p.label === prevPeriod);
          const nextPeriod = keepPrevPeriod ? prevPeriod : '';
          await ensureActiveValuesLoaded(activeDs, nextPeriod);
          if (seq !== state.seriesLoadSeq) return;
        }
      }
      persistActiveMetrics();
      renderActiveMapLayer(false);
    });

    // Year / Period filter
    $('period-select').addEventListener('change', async (e) => {
      const mode = currentGeoMode();
      if (!mode) return;
      stopTimelinePlayback();
      const seq = ++state.seriesLoadSeq;
      const val = e.target.value;
      if (isIndicatorDrivenFilterMode(mode)) {
        state.yearFilterByMode[mode] = 'all';
        state.manualYearPrefByMode[mode] = val;
        state.latestPrefByMode[mode] = false;
        state.activePeriodByMode[mode] = val;
        const curDs = activeDatasetForMode(mode) || resolveFallbackIndicator(mode);
        if (curDs) {
          const sibs = getStateVariantSiblings(curDs);
          const resolved = resolveStateVariantForGroup(sibs, state.stateBreakdownPref || parseIndicatorVariant(curDs).variant, val);
          const targetDs = resolved.ds || curDs;
          state.activeMetricByMode[mode] = targetDs.id;
          await ensureSeriesLoaded(targetDs);
          if (seq !== state.seriesLoadSeq) return;
          if (!getAvailableViews(targetDs)[state.viewMode]) {
            state.viewMode = 'value';
          }
          await ensureActiveValuesLoaded(targetDs, val);
          if (seq !== state.seriesLoadSeq) return;
        }
        persistActiveMetrics();
        renderActiveMapLayer(false);
        return;
      }
      if (val === '__all__' || val === '__latest__') {
        state.yearFilterByMode[mode] = 'all';
        state.latestPrefByMode[mode] = true;
      } else {
        state.yearFilterByMode[mode] = val;
        state.latestPrefByMode[mode] = false;
        state.activePeriodByMode[mode] = val;
      }
      const activeDs = mode === 'geo' ? null : resolveFallbackIndicator(mode);
      if (activeDs) {
        await ensureSeriesLoaded(activeDs);
        if (seq !== state.seriesLoadSeq) return;
        await ensureActiveValuesLoaded(activeDs, val === '__all__' || val === '__latest__' ? '' : val);
        if (seq !== state.seriesLoadSeq) return;
      }
      persistActiveMetrics();
      renderActiveMapLayer(false);
    });

    // States / Districts Total / Urban / Rural breakdown tab
    if ($('state-breakdown-tabs')) {
      $('state-breakdown-tabs').addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-breakdown]');
        if (!btn || btn.disabled) return;
        const mode = currentGeoMode();
        if (!isIndicatorDrivenFilterMode(mode)) return;
        const curDs = activeDatasetForMode(mode);
        if (!curDs) return;
        const wanted = btn.dataset.breakdown || 'total';
        const sibs = getStateVariantSiblings(curDs);
        const targetDs = sibs.variants[wanted];
        if (!targetDs) return;
        stopTimelinePlayback();
        const seq = ++state.seriesLoadSeq;
        state.stateBreakdownPref = wanted;
        state.activeMetricByMode[mode] = targetDs.id;
        await ensureSeriesLoaded(targetDs);
        if (seq !== state.seriesLoadSeq) return;
        const curPeriod = curDs.year || state.manualYearPrefByMode[mode] || '';
        const reqPeriod = (curPeriod && stateVariantHasPeriod(targetDs, curPeriod)) ? curPeriod : '';
        if (!getAvailableViews(targetDs)[state.viewMode]) {
          state.viewMode = 'value';
        }
        await ensureActiveValuesLoaded(targetDs, reqPeriod);
        if (seq !== state.seriesLoadSeq) return;
        persistActiveMetrics();
        renderActiveMapLayer(false);
      });
    }

    // Compare From -> To selectors
    $('compare-from-select').addEventListener('change', (e) => {
      const mode = currentGeoMode();
      const activeDs = activeDatasetForMode(mode);
      if (!activeDs) return;
      const cur = resolveComparePeriods(activeDs);
      state.comparePeriodsByInd[activeDs.id] = { from: e.target.value, to: cur ? cur.to : '' };
      persistActiveMetrics();
      renderActiveMapLayer(false);
    });

    $('compare-to-select').addEventListener('change', (e) => {
      const mode = currentGeoMode();
      const activeDs = activeDatasetForMode(mode);
      if (!activeDs) return;
      const cur = resolveComparePeriods(activeDs);
      state.comparePeriodsByInd[activeDs.id] = { from: cur ? cur.from : '', to: e.target.value };
      persistActiveMetrics();
      renderActiveMapLayer(false);
    });

    // View mode select (Value / Absolute Change / Percentage Change / Rank)
    $('view-mode-select').addEventListener('change', (e) => {
      stopTimelinePlayback();
      state.viewMode = e.target.value;
      persistActiveMetrics();
      renderActiveMapLayer(false);
    });

    // Fill / Bubbles segmented buttons (India Map, Districts, Constituencies, Assembly)
    document.querySelectorAll('#viz-mode-group .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const m = currentGeoMode() || 'states';
        getMapAppearance(m).vizMode = btn.dataset.viz;
        persistActiveMetrics();
        renderActiveMapLayer(false);
      });
    });

    // Explore multi-map & analysis page button
    if ($('explore-view-btn')) {
      $('explore-view-btn').addEventListener('click', () => {
        if (state.exploreOpen) closeExploreView(true);
        else openExploreView();
      });
    }

    // Poster / Instagram Overlay toggle, customize popover, and A1–P15 PNG download
    if ($('poster-overlay-btn')) {
      $('poster-overlay-btn').addEventListener('click', () => {
        state.posterMode = !state.posterMode;
        if (state.posterMode) {
          state.detailsOpen = false;
          syncDetailsButtonState();
        } else {
          setPosterEditorOpen(false);
        }
        renderActiveMapLayer(false);
      });
    }
    if ($('poster-customize-btn')) {
      $('poster-customize-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        setPosterEditorOpen(!state.posterEditorOpen);
      });
    }
    if ($('poster-download-btn')) {
      $('poster-download-btn').addEventListener('click', exportPosterInstagramPng);
    }
    if ($('poster-hero-editor')) {
      $('poster-hero-editor').addEventListener('click', (e) => e.stopPropagation());
      $('poster-hero-editor').querySelectorAll('[data-ed-block]').forEach((tabBtn) => {
        tabBtn.addEventListener('click', () => {
          setPosterEditorOpen(true, '', tabBtn.dataset.edBlock);
        });
      });
      $('poster-hero-editor').querySelectorAll('[data-ed-align]').forEach((aBtn) => {
        aBtn.addEventListener('click', () => {
          const blk = state.posterEditorBlock || 'hero';
          if (!state.posterAlign) state.posterAlign = { indicator: 'left', hero: 'left', source: 'left' };
          state.posterAlign[blk] = aBtn.dataset.edAlign || 'left';
          setPosterEditorOpen(true);
          renderPosterOverlay();
        });
      });
      $('poster-hero-editor').querySelectorAll('[data-hero-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextMode = btn.dataset.heroMode || 'auto';
          state.posterHeroMetric = nextMode;
          if (nextMode !== 'custom') state.posterCustomValue = '';
          setPosterEditorOpen(true, nextMode === 'custom' ? 'poster-ed-val' : '');
          renderPosterOverlay();
        });
      });
    }
    if ($('poster-ed-fontsize')) {
      $('poster-ed-fontsize').addEventListener('input', (e) => {
        const blk = state.posterEditorBlock || 'hero';
        const pct = Math.max(55, Math.min(220, Number(e.target.value) || 100));
        if (!state.posterFontScale) state.posterFontScale = { indicator: 1, hero: 1, source: 1 };
        state.posterFontScale[blk] = pct / 100;
        if ($('poster-ed-fontsize-val')) $('poster-ed-fontsize-val').textContent = `${pct}%`;
        positionPosterCards();
      });
    }
    [
      ['poster-vis-indicator', 'indicator'],
      ['poster-vis-hero', 'hero'],
      ['poster-vis-source', 'source']
    ].forEach(([chkId, blkKey]) => {
      if ($(chkId)) {
        $(chkId).addEventListener('change', (e) => {
          if (!state.posterVisible) state.posterVisible = { indicator: true, hero: true, source: true };
          state.posterVisible[blkKey] = Boolean(e.target.checked);
          renderPosterOverlay();
          updateMapLabels();
        });
      }
    });
    if ($('poster-ed-ind-title')) {
      $('poster-ed-ind-title').addEventListener('input', (e) => {
        state.posterCustomIndTitle = e.target.value;
        renderPosterOverlay();
      });
    }
    if ($('poster-ed-label')) {
      $('poster-ed-label').addEventListener('input', (e) => {
        state.posterCustomLabel = e.target.value;
        renderPosterOverlay();
      });
    }
    if ($('poster-ed-val')) {
      $('poster-ed-val').addEventListener('input', (e) => {
        state.posterCustomValue = e.target.value;
        renderPosterOverlay();
      });
    }
    if ($('poster-ed-sub')) {
      $('poster-ed-sub').addEventListener('input', (e) => {
        state.posterCustomSubtitle = e.target.value;
        renderPosterOverlay();
      });
    }
    if ($('poster-ed-source')) {
      $('poster-ed-source').addEventListener('input', (e) => {
        state.posterCustomSource = e.target.value;
        renderPosterOverlay();
      });
    }
    if ($('poster-ed-reset-layout')) {
      $('poster-ed-reset-layout').addEventListener('click', () => {
        resetPosterBounds();
        positionPosterCards();
        updateMapLabels();
      });
    }
    if ($('poster-ed-reset')) {
      $('poster-ed-reset').addEventListener('click', () => {
        state.posterHeroMetric = 'auto';
        state.posterCustomIndTitle = '';
        state.posterCustomLabel = '';
        state.posterCustomValue = '';
        state.posterCustomSubtitle = '';
        state.posterCustomSource = '';
        state.posterVisible = { indicator: true, hero: true, source: true };
        state.posterFontScale = { indicator: 1, hero: 1, source: 1 };
        state.posterAlign = { indicator: 'left', hero: 'left', source: 'left' };
        setPosterEditorOpen(true);
        renderPosterOverlay();
        updateMapLabels();
      });
    }
    if ($('poster-ed-done')) {
      $('poster-ed-done').addEventListener('click', () => setPosterEditorOpen(false));
    }
    if ($('poster-ed-close')) {
      $('poster-ed-close').addEventListener('click', () => setPosterEditorOpen(false));
    }
    document.addEventListener('click', (e) => {
      if (!state.posterEditorOpen) return;
      const ed = $('poster-hero-editor');
      const custBtn = $('poster-customize-btn');
      const isEditAction = e.target && e.target.closest && e.target.closest('[data-poster-edit]');
      if (ed && !ed.contains(e.target) && (!custBtn || !custBtn.contains(e.target)) && !isEditAction) {
        setPosterEditorOpen(false);
      }
    });

    // India Geo Physical Layer multi-select chips
    if ($('layer-all-btn')) {
      $('layer-all-btn').addEventListener('click', () => {
        const allOn = Object.values(state.physicalLayers).every(Boolean);
        const nextVal = !allOn;
        Object.keys(state.physicalLayers).forEach((k) => {
          state.physicalLayers[k] = nextVal;
        });
        persistActiveMetrics();
        renderPhysicalLayers();
        syncMapControlsUI(currentGeoMode(), null, 36, null, false, 'geo');
        renderLegend(null, null);
        updateMapLabels();
      });
    }
    document.querySelectorAll('#layer-controls [data-layer-key]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const k = chip.dataset.layerKey;
        if (!k) return;
        state.physicalLayers[k] = !state.physicalLayers[k];
        persistActiveMetrics();
        renderPhysicalLayers();
        syncMapControlsUI(currentGeoMode(), null, 36, null, false, 'geo');
        renderLegend(null, null);
        updateMapLabels();
      });
    });

    // Map Settings popover & checkboxes
    $('map-settings-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      setSettingsPopoverOpen(!state.settingsPopoverOpen);
    });

    $('map-settings-popover').addEventListener('click', (e) => {
      e.stopPropagation();
    });

    $('toggle-names').addEventListener('change', (e) => {
      const m = currentGeoMode() || 'states';
      getMapAppearance(m).showNames = e.target.checked;
      persistActiveMetrics();
      updateMapLabels();
    });
    $('toggle-codes').addEventListener('change', (e) => {
      const m = currentGeoMode() || 'states';
      getMapAppearance(m).showCodes = e.target.checked;
      persistActiveMetrics();
      updateMapLabels();
    });
    $('toggle-numbers').addEventListener('change', (e) => {
      const m = currentGeoMode() || 'states';
      getMapAppearance(m).showNumbers = e.target.checked;
      persistActiveMetrics();
      updateMapLabels();
    });
    $('toggle-grid').addEventListener('change', (e) => {
      const m = currentGeoMode() || 'states';
      const checked = e.target.checked;
      getMapAppearance(m).showGrid = checked;
      persistActiveMetrics();
      if (checked) {
        if ($('grid-coord-pill')) $('grid-coord-pill').classList.remove('hidden');
        renderGridOverlay();
      } else {
        clearGridOverlay();
      }
    });

    document.querySelectorAll('#scale-mode-group .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = currentGeoMode() || 'states';
        getMapAppearance(m).scaleMode = btn.dataset.scale;
        persistActiveMetrics();
        renderActiveMapLayer(false);
      });
    });

    $('reset-appearance-btn').addEventListener('click', () => {
      const m = currentGeoMode() || 'states';
      state.appearanceByMode[m] = Object.assign({}, DEFAULT_MAP_APPEARANCE);
      state.posterMode = false;
      setPosterEditorOpen(false);
      if (m === 'geo') {
        state.physicalLayers = { mountains: true, peaks: true, rivers: true, deserts: true, national_parks: true, highways: true, capitals: true };
      }
      persistActiveMetrics();
      setSettingsPopoverOpen(false);
      renderActiveMapLayer(false);
    });

    $('reset-view').addEventListener('click', async () => {
      if (currentLayerBounds && map) {
        map.fitBounds(currentLayerBounds, { padding: [28, 28], animate: true });
      }
      const curMode = currentGeoMode();
      if (isIndicatorDrivenFilterMode(curMode)) {
        stopTimelinePlayback();
        state.manualYearPrefByMode[curMode] = '';
        state.stateBreakdownPref = 'total';
        state.latestPrefByMode[curMode] = true;
        state.activePeriodByMode[curMode] = '';
        state.yearFilterByMode[curMode] = 'all';
        const activeDs = activeDatasetForMode(curMode);
        if (activeDs) {
          const resolved = resolveStateVariantForGroup(activeDs, 'total', '');
          const targetDs = resolved.ds || activeDs;
          state.activeMetricByMode[curMode] = targetDs.id;
          await ensureActiveValuesLoaded(targetDs, '');
          persistActiveMetrics();
          renderActiveMapLayer(false);
        }
      }
    });

    $('open-color-drawer').addEventListener('click', () => {
      setSettingsPopoverOpen(false);
      openColorDrawer();
    });
    $('legend-customize-btn').addEventListener('click', () => openColorDrawer());
    if ($('legend-info-btn')) {
      $('legend-info-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        state.legendInfoOpen = !state.legendInfoOpen;
        const activeDs = activeDatasetForMode(currentGeoMode());
        const viewCtx = state.activeViewResult;
        if (activeDs && viewCtx) renderLegend(activeDs, viewCtx);
      });
    }

    // Timeline transport, slider, ticks & playback speeds
    $('timeline-slider').addEventListener('input', (e) => {
      stopTimelinePlayback();
      selectTimelinePeriodIndex(Number(e.target.value));
    });

    $('timeline-ticks').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tick-idx]');
      if (!btn) return;
      stopTimelinePlayback();
      selectTimelinePeriodIndex(Number(btn.dataset.tickIdx));
    });

    $('timeline-prev').addEventListener('click', () => {
      stopTimelinePlayback();
      const slider = $('timeline-slider');
      const prevIdx = Math.max(0, Number(slider.value) - 1);
      selectTimelinePeriodIndex(prevIdx);
    });

    $('timeline-next').addEventListener('click', () => {
      stopTimelinePlayback();
      const slider = $('timeline-slider');
      const nextIdx = Math.min(Number(slider.max), Number(slider.value) + 1);
      selectTimelinePeriodIndex(nextIdx);
    });

    $('timeline-play').addEventListener('click', () => {
      if (state.timelinePlaying) {
        stopTimelinePlayback();
      } else {
        startTimelinePlayback();
      }
    });

    document.querySelectorAll('#timeline-speed-group .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.timelineSpeed = String(btn.dataset.speed);
        persistActiveMetrics();
        document.querySelectorAll('#timeline-speed-group .seg-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        if (state.timelinePlaying) {
          startTimelinePlayback();
        }
      });
    });

    // Global Search & State Filter
    $('search-input').addEventListener('focus', () => {
      ensureScriptData('districts');
      ensureScriptData('constituencies');
      ensureScriptData('constituencies_pre2008');
      ensureAllGeoIndicatorsLoaded();
    });
    $('search-input').addEventListener('input', handleSearchInput);
    $('search-input').addEventListener('keydown', (e) => {
      const box = $('search-results');
      if (box.classList.contains('hidden')) return;
      const items = Array.from(box.querySelectorAll('.search-item'));
      if (!items.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        state.searchFocusIdx = Math.min(items.length - 1, state.searchFocusIdx + 1);
        items.forEach((b, i) => b.classList.toggle('kbd-active', i === state.searchFocusIdx));
        items[state.searchFocusIdx].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        state.searchFocusIdx = Math.max(0, state.searchFocusIdx - 1);
        items.forEach((b, i) => b.classList.toggle('kbd-active', i === state.searchFocusIdx));
        items[state.searchFocusIdx].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        const chosenIdx = state.searchFocusIdx >= 0 ? state.searchFocusIdx : 0;
        const hit = box._flatHits && box._flatHits[chosenIdx];
        if (hit && box._activateSearchHit) {
          e.preventDefault();
          box._activateSearchHit(hit);
        }
      } else if (e.key === 'Escape') {
        box.classList.add('hidden');
      }
    });

    $('search-clear').addEventListener('click', () => {
      $('search-input').value = '';
      handleSearchInput();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'SELECT' && document.activeElement.tagName !== 'TEXTAREA') {
        e.preventDefault();
        if (state.view !== 'database') $('search-input').focus();
      } else if (e.key === 'Escape') {
        $('search-results').classList.add('hidden');
        closeToolbarPopovers();
        clearPinnedSelection();
      }
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.search-box')) $('search-results').classList.add('hidden');
      if (!e.target.closest('#indicator-picker-wrap')) setIndicatorMenuOpen(false);
      if (!e.target.closest('#map-settings-wrap')) setSettingsPopoverOpen(false);
      if (state.exploreOpen && state.exploreState.compareGroupMenuOpen && !e.target.closest('.explore-grp-picker')) {
        state.exploreState.compareGroupMenuOpen = '';
        state.exploreState.compareGroupSearch = '';
        renderExplorePage();
      }
    });

    $('state-filter').addEventListener('change', (e) => {
      if (state.view === 'assembly') {
        selectAssemblyState(e.target.value);
        return;
      }
      if (state.view === 'map') {
        const val = e.target.value;
        if (!val) exitDrillToAllIndia();
        else drillIntoState(val);
        return;
      }
      state.stateFilter = e.target.value;
      clearPinnedSelection();
      if (state.view === 'districts' && state.stateFilter) {
        state.detailsOpen = true;
        state.detailsTab = 'records';
        syncDetailsButtonState();
      }
      renderActiveMapLayer(true);
    });

    if ($('region-filter')) {
      $('region-filter').addEventListener('change', (e) => {
        state.regionFilter = e.target.value;
        if (state.view !== 'assembly') {
          state.stateFilter = '';
          populateStateFilter();
        }
        clearPinnedSelection();
        renderActiveMapLayer(true);
      });
    }

    $('theme-toggle').addEventListener('click', toggleTheme);
    $('export-png').addEventListener('click', exportMapPng);

    // Credits & Modals
    $('open-credits').addEventListener('click', () => $('credits-modal').classList.remove('hidden'));
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => $(btn.dataset.closeModal).classList.add('hidden'));
    });

    // Color Drawer Events (Persists to SQLite)
    $('scheme-grid').addEventListener('click', (e) => {
      const card = e.target.closest('[data-scheme]');
      const ds = state.colorDrawerDatasetId;
      if (!card || !ds) return;
      ds.scheme = card.dataset.scheme;
      delete ds.customStops;
      saveIndicatorColors(ds);
      openColorDrawer(ds);
      if (state.view !== 'database') renderActiveMapLayer(false);
    });

    $('stop-editor').addEventListener('focusin', (e) => {
      if (e.target && e.target.dataset && e.target.dataset.cat !== undefined) {
        if (!e.target.dataset.prevColor) e.target.dataset.prevColor = e.target.value;
      }
    });

    $('stop-editor').addEventListener('input', (e) => {
      const ds = state.colorDrawerDatasetId;
      if (!ds) return;
      if (e.target.id === 'stop-remember-global') {
        state.rememberGlobalCategoryColors = e.target.checked;
        return;
      }
      if (e.target.dataset.stopIdx !== undefined) {
        const stops = getSchemeStops(ds, effectiveViewMode(ds)).slice();
        stops[Number(e.target.dataset.stopIdx)] = e.target.value;
        ds.customStops = stops;
        saveIndicatorColors(ds);
        if (state.view !== 'database') renderActiveMapLayer(false);
      } else if (e.target.dataset.cat !== undefined) {
        ds.categoryColors = ds.categoryColors || {};
        ds.categoryColors[e.target.dataset.cat] = e.target.value.toUpperCase();
        if (state.view !== 'database') renderActiveMapLayer(false);
      }
    });

    $('stop-editor').addEventListener('change', async (e) => {
      const ds = state.colorDrawerDatasetId;
      if (!ds || !e.target.dataset || e.target.dataset.cat === undefined) return;
      const catLabel = e.target.dataset.cat;
      const nextHex = String(e.target.value || '').toUpperCase();
      const prevHex = String(e.target.dataset.prevColor || '').toUpperCase();
      const prevSrc = e.target.dataset.prevSrc || 'auto';

      const features = (allData[ds.mode] && allData[ds.mode].features) || [];
      const viewCtx = computeViewData(ds, features, ds.mode);
      const clash = findColorClash(ds, viewCtx, catLabel, nextHex);

      if (clash) {
        const extraNote = clash.inDataset
          ? `already used by "${clash.targetLabel}" (${clash.otherHex})`
          : `reserved in the Party colour list for "${clash.targetLabel}" (${clash.otherHex})`;
        const ok = window.confirm(
          `Colour ${nextHex} for "${catLabel}" clashes with ${extraNote}.\n\n` +
          `Click OK to confirm and keep this colour anyway, or Cancel to revert to a non-clashing colour.`
        );
        if (!ok) {
          if (prevSrc === 'custom' && prevHex && prevHex !== nextHex) {
            ds.categoryColors = ds.categoryColors || {};
            ds.categoryColors[catLabel] = prevHex;
          } else if (ds.categoryColors) {
            delete ds.categoryColors[catLabel];
            if (!Object.keys(ds.categoryColors).length) ds.categoryColors = null;
          }
          renderStopEditor(ds);
          if (state.view !== 'database') renderActiveMapLayer(false);
          return;
        }
      }

      ds.categoryColors = ds.categoryColors || {};
      ds.categoryColors[catLabel] = nextHex;
      e.target.dataset.prevColor = nextHex;
      await saveIndicatorColors(ds);
      if (state.rememberGlobalCategoryColors) {
        await saveGlobalCategoryColor(catLabel, nextHex);
      }
      renderStopEditor(ds);
      if (state.view !== 'database') renderActiveMapLayer(false);
    });

    $('stop-editor').addEventListener('click', async (e) => {
      const ds = state.colorDrawerDatasetId;
      if (!ds) return;
      const resetBtn = e.target.closest('[data-reset-cat]');
      if (resetBtn) {
        const catLabel = resetBtn.dataset.resetCat;
        if (ds.categoryColors) {
          delete ds.categoryColors[catLabel];
          if (!Object.keys(ds.categoryColors).length) ds.categoryColors = null;
        }
        await saveIndicatorColors(ds);
        if (state.rememberGlobalCategoryColors) {
          await saveGlobalCategoryColor(catLabel, null);
        }
        renderStopEditor(ds);
        if (state.view !== 'database') renderActiveMapLayer(false);
        return;
      }

      if (e.target.closest('#stop-autofix-clashes')) {
        const features = (allData[ds.mode] && allData[ds.mode].features) || [];
        const viewCtx = computeViewData(ds, features, ds.mode);
        const clashes = (viewCtx && viewCtx.categoryClashes) || {};
        const sources = (viewCtx && viewCtx.categorySources) || {};
        const used = Object.values((viewCtx && viewCtx.categoryColors) || {});
        if (viewCtx && viewCtx.usePartyList) {
          Object.keys(PARTY_HEX_OWNERS).forEach((hx) => used.push(hx));
        }
        let fixed = 0;
        ds.categoryColors = ds.categoryColors || {};
        Object.keys(clashes).forEach((lbl, idx) => {
          // Prefer moving non-party-list or secondary duplicate entries to a free non-clashing colour
          if (sources[lbl] === 'party') return;
          const freeHex = findNonClashingColor(used, idx + 3);
          ds.categoryColors[lbl] = freeHex;
          used.push(freeHex);
          fixed++;
        });
        if (fixed > 0) {
          await saveIndicatorColors(ds);
          renderStopEditor(ds);
          if (state.view !== 'database') renderActiveMapLayer(false);
        }
      }
    });

    $('reset-colors-btn').addEventListener('click', async () => {
      const ds = state.colorDrawerDatasetId;
      if (!ds) return;
      ds.scheme = resolveDefaultSchemeForIndicator(ds.name);
      ds.customStops = null;
      ds.categoryColors = null;
      await saveIndicatorColors(ds);
      if (ds.valueType === 'categorical' && state.rememberGlobalCategoryColors) {
        const features = (allData[ds.mode] && allData[ds.mode].features) || [];
        const viewCtx = computeViewData(ds, features, ds.mode);
        const rem = ((viewCtx && viewCtx.categories) || []).map((c) => normalizeCategoryKey(c.label)).filter(Boolean);
        if (rem.length) {
          rem.forEach((k) => delete state.globalCategoryColors[k]);
          try {
            await fetch('/api/category-colors', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ remove: rem })
            });
          } catch {
            // keep responsive
          }
        }
      }
      openColorDrawer(ds);
      if (state.view !== 'database') renderActiveMapLayer(false);
    });

    const closeDrawer = () => $('color-drawer-backdrop').classList.add('hidden');
    $('close-color-drawer').addEventListener('click', closeDrawer);
    $('done-colors-btn').addEventListener('click', closeDrawer);
  }

  // ---------- Boot ----------
  function boot() {
    loadStoredState();
    initMap();
    wireEvents();
    if (window.AtlasDbUI) {
      window.AtlasDbUI.init({
        onDataChanged: async () => {
          invalidateDataCaches();
          if (state.view !== 'database') {
            await loadAndRenderCurrentView(false);
          }
        },
        onShowOnMap: async (ind) => {
          stopTimelinePlayback();
          state.categoryByMode[ind.geo_type] = 'all';
          state.activeMetricByMode[ind.geo_type] = String(ind.id);
          if (ind.geo_type === 'states') {
            state.stateBreakdownPref = parseIndicatorVariant({
              mode: 'states',
              name: ind.name || '',
              variantGroup: ind.variant_group || '',
              variantKey: ind.variant_key || ''
            }).variant;
          }
          state.latestPrefByMode[ind.geo_type] = true;
          if (ind.latest_period) state.activePeriodByMode[ind.geo_type] = ind.latest_period;
          persistActiveMetrics();
          invalidateDataCaches();
          if (ind.geo_type === 'constituencies') {
            await switchView('constituencies');
          } else if (ind.geo_type === 'assembly') {
            await switchView('assembly');
          } else if (ind.geo_type === 'districts') {
            await switchView('districts');
          } else {
            state.drilledState = null;
            await switchView('map');
          }
        },
        onOpenColors: (ind) => openColorDrawer(ind)
      });
    }
    loadAndRenderCurrentView(true);
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
