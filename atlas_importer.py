import csv
import difflib
import io
import json
import re
from datetime import date, datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from openpyxl import load_workbook

import atlas_db as db

MISSING_STRINGS = {
    "",
    "na",
    "n/a",
    "n.a.",
    "null",
    "none",
    "nil",
    "nan",
    "-",
    "--",
    "—",
    "–",
    "..",
    "...",
    "not available",
    "missing",
}

CURRENCY_PREFIX_RE = re.compile(r"^(₹|rs\.?|inr|\$|€|£)\s*", re.IGNORECASE)
CURRENCY_SUFFIX_RE = re.compile(r"\s*(₹|rs\.?|inr|\$|€|£)$", re.IGNORECASE)

START_DATE_HEADERS = {
    "start date", "from", "from date", "term start", "assumed office",
    "took office", "start", "begin date", "appointed", "date of appointment",
}
END_DATE_HEADERS = {
    "end date", "to", "to date", "term end", "left office", "end",
    "finish date", "vacated", "till", "until",
}
PERIOD_HEADERS = {"year", "years", "period", "time period", "reference period", "survey", "survey year", "survey period", "round", "nfhs round", "fy", "fiscal year", "census year"}
INDICATOR_HEADERS = {
    "indicator", "indicators", "indicator s", "indicator name", "indicator names",
    "indicators name", "sub indicator", "sub indicators", "metric", "metrics",
    "variable", "variable name", "measure", "attribute", "particulars", "parameter", "parameters",
}
VALUE_HEADERS = {"value", "val", "reading", "figure", "score", "amount", "data"}
URBAN_HEADERS = {"urban", "urban value", "urban percent", "urban pct", "urban total", "urban area", "urban areas", "urb"}
RURAL_HEADERS = {"rural", "rural value", "rural percent", "rural pct", "rural total", "rural area", "rural areas", "rur"}
TOTAL_HEADERS = {"total", "all", "combined", "overall", "total value", "total percent", "total pct", "total area", "total areas", "person", "persons", "all india", "all areas"}
UNIT_HEADERS = {"unit", "units"}
SOURCE_HEADERS = {"source", "data source", "reference"}
CATEGORY_HEADERS = {"category", "subject", "domain", "group"}
STATUS_HEADERS = {"status", "data status", "estimate status"}

STATE_COL_HINTS = {"state", "state ut", "state ut name", "state or ut", "states", "st nm", "st name", "state name", "ut", "region", "state union territory"}
DIST_COL_HINTS = {"district", "district name", "district names", "districts", "dist", "dist name", "dt name", "district state", "district ut"}
PC_COL_HINTS = {
    "constituency", "constituencies", "constituency name", "constituency names",
    "pc name", "pc names", "pc", "parliamentary constituency", "parliamentary constituencies",
    "parliamentary seat", "lok sabha", "lok sabha constituency", "lok sabha constituencies",
    "lok sabha seat", "lok sabha seats", "ls constituency", "ls seat",
    "constituency state", "constituency ut", "pc state", "seat",
}
AC_COL_HINTS = {
    "ac name", "ac names", "assembly constituency", "assembly constituencies",
    "assembly seat", "assembly seats", "vidhan sabha", "vidhan sabha constituency",
    "vidhan sabha seat", "mla seat", "ac",
}
AC_NO_COL_HINTS = {
    "ac no", "ac number", "constituency no", "constituency number", "seat no",
}

STATE_SHORT_TO_CANON = {
    code.lower(): db.canonical_state_key(st_name)
    for st_name, code in db.STATE_CODES.items()
}
KNOWN_STATE_KEYS = set(STATE_SHORT_TO_CANON.values())


def _resolve_state_key(state_text: str) -> str:
    n = db.norm_text(state_text)
    if n in STATE_SHORT_TO_CANON:
        return STATE_SHORT_TO_CANON[n]
    return db.canonical_state_key(state_text)

HISTORICAL_ENTITY_HINTS = {
    "chief minister", "cm", "governor", "prime minister", "minister",
    "leader", "person", "name", "incumbent", "head", "government", "event", "title", "holder",
}

SEAT_ROLE_HINTS = {
    "candidate_name": {"candidate name", "candidate", "name of candidate", "contestant", "cand name"},
    "party_name": {"party name", "party", "political party", "party full name"},
    "party_code": {"party code", "party abbr", "party abbreviation", "party short", "abbr"},
    "party_symbol": {"party symbol", "symbol"},
    "gender": {"gender", "sex"},
    "social_category": {"category", "social category", "caste category"},
    "age": {"age"},
    "votes": {"votes", "total votes secured", "votes secured", "vote secured", "polled votes", "votes polled"},
    "vote_share_pct": {
        "vote share", "vote share pct", "votes pct", "vote share percent",
        "pct of votes secured over total valid votes polled in constituency",
        "pct of votes secured over total votes polled in constituency",
        "of votes secured over total valid votes polled in constituency",
        "of votes secured over total votes polled in constituency",
    },
    "total_valid_votes": {
        "total valid votes", "valid votes", "total votes polled in the constituency",
        "total votes polled", "votes polled total",
    },
    "electors": {"electors", "total electors", "registered voters", "total registered voters"},
    "turnout_pct": {"voter turnout", "voter turnout pct", "turnout", "turnout pct", "poll pct", "polling pct"},
    "position": {"position", "rank", "pos", "standing"},
    "constituency_type": {"constituency type", "seat type", "reservation"},
}


def _suggest_period_from_filename(filename: str, sheet_name: str = "") -> str:
    for text in (sheet_name, filename):
        s = db.clean_str(text)
        if not s:
            continue
        m_nfhs = re.search(r"nfhs[\s\-]*(\d+)", s, re.IGNORECASE)
        if m_nfhs:
            return f"NFHS-{m_nfhs.group(1)}"
        m_yr = re.findall(r"(?<!\d)((?:19|20)\d{2})(?!\d)", s)
        valid_yrs = [y for y in m_yr if 1950 <= int(y) <= 2035]
        if valid_yrs:
            return valid_yrs[-1]
    return ""


def _load_seat_role_mappings(conn) -> Dict[str, str]:
    row = conn.execute("SELECT value FROM db_meta WHERE key = 'seat_role_mappings'").fetchone()
    if not row or not row["value"]:
        return {}
    try:
        data = json.loads(row["value"])
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_seat_role_mappings(conn, mapping: Dict[str, str]) -> None:
    if not mapping:
        return
    cur = _load_seat_role_mappings(conn)
    for k, v in mapping.items():
        nk = db.norm_text(k)
        if nk and v and v != "__IGNORE__":
            cur[nk] = v
    conn.execute(
        "INSERT OR REPLACE INTO db_meta (key, value) VALUES ('seat_role_mappings', ?)",
        (json.dumps(cur),),
    )


def _infer_seat_role(header: str, saved_roles: Dict[str, str], user_roles: Dict[str, str]) -> str:
    if header in user_roles:
        return user_roles[header]
    nh = db.norm_text(header)
    if nh in user_roles:
        return user_roles[nh]
    if nh in saved_roles:
        return saved_roles[nh]
    if nh.startswith("winner ") or nh.startswith("runner up ") or nh.startswith("runnerup "):
        return ""
    for role, hints in SEAT_ROLE_HINTS.items():
        if nh in hints:
            return role
    if "votes secured" in nh and "%" not in header and "pct" not in nh and "over total" not in nh:
        return "votes"
    if ("votes secured" in nh or "vote share" in nh) and ("%" in header or "over total" in nh or "share" in nh):
        return "vote_share_pct"
    if "valid votes" in nh and "%" not in header and "over total" not in nh:
        return "total_valid_votes"
    if "turnout" in nh:
        return "turnout_pct"
    return ""

NFHS_ROUND_SORT = {1: 199301, 2: 199902, 3: 200603, 4: 201604, 5: 202105, 6: 202606}


def inspect_workbook(filename: str, raw_bytes: bytes) -> Dict[str, Any]:
    ext = Path(filename).suffix.lower()
    if ext in (".xlsx", ".xlsm"):
        wb = load_workbook(io.BytesIO(raw_bytes), data_only=True, read_only=True)
        try:
            sheets = list(wb.sheetnames)
        finally:
            wb.close()
        return {"is_excel": True, "sheets": sheets}
    return {"is_excel": False, "sheets": ["CSV"]}


def _format_excel_cell(cell) -> str:
    val = cell.value
    if val is None:
        return ""
    if isinstance(val, (datetime, date)):
        return val.strftime("%Y-%m-%d")
    num_fmt = str(getattr(cell, "number_format", "") or "")
    if isinstance(val, (int, float)):
        if "%" in num_fmt and -10.0 <= float(val) <= 10.0:
            pct = round(float(val) * 100.0, 6)
            if pct.is_integer():
                return f"{int(pct)}%"
            return f"{pct}%"
        if isinstance(val, float) and val.is_integer():
            return str(int(val))
        return str(val)
    return str(val).strip()


def _promote_header_row(rows: List[List[str]]) -> List[List[str]]:
    """If sheet has title/banner rows above the real table header, promote the header row."""
    if len(rows) < 3:
        return rows
    known_hdrs = (
        STATE_COL_HINTS | DIST_COL_HINTS | PC_COL_HINTS | AC_COL_HINTS
        | INDICATOR_HEADERS | URBAN_HEADERS | RURAL_HEADERS | TOTAL_HEADERS | PERIOD_HEADERS | VALUE_HEADERS
    )

    def _score_row(r: List[str]) -> Tuple[int, int]:
        hits = 0
        non_empty = 0
        for cell in r:
            s = db.clean_str(cell)
            if not s:
                continue
            non_empty += 1
            nh = db.norm_text(s)
            if (
                nh in known_hdrs
                or nh.endswith((" indicator", " indicators"))
                or (nh.startswith("urban ") and "urbaniz" not in nh and "urbanis" not in nh)
                or nh.startswith("rural ")
                or nh.startswith("total ")
            ):
                hits += 1
        return hits, non_empty

    h0_hits, _ = _score_row(rows[0])
    if h0_hits >= 2:
        return rows
    best_idx = 0
    best_hits = h0_hits
    for idx in range(1, min(8, len(rows) - 1)):
        rhits, rne = _score_row(rows[idx])
        if rhits >= 3 or (rhits >= 2 and rne >= 3 and rhits > best_hits):
            best_idx = idx
            best_hits = rhits
    return rows[best_idx:] if best_idx > 0 else rows


def _trim_empty_grid(rows: List[List[str]]) -> List[List[str]]:
    non_empty_rows = [r for r in rows if any(db.clean_str(c) != "" for c in r)]
    if not non_empty_rows:
        return []
    max_cols = max(len(r) for r in non_empty_rows)
    padded = [r + [""] * (max_cols - len(r)) for r in non_empty_rows]
    keep_cols = [
        c for c in range(max_cols)
        if any(db.clean_str(row[c]) != "" for row in padded)
    ]
    cleaned = [[db.clean_str(row[c]) for c in keep_cols] for row in padded]
    return _promote_header_row(cleaned)


def read_table_from_bytes(filename: str, raw_bytes: bytes, sheet_name: Optional[str] = None) -> List[List[str]]:
    ext = Path(filename).suffix.lower()
    if ext in (".xlsx", ".xlsm"):
        wb = load_workbook(io.BytesIO(raw_bytes), data_only=True, read_only=True)
        try:
            target = sheet_name if (sheet_name and sheet_name in wb.sheetnames) else wb.sheetnames[0]
            ws = wb[target]
            raw_rows = [[_format_excel_cell(cell) for cell in row] for row in ws.iter_rows()]
            return _trim_empty_grid(raw_rows)
        finally:
            wb.close()

    # CSV decoding with UTF-8 BOM, UTF-8, Windows-1252, Latin-1 fallback
    text = None
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            text = raw_bytes.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        text = raw_bytes.decode("utf-8", errors="replace")

    non_empty_lines = [ln for ln in text.splitlines() if ln.strip()][:20]
    sniff_sample = "\n".join(non_empty_lines[1:] if (len(non_empty_lines) > 2 and not any(d in non_empty_lines[0] for d in (",", ";", "\t", "|"))) else non_empty_lines)
    try:
        dialect = csv.Sniffer().sniff(sniff_sample or text[:4096], delimiters=",;\t|")
    except Exception:
        dialect = csv.excel
        if "\t" in sniff_sample and "," not in sniff_sample:
            dialect = csv.excel_tab

    reader = csv.reader(io.StringIO(text), dialect=dialect)
    raw_rows = [[db.clean_str(c) for c in r] for r in reader]
    return _trim_empty_grid(raw_rows)


def clean_cell_value(raw: Any) -> Dict[str, Any]:
    """
    Interpret raw spreadsheet cell according to Section 10 cleaning rules.
    Returns dict: {kind: 'missing'|'numeric'|'text', num: float|None, text: str|None, unit_hint: str, warning: str|None}
    """
    if raw is None:
        return {"kind": "missing", "num": None, "text": None, "unit_hint": "", "warning": None}

    s = str(raw).strip()
    if s.lower() in MISSING_STRINGS:
        return {"kind": "missing", "num": None, "text": None, "unit_hint": "", "warning": None}

    unit_hint = ""
    work = s

    # Percentage
    if work.endswith("%"):
        unit_hint = "%"
        work = work[:-1].strip()
    else:
        m_pre = CURRENCY_PREFIX_RE.match(work)
        if m_pre:
            tok = m_pre.group(1)
            unit_hint = "₹" if tok in ("₹", "rs", "rs.", "Rs", "Rs.") else tok.upper()
            work = work[m_pre.end():].strip()
        else:
            m_suf = CURRENCY_SUFFIX_RE.search(work)
            if m_suf:
                tok = m_suf.group(1)
                unit_hint = "₹" if tok.lower().startswith("rs") or tok == "₹" else tok.upper()
                work = work[:m_suf.start()].strip()

    # Normalize internal spacing around sign and Indian/International commas
    num_candidate = re.sub(r"^\-\s+", "-", work).replace(",", "").replace(" ", "")
    if re.fullmatch(r"[+-]?(?:\d+\.?\d*|\.\d+)", num_candidate):
        try:
            val = float(num_candidate)
            return {"kind": "numeric", "num": val, "text": None, "unit_hint": unit_hint, "warning": None}
        except ValueError:
            pass

    return {"kind": "text", "num": None, "text": s, "unit_hint": "", "warning": None}


def clean_date_value(raw: str) -> Tuple[str, Optional[str]]:
    """Parse common date formats into ISO YYYY-MM-DD cleanly. Blank -> ('', None)."""
    s = db.clean_str(raw)
    if not s or s.lower() in MISSING_STRINGS or s.lower() in {"present", "current", "incumbent", "ongoing", "till date"}:
        return "", None

    for fmt in (
        "%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d",
        "%d %b %Y", "%d %B %Y", "%b %d, %Y", "%B %d, %Y",
        "%d-%b-%Y", "%d-%b-%y", "%m/%d/%Y", "%Y",
    ):
        try:
            dt = datetime.strptime(s, fmt)
            return dt.strftime("%Y-%m-%d"), None
        except ValueError:
            continue

    return s, f"Unrecognized date format '{s}' preserved as text"


def parse_period_token(token: str) -> Optional[Tuple[str, int]]:
    """
    If token is a standalone period (year, FY, survey round, census), return (label, sort_key).
    """
    s = db.clean_str(token)
    if not s:
        return None

    # 1951 or (2024)
    m = re.fullmatch(r"\(?((?:19|20)\d{2})\)?", s)
    if m:
        yr = int(m.group(1))
        return m.group(1), yr * 100

    # FY 2023-24 or 2023-24 or 2019–21
    m = re.fullmatch(r"(?:fy\s*)?((?:19|20)\d{2})\s*[-–/]\s*(\d{2,4})", s, re.IGNORECASE)
    if m:
        y1 = int(m.group(1))
        tail = m.group(2)
        y2 = int(tail) if len(tail) == 4 else int(str(y1)[:2] + tail)
        return s, y2 * 100 + 4

    # NFHS-5 or NFHS 5 (2019-21)
    m = re.fullmatch(r"nfhs[\s\-]*(\d+)(?:\s*\(([^)]+)\))?", s, re.IGNORECASE)
    if m:
        rnd = int(m.group(1))
        paren = m.group(2)
        if paren:
            ym = re.search(r"((?:19|20)\d{2})\s*[-–/]\s*(\d{2,4})", paren)
            if ym:
                y1 = int(ym.group(1))
                tail = ym.group(2)
                y2 = int(tail) if len(tail) == 4 else int(str(y1)[:2] + tail)
                return s, y2 * 100 + rnd
        sort_val = NFHS_ROUND_SORT.get(rnd, 199000 + rnd * 500 + rnd)
        return s, sort_val

    # Census 2011
    m = re.fullmatch(r"census[\s\-]*((?:19|20)\d{2})", s, re.IGNORECASE)
    if m:
        yr = int(m.group(1))
        return s, yr * 100

    # Q1 2024 / Q4 FY24
    m = re.fullmatch(r"q([1-4])[\s\-]*(?:fy\s*)?((?:19|20)?\d{2})", s, re.IGNORECASE)
    if m:
        q = int(m.group(1))
        yr_raw = m.group(2)
        yr = int(yr_raw) if len(yr_raw) == 4 else 2000 + int(yr_raw)
        return s, yr * 100 + q

    return None


def split_indicator_and_period(header: str) -> Tuple[str, Optional[str], int]:
    """
    Split Format C/E header like 'Population 2011' or 'Stunting NFHS 5 (2019-21)' or 'GSDP FY 2023-24'.
    Returns (base_indicator_name, period_label_or_None, period_sort).
    """
    h = db.clean_str(header)
    if not h:
        return "", None, 0

    # 1. Trailing NFHS round with optional (YYYY-YY)
    m = re.match(r"^(.*?)\s+(nfhs[\s\-]*\d+(?:\s*\([^)]+\))?)$", h, re.IGNORECASE)
    if m and db.clean_str(m.group(1)):
        p = parse_period_token(m.group(2))
        if p:
            return db.clean_str(m.group(1)).rstrip("-–:"), p[0], p[1]

    # 2. Trailing FY / dual year: 'GDP FY 2023-24', 'GDP 2023–24'
    m = re.match(r"^(.*?)\s+((?:fy\s*)?(?:19|20)\d{2}\s*[-–/]\s*\d{2,4})$", h, re.IGNORECASE)
    if m and db.clean_str(m.group(1)):
        p = parse_period_token(m.group(2))
        if p:
            return db.clean_str(m.group(1)).rstrip("-–:"), p[0], p[1]

    # 3. Trailing 4-digit year with optional parentheses: 'Population (2024)', 'Population 2024', 'Literacy_2011'
    m = re.match(r"^(.*?)[\s_\-]+\(?((?:19|20)\d{2})\)?$", h)
    if m and db.clean_str(m.group(1)):
        yr = int(m.group(2))
        return db.clean_str(m.group(1)).rstrip("-–:_"), m.group(2), yr * 100

    return h, None, 0


CATEGORICAL_COL_HINTS = {
    "party", "ruling party", "climate", "region", "zone", "classification",
    "government type", "type", "category", "tier", "grade", "status", "alliance",
}
DESCRIPTIVE_COL_HINTS = {
    "capital", "major rivers", "rivers", "river", "mountain ranges", "mountains",
    "landscape", "formation date", "state formation date", "history", "historical information",
    "facts", "interesting facts", "description", "notes", "remarks", "overview", "headquarters",
}


def infer_column_data_type(cleaned_cells: List[Dict[str, Any]], col_name: str = "") -> Tuple[str, str, List[str]]:
    """
    Determine whether column is 'numeric', 'categorical', or 'descriptive'.
    Also returns inferred unit and numeric warnings.
    """
    non_missing = [c for c in cleaned_cells if c["kind"] != "missing"]
    if not non_missing:
        return "numeric", "", []

    num_cells = [c for c in non_missing if c["kind"] == "numeric"]
    text_cells = [c for c in non_missing if c["kind"] == "text"]

    units = [c["unit_hint"] for c in num_cells if c["unit_hint"]]
    unit_hint = max(set(units), key=units.count) if units else ""

    if len(num_cells) >= len(non_missing) * 0.7 and len(num_cells) > 0:
        warnings = []
        for c in text_cells:
            warnings.append(f"Invalid numeric value '{c['text']}' skipped")
        return "numeric", unit_hint, warnings

    # Text column: categorical vs descriptive
    col_norm = db.indicator_slug(col_name)
    if col_norm in DESCRIPTIVE_COL_HINTS or any(h in col_norm for h in ("capital", "river", "mountain", "landscape", "fact", "history", "formation", "description")):
        return "descriptive", "", []
    if col_norm in CATEGORICAL_COL_HINTS or any(h in col_norm for h in ("party", "climate", "classification", "government type")):
        return "categorical", "", []

    distinct = {c["text"].lower() for c in text_cells if c["text"]}
    avg_len = sum(len(c["text"]) for c in text_cells) / max(1, len(text_cells))
    has_long_or_list = any("," in (c["text"] or "") or len(c["text"] or "") > 38 for c in text_cells)

    if not has_long_or_list and avg_len <= 24 and len(non_missing) >= 2:
        has_repeats = len(distinct) < len(non_missing) if len(non_missing) <= 5 else len(distinct) <= len(non_missing) * 0.55
        if has_repeats and len(distinct) <= 15:
            return "categorical", "", []
    return "descriptive", "", []


def _suggest_name_from_filename(filename: str, sheet_name: str = "") -> str:
    if sheet_name and sheet_name.lower() not in ("csv", "sheet1", "sheet 1", "data"):
        stem = sheet_name
    else:
        stem = Path(filename).stem
    stem = re.sub(r"(?:\s*-\s*copy(?:\s*\(\d+\))?|\s*\(\d+\))\s*$", "", stem, flags=re.IGNORECASE).strip()
    stem = re.sub(r"[_\-]+", " ", stem).strip()
    return stem.title() if stem.islower() else (stem or "Uploaded Indicator")


def _detect_location_columns(headers: List[str], sample_rows: List[List[str]], requested_geo: str) -> Dict[str, Any]:
    norm_headers = [db.norm_text(h) for h in headers]
    loc_col = -1
    state_col = -1
    geo_type = requested_geo

    # Check pipe-format 'District | State' or 'Constituency | State' first
    pipe_header_idx = next(
        (i for i, h in enumerate(headers) if "|" in h and any(k in h.lower() for k in ("district", "constituency", "pc"))),
        -1,
    )
    if pipe_header_idx >= 0:
        loc_col = pipe_header_idx
        if geo_type == "auto":
            hdr_l = headers[pipe_header_idx].lower()
            geo_type = "constituencies" if ("constituency" in hdr_l or "pc" in hdr_l) else "districts"
        return {"geo_type": geo_type, "loc_col": loc_col, "state_col": -1, "is_pipe_district": True}

    dist_idx = next((i for i, nh in enumerate(norm_headers) if nh in DIST_COL_HINTS), -1)
    ac_idx = next((i for i, nh in enumerate(norm_headers) if nh in AC_COL_HINTS), -1)
    ac_no_idx = next(
        (
            i for pref in ("ac no", "ac number", "constituency no", "constituency number", "seat no")
            for i, nh in enumerate(norm_headers)
            if nh == pref
        ),
        -1,
    )
    pc_idx = next((i for i, nh in enumerate(norm_headers) if nh in PC_COL_HINTS), -1)
    st_idx = next((i for i, nh in enumerate(norm_headers) if nh in STATE_COL_HINTS), -1)

    if geo_type == "auto":
        if ac_idx >= 0:
            geo_type = "assembly"
        elif pc_idx >= 0:
            geo_type = "constituencies"
        elif dist_idx >= 0:
            geo_type = "districts"
        else:
            # Also sniff pipe cells in col 0
            if sample_rows and any("|" in (r[0] if r else "") for r in sample_rows[:10]):
                geo_type = "districts"
            else:
                geo_type = "states"

    ac_no_col = -1
    if geo_type == "states":
        loc_col = st_idx if st_idx >= 0 else next((i for i, nh in enumerate(norm_headers) if nh in {"name", "location", "place"}), 0)
        state_col = -1
    elif geo_type == "districts":
        loc_col = dist_idx if dist_idx >= 0 else 0
        state_col = st_idx if (st_idx >= 0 and st_idx != loc_col) else -1
    elif geo_type == "assembly":
        loc_col = ac_idx if ac_idx >= 0 else (pc_idx if pc_idx >= 0 else (ac_no_idx if ac_no_idx >= 0 else 0))
        state_col = st_idx if (st_idx >= 0 and st_idx != loc_col) else -1
        ac_no_col = ac_no_idx if (ac_no_idx >= 0 and ac_no_idx != loc_col and ac_no_idx != state_col) else -1
    else:
        loc_col = pc_idx if pc_idx >= 0 else 0
        state_col = st_idx if (st_idx >= 0 and st_idx != loc_col) else -1

    is_pipe_district = geo_type in ("districts", "constituencies", "assembly") and state_col == -1 and any(
        "|" in (r[loc_col] if loc_col < len(r) else "") for r in sample_rows[:15]
    )

    return {
        "geo_type": geo_type,
        "loc_col": loc_col,
        "state_col": state_col,
        "ac_no_col": ac_no_col,
        "is_pipe_district": is_pipe_district,
    }


def _phonetic_norm(text: str) -> str:
    s = db.norm_text(text)
    if not s:
        return ""
    s = s.replace("ay", "ai").replace("y", "i").replace("ee", "i").replace("oo", "u").replace("aa", "a")
    s = s.replace("dh", "d").replace("bh", "b").replace("gh", "g").replace("kh", "k").replace("sh", "s").replace("ph", "f").replace("w", "v")
    return re.sub(r"(.)\1+", r"\1", s)


def _constituency_alias_geo(geo_type: str, period_sort: int = 0) -> str:
    if geo_type == "constituencies" and 0 < period_sort <= 200899:
        return "constituencies_pre2008"
    return geo_type


def _state_scoped_suggestions(
    conn, geo_type: str, loc_text: str, state_text: str, limit: int = 3, alias_geo: str = ""
) -> List[Dict[str, str]]:
    if not state_text or geo_type not in ("districts", "constituencies", "assembly"):
        return []
    st_canon = _resolve_state_key(state_text)
    if not st_canon:
        return []
    eff_alias_geo = alias_geo or geo_type
    if geo_type == "constituencies" and eff_alias_geo == "constituencies_pre2008":
        rows = conn.execute(
            "SELECT id, name, parent_state FROM locations WHERE geo_type = 'constituencies' AND short_code = 'pre2008'"
        ).fetchall()
    elif geo_type == "constituencies":
        rows = conn.execute(
            "SELECT id, name, parent_state FROM locations WHERE geo_type = 'constituencies' AND short_code != 'pre2008'"
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT id, name, parent_state FROM locations WHERE geo_type = ?",
            (geo_type,),
        ).fetchall()
    q_norm = db.norm_text(loc_text)
    q_phon = _phonetic_norm(loc_text)
    scored = []
    for r in rows:
        parent_canon = db.canonical_state_key(r["parent_state"])
        is_ladakh_pc = geo_type == "constituencies" and st_canon == "ladakh" and db.norm_text(r["name"]) == "ladakh"
        if parent_canon != st_canon and not is_ladakh_pc:
            continue
        r_norm = db.norm_text(r["name"])
        r_phon = _phonetic_norm(r["name"])
        s1 = difflib.SequenceMatcher(None, q_norm, r_norm).ratio()
        s2 = difflib.SequenceMatcher(None, q_phon, r_phon).ratio()
        score = max(s1, s2)
        if q_norm and (q_norm in r_norm or r_norm in q_norm):
            score = max(score, 0.88)
        if score >= 0.56:
            scored.append((score, r))
    scored.sort(key=lambda x: -x[0])
    return [{"id": r["id"], "label": f"{r['name']} ({r['parent_state']})"} for _, r in scored[:limit]]


def _match_location(
    conn,
    geo_type: str,
    raw_loc: str,
    raw_state: str,
    is_pipe_district: bool,
    location_overrides: Optional[Dict[str, str]] = None,
    period_sort: int = 0,
    ac_no_hint: str = "",
) -> Dict[str, Any]:
    loc_text = db.clean_str(raw_loc)
    state_text = db.clean_str(raw_state)
    alias_geo = _constituency_alias_geo(geo_type, period_sort)

    if is_pipe_district and "|" in loc_text and not state_text:
        parts = [p.strip() for p in loc_text.split("|", 1)]
        loc_text = parts[0]
        state_text = parts[1] if len(parts) > 1 else ""

    raw_key = f"{loc_text}|{state_text}" if state_text else loc_text
    if location_overrides and raw_key in location_overrides:
        override_id = location_overrides[raw_key]
        if override_id == "__SKIP__":
            return {"status": "skipped", "raw_key": raw_key, "loc_text": loc_text, "state_text": state_text}
        row = conn.execute("SELECT id, name, geo_type, parent_state FROM locations WHERE id = ?", (override_id,)).fetchone()
        if row:
            return {
                "status": "matched",
                "location_id": row["id"],
                "location_name": row["name"],
                "loc_geo_type": row["geo_type"],
                "raw_key": raw_key,
                "loc_text": loc_text,
                "state_text": state_text,
            }

    loc_norm = db.norm_text(loc_text)
    if not loc_norm:
        return {"status": "empty", "raw_key": raw_key, "loc_text": loc_text, "state_text": state_text}

    # National total check ('India', 'All India', 'Total')
    if loc_norm in db.INDIA_NATIONAL_ALIASES:
        return {
            "status": "matched",
            "location_id": "in:india",
            "location_name": "India",
            "loc_geo_type": "national",
            "raw_key": raw_key,
            "loc_text": loc_text,
            "state_text": state_text,
        }

    if geo_type == "states":
        canon = db.canonical_state_key(loc_text)
        for cand in (canon, loc_norm):
            row = conn.execute(
                """
                SELECT l.id, l.name, l.geo_type FROM location_aliases a
                JOIN locations l ON l.id = a.location_id
                WHERE a.geo_type = 'states' AND a.alias_norm = ?
                """,
                (cand,),
            ).fetchone()
            if row:
                return {
                    "status": "matched",
                    "location_id": row["id"],
                    "location_name": row["name"],
                    "loc_geo_type": row["geo_type"],
                    "raw_key": raw_key,
                    "loc_text": loc_text,
                    "state_text": state_text,
                }
        suggestions = _state_scoped_suggestions(conn, geo_type, loc_text, state_text, limit=3)
        return {"status": "unmatched", "raw_key": raw_key, "loc_text": loc_text, "state_text": state_text, "candidates": suggestions}

    # Districts / Constituencies / Assembly
    explicit_valid_state = False
    if state_text:
        st_canon = _resolve_state_key(state_text)
        explicit_valid_state = st_canon in KNOWN_STATE_KEYS
        if geo_type == "assembly" and ac_no_hint:
            try:
                ac_no_int = int(float(str(ac_no_hint).strip()))
            except Exception:
                ac_no_int = 0
            if ac_no_int > 0:
                row_acno = conn.execute(
                    """
                    SELECT l.id, l.name, l.geo_type FROM location_aliases a
                    JOIN locations l ON l.id = a.location_id
                    WHERE a.geo_type = 'assembly' AND a.alias_norm = ?
                    """,
                    (f"acno:{ac_no_int}|{st_canon}",),
                ).fetchone()
                if row_acno:
                    return {
                        "status": "matched",
                        "location_id": row_acno["id"],
                        "location_name": row_acno["name"],
                        "loc_geo_type": row_acno["geo_type"],
                        "alias_geo": alias_geo,
                        "raw_key": raw_key,
                        "loc_text": loc_text,
                        "state_text": state_text,
                    }
        cand_norms = [loc_norm]
        if geo_type == "assembly":
            stripped = re.sub(r"\s+(?:sc|st|bl)$", "", loc_norm).strip()
            if stripped and stripped != loc_norm:
                cand_norms.append(stripped)
        for c_norm in cand_norms:
            row = conn.execute(
                """
                SELECT l.id, l.name, l.geo_type FROM location_aliases a
                JOIN locations l ON l.id = a.location_id
                WHERE a.geo_type = ? AND a.alias_norm = ?
                """,
                (alias_geo, f"{c_norm}|{st_canon}"),
            ).fetchone()
            if row:
                return {
                    "status": "matched",
                    "location_id": row["id"],
                    "location_name": row["name"],
                    "loc_geo_type": row["geo_type"],
                    "alias_geo": alias_geo,
                    "raw_key": raw_key,
                    "loc_text": loc_text,
                    "state_text": state_text,
                }
        if explicit_valid_state:
            # State/UT was explicitly provided & valid: never silently match a location from another state
            suggestions = _state_scoped_suggestions(conn, geo_type, loc_text, state_text, limit=3, alias_geo=alias_geo)
            return {"status": "unmatched", "alias_geo": alias_geo, "raw_key": raw_key, "loc_text": loc_text, "state_text": state_text, "candidates": suggestions}

    # Try unique alias lookup
    row = conn.execute(
        """
        SELECT l.id, l.name, l.geo_type FROM location_aliases a
        JOIN locations l ON l.id = a.location_id
        WHERE a.geo_type = ? AND a.alias_norm = ?
        """,
        (alias_geo, loc_norm),
    ).fetchone()
    if row:
        return {
            "status": "matched",
            "location_id": row["id"],
            "location_name": row["name"],
            "loc_geo_type": row["geo_type"],
            "alias_geo": alias_geo,
            "raw_key": raw_key,
            "loc_text": loc_text,
            "state_text": state_text,
        }

    # Check if ambiguous across states
    sc_filter = "AND short_code = 'pre2008'" if alias_geo == "constituencies_pre2008" else ("AND short_code != 'pre2008'" if geo_type == "constituencies" else "")
    cands = conn.execute(
        f"""
        SELECT id, name, parent_state FROM locations
        WHERE geo_type = ? {sc_filter} AND LOWER(name) = LOWER(?)
        """,
        (geo_type, loc_text),
    ).fetchall()
    if len(cands) <= 1 and loc_norm:
        cands = conn.execute(
            """
            SELECT DISTINCT l.id, l.name, l.parent_state FROM location_aliases a
            JOIN locations l ON l.id = a.location_id
            WHERE a.geo_type = ? AND a.alias_norm LIKE ?
            """,
            (alias_geo, f"{loc_norm}|%"),
        ).fetchall()
    if len(cands) > 1:
        return {
            "status": "ambiguous",
            "alias_geo": alias_geo,
            "raw_key": raw_key,
            "loc_text": loc_text,
            "state_text": state_text,
            "candidates": [{"id": c["id"], "label": f"{c['name']} ({c['parent_state']})"} for c in cands],
        }

    # State-scoped phonetic/fuzzy suggestions when state is known
    suggestions = _state_scoped_suggestions(conn, geo_type, loc_text, state_text, limit=3, alias_geo=alias_geo)
    return {"status": "unmatched", "alias_geo": alias_geo, "raw_key": raw_key, "loc_text": loc_text, "state_text": state_text, "candidates": suggestions}


def _find_matching_indicator(
    conn,
    geo_type: str,
    col_name: str,
    data_type: str,
    unit: str,
    indicator_overrides: Optional[Dict[str, Any]] = None,
    variant_key: str = "",
) -> Dict[str, Any]:
    """
    Implements Section 7 automatic matching rules:
    1. Explicit user override for this session
    2. Saved column mapping in indicator_column_mappings
    3. Exact normalized slug + geo_type + compatible data_type
    4. Similar name suggestion (ambiguous -> let user merge/create/skip)
    """
    col_norm = db.indicator_slug(col_name)
    if indicator_overrides and col_name in indicator_overrides:
        ov = indicator_overrides[col_name]
        action = ov.get("action")
        if action == "skip":
            return {"match_type": "skip", "indicator_id": None, "indicator_name": col_name}
        if action == "merge" and ov.get("target_indicator_id"):
            row = conn.execute(
                """
                SELECT i.*, c.name AS category_name FROM indicators i
                LEFT JOIN categories c ON c.id = i.category_id
                WHERE i.id = ?
                """,
                (int(ov["target_indicator_id"]),),
            ).fetchone()
            if row:
                return {
                    "match_type": "user_merged",
                    "indicator_id": row["id"],
                    "indicator_name": row["name"],
                    "category_name": row["category_name"] or "Other",
                    "unit": row["unit"],
                    "data_type": row["data_type"],
                }
        if action == "new":
            return {
                "match_type": "new",
                "indicator_id": None,
                "indicator_name": ov.get("new_name") or col_name,
            }

    # Check remembered mapping
    mapped = conn.execute(
        """
        SELECT i.*, c.name AS category_name FROM indicator_column_mappings m
        JOIN indicators i ON i.id = m.indicator_id
        LEFT JOIN categories c ON c.id = i.category_id
        WHERE m.geo_type = ? AND m.column_norm = ?
        """,
        (geo_type, col_norm),
    ).fetchone()
    if mapped:
        return {
            "match_type": "remembered",
            "indicator_id": mapped["id"],
            "indicator_name": mapped["name"],
            "category_name": mapped["category_name"] or "Other",
            "unit": mapped["unit"],
            "data_type": mapped["data_type"],
        }

    # Exact slug match within same geo_type & compatible data_type
    exact = conn.execute(
        """
        SELECT i.*, c.name AS category_name FROM indicators i
        LEFT JOIN categories c ON c.id = i.category_id
        WHERE i.geo_type = ? AND i.slug = ? AND i.data_type = ?
        """,
        (geo_type, col_norm, data_type),
    ).fetchone()
    if exact:
        # Check unit compatibility: avoid merging wildly incompatible units silently if both specified
        existing_u = (exact["unit"] or "").strip().lower()
        incoming_u = (unit or "").strip().lower()
        pct_mismatch = (existing_u == "%") != (incoming_u == "%")
        if pct_mismatch or (existing_u and incoming_u and existing_u != incoming_u and not ({existing_u, incoming_u} <= {"₹", "rs", "inr"})):
            return {
                "match_type": "ambiguous",
                "indicator_id": exact["id"],
                "indicator_name": exact["name"],
                "candidates": [{"id": exact["id"], "name": f"{exact['name']} ({exact['unit']})", "category": exact["category_name"] or "Other"}],
                "reason": f"Unit mismatch: existing '{exact['unit']}' vs incoming '{unit}'",
            }
        return {
            "match_type": "exact",
            "indicator_id": exact["id"],
            "indicator_name": exact["name"],
            "category_name": exact["category_name"] or "Other",
            "unit": exact["unit"],
            "data_type": exact["data_type"],
        }

    # Fuzzy similarity suggestions (do NOT auto-merge; expose candidate for user choice!)
    col_tokens = set(col_norm.split())
    if col_tokens:
        existing_rows = conn.execute(
            """
            SELECT i.id, i.name, i.slug, i.unit, i.data_type, c.name AS category_name
            FROM indicators i
            LEFT JOIN categories c ON c.id = i.category_id
            WHERE i.geo_type = ? AND i.data_type = ?
            """,
            (geo_type, data_type),
        ).fetchall()
        similar = []
        for er in existing_rows:
            if variant_key in ("urban", "rural") and f"({variant_key})" not in (er["name"] or "").lower():
                continue
            er_tokens = set((er["slug"] or "").split())
            if not er_tokens:
                continue
            overlap = len(col_tokens & er_tokens) / len(col_tokens | er_tokens)
            if overlap >= 0.34 or col_norm in er["slug"] or er["slug"] in col_norm:
                similar.append((overlap, {"id": er["id"], "name": er["name"], "unit": er["unit"], "category": er["category_name"] or "Other"}))
        if similar:
            similar.sort(key=lambda x: -x[0])
            cands = [x[1] for x in similar]
            return {
                "match_type": "ambiguous",
                "indicator_id": None,
                "indicator_name": col_name,
                "candidates": cands,
                "reason": "Similar existing indicator found; confirm whether to attach or create new.",
            }

    return {"match_type": "new", "indicator_id": None, "indicator_name": col_name}


def _clean_unit_value(raw: Any) -> str:
    """Return a clean unit string from a Unit column cell, or '' for blank/missing tokens."""
    val = db.clean_str(raw)
    if not val or val.lower() in MISSING_STRINGS:
        return ""
    return val


def _resolve_unit_and_format(
    cfg: Dict[str, Any],
    explicit_unit: str,
    unit_hint: str,
    dtype: str,
) -> Tuple[str, str, bool]:
    """Resolve final unit, default display_format, and whether unit was explicitly supplied."""
    cfg_unit = cfg.get("unit")
    clean_explicit = _clean_unit_value(explicit_unit)
    if cfg_unit is not None:
        unit_final = db.clean_str(cfg_unit)
        is_explicit = True
    elif clean_explicit:
        unit_final = clean_explicit
        is_explicit = True
    else:
        unit_final = unit_hint or ""
        is_explicit = False
    fmt_default = (
        "percent"
        if (dtype == "numeric" and unit_final == "%")
        else ("currency" if (dtype == "numeric" and unit_final in {"₹", "USD", "EUR"}) else "auto")
    )
    fmt_final = cfg.get("display_format") or fmt_default
    return unit_final, fmt_final, is_explicit


def analyze_and_preview_import(
    filename: str,
    raw_bytes: bytes,
    options: Optional[Dict[str, Any]] = None,
    commit: bool = False,
) -> Dict[str, Any]:
    opts = options or {}
    sheet_name = opts.get("sheet_name") or None
    requested_geo = opts.get("geo_type") or "auto"
    common_period_raw = db.clean_str(opts.get("common_period") or "")
    single_indicator_override = db.clean_str(opts.get("indicator_name") or "")
    category_name = db.clean_str(opts.get("category_name") or "") or "Other"
    source_name = db.clean_str(opts.get("source") or "")
    data_status = db.clean_str(opts.get("data_status") or "actual") or "actual"
    conflict_mode = opts.get("conflict_mode") or "keep"  # 'keep' | 'update' | 'review'
    conflict_decisions = opts.get("conflict_decisions") or {}  # key -> 'keep'|'update'
    indicator_overrides = opts.get("indicator_overrides") or {}
    location_overrides = opts.get("location_overrides") or {}
    remember_aliases = bool(opts.get("remember_aliases", True))
    remember_indicator_map = bool(opts.get("remember_indicator_mappings", True))
    column_configs = opts.get("column_configs") or {}  # col_name -> {unit, data_type, category_name}
    role_mapping_opts = opts.get("role_mapping") or {}
    derive_seat_summary = bool(opts.get("derive_seat_summary", True))
    import_mode_opt = opts.get("import_mode") or "auto"

    rows = read_table_from_bytes(filename, raw_bytes, sheet_name=sheet_name)
    if len(rows) < 2:
        raise ValueError("File must contain a header row and at least one data row.")

    headers = rows[0]
    data_rows = rows[1:]
    norm_headers = [db.norm_text(h) for h in headers]

    loc_info = _detect_location_columns(headers, data_rows, requested_geo)
    geo_type = loc_info["geo_type"]
    loc_col = loc_info["loc_col"]
    state_col = loc_info["state_col"]
    ac_no_col = loc_info.get("ac_no_col", -1)
    is_pipe_district = loc_info["is_pipe_district"]

    # Identify special metadata columns if Format D, Format U, or Format G
    start_date_col = next((i for i, nh in enumerate(norm_headers) if nh in START_DATE_HEADERS), -1)
    end_date_col = next((i for i, nh in enumerate(norm_headers) if nh in END_DATE_HEADERS), -1)
    period_col = next((i for i, nh in enumerate(norm_headers) if nh in PERIOD_HEADERS), -1)
    ind_col = next(
        (
            i for i, nh in enumerate(norm_headers)
            if nh in INDICATOR_HEADERS or nh.endswith((" indicator", " indicators"))
        ),
        -1,
    )
    val_col = next((i for i, nh in enumerate(norm_headers) if nh in VALUE_HEADERS), -1)
    urban_col = next((i for i, nh in enumerate(norm_headers) if nh in URBAN_HEADERS), -1)
    rural_col = next((i for i, nh in enumerate(norm_headers) if nh in RURAL_HEADERS), -1)
    total_col = next((i for i, nh in enumerate(norm_headers) if nh in TOTAL_HEADERS), -1)
    if urban_col < 0:
        urban_col = next((i for i, nh in enumerate(norm_headers) if nh.startswith("urban ") and "urbaniz" not in nh and "urbanis" not in nh), -1)
    if rural_col < 0:
        rural_col = next((i for i, nh in enumerate(norm_headers) if nh.startswith("rural ")), -1)
    if total_col < 0 and (urban_col >= 0 or rural_col >= 0):
        total_col = next((i for i, nh in enumerate(norm_headers) if nh.startswith("total ") and not nh.startswith("total row")), -1)
    unit_col = next((i for i, nh in enumerate(norm_headers) if nh in UNIT_HEADERS), -1)
    src_col = next((i for i, nh in enumerate(norm_headers) if nh in SOURCE_HEADERS), -1)
    cat_col = next((i for i, nh in enumerate(norm_headers) if nh in CATEGORY_HEADERS), -1)
    status_col = next((i for i, nh in enumerate(norm_headers) if nh in STATUS_HEADERS), -1)

    ignore_cols = {loc_col}
    if state_col >= 0:
        ignore_cols.add(state_col)
    if ac_no_col >= 0:
        ignore_cols.add(ac_no_col)

    sheet_explicit_unit = ""
    if unit_col >= 0:
        sheet_explicit_unit = next(
            (u for u in (_clean_unit_value(r[unit_col] if unit_col < len(r) else "") for r in data_rows) if u),
            "",
        )

    # Fallback inference for non-standard indicator column names when Urban/Rural/Total columns are present
    if ind_col < 0 and (urban_col >= 0 or rural_col >= 0):
        used_u = set(ignore_cols) | {
            c for c in (period_col, urban_col, rural_col, total_col, unit_col, src_col, cat_col, status_col) if c >= 0
        }
        cand_cols = [
            i for i in range(len(headers))
            if i not in used_u and norm_headers[i] not in {"code", "id", "sno", "sr no", "sl no"}
        ]
        if len(cand_cols) == 1:
            samples_c = [clean_cell_value(r[cand_cols[0]] if cand_cols[0] < len(r) else "") for r in data_rows[:40]]
            text_cnt = sum(1 for c in samples_c if c["kind"] == "text")
            non_miss = sum(1 for c in samples_c if c["kind"] != "missing")
            if non_miss > 0 and text_cnt >= non_miss * 0.6:
                ind_col = cand_cols[0]

    # Single-indicator Format U when sheet has Location + Urban/Rural (+ optional Total/Year) and no indicator column
    single_u_mode = False
    if ind_col < 0 and val_col < 0 and (urban_col >= 0 or rural_col >= 0):
        used_su = set(ignore_cols) | {
            c for c in (period_col, urban_col, rural_col, total_col, unit_col, src_col, cat_col, status_col) if c >= 0
        }
        leftover_cols = [
            i for i in range(len(headers))
            if i not in used_su and norm_headers[i] not in {"code", "id", "sno", "sr no", "sl no"}
        ]
        if not leftover_cols:
            single_u_mode = True

    acno_hint_by_pair: Dict[Tuple[str, str], str] = {}
    if geo_type == "assembly" and ac_no_col >= 0:
        for r in data_rows:
            rl = db.clean_str(r[loc_col] if loc_col < len(r) else "")
            rs = db.clean_str(r[state_col] if (state_col >= 0 and state_col < len(r)) else "")
            ano = db.clean_str(r[ac_no_col] if ac_no_col < len(r) else "")
            if rl and ano:
                acno_hint_by_pair.setdefault((rl, rs), ano)

    saved_seat_roles: Dict[str, str] = {}
    if geo_type in ("constituencies", "assembly"):
        with db.db_session() as rconn:
            saved_seat_roles = _load_seat_role_mappings(rconn)

    # Check if this is a Multi-Row Seat Candidates upload (multiple candidate rows per constituency/year)
    is_multi_row_seat = False
    seat_role_columns: List[Dict[str, Any]] = []
    parsed_seat_candidates: List[Dict[str, Any]] = []
    suggested_period = _suggest_period_from_filename(filename, sheet_name or "")

    if geo_type in ("constituencies", "assembly") and start_date_col < 0 and end_date_col < 0 and ind_col < 0 and import_mode_opt != "standard":
        skip_seat_cols = set(ignore_cols) | ({period_col} if period_col >= 0 else set()) | ({src_col} if src_col >= 0 else set())
        has_winner_runner_cols = any(nh.startswith("winner ") or nh.startswith("runner up ") for nh in norm_headers)
        detected_roles_by_idx: Dict[int, str] = {}
        for i, h in enumerate(headers):
            if i in skip_seat_cols:
                continue
            r_guess = _infer_seat_role(h, saved_seat_roles, role_mapping_opts)
            detected_roles_by_idx[i] = r_guess

        seen_loc_keys = set()
        has_dup_seat_rows = False
        for row in data_rows[:600]:
            rl = db.norm_text(row[loc_col] if loc_col < len(row) else "")
            if not rl:
                continue
            rs = _resolve_state_key(row[state_col] if (state_col >= 0 and state_col < len(row)) else "")
            rp = db.clean_str(row[period_col] if (period_col >= 0 and period_col < len(row)) else common_period_raw) or suggested_period or "Static"
            k_dup = (rl, rs, rp)
            if k_dup in seen_loc_keys:
                has_dup_seat_rows = True
                break
            seen_loc_keys.add(k_dup)

        has_cand_or_party = any(v in ("candidate_name", "party_name", "party_code") for v in detected_roles_by_idx.values())
        if import_mode_opt == "seat_candidates" or (has_dup_seat_rows and has_cand_or_party and not has_winner_runner_cols):
            is_multi_row_seat = True
            for i, h in enumerate(headers):
                if i in skip_seat_cols:
                    continue
                samples = [db.clean_str(r[i]) for r in data_rows[:3] if i < len(r) and db.clean_str(r[i])]
                seat_role_columns.append({
                    "col_idx": i,
                    "header": h,
                    "role": detected_roles_by_idx.get(i, ""),
                    "samples": samples[:2],
                })

    # ---------- Detect Format (Multi-Row Seat -> G -> D -> A -> C/E -> B/F) ----------
    warnings: List[str] = []
    detected_format = "Format B — Multiple Indicators"
    parsed_observations: List[Dict[str, Any]] = []
    parsed_historical: List[Dict[str, Any]] = []
    indicator_specs: Dict[str, Dict[str, Any]] = {}

    if is_multi_row_seat:
        detected_format = "Format S — Multi-Row Seat Candidates"
        role_col_idx: Dict[str, int] = {}
        for col_info in seat_role_columns:
            rk = col_info["role"]
            if rk and rk != "__IGNORE__" and rk not in role_col_idx:
                role_col_idx[rk] = col_info["col_idx"]

        common_p_parsed = parse_period_token(common_period_raw) if common_period_raw else None
        common_p_label = common_p_parsed[0] if common_p_parsed else (common_period_raw or "Static")
        common_p_sort = common_p_parsed[1] if common_p_parsed else 0

        def _get_role_text(r: List[str], rk: str) -> str:
            ci = role_col_idx.get(rk, -1)
            return db.clean_str(r[ci]) if (ci >= 0 and ci < len(r)) else ""

        def _get_role_num(r: List[str], rk: str) -> Optional[float]:
            txt = _get_role_text(r, rk)
            if not txt:
                return None
            c = clean_cell_value(txt)
            return float(c["num"]) if c["kind"] == "numeric" and c["num"] is not None else None

        for row in data_rows:
            raw_loc = row[loc_col] if loc_col < len(row) else ""
            raw_st = row[state_col] if (state_col >= 0 and state_col < len(row)) else ""
            if not db.clean_str(raw_loc):
                continue
            cand = _get_role_text(row, "candidate_name")
            pname = _get_role_text(row, "party_name")
            pcode = _get_role_text(row, "party_code")
            if not cand and not pname and not pcode:
                continue

            p_raw = row[period_col] if (period_col >= 0 and period_col < len(row)) else common_period_raw
            p_parsed = parse_period_token(p_raw) if p_raw else None
            p_label = p_parsed[0] if p_parsed else (db.clean_str(p_raw) or common_p_label)
            p_sort = p_parsed[1] if p_parsed else (common_p_sort if not p_raw else 0)
            row_src = (row[src_col] if (src_col >= 0 and src_col < len(row)) else "") or source_name

            votes_f = _get_role_num(row, "votes")
            age_f = _get_role_num(row, "age")
            pos_f = _get_role_num(row, "position")
            tvv_f = _get_role_num(row, "total_valid_votes")
            elec_f = _get_role_num(row, "electors")
            vs_f = _get_role_num(row, "vote_share_pct")
            to_f = _get_role_num(row, "turnout_pct")

            parsed_seat_candidates.append({
                "raw_loc": raw_loc,
                "raw_state": raw_st,
                "period_label": p_label,
                "period_sort": p_sort,
                "candidate_name": cand or pname or pcode,
                "party_name": pname,
                "party_code": pcode,
                "party_symbol": _get_role_text(row, "party_symbol"),
                "gender": _get_role_text(row, "gender"),
                "social_category": _get_role_text(row, "social_category"),
                "age": int(round(age_f)) if age_f is not None else None,
                "votes": int(round(votes_f)) if votes_f is not None else None,
                "vote_share_pct": round(vs_f, 2) if vs_f is not None else None,
                "total_valid_votes": int(round(tvv_f)) if tvv_f is not None else None,
                "electors": int(round(elec_f)) if elec_f is not None else None,
                "turnout_pct": round(to_f, 2) if to_f is not None else None,
                "rank_pos": int(round(pos_f)) if pos_f is not None and pos_f > 0 else 0,
                "constituency_type": _get_role_text(row, "constituency_type"),
                "source": row_src,
            })

    elif start_date_col >= 0 or end_date_col >= 0:
        # Format G — Historical records
        detected_format = "Format G — Historical Records"
        used = set(ignore_cols)
        if start_date_col >= 0:
            used.add(start_date_col)
        if end_date_col >= 0:
            used.add(end_date_col)
        if src_col >= 0:
            used.add(src_col)
        remaining_cols = [i for i in range(len(headers)) if i not in used]
        if not remaining_cols:
            raise ValueError("Historical table needs at least one person/event/title column.")

        entity_col = next(
            (i for i in remaining_cols if db.norm_text(headers[i]) in HISTORICAL_ENTITY_HINTS),
            remaining_cols[0],
        )
        attr_cols = [i for i in remaining_cols if i != entity_col]
        hist_ind_name = single_indicator_override or (
            headers[entity_col] if headers[entity_col].lower() not in ("name", "person", "title")
            else _suggest_name_from_filename(filename, sheet_name or "")
        )
        cfg_hist = column_configs.get(hist_ind_name, {})
        indicator_specs[hist_ind_name] = {
            "col_name": hist_ind_name,
            "short_name": db.clean_str(cfg_hist.get("short_name") or opts.get("short_name") or ""),
            "data_type": cfg_hist.get("data_type") or "historical",
            "display_format": cfg_hist.get("display_format") or "auto",
            "unit": cfg_hist.get("unit") if cfg_hist.get("unit") is not None else "",
            "category_name": cfg_hist.get("category_name") or (category_name if category_name != "Other" else "Politics"),
            "periods": [],
        }

        for r_idx, row in enumerate(data_rows, start=2):
            raw_loc = row[loc_col] if loc_col < len(row) else ""
            raw_st = row[state_col] if (state_col >= 0 and state_col < len(row)) else ""
            title = row[entity_col] if entity_col < len(row) else ""
            if not db.clean_str(raw_loc) or not db.clean_str(title):
                continue
            sd_raw = row[start_date_col] if (start_date_col >= 0 and start_date_col < len(row)) else ""
            ed_raw = row[end_date_col] if (end_date_col >= 0 and end_date_col < len(row)) else ""
            sd_iso, w1 = clean_date_value(sd_raw)
            ed_iso, w2 = clean_date_value(ed_raw)
            if w1:
                warnings.append(f"Row {r_idx}: {w1}")
            if w2:
                warnings.append(f"Row {r_idx}: {w2}")

            attrs = {}
            for ac in attr_cols:
                av = row[ac] if ac < len(row) else ""
                if db.clean_str(av) != "":
                    attrs[headers[ac]] = db.clean_str(av)
            row_src = (row[src_col] if (src_col >= 0 and src_col < len(row)) else "") or source_name
            parsed_historical.append({
                "raw_loc": raw_loc,
                "raw_state": raw_st,
                "indicator_key": hist_ind_name,
                "record_title": db.clean_str(title),
                "attributes": attrs,
                "start_date": sd_iso,
                "end_date": ed_iso,
                "source": row_src,
            })

    elif (ind_col >= 0 and (urban_col >= 0 or rural_col >= 0)) or (ind_col >= 0 and val_col < 0 and total_col >= 0) or single_u_mode:
        # Format U — State/Location | Indicators | Urban | Rural | Total | Year
        detected_format = (
            "Format U — Single Indicator + Urban/Rural/Total"
            if single_u_mode
            else "Format U — Indicator + Urban/Rural/Total"
        )
        single_u_ind_name = single_indicator_override or _suggest_name_from_filename(filename, sheet_name or "")
        sector_cols: List[Tuple[str, int]] = []
        if total_col >= 0:
            sector_cols.append(("total", total_col))
        if urban_col >= 0:
            sector_cols.append(("urban", urban_col))
        if rural_col >= 0:
            sector_cols.append(("rural", rural_col))

        grouped_sector_cells: Dict[Tuple[str, str], List[Dict[str, Any]]] = {}
        raw_u_records: List[Dict[str, Any]] = []
        sector_has_data: Dict[Tuple[str, str], bool] = {}

        for row in data_rows:
            raw_loc = row[loc_col] if loc_col < len(row) else ""
            raw_st = row[state_col] if (state_col >= 0 and state_col < len(row)) else ""
            ind_name = single_u_ind_name if single_u_mode else db.clean_str(row[ind_col] if ind_col < len(row) else "")
            if not db.clean_str(raw_loc) or not ind_name:
                continue
            p_raw = row[period_col] if (period_col >= 0 and period_col < len(row)) else common_period_raw
            p_parsed = parse_period_token(p_raw) if p_raw else None
            p_label = p_parsed[0] if p_parsed else (db.clean_str(p_raw) or "Static")
            p_sort = p_parsed[1] if p_parsed else 0
            row_unit = _clean_unit_value(row[unit_col] if (unit_col >= 0 and unit_col < len(row)) else "")
            row_src = (row[src_col] if (src_col >= 0 and src_col < len(row)) else "") or source_name
            row_cat = (row[cat_col] if (cat_col >= 0 and cat_col < len(row)) else "") or category_name
            row_stat = (row[status_col] if (status_col >= 0 and status_col < len(row)) else "") or data_status

            for sector_key, col_idx in sector_cols:
                raw_val = row[col_idx] if col_idx < len(row) else ""
                cleaned = clean_cell_value(raw_val)
                pair_k = (ind_name, sector_key)
                grouped_sector_cells.setdefault(pair_k, []).append(cleaned)
                if cleaned["kind"] != "missing":
                    sector_has_data[pair_k] = True
                raw_u_records.append({
                    "raw_loc": raw_loc,
                    "raw_state": raw_st,
                    "base_ind": ind_name,
                    "sector_key": sector_key,
                    "period_label": p_label,
                    "period_sort": p_sort,
                    "cleaned": cleaned,
                    "unit": row_unit,
                    "source": row_src,
                    "category": row_cat,
                    "status": row_stat,
                })

        active_pairs = {pair_k for pair_k, has_v in sector_has_data.items() if has_v}
        # Preserve Total as fallback spec only if an indicator had zero data in all 3 columns
        if not active_pairs and total_col >= 0:
            for pair_k in grouped_sector_cells:
                if pair_k[1] == "total":
                    active_pairs.add(pair_k)

        for pair_k in sorted(active_pairs, key=lambda kv: (kv[0].lower(), {"total": 0, "urban": 1, "rural": 2}.get(kv[1], 9))):
            base_ind, sector_key = pair_k
            cells = grouped_sector_cells.get(pair_k, [])
            dtype, unit_hint, col_warns = infer_column_data_type(cells, base_ind)
            warnings.extend(col_warns[:5])
            full_name = base_ind if sector_key == "total" else f"{base_ind} ({sector_key.title()})"
            cfg = column_configs.get(full_name, {})
            dtype = cfg.get("data_type") or dtype
            pair_recs = [r for r in raw_u_records if r["base_ind"] == base_ind and r["sector_key"] == sector_key]
            explicit_unit = next((r["unit"] for r in pair_recs if r["unit"]), "")
            unit_final, fmt_final, has_explicit_unit = _resolve_unit_and_format(cfg, explicit_unit, unit_hint, dtype)
            cat_final = cfg.get("category_name") or next(
                (r["category"] for r in pair_recs if r["category"] != "Other"),
                category_name,
            )
            short_final = db.clean_str(cfg.get("short_name") or "")
            indicator_specs[full_name] = {
                "col_name": full_name,
                "short_name": short_final,
                "data_type": dtype,
                "display_format": fmt_final,
                "unit": unit_final,
                "explicit_unit": has_explicit_unit,
                "category_name": cat_final,
                "variant_group": base_ind,
                "variant_key": sector_key,
                "periods": sorted({(r["period_label"], r["period_sort"]) for r in pair_recs if r["cleaned"]["kind"] != "missing"}, key=lambda x: x[1]),
            }

        for r in raw_u_records:
            pair_k = (r["base_ind"], r["sector_key"])
            if pair_k not in active_pairs:
                continue
            full_name = r["base_ind"] if r["sector_key"] == "total" else f"{r['base_ind']} ({r['sector_key'].title()})"
            dtype = indicator_specs[full_name]["data_type"]
            c = r["cleaned"]
            obs_base = {
                "raw_loc": r["raw_loc"],
                "raw_state": r["raw_state"],
                "indicator_key": full_name,
                "period_label": r["period_label"],
                "period_sort": r["period_sort"],
                "source": r["source"],
                "status": r["status"],
            }
            if c["kind"] == "missing":
                parsed_observations.append({**obs_base, "is_missing": True, "value_num": None, "value_text": None})
            elif dtype == "numeric":
                if c["kind"] != "numeric":
                    continue
                parsed_observations.append({**obs_base, "is_missing": False, "value_num": c["num"], "value_text": None})
            else:
                txt = c["text"] if c["text"] is not None else str(int(c["num"]) if (c["num"] is not None and c["num"].is_integer()) else c["num"])
                parsed_observations.append({**obs_base, "is_missing": False, "value_num": None, "value_text": txt})

    elif ind_col >= 0 and val_col >= 0:
        # Format D2 — Explicit State | Indicator | Period | Value
        detected_format = "Format D — Long Format (Indicator/Value)"
        grouped_cells: Dict[str, List[Dict[str, Any]]] = {}
        raw_records: List[Dict[str, Any]] = []
        for row in data_rows:
            raw_loc = row[loc_col] if loc_col < len(row) else ""
            raw_st = row[state_col] if (state_col >= 0 and state_col < len(row)) else ""
            ind_name = db.clean_str(row[ind_col] if ind_col < len(row) else "")
            if not db.clean_str(raw_loc) or not ind_name:
                continue
            raw_val = row[val_col] if val_col < len(row) else ""
            cleaned = clean_cell_value(raw_val)
            grouped_cells.setdefault(ind_name, []).append(cleaned)
            p_raw = row[period_col] if (period_col >= 0 and period_col < len(row)) else common_period_raw
            p_parsed = parse_period_token(p_raw) if p_raw else None
            p_label = p_parsed[0] if p_parsed else (db.clean_str(p_raw) or "Static")
            p_sort = p_parsed[1] if p_parsed else 0
            raw_records.append({
                "raw_loc": raw_loc,
                "raw_state": raw_st,
                "indicator_key": ind_name,
                "period_label": p_label,
                "period_sort": p_sort,
                "cleaned": cleaned,
                "unit": _clean_unit_value(row[unit_col] if (unit_col >= 0 and unit_col < len(row)) else ""),
                "source": (row[src_col] if (src_col >= 0 and src_col < len(row)) else "") or source_name,
                "category": (row[cat_col] if (cat_col >= 0 and cat_col < len(row)) else "") or category_name,
                "status": (row[status_col] if (status_col >= 0 and status_col < len(row)) else "") or data_status,
            })

        for ind_name, cells in grouped_cells.items():
            dtype, unit_hint, col_warns = infer_column_data_type(cells, ind_name)
            warnings.extend(col_warns[:5])
            cfg = column_configs.get(ind_name, {})
            dtype = cfg.get("data_type") or dtype
            explicit_unit = next((r["unit"] for r in raw_records if r["indicator_key"] == ind_name and r["unit"]), "")
            unit_final, fmt_final, has_explicit_unit = _resolve_unit_and_format(cfg, explicit_unit, unit_hint, dtype)
            cat_final = cfg.get("category_name") or next(
                (r["category"] for r in raw_records if r["indicator_key"] == ind_name and r["category"] != "Other"),
                category_name,
            )
            short_final = db.clean_str(cfg.get("short_name") or "")
            indicator_specs[ind_name] = {
                "col_name": ind_name,
                "short_name": short_final,
                "data_type": dtype,
                "display_format": fmt_final,
                "unit": unit_final,
                "explicit_unit": has_explicit_unit,
                "category_name": cat_final,
                "periods": sorted({(r["period_label"], r["period_sort"]) for r in raw_records if r["indicator_key"] == ind_name}, key=lambda x: x[1]),
            }

        for r in raw_records:
            dtype = indicator_specs[r["indicator_key"]]["data_type"]
            c = r["cleaned"]
            if c["kind"] == "missing":
                parsed_observations.append({**r, "is_missing": True, "value_num": None, "value_text": None})
                continue
            if dtype == "numeric":
                if c["kind"] != "numeric":
                    continue
                parsed_observations.append({**r, "is_missing": False, "value_num": c["num"], "value_text": None})
            else:
                txt = c["text"] if c["text"] is not None else str(int(c["num"]) if (c["num"] is not None and c["num"].is_integer()) else c["num"])
                parsed_observations.append({**r, "is_missing": False, "value_num": None, "value_text": txt})

    elif period_col >= 0:
        # Format D1 — State | Year | Population | Density
        detected_format = "Format D — Long Format (Period + Metrics)"
        used = set(ignore_cols) | {period_col}
        if unit_col >= 0:
            used.add(unit_col)
        if src_col >= 0:
            used.add(src_col)
        metric_cols = [i for i in range(len(headers)) if i not in used and db.norm_text(headers[i]) not in {"code", "id", "sno", "sr no"}]
        if not metric_cols:
            raise ValueError("Long-format table with Period/Year column has no indicator columns.")

        for mc in metric_cols:
            col_name = headers[mc]
            cells = [clean_cell_value(row[mc] if mc < len(row) else "") for row in data_rows]
            dtype, unit_hint, col_warns = infer_column_data_type(cells, col_name)
            warnings.extend(col_warns[:5])
            cfg = column_configs.get(col_name, {})
            dtype = cfg.get("data_type") or dtype
            unit_final, fmt_final, has_explicit_unit = _resolve_unit_and_format(cfg, sheet_explicit_unit, unit_hint, dtype)
            cat_final = cfg.get("category_name") or category_name
            short_final = db.clean_str(cfg.get("short_name") or "")
            periods_seen = set()

            for row, c in zip(data_rows, cells):
                raw_loc = row[loc_col] if loc_col < len(row) else ""
                raw_st = row[state_col] if (state_col >= 0 and state_col < len(row)) else ""
                if not db.clean_str(raw_loc):
                    continue
                p_raw = row[period_col] if period_col < len(row) else common_period_raw
                p_parsed = parse_period_token(p_raw) if p_raw else None
                p_label = p_parsed[0] if p_parsed else (db.clean_str(p_raw) or "Static")
                p_sort = p_parsed[1] if p_parsed else 0
                periods_seen.add((p_label, p_sort))
                row_src = (row[src_col] if (src_col >= 0 and src_col < len(row)) else "") or source_name

                if c["kind"] == "missing":
                    parsed_observations.append({
                        "raw_loc": raw_loc, "raw_state": raw_st, "indicator_key": col_name,
                        "period_label": p_label, "period_sort": p_sort, "is_missing": True,
                        "value_num": None, "value_text": None, "source": row_src, "status": data_status,
                    })
                elif dtype == "numeric":
                    if c["kind"] != "numeric":
                        continue
                    parsed_observations.append({
                        "raw_loc": raw_loc, "raw_state": raw_st, "indicator_key": col_name,
                        "period_label": p_label, "period_sort": p_sort, "is_missing": False,
                        "value_num": c["num"], "value_text": None, "source": row_src, "status": data_status,
                    })
                else:
                    txt = c["text"] if c["text"] is not None else str(int(c["num"]) if (c["num"] is not None and c["num"].is_integer()) else c["num"])
                    parsed_observations.append({
                        "raw_loc": raw_loc, "raw_state": raw_st, "indicator_key": col_name,
                        "period_label": p_label, "period_sort": p_sort, "is_missing": False,
                        "value_num": None, "value_text": txt, "source": row_src, "status": data_status,
                    })

            indicator_specs[col_name] = {
                "col_name": col_name,
                "short_name": short_final,
                "data_type": dtype,
                "display_format": fmt_final,
                "unit": unit_final,
                "explicit_unit": has_explicit_unit,
                "category_name": cat_final,
                "periods": sorted(periods_seen, key=lambda x: x[1]),
            }

    else:
        # Wide formats: A (period-only columns), C/E (Indicator + Period/NFHS), B/F (Multi indicator / Static)
        skip_meta_cols = set(ignore_cols) | ({unit_col} if unit_col >= 0 else set())
        data_cols = [
            i for i in range(len(headers))
            if i not in skip_meta_cols and db.norm_text(headers[i]) not in {"id", "sno", "sr no", "sl no", "code"}
        ]
        if not data_cols:
            raise ValueError("No indicator or data columns found in file.")

        standalone_periods = {i: parse_period_token(headers[i]) for i in data_cols}
        all_are_periods = all(standalone_periods[i] is not None for i in data_cols)

        if all_are_periods:
            # Format A — Single indicator with multiple years/rounds
            detected_format = "Format A — Single Indicator, Multiple Periods"
            ind_name = single_indicator_override or _suggest_name_from_filename(filename, sheet_name or "")
            all_cells = []
            for dc in data_cols:
                for row in data_rows:
                    all_cells.append(clean_cell_value(row[dc] if dc < len(row) else ""))
            dtype, unit_hint, col_warns = infer_column_data_type(all_cells, ind_name)
            warnings.extend(col_warns[:5])
            cfg = column_configs.get(ind_name, {})
            dtype = cfg.get("data_type") or dtype
            unit_final, fmt_final, has_explicit_unit = _resolve_unit_and_format(cfg, sheet_explicit_unit, unit_hint, dtype)
            cat_final = cfg.get("category_name") or category_name
            short_final = db.clean_str(cfg.get("short_name") or opts.get("short_name") or "")
            periods_list = sorted({standalone_periods[dc] for dc in data_cols}, key=lambda x: x[1])
            indicator_specs[ind_name] = {
                "col_name": ind_name,
                "short_name": short_final,
                "data_type": dtype,
                "display_format": fmt_final,
                "unit": unit_final,
                "explicit_unit": has_explicit_unit,
                "category_name": cat_final,
                "periods": periods_list,
            }

            for row in data_rows:
                raw_loc = row[loc_col] if loc_col < len(row) else ""
                raw_st = row[state_col] if (state_col >= 0 and state_col < len(row)) else ""
                if not db.clean_str(raw_loc):
                    continue
                for dc in data_cols:
                    p_label, p_sort = standalone_periods[dc]
                    c = clean_cell_value(row[dc] if dc < len(row) else "")
                    if c["kind"] == "missing":
                        parsed_observations.append({
                            "raw_loc": raw_loc, "raw_state": raw_st, "indicator_key": ind_name,
                            "period_label": p_label, "period_sort": p_sort, "is_missing": True,
                            "value_num": None, "value_text": None, "source": source_name, "status": data_status,
                        })
                    elif dtype == "numeric":
                        if c["kind"] != "numeric":
                            continue
                        parsed_observations.append({
                            "raw_loc": raw_loc, "raw_state": raw_st, "indicator_key": ind_name,
                            "period_label": p_label, "period_sort": p_sort, "is_missing": False,
                            "value_num": c["num"], "value_text": None, "source": source_name, "status": data_status,
                        })
                    else:
                        txt = c["text"] if c["text"] is not None else str(int(c["num"]) if (c["num"] is not None and c["num"].is_integer()) else c["num"])
                        parsed_observations.append({
                            "raw_loc": raw_loc, "raw_state": raw_st, "indicator_key": ind_name,
                            "period_label": p_label, "period_sort": p_sort, "is_missing": False,
                            "value_num": None, "value_text": txt, "source": source_name, "status": data_status,
                        })
        else:
            # Split embedded periods (Format C / E) vs Format B / F
            split_cols = []
            has_embedded_period = False
            for dc in data_cols:
                base, p_label, p_sort = split_indicator_and_period(headers[dc])
                if p_label is not None:
                    has_embedded_period = True
                split_cols.append((dc, base or headers[dc], p_label, p_sort))

            if has_embedded_period:
                detected_format = "Format C/E — Multiple Indicators & Periods"
            else:
                detected_format = "Format B/F — Multiple Indicators / Static"

            # Group columns by normalized base indicator name
            grouped_cols: Dict[str, List[Tuple[int, str, Optional[str], int]]] = {}
            for item in split_cols:
                grouped_cols.setdefault(item[1], []).append(item)

            common_p_parsed = parse_period_token(common_period_raw) if common_period_raw else None
            common_p_label = common_p_parsed[0] if common_p_parsed else (common_period_raw or "Static")
            common_p_sort = common_p_parsed[1] if common_p_parsed else 0

            for ind_name, cols_for_ind in grouped_cols.items():
                all_cells = []
                for dc, _, _, _ in cols_for_ind:
                    for row in data_rows:
                        all_cells.append(clean_cell_value(row[dc] if dc < len(row) else ""))
                dtype, unit_hint, col_warns = infer_column_data_type(all_cells, ind_name)
                warnings.extend(col_warns[:5])
                cfg = column_configs.get(ind_name, {})
                dtype = cfg.get("data_type") or dtype
                unit_final, fmt_final, has_explicit_unit = _resolve_unit_and_format(cfg, sheet_explicit_unit, unit_hint, dtype)
                cat_final = cfg.get("category_name") or category_name
                short_final = db.clean_str(cfg.get("short_name") or "")

                periods_seen = set()
                for row in data_rows:
                    raw_loc = row[loc_col] if loc_col < len(row) else ""
                    raw_st = row[state_col] if (state_col >= 0 and state_col < len(row)) else ""
                    if not db.clean_str(raw_loc):
                        continue
                    for dc, _, p_lbl, p_srt in cols_for_ind:
                        # Static/descriptive fields stay 'Static' unless explicit period in header
                        if p_lbl is not None:
                            eff_label, eff_sort = p_lbl, p_srt
                        elif dtype == "descriptive" and not common_period_raw:
                            eff_label, eff_sort = "Static", 0
                        else:
                            eff_label, eff_sort = common_p_label, common_p_sort
                        periods_seen.add((eff_label, eff_sort))

                        c = clean_cell_value(row[dc] if dc < len(row) else "")
                        if c["kind"] == "missing":
                            parsed_observations.append({
                                "raw_loc": raw_loc, "raw_state": raw_st, "indicator_key": ind_name,
                                "period_label": eff_label, "period_sort": eff_sort, "is_missing": True,
                                "value_num": None, "value_text": None, "source": source_name, "status": data_status,
                            })
                        elif dtype == "numeric":
                            if c["kind"] != "numeric":
                                continue
                            parsed_observations.append({
                                "raw_loc": raw_loc, "raw_state": raw_st, "indicator_key": ind_name,
                                "period_label": eff_label, "period_sort": eff_sort, "is_missing": False,
                                "value_num": c["num"], "value_text": None, "source": source_name, "status": data_status,
                            })
                        else:
                            txt = c["text"] if c["text"] is not None else str(int(c["num"]) if (c["num"] is not None and c["num"].is_integer()) else c["num"])
                            parsed_observations.append({
                                "raw_loc": raw_loc, "raw_state": raw_st, "indicator_key": ind_name,
                                "period_label": eff_label, "period_sort": eff_sort, "is_missing": False,
                                "value_num": None, "value_text": txt, "source": source_name, "status": data_status,
                            })

                indicator_specs[ind_name] = {
                    "col_name": ind_name,
                    "short_name": short_final,
                    "data_type": dtype,
                    "display_format": fmt_final,
                    "unit": unit_final,
                    "explicit_unit": has_explicit_unit,
                    "category_name": cat_final,
                    "periods": sorted(periods_seen, key=lambda x: x[1]),
                }

    # ---------- Resolve Locations, Indicator Matches & Conflicts Against SQLite ----------
    with db.db_session() as conn:
        loc_cache: Dict[str, Dict[str, Any]] = {}
        unmatched_locations: Dict[str, Dict[str, Any]] = {}
        matched_polygon_ids = set()

        eras_seen = set()
        for item in parsed_observations + parsed_historical + parsed_seat_candidates:
            raw_loc = item["raw_loc"]
            raw_st = item["raw_state"]
            p_sort = int(item.get("period_sort") or 0)
            alias_geo = _constituency_alias_geo(geo_type, p_sort)
            eras_seen.add(alias_geo)
            cache_key = f"{raw_loc}|{raw_st}|{alias_geo}"
            if cache_key not in loc_cache:
                ac_hint = acno_hint_by_pair.get((db.clean_str(raw_loc), db.clean_str(raw_st)), "")
                res = _match_location(
                    conn, geo_type, raw_loc, raw_st, is_pipe_district, location_overrides,
                    period_sort=p_sort, ac_no_hint=ac_hint,
                )
                loc_cache[cache_key] = res
                if res["status"] in ("unmatched", "ambiguous"):
                    u_key = f"{res['raw_key']}|{alias_geo}" if (geo_type == "constituencies" and alias_geo != geo_type) else res["raw_key"]
                    unmatched_locations.setdefault(res["raw_key"], res)
                elif res["status"] == "matched" and res["loc_geo_type"] == geo_type:
                    matched_polygon_ids.add(res["location_id"])
            item["loc_match"] = loc_cache[cache_key]

        # Post-process multi-row seat candidates: rank within each (location, period), compute share %, & derive summary map metrics
        if is_multi_row_seat and parsed_seat_candidates:
            seat_groups: Dict[Tuple[str, str], List[Dict[str, Any]]] = {}
            for sc in parsed_seat_candidates:
                lm = sc["loc_match"]
                if lm["status"] == "matched":
                    seat_groups.setdefault((lm["location_id"], sc["period_label"]), []).append(sc)

            summary_specs_meta = {
                "Winner Name": ("descriptive", "", "auto"),
                "Winner Party Name": ("categorical", "", "auto"),
                "Winner Party Abbreviation": ("categorical", "", "auto"),
                "Winner Party Symbol": ("categorical", "", "auto"),
                "Winner Gender": ("categorical", "", "auto"),
                "Winner Social Category": ("categorical", "", "auto"),
                "Winner Vote Secured": ("numeric", "", "integer"),
                "Runner Up Name": ("descriptive", "", "auto"),
                "Runner Up Party Name": ("categorical", "", "auto"),
                "Runner Up Party Abbreviation": ("categorical", "", "auto"),
                "Runner Up Vote Secured": ("numeric", "", "integer"),
                "Total Valid Votes": ("numeric", "", "integer"),
                "Total Electors": ("numeric", "", "integer"),
                "Voter Turnout %": ("numeric", "%", "percent"),
                "Constituency Type": ("categorical", "", "auto"),
                "Margin": ("numeric", "", "integer"),
                "Margin %": ("numeric", "%", "percent"),
            }
            summary_periods_seen: Dict[str, set] = {}

            def _emit_summary(sc_ref: Dict[str, Any], ind_key: str, val: Any) -> None:
                if val is None or val == "":
                    return
                dt_kind = summary_specs_meta[ind_key][0]
                summary_periods_seen.setdefault(ind_key, set()).add((sc_ref["period_label"], sc_ref["period_sort"]))
                parsed_observations.append({
                    "raw_loc": sc_ref["raw_loc"],
                    "raw_state": sc_ref["raw_state"],
                    "loc_match": sc_ref["loc_match"],
                    "indicator_key": ind_key,
                    "period_label": sc_ref["period_label"],
                    "period_sort": sc_ref["period_sort"],
                    "is_missing": False,
                    "value_num": float(val) if dt_kind == "numeric" else None,
                    "value_text": str(val) if dt_kind != "numeric" else None,
                    "source": sc_ref["source"],
                    "status": data_status,
                })

            for (loc_id, p_label), grp in seat_groups.items():
                # Sort by explicit rank_pos if provided, else votes descending
                has_explicit_rank = any(g["rank_pos"] > 0 for g in grp)
                if has_explicit_rank:
                    grp.sort(key=lambda g: (g["rank_pos"] if g["rank_pos"] > 0 else 999999, -(g["votes"] or 0)))
                else:
                    grp.sort(key=lambda g: -(g["votes"] if g["votes"] is not None else -1))

                explicit_tvv = next((g["total_valid_votes"] for g in grp if g["total_valid_votes"] and g["total_valid_votes"] > 0), None)
                sum_votes = sum(g["votes"] for g in grp if g["votes"] is not None and g["votes"] >= 0)
                tvv = explicit_tvv or (sum_votes if sum_votes > 0 else None)

                for idx_c, g in enumerate(grp, start=1):
                    if not has_explicit_rank or g["rank_pos"] <= 0:
                        g["rank_pos"] = idx_c
                    if tvv and not g["total_valid_votes"]:
                        g["total_valid_votes"] = tvv
                    if g["vote_share_pct"] is None and g["votes"] is not None and tvv and tvv > 0:
                        g["vote_share_pct"] = round((g["votes"] / tvv) * 100.0, 2)

                if derive_seat_summary and grp:
                    win = grp[0]
                    _emit_summary(win, "Winner Name", win["candidate_name"])
                    _emit_summary(win, "Winner Party Name", win["party_name"] or win["party_code"])
                    if win["party_code"]:
                        _emit_summary(win, "Winner Party Abbreviation", win["party_code"])
                    if win["party_symbol"]:
                        _emit_summary(win, "Winner Party Symbol", win["party_symbol"])
                    if win["gender"]:
                        _emit_summary(win, "Winner Gender", win["gender"])
                    if win["social_category"]:
                        _emit_summary(win, "Winner Social Category", win["social_category"])
                    if win["votes"] is not None:
                        _emit_summary(win, "Winner Vote Secured", win["votes"])
                    if tvv:
                        _emit_summary(win, "Total Valid Votes", tvv)
                    elec_val = next((g.get("electors") for g in grp if g.get("electors") and g["electors"] > 0), None)
                    if elec_val:
                        _emit_summary(win, "Total Electors", elec_val)
                    turn_val = next((g["turnout_pct"] for g in grp if g["turnout_pct"] is not None), None)
                    if turn_val is None and tvv and elec_val and elec_val > 0:
                        turn_val = round((tvv / elec_val) * 100.0, 2)
                    if turn_val is not None:
                        _emit_summary(win, "Voter Turnout %", turn_val)
                    ctype_val = next((g["constituency_type"] for g in grp if g["constituency_type"]), "")
                    if ctype_val:
                        _emit_summary(win, "Constituency Type", ctype_val)
                    if len(grp) >= 2:
                        ru = grp[1]
                        _emit_summary(ru, "Runner Up Name", ru["candidate_name"])
                        _emit_summary(ru, "Runner Up Party Name", ru["party_name"] or ru["party_code"])
                        if ru["party_code"]:
                            _emit_summary(ru, "Runner Up Party Abbreviation", ru["party_code"])
                        if ru["votes"] is not None:
                            _emit_summary(ru, "Runner Up Vote Secured", ru["votes"])
                        if win["votes"] is not None and ru["votes"] is not None:
                            margin_abs = win["votes"] - ru["votes"]
                            _emit_summary(win, "Margin", margin_abs)
                            if tvv and tvv > 0:
                                _emit_summary(win, "Margin %", round((margin_abs / tvv) * 100.0, 2))

            if derive_seat_summary:
                eff_cat = category_name if category_name != "Other" else "Politics"
                for ind_k, pset in summary_periods_seen.items():
                    dt_kind, unit_s, fmt_s = summary_specs_meta[ind_k]
                    indicator_specs[ind_k] = {
                        "col_name": ind_k,
                        "short_name": "",
                        "data_type": dt_kind,
                        "display_format": fmt_s,
                        "unit": unit_s,
                        "category_name": eff_cat,
                        "periods": sorted(pset, key=lambda x: x[1]),
                    }

        if geo_type == "constituencies":
            has_pre = "constituencies_pre2008" in eras_seen
            has_post = "constituencies" in eras_seen
            if has_pre and has_post:
                total_geo_count = conn.execute(
                    "SELECT COUNT(*) FROM locations WHERE geo_type = 'constituencies'"
                ).fetchone()[0]
            elif has_pre:
                total_geo_count = conn.execute(
                    "SELECT COUNT(*) FROM locations WHERE geo_type = 'constituencies' AND short_code = 'pre2008'"
                ).fetchone()[0]
            else:
                total_geo_count = conn.execute(
                    "SELECT COUNT(*) FROM locations WHERE geo_type = 'constituencies' AND short_code != 'pre2008'"
                ).fetchone()[0]
        else:
            total_geo_count = conn.execute(
                "SELECT COUNT(*) FROM locations WHERE geo_type = ?", (geo_type,)
            ).fetchone()[0]

        # Indicator matching
        ind_matches: Dict[str, Dict[str, Any]] = {}
        new_indicators_count = 0
        existing_indicators_count = 0
        for key, spec in indicator_specs.items():
            m = _find_matching_indicator(
                conn,
                geo_type,
                spec["col_name"],
                spec["data_type"],
                spec["unit"],
                indicator_overrides,
                variant_key=spec.get("variant_key", ""),
            )
            ind_matches[key] = m
            if m["match_type"] == "new":
                new_indicators_count += 1
            elif m["match_type"] in ("exact", "remembered", "user_merged"):
                existing_indicators_count += 1

        # Dry-run duplicate & conflict inspection
        obs_new = 0
        obs_dup = 0
        obs_missing = 0
        conflicts: List[Dict[str, Any]] = []
        hist_new = 0
        hist_dup = 0

        for obs in parsed_observations:
            if obs["is_missing"]:
                obs_missing += 1
                continue
            lm = obs["loc_match"]
            im = ind_matches[obs["indicator_key"]]
            if lm["status"] != "matched" or im["match_type"] == "skip":
                continue

            ind_id = im.get("indicator_id")
            if not ind_id:
                obs_new += 1
                continue

            existing = conn.execute(
                """
                SELECT id, value_num, value_text FROM observations
                WHERE location_id = ? AND indicator_id = ? AND period_label = ?
                """,
                (lm["location_id"], ind_id, obs["period_label"]),
            ).fetchone()
            if not existing:
                obs_new += 1
                continue

            # Compare existing vs incoming
            is_same = False
            if obs["value_num"] is not None and existing["value_num"] is not None:
                is_same = abs(float(obs["value_num"]) - float(existing["value_num"])) < 1e-9
            elif obs["value_text"] is not None and existing["value_text"] is not None:
                is_same = obs["value_text"].strip() == existing["value_text"].strip()

            if is_same:
                obs_dup += 1
            else:
                ckey = f"{lm['location_id']}::{ind_id}::{obs['period_label']}"
                existing_disp = existing["value_num"] if existing["value_num"] is not None else existing["value_text"]
                incoming_disp = obs["value_num"] if obs["value_num"] is not None else obs["value_text"]
                conflicts.append({
                    "key": ckey,
                    "location_id": lm["location_id"],
                    "location_name": lm["location_name"],
                    "indicator_id": ind_id,
                    "indicator_name": im["indicator_name"],
                    "period_label": obs["period_label"],
                    "existing_value": existing_disp,
                    "incoming_value": incoming_disp,
                })

        for hr in parsed_historical:
            lm = hr["loc_match"]
            im = ind_matches[hr["indicator_key"]]
            if lm["status"] != "matched" or im["match_type"] == "skip":
                continue
            ind_id = im.get("indicator_id")
            if not ind_id:
                hist_new += 1
                continue
            existing = conn.execute(
                """
                SELECT id FROM historical_records
                WHERE location_id = ? AND indicator_id = ? AND record_title = ? AND start_date = ?
                """,
                (lm["location_id"], ind_id, hr["record_title"], hr["start_date"]),
            ).fetchone()
            if existing:
                hist_dup += 1
            else:
                hist_new += 1

        # States-specific pre-save coverage, duplicate-row, and confusion audit
        state_validation: Optional[Dict[str, Any]] = None
        if geo_type == "states":
            all_official_states = conn.execute(
                "SELECT id, name, short_code FROM locations WHERE geo_type = 'states' ORDER BY name"
            ).fetchall()
            state_name_by_id = {r["id"]: r["name"] for r in all_official_states}
            states_with_value = set()
            seen_obs_rows: Dict[Tuple[str, str, str], List[Dict[str, Any]]] = {}
            period_state_presence: Dict[str, set] = {}
            periods_order: Dict[str, int] = {}

            for obs in parsed_observations:
                lm = obs["loc_match"]
                im = ind_matches.get(obs["indicator_key"], {})
                if im.get("match_type") == "skip" or lm["status"] != "matched" or lm.get("loc_geo_type") != "states":
                    continue
                lid = lm["location_id"]
                plbl = obs["period_label"]
                periods_order[plbl] = int(obs.get("period_sort") or 0)
                period_state_presence.setdefault(plbl, set()).add(lid)
                if not obs["is_missing"]:
                    states_with_value.add(lid)
                val_disp = None
                if not obs["is_missing"]:
                    val_disp = obs["value_num"] if obs["value_num"] is not None else obs["value_text"]
                seen_obs_rows.setdefault((lid, obs["indicator_key"], plbl), []).append({
                    "raw_loc": obs["raw_loc"],
                    "val": val_disp,
                })

            for hr in parsed_historical:
                lm = hr["loc_match"]
                im = ind_matches.get(hr["indicator_key"], {})
                if im.get("match_type") == "skip" or lm["status"] != "matched" or lm.get("loc_geo_type") != "states":
                    continue
                states_with_value.add(lm["location_id"])

            missing_states = [
                r["name"] for r in all_official_states if r["id"] not in matched_polygon_ids
            ]
            blank_states = [
                r["name"] for r in all_official_states
                if r["id"] in matched_polygon_ids and r["id"] not in states_with_value
            ]

            duplicate_states: List[Dict[str, Any]] = []
            seen_dup_keys = set()
            for (lid, ind_key, plbl), occs in seen_obs_rows.items():
                if len(occs) > 1:
                    dkey = (lid, plbl, ind_key)
                    if dkey in seen_dup_keys:
                        continue
                    seen_dup_keys.add(dkey)
                    raw_names = []
                    for o in occs:
                        rn = db.clean_str(o["raw_loc"])
                        if rn and rn not in raw_names:
                            raw_names.append(rn)
                    vals = [str(o["val"]) if o["val"] is not None else "blank" for o in occs[:4]]
                    duplicate_states.append({
                        "state_id": lid,
                        "state_name": state_name_by_id.get(lid, lid),
                        "indicator": ind_key,
                        "period": plbl,
                        "count": len(occs),
                        "raw_names": raw_names,
                        "values": vals,
                    })

            per_period_missing: List[Dict[str, Any]] = []
            if len(period_state_presence) > 1:
                for plbl, _ in sorted(periods_order.items(), key=lambda kv: (kv[1], kv[0])):
                    present = period_state_presence.get(plbl, set())
                    pmiss = [r["name"] for r in all_official_states if r["id"] not in present]
                    if pmiss and len(pmiss) < len(all_official_states):
                        per_period_missing.append({
                            "period": plbl,
                            "missing_count": len(pmiss),
                            "missing_states": pmiss,
                        })

            unmatched_states = [
                {
                    "raw_key": u["raw_key"],
                    "status": u["status"],
                    "suggestion": (u["candidates"][0]["label"] if u.get("candidates") else ""),
                }
                for u in unmatched_locations.values()
            ]

            state_validation = {
                "total_official": len(all_official_states),
                "matched_count": len(matched_polygon_ids),
                "missing_states": missing_states,
                "blank_states": blank_states,
                "duplicate_states": duplicate_states[:60],
                "per_period_missing": per_period_missing[:12],
                "unmatched_states": unmatched_states,
            }

        result = {
            "filename": filename,
            "sheet_name": sheet_name or "",
            "geo_type": geo_type,
            "detected_format": detected_format,
            "suggested_period": suggested_period if (period_col < 0 and not common_period_raw and not detected_format.startswith(("Format A", "Format C"))) else "",
            "is_multi_row_seat": is_multi_row_seat,
            "seat_role_columns": seat_role_columns,
            "seat_candidates_count": len(parsed_seat_candidates),
            "derive_seat_summary": derive_seat_summary,
            "headers": headers,
            "preview_rows": data_rows[:6],
            "total_rows": len(data_rows),
            "total_locations_in_layer": total_geo_count,
            "matched_locations_count": len(matched_polygon_ids),
            "unmatched_locations": list(unmatched_locations.values()),
            "state_validation": state_validation,
            "indicators": [
                {
                    "key": k,
                    "name": spec["col_name"],
                    "short_name": spec.get("short_name", ""),
                    "data_type": spec["data_type"],
                    "display_format": spec.get("display_format", "auto"),
                    "unit": spec["unit"],
                    "category_name": spec["category_name"],
                    "periods": [p[0] for p in spec["periods"]],
                    "match": ind_matches[k],
                }
                for k, spec in indicator_specs.items()
            ],
            "summary": {
                "locations_matched": f"{len(matched_polygon_ids)}/{total_geo_count}",
                "new_indicators": new_indicators_count,
                "existing_indicators": existing_indicators_count,
                "new_observations": obs_new,
                "duplicate_observations": obs_dup,
                "conflicts_count": len(conflicts),
                "missing_values": obs_missing,
                "unmatched_count": len(unmatched_locations),
                "historical_new": hist_new,
                "historical_duplicate": hist_dup,
                "seat_candidates_count": len(parsed_seat_candidates),
            },
            "conflicts": conflicts[:200],
            "warnings": warnings[:25],
            "committed": False,
        }

        if not commit:
            return result

        # ---------- Commit Inside Transaction ----------
        ts = db.now_iso()

        # Save confirmed manual location aliases if requested
        if remember_aliases and location_overrides:
            for raw_k, target_loc_id in location_overrides.items():
                if not target_loc_id or target_loc_id == "__SKIP__":
                    continue
                t_row = conn.execute("SELECT geo_type, short_code FROM locations WHERE id = ?", (target_loc_id,)).fetchone()
                save_alias_geo = (
                    "constituencies_pre2008"
                    if (t_row and t_row["geo_type"] == "constituencies" and t_row["short_code"] == "pre2008")
                    else geo_type
                )
                if "|" in raw_k:
                    lpart, spart = [p.strip() for p in raw_k.split("|", 1)]
                    alias_norm = f"{db.norm_text(lpart)}|{_resolve_state_key(spart)}"
                else:
                    alias_norm = db.norm_text(raw_k)
                    # Never save bare aliases globally if the bare name exists in multiple states
                    dup_cnt = conn.execute(
                        "SELECT COUNT(DISTINCT location_id) FROM location_aliases WHERE geo_type = ? AND alias_norm LIKE ?",
                        (save_alias_geo, f"{alias_norm}|%"),
                    ).fetchone()[0]
                    if dup_cnt > 1:
                        alias_norm = ""
                if alias_norm:
                    conn.execute(
                        """
                        INSERT INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed)
                        VALUES (?, ?, ?, 1)
                        ON CONFLICT(geo_type, alias_norm) DO UPDATE SET location_id = excluded.location_id, is_user_confirmed = 1
                        """,
                        (save_alias_geo, alias_norm, target_loc_id),
                    )

        # Ensure indicators exist / created
        resolved_indicator_ids: Dict[str, Optional[int]] = {}
        used_indicator_slugs = set()
        for k, spec in indicator_specs.items():
            im = ind_matches[k]
            if im["match_type"] == "skip":
                resolved_indicator_ids[k] = None
                continue
            ind_name_final = im.get("indicator_name") or spec["col_name"]
            if im.get("indicator_id"):
                ind_id = int(im["indicator_id"])
                explicit_unit_val = spec.get("unit", "") if spec.get("explicit_unit") else ""
                conn.execute(
                    """
                    UPDATE indicators
                    SET short_name = COALESCE(NULLIF(?, ''), short_name),
                        unit = CASE WHEN ? != '' THEN ? ELSE unit END,
                        display_format = COALESCE(NULLIF(?, ''), display_format),
                        variant_group = COALESCE(NULLIF(variant_group, ''), ?),
                        variant_key = COALESCE(NULLIF(variant_key, ''), ?),
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        spec.get("short_name", ""),
                        explicit_unit_val,
                        explicit_unit_val,
                        spec.get("display_format", ""),
                        spec.get("variant_group", ""),
                        spec.get("variant_key", ""),
                        ts,
                        ind_id,
                    ),
                )
            else:
                cat_row = conn.execute("SELECT id FROM categories WHERE LOWER(name) = LOWER(?)", (spec["category_name"],)).fetchone()
                if not cat_row:
                    cur = conn.execute(
                        "INSERT INTO categories (name, sort_order, created_at) VALUES (?, 150, ?)",
                        (spec["category_name"], ts),
                    )
                    cat_id = cur.lastrowid
                else:
                    cat_id = cat_row["id"]

                base_slug = db.indicator_slug(ind_name_final) or "indicator"
                final_slug = base_slug
                suffix = 2
                while (
                    (geo_type, final_slug, spec["data_type"]) in used_indicator_slugs
                    or (
                        im.get("match_type") == "new"
                        and conn.execute(
                            "SELECT 1 FROM indicators WHERE geo_type = ? AND slug = ? AND data_type = ?",
                            (geo_type, final_slug, spec["data_type"]),
                        ).fetchone()
                        is not None
                    )
                ):
                    final_slug = f"{base_slug} {suffix}"
                    suffix += 1
                used_indicator_slugs.add((geo_type, final_slug, spec["data_type"]))

                auto_dir = db.lookup_direction_for_name(conn, spec.get("variant_group") or ind_name_final) or "higher_better"
                cur = conn.execute(
                    """
                    INSERT INTO indicators (
                        slug, name, short_name, category_id, geo_type, data_type, unit,
                        default_source, display_format, ranking_preference, variant_group, variant_key, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(geo_type, slug, data_type) DO UPDATE SET updated_at = excluded.updated_at
                    """,
                    (
                        final_slug,
                        ind_name_final,
                        spec.get("short_name", ""),
                        cat_id,
                        geo_type,
                        spec["data_type"],
                        spec["unit"],
                        source_name,
                        spec.get("display_format", "auto"),
                        auto_dir,
                        spec.get("variant_group", ""),
                        spec.get("variant_key", ""),
                        ts,
                        ts,
                    ),
                )
                ind_id = cur.lastrowid
                if not ind_id:
                    ind_id = conn.execute(
                        "SELECT id FROM indicators WHERE geo_type = ? AND slug = ? AND data_type = ?",
                        (geo_type, final_slug, spec["data_type"]),
                    ).fetchone()["id"]

            if remember_indicator_map and (im["match_type"] == "user_merged" or ind_name_final != spec["col_name"]):
                conn.execute(
                    """
                    INSERT INTO indicator_column_mappings (geo_type, column_norm, indicator_id, created_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(geo_type, column_norm) DO UPDATE SET indicator_id = excluded.indicator_id
                    """,
                    (geo_type, db.indicator_slug(spec["col_name"]), ind_id, ts),
                )

            resolved_indicator_ids[k] = ind_id

        # Create import audit row
        imp_cur = conn.execute(
            """
            INSERT INTO imports (filename, sheet_name, geo_type, detected_format, rows_total, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (filename, sheet_name or "", geo_type, detected_format, len(data_rows), ts),
        )
        import_id = imp_cur.lastrowid

        added_obs = 0
        updated_obs = 0
        skipped_obs = 0
        added_hist = 0

        for obs in parsed_observations:
            if obs["is_missing"]:
                continue
            lm = obs["loc_match"]
            ind_id = resolved_indicator_ids.get(obs["indicator_key"])
            if lm["status"] != "matched" or not ind_id:
                continue

            existing = conn.execute(
                """
                SELECT id, value_num, value_text FROM observations
                WHERE location_id = ? AND indicator_id = ? AND period_label = ?
                """,
                (lm["location_id"], ind_id, obs["period_label"]),
            ).fetchone()

            if not existing:
                conn.execute(
                    """
                    INSERT INTO observations (
                        location_id, indicator_id, period_label, period_sort,
                        value_num, value_text, source, data_status, import_id, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        lm["location_id"], ind_id, obs["period_label"], obs["period_sort"],
                        obs["value_num"], obs["value_text"], obs["source"], obs["status"],
                        import_id, ts,
                    ),
                )
                added_obs += 1
            else:
                is_same = False
                if obs["value_num"] is not None and existing["value_num"] is not None:
                    is_same = abs(float(obs["value_num"]) - float(existing["value_num"])) < 1e-9
                elif obs["value_text"] is not None and existing["value_text"] is not None:
                    is_same = obs["value_text"].strip() == existing["value_text"].strip()

                if is_same:
                    skipped_obs += 1
                else:
                    ckey = f"{lm['location_id']}::{ind_id}::{obs['period_label']}"
                    should_update = (
                        conflict_mode == "update"
                        or (conflict_mode == "review" and conflict_decisions.get(ckey) == "update")
                    )
                    if should_update:
                        conn.execute(
                            """
                            UPDATE observations
                            SET value_num = ?, value_text = ?, period_sort = ?, source = ?,
                                data_status = ?, import_id = ?, updated_at = ?
                            WHERE id = ?
                            """,
                            (
                                obs["value_num"], obs["value_text"], obs["period_sort"], obs["source"],
                                obs["status"], import_id, ts, existing["id"],
                            ),
                        )
                        updated_obs += 1
                    else:
                        skipped_obs += 1

        for hr in parsed_historical:
            lm = hr["loc_match"]
            ind_id = resolved_indicator_ids.get(hr["indicator_key"])
            if lm["status"] != "matched" or not ind_id:
                continue
            existing = conn.execute(
                """
                SELECT id FROM historical_records
                WHERE location_id = ? AND indicator_id = ? AND record_title = ? AND start_date = ?
                """,
                (lm["location_id"], ind_id, hr["record_title"], hr["start_date"]),
            ).fetchone()
            if not existing:
                conn.execute(
                    """
                    INSERT INTO historical_records (
                        location_id, indicator_id, record_title, attributes_json,
                        start_date, end_date, source, import_id, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        lm["location_id"], ind_id, hr["record_title"], json.dumps(hr["attributes"]),
                        hr["start_date"], hr["end_date"], hr["source"], import_id, ts, ts,
                    ),
                )
                added_hist += 1
            elif conflict_mode == "update":
                conn.execute(
                    """
                    UPDATE historical_records
                    SET attributes_json = ?, end_date = ?, source = ?, import_id = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (json.dumps(hr["attributes"]), hr["end_date"], hr["source"], import_id, ts, existing["id"]),
                )

        # Save multi-row seat candidate entries if present
        added_candidates = 0
        if is_multi_row_seat and parsed_seat_candidates:
            if remember_indicator_map and role_mapping_opts:
                _save_seat_role_mappings(conn, role_mapping_opts)
            for sc in parsed_seat_candidates:
                lm = sc["loc_match"]
                if lm["status"] != "matched":
                    continue
                conn.execute(
                    """
                    INSERT INTO seat_candidates (
                        location_id, period_label, period_sort, rank_pos, candidate_name,
                        party_name, party_code, party_symbol, gender, social_category, age,
                        votes, vote_share_pct, total_valid_votes, turnout_pct, source, import_id, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(location_id, period_label, candidate_name, party_name) DO UPDATE SET
                        period_sort = excluded.period_sort,
                        rank_pos = excluded.rank_pos,
                        party_code = CASE WHEN excluded.party_code != '' THEN excluded.party_code ELSE seat_candidates.party_code END,
                        party_symbol = CASE WHEN excluded.party_symbol != '' THEN excluded.party_symbol ELSE seat_candidates.party_symbol END,
                        gender = CASE WHEN excluded.gender != '' THEN excluded.gender ELSE seat_candidates.gender END,
                        social_category = CASE WHEN excluded.social_category != '' THEN excluded.social_category ELSE seat_candidates.social_category END,
                        age = COALESCE(excluded.age, seat_candidates.age),
                        votes = COALESCE(excluded.votes, seat_candidates.votes),
                        vote_share_pct = COALESCE(excluded.vote_share_pct, seat_candidates.vote_share_pct),
                        total_valid_votes = COALESCE(excluded.total_valid_votes, seat_candidates.total_valid_votes),
                        turnout_pct = COALESCE(excluded.turnout_pct, seat_candidates.turnout_pct),
                        source = CASE WHEN excluded.source != '' THEN excluded.source ELSE seat_candidates.source END,
                        import_id = excluded.import_id,
                        updated_at = excluded.updated_at
                    """,
                    (
                        lm["location_id"], sc["period_label"], sc["period_sort"], sc["rank_pos"], sc["candidate_name"],
                        sc["party_name"], sc["party_code"], sc["party_symbol"], sc["gender"], sc["social_category"], sc["age"],
                        sc["votes"], sc["vote_share_pct"], sc["total_valid_votes"], sc["turnout_pct"],
                        sc["source"], import_id, ts,
                    ),
                )
                added_candidates += 1

        # Remove any newly referenced indicators that ended up with zero stored records
        for iid in set(resolved_indicator_ids.values()):
            has_obs = conn.execute("SELECT 1 FROM observations WHERE indicator_id = ? LIMIT 1", (iid,)).fetchone()
            has_hist = conn.execute("SELECT 1 FROM historical_records WHERE indicator_id = ? LIMIT 1", (iid,)).fetchone()
            if not has_obs and not has_hist:
                conn.execute("DELETE FROM indicators WHERE id = ?", (iid,))

        conn.execute(
            """
            UPDATE imports
            SET observations_added = ?, observations_updated = ?, observations_skipped = ?, historical_added = ?
            WHERE id = ?
            """,
            (added_obs, updated_obs, skipped_obs, added_hist, import_id),
        )

        result["committed"] = True
        result["import_id"] = import_id
        result["commit_stats"] = {
            "observations_added": added_obs,
            "observations_updated": updated_obs,
            "observations_skipped": skipped_obs,
            "historical_added": added_hist,
            "seat_candidates_added": added_candidates,
        }
        return result


def migrate_legacy_datasets(
    datasets: List[Dict[str, Any]],
    year_group_indicator_name: str = "Population",
    year_group_category: str = "Demographics",
    merge_year_named: bool = True,
) -> Dict[str, Any]:
    """
    Implements Section 15 safe, idempotent migration from V1/V2/V3 localStorage arrays.
    """
    if not isinstance(datasets, list):
        raise ValueError("Legacy data must be a JSON array of dataset objects.")

    ts = db.now_iso()
    migrated_indicators = []
    obs_added = 0
    obs_skipped = 0
    unmatched = []
    source_expected = 0

    with db.db_session() as conn:
        imp_cur = conn.execute(
            """
            INSERT INTO imports (filename, geo_type, detected_format, rows_total, created_at)
            VALUES ('browser_localStorage_migration', 'mixed', 'Legacy localStorage Migration', ?, ?)
            """,
            (len(datasets), ts),
        )
        import_id = imp_cur.lastrowid

        for ds in datasets:
            if not isinstance(ds, dict):
                continue
            raw_name = db.clean_str(ds.get("name") or ds.get("seriesName") or "Imported Indicator")
            geo_type = ds.get("geoType") or ds.get("mode") or "states"
            if geo_type not in ("states", "districts", "constituencies"):
                geo_type = "states"

            kind = ds.get("kind") or ds.get("valueType") or "numeric"
            data_type = "categorical" if kind == "categorical" else "numeric"
            unit = db.clean_str(ds.get("unit") or (ds.get("metadata") or {}).get("unit") or "")
            source_str = db.clean_str(ds.get("source") or (ds.get("metadata") or {}).get("source") or "Browser localStorage")

            # Detect year-only dataset names ('1951', '1961', '1971', '2024')
            yr_only = parse_period_token(raw_name)
            series_name = db.clean_str(ds.get("seriesName") or ds.get("seriesKey") or "")
            series_year = db.clean_str(ds.get("seriesYear") or ds.get("year") or (ds.get("metadata") or {}).get("year") or "")

            if yr_only and merge_year_named:
                ind_name = year_group_indicator_name or "Population"
                p_label, p_sort = yr_only
                cat_name = year_group_category or "Demographics"
            elif series_name and series_year:
                ind_name = series_name
                p_parsed = parse_period_token(series_year)
                p_label = p_parsed[0] if p_parsed else series_year
                p_sort = p_parsed[1] if p_parsed else 0
                cat_name = "Demographics" if "population" in ind_name.lower() else "Other"
            else:
                base, emb_lbl, emb_sort = split_indicator_and_period(raw_name)
                if emb_lbl:
                    ind_name = base
                    p_label, p_sort = emb_lbl, emb_sort
                else:
                    ind_name = raw_name
                    p_parsed = parse_period_token(series_year) if series_year else None
                    p_label = p_parsed[0] if p_parsed else (series_year or "Static")
                    p_sort = p_parsed[1] if p_parsed else 0
                cat_name = "Demographics" if "population" in ind_name.lower() else "Other"

            cat_row = conn.execute("SELECT id FROM categories WHERE LOWER(name) = LOWER(?)", (cat_name,)).fetchone()
            cat_id = cat_row["id"] if cat_row else None

            slug = db.indicator_slug(ind_name)
            auto_dir = db.lookup_direction_for_name(conn, ind_name) or "higher_better"
            conn.execute(
                """
                INSERT INTO indicators (
                    slug, name, category_id, geo_type, data_type, unit,
                    default_source, ranking_preference, color_scheme, category_colors_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(geo_type, slug, data_type) DO UPDATE SET updated_at = excluded.updated_at
                """,
                (
                    slug, ind_name, cat_id, geo_type, data_type, unit, source_str,
                    auto_dir,
                    ds.get("scheme") or "teal",
                    json.dumps(ds.get("categoryColors")) if ds.get("categoryColors") else None,
                    ts, ts,
                ),
            )
            ind_id = conn.execute(
                "SELECT id FROM indicators WHERE geo_type = ? AND slug = ? AND data_type = ?",
                (geo_type, slug, data_type),
            ).fetchone()["id"]
            migrated_indicators.append({"name": ind_name, "period": p_label, "geo_type": geo_type})

            vals = ds.get("values") or {}
            for k, v in vals.items():
                if v is None or v == "":
                    continue
                source_expected += 1
                # Key could be V2/V3 featureId ('st:rajasthan', 'dt:up:agra:146') OR V1 joinKey ('rajasthan' or 'agra|uttar pradesh')
                loc_id = None
                if str(k).startswith(("st:", "dt:", "pc:", "in:")):
                    row = conn.execute("SELECT id FROM locations WHERE id = ?", (k,)).fetchone()
                    if row:
                        loc_id = row["id"]
                if not loc_id:
                    parts = str(k).split("|", 1)
                    raw_l = parts[0]
                    raw_s = parts[1] if len(parts) > 1 else ""
                    m = _match_location(conn, geo_type, raw_l, raw_s, False)
                    if m["status"] == "matched":
                        loc_id = m["location_id"]

                if not loc_id:
                    unmatched.append({"dataset": raw_name, "key": str(k)})
                    continue

                if data_type == "numeric":
                    cleaned = clean_cell_value(v)
                    if cleaned["kind"] != "numeric":
                        continue
                    v_num, v_txt = cleaned["num"], None
                else:
                    v_num, v_txt = None, str(v).strip()

                existing = conn.execute(
                    "SELECT id FROM observations WHERE location_id = ? AND indicator_id = ? AND period_label = ?",
                    (loc_id, ind_id, p_label),
                ).fetchone()
                if existing:
                    obs_skipped += 1
                else:
                    conn.execute(
                        """
                        INSERT INTO observations (
                            location_id, indicator_id, period_label, period_sort,
                            value_num, value_text, source, data_status, import_id, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'actual', ?, ?)
                        """,
                        (loc_id, ind_id, p_label, p_sort, v_num, v_txt, source_str, import_id, ts),
                    )
                    obs_added += 1

        conn.execute(
            "UPDATE imports SET observations_added = ?, observations_skipped = ? WHERE id = ?",
            (obs_added, obs_skipped, import_id),
        )

    return {
        "datasets_processed": len(datasets),
        "source_observations": source_expected,
        "observations_added": obs_added,
        "observations_already_present": obs_skipped,
        "unmatched_count": len(unmatched),
        "unmatched_sample": unmatched[:15],
        "migrated_items": migrated_indicators,
        "verified": (obs_added + obs_skipped + len(unmatched)) == source_expected,
    }
