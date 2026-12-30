# India Atlas (V5) — Interactive Geographic, Demographic & Electoral Atlas

**India Atlas V5** is a local-first, offline-ready interactive mapping platform and relational geographic database for India. It combines official boundary geometry across **States & UTs (36)**, **Districts (733)**, **Lok Sabha Constituencies (543)**, **State Vidhan Sabha Assembly Seats (4,123)**, and a **Physical Geography Atlas** (`India Geo`) with an integrated SQLite data studio (`Database`) and publication-grade PNG poster export.

---

## Why India Atlas? (Use Cases)

- **Data Journalism & Social Media Infographics**: Turn Census, NFHS, economic, or election spreadsheets into clean, high-resolution (`2160 × 2245 px`) white-background `A1–P15` Instagram-ready maps using **Poster Mode**, complete with borderless custom titles, color bars, editable hero statistics, and source citations.
- **Public Policy, Health & Census Analysis**: Explore multi-year timelines (1951–present, financial years, NFHS-5/NFHS-6 rounds), toggle **Total / Urban / Rural** sector splits, compare `Absolute Change` / `Growth %` / `Rank`, and inspect median, average, highest, and lowest district distributions.
- **Electoral & Political Research**: Analyze Lok Sabha (including pre-2008 & modern delimitation) and Vidhan Sabha results with interactive parliamentary hemicycle charts, party performance tables, regional filters, and historical hover insights (streaks, close contests, regained seats).
- **Physical Geography & Education**: Explore Indian mountain ranges, major peaks, cross-border river courses, deserts, national parks, landmark highways, and capitals on a clean shaded-relief canvas with progressive zoom detail.

---

## Key Features & Map Views

### 1. `India Geo` — Physical Geography Atlas
- Multi-layer vector & shaded-relief cartography covering **Mountain Ranges & Routes**, **Peaks (36)**, **Major Rivers & Tributaries (38)**, **Deserts (4)**, **National Parks (25)**, **Landmark Highways (9)**, and **National / State / UT Capitals (37)** over subtle district boundaries.
- Zoom-tiered detail (National → Regional → Local) and feature-focused hover tooltips.

### 2. `India Map` — States & Union Territories (36)
- Choropleth fills and proportional **Bubble** visualizations with dark/light theme support and customizable color palettes.
- **Indicator-driven filters**: Year/period dropdown updates dynamically per selected indicator, with smart manual year retention across compatible indicators.
- **Total / Urban / Rural** breakdown tabs when multi-sector datasets are uploaded.
- **Timeline Playback** (`0.5×`, `1×`, `2×`) across historical periods and click-to-drill into a state's districts.

### 3. `Districts` — Survey of India Districts (733)
- National and state-filtered district choropleth/bubble mapping.
- Summary KPI cards (**Median**, **Highest**, **Lowest**, **District Average**, IQR & previous-round comparisons) in the Details panel.

### 4. `Constituencies` — Lok Sabha Parliamentary Seats (543)
- Interactive 180° parliamentary hemicycle chart (Party & Alliance modes) and sortable party performance table.
- Context-aware hover tooltip that adapts dynamically to the selected map indicator (`Winning Party`, `Voter Turnout`, `Victory Margin`, `NOTA`, `Electors`, etc.) alongside a priority-ordered historical insight engine.

### 5. `Assembly` — Vidhan Sabha Elections (4,123 Seats)
- All-India latest-cycle view and individual state assembly maps across election timelines, with region filters and state-level voter turnout aggregation.

### 6. Tools & Export
- **Geo-Locked Coordinate Grid** (`Settings → Geographical grid`): Leaflet-projected `2° × 2°` lat/lon grid (with `1°` and `0.5°` subdivisions on zoom-in), permanent `A1–P16` reference cell codes, and a live cursor coordinate pill (`Lat, Lon · Grid Cell`).
- **Poster Mode & Instagram PNG Export** (`India Map` & `Districts` → `Poster` button before `Fill | Bubbles`):
  - Displays three borderless, text-only map overlays anchored to geographic coordinates (`I3–N4` Indicator + Low-to-High color bar, `J12–L14` Hero Metric, and `A15–E15` Source row).
  - Drag to reposition anywhere, drag edges/corners to resize, click **`Edit`** to hide/show any block, adjust font size (`55%–220%`), switch alignment (`Left | Center | Right`), choose Hero presets (`Auto`, `Total`, `Average`, `Median`, `Highest`, `Lowest`, `National`, `Custom`), or edit any text.
  - Click **`PNG`** to export a crisp **`2160 × 2245 px`** white-background image cropped to `A1–P15` (`66°E–98°E`, `8°N–38°N`) containing only the map, `.label-pill` data badges matching live map typography, and your active poster text blocks.

---

## Architecture & Project Layout

India Atlas runs as a local Python/Flask application serving bundled vanilla JS/HTML/CSS assets and persisting uploaded datasets to a local SQLite database:

```text
India Atlas V5/
├── index.html               # App shell, navigation tabs, toolbar & modals
├── styles.css               # Dark/light theme tokens, map pills, panels & poster UI
├── app.js                   # Leaflet rendering, hit-testing, tooltips, charts & PNG export
├── db_ui.js                 # File-wise Database manager & multi-step import wizard UI
├── server.py                # Local Flask server & REST API (default: 127.0.0.1:8768)
├── atlas_db.py              # SQLite schema, location matching & state/district aliases
├── atlas_importer.py        # Smart CSV/Excel parser, cleaning & transactional importer
├── data/                    # Bundled GeoJSON/JS boundaries & physical atlas layers
├── vendor/leaflet/          # Offline Leaflet library & CSS
├── templates/               # Downloadable CSV upload templates for every geo level
├── samples/                 # Sample CSV files (states, districts, constituencies)
├── database/                # Local SQLite DB & safety backups (gitignored; stays local)
├── Open India Atlas.bat     # One-click Windows launcher
└── Start India Atlas.ps1    # PowerShell startup & dependency/health check helper
```

> **Note on Privacy & Git**: `database/` (`india_atlas.db` and `safety_backups/`) is listed in `.gitignore` so your uploaded datasets stay strictly local on your machine while code and map boundaries stay versioned cleanly in Git.

---

## Quick Start

### One-Click (Windows)
Double-click **`Open India Atlas.bat`** (or run `Start India Atlas.ps1`).
It verifies Python 3, installs `Flask` and `openpyxl` from `requirements.txt` if needed, starts the server on `http://127.0.0.1:8768`, and opens `http://127.0.0.1:8768/index.html`.

### Manual Startup
```powershell
python -m pip install -r requirements.txt
python server.py
```
Then open `http://127.0.0.1:8768/index.html` in your browser (override port with `INDIA_ATLAS_PORT` if needed).

---

## Uploading Data (`Database` Tab)

Open **`Database` → `Upload Data`** to import `.csv` or `.xlsx` files (templates are available in `templates/`):
- **States**: `states.csv`, `states_urban_rural.csv`
- **Districts**: `districts.csv`
- **Constituencies (Lok Sabha)**: `constituencies.csv`, `constituencies_election.csv`
- **Assembly (Vidhan Sabha)**: `assembly.csv`, `assembly_election.csv`

The importer (`atlas_importer.py`) supports wide multi-year tables, long-format indicator/value tables, Urban/Rural/Total sector columns, explicit `Unit` and `Source` columns, NFHS survey rounds, historical date-range tables, and candidate-level election sheets. Indian number formatting (`1,21,01,93,422`), percentages, currency symbols, and missing markers (`NA`, `—`, blank) are normalized automatically, with interactive mapping for unmatched place names and duplicate/conflict resolution.

### Database Management, Backup & Restore
- **File-wise Management**: View, inspect, or safely delete individual uploaded files in the **`Database`** tab without disturbing unrelated datasets.
- **Backup & Restore**: Export a snapshot `.db` file anytime; restoring automatically saves a pre-restore copy inside `database/safety_backups/`.
