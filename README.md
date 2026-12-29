# India Atlas (V3) — Personal Geographic Database

India Atlas is a local, offline-ready geographic database and interactive map for Indian States & UTs (36), Census 2011 Districts (641), and Lok Sabha Parliamentary Constituencies (543), using local SQLite persistence and a lightweight Python Flask server.

## Quick Start (One-Click)

Double-click **`Open India Atlas.bat`** (or run `Start India Atlas.ps1`).

- Automatically checks Python 3, installs minimal dependencies (`Flask`, `openpyxl`) from `requirements.txt` if missing, starts the local server bound to `127.0.0.1:8766`, and opens `http://127.0.0.1:8766/index.html`.
- No cloud service, Docker, or external database server is needed; everything runs offline on your machine.

Manual startup:

```powershell
python -m pip install -r requirements.txt
python server.py
```

Then open `http://127.0.0.1:8766/index.html`.

## Database Storage (`database/india_atlas.db`)

All uploaded datasets are stored in a relational SQLite database at `database/india_atlas.db` (outside the public static assets):

- **`locations` & `location_aliases`**: Official States/UTs, Districts, Lok Sabha Constituencies, plus an `India` national reference entry and spelling aliases (e.g. Odisha/Orissa, Delhi/NCT of Delhi).
- **`categories`**: Subject organization (Demographics, Economy, Education, Health & Nutrition, Geography, Politics, Agriculture, Infrastructure, Environment, Society, History, Other, plus custom categories).
- **`indicators`**: Indicator metadata, category, geography level, data type (`numeric`, `categorical`, `descriptive`, `historical`), unit, source, and map color settings.
- **`observations`**: Time-series and static indicator values keyed uniquely by `(location_id, indicator_id, period_label)` with `period_sort` for chronological timeline ordering (calendar years, FY rounds, NFHS survey rounds, or `Static`).
- **`historical_records`**: Multi-tenure records with start and end dates (such as Chief Ministers or Governors), allowing multiple records per location with blank end dates for ongoing tenures.
- **`imports` & `indicator_column_mappings`**: Import history and remembered column mappings.

## Supported CSV & Excel (`.xlsx`) Uploads

Open the **`Database`** tab and click **`Upload Data`**:

1. **Step 1 — Upload**: Drag and drop or browse `.csv` or `.xlsx` files. For multi-sheet Excel workbooks, choose one or more worksheets. Downloadable CSV templates are included in `templates/`.
2. **Step 2 — Review**: Auto-detects Formats A–G (year-only timelines like `1951..2024`, multi-indicator single-year tables, multi-year columns like `Population 2011`, long-format tables, survey rounds like `NFHS-4` / `NFHS-5`, static descriptive columns, and start/end date historical tables). Cleans Indian comma numbers (`8,18,97,000`), percentages (`66.1%`), currency (`₹1,25,000`), zeros, negatives, and missing markers (`NA`, `—`, blank). Map any unmatched or ambiguous place names via dropdown.
3. **Step 3 — Confirm & Save**: Review matched location counts, duplicate skips, and conflicting values (`Keep existing`, `Update`, or `Review individually`) before saving transactionally.

## Backup, Restore & Browser Migration

- **Backup**: Click **`Backup`** in the `Database` tab to download a consistent SQLite snapshot (`India_Atlas_Backup_YYYY-MM-DD.db`).
- **Restore**: Click **`Restore`** to validate a `.db` backup before replacing the database. A pre-restore safety backup is automatically saved in `database/safety_backups/`.
- **Migrate Browser Data**: Click **`Migrate Legacy Data`** to safely import older `localStorage` datasets (including combining year-only datasets like `1951`, `1961`, `1971`, `2024` into a single `Population` indicator, plus JSON export/paste support for data saved on port `8765`).
