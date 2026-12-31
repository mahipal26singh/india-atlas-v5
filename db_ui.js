(() => {
  'use strict';

  const LEGACY_KEYS = [
    'india-atlas-user-datasets-v1',
    'india-atlas-v2-db-datasets',
    'india-atlas-v3-db-datasets'
  ];
  const MIGRATION_FLAG_KEY = 'india-atlas-v3-migrated-marker';

  const $ = (id) => document.getElementById(id);

  let callbacks = {
    onDataChanged: () => {},
    onShowOnMap: () => {},
    onOpenColors: () => {}
  };

  const dbState = {
    categories: [],
    viewMode: 'files', // 'files' | 'indicators' | 'directions'
    files: [],
    selectedFileIds: new Set(),
    indicators: [],
    selectedIds: new Set(),
    directionRules: [],
    directionCounts: {},
    locationsCache: {},
    page: 1,
    pageSize: 25,
    editingIndicatorId: null,
    viewingIndicatorData: null,
    viewingFileData: null,
    restoreFile: null,
    // Upload wizard queue & state
    wizStep: 1,
    wizQueue: [],       // [{ file, sheetName, label }]
    wizQueueIdx: 0,
    wizPreview: null,
    wizColumnConfigs: {},
    wizIndicatorOverrides: {},
    wizLocationOverrides: {},
    wizConflictMode: 'keep',
    wizConflictDecisions: {},
    // Migration
    legacyDatasets: []
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function apiJson(url, opts = {}) {
    const resp = await fetch(url, opts);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data.error || `Request failed (${resp.status})`);
    }
    return data;
  }

  async function fetchLocationsForGeo(geoType, delimitation = '') {
    const cKey = delimitation ? `${geoType}::${delimitation}` : geoType;
    if (dbState.locationsCache[cKey]) return dbState.locationsCache[cKey];
    const qs = delimitation ? `&delimitation=${encodeURIComponent(delimitation)}` : '';
    const list = await apiJson(`/api/locations?geo_type=${encodeURIComponent(geoType)}${qs}`);
    dbState.locationsCache[cKey] = list;
    return list;
  }

  function formatDateShort(iso) {
    if (!iso) return 'Never';
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
      return iso.slice(0, 10);
    }
  }

  // ---------- Refresh Main Database View ----------
  async function refresh() {
    await Promise.all([loadSummary(), loadCategories(), loadCurrentDbTab()]);
    detectLegacyLocalStorage();
  }

  async function loadCurrentDbTab() {
    if (dbState.viewMode === 'files') {
      await loadFiles();
    } else if (dbState.viewMode === 'directions') {
      await loadDirectionRules();
    } else {
      await loadIndicators();
    }
  }

  async function loadSummary() {
    const s = await apiJson('/api/summary');
    if ($('db-total-count')) $('db-total-count').textContent = String(s.total_indicators);
    if ($('db-sum-files')) $('db-sum-files').textContent = String(s.total_files ?? 0);
    if ($('db-sum-indicators')) $('db-sum-indicators').textContent = String(s.total_indicators);
    if ($('db-delete-all-btn')) $('db-delete-all-btn').disabled = !s.total_indicators && !(s.total_files > 0);
    if ($('db-sum-categories')) $('db-sum-categories').textContent = String(s.categories_in_use);
    if ($('db-sum-observations')) {
      const totalRecords = (s.total_observations || 0) + (s.total_historical || 0);
      $('db-sum-observations').textContent = totalRecords.toLocaleString('en-IN');
    }
    if ($('db-sum-last-import')) {
      $('db-sum-last-import').textContent = s.last_import_date ? formatDateShort(s.last_import_date) : 'Never';
    }
  }

  async function loadCategories() {
    dbState.categories = await apiJson('/api/categories');
    const fillSelect = (selId, includeAll) => {
      const sel = $(selId);
      if (!sel) return;
      const prev = sel.value;
      sel.innerHTML = (includeAll ? '<option value="">All Categories</option>' : '') +
        dbState.categories.map((c) => `<option value="${c.id}" data-name="${esc(c.name)}">${esc(c.name)}</option>`).join('');
      if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
    };
    fillSelect('db-filter-category', true);
    fillSelect('metric-category', false);

    const fillByName = (selId, defaultName) => {
      const sel = $(selId);
      if (!sel) return;
      const prev = sel.value;
      sel.innerHTML = dbState.categories.map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
      if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
      else if ([...sel.options].some((o) => o.value === defaultName)) sel.value = defaultName;
    };
    fillByName('wiz-category', 'Other');
    fillByName('mig-pop-cat', 'Demographics');
  }

  async function loadFiles() {
    const params = new URLSearchParams();
    const search = $('db-search') ? $('db-search').value.trim() : '';
    const geo = $('db-filter-geo') ? $('db-filter-geo').value : '';
    const sort = $('db-sort') ? $('db-sort').value : 'newest';
    if (search) params.set('search', search);
    if (geo) params.set('geo_type', geo);
    if (sort) params.set('sort', sort);

    const data = await apiJson(`/api/imports?${params.toString()}`);
    dbState.files = data.items || [];
    const visibleIds = new Set(dbState.files.map((f) => f.id));
    for (const id of Array.from(dbState.selectedFileIds)) {
      if (!visibleIds.has(id)) dbState.selectedFileIds.delete(id);
    }
    const maxPage = Math.max(1, Math.ceil(dbState.files.length / dbState.pageSize));
    if (dbState.page > maxPage) dbState.page = maxPage;
    renderCurrentTable();
  }

  function syncDbChromeForMode() {
    const isFiles = dbState.viewMode === 'files';
    const isInds = dbState.viewMode === 'indicators';
    const isDirs = dbState.viewMode === 'directions';
    document.querySelectorAll('#db-mode-toggle .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.dbMode === dbState.viewMode);
    });
    if ($('db-search')) {
      $('db-search').placeholder = isFiles
        ? 'Search uploaded file...'
        : (isDirs ? 'Search direction rule or indicator...' : 'Search indicator name...');
    }
    if ($('db-filter-category')) $('db-filter-category').classList.toggle('hidden', !isInds);
    if ($('db-filter-geo')) $('db-filter-geo').classList.toggle('hidden', isDirs);
    if ($('db-filter-type')) $('db-filter-type').classList.toggle('hidden', !isInds);
    if ($('db-filter-direction')) $('db-filter-direction').classList.toggle('hidden', isFiles);
    if ($('db-bulk-period-btn')) $('db-bulk-period-btn').classList.toggle('hidden', !isInds);
    if ($('db-add-direction-btn')) $('db-add-direction-btn').classList.toggle('hidden', !isDirs);
    if (!isDirs && $('db-dir-add-bar')) $('db-dir-add-bar').classList.add('hidden');

    const sortSel = $('db-sort');
    if (sortSel) {
      const wantOpts = isFiles
        ? [
            ['newest', 'Newest First'],
            ['oldest', 'Oldest First'],
            ['name_asc', 'File Name (A – Z)'],
            ['rows_desc', 'Most Rows']
          ]
        : (isDirs
          ? [
              ['name_asc', 'Indicator Name (A – Z)'],
              ['updated_desc', 'Recently Updated']
            ]
          : [
              ['updated_desc', 'Recently Updated'],
              ['name_asc', 'Name (A – Z)'],
              ['category_asc', 'Category']
            ]);
      const curVals = Array.from(sortSel.options).map((o) => o.value).join(',');
      const nextVals = wantOpts.map((o) => o[0]).join(',');
      if (curVals !== nextVals) {
        sortSel.innerHTML = wantOpts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
      }
    }

    const thead = $('db-main-thead');
    if (thead) {
      if (isFiles) {
        thead.innerHTML = `
          <tr>
            <th class="db-cb-col"><input type="checkbox" id="db-select-page-cb" aria-label="Select all on page" /></th>
            <th>File Name</th>
            <th>Geography</th>
            <th>Periods</th>
            <th>Indicators</th>
            <th>Live Rows</th>
            <th>Uploaded</th>
            <th style="text-align:right;">Actions</th>
          </tr>`;
      } else if (isDirs) {
        thead.innerHTML = `
          <tr>
            <th>Indicator Name</th>
            <th>Direction</th>
            <th>Matched Live Indicators</th>
            <th>Source</th>
            <th>Updated</th>
            <th style="text-align:right;">Actions</th>
          </tr>`;
      } else {
        thead.innerHTML = `
          <tr>
            <th class="db-cb-col"><input type="checkbox" id="db-select-page-cb" aria-label="Select all on page" /></th>
            <th>Indicator</th>
            <th>Category</th>
            <th>Geography</th>
            <th>Direction</th>
            <th>Periods</th>
            <th>Latest Coverage</th>
            <th style="text-align:right;">Actions</th>
          </tr>`;
      }
    }
  }

  function renderCurrentTable() {
    syncDbChromeForMode();
    if (dbState.viewMode === 'files') {
      renderFilesTable();
    } else if (dbState.viewMode === 'directions') {
      renderDirectionsTable();
    } else {
      renderIndicatorsTable();
    }
  }

  function normDirVal(raw) {
    const s = String(raw || '').toLowerCase();
    if (s === 'lower_better') return 'lower_better';
    if (s === 'neutral' || s === 'none') return 'neutral';
    return 'higher_better';
  }

  function directionSelectHtml(dirVal, attrName, attrId) {
    const d = normDirVal(dirVal);
    return `
      <select class="db-dir-select dir-${d}" ${attrName}="${attrId}" aria-label="Indicator direction">
        <option value="higher_better" ${d === 'higher_better' ? 'selected' : ''}>Higher is Good</option>
        <option value="lower_better" ${d === 'lower_better' ? 'selected' : ''}>Higher is Bad</option>
        <option value="neutral" ${d === 'neutral' ? 'selected' : ''}>Neutral</option>
      </select>`;
  }

  async function loadDirectionRules() {
    const params = new URLSearchParams();
    const search = $('db-search') ? $('db-search').value.trim() : '';
    const dir = $('db-filter-direction') ? $('db-filter-direction').value : '';
    const sort = $('db-sort') ? $('db-sort').value : 'name_asc';
    if (search) params.set('search', search);
    if (dir) params.set('direction', dir);
    if (sort) params.set('sort', sort);
    const data = await apiJson(`/api/direction-rules?${params.toString()}`);
    dbState.directionRules = data.items || [];
    dbState.directionCounts = data.counts || {};
    const maxPage = Math.max(1, Math.ceil(dbState.directionRules.length / dbState.pageSize));
    if (dbState.page > maxPage) dbState.page = maxPage;
    renderCurrentTable();
  }

  function renderDirectionsTable() {
    const tbody = $('db-indicators-tbody');
    if (!tbody) return;
    if ($('db-bulk-bar')) $('db-bulk-bar').classList.add('hidden');
    const total = dbState.directionRules.length;
    if (!total) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align:center;padding:34px 16px;color:var(--text-2);">
            <strong>No direction rules match your filter</strong><br />
            <span style="font-size:12px;color:var(--text-3);">Click <b>+ Add Rule</b> above to add a permanent indicator direction rule.</span>
          </td>
        </tr>`;
      if ($('db-pagination')) $('db-pagination').classList.add('hidden');
      return;
    }

    const start = (dbState.page - 1) * dbState.pageSize;
    const pageItems = dbState.directionRules.slice(start, start + dbState.pageSize);
    tbody.innerHTML = pageItems.map((r) => `
      <tr>
        <td>
          <div style="font-weight:600;color:var(--text)">${esc(r.name)}</div>
          <div class="db-ind-sub">${esc(r.norm_key)}</div>
        </td>
        <td>${directionSelectHtml(r.direction, 'data-rule-dir-id', r.id)}</td>
        <td style="font-family:var(--font-mono);font-size:12px;">${r.live_matches > 0 ? `<span class="db-geo-badge">${r.live_matches} indicator${r.live_matches === 1 ? '' : 's'}</span>` : '<span style="color:var(--text-3)">Pending upload</span>'}</td>
        <td style="font-size:12px;color:var(--text-2);">${esc(r.source_note || 'Final Mapping')}</td>
        <td style="font-size:12px;color:var(--text-3);">${esc(formatDateShort(r.updated_at))}</td>
        <td>
          <div class="db-row-actions">
            <button type="button" class="btn btn-sm btn-ghost" data-edit-rule-name="${r.id}">Rename</button>
            <button type="button" class="btn btn-sm btn-danger-outline" data-delete-rule="${r.id}">Delete</button>
          </div>
        </td>
      </tr>`).join('');

    const pag = $('db-pagination');
    if (pag) {
      if (total > dbState.pageSize) {
        pag.classList.remove('hidden');
        $('db-page-info').textContent = `Showing ${start + 1}–${Math.min(total, start + dbState.pageSize)} of ${total} rules`;
        $('db-prev-page').disabled = dbState.page <= 1;
        $('db-next-page').disabled = start + dbState.pageSize >= total;
      } else {
        pag.classList.add('hidden');
      }
    }
  }

  async function loadIndicators() {
    const params = new URLSearchParams();
    const search = $('db-search') ? $('db-search').value.trim() : '';
    const cat = $('db-filter-category') ? $('db-filter-category').value : '';
    const geo = $('db-filter-geo') ? $('db-filter-geo').value : '';
    const dtype = $('db-filter-type') ? $('db-filter-type').value : '';
    const dir = $('db-filter-direction') ? $('db-filter-direction').value : '';
    const sort = $('db-sort') ? $('db-sort').value : 'updated_desc';

    if (search) params.set('search', search);
    if (cat) params.set('category_id', cat);
    if (geo) params.set('geo_type', geo);
    if (dtype) params.set('data_type', dtype);
    if (dir) params.set('direction', dir);
    if (sort) params.set('sort', sort);

    const data = await apiJson(`/api/indicators?${params.toString()}`);
    dbState.indicators = data.items || [];
    const visibleIds = new Set(dbState.indicators.map((i) => i.id));
    for (const id of Array.from(dbState.selectedIds)) {
      if (!visibleIds.has(id)) dbState.selectedIds.delete(id);
    }
    const maxPage = Math.max(1, Math.ceil(dbState.indicators.length / dbState.pageSize));
    if (dbState.page > maxPage) dbState.page = maxPage;
    renderCurrentTable();
  }

  function syncBulkSelectionUI() {
    const isFiles = dbState.viewMode === 'files';
    const items = isFiles ? dbState.files : dbState.indicators;
    const selSet = isFiles ? dbState.selectedFileIds : dbState.selectedIds;
    const total = items.length;
    const start = (dbState.page - 1) * dbState.pageSize;
    const pageItems = items.slice(start, start + dbState.pageSize);
    const pageChecked = pageItems.filter((it) => selSet.has(it.id)).length;

    const headCb = $('db-select-page-cb');
    if (headCb) {
      headCb.disabled = pageItems.length === 0;
      headCb.checked = pageItems.length > 0 && pageChecked === pageItems.length;
      headCb.indeterminate = pageChecked > 0 && pageChecked < pageItems.length;
    }

    const selCount = selSet.size;
    const bar = $('db-bulk-bar');
    if (bar) bar.classList.toggle('hidden', selCount === 0);
    if ($('db-bulk-count')) $('db-bulk-count').textContent = `${selCount} ${isFiles ? 'file(s)' : ''} selected`.trim();
    if ($('db-bulk-delete-btn')) {
      $('db-bulk-delete-btn').textContent = selCount > 0 ? `Delete Selected (${selCount})` : 'Delete Selected';
      $('db-bulk-delete-btn').disabled = selCount === 0;
    }
    const selMatchBtn = $('db-select-all-matching-btn');
    if (selMatchBtn) {
      const showSelectAll = pageItems.length > 0 && pageChecked === pageItems.length && selCount < total;
      selMatchBtn.classList.toggle('hidden', !showSelectAll);
      if (showSelectAll) {
        selMatchBtn.textContent = `Select all ${total} matching ${isFiles ? 'files' : 'indicators'}`;
      }
    }
  }

  async function bulkDeleteIndicatorsByIds(ids) {
    const resp = await fetch('/api/indicators/bulk-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids })
    });
    if (resp.status === 404 || resp.status === 405) {
      for (let i = 0; i < ids.length; i += 15) {
        await Promise.all(ids.slice(i, i + 15).map((id) => apiJson(`/api/indicators/${id}`, { method: 'DELETE' })));
      }
      return { deleted_count: ids.length, safety_backup: '' };
    }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || `Bulk delete failed (${resp.status})`);
    return data;
  }

  async function deleteAllIndicatorsRequest() {
    const resp = await fetch('/api/indicators/all', { method: 'DELETE' });
    if (resp.status === 404 || resp.status === 405) {
      const allData = await apiJson('/api/indicators');
      const allIds = (allData.items || []).map((x) => x.id);
      await bulkDeleteIndicatorsByIds(allIds);
      return { deleted_count: allIds.length, safety_backup: '' };
    }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || `Delete all failed (${resp.status})`);
    return data;
  }

  function geoLabel(geo) {
    if (geo === 'states') return 'States';
    if (geo === 'districts') return 'Districts';
    if (geo === 'constituencies') return 'Constituencies';
    if (geo === 'assembly') return 'Assembly';
    return geo;
  }

  const INDICATOR_KIND_OPTIONS = [
    { value: 'numeric:auto', label: 'Number (Auto)' },
    { value: 'numeric:integer', label: 'Number · Integer (1,234)' },
    { value: 'numeric:decimal', label: 'Number · Decimal (12.34)' },
    { value: 'numeric:percent', label: 'Percentage (%)' },
    { value: 'numeric:currency', label: 'Currency (₹)' },
    { value: 'numeric:compact', label: 'Large Number (K / L / Cr)' },
    { value: 'categorical:auto', label: 'Category / Label (Map colors)' },
    { value: 'descriptive:auto', label: 'Text / Info (Stored only)' },
    { value: 'historical:auto', label: 'Historical Record (Start/End)' }
  ];

  function kindKeyFromMeta(dtype, displayFormat, unit) {
    const dt = dtype || 'numeric';
    if (dt === 'categorical') return 'categorical:auto';
    if (dt === 'descriptive') return 'descriptive:auto';
    if (dt === 'historical') return 'historical:auto';
    const fmt = (displayFormat || '').toLowerCase();
    if (fmt === 'percent' || fmt === 'percentage' || (!fmt && String(unit || '').trim() === '%')) return 'numeric:percent';
    if (fmt === 'currency' || (!fmt && ['₹', 'rs', 'inr'].includes(String(unit || '').trim().toLowerCase()))) return 'numeric:currency';
    if (fmt === 'integer') return 'numeric:integer';
    if (fmt === 'decimal') return 'numeric:decimal';
    if (fmt === 'compact') return 'numeric:compact';
    if (String(unit || '').trim() === '%' && fmt === 'auto') return 'numeric:percent';
    return 'numeric:auto';
  }

  function parseKindKey(kindKey) {
    const [dt, fmt] = String(kindKey || 'numeric:auto').split(':');
    return { data_type: dt || 'numeric', display_format: fmt || 'auto' };
  }

  function buildKindOptionsHtml(selectedKey) {
    return INDICATOR_KIND_OPTIONS.map((o) =>
      `<option value="${esc(o.value)}" ${o.value === selectedKey ? 'selected' : ''}>${esc(o.label)}</option>`
    ).join('');
  }

  function friendlyKindLabel(ind) {
    const k = kindKeyFromMeta(ind.data_type, ind.display_format, ind.unit);
    const found = INDICATOR_KIND_OPTIONS.find((o) => o.value === k);
    return found ? found.label.split(' (')[0] : ind.data_type;
  }

  function renderIndicatorsTable() {
    const tbody = $('db-indicators-tbody');
    if (!tbody) return;
    const total = dbState.indicators.length;

    if (!total) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align:center;padding:34px 16px;color:var(--text-2);">
            <strong>No indicators in SQLite database</strong><br />
            <span style="font-size:12px;color:var(--text-3);">Click <b>Upload Data</b> to import CSV or Excel files, or migrate existing browser data.</span>
          </td>
        </tr>`;
      $('db-pagination').classList.add('hidden');
      syncBulkSelectionUI();
      return;
    }

    const start = (dbState.page - 1) * dbState.pageSize;
    const pageItems = dbState.indicators.slice(start, start + dbState.pageSize);

    tbody.innerHTML = pageItems.map((ind) => {
      const canMap = ind.data_type === 'numeric' || ind.data_type === 'categorical';
      const isChecked = dbState.selectedIds.has(ind.id);
      const typeLabel = friendlyKindLabel(ind);
      const subBits = [
        ind.short_name ? `Hover: ${ind.short_name}` : '',
        ind.unit,
        ind.default_source
      ].filter(Boolean);
      return `
        <tr class="${isChecked ? 'db-row-selected' : ''}">
          <td class="db-cb-col">
            <input type="checkbox" class="db-row-cb" data-sel-ind="${ind.id}" ${isChecked ? 'checked' : ''} aria-label="Select ${esc(ind.name)}" />
          </td>
          <td>
            <button type="button" class="db-ind-link" data-view-ind="${ind.id}">${esc(ind.name)}</button>
            ${subBits.length ? `<div class="db-ind-sub">${esc(subBits.join(' · '))}</div>` : ''}
          </td>
          <td>${esc(ind.category_name)}</td>
          <td><span class="db-geo-badge">${esc(geoLabel(ind.geo_type))}</span></td>
          <td>${ind.data_type === 'numeric' ? directionSelectHtml(ind.ranking_preference, 'data-ind-dir-id', ind.id) : esc(typeLabel)}</td>
          <td style="font-family:var(--font-mono);font-size:12px;">${esc(ind.period_range)}</td>
          <td style="font-family:var(--font-mono);font-size:12px;">${esc(ind.latest_coverage)}</td>
          <td>
            <div class="db-row-actions">
              <button type="button" class="btn btn-sm btn-ghost" data-view-ind="${ind.id}">View Data</button>
              ${canMap ? `<button type="button" class="btn btn-sm btn-primary" data-map-ind="${ind.id}">Map</button>` : ''}
              <div class="db-menu-wrap">
                <button type="button" class="btn btn-sm btn-ghost" data-menu-toggle="${ind.id}" aria-label="Actions">&#8942;</button>
                <div class="db-menu-dropdown hidden" id="ind-menu-${ind.id}">
                  <button type="button" data-edit-ind="${ind.id}">Edit Info</button>
                  ${canMap ? `<button type="button" data-color-ind="${ind.id}">Customize Colors</button>` : ''}
                  <button type="button" data-export-ind="${ind.id}">Export CSV</button>
                  <button type="button" class="danger" data-delete-ind="${ind.id}">Delete Indicator</button>
                </div>
              </div>
            </div>
          </td>
        </tr>`;
    }).join('');

    const pag = $('db-pagination');
    if (total > dbState.pageSize) {
      pag.classList.remove('hidden');
      $('db-page-info').textContent = `Showing ${start + 1}–${Math.min(total, start + dbState.pageSize)} of ${total} indicators`;
      $('db-prev-page').disabled = dbState.page <= 1;
      $('db-next-page').disabled = start + dbState.pageSize >= total;
    } else {
      pag.classList.add('hidden');
    }
    syncBulkSelectionUI();
  }

  function renderFilesTable() {
    const tbody = $('db-indicators-tbody');
    if (!tbody) return;
    const total = dbState.files.length;

    if (!total) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align:center;padding:34px 16px;color:var(--text-2);">
            <strong>No uploaded files in SQLite database</strong><br />
            <span style="font-size:12px;color:var(--text-3);">Click <b>Upload Data</b> to import CSV or Excel files.</span>
          </td>
        </tr>`;
      $('db-pagination').classList.add('hidden');
      syncBulkSelectionUI();
      return;
    }

    const start = (dbState.page - 1) * dbState.pageSize;
    const pageItems = dbState.files.slice(start, start + dbState.pageSize);

    tbody.innerHTML = pageItems.map((f) => {
      const isChecked = dbState.selectedFileIds.has(f.id);
      const subBits = [
        f.sheet_name ? `Sheet: ${f.sheet_name}` : '',
        f.detected_format || ''
      ].filter(Boolean);
      const periodsList = f.periods || [];
      const shownPeriods = periodsList.slice(0, 4);
      const extraPeriods = periodsList.length - shownPeriods.length;
      const periodsHtml = periodsList.length
        ? `${shownPeriods.map((p) => `<span class="db-period-pill">${esc(p)}</span>`).join('')}${extraPeriods > 0 ? `<span class="db-period-pill" title="${esc(periodsList.join(', '))}">+${extraPeriods}</span>` : ''}`
        : '<span style="color:var(--text-3);">—</span>';
      const indNames = (f.indicators || []).map((x) => x.name);
      const indSummary = indNames.length
        ? `${indNames.slice(0, 2).join(', ')}${indNames.length > 2 ? ` +${indNames.length - 2} more` : ''}`
        : '—';

      return `
        <tr class="${isChecked ? 'db-row-selected' : ''}">
          <td class="db-cb-col">
            <input type="checkbox" class="db-row-cb" data-sel-file="${f.id}" ${isChecked ? 'checked' : ''} aria-label="Select ${esc(f.filename)}" />
          </td>
          <td>
            <button type="button" class="db-ind-link" data-view-file="${f.id}">${esc(f.filename)}</button>
            ${subBits.length ? `<div class="db-ind-sub">${esc(subBits.join(' · '))}</div>` : ''}
          </td>
          <td><span class="db-geo-badge">${esc(geoLabel(f.geo_type))}</span></td>
          <td title="${esc(periodsList.join(', '))}">${periodsHtml}</td>
          <td title="${esc(indNames.join(', '))}">
            <strong>${indNames.length}</strong>
            <div class="db-ind-sub">${esc(indSummary)}</div>
          </td>
          <td style="font-family:var(--font-mono);font-size:12px;">
            ${f.live_rows.toLocaleString('en-IN')} rows
            <div class="db-ind-sub">${f.location_count} locations</div>
          </td>
          <td style="font-size:12px;color:var(--text-2);white-space:nowrap;">${esc(formatDateShort(f.created_at))}</td>
          <td>
            <div class="db-row-actions">
              <button type="button" class="btn btn-sm btn-ghost" data-view-file="${f.id}">View</button>
              ${periodsList.length ? `<button type="button" class="btn btn-sm btn-ghost" data-rename-file="${f.id}">Rename Year</button>` : ''}
              <button type="button" class="btn btn-sm btn-danger-outline" data-delete-file="${f.id}">Delete</button>
            </div>
          </td>
        </tr>`;
    }).join('');

    const pag = $('db-pagination');
    if (total > dbState.pageSize) {
      pag.classList.remove('hidden');
      $('db-page-info').textContent = `Showing ${start + 1}–${Math.min(total, start + dbState.pageSize)} of ${total} files`;
      $('db-prev-page').disabled = dbState.page <= 1;
      $('db-next-page').disabled = start + dbState.pageSize >= total;
    } else {
      pag.classList.add('hidden');
    }
    syncBulkSelectionUI();
  }

  // ---------- Spreadsheet Data Viewer & Editor ----------
  async function openDataViewer(indId) {
    const data = await apiJson(`/api/indicators/${indId}`);
    dbState.viewingFileData = null;
    dbState.viewingIndicatorData = data;
    const ind = data.indicator;

    $('dv-title').textContent = ind.name;
    $('dv-sub').textContent = `${geoLabel(ind.geo_type)} · ${ind.category_name} · ${ind.data_type}${ind.unit ? ' · Unit: ' + ind.unit : ''}`;

    const isHist = ind.data_type === 'historical';
    $('dv-rename-file-period-btn').classList.add('hidden');
    $('dv-delete-file-btn').classList.add('hidden');
    $('dv-add-period-btn').classList.toggle('hidden', isHist);
    $('dv-delete-period-btn').classList.toggle('hidden', isHist || (data.periods || []).length === 0);
    $('dv-add-hist-btn').classList.toggle('hidden', !isHist);
    $('dv-export-csv-btn').classList.remove('hidden');

    $('dv-search').value = '';
    renderDataViewerTable();
    $('data-viewer-modal').classList.remove('hidden');
  }

  async function openFileViewer(impId) {
    const data = await apiJson(`/api/imports/${impId}/rows`);
    dbState.viewingIndicatorData = null;
    dbState.viewingFileData = data;
    const imp = data.import;

    $('dv-title').textContent = imp.filename;
    const periodTxt = (data.periods || []).join(', ');
    $('dv-sub').textContent = [
      geoLabel(imp.geo_type),
      imp.sheet_name ? `Sheet: ${imp.sheet_name}` : '',
      periodTxt ? `Period: ${periodTxt}` : '',
      `${(data.total_row_groups || 0).toLocaleString('en-IN')} locations/rows`
    ].filter(Boolean).join(' · ');

    $('dv-add-period-btn').classList.add('hidden');
    $('dv-delete-period-btn').classList.add('hidden');
    $('dv-add-hist-btn').classList.add('hidden');
    $('dv-export-csv-btn').classList.add('hidden');
    $('dv-rename-file-period-btn').classList.toggle('hidden', !(data.periods && data.periods.length));
    $('dv-delete-file-btn').classList.remove('hidden');

    $('dv-search').value = '';
    renderDataViewerTable();
    $('data-viewer-modal').classList.remove('hidden');
  }

  function renderDataViewerTable() {
    const tbl = $('dv-table');
    if (!tbl) return;
    const q = $('dv-search').value.trim().toLowerCase();

    if (dbState.viewingFileData) {
      const fdata = dbState.viewingFileData;
      const rows = (fdata.rows || []).filter((r) =>
        !q ||
        r.location_name.toLowerCase().includes(q) ||
        (r.parent_state || '').toLowerCase().includes(q) ||
        String(r.period || '').toLowerCase().includes(q)
      );
      const inds = fdata.indicators || [];
      if (!rows.length && !(fdata.historical_records || []).length) {
        tbl.innerHTML = '<tbody><tr><td style="padding:20px;text-align:center;color:var(--text-3);">No matching rows in this file.</td></tr></tbody>';
        return;
      }
      if (!rows.length && (fdata.historical_records || []).length) {
        const hrecs = fdata.historical_records.filter((r) => !q || r.location_name.toLowerCase().includes(q) || r.record_title.toLowerCase().includes(q));
        tbl.innerHTML = `
          <thead><tr><th>Location</th><th>Indicator</th><th>Record</th><th>Start</th><th>End</th></tr></thead>
          <tbody>${hrecs.map((r) => `
            <tr>
              <td><strong>${esc(r.location_name)}</strong></td>
              <td>${esc(r.indicator_name)}</td>
              <td>${esc(r.record_title)}</td>
              <td style="font-family:var(--font-mono);">${esc(r.start_date || '—')}</td>
              <td style="font-family:var(--font-mono);">${esc(r.end_date || 'Ongoing')}</td>
            </tr>`).join('')}</tbody>`;
        return;
      }
      const showParent = fdata.import && fdata.import.geo_type !== 'states';
      tbl.innerHTML = `
        <thead>
          <tr>
            <th>Location</th>
            ${showParent ? '<th>State / UT</th>' : ''}
            <th>Period</th>
            ${inds.map((i) => `<th>${esc(i.name)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${rows.map((r) => `
            <tr>
              <td><strong>${esc(r.location_name)}</strong></td>
              ${showParent ? `<td>${esc(r.parent_state || '—')}</td>` : ''}
              <td style="font-family:var(--font-mono);">${esc(r.period || 'Static')}</td>
              ${inds.map((i) => {
                const v = r.values[i.name];
                const disp = v === undefined || v === null || v === '' ? '—' : String(v);
                return `<td>${esc(disp)}</td>`;
              }).join('')}
            </tr>`).join('')}
        </tbody>`;
      return;
    }

    const data = dbState.viewingIndicatorData;
    if (!data) return;

    const ind = data.indicator;

    if (ind.data_type === 'historical') {
      const recs = (data.historical_records || []).filter((r) =>
        !q || r.location_name.toLowerCase().includes(q) || r.record_title.toLowerCase().includes(q)
      );
      if (!recs.length) {
        tbl.innerHTML = '<tbody><tr><td style="padding:20px;text-align:center;color:var(--text-3);">No historical records found.</td></tr></tbody>';
        return;
      }
      tbl.innerHTML = `
        <thead>
          <tr><th>Location</th><th>Title / Person</th><th>Details</th><th>Start Date</th><th>End Date</th><th>Actions</th></tr>
        </thead>
        <tbody>
          ${recs.map((r) => {
            const attrsTxt = Object.entries(r.attributes || {}).map(([k, v]) => `${k}: ${v}`).join(' · ');
            return `
              <tr>
                <td><strong>${esc(r.location_name)}</strong></td>
                <td>${esc(r.record_title)}</td>
                <td>${esc(attrsTxt || '—')}</td>
                <td style="font-family:var(--font-mono);">${esc(r.start_date || '—')}</td>
                <td style="font-family:var(--font-mono);">${esc(r.end_date || 'Ongoing')}</td>
                <td>
                  <button type="button" class="btn btn-sm btn-ghost" data-edit-hist="${r.id}">Edit</button>
                  <button type="button" class="btn btn-sm btn-danger-outline" data-del-hist="${r.id}">Delete</button>
                </td>
              </tr>`;
          }).join('')}
        </tbody>`;
      return;
    }

    const periods = data.periods || [];
    const rows = (data.rows || []).filter((r) =>
      !q || r.location_name.toLowerCase().includes(q) || (r.parent_state || '').toLowerCase().includes(q)
    );

    if (!rows.length) {
      tbl.innerHTML = '<tbody><tr><td style="padding:20px;text-align:center;color:var(--text-3);">No matching observations.</td></tr></tbody>';
      return;
    }

    const showParent = ind.geo_type !== 'states';
    tbl.innerHTML = `
      <thead>
        <tr>
          <th>Location</th>
          ${showParent ? '<th>Parent State</th>' : ''}
          ${periods.map((p) => `<th>${esc(p)}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        ${rows.map((r) => `
          <tr>
            <td><strong>${esc(r.location_name)}</strong>${r.loc_geo_type === 'national' ? ' <span class="db-geo-badge">National</span>' : ''}</td>
            ${showParent ? `<td>${esc(r.parent_state || '—')}</td>` : ''}
            ${periods.map((p) => {
              const v = r.values[p];
              const disp = v === undefined || v === null || v === '' ? '—' : String(v);
              return `<td><button type="button" class="dv-cell-btn" data-edit-cell="1" data-loc="${esc(r.location_id)}" data-loc-name="${esc(r.location_name)}" data-period="${esc(p)}" data-val="${esc(v == null ? '' : String(v))}">${esc(disp)}</button></td>`;
            }).join('')}
          </tr>`).join('')}
      </tbody>`;
  }

  // ---------- Indicator Metadata Edit Modal ----------
  async function openEditIndicatorModal(indId) {
    let ind = dbState.indicators.find((i) => i.id === Number(indId));
    if (!ind) {
      const res = await apiJson(`/api/indicators/${indId}`);
      ind = res.indicator;
    }
    if (!ind) return;
    dbState.editingIndicatorId = ind.id;

    if (!dbState.categories.length) await loadCategories();

    $('metric-name').value = ind.name || '';
    $('metric-short-name').value = ind.short_name || '';
    $('metric-category').value = ind.category_id ? String(ind.category_id) : '';
    $('metric-subcategory').value = ind.subcategory || '';
    $('metric-unit').value = ind.unit || '';
    $('metric-source').value = ind.default_source || '';
    $('metric-kind').value = kindKeyFromMeta(ind.data_type, ind.display_format, ind.unit);
    $('metric-ranking').value = normDirVal(ind.ranking_preference);
    $('metric-description').value = ind.description || '';

    const weightSel = $('metric-weight');
    weightSel.innerHTML = '<option value="">Simple equal-weight average</option>' +
      dbState.indicators
        .filter((o) => o.geo_type === ind.geo_type && o.id !== ind.id && o.data_type === 'numeric')
        .map((o) => `<option value="${o.id}" ${ind.weight_indicator_id === o.id ? 'selected' : ''}>${esc(o.name)}</option>`)
        .join('');

    $('metric-modal').classList.remove('hidden');
  }

  // ---------- Categories Modal ----------
  async function openCategoriesModal() {
    await loadCategories();
    renderCategoriesList();
    $('categories-modal').classList.remove('hidden');
  }

  function renderCategoriesList() {
    const list = $('categories-list');
    if (!list) return;
    list.innerHTML = dbState.categories.map((c) => `
      <div class="cat-row">
        <div>
          <strong>${esc(c.name)}</strong>
          <span style="font-size:11.5px;color:var(--text-3);margin-left:8px;">${c.indicator_count} indicators</span>
        </div>
        <div style="display:flex;gap:6px;">
          <button type="button" class="btn btn-sm btn-ghost" data-rename-cat="${c.id}" data-cat-name="${esc(c.name)}">Rename</button>
          ${c.name.toLowerCase() !== 'other' ? `<button type="button" class="btn btn-sm btn-danger-outline" data-del-cat="${c.id}" data-cat-name="${esc(c.name)}">Delete</button>` : ''}
        </div>
      </div>`).join('');
  }

  // ---------- Spelling Aliases Manager ----------
  let aliasSearchTimer = null;
  let aliasTargetLocs = [];

  async function refreshAliasTargetLocs() {
    const geo = $('alias-add-geo')?.value || 'districts';
    aliasTargetLocs = await fetchLocationsForGeo(geo, geo === 'constituencies' ? 'all' : '');
  }

  function renderAliasTargetDropdown() {
    const dd = $('alias-target-dropdown');
    const inp = $('alias-target-search');
    if (!dd || !inp) return;
    const q = inp.value.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const matches = aliasTargetLocs
      .filter((l) => {
        if (!tokens.length) return true;
        const hay = `${l.name} ${l.parent_state || ''} ${l.short_code || ''}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 40);

    if (!matches.length) {
      dd.innerHTML = '<div class="wiz-loc-empty">No matching official location.</div>';
    } else {
      dd.innerHTML = matches.map((l) => `
        <button type="button" class="wiz-loc-opt" data-alias-target="${esc(l.id)}" data-alias-label="${esc(formatOfficialLocLabel(l))}">
          <span>${esc(l.name)}</span>
          ${l.parent_state && l.geo_type !== 'states' ? `<span class="wiz-loc-opt-sub">${esc(l.parent_state)}</span>` : ''}
        </button>`).join('');
    }
    dd.classList.remove('hidden');
  }

  async function loadAliases() {
    const geo = $('alias-geo-filter')?.value || '';
    const q = ($('alias-search-input')?.value || '').trim();
    const customOnly = $('alias-custom-only')?.checked ? '1' : '0';
    const params = new URLSearchParams({ limit: '200', custom_only: customOnly });
    if (geo) params.set('geo_type', geo);
    if (q) params.set('q', q);

    const data = await apiJson(`/api/aliases?${params.toString()}`);
    $('alias-custom-count').textContent = String(data.custom_count ?? 0);
    const list = data.aliases || [];
    $('aliases-summary-line').textContent = `Showing ${list.length} of ${data.total ?? list.length} matching rules (${data.custom_count ?? 0} user-confirmed).`;

    if (!list.length) {
      $('aliases-list').innerHTML = '<div class="wiz-loc-empty" style="padding:18px;">No spelling aliases match your current filters.</div>';
      return;
    }

    $('aliases-list').innerHTML = list.map((a) => {
      const parts = String(a.alias_norm || '').split('|');
      const aliasName = parts[0] || '';
      const aliasState = parts[1] || '';
      const officialLbl = `${a.location_name}${a.parent_state && a.geo_type !== 'states' ? ` (${a.parent_state})` : ''}`;
      return `
        <div class="cat-row alias-row">
          <div class="alias-row-main">
            <div class="alias-row-expr">
              <strong class="alias-key">${esc(aliasName)}</strong>
              ${aliasState ? `<span class="alias-pill">${esc(aliasState)}</span>` : ''}
              <span class="alias-arrow">&rarr;</span>
              <span class="alias-official">${esc(officialLbl)}</span>
            </div>
            <div class="alias-row-meta">
              <span class="badge badge-geo">${esc(geoLabel(a.geo_type))}</span>
              <span class="alias-badge ${a.is_user_confirmed ? 'is-custom' : ''}">${a.is_user_confirmed ? 'Custom' : 'Built-in'}</span>
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-danger-outline" data-del-alias="${a.id}" data-alias-expr="${esc(a.alias_norm)}" data-is-builtin="${a.is_user_confirmed ? '0' : '1'}">Delete</button>
        </div>`;
    }).join('');
  }

  async function openAliasesModal() {
    $('alias-add-error')?.classList.add('hidden');
    if ($('alias-add-text')) $('alias-add-text').value = '';
    if ($('alias-target-search')) $('alias-target-search').value = '';
    if ($('alias-target-id')) $('alias-target-id').value = '';
    $('alias-target-dropdown')?.classList.add('hidden');
    $('aliases-modal').classList.remove('hidden');
    try {
      await Promise.all([refreshAliasTargetLocs(), loadAliases()]);
    } catch (err) {
      $('aliases-list').innerHTML = `<div class="wiz-loc-empty" style="color:var(--danger,#ef4444);">${esc(err.message)}</div>`;
    }
  }

  // ---------- 3-Step Upload Wizard ----------
  function openUploadWizard() {
    dbState.wizStep = 1;
    dbState.wizQueue = [];
    dbState.wizQueueIdx = 0;
    dbState.wizPreview = null;
    resetPerFileWizardState();
    $('csv-file').value = '';
    $('csv-file-name').textContent = 'Drop CSV or Excel (.xlsx) files here, or click to browse';
    $('wiz-queue-box').classList.add('hidden');
    $('wiz-file-list').innerHTML = '';
    $('import-status').classList.add('hidden');
    showWizardStep(1);
    $('upload-modal').classList.remove('hidden');
  }

  function resetPerFileWizardState() {
    dbState.wizColumnConfigs = {};
    dbState.wizIndicatorOverrides = {};
    dbState.wizLocationOverrides = {};
    dbState.wizRoleMapping = {};
    dbState.wizIndContext = null;
    dbState.wizConflictMode = 'keep';
    dbState.wizConflictDecisions = {};
    if ($('wiz-indicator-name')) $('wiz-indicator-name').value = '';
    if ($('wiz-short-name')) $('wiz-short-name').value = '';
    if ($('wiz-common-period')) $('wiz-common-period').value = '';
    if ($('wiz-source')) $('wiz-source').value = '';
    if ($('wiz-geo-type')) $('wiz-geo-type').dataset.autoDetected = '';
    if ($('wiz-derive-seat-summary')) $('wiz-derive-seat-summary').checked = true;
  }

  function showWizardStep(step) {
    closeLocPopover();
    closeIndPopover();
    dbState.wizStep = step;
    [1, 2, 3].forEach((n) => {
      $(`upload-step-${n}`).classList.toggle('hidden', n !== step);
      const pill = document.querySelector(`#upload-wizard-steps .wiz-step[data-step="${n}"]`);
      if (pill) {
        pill.classList.toggle('active', n === step);
        pill.classList.toggle('done', n < step);
      }
    });

    $('wiz-back-btn').classList.toggle('hidden', step === 1);
    $('wiz-next-btn').classList.toggle('hidden', step === 3);
    $('wiz-save-btn').classList.toggle('hidden', step !== 3);

    if (step === 1) {
      $('wiz-next-btn').textContent = 'Review File';
      $('wiz-next-btn').disabled = getCheckedQueueItems().length === 0;
    } else if (step === 2) {
      $('wiz-next-btn').textContent = 'Validate & Preview';
      $('wiz-next-btn').disabled = false;
    }
  }

  async function handleWizardFilesSelected(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    $('csv-file-name').textContent = `${files.length} file(s) selected`;

    const entries = [];
    for (const file of files) {
      const fd = new FormData();
      fd.append('file', file);
      const info = await apiJson('/api/import/inspect', { method: 'POST', body: fd });
      entries.push({ file, isExcel: info.is_excel, sheets: info.sheets || ['CSV'] });
    }

    const box = $('wiz-queue-box');
    const listEl = $('wiz-file-list');
    box.classList.remove('hidden');

    listEl.innerHTML = entries.map((ent, fIdx) => `
      <div class="wiz-file-card">
        <div class="wiz-file-title">${esc(ent.file.name)}</div>
        ${ent.isExcel ? `
          <div class="wiz-sheet-chips">
            ${ent.sheets.map((sh, sIdx) => `
              <label class="toggle-chip">
                <input type="checkbox" class="wiz-sheet-cb" data-file-idx="${fIdx}" data-sheet="${esc(sh)}" ${sIdx === 0 ? 'checked' : ''} />
                <span>${esc(sh)}</span>
              </label>`).join('')}
          </div>` : `<input type="hidden" class="wiz-csv-marker" data-file-idx="${fIdx}" />`}
      </div>`).join('');

    dbState._rawSelectedEntries = entries;
    $('wiz-next-btn').disabled = getCheckedQueueItems().length === 0;
  }

  function getCheckedQueueItems() {
    const entries = dbState._rawSelectedEntries || [];
    const items = [];
    entries.forEach((ent, fIdx) => {
      if (ent.isExcel) {
        const checked = document.querySelectorAll(`.wiz-sheet-cb[data-file-idx="${fIdx}"]:checked`);
        checked.forEach((cb) => {
          items.push({ file: ent.file, sheetName: cb.dataset.sheet, label: `${ent.file.name} [${cb.dataset.sheet}]` });
        });
      } else {
        items.push({ file: ent.file, sheetName: '', label: ent.file.name });
      }
    });
    return items;
  }

  function buildWizardOptions(isInitialInspect = false) {
    const opts = {
      sheet_name: dbState.wizQueue[dbState.wizQueueIdx]?.sheetName || '',
      geo_type: isInitialInspect ? 'auto' : $('wiz-geo-type').value,
      category_name: $('wiz-category').value || 'Other',
      common_period: $('wiz-common-period').value.trim(),
      indicator_name: $('wiz-indicator-name').value.trim(),
      short_name: $('wiz-short-name') ? $('wiz-short-name').value.trim() : '',
      source: $('wiz-source').value.trim(),
      conflict_mode: dbState.wizConflictMode,
      conflict_decisions: dbState.wizConflictDecisions,
      column_configs: dbState.wizColumnConfigs,
      indicator_overrides: dbState.wizIndicatorOverrides,
      location_overrides: dbState.wizLocationOverrides,
      remember_aliases: true,
      remember_indicator_mappings: true,
      role_mapping: dbState.wizRoleMapping || {},
      derive_seat_summary: $('wiz-derive-seat-summary') ? $('wiz-derive-seat-summary').checked : true
    };
    return opts;
  }

  async function runPreviewRequest(isInitialInspect = false) {
    const item = dbState.wizQueue[dbState.wizQueueIdx];
    if (!item) return null;
    const fd = new FormData();
    fd.append('file', item.file);
    fd.append('options', JSON.stringify(buildWizardOptions(isInitialInspect)));
    return await apiJson('/api/import/preview', { method: 'POST', body: fd });
  }

  async function enterStep2(isInitialInspect = true) {
    const preview = await runPreviewRequest(isInitialInspect);
    if (!preview) return;
    dbState.wizPreview = preview;

    if (isInitialInspect) {
      $('wiz-geo-type').value = preview.geo_type;
      if (preview.suggested_period && $('wiz-common-period') && !$('wiz-common-period').value.trim()) {
        $('wiz-common-period').value = preview.suggested_period;
      }
      const isSingle = preview.detected_format.startsWith('Format A')
        || preview.detected_format.startsWith('Format G')
        || preview.detected_format.startsWith('Format U — Single Indicator');
      $('wiz-single-ind-row').classList.toggle('hidden', !isSingle);
      if (isSingle && preview.indicators[0]) {
        const firstInd = preview.indicators[0];
        $('wiz-indicator-name').value = firstInd.name.replace(/\s+\((Total|Urban|Rural)\)$/i, '');
        if (firstInd.category_name) {
          $('wiz-category').value = firstInd.category_name;
        }
      }
    }

    $('wiz-detected-format').textContent = preview.detected_format;
    $('wiz-queue-progress').textContent = dbState.wizQueue.length > 1
      ? `Item ${dbState.wizQueueIdx + 1} of ${dbState.wizQueue.length}: ${dbState.wizQueue[dbState.wizQueueIdx].label}`
      : dbState.wizQueue[dbState.wizQueueIdx].label;

    // Multi-Row Seat Candidate Role Mapper
    const seatBox = $('wiz-seat-roles-box');
    if (seatBox) {
      const isMultiSeat = Boolean(preview.is_multi_row_seat);
      seatBox.classList.toggle('hidden', !isMultiSeat);
      if (isMultiSeat) {
        $('wiz-seat-cand-count').textContent = String(preview.seat_candidates_count || 0);
        const SEAT_ROLE_OPTIONS = [
          ['', '-- Ignore / Keep Separate --'],
          ['candidate_name', 'Candidate Name'],
          ['party_name', 'Party Name'],
          ['party_code', 'Party Code / Abbr'],
          ['party_symbol', 'Party Symbol'],
          ['gender', 'Gender'],
          ['social_category', 'Social Category'],
          ['age', 'Age'],
          ['votes', 'Votes Secured'],
          ['vote_share_pct', 'Vote Share %'],
          ['total_valid_votes', 'Total Valid Votes'],
          ['electors', 'Total Electors'],
          ['turnout_pct', 'Voter Turnout %'],
          ['position', 'Position / Rank'],
          ['constituency_type', 'Constituency Type']
        ];
        $('wiz-seat-roles-list').innerHTML = (preview.seat_role_columns || []).map((rc) => `
          <div class="wiz-seat-role-row">
            <div style="min-width:0;">
              <strong style="font-size:12px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(rc.header)}">${esc(rc.header)}</strong>
              <span style="font-size:10.5px;color:var(--text-3);">${esc((rc.samples || []).join(', ') || 'Empty')}</span>
            </div>
            <select data-seat-role="${esc(rc.header)}">
              ${SEAT_ROLE_OPTIONS.map(([val, lbl]) => `<option value="${esc(val)}" ${rc.role === val ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
            </select>
          </div>`).join('');
      }
    }

    // Preview table (first rows)
    const tbl = $('wiz-raw-preview-table');
    tbl.innerHTML = `
      <thead><tr>${preview.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>
        ${preview.preview_rows.map((r) => `<tr>${preview.headers.map((_, i) => `<td>${esc(r[i] || '')}</td>`).join('')}</tr>`).join('')}
      </tbody>`;

    // Column matching & searchable Attach / Rename overrides
    $('wiz-col-count').textContent = String(preview.indicators.length);
    const allInds = await apiJson(`/api/indicators?geo_type=${encodeURIComponent(preview.geo_type)}`);
    const existingList = allInds.items || [];
    const indByKey = {};
    const existingById = {};
    existingList.forEach((e) => { existingById[String(e.id)] = e; });
    let hasNeedsConfirm = false;

    const colHeaderHtml = preview.indicators.length
      ? `<div class="wiz-col-hdr"><span>Column Name</span><span>Short Name (Hover)</span><span>What is this?</span><span>Unit</span><span>Attach / Action</span></div>`
      : '';
    $('wiz-columns-list').innerHTML = colHeaderHtml + preview.indicators.map((ind) => {
      const m = ind.match || {};
      indByKey[ind.key] = ind;
      const ov = dbState.wizIndicatorOverrides[ind.key];
      let effActionVal = 'auto';
      let effNewName = '';
      if (ov) {
        if (ov.action === 'skip') effActionVal = 'skip';
        else if (ov.action === 'new') {
          effActionVal = 'new';
          effNewName = ov.new_name || '';
        } else if (ov.action === 'merge' && ov.target_indicator_id) {
          effActionVal = `merge:${ov.target_indicator_id}`;
        }
      } else if ((m.match_type === 'exact' || m.match_type === 'remembered') && m.indicator_id) {
        effActionVal = `merge:${m.indicator_id}`;
      }

      const needsConfirm = !ov && m.match_type === 'ambiguous';
      if (needsConfirm) hasNeedsConfirm = true;

      let matchBadge = 'New indicator';
      if (effActionVal === 'skip') matchBadge = 'Skipped';
      else if (effActionVal.startsWith('merge:')) {
        const tgt = existingById[effActionVal.split(':')[1]];
        matchBadge = `Attached -> "${tgt ? tgt.name : (m.indicator_name || 'Existing')}"`;
      } else if (needsConfirm) {
        matchBadge = `Similar match found — attach or rename`;
      }

      let btnLabel = 'Create New';
      if (effActionVal === 'skip') btnLabel = 'Skip Column';
      else if (effActionVal.startsWith('merge:')) {
        const tgt = existingById[effActionVal.split(':')[1]];
        btnLabel = `Attach -> ${tgt ? tgt.name : (m.indicator_name || 'Existing')}`;
      } else if (needsConfirm && m.candidates && m.candidates[0]) {
        btnLabel = `Choose (Suggested: ${m.candidates[0].name})`;
      }

      const curCfg = dbState.wizColumnConfigs[ind.key] || {};
      const effDtype = curCfg.data_type || ind.data_type;
      const effFmt = curCfg.display_format || ind.display_format || 'auto';
      const effUnit = curCfg.unit !== undefined ? curCfg.unit : (ind.unit || '');
      const effShort = curCfg.short_name !== undefined ? curCfg.short_name : (ind.short_name || '');
      const kindKey = kindKeyFromMeta(effDtype, effFmt, effUnit);
      const showNewName = effActionVal === 'new' || (effActionVal === 'auto' && !effActionVal.startsWith('merge:'));

      return `
        <div class="wiz-col-row ${needsConfirm ? 'is-needs-confirm' : ''}">
          <div>
            <strong>${esc(ind.name)}</strong>
            <div style="font-size:11px;color:var(--text-3);">${esc(matchBadge)} · ${esc(ind.periods.join(', ') || 'Static')}</div>
          </div>
          <input type="text" placeholder="Short name (optional)" value="${esc(effShort)}" data-col-short="${esc(ind.key)}" />
          <select data-col-kind="${esc(ind.key)}" aria-label="Type and format for ${esc(ind.name)}">
            ${buildKindOptionsHtml(kindKey)}
          </select>
          <input type="text" placeholder="e.g. %, ₹" value="${esc(effUnit)}" data-col-unit="${esc(ind.key)}" />
          <div class="wiz-ind-attach">
            <input type="hidden" data-col-merge="${esc(ind.key)}" value="${esc(effActionVal)}" />
            <button type="button" class="wiz-loc-trigger ${effActionVal.startsWith('merge:') ? 'is-mapped' : ''}" data-ind-trigger="${esc(ind.key)}" aria-expanded="false" title="${esc(btnLabel)}">
              <span class="wiz-loc-trigger-text">${esc(btnLabel)}</span>
              <span class="wiz-loc-caret" aria-hidden="true">&#9662;</span>
            </button>
            <input type="text" class="${showNewName ? '' : 'hidden'}" placeholder="Rename new indicator (optional)" value="${esc(effNewName)}" data-col-new-name="${esc(ind.key)}" />
          </div>
        </div>`;
    }).join('');
    dbState.wizIndContext = { existingList, existingById, indByKey };
    const advEl = $('wiz-advanced-cols');
    if (advEl && hasNeedsConfirm) advEl.open = true;

    // Unmatched locations mapper (searchable dropdown)
    const unmatched = preview.unmatched_locations || [];
    const uBox = $('wiz-unmatched-box');
    $('wiz-unmatched-box').classList.toggle('hidden', unmatched.length === 0);
    renderStateValidationAudit($('wiz-state-audit-step2'), preview, false);
    if (unmatched.length > 0) {
      $('wiz-unmatched-count').textContent = String(unmatched.length);
      const officialLocs = await fetchLocationsForGeo(
        preview.geo_type,
        preview.geo_type === 'constituencies' ? 'all' : ''
      );
      const locById = {};
      officialLocs.forEach((l) => { locById[l.id] = l; });
      const unmatchedByKey = {};
      unmatched.forEach((u) => { unmatchedByKey[u.raw_key] = u; });
      dbState.wizLocContext = { officialLocs, locById, unmatchedByKey };

      $('wiz-unmatched-list').innerHTML = unmatched.map((u, idx) => {
        const curVal = dbState.wizLocationOverrides[u.raw_key] || '';
        const curLabel = curVal === '__SKIP__'
          ? 'Skip this row'
          : (locById[curVal] ? formatOfficialLocLabel(locById[curVal]) : '-- Choose official location --');
        return `
          <div class="wiz-unmatched-row">
            <div>
              <strong>${esc(u.raw_key)}</strong>
              <span style="font-size:11px;color:var(--text-3);margin-left:6px;">(${esc(u.status)})</span>
            </div>
            <div class="wiz-loc-picker">
              <input type="hidden" data-loc-map="${esc(u.raw_key)}" value="${esc(curVal)}" />
              <button type="button" class="wiz-loc-trigger ${curVal ? 'is-mapped' : ''}" data-loc-trigger="${esc(u.raw_key)}" data-loc-idx="${idx}" aria-expanded="false">
                <span class="wiz-loc-trigger-text">${esc(curLabel)}</span>
                <span class="wiz-loc-caret" aria-hidden="true">&#9662;</span>
              </button>
            </div>
          </div>`;
      }).join('');
    } else {
      dbState.wizLocContext = null;
    }

    showWizardStep(2);
  }

  function formatOfficialLocLabel(l) {
    if (!l) return '';
    const preTag = l.short_code === 'pre2008' ? ' [pre-2008]' : '';
    return `${l.name}${l.parent_state && l.geo_type !== 'states' ? ` (${l.parent_state})` : ''}${preTag}`;
  }

  const STATE_CODE_HINT_MAP = {
    ap: 'andhra pradesh', ar: 'arunachal pradesh', as: 'assam', br: 'bihar', cg: 'chhattisgarh',
    ct: 'chhattisgarh', ga: 'goa', gj: 'gujarat', hr: 'haryana', hp: 'himachal pradesh',
    jh: 'jharkhand', ka: 'karnataka', kl: 'kerala', mp: 'madhya pradesh', mh: 'maharashtra',
    mn: 'manipur', ml: 'meghalaya', mz: 'mizoram', nl: 'nagaland', od: 'odisha', or: 'odisha',
    pb: 'punjab', rj: 'rajasthan', sk: 'sikkim', tn: 'tamil nadu', ts: 'telangana', tg: 'telangana',
    tr: 'tripura', up: 'uttar pradesh', uk: 'uttarakhand', ut: 'uttarakhand', wb: 'west bengal',
    an: 'andaman and nicobar islands', ch: 'chandigarh', dl: 'delhi', jk: 'jammu and kashmir',
    la: 'ladakh', ld: 'lakshadweep', py: 'puducherry',
    dn: 'dadra and nagar haveli and daman and diu', dd: 'dadra and nagar haveli and daman and diu',
    dnhdd: 'dadra and nagar haveli and daman and diu'
  };

  function normalizeStateHint(s) {
    let v = String(s || '').trim().toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/\bnct of\b/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    if (!v) return '';
    if (STATE_CODE_HINT_MAP[v]) return STATE_CODE_HINT_MAP[v];
    if (v === 'orissa') return 'odisha';
    if (v === 'uttaranchal') return 'uttarakhand';
    if (v === 'pondicherry') return 'puducherry';
    return v;
  }

  function stateMatchesHint(parentState, stateHintNorm) {
    if (!stateHintNorm || !parentState) return false;
    const pNorm = normalizeStateHint(parentState);
    return pNorm === stateHintNorm || pNorm.includes(stateHintNorm) || stateHintNorm.includes(pNorm);
  }

  let activeLocPopoverState = null;

  function closeLocPopover() {
    const pop = $('wiz-loc-popover');
    if (pop) pop.classList.add('hidden');
    if (activeLocPopoverState && activeLocPopoverState.triggerBtn) {
      activeLocPopoverState.triggerBtn.setAttribute('aria-expanded', 'false');
    }
    activeLocPopoverState = null;
  }

  function renderLocPopoverOptions() {
    const pop = $('wiz-loc-popover');
    const listEl = $('wiz-loc-options');
    const searchEl = $('wiz-loc-search-input');
    if (!pop || !listEl || !activeLocPopoverState || !dbState.wizLocContext) return;

    const { rawKey, curVal } = activeLocPopoverState;
    const { officialLocs, unmatchedByKey } = dbState.wizLocContext;
    const u = unmatchedByKey[rawKey] || {};
    const stateHintNorm = normalizeStateHint(u.state_text);
    const q = (searchEl ? searchEl.value : '').trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    const items = [];
    if (!tokens.length) {
      items.push({ value: '', label: '-- Choose official location (Clear) --', sub: '', tag: '' });
      items.push({ value: '__SKIP__', label: 'Skip this row', sub: 'Ignore during import', tag: '' });
    } else if ('skip this row'.includes(q) || 'ignore'.includes(q)) {
      items.push({ value: '__SKIP__', label: 'Skip this row', sub: 'Ignore during import', tag: '' });
    }

    const candIds = new Set();
    (u.candidates || []).forEach((c) => {
      candIds.add(c.id);
      const lbl = c.label || c.name || c.id;
      const hay = `${lbl} ${c.id}`.toLowerCase();
      if (!tokens.length || tokens.every((t) => hay.includes(t))) {
        items.push({ value: c.id, label: lbl, sub: '', tag: 'Suggested' });
      }
    });

    const sameStateMatches = [];
    const otherMatches = [];
    const MAX_RENDER = 60;
    const targetEra = u.alias_geo === 'constituencies_pre2008' ? 'pre2008' : (u.alias_geo === 'constituencies' ? 'post2008' : '');
    for (const l of officialLocs) {
      if (candIds.has(l.id)) continue;
      if (targetEra === 'pre2008' && l.short_code !== 'pre2008') continue;
      if (targetEra === 'post2008' && l.short_code === 'pre2008') continue;
      const hay = `${l.name} ${l.parent_state || ''} ${l.official_code || ''} ${l.short_code || ''}`.toLowerCase();
      if (!tokens.length || tokens.every((t) => hay.includes(t))) {
        const isSameState = stateHintNorm && l.geo_type !== 'states' && stateMatchesHint(l.parent_state, stateHintNorm);
        const entry = {
          value: l.id,
          label: l.name,
          sub: l.geo_type !== 'states' ? (l.parent_state || '') : (l.short_code || ''),
          tag: isSameState ? 'Same state' : ''
        };
        if (isSameState) sameStateMatches.push(entry);
        else otherMatches.push(entry);
      }
    }

    const orderedLocs = sameStateMatches.concat(otherMatches);
    const matchedLocs = orderedLocs.length;
    for (let i = 0; i < orderedLocs.length && items.length < MAX_RENDER + 8; i++) {
      items.push(orderedLocs[i]);
    }

    activeLocPopoverState.items = items;
    if (activeLocPopoverState.kbdIdx >= items.length) {
      activeLocPopoverState.kbdIdx = items.length ? 0 : -1;
    }

    if (!items.length) {
      listEl.innerHTML = '<div class="wiz-loc-empty">No matching location found. Try another spelling.</div>';
      return;
    }

    let html = items.map((it, i) => `
      <button type="button" class="wiz-loc-opt ${it.value === curVal ? 'is-selected' : ''} ${i === activeLocPopoverState.kbdIdx ? 'is-kbd' : ''}" data-loc-opt-idx="${i}" role="option">
        <span>${esc(it.label)}</span>
        ${it.tag ? `<span class="wiz-loc-opt-tag">${esc(it.tag)}</span>` : (it.sub ? `<span class="wiz-loc-opt-sub">${esc(it.sub)}</span>` : '')}
      </button>`).join('');

    if (matchedLocs > MAX_RENDER) {
      html += `<div class="wiz-loc-empty" style="padding:6px 8px;font-size:11px;">Showing first ${MAX_RENDER} of ${matchedLocs} — type to filter</div>`;
    }
    listEl.innerHTML = html;
  }

  function applyLocPopoverSelection(item) {
    if (!item || !activeLocPopoverState) return;
    const { rawKey, triggerBtn, hiddenInput } = activeLocPopoverState;
    if (item.value) {
      dbState.wizLocationOverrides[rawKey] = item.value;
    } else {
      delete dbState.wizLocationOverrides[rawKey];
    }
    if (hiddenInput) hiddenInput.value = item.value;
    if (triggerBtn) {
      const textEl = triggerBtn.querySelector('.wiz-loc-trigger-text');
      let display = '-- Choose official location --';
      if (item.value === '__SKIP__') display = 'Skip this row';
      else if (item.value && dbState.wizLocContext?.locById[item.value]) {
        display = formatOfficialLocLabel(dbState.wizLocContext.locById[item.value]);
      } else if (item.value) {
        display = item.label;
      }
      if (textEl) textEl.textContent = display;
      triggerBtn.classList.toggle('is-mapped', Boolean(item.value));
    }
    closeLocPopover();
  }

  function ensureLocPopover() {
    let pop = $('wiz-loc-popover');
    if (pop) return pop;
    pop = document.createElement('div');
    pop.id = 'wiz-loc-popover';
    pop.className = 'wiz-loc-popover hidden';
    pop.innerHTML = `
      <div class="wiz-loc-search-wrap">
        <input type="search" id="wiz-loc-search-input" class="wiz-loc-search-input" placeholder="Type district, state, or code..." autocomplete="off" />
      </div>
      <div class="wiz-loc-options" id="wiz-loc-options" role="listbox"></div>`;
    document.body.appendChild(pop);

    const searchEl = $('wiz-loc-search-input');
    searchEl.addEventListener('input', () => {
      if (!activeLocPopoverState) return;
      activeLocPopoverState.kbdIdx = 0;
      renderLocPopoverOptions();
    });
    searchEl.addEventListener('keydown', (e) => {
      if (!activeLocPopoverState) return;
      const items = activeLocPopoverState.items || [];
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (items.length) {
          activeLocPopoverState.kbdIdx = Math.min(items.length - 1, activeLocPopoverState.kbdIdx + 1);
          renderLocPopoverOptions();
          const activeBtn = $('wiz-loc-options')?.querySelector('.is-kbd');
          if (activeBtn) activeBtn.scrollIntoView({ block: 'nearest' });
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (items.length) {
          activeLocPopoverState.kbdIdx = Math.max(0, activeLocPopoverState.kbdIdx - 1);
          renderLocPopoverOptions();
          const activeBtn = $('wiz-loc-options')?.querySelector('.is-kbd');
          if (activeBtn) activeBtn.scrollIntoView({ block: 'nearest' });
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const idx = activeLocPopoverState.kbdIdx >= 0 ? activeLocPopoverState.kbdIdx : 0;
        if (items[idx]) applyLocPopoverSelection(items[idx]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeLocPopover();
      }
    });

    $('wiz-loc-options').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-loc-opt-idx]');
      if (!btn || !activeLocPopoverState) return;
      const item = (activeLocPopoverState.items || [])[Number(btn.dataset.locOptIdx)];
      applyLocPopoverSelection(item);
    });

    return pop;
  }

  function openLocPopover(triggerBtn) {
    const rawKey = triggerBtn.dataset.locTrigger;
    if (!rawKey) return;
    if (activeLocPopoverState && activeLocPopoverState.triggerBtn === triggerBtn) {
      closeLocPopover();
      return;
    }
    closeLocPopover();

    const pop = ensureLocPopover();
    const pickerWrap = triggerBtn.closest('.wiz-loc-picker');
    const hiddenInput = pickerWrap ? pickerWrap.querySelector('input[data-loc-map]') : null;
    const curVal = hiddenInput ? hiddenInput.value : (dbState.wizLocationOverrides[rawKey] || '');

    activeLocPopoverState = {
      rawKey,
      triggerBtn,
      hiddenInput,
      curVal,
      kbdIdx: -1,
      items: []
    };
    triggerBtn.setAttribute('aria-expanded', 'true');

    const searchEl = $('wiz-loc-search-input');
    if (searchEl) searchEl.value = '';
    renderLocPopoverOptions();

    pop.classList.remove('hidden');
    const rect = triggerBtn.getBoundingClientRect();
    const popW = Math.max(290, rect.width);
    pop.style.width = `${Math.min(340, popW)}px`;
    const popH = Math.min(270, pop.offsetHeight || 260);
    const left = Math.max(12, Math.min(window.innerWidth - pop.offsetWidth - 12, rect.right - pop.offsetWidth));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top = spaceBelow >= popH || spaceBelow >= rect.top
      ? Math.min(window.innerHeight - popH - 12, rect.bottom + 4)
      : Math.max(12, rect.top - popH - 4);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;

    setTimeout(() => searchEl && searchEl.focus(), 10);
  }

  let activeIndPopoverState = null;

  function closeIndPopover() {
    const pop = $('wiz-ind-popover');
    if (pop) pop.classList.add('hidden');
    if (activeIndPopoverState && activeIndPopoverState.triggerBtn) {
      activeIndPopoverState.triggerBtn.setAttribute('aria-expanded', 'false');
    }
    activeIndPopoverState = null;
  }

  function renderStateValidationAudit(el, preview, isStep3) {
    if (!el) return;
    const sv = (preview && preview.geo_type === 'states') ? preview.state_validation : null;
    if (!sv) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }

    const missing = sv.missing_states || [];
    const blank = sv.blank_states || [];
    const dups = sv.duplicate_states || [];
    const perPeriodMiss = sv.per_period_missing || [];
    const unmatched = sv.unmatched_states || [];
    const total = sv.total_official || 36;
    const matched = sv.matched_count || 0;
    const clean = !missing.length && !blank.length && !dups.length && !unmatched.length && !perPeriodMiss.length;

    el.classList.remove('hidden');
    el.classList.toggle('is-clean', clean);
    el.classList.toggle('is-warn', !clean);

    const badgeTxt = clean
      ? `All ${total} States & UTs present · No duplicates or confusion`
      : `${matched}/${total} official States & UTs matched`;

    let bodyHtml = '';
    if (missing.length) {
      bodyHtml += `
        <div class="wiz-sa-sec">
          <div class="wiz-sa-sec-title">Missing States / UTs (${missing.length})</div>
          <div class="wiz-sa-pills">${missing.map((s) => `<span class="wiz-sa-pill is-missing">${esc(s)}</span>`).join('')}</div>
        </div>`;
    }
    if (perPeriodMiss.length) {
      bodyHtml += `
        <div class="wiz-sa-sec">
          <div class="wiz-sa-sec-title">Missing in Specific Years / Periods</div>
          <div class="wiz-sa-list">${perPeriodMiss.map((pm) => `
            <div class="wiz-sa-row"><strong>${esc(pm.period)}:</strong> missing ${pm.missing_count} (${esc(pm.missing_states.slice(0, 8).join(', '))}${pm.missing_states.length > 8 ? '…' : ''})</div>`).join('')}
          </div>
        </div>`;
    }
    if (blank.length) {
      bodyHtml += `
        <div class="wiz-sa-sec">
          <div class="wiz-sa-sec-title">Present in File with Blank Values (${blank.length})</div>
          <div class="wiz-sa-pills">${blank.map((s) => `<span class="wiz-sa-pill is-warn">${esc(s)}</span>`).join('')}</div>
        </div>`;
    }
    if (dups.length) {
      bodyHtml += `
        <div class="wiz-sa-sec">
          <div class="wiz-sa-sec-title">Duplicate State Rows in Upload (${dups.length})</div>
          <div class="wiz-sa-list">${dups.slice(0, 12).map((d) => `
            <div class="wiz-sa-row"><strong>${esc(d.state_name)}</strong> (${esc(d.period)} · ${esc(d.indicator)}): appears ${d.count}× via ${esc(d.raw_names.join(', '))} <span style="color:var(--text-3);">[${esc(d.values.join(', '))}]</span></div>`).join('')}
          </div>
        </div>`;
    }
    if (unmatched.length) {
      bodyHtml += `
        <div class="wiz-sa-sec">
          <div class="wiz-sa-sec-title">Unmatched / Confused Names (${unmatched.length})</div>
          <div class="wiz-sa-list">${unmatched.slice(0, 12).map((u) => `
            <div class="wiz-sa-row"><strong>${esc(u.raw_key)}</strong> (${esc(u.status)})${u.suggestion ? ` → Suggested: <strong>${esc(u.suggestion)}</strong>` : ''}</div>`).join('')}
          </div>
          ${isStep3 ? '<div class="wiz-sa-tip">Click Back to Step 2 to map confused names above before saving.</div>' : '<div class="wiz-sa-tip">Map or skip confused names in Unmatched Locations below before finalizing.</div>'}
        </div>`;
    }

    el.innerHTML = `
      <div class="wiz-sa-hdr">
        <span class="wiz-sa-title">State Map Coverage &amp; Verification</span>
        <span class="wiz-sa-badge ${clean ? 'is-ok' : 'is-alert'}">${esc(badgeTxt)}</span>
      </div>
      ${bodyHtml}`;
  }

  function renderIndPopoverOptions() {
    const listEl = $('wiz-ind-options');
    const searchEl = $('wiz-ind-search-input');
    if (!listEl || !activeIndPopoverState || !dbState.wizIndContext) return;

    const { colKey, curVal } = activeIndPopoverState;
    const { existingList, indByKey } = dbState.wizIndContext;
    const ind = indByKey[colKey] || {};
    const cands = (ind.match && ind.match.candidates) || [];
    const q = (searchEl ? searchEl.value : '').trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    const items = [];
    if (!tokens.length || 'create new'.includes(q)) {
      items.push({ value: 'new', label: 'Create as New Indicator', sub: 'Optionally rename below', tag: '' });
    }
    if (!tokens.length || 'skip ignore'.includes(q)) {
      items.push({ value: 'skip', label: 'Skip Column', sub: 'Do not import', tag: '' });
    }

    const candIds = new Set();
    cands.forEach((c) => {
      candIds.add(String(c.id));
      const hay = `${c.name} ${c.category || ''}`.toLowerCase();
      if (!tokens.length || tokens.every((t) => hay.includes(t))) {
        items.push({ value: `merge:${c.id}`, label: `Attach -> ${c.name}`, sub: c.category || '', tag: 'Suggested' });
      }
    });

    existingList.forEach((e) => {
      if (candIds.has(String(e.id))) return;
      const hay = `${e.name} ${e.category_name || ''} ${e.data_type || ''}`.toLowerCase();
      if (!tokens.length || tokens.every((t) => hay.includes(t))) {
        items.push({
          value: `merge:${e.id}`,
          label: `Attach -> ${e.name}`,
          sub: `${e.category_name || 'Other'} · ${e.data_type}`,
          tag: ''
        });
      }
    });

    activeIndPopoverState.items = items;
    if (!items.length) {
      listEl.innerHTML = '<div class="wiz-loc-empty">No matching indicator found.</div>';
      return;
    }
    listEl.innerHTML = items.map((it, i) => `
      <button type="button" class="wiz-loc-opt ${it.value === curVal ? 'is-selected' : ''}" data-ind-opt-idx="${i}" role="option">
        <span>${esc(it.label)}</span>
        ${it.tag ? `<span class="wiz-loc-opt-tag">${esc(it.tag)}</span>` : (it.sub ? `<span class="wiz-loc-opt-sub">${esc(it.sub)}</span>` : '')}
      </button>`).join('');
  }

  function applyIndPopoverSelection(item) {
    if (!item || !activeIndPopoverState) return;
    const { colKey, triggerBtn, hiddenInput, newNameInput } = activeIndPopoverState;
    if (hiddenInput) hiddenInput.value = item.value;
    if (item.value === 'skip') dbState.wizIndicatorOverrides[colKey] = { action: 'skip' };
    else if (item.value === 'new') {
      const customNm = newNameInput ? newNameInput.value.trim() : '';
      dbState.wizIndicatorOverrides[colKey] = { action: 'new', new_name: customNm || colKey };
    } else if (item.value.startsWith('merge:')) {
      dbState.wizIndicatorOverrides[colKey] = { action: 'merge', target_indicator_id: item.value.split(':')[1] };
    }
    if (newNameInput) {
      newNameInput.classList.toggle('hidden', item.value !== 'new');
      if (item.value === 'new') setTimeout(() => newNameInput.focus(), 20);
    }
    if (triggerBtn) {
      const textEl = triggerBtn.querySelector('.wiz-loc-trigger-text');
      if (textEl) textEl.textContent = item.value === 'new' ? 'Create New' : item.label;
      triggerBtn.classList.toggle('is-mapped', item.value.startsWith('merge:'));
    }
    closeIndPopover();
  }

  function ensureIndPopover() {
    let pop = $('wiz-ind-popover');
    if (pop) return pop;
    pop = document.createElement('div');
    pop.id = 'wiz-ind-popover';
    pop.className = 'wiz-loc-popover hidden';
    pop.innerHTML = `
      <div class="wiz-loc-search-wrap">
        <input type="search" id="wiz-ind-search-input" class="wiz-loc-search-input" placeholder="Search indicator to attach..." autocomplete="off" />
      </div>
      <div class="wiz-loc-options" id="wiz-ind-options" role="listbox"></div>`;
    document.body.appendChild(pop);

    $('wiz-ind-search-input').addEventListener('input', () => renderIndPopoverOptions());
    $('wiz-ind-search-input').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); closeIndPopover(); }
    });
    $('wiz-ind-options').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ind-opt-idx]');
      if (!btn || !activeIndPopoverState) return;
      const it = (activeIndPopoverState.items || [])[Number(btn.dataset.indOptIdx)];
      applyIndPopoverSelection(it);
    });
    return pop;
  }

  function openIndPopover(triggerBtn) {
    const colKey = triggerBtn.dataset.indTrigger;
    if (!colKey) return;
    if (activeIndPopoverState && activeIndPopoverState.triggerBtn === triggerBtn) {
      closeIndPopover();
      return;
    }
    closeLocPopover();
    closeIndPopover();

    const pop = ensureIndPopover();
    const wrap = triggerBtn.closest('.wiz-ind-attach');
    const hiddenInput = wrap ? wrap.querySelector('input[data-col-merge]') : null;
    const newNameInput = wrap ? wrap.querySelector('input[data-col-new-name]') : null;
    const curVal = hiddenInput ? hiddenInput.value : 'auto';
    activeIndPopoverState = { colKey, triggerBtn, hiddenInput, newNameInput, curVal, items: [] };
    triggerBtn.setAttribute('aria-expanded', 'true');

    const searchEl = $('wiz-ind-search-input');
    if (searchEl) searchEl.value = '';
    renderIndPopoverOptions();

    pop.classList.remove('hidden');
    const rect = triggerBtn.getBoundingClientRect();
    pop.style.width = `${Math.min(340, Math.max(270, rect.width))}px`;
    const popH = Math.min(260, pop.offsetHeight || 250);
    const left = Math.max(12, Math.min(window.innerWidth - pop.offsetWidth - 12, rect.right - pop.offsetWidth));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top = spaceBelow >= popH || spaceBelow >= rect.top
      ? Math.min(window.innerHeight - popH - 12, rect.bottom + 4)
      : Math.max(12, rect.top - popH - 4);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    setTimeout(() => searchEl && searchEl.focus(), 10);
  }

  async function enterStep3() {
    // Harvest Step 2 controls
    document.querySelectorAll('[data-col-kind]').forEach((el) => {
      const k = el.dataset.colKind;
      const parsed = parseKindKey(el.value);
      dbState.wizColumnConfigs[k] = dbState.wizColumnConfigs[k] || {};
      dbState.wizColumnConfigs[k].data_type = parsed.data_type;
      dbState.wizColumnConfigs[k].display_format = parsed.display_format;
    });
    document.querySelectorAll('[data-col-short]').forEach((el) => {
      const k = el.dataset.colShort;
      dbState.wizColumnConfigs[k] = dbState.wizColumnConfigs[k] || {};
      dbState.wizColumnConfigs[k].short_name = el.value.trim();
    });
    document.querySelectorAll('[data-col-unit]').forEach((el) => {
      const k = el.dataset.colUnit;
      dbState.wizColumnConfigs[k] = dbState.wizColumnConfigs[k] || {};
      dbState.wizColumnConfigs[k].unit = el.value.trim();
    });
    document.querySelectorAll('[data-col-merge]').forEach((el) => {
      const k = el.dataset.colMerge;
      const wrap = el.closest('.wiz-ind-attach');
      const newNameEl = wrap ? wrap.querySelector('[data-col-new-name]') : null;
      const customNm = newNameEl ? newNameEl.value.trim() : '';
      if (el.value === 'skip') dbState.wizIndicatorOverrides[k] = { action: 'skip' };
      else if (el.value === 'new' || (el.value === 'auto' && customNm && customNm !== k)) {
        dbState.wizIndicatorOverrides[k] = { action: 'new', new_name: customNm || k };
      } else if (el.value.startsWith('merge:')) {
        dbState.wizIndicatorOverrides[k] = { action: 'merge', target_indicator_id: el.value.split(':')[1] };
      } else {
        delete dbState.wizIndicatorOverrides[k];
      }
    });
    document.querySelectorAll('[data-seat-role]').forEach((el) => {
      dbState.wizRoleMapping[el.dataset.seatRole] = el.value || '__IGNORE__';
    });
    document.querySelectorAll('[data-loc-map]').forEach((el) => {
      const rk = el.dataset.locMap;
      if (el.value) dbState.wizLocationOverrides[rk] = el.value;
    });

    const preview = await runPreviewRequest(false);
    if (!preview) return;
    dbState.wizPreview = preview;

    const sum = preview.summary;
    $('wiz-validation-summary').innerHTML = `
      <div class="wiz-val-card"><div class="wiz-val-num">${esc(sum.locations_matched)}</div><div class="wiz-val-lbl">Locations matched</div></div>
      <div class="wiz-val-card"><div class="wiz-val-num">${sum.new_indicators} / ${sum.existing_indicators}</div><div class="wiz-val-lbl">New / Existing indicators</div></div>
      <div class="wiz-val-card"><div class="wiz-val-num">${sum.new_observations + sum.historical_new}</div><div class="wiz-val-lbl">New observations / records</div></div>
      <div class="wiz-val-card"><div class="wiz-val-num">${sum.duplicate_observations + sum.historical_duplicate}</div><div class="wiz-val-lbl">Identical skipped</div></div>
      <div class="wiz-val-card"><div class="wiz-val-num">${sum.missing_values}</div><div class="wiz-val-lbl">Missing values</div></div>
      <div class="wiz-val-card"><div class="wiz-val-num">${sum.unmatched_count}</div><div class="wiz-val-lbl">Unmatched locations</div></div>`;

    const warnBox = $('wiz-warnings-box');
    if (preview.warnings && preview.warnings.length) {
      warnBox.classList.remove('hidden');
      warnBox.innerHTML = preview.warnings.slice(0, 6).map(esc).join('<br>');
    } else {
      warnBox.classList.add('hidden');
    }

    renderStateValidationAudit($('wiz-state-audit-step3'), preview, true);

    const conflicts = preview.conflicts || [];
    const cBox = $('wiz-conflicts-box');
    cBox.classList.toggle('hidden', conflicts.length === 0);
    if (conflicts.length > 0) {
      $('wiz-conflicts-count').textContent = String(conflicts.length);
      $('wiz-conflict-tbody').innerHTML = conflicts.map((c) => `
        <tr>
          <td>${esc(c.location_name)}</td>
          <td>${esc(c.indicator_name)}</td>
          <td>${esc(c.period_label)}</td>
          <td style="font-family:var(--font-mono);">${esc(c.existing_value)}</td>
          <td style="font-family:var(--font-mono);color:var(--accent-text);">${esc(c.incoming_value)}</td>
          <td>
            <select data-conflict-key="${esc(c.key)}">
              <option value="keep">Keep existing</option>
              <option value="update">Update</option>
            </select>
          </td>
        </tr>`).join('');
    }

    $('import-status').classList.add('hidden');
    $('wiz-save-btn').disabled = false;
    showWizardStep(3);
  }

  async function commitWizardStep() {
    const item = dbState.wizQueue[dbState.wizQueueIdx];
    if (!item) return;

    const checkedMode = document.querySelector('input[name="conflict-mode"]:checked');
    dbState.wizConflictMode = checkedMode ? checkedMode.value : 'keep';
    dbState.wizConflictDecisions = {};
    document.querySelectorAll('[data-conflict-key]').forEach((el) => {
      dbState.wizConflictDecisions[el.dataset.conflictKey] = el.value;
    });

    $('wiz-save-btn').disabled = true;
    try {
      const fd = new FormData();
      fd.append('file', item.file);
      fd.append('options', JSON.stringify(buildWizardOptions(false)));
      const res = await apiJson('/api/import/commit', { method: 'POST', body: fd });
      const cs = res.commit_stats || {};

      const statusEl = $('import-status');
      statusEl.classList.remove('hidden', 'is-error');
      statusEl.innerHTML = `Saved <strong>${esc(item.label)}</strong>: ${cs.observations_added || 0} observations added, ${cs.observations_updated || 0} updated, ${cs.observations_skipped || 0} skipped, ${cs.historical_added || 0} historical records added.`;

      await refresh();
      callbacks.onDataChanged();

      if (dbState.wizQueueIdx + 1 < dbState.wizQueue.length) {
        dbState.wizQueueIdx++;
        resetPerFileWizardState();
        await enterStep2(true);
      } else {
        setTimeout(() => {
          $('upload-modal').classList.add('hidden');
        }, 900);
      }
    } catch (err) {
      const statusEl = $('import-status');
      statusEl.classList.remove('hidden');
      statusEl.classList.add('is-error');
      statusEl.textContent = err.message || 'Save failed.';
      $('wiz-save-btn').disabled = false;
    }
  }

  // ---------- LocalStorage Migration ----------
  function scanCurrentOriginLocalStorage() {
    const found = [];
    for (const key of LEGACY_KEYS) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          parsed.forEach((ds) => found.push(Object.assign({ _sourceKey: key }, ds)));
        }
      } catch {
        // ignore invalid json
      }
    }
    return found;
  }

  function detectLegacyLocalStorage() {
    const datasets = scanCurrentOriginLocalStorage();
    dbState.legacyDatasets = datasets;
    const banner = $('db-migration-banner');
    if (!banner) return;
    const alreadyDone = localStorage.getItem(MIGRATION_FLAG_KEY) === 'done';
    if (datasets.length > 0 && !alreadyDone) {
      banner.classList.remove('hidden');
      $('db-migration-banner-sub').textContent = `Found ${datasets.length} legacy dataset(s) in browser storage ready to import into SQLite.`;
    } else {
      banner.classList.add('hidden');
    }
  }

  function renderMigrationModalState() {
    const dsList = dbState.legacyDatasets;
    const sumBox = $('mig-detected-summary');
    const optsBox = $('mig-options-box');
    $('mig-result-status').classList.add('hidden');

    if (!dsList.length) {
      sumBox.innerHTML = '<strong>No legacy datasets detected on this origin (port 8766)</strong>If your data is saved on the older port <code>8765</code>, use the JSON import option below.';
      optsBox.classList.add('hidden');
      return;
    }

    const yearOnly = dsList.filter((d) => /^\(?(?:19|20)\d{2}\)?$/.test(String(d.name || '').trim()));
    sumBox.innerHTML = `
      <strong>Detected ${dsList.length} dataset(s) in browser storage</strong>
      <div style="font-size:12px;margin-top:4px;color:var(--text-2);">
        ${yearOnly.length ? `Identified ${yearOnly.length} year-named dataset(s): ${esc(yearOnly.map((y) => y.name).join(', '))}.` : 'Datasets ready for SQLite import.'}
      </div>`;
    optsBox.classList.remove('hidden');
  }

  // ---------- Event Wiring ----------
  function wireEvents() {
    $('open-upload-wizard').addEventListener('click', openUploadWizard);
    $('open-categories-modal').addEventListener('click', openCategoriesModal);
    $('open-aliases-modal').addEventListener('click', openAliasesModal);

    // Mode Switch (Uploaded Files vs Indicators) + Search & Filters
    if ($('db-mode-toggle')) {
      $('db-mode-toggle').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-db-mode]');
        if (!btn) return;
        const nextMode = btn.dataset.dbMode;
        if (!nextMode || nextMode === dbState.viewMode) return;
        dbState.viewMode = nextMode;
        dbState.page = 1;
        dbState.selectedIds.clear();
        dbState.selectedFileIds.clear();
        syncDbChromeForMode();
        loadCurrentDbTab();
      });
    }
    $('db-search').addEventListener('input', () => { dbState.page = 1; loadCurrentDbTab(); });
    $('db-filter-category').addEventListener('change', () => { dbState.page = 1; loadIndicators(); });
    $('db-filter-geo').addEventListener('change', () => { dbState.page = 1; loadCurrentDbTab(); });
    $('db-filter-type').addEventListener('change', () => { dbState.page = 1; loadIndicators(); });
    if ($('db-filter-direction')) {
      $('db-filter-direction').addEventListener('change', () => { dbState.page = 1; loadCurrentDbTab(); });
    }
    if ($('db-add-direction-btn')) {
      $('db-add-direction-btn').addEventListener('click', () => {
        const bar = $('db-dir-add-bar');
        if (!bar) return;
        bar.classList.toggle('hidden');
        if (!bar.classList.contains('hidden') && $('db-new-rule-name')) $('db-new-rule-name').focus();
      });
    }
    if ($('db-cancel-new-rule-btn')) {
      $('db-cancel-new-rule-btn').addEventListener('click', () => {
        if ($('db-dir-add-bar')) $('db-dir-add-bar').classList.add('hidden');
      });
    }
    if ($('db-save-new-rule-btn')) {
      $('db-save-new-rule-btn').addEventListener('click', async () => {
        const name = ($('db-new-rule-name') && $('db-new-rule-name').value.trim()) || '';
        const direction = ($('db-new-rule-dir') && $('db-new-rule-dir').value) || 'neutral';
        if (!name) return;
        try {
          await apiJson('/api/direction-rules', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, direction })
          });
          if ($('db-new-rule-name')) $('db-new-rule-name').value = '';
          if ($('db-dir-add-bar')) $('db-dir-add-bar').classList.add('hidden');
          await loadDirectionRules();
          callbacks.onDataChanged();
        } catch (err) {
          window.alert(err.message);
        }
      });
    }
    $('db-sort').addEventListener('change', () => { dbState.page = 1; loadCurrentDbTab(); });

    $('db-prev-page').addEventListener('click', () => {
      if (dbState.page > 1) { dbState.page--; renderCurrentTable(); }
    });
    $('db-next-page').addEventListener('click', () => {
      dbState.page++; renderCurrentTable();
    });

    // Multi-Select & Bulk Delete (delegated on #db-main-table so rebuilt headers stay wired!)
    $('db-main-table').addEventListener('change', (e) => {
      if (e.target && e.target.id === 'db-select-page-cb') {
        const isFiles = dbState.viewMode === 'files';
        const items = isFiles ? dbState.files : dbState.indicators;
        const selSet = isFiles ? dbState.selectedFileIds : dbState.selectedIds;
        const start = (dbState.page - 1) * dbState.pageSize;
        const pageItems = items.slice(start, start + dbState.pageSize);
        pageItems.forEach((it) => {
          if (e.target.checked) selSet.add(it.id);
          else selSet.delete(it.id);
        });
        renderCurrentTable();
      }
    });

    $('db-select-all-matching-btn').addEventListener('click', () => {
      const isFiles = dbState.viewMode === 'files';
      const items = isFiles ? dbState.files : dbState.indicators;
      const selSet = isFiles ? dbState.selectedFileIds : dbState.selectedIds;
      items.forEach((it) => selSet.add(it.id));
      renderCurrentTable();
    });

    $('db-clear-selection-btn').addEventListener('click', () => {
      dbState.selectedIds.clear();
      dbState.selectedFileIds.clear();
      renderCurrentTable();
    });

    $('db-bulk-period-btn').addEventListener('click', async () => {
      const ids = Array.from(dbState.selectedIds);
      if (!ids.length) return;
      const fromPeriod = window.prompt('Existing period to rename (leave Static to tag undated rows):', 'Static');
      if (fromPeriod === null) return;
      const toPeriod = window.prompt(`Enter new Year / Period label for ${ids.length} indicator(s) (e.g. 2024):`, '2024');
      if (!toPeriod || !toPeriod.trim()) return;
      try {
        const res = await apiJson('/api/indicators/bulk-period', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids, from_period: fromPeriod.trim() || 'Static', to_period: toPeriod.trim() })
        });
        dbState.selectedIds.clear();
        await refresh();
        callbacks.onDataChanged();
        window.alert(`Updated ${res.updated_rows || 0} row(s) to "${res.to_period}".`);
      } catch (err) {
        window.alert(err.message);
      }
    });

    $('db-bulk-delete-btn').addEventListener('click', async () => {
      if (dbState.viewMode === 'files') {
        const ids = Array.from(dbState.selectedFileIds);
        if (!ids.length) return;
        if (!window.confirm(`Delete ${ids.length} selected uploaded file(s) and all data imported from them? Other files' data will remain untouched.`)) return;
        const btn = $('db-bulk-delete-btn');
        const prevText = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Deleting...';
        try {
          await apiJson('/api/imports/bulk-delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids })
          });
          dbState.selectedFileIds.clear();
          await refresh();
          callbacks.onDataChanged();
        } catch (err) {
          window.alert(err.message);
        } finally {
          btn.textContent = prevText;
          syncBulkSelectionUI();
        }
        return;
      }

      const ids = Array.from(dbState.selectedIds);
      if (!ids.length) return;
      if (!window.confirm(`Delete ${ids.length} selected indicator(s) and all their stored observations permanently?`)) return;
      const btn = $('db-bulk-delete-btn');
      const prevText = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Deleting...';
      try {
        await bulkDeleteIndicatorsByIds(ids);
        dbState.selectedIds.clear();
        await refresh();
        callbacks.onDataChanged();
      } catch (err) {
        window.alert(err.message);
      } finally {
        btn.textContent = prevText;
        syncBulkSelectionUI();
      }
    });

    $('db-delete-all-btn').addEventListener('click', async () => {
      const sumText = $('db-sum-indicators') ? $('db-sum-indicators').textContent : String(dbState.indicators.length);
      if (!window.confirm(`Delete ALL ${sumText} indicator(s), all observations, and import history permanently?`)) return;
      const btn = $('db-delete-all-btn');
      btn.disabled = true;
      try {
        await deleteAllIndicatorsRequest();
        dbState.selectedIds.clear();
        dbState.selectedFileIds.clear();
        await refresh();
        callbacks.onDataChanged();
      } catch (err) {
        window.alert(err.message);
      } finally {
        await loadSummary();
      }
    });

    $('db-indicators-tbody').addEventListener('change', async (e) => {
      const ruleDirSel = e.target.closest('[data-rule-dir-id]');
      if (ruleDirSel) {
        const rid = Number(ruleDirSel.dataset.ruleDirId);
        const nextDir = ruleDirSel.value;
        try {
          await apiJson(`/api/direction-rules/${rid}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ direction: nextDir })
          });
          ruleDirSel.className = `db-dir-select dir-${nextDir}`;
          await loadDirectionRules();
          callbacks.onDataChanged();
        } catch (err) {
          window.alert(err.message);
        }
        return;
      }
      const indDirSel = e.target.closest('[data-ind-dir-id]');
      if (indDirSel) {
        const iid = Number(indDirSel.dataset.indDirId);
        const nextDir = indDirSel.value;
        try {
          await apiJson(`/api/indicators/${iid}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ranking_preference: nextDir, sync_rule: true })
          });
          indDirSel.className = `db-dir-select dir-${nextDir}`;
          const hit = dbState.indicators.find((x) => x.id === iid);
          if (hit) hit.ranking_preference = nextDir;
          callbacks.onDataChanged();
        } catch (err) {
          window.alert(err.message);
        }
        return;
      }
      const fcb = e.target.closest('[data-sel-file]');
      if (fcb) {
        const fid = Number(fcb.dataset.selFile);
        if (fcb.checked) dbState.selectedFileIds.add(fid);
        else dbState.selectedFileIds.delete(fid);
        const tr = fcb.closest('tr');
        if (tr) tr.classList.toggle('db-row-selected', fcb.checked);
        syncBulkSelectionUI();
        return;
      }
      const cb = e.target.closest('[data-sel-ind]');
      if (!cb) return;
      const id = Number(cb.dataset.selInd);
      if (cb.checked) dbState.selectedIds.add(id);
      else dbState.selectedIds.delete(id);
      const tr = cb.closest('tr');
      if (tr) tr.classList.toggle('db-row-selected', cb.checked);
      syncBulkSelectionUI();
    });

    const promptRenameFilePeriod = async (impId, periodsList = []) => {
      const defFrom = periodsList.length === 1 ? periodsList[0] : (periodsList[0] || '');
      const fromPeriod = window.prompt(
        `Existing period in this file to rename (${periodsList.join(', ') || 'Static'}):`,
        defFrom
      );
      if (!fromPeriod || !fromPeriod.trim()) return false;
      const toPeriod = window.prompt(`New Year / Period label for "${fromPeriod.trim()}" (e.g. 1984):`, '');
      if (!toPeriod || !toPeriod.trim()) return false;
      const res = await apiJson(`/api/imports/${impId}/rename-period`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from_period: fromPeriod.trim(), to_period: toPeriod.trim() })
      });
      await refresh();
      callbacks.onDataChanged();
      window.alert(`Renamed ${res.updated_rows || 0} row(s) to "${res.to_period}".`);
      return true;
    };

    // Main Table Delegated Actions
    $('db-indicators-tbody').addEventListener('click', async (e) => {
      const editRuleBtn = e.target.closest('[data-edit-rule-name]');
      if (editRuleBtn) {
        const rid = Number(editRuleBtn.dataset.editRuleName);
        const rObj = dbState.directionRules.find((x) => x.id === rid);
        if (!rObj) return;
        const nextName = window.prompt('Update indicator name for this direction rule:', rObj.name);
        if (!nextName || !nextName.trim()) return;
        try {
          await apiJson(`/api/direction-rules/${rid}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: nextName.trim() })
          });
          await loadDirectionRules();
          callbacks.onDataChanged();
        } catch (err) {
          window.alert(err.message);
        }
        return;
      }
      const delRuleBtn = e.target.closest('[data-delete-rule]');
      if (delRuleBtn) {
        const rid = Number(delRuleBtn.dataset.deleteRule);
        const rObj = dbState.directionRules.find((x) => x.id === rid);
        if (!rObj) return;
        if (!window.confirm(`Delete direction rule for "${rObj.name}"?`)) return;
        await apiJson(`/api/direction-rules/${rid}`, { method: 'DELETE' });
        await loadDirectionRules();
        return;
      }
      const viewFileBtn = e.target.closest('[data-view-file]');
      if (viewFileBtn) {
        try {
          await openFileViewer(Number(viewFileBtn.dataset.viewFile));
        } catch (err) {
          window.alert(err.message || 'Unable to load file rows.');
        }
        return;
      }
      const renFileBtn = e.target.closest('[data-rename-file]');
      if (renFileBtn) {
        const fid = Number(renFileBtn.dataset.renameFile);
        const fobj = dbState.files.find((x) => x.id === fid);
        await promptRenameFilePeriod(fid, fobj ? fobj.periods : []);
        return;
      }
      const delFileBtn = e.target.closest('[data-delete-file]');
      if (delFileBtn) {
        const fid = Number(delFileBtn.dataset.deleteFile);
        const fobj = dbState.files.find((x) => x.id === fid);
        if (!fobj) return;
        if (window.confirm(`Delete "${fobj.filename}" (${fobj.live_rows.toLocaleString('en-IN')} rows)? Other uploaded files' data will stay untouched.`)) {
          const res = await apiJson(`/api/imports/${fid}`, { method: 'DELETE' });
          dbState.selectedFileIds.delete(fid);
          await refresh();
          callbacks.onDataChanged();
          if (res.pruned_indicators) {
            // quietly updated
          }
        }
        return;
      }
      const viewBtn = e.target.closest('[data-view-ind]');
      if (viewBtn) {
        try {
          await openDataViewer(Number(viewBtn.dataset.viewInd));
        } catch (err) {
          window.alert(err.message || 'Unable to load indicator data.');
        }
        return;
      }
      const mapBtn = e.target.closest('[data-map-ind]');
      if (mapBtn) {
        const ind = dbState.indicators.find((x) => x.id === Number(mapBtn.dataset.mapInd));
        if (ind) callbacks.onShowOnMap(ind);
        return;
      }
      const menuBtn = e.target.closest('[data-menu-toggle]');
      if (menuBtn) {
        const id = menuBtn.dataset.menuToggle;
        document.querySelectorAll('.db-menu-dropdown').forEach((m) => {
          if (m.id === `ind-menu-${id}`) m.classList.toggle('hidden');
          else m.classList.add('hidden');
        });
        return;
      }
      const editBtn = e.target.closest('[data-edit-ind]');
      if (editBtn) {
        document.querySelectorAll('.db-menu-dropdown').forEach((m) => m.classList.add('hidden'));
        openEditIndicatorModal(Number(editBtn.dataset.editInd));
        return;
      }
      const colorBtn = e.target.closest('[data-color-ind]');
      if (colorBtn) {
        document.querySelectorAll('.db-menu-dropdown').forEach((m) => m.classList.add('hidden'));
        const ind = dbState.indicators.find((x) => x.id === Number(colorBtn.dataset.colorInd));
        if (ind) callbacks.onOpenColors(ind);
        return;
      }
      const exportBtn = e.target.closest('[data-export-ind]');
      if (exportBtn) {
        document.querySelectorAll('.db-menu-dropdown').forEach((m) => m.classList.add('hidden'));
        window.location.href = `/api/indicators/${exportBtn.dataset.exportInd}/export`;
        return;
      }
      const delBtn = e.target.closest('[data-delete-ind]');
      if (delBtn) {
        document.querySelectorAll('.db-menu-dropdown').forEach((m) => m.classList.add('hidden'));
        const ind = dbState.indicators.find((x) => x.id === Number(delBtn.dataset.deleteInd));
        if (!ind) return;
        if (window.confirm(`Delete "${ind.name}" and all its stored observations permanently?`)) {
          await apiJson(`/api/indicators/${ind.id}`, { method: 'DELETE' });
          dbState.selectedIds.delete(ind.id);
          await refresh();
          callbacks.onDataChanged();
        }
      }
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.db-menu-wrap')) {
        document.querySelectorAll('.db-menu-dropdown').forEach((m) => m.classList.add('hidden'));
      }
      if (!e.target.closest('#wiz-loc-popover') && !e.target.closest('.wiz-loc-picker')) {
        closeLocPopover();
      }
      if (!e.target.closest('#wiz-ind-popover') && !e.target.closest('.wiz-ind-attach')) {
        closeIndPopover();
      }
    });

    $('wiz-columns-list').addEventListener('click', (e) => {
      const trig = e.target.closest('[data-ind-trigger]');
      if (trig) {
        e.stopPropagation();
        openIndPopover(trig);
      }
    });
    $('wiz-columns-list').addEventListener('scroll', closeIndPopover);

    $('wiz-unmatched-list').addEventListener('click', (e) => {
      const trig = e.target.closest('[data-loc-trigger]');
      if (trig) {
        e.stopPropagation();
        openLocPopover(trig);
      }
    });
    $('wiz-unmatched-list').addEventListener('scroll', closeLocPopover);

    // Data Viewer Actions
    $('dv-search').addEventListener('input', renderDataViewerTable);
    $('dv-export-csv-btn').addEventListener('click', () => {
      const ind = dbState.viewingIndicatorData?.indicator;
      if (ind) window.location.href = `/api/indicators/${ind.id}/export`;
    });

    $('dv-table').addEventListener('click', async (e) => {
      const cellBtn = e.target.closest('[data-edit-cell]');
      if (cellBtn && dbState.viewingIndicatorData) {
        const ind = dbState.viewingIndicatorData.indicator;
        const nextVal = window.prompt(
          `Update value for ${cellBtn.dataset.locName} (${cellBtn.dataset.period})\nLeave blank to delete observation:`,
          cellBtn.dataset.val
        );
        if (nextVal === null) return;
        await apiJson(`/api/indicators/${ind.id}/observation`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            location_id: cellBtn.dataset.loc,
            period_label: cellBtn.dataset.period,
            value: nextVal
          })
        });
        await openDataViewer(ind.id);
        await refresh();
        callbacks.onDataChanged();
        return;
      }

      const delHistBtn = e.target.closest('[data-del-hist]');
      if (delHistBtn && dbState.viewingIndicatorData) {
        if (!window.confirm('Delete this historical record?')) return;
        await apiJson(`/api/historical/${delHistBtn.dataset.delHist}`, { method: 'DELETE' });
        await openDataViewer(dbState.viewingIndicatorData.indicator.id);
        await refresh();
        callbacks.onDataChanged();
        return;
      }

      const editHistBtn = e.target.closest('[data-edit-hist]');
      if (editHistBtn && dbState.viewingIndicatorData) {
        const rec = (dbState.viewingIndicatorData.historical_records || []).find(
          (r) => r.id === Number(editHistBtn.dataset.editHist)
        );
        if (!rec) return;
        const title = window.prompt('Person / Record Title:', rec.record_title);
        if (title === null) return;
        const sd = window.prompt('Start Date (YYYY-MM-DD):', rec.start_date || '');
        if (sd === null) return;
        const ed = window.prompt('End Date (YYYY-MM-DD, blank if ongoing):', rec.end_date || '');
        if (ed === null) return;
        await apiJson(`/api/historical/${rec.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ record_title: title, start_date: sd, end_date: ed })
        });
        await openDataViewer(dbState.viewingIndicatorData.indicator.id);
        await refresh();
        callbacks.onDataChanged();
      }
    });

    $('dv-add-period-btn').addEventListener('click', async () => {
      const data = dbState.viewingIndicatorData;
      if (!data) return;
      const period = window.prompt('Enter Period / Year label to add or update (e.g. 2025 or NFHS-6):');
      if (!period) return;
      const locs = await fetchLocationsForGeo(data.indicator.geo_type);
      const firstLoc = data.rows?.[0]?.location_id || locs.find((l) => l.geo_type !== 'national')?.id;
      if (!firstLoc) return;
      const locName = locs.find((l) => l.id === firstLoc)?.name || firstLoc;
      const val = window.prompt(`Initial value for ${locName} (${period}) — you can edit other rows after adding:`);
      if (val === null) return;
      await apiJson(`/api/indicators/${data.indicator.id}/observation`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ location_id: firstLoc, period_label: period.trim(), value: val })
      });
      await openDataViewer(data.indicator.id);
      await refresh();
      callbacks.onDataChanged();
    });

    $('dv-rename-file-period-btn').addEventListener('click', async () => {
      const fdata = dbState.viewingFileData;
      if (!fdata || !fdata.import) return;
      const done = await promptRenameFilePeriod(fdata.import.id, fdata.periods || []);
      if (done) await openFileViewer(fdata.import.id);
    });

    $('dv-delete-file-btn').addEventListener('click', async () => {
      const fdata = dbState.viewingFileData;
      if (!fdata || !fdata.import) return;
      const imp = fdata.import;
      if (!window.confirm(`Delete "${imp.filename}" and all rows imported from it? Other files' data will stay untouched.`)) return;
      await apiJson(`/api/imports/${imp.id}`, { method: 'DELETE' });
      dbState.selectedFileIds.delete(imp.id);
      dbState.viewingFileData = null;
      $('data-viewer-modal').classList.add('hidden');
      await refresh();
      callbacks.onDataChanged();
    });

    $('dv-delete-period-btn').addEventListener('click', async () => {
      const data = dbState.viewingIndicatorData;
      if (!data || !(data.periods || []).length) return;
      const period = window.prompt(`Enter exact period name to delete (${data.periods.join(', ')}):`);
      if (!period || !data.periods.includes(period.trim())) return;
      if (!window.confirm(`Delete all observations for period "${period}" from "${data.indicator.name}"?`)) return;
      await apiJson(`/api/indicators/${data.indicator.id}/period?period=${encodeURIComponent(period.trim())}`, {
        method: 'DELETE'
      });
      await openDataViewer(data.indicator.id);
      await refresh();
      callbacks.onDataChanged();
    });

    $('dv-add-hist-btn').addEventListener('click', async () => {
      const data = dbState.viewingIndicatorData;
      if (!data) return;
      const locInput = window.prompt('Enter State / Location Name (e.g. Rajasthan):');
      if (!locInput) return;
      const locs = await fetchLocationsForGeo(data.indicator.geo_type);
      const matched = locs.find((l) => l.name.toLowerCase() === locInput.trim().toLowerCase());
      if (!matched) {
        window.alert(`Location "${locInput}" not found.`);
        return;
      }
      const title = window.prompt('Person / Record Title:');
      if (!title) return;
      const party = window.prompt('Party / Extra Attribute (optional):', '');
      const sd = window.prompt('Start Date (YYYY-MM-DD or DD-MM-YYYY):', '');
      if (sd === null) return;
      const ed = window.prompt('End Date (leave blank if ongoing):', '');
      if (ed === null) return;
      await apiJson(`/api/indicators/${data.indicator.id}/historical`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          location_id: matched.id,
          record_title: title.trim(),
          attributes: party ? { Party: party.trim() } : {},
          start_date: sd,
          end_date: ed
        })
      });
      await openDataViewer(data.indicator.id);
      await refresh();
      callbacks.onDataChanged();
    });

    $('wiz-columns-list').addEventListener('change', (e) => {
      const kindSel = e.target.closest('[data-col-kind]');
      if (!kindSel) return;
      const row = kindSel.closest('.wiz-col-row');
      const unitInp = row ? row.querySelector('[data-col-unit]') : null;
      if (unitInp) {
        const curU = unitInp.value.trim();
        if (kindSel.value === 'numeric:percent' && (!curU || curU === '₹')) unitInp.value = '%';
        else if (kindSel.value === 'numeric:currency' && (!curU || curU === '%')) unitInp.value = '₹';
        else if (kindSel.value.startsWith('categorical:') || kindSel.value.startsWith('descriptive:') || kindSel.value.startsWith('historical:')) {
          if (curU === '%' || curU === '₹') unitInp.value = '';
        }
      }
    });

    const seatRolesListEl = $('wiz-seat-roles-list');
    if (seatRolesListEl) {
      seatRolesListEl.addEventListener('change', (e) => {
        const sel = e.target.closest('[data-seat-role]');
        if (!sel) return;
        dbState.wizRoleMapping[sel.dataset.seatRole] = sel.value || '__IGNORE__';
      });
    }

    $('metric-kind').addEventListener('change', () => {
      const v = $('metric-kind').value;
      const unitInp = $('metric-unit');
      if (!unitInp) return;
      const curU = unitInp.value.trim();
      if (v === 'numeric:percent' && (!curU || curU === '₹')) unitInp.value = '%';
      else if (v === 'numeric:currency' && (!curU || curU === '%')) unitInp.value = '₹';
      else if (!v.startsWith('numeric:') && (curU === '%' || curU === '₹')) unitInp.value = '';
    });

    // Save Indicator Metadata Modal
    $('save-metric-meta').addEventListener('click', async () => {
      const id = dbState.editingIndicatorId;
      if (!id) return;
      const parsedKind = parseKindKey($('metric-kind').value);
      try {
        await apiJson(`/api/indicators/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: $('metric-name').value.trim(),
            short_name: $('metric-short-name').value.trim(),
            data_type: parsedKind.data_type,
            display_format: parsedKind.display_format,
            category_id: $('metric-category').value || null,
            subcategory: $('metric-subcategory').value.trim(),
            unit: $('metric-unit').value.trim(),
            default_source: $('metric-source').value.trim(),
            ranking_preference: $('metric-ranking').value,
            description: $('metric-description').value.trim(),
            weight_indicator_id: $('metric-weight').value || null
          })
        });
        $('metric-modal').classList.add('hidden');
        await refresh();
        callbacks.onDataChanged();
      } catch (err) {
        window.alert(err.message);
      }
    });

    // Category Manager Events
    $('add-category-btn').addEventListener('click', async () => {
      const name = $('new-category-name').value.trim();
      if (!name) return;
      try {
        await apiJson('/api/categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name })
        });
        $('new-category-name').value = '';
        await loadCategories();
        renderCategoriesList();
      } catch (err) {
        window.alert(err.message);
      }
    });

    $('categories-list').addEventListener('click', async (e) => {
      const ren = e.target.closest('[data-rename-cat]');
      if (ren) {
        const next = window.prompt('Rename category:', ren.dataset.catName);
        if (!next || next.trim() === ren.dataset.catName) return;
        try {
          await apiJson(`/api/categories/${ren.dataset.renameCat}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: next.trim() })
          });
          await refresh();
          renderCategoriesList();
          callbacks.onDataChanged();
        } catch (err) {
          window.alert(err.message);
        }
        return;
      }
      const del = e.target.closest('[data-del-cat]');
      if (del) {
        if (!window.confirm(`Delete category "${del.dataset.catName}"? Existing indicators will move to "Other".`)) return;
        await apiJson(`/api/categories/${del.dataset.delCat}`, { method: 'DELETE' });
        await refresh();
        renderCategoriesList();
        callbacks.onDataChanged();
      }
    });

    // Spelling Aliases Manager Events
    $('alias-add-geo').addEventListener('change', async () => {
      $('alias-target-search').value = '';
      $('alias-target-id').value = '';
      $('alias-target-dropdown').classList.add('hidden');
      await refreshAliasTargetLocs();
    });
    $('alias-target-search').addEventListener('focus', () => {
      renderAliasTargetDropdown();
    });
    $('alias-target-search').addEventListener('input', () => {
      $('alias-target-id').value = '';
      renderAliasTargetDropdown();
    });
    $('alias-target-dropdown').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-alias-target]');
      if (!btn) return;
      $('alias-target-id').value = btn.dataset.aliasTarget;
      $('alias-target-search').value = btn.dataset.aliasLabel;
      $('alias-target-dropdown').classList.add('hidden');
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.alias-target-wrap')) {
        $('alias-target-dropdown')?.classList.add('hidden');
      }
    });
    $('add-alias-btn').addEventListener('click', async () => {
      const errEl = $('alias-add-error');
      errEl.classList.add('hidden');
      const aliasName = $('alias-add-text').value.trim();
      const locId = $('alias-target-id').value.trim();
      if (!aliasName) {
        errEl.textContent = 'Enter the CSV/Excel spelling variant (e.g. Raigard).';
        errEl.classList.remove('hidden');
        return;
      }
      if (!locId) {
        errEl.textContent = 'Search and select an official India Atlas location from the dropdown.';
        errEl.classList.remove('hidden');
        return;
      }
      try {
        await apiJson('/api/aliases', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            geo_type: $('alias-add-geo').value,
            alias_name: aliasName,
            location_id: locId
          })
        });
        $('alias-add-text').value = '';
        $('alias-target-search').value = '';
        $('alias-target-id').value = '';
        await loadAliases();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    });
    $('alias-search-input').addEventListener('input', () => {
      clearTimeout(aliasSearchTimer);
      aliasSearchTimer = setTimeout(() => loadAliases().catch(() => {}), 180);
    });
    $('alias-geo-filter').addEventListener('change', () => loadAliases().catch(() => {}));
    $('alias-custom-only').addEventListener('change', () => loadAliases().catch(() => {}));
    $('aliases-list').addEventListener('click', async (e) => {
      const del = e.target.closest('[data-del-alias]');
      if (!del) return;
      const msg = del.dataset.isBuiltin === '1'
        ? `Delete built-in spelling rule "${del.dataset.aliasExpr}"?`
        : `Delete custom spelling alias "${del.dataset.aliasExpr}"?`;
      if (!window.confirm(msg)) return;
      try {
        await apiJson(`/api/aliases/${del.dataset.delAlias}`, { method: 'DELETE' });
        await loadAliases();
      } catch (err) {
        window.alert(err.message);
      }
    });

    // Upload Wizard Events
    $('csv-file').addEventListener('change', (e) => handleWizardFilesSelected(e.target.files));
    const dz = $('csv-dropzone');
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      handleWizardFilesSelected(e.dataTransfer.files);
    });
    $('wiz-file-list').addEventListener('change', () => {
      if (dbState.wizStep === 1) {
        $('wiz-next-btn').disabled = getCheckedQueueItems().length === 0;
      }
    });

    $('wiz-geo-type').addEventListener('change', () => {
      if (dbState.wizStep === 2) {
        dbState.wizLocationOverrides = {};
        dbState.wizIndicatorOverrides = {};
        enterStep2(false);
      }
    });

    $('wiz-next-btn').addEventListener('click', async () => {
      try {
        if (dbState.wizStep === 1) {
          dbState.wizQueue = getCheckedQueueItems();
          dbState.wizQueueIdx = 0;
          if (!dbState.wizQueue.length) return;
          resetPerFileWizardState();
          await enterStep2(true);
        } else if (dbState.wizStep === 2) {
          await enterStep3();
        }
      } catch (err) {
        window.alert(err.message);
      }
    });

    $('wiz-back-btn').addEventListener('click', () => {
      if (dbState.wizStep === 2) showWizardStep(1);
      else if (dbState.wizStep === 3) showWizardStep(2);
    });

    document.querySelectorAll('input[name="conflict-mode"]').forEach((r) => {
      r.addEventListener('change', () => {
        $('wiz-conflict-table-wrap').classList.toggle('hidden', r.value !== 'review' || !r.checked);
      });
    });

    $('wiz-save-btn').addEventListener('click', commitWizardStep);

    // Backup & Restore
    $('db-backup-btn').addEventListener('click', () => {
      window.location.href = '/api/backup';
    });

    $('open-restore-modal').addEventListener('click', () => {
      dbState.restoreFile = null;
      $('restore-file-input').value = '';
      $('restore-validation-box').classList.add('hidden');
      $('confirm-restore-btn').classList.add('hidden');
      $('restore-modal').classList.remove('hidden');
    });

    $('restore-file-input').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      const box = $('restore-validation-box');
      const btn = $('confirm-restore-btn');
      if (!f) return;
      dbState.restoreFile = f;
      try {
        const fd = new FormData();
        fd.append('file', f);
        const res = await apiJson('/api/restore/validate', { method: 'POST', body: fd });
        box.classList.remove('hidden', 'is-error');
        box.innerHTML = `Valid backup detected: <strong>${res.indicators}</strong> indicators, <strong>${res.observations}</strong> observations, <strong>${res.historical_records}</strong> historical records, <strong>${res.categories}</strong> categories.`;
        btn.classList.remove('hidden');
      } catch (err) {
        box.classList.remove('hidden');
        box.classList.add('is-error');
        box.textContent = err.message;
        btn.classList.add('hidden');
      }
    });

    $('confirm-restore-btn').addEventListener('click', async () => {
      if (!dbState.restoreFile) return;
      try {
        const fd = new FormData();
        fd.append('file', dbState.restoreFile);
        const res = await apiJson('/api/restore/commit', { method: 'POST', body: fd });
        $('restore-modal').classList.add('hidden');
        await refresh();
        callbacks.onDataChanged();
        window.alert(`Database restored (${res.indicators} indicators). Pre-restore safety backup saved as ${res.safety_backup}.`);
      } catch (err) {
        window.alert(err.message);
      }
    });

    // Migration Events
    const openMig = () => {
      dbState.legacyDatasets = scanCurrentOriginLocalStorage();
      renderMigrationModalState();
      $('migration-modal').classList.remove('hidden');
    };
    $('open-migration-modal').addEventListener('click', openMig);
    $('banner-migrate-btn').addEventListener('click', openMig);
    $('banner-dismiss-btn').addEventListener('click', () => {
      $('db-migration-banner').classList.add('hidden');
    });

    $('mig-download-backup-btn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(dbState.legacyDatasets, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `India_Atlas_Legacy_Browser_Backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    });

    $('mig-run-btn').addEventListener('click', async () => {
      if (!dbState.legacyDatasets.length) return;
      try {
        const res = await apiJson('/api/migrate/localstorage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            datasets: dbState.legacyDatasets,
            merge_year_named: $('mig-merge-years').checked,
            year_group_indicator_name: $('mig-pop-name').value.trim() || 'Population',
            year_group_category: $('mig-pop-cat').value || 'Demographics'
          })
        });
        localStorage.setItem(MIGRATION_FLAG_KEY, 'done');
        const st = $('mig-result-status');
        st.classList.remove('hidden', 'is-error');
        st.innerHTML = `Migrated <strong>${res.observations_added}</strong> new observations (${res.observations_already_present} already present, verified=${res.verified}). Original browser localStorage was preserved safely.`;
        await refresh();
        callbacks.onDataChanged();
      } catch (err) {
        const st = $('mig-result-status');
        st.classList.remove('hidden');
        st.classList.add('is-error');
        st.textContent = err.message;
      }
    });

    $('mig-json-file').addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => { $('mig-json-paste').value = String(r.result || ''); };
      r.readAsText(f);
    });

    $('mig-load-json-btn').addEventListener('click', () => {
      try {
        const parsed = JSON.parse($('mig-json-paste').value.trim());
        if (!Array.isArray(parsed)) throw new Error('JSON must be an array of dataset objects.');
        dbState.legacyDatasets = parsed;
        renderMigrationModalState();
      } catch (err) {
        window.alert(`Invalid JSON: ${err.message}`);
      }
    });
  }

  window.AtlasDbUI = {
    init(cbs) {
      callbacks = Object.assign(callbacks, cbs || {});
      wireEvents();
      refresh();
    },
    refresh,
    openEditIndicatorModal
  };
})();
