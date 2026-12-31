import json
import os
import re
import shutil
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DB_DIR = BASE_DIR / "database"
DB_PATH = DB_DIR / "india_atlas.db"

DEFAULT_CATEGORIES = [
    "Demographics",
    "Economy",
    "Education",
    "Health & Nutrition",
    "Geography",
    "Politics",
    "Agriculture",
    "Infrastructure",
    "Environment",
    "Society",
    "History",
    "Other",
]

STATE_CODES = {
    "andaman and nicobar islands": "AN",
    "andaman and nicobar island": "AN",
    "andhra pradesh": "AP",
    "arunachal pradesh": "AR",
    "assam": "AS",
    "bihar": "BR",
    "chandigarh": "CH",
    "chhattisgarh": "CG",
    "dadra and nagar haveli and daman and diu": "DN",
    "delhi": "DL",
    "nct of delhi": "DL",
    "goa": "GA",
    "gujarat": "GJ",
    "haryana": "HR",
    "himachal pradesh": "HP",
    "jammu and kashmir": "JK",
    "jharkhand": "JH",
    "karnataka": "KA",
    "kerala": "KL",
    "ladakh": "LA",
    "lakshadweep": "LD",
    "madhya pradesh": "MP",
    "maharashtra": "MH",
    "manipur": "MN",
    "meghalaya": "ML",
    "mizoram": "MZ",
    "nagaland": "NL",
    "odisha": "OD",
    "puducherry": "PY",
    "punjab": "PB",
    "rajasthan": "RJ",
    "sikkim": "SK",
    "tamil nadu": "TN",
    "telangana": "TS",
    "tripura": "TR",
    "uttar pradesh": "UP",
    "uttarakhand": "UK",
    "west bengal": "WB",
}

STATE_ALIASES = {
    "orissa": "odisha",
    "uttaranchal": "uttarakhand",
    "pondicherry": "puducherry",
    "delhi": "nct of delhi",
    "new delhi": "nct of delhi",
    "national capital territory of delhi": "nct of delhi",
    "nct delhi": "nct of delhi",
    "jammu kashmir": "jammu and kashmir",
    "j and k": "jammu and kashmir",
    "jk": "jammu and kashmir",
    "andaman and nicobar": "andaman and nicobar islands",
    "andaman and nicobar island": "andaman and nicobar islands",
    "andaman nicobar": "andaman and nicobar islands",
    "andaman nicobar islands": "andaman and nicobar islands",
    "a and n islands": "andaman and nicobar islands",
    "dadra and nagar haveli": "dadra and nagar haveli and daman and diu",
    "daman and diu": "dadra and nagar haveli and daman and diu",
    "dadra and nagar haveli and daman and diu": "dadra and nagar haveli and daman and diu",
    "dadara and nagar havelli": "dadra and nagar haveli and daman and diu",
    "dnh and dd": "dadra and nagar haveli and daman and diu",
    "dnh and daman and diu": "dadra and nagar haveli and daman and diu",
    "dnhdd": "dadra and nagar haveli and daman and diu",
    "arunanchal pradesh": "arunachal pradesh",
    "chhatisgarh": "chhattisgarh",
    "chattisgarh": "chhattisgarh",
    "telengana": "telangana",
    "tamilnadu": "tamil nadu",
    "maharastra": "maharashtra",
    "gujrat": "gujarat",
    "westbengal": "west bengal",
}

INDIA_NATIONAL_ALIASES = {
    "india",
    "all india",
    "all-india",
    "total",
    "india total",
    "national",
    "national total",
    "bharat",
    "country",
}


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def clean_str(val) -> str:
    if val is None:
        return ""
    return str(val).strip()


def norm_text(val) -> str:
    s = clean_str(val).lower()
    s = s.replace("&", " and ")
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def canonical_state_key(val) -> str:
    n = norm_text(val)
    return STATE_ALIASES.get(n, n)


def indicator_slug(name: str) -> str:
    s = clean_str(name)
    s = s.replace("%", " pct ").replace("₹", " inr ").replace("$", " usd ")
    return norm_text(s)


def format_code_num(val) -> str:
    if val is None or val == "":
        return ""
    if isinstance(val, float) and val.is_integer():
        return str(int(val))
    return str(val).strip()


def get_connection(db_path: Path = None) -> sqlite3.Connection:
    target = db_path or DB_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(target), timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


@contextmanager
def db_session(db_path: Path = None):
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS db_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS locations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    geo_type TEXT NOT NULL CHECK(geo_type IN ('national', 'states', 'districts', 'constituencies', 'assembly')),
    parent_state TEXT NOT NULL DEFAULT '',
    parent_location_id TEXT REFERENCES locations(id) ON DELETE SET NULL,
    official_code TEXT NOT NULL DEFAULT '',
    short_code TEXT NOT NULL DEFAULT '',
    extra_json TEXT NOT NULL DEFAULT '{}',
    aliases_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS location_aliases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    geo_type TEXT NOT NULL,
    alias_norm TEXT NOT NULL,
    location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    is_user_confirmed INTEGER NOT NULL DEFAULT 0,
    UNIQUE(geo_type, alias_norm)
);

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    sort_order INTEGER NOT NULL DEFAULT 100,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS indicators (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    short_name TEXT NOT NULL DEFAULT '',
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    subcategory TEXT NOT NULL DEFAULT '',
    geo_type TEXT NOT NULL CHECK(geo_type IN ('states', 'districts', 'constituencies', 'assembly')),
    data_type TEXT NOT NULL CHECK(data_type IN ('numeric', 'categorical', 'descriptive', 'historical')),
    unit TEXT NOT NULL DEFAULT '',
    default_source TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    display_format TEXT NOT NULL DEFAULT 'auto',
    ranking_preference TEXT NOT NULL DEFAULT 'higher_better',
    color_scheme TEXT NOT NULL DEFAULT 'teal',
    custom_stops_json TEXT,
    category_colors_json TEXT,
    weight_indicator_id INTEGER REFERENCES indicators(id) ON DELETE SET NULL,
    variant_group TEXT NOT NULL DEFAULT '',
    variant_key TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(geo_type, slug, data_type)
);

CREATE TABLE IF NOT EXISTS indicator_column_mappings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    geo_type TEXT NOT NULL,
    column_norm TEXT NOT NULL,
    indicator_id INTEGER NOT NULL REFERENCES indicators(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    UNIQUE(geo_type, column_norm)
);

CREATE TABLE IF NOT EXISTS indicator_direction_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    norm_key TEXT NOT NULL UNIQUE,
    direction TEXT NOT NULL DEFAULT 'neutral' CHECK(direction IN ('higher_better', 'lower_better', 'neutral')),
    source_note TEXT NOT NULL DEFAULT 'Final Mapping',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    sheet_name TEXT NOT NULL DEFAULT '',
    geo_type TEXT NOT NULL,
    detected_format TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'completed',
    rows_total INTEGER NOT NULL DEFAULT 0,
    observations_added INTEGER NOT NULL DEFAULT 0,
    observations_updated INTEGER NOT NULL DEFAULT 0,
    observations_skipped INTEGER NOT NULL DEFAULT 0,
    historical_added INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS observations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    indicator_id INTEGER NOT NULL REFERENCES indicators(id) ON DELETE CASCADE,
    period_label TEXT NOT NULL,
    period_sort INTEGER NOT NULL DEFAULT 0,
    value_num REAL,
    value_text TEXT,
    source TEXT NOT NULL DEFAULT '',
    data_status TEXT NOT NULL DEFAULT 'actual',
    import_id INTEGER REFERENCES imports(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(location_id, indicator_id, period_label)
);

CREATE TABLE IF NOT EXISTS historical_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    indicator_id INTEGER NOT NULL REFERENCES indicators(id) ON DELETE CASCADE,
    record_title TEXT NOT NULL,
    attributes_json TEXT NOT NULL DEFAULT '{}',
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    import_id INTEGER REFERENCES imports(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(location_id, indicator_id, record_title, start_date)
);

CREATE TABLE IF NOT EXISTS seat_candidates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    period_label TEXT NOT NULL,
    period_sort INTEGER NOT NULL DEFAULT 0,
    rank_pos INTEGER NOT NULL DEFAULT 0,
    candidate_name TEXT NOT NULL,
    party_name TEXT NOT NULL DEFAULT '',
    party_code TEXT NOT NULL DEFAULT '',
    party_symbol TEXT NOT NULL DEFAULT '',
    gender TEXT NOT NULL DEFAULT '',
    social_category TEXT NOT NULL DEFAULT '',
    age INTEGER,
    votes INTEGER,
    vote_share_pct REAL,
    total_valid_votes INTEGER,
    turnout_pct REAL,
    source TEXT NOT NULL DEFAULT '',
    import_id INTEGER REFERENCES imports(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(location_id, period_label, candidate_name, party_name)
);

CREATE INDEX IF NOT EXISTS idx_locations_geo ON locations(geo_type, parent_state);
CREATE INDEX IF NOT EXISTS idx_aliases_lookup ON location_aliases(geo_type, alias_norm);
CREATE INDEX IF NOT EXISTS idx_indicators_geo_type ON indicators(geo_type, data_type);
CREATE INDEX IF NOT EXISTS idx_obs_ind_period ON observations(indicator_id, period_sort, period_label);
CREATE INDEX IF NOT EXISTS idx_obs_loc ON observations(location_id);
CREATE INDEX IF NOT EXISTS idx_hist_ind_loc ON historical_records(indicator_id, location_id, start_date);
CREATE INDEX IF NOT EXISTS idx_seat_cand_loc_period ON seat_candidates(location_id, period_sort, period_label, rank_pos);
"""


def _load_atlas_js_payload(js_path: Path, prefix_candidates: tuple) -> object:
    raw = js_path.read_text(encoding="utf-8")
    for marker in prefix_candidates:
        idx = raw.find(marker)
        if idx != -1:
            payload = raw[idx + len(marker):].strip()
            if payload.endswith(";"):
                payload = payload[:-1]
            return json.loads(payload)
    raise ValueError(f"Could not find expected JS payload in {js_path}")


def _load_atlas_js_geojson(js_path: Path, data_key: str) -> dict:
    return _load_atlas_js_payload(
        js_path,
        (f'window.ATLAS_DATA["{data_key}"]=', f'window.ATLAS_DATA["{data_key}"] ='),
    )


def _seed_categories(conn: sqlite3.Connection) -> None:
    count = conn.execute("SELECT COUNT(*) FROM categories").fetchone()[0]
    if count > 0:
        return
    ts = now_iso()
    for idx, name in enumerate(DEFAULT_CATEGORIES):
        conn.execute(
            "INSERT OR IGNORE INTO categories (name, sort_order, created_at) VALUES (?, ?, ?)",
            (name, (idx + 1) * 10, ts),
        )


DISTRICT_LEGACY_MAP = {
    ("andaman and nicobar islands", "nicobars"): ("andaman and nicobar islands", "nicobar"),
    ("andaman and nicobar islands", "andaman"): ("andaman and nicobar islands", "south andaman"),
    ("andhra pradesh", "y s r"): ("andhra pradesh", "y s r kadapa"),
    ("andhra pradesh", "ysr"): ("andhra pradesh", "y s r kadapa"),
    ("andhra pradesh", "kadapa"): ("andhra pradesh", "y s r kadapa"),
    ("andhra pradesh", "ysr kadapa"): ("andhra pradesh", "y s r kadapa"),
    ("andhra pradesh", "sri potti sriramulu nellore"): ("andhra pradesh", "potti sriramulu nellore"),
    ("andhra pradesh", "sri potti sriramulu nello"): ("andhra pradesh", "potti sriramulu nellore"),
    ("andhra pradesh", "sps nellore"): ("andhra pradesh", "potti sriramulu nellore"),
    ("andhra pradesh", "nellore"): ("andhra pradesh", "potti sriramulu nellore"),
    ("andhra pradesh", "visakhapatanam"): ("andhra pradesh", "visakhapatnam"),
    ("andhra pradesh", "mahbubnagar"): ("telangana", "mahabubnagar"),
    ("andhra pradesh", "warangal"): ("telangana", "warangal urban"),
    ("arunachal pradesh", "papum pare"): ("arunachal pradesh", "papumpare"),
    ("assam", "kamrup"): ("assam", "kamrup rural"),
    ("assam", "kamrup metropolitan"): ("assam", "kamrup metro"),
    ("assam", "sivasagar"): ("assam", "sibsagar"),
    ("assam", "morigaon"): ("assam", "marigaon"),
    ("assam", "south salmara mankachar"): ("assam", "south salmara mancachar"),
    ("bihar", "kaimur bhabua"): ("bihar", "kaimur"),
    ("bihar", "pashchim champaran"): ("bihar", "pashchimi champaran"),
    ("bihar", "west champaran"): ("bihar", "pashchimi champaran"),
    ("bihar", "purba champaran"): ("bihar", "purbi champaran"),
    ("bihar", "east champaran"): ("bihar", "purbi champaran"),
    ("bihar", "jehanabad"): ("bihar", "jahanabad"),
    ("bihar", "saran chhapra"): ("bihar", "saran"),
    ("bihar", "chhapra"): ("bihar", "saran"),
    ("chhattisgarh", "koriya"): ("chhattisgarh", "korea"),
    ("chhattisgarh", "narayanpur"): ("chhattisgarh", "narainpur"),
    ("chhattisgarh", "rajnandgaon"): ("chhattisgarh", "raj nandgaon"),
    ("chhattisgarh", "kabeerdham"): ("chhattisgarh", "kabirdham"),
    ("chhattisgarh", "kawardha"): ("chhattisgarh", "kabirdham"),
    ("chhattisgarh", "dantewada"): ("chhattisgarh", "dakshin bastar dantewada"),
    ("chhattisgarh", "kodagaon"): ("chhattisgarh", "kondagaon"),
    ("chhattisgarh", "kanker"): ("chhattisgarh", "uttar bastar kanker"),
    ("chhattisgarh", "gaurella pendra marwahi"): ("chhattisgarh", "gaurela pendra marwahi"),
    ("gujarat", "ahmedabad"): ("gujarat", "ahmadabad"),
    ("gujarat", "aravali"): ("gujarat", "aravalli"),
    ("gujarat", "banas kantha"): ("gujarat", "banas kantha"),
    ("gujarat", "banaskantha"): ("gujarat", "banas kantha"),
    ("gujarat", "sabarkantha"): ("gujarat", "sabar kantha"),
    ("gujarat", "panchmahal"): ("gujarat", "panch mahals"),
    ("gujarat", "panchmahals"): ("gujarat", "panch mahals"),
    ("gujarat", "mehsana"): ("gujarat", "mahesana"),
    ("gujarat", "chhota udaipur"): ("gujarat", "chhota udepur"),
    ("gujarat", "chota udaipur"): ("gujarat", "chhota udepur"),
    ("gujarat", "chota udepur"): ("gujarat", "chhota udepur"),
    ("gujarat", "dohad"): ("gujarat", "dahod"),
    ("gujarat", "the dangs"): ("gujarat", "dangs"),
    ("gujarat", "dang"): ("gujarat", "dangs"),
    ("haryana", "gurgaon"): ("haryana", "gurugram"),
    ("haryana", "nuh"): ("haryana", "mewat"),
    ("jammu and kashmir", "bandipore"): ("jammu and kashmir", "bandipura"),
    ("jammu and kashmir", "baramulla"): ("jammu and kashmir", "baramula"),
    ("jammu and kashmir", "budgam"): ("jammu and kashmir", "badgam"),
    ("jammu and kashmir", "poonch"): ("jammu and kashmir", "punch"),
    ("jammu and kashmir", "shopian"): ("jammu and kashmir", "shupiyan"),
    ("jammu and kashmir", "leh ladakh"): ("ladakh", "leh"),
    ("jammu and kashmir", "kargil"): ("ladakh", "kargil"),
    ("jammu and kashmir", "rajouri"): ("jammu and kashmir", "rajauri"),
    ("jammu and kashmir", "reasi"): ("jammu and kashmir", "riasi"),
    ("jharkhand", "pashchimi singhbhum"): ("jharkhand", "west singhbhum"),
    ("jharkhand", "purbi singhbhum"): ("jharkhand", "east singhbhum"),
    ("jharkhand", "seraikela kharsawan"): ("jharkhand", "saraikela kharsawan"),
    ("karnataka", "bangalore"): ("karnataka", "bengaluru urban"),
    ("karnataka", "bangalore rural"): ("karnataka", "bengaluru rural"),
    ("karnataka", "belgaum"): ("karnataka", "belagavi"),
    ("karnataka", "bellary"): ("karnataka", "ballari"),
    ("karnataka", "bijapur"): ("karnataka", "vijayapura"),
    ("karnataka", "chikkaballapura"): ("karnataka", "chik ballapur"),
    ("karnataka", "chikkaballapur"): ("karnataka", "chik ballapur"),
    ("karnataka", "chikmagalur"): ("karnataka", "chikkamagaluru"),
    ("karnataka", "davanagere"): ("karnataka", "davangere"),
    ("karnataka", "gulbarga"): ("karnataka", "kalaburagi"),
    ("karnataka", "mysore"): ("karnataka", "mysuru"),
    ("karnataka", "ramanagara"): ("karnataka", "ramanagaram"),
    ("karnataka", "shimoga"): ("karnataka", "shivamogga"),
    ("karnataka", "tumkur"): ("karnataka", "tumakuru"),
    ("kerala", "pathanamthitta"): ("kerala", "pattanamthitta"),
    ("kerala", "thrissur"): ("kerala", "trissur"),
    ("madhya pradesh", "narsimhapur"): ("madhya pradesh", "narshimapura"),
    ("madhya pradesh", "neemuch"): ("madhya pradesh", "nimach"),
    ("madhya pradesh", "khargone west nimar"): ("madhya pradesh", "west nimar"),
    ("madhya pradesh", "khargone"): ("madhya pradesh", "west nimar"),
    ("madhya pradesh", "khandwa east nimar"): ("madhya pradesh", "east nimar"),
    ("madhya pradesh", "khandwa"): ("madhya pradesh", "east nimar"),
    ("madhya pradesh", "narmadapuram"): ("madhya pradesh", "hoshangabad"),
    ("madhya pradesh", "niwari"): ("madhya pradesh", "nivari"),
    ("maharashtra", "ahmadnagar"): ("maharashtra", "ahamadnagar"),
    ("maharashtra", "ahmednagar"): ("maharashtra", "ahamadnagar"),
    ("maharashtra", "ahilyanagar"): ("maharashtra", "ahamadnagar"),
    ("maharashtra", "amravati"): ("maharashtra", "amaravati"),
    ("maharashtra", "beed"): ("maharashtra", "bid"),
    ("maharashtra", "buldana"): ("maharashtra", "buldhana"),
    ("maharashtra", "gondiya"): ("maharashtra", "gondia"),
    ("maharashtra", "mumbai"): ("maharashtra", "mumbai city"),
    ("maharashtra", "mumbai suburban"): ("maharashtra", "sub urban mumbai"),
    ("maharashtra", "mumbai sub urban"): ("maharashtra", "sub urban mumbai"),
    ("maharashtra", "osmanabad"): ("maharashtra", "usmanabad"),
    ("maharashtra", "dharashiv"): ("maharashtra", "usmanabad"),
    ("maharashtra", "raigad"): ("maharashtra", "raygad"),
    ("maharashtra", "raigard"): ("maharashtra", "raygad"),
    ("maharashtra", "raigarh"): ("maharashtra", "raygad"),
    ("maharashtra", "chhatrapati sambhajinagar"): ("maharashtra", "aurangabad"),
    ("meghalaya", "ribhoi"): ("meghalaya", "ri bhoi"),
    ("meghalaya", "east jantia hills"): ("meghalaya", "east jaintia hills"),
    ("nagaland", "peren"): ("nagaland", "paren"),
    ("nct of delhi", "shahdara"): ("nct of delhi", "shahadra"),
    ("nct of delhi", "north delhi"): ("nct of delhi", "north"),
    ("nct of delhi", "south delhi"): ("nct of delhi", "south"),
    ("nct of delhi", "east delhi"): ("nct of delhi", "east"),
    ("nct of delhi", "west delhi"): ("nct of delhi", "west"),
    ("nct of delhi", "central delhi"): ("nct of delhi", "central"),
    ("nct of delhi", "north east delhi"): ("nct of delhi", "north east"),
    ("nct of delhi", "north west delhi"): ("nct of delhi", "north west"),
    ("nct of delhi", "south east delhi"): ("nct of delhi", "south east"),
    ("nct of delhi", "south west delhi"): ("nct of delhi", "south west"),
    ("odisha", "balangir"): ("odisha", "bolangir balangir"),
    ("odisha", "bolangir"): ("odisha", "bolangir balangir"),
    ("odisha", "baleshwar"): ("odisha", "balasore baleshwar"),
    ("odisha", "balasore"): ("odisha", "balasore baleshwar"),
    ("odisha", "bargarh"): ("odisha", "baragarh"),
    ("odisha", "baudh"): ("odisha", "baudh bauda"),
    ("odisha", "boudh"): ("odisha", "baudh bauda"),
    ("odisha", "debagarh"): ("odisha", "deogarh"),
    ("odisha", "jagatsinghapur"): ("odisha", "jagatsinghpur"),
    ("odisha", "kendrapara"): ("odisha", "kendraparha"),
    ("odisha", "kendujhar"): ("odisha", "keonjhar kendujhar"),
    ("odisha", "keonjhar"): ("odisha", "keonjhar kendujhar"),
    ("odisha", "nuapada"): ("odisha", "nuaparha"),
    ("odisha", "rayagada"): ("odisha", "rayagarha"),
    ("odisha", "sonepur"): ("odisha", "subarnapur"),
    ("punjab", "muktsar"): ("punjab", "sri muktsar sahib"),
    ("punjab", "sahibzada ajit singh nagar"): ("punjab", "sas nagar sahibzada ajit singh nagar"),
    ("punjab", "sas nagar"): ("punjab", "sas nagar sahibzada ajit singh nagar"),
    ("punjab", "mohali"): ("punjab", "sas nagar sahibzada ajit singh nagar"),
    ("punjab", "nawanshahr"): ("punjab", "shahid bhagat singh nagar"),
    ("punjab", "ropar"): ("punjab", "rupnagar"),
    ("rajasthan", "chittorgarh"): ("rajasthan", "chittaurgarh"),
    ("rajasthan", "dholpur"): ("rajasthan", "dhaulpur"),
    ("rajasthan", "jalore"): ("rajasthan", "jalor"),
    ("rajasthan", "jhunjhunu"): ("rajasthan", "jhunjhunun"),
    ("rajasthan", "rajsamand"): ("rajasthan", "raj samand"),
    ("rajasthan", "sri ganganagar"): ("rajasthan", "ganganagar"),
    ("sikkim", "north district"): ("sikkim", "north"),
    ("sikkim", "south district"): ("sikkim", "south"),
    ("sikkim", "east district"): ("sikkim", "east"),
    ("sikkim", "west district"): ("sikkim", "west"),
    ("sikkim", "gangtok"): ("sikkim", "east"),
    ("sikkim", "gyalshing"): ("sikkim", "west"),
    ("sikkim", "mangan"): ("sikkim", "north"),
    ("sikkim", "namchi"): ("sikkim", "south"),
    ("tamil nadu", "kancheepuram"): ("tamil nadu", "kanchipuram"),
    ("tamil nadu", "kanniyakumari"): ("tamil nadu", "kanyakumari"),
    ("tamil nadu", "the nilgiris"): ("tamil nadu", "nilgiris"),
    ("tamil nadu", "theni"): ("tamil nadu", "teni"),
    ("tamil nadu", "thiruvallur"): ("tamil nadu", "tiruvallur"),
    ("tamil nadu", "thoothukkudi"): ("tamil nadu", "tuticorin"),
    ("tamil nadu", "tiruchirappalli"): ("tamil nadu", "tiruchirapalli"),
    ("tamil nadu", "viluppuram"): ("tamil nadu", "villupuram"),
    ("telangana", "jagitial"): ("telangana", "jagtial"),
    ("telangana", "jangoan"): ("telangana", "jangaon"),
    ("telangana", "rajanna sircilla"): ("telangana", "ranjanna sircilla"),
    ("telangana", "ranga reddy"): ("telangana", "rangareddy"),
    ("telangana", "komaram bheem asifabad"): ("telangana", "kumuram bheem"),
    ("telangana", "kumuram bheem asifabad"): ("telangana", "kumuram bheem"),
    ("telangana", "mahbubnagar"): ("telangana", "mahabubnagar"),
    ("telangana", "yadadri bhongir"): ("telangana", "yadadri bhuvanagiri"),
    ("telangana", "hanamkonda"): ("telangana", "warangal urban"),
    ("telangana", "warangal"): ("telangana", "warangal urban"),
    ("tripura", "unakoti"): ("tripura", "unokoti"),
    ("uttar pradesh", "allahabad"): ("uttar pradesh", "prayagraj"),
    ("uttar pradesh", "ambedkar nagar"): ("uttar pradesh", "ambedkarnagar"),
    ("uttar pradesh", "bara banki"): ("uttar pradesh", "barabanki"),
    ("uttar pradesh", "faizabad"): ("uttar pradesh", "ayodhya"),
    ("uttar pradesh", "gautam buddha nagar"): ("uttar pradesh", "gautambudhnagar"),
    ("uttar pradesh", "ghazipur"): ("uttar pradesh", "gazipur"),
    ("uttar pradesh", "mahamaya nagar"): ("uttar pradesh", "hathras"),
    ("uttar pradesh", "jyotiba phule nagar"): ("uttar pradesh", "amroha"),
    ("uttar pradesh", "kanpur nagar"): ("uttar pradesh", "kanpur"),
    ("uttar pradesh", "rae bareli"): ("uttar pradesh", "raibeareli"),
    ("uttar pradesh", "raebareli"): ("uttar pradesh", "raibeareli"),
    ("uttar pradesh", "sant kabir nagar"): ("uttar pradesh", "santkabirnagar"),
    ("uttar pradesh", "mahrajganj"): ("uttar pradesh", "maharajganj"),
    ("uttar pradesh", "sant ravidas nagar bhadohi"): ("uttar pradesh", "bhadohi"),
    ("uttar pradesh", "sant ravidas nagar"): ("uttar pradesh", "bhadohi"),
    ("uttar pradesh", "kanshiram nagar"): ("uttar pradesh", "kasganj"),
    ("uttar pradesh", "lakhimpur kheri"): ("uttar pradesh", "kheri"),
    ("uttarakhand", "garhwal"): ("uttarakhand", "pauri garhwal"),
    ("uttarakhand", "hardwar"): ("uttarakhand", "haridwar"),
    ("west bengal", "cooch behar"): ("west bengal", "koch bihar"),
    ("west bengal", "coochbehar"): ("west bengal", "koch bihar"),
    ("west bengal", "howrah"): ("west bengal", "haora"),
    ("west bengal", "hooghly"): ("west bengal", "hugli"),
    ("west bengal", "hugli"): ("west bengal", "hugli"),
    ("west bengal", "darjeeling"): ("west bengal", "darjiling"),
    ("west bengal", "malda"): ("west bengal", "maldah"),
    ("west bengal", "purulia"): ("west bengal", "puruliya"),
    ("west bengal", "alipurduar"): ("west bengal", "alipur duar"),
    ("west bengal", "north 24 parganas"): ("west bengal", "north twenty four parganas"),
    ("west bengal", "north twenty four pargana"): ("west bengal", "north twenty four parganas"),
    ("west bengal", "south 24 parganas"): ("west bengal", "south twenty four parganas"),
    ("west bengal", "south twenty four pargana"): ("west bengal", "south twenty four parganas"),
}


def _seed_soi_districts(conn: sqlite3.Connection, state_id_by_canon: dict) -> dict:
    """Insert Survey of India districts and return {(st_canon, d_norm): loc_id}."""
    districts_fc = _load_atlas_js_geojson(DATA_DIR / "districts.js", "districts")
    dist_name_counts = {}
    dist_rows = []
    soi_by_key = {}
    soi_by_norm = {}

    for feat in districts_fc.get("features", []):
        props = feat.get("properties") or {}
        d_name = clean_str(props.get("DISTRICT") or props.get("dtname") or "Unknown District")
        st_name = clean_str(props.get("ST_NM") or "")
        st_canon = canonical_state_key(st_name)
        d_norm = norm_text(d_name)
        code = format_code_num(props.get("District_LGD") or props.get("DISTRICT_L") or props.get("censuscode")) or d_norm
        loc_id = f"dt:{st_canon}:{d_norm}:{code}"
        parent_id = state_id_by_canon.get(st_canon)
        dist_name_counts[d_norm] = dist_name_counts.get(d_norm, 0) + 1
        dist_rows.append((loc_id, d_name, st_name, st_canon, parent_id, code, d_norm, props))
        soi_by_key[(st_canon, d_norm)] = loc_id
        soi_by_norm.setdefault(d_norm, []).append(loc_id)

    conn.execute(
        "DELETE FROM location_aliases WHERE geo_type = 'districts' AND is_user_confirmed = 0"
    )
    for loc_id, d_name, st_name, st_canon, parent_id, code, d_norm, props in dist_rows:
        conn.execute(
            """
            INSERT OR IGNORE INTO locations
                (id, name, geo_type, parent_state, parent_location_id, official_code, short_code, extra_json, aliases_json)
            VALUES (?, ?, 'districts', ?, ?, ?, '', ?, ?)
            """,
            (
                loc_id,
                d_name,
                st_name,
                parent_id,
                code,
                json.dumps({
                    "state_lgd": props.get("State_LGD"),
                    "district_lgd": props.get("District_LGD") or props.get("DISTRICT_L"),
                }),
                json.dumps([f"{d_norm}|{st_canon}"]),
            ),
        )
        conn.execute(
            "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('districts', ?, ?, 0)",
            (f"{d_norm}|{st_canon}", loc_id),
        )
        if dist_name_counts.get(d_norm, 0) == 1:
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('districts', ?, ?, 0)",
                (d_norm, loc_id),
            )

    # Register Census 2011 / legacy spelling aliases pointing to SOI districts
    alias_bare_targets = {}
    for (old_st, old_dist), (new_st, new_dist) in DISTRICT_LEGACY_MAP.items():
        target_id = soi_by_key.get((new_st, new_dist))
        if target_id:
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('districts', ?, ?, 0)",
                (f"{old_dist}|{old_st}", target_id),
            )
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('districts', ?, ?, 0)",
                (f"{old_dist}|{new_st}", target_id),
            )
            alias_bare_targets.setdefault(old_dist, set()).add(target_id)

    for al_d, tgt_ids in alias_bare_targets.items():
        if len(tgt_ids) == 1 and al_d not in soi_by_norm:
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('districts', ?, ?, 0)",
                (al_d, next(iter(tgt_ids))),
            )

    conn.execute(
        "INSERT OR REPLACE INTO db_meta (key, value) VALUES ('districts_vintage', 'soi_733_v3')"
    )
    return {"by_key": soi_by_key, "by_norm": soi_by_norm, "ids": set(soi_by_key.values())}


def _sync_soi_districts_if_needed(conn: sqlite3.Connection) -> None:
    row = conn.execute("SELECT value FROM db_meta WHERE key = 'districts_vintage'").fetchone()
    if row and row[0] == "soi_733_v3":
        return

    # Clean known mistaken/bare-ambiguous overrides from earlier manual prompts
    conn.execute(
        "DELETE FROM location_aliases WHERE is_user_confirmed = 1 AND ("
        "(geo_type = 'districts' AND alias_norm = 'chhota udaipur|gujarat' AND location_id != 'dt:gujarat:chhota udepur:668') OR "
        "(geo_type = 'districts' AND alias_norm = 'south district|sikkim' AND location_id != 'dt:sikkim:south:227') OR "
        "(geo_type = 'districts' AND alias_norm = 'komaram bheem asifabad|telangana' AND location_id != 'dt:telangana:kumuram bheem:690') OR "
        "(geo_type = 'constituencies' AND alias_norm IN ('hamirpur', 'maharajganj', 'aurangabad'))"
        ")"
    )

    loc_count = conn.execute("SELECT COUNT(*) FROM locations WHERE geo_type = 'districts'").fetchone()[0]
    if loc_count == 0:
        return

    state_id_by_canon = {}
    for st in conn.execute("SELECT id, parent_state, name FROM locations WHERE geo_type = 'states'").fetchall():
        state_id_by_canon[canonical_state_key(st["name"])] = st["id"]

    soi = _seed_soi_districts(conn, state_id_by_canon)
    soi_ids = soi["ids"]
    soi_by_key = soi["by_key"]
    soi_by_norm = soi["by_norm"]

    old_rows = conn.execute(
        "SELECT id, name, parent_state FROM locations WHERE geo_type = 'districts'"
    ).fetchall()
    remap = {}
    for r in old_rows:
        old_id = r["id"]
        if old_id in soi_ids:
            continue
        st_canon = canonical_state_key(r["parent_state"])
        d_norm = norm_text(r["name"])
        new_id = soi_by_key.get((st_canon, d_norm))
        if not new_id and (st_canon, d_norm) in DISTRICT_LEGACY_MAP:
            new_st, new_d = DISTRICT_LEGACY_MAP[(st_canon, d_norm)]
            new_id = soi_by_key.get((new_st, new_d))
        if not new_id:
            cands = soi_by_norm.get(d_norm, [])
            if len(cands) == 1:
                new_id = cands[0]
        if new_id and new_id != old_id:
            remap[old_id] = new_id

    for old_id, new_id in remap.items():
        # Move observations cleanly (ignore if new_id already has a row for same indicator+period)
        conn.execute(
            """
            INSERT OR IGNORE INTO observations
                (location_id, indicator_id, period_label, period_sort, value_num, value_text, source, data_status, import_id, updated_at)
            SELECT ?, indicator_id, period_label, period_sort, value_num, value_text, source, data_status, import_id, updated_at
            FROM observations WHERE location_id = ?
            """,
            (new_id, old_id),
        )
        conn.execute("DELETE FROM observations WHERE location_id = ?", (old_id,))
        conn.execute("UPDATE historical_records SET location_id = ? WHERE location_id = ?", (new_id, old_id))
        conn.execute("DELETE FROM location_aliases WHERE location_id = ?", (old_id,))

    # Remove obsolete legacy district rows that have no remaining observations/records
    for r in old_rows:
        old_id = r["id"]
        if old_id in soi_ids:
            continue
        has_obs = conn.execute("SELECT 1 FROM observations WHERE location_id = ? LIMIT 1", (old_id,)).fetchone()
        has_hist = conn.execute("SELECT 1 FROM historical_records WHERE location_id = ? LIMIT 1", (old_id,)).fetchone()
        if not has_obs and not has_hist:
            conn.execute("DELETE FROM locations WHERE id = ?", (old_id,))


CONSTITUENCY_ALIASES = {
    # Andaman & Nicobar
    ("andaman and nicobar", "andaman and nicobar islands"): ("andaman and nicobar islands", "andaman and nicobar islands"),
    ("a and n islands", "andaman and nicobar islands"): ("andaman and nicobar islands", "andaman and nicobar islands"),
    ("andaman nicobar islands", "andaman and nicobar islands"): ("andaman and nicobar islands", "andaman and nicobar islands"),
    # Andhra Pradesh & Telangana (including pre-2014 AP parent state for Telangana seats)
    ("anakapalle", "andhra pradesh"): ("anakapalli", "andhra pradesh"),
    ("narsaraopet", "andhra pradesh"): ("narasaraopet", "andhra pradesh"),
    ("kurnoolu", "andhra pradesh"): ("kurnool", "andhra pradesh"),
    ("ananthapur", "andhra pradesh"): ("anantapur", "andhra pradesh"),
    ("ananthapuramu", "andhra pradesh"): ("anantapur", "andhra pradesh"),
    ("anantapuramu", "andhra pradesh"): ("anantapur", "andhra pradesh"),
    ("thirupathi", "andhra pradesh"): ("tirupati", "andhra pradesh"),
    ("rajamahendravaram", "andhra pradesh"): ("rajahmundry", "andhra pradesh"),
    ("narasapuram", "andhra pradesh"): ("narsapuram", "andhra pradesh"),
    ("cuddapah", "andhra pradesh"): ("kadapa", "andhra pradesh"),
    ("ysr kadapa", "andhra pradesh"): ("kadapa", "andhra pradesh"),
    ("vizag", "andhra pradesh"): ("visakhapatnam", "andhra pradesh"),
    ("peddapalli", "telangana"): ("peddapalle", "telangana"),
    ("mahbubnagar", "telangana"): ("mahabubnagar", "telangana"),
    ("zaheerabad", "telangana"): ("zahirabad", "telangana"),
    ("chelvella", "telangana"): ("chevella", "telangana"),
    ("adilabad", "andhra pradesh"): ("adilabad", "telangana"),
    ("bhongir", "andhra pradesh"): ("bhongir", "telangana"),
    ("chevella", "andhra pradesh"): ("chevella", "telangana"),
    ("hyderabad", "andhra pradesh"): ("hyderabad", "telangana"),
    ("karimnagar", "andhra pradesh"): ("karimnagar", "telangana"),
    ("khammam", "andhra pradesh"): ("khammam", "telangana"),
    ("mahabubabad", "andhra pradesh"): ("mahabubabad", "telangana"),
    ("mahabubnagar", "andhra pradesh"): ("mahabubnagar", "telangana"),
    ("mahbubnagar", "andhra pradesh"): ("mahabubnagar", "telangana"),
    ("malkajgiri", "andhra pradesh"): ("malkajgiri", "telangana"),
    ("medak", "andhra pradesh"): ("medak", "telangana"),
    ("nagarkurnool", "andhra pradesh"): ("nagarkurnool", "telangana"),
    ("nalgonda", "andhra pradesh"): ("nalgonda", "telangana"),
    ("nizamabad", "andhra pradesh"): ("nizamabad", "telangana"),
    ("peddapalle", "andhra pradesh"): ("peddapalle", "telangana"),
    ("peddapalli", "andhra pradesh"): ("peddapalle", "telangana"),
    ("secunderabad", "andhra pradesh"): ("secunderabad", "telangana"),
    ("warangal", "andhra pradesh"): ("warangal", "telangana"),
    ("zahirabad", "andhra pradesh"): ("zahirabad", "telangana"),
    # Assam
    ("guwahati", "assam"): ("gauhati", "assam"),
    ("nagaon", "assam"): ("nowgong", "assam"),
    ("diphu", "assam"): ("autonomous district", "assam"),
    ("darrang udalguri", "assam"): ("mangaldoi", "assam"),
    ("kaziranga", "assam"): ("kaliabor", "assam"),
    ("sonitpur", "assam"): ("tezpur", "assam"),
    # Bihar & Jharkhand
    ("patliputra", "bihar"): ("pataliputra", "bihar"),
    ("jehanabad", "bihar"): ("jahanabad", "bihar"),
    ("valmikinagar", "bihar"): ("valmiki nagar", "bihar"),
    ("pashchim champaran", "bihar"): ("paschim champaran", "bihar"),
    ("purba champaran", "bihar"): ("purvi champaran", "bihar"),
    ("koderma", "jharkhand"): ("kodarma", "jharkhand"),
    # Chhattisgarh & Madhya Pradesh
    ("sarguja", "chhattisgarh"): ("surguja", "chhattisgarh"),
    ("janjgir", "chhattisgarh"): ("janjgir champa", "chhattisgarh"),
    ("narmadapuram", "madhya pradesh"): ("hoshangabad", "madhya pradesh"),
    ("mandsaur", "madhya pradesh"): ("mandsour", "madhya pradesh"),
    # Dadra & Nagar Haveli and Daman & Diu
    ("dadar and nagar haveli", "dadra and nagar haveli and daman and diu"): ("dadra and nagar haveli", "dadra and nagar haveli and daman and diu"),
    ("dadra nagar haveli", "dadra and nagar haveli and daman and diu"): ("dadra and nagar haveli", "dadra and nagar haveli and daman and diu"),
    ("daman diu", "dadra and nagar haveli and daman and diu"): ("daman and diu", "dadra and nagar haveli and daman and diu"),
    # Gujarat
    ("kutch", "gujarat"): ("kachchh", "gujarat"),
    ("mehsana", "gujarat"): ("mahesana", "gujarat"),
    ("banas kantha", "gujarat"): ("banaskantha", "gujarat"),
    ("sabar kantha", "gujarat"): ("sabarkantha", "gujarat"),
    ("panchmahals", "gujarat"): ("panchmahal", "gujarat"),
    ("chhota udepur", "gujarat"): ("chhota udaipur", "gujarat"),
    # Haryana & Punjab
    ("gurugram", "haryana"): ("gurgaon", "haryana"),
    ("bhiwani mahendergarh", "haryana"): ("bhiwani mahendragarh", "haryana"),
    ("ferozepur", "punjab"): ("firozpur", "punjab"),
    ("bhatinda", "punjab"): ("bathinda", "punjab"),
    ("sri anandpur sahib", "punjab"): ("anandpur sahib", "punjab"),
    # Jammu & Kashmir and Ladakh (post-2019 UT split)
    ("anantnag rajouri", "jammu and kashmir"): ("anantnag", "jammu and kashmir"),
    ("ladakh", "ladakh"): ("ladakh", "jammu and kashmir"),
    # Karnataka
    ("chikkballapur", "karnataka"): ("chikkaballapur", "karnataka"),
    ("chickballapur", "karnataka"): ("chikkaballapur", "karnataka"),
    ("chikodi", "karnataka"): ("chikkodi", "karnataka"),
    ("chamrajnagar", "karnataka"): ("chamarajanagar", "karnataka"),
    ("bengaluru rural", "karnataka"): ("bangalore rural", "karnataka"),
    ("bengaluru north", "karnataka"): ("bangalore north", "karnataka"),
    ("bengaluru central", "karnataka"): ("bangalore central", "karnataka"),
    ("bengaluru south", "karnataka"): ("bangalore south", "karnataka"),
    ("belagavi", "karnataka"): ("belgaum", "karnataka"),
    ("vijayapura", "karnataka"): ("bijapur", "karnataka"),
    ("kalaburagi", "karnataka"): ("gulbarga", "karnataka"),
    ("ballari", "karnataka"): ("bellary", "karnataka"),
    ("shivamogga", "karnataka"): ("shimoga", "karnataka"),
    ("tumakuru", "karnataka"): ("tumkur", "karnataka"),
    ("mysuru", "karnataka"): ("mysore", "karnataka"),
    ("davangere", "karnataka"): ("davanagere", "karnataka"),
    ("dakshin kannada", "karnataka"): ("dakshina kannada", "karnataka"),
    ("uttar kannada", "karnataka"): ("uttara kannada", "karnataka"),
    ("udupi chikkamagaluru", "karnataka"): ("udupi chikmagalur", "karnataka"),
    ("udupi chikmaglur", "karnataka"): ("udupi chikmagalur", "karnataka"),
    # Kerala
    ("trivandrum", "kerala"): ("thiruvananthapuram", "kerala"),
    ("badagara", "kerala"): ("vadakara", "kerala"),
    ("kasargod", "kerala"): ("kasaragod", "kerala"),
    ("mavelikara", "kerala"): ("mavelikkara", "kerala"),
    # Maharashtra
    ("hatkanangale", "maharashtra"): ("hatkanangle", "maharashtra"),
    ("dharashiv", "maharashtra"): ("osmanabad", "maharashtra"),
    ("usmanabad", "maharashtra"): ("osmanabad", "maharashtra"),
    ("ahilyanagar", "maharashtra"): ("ahmednagar", "maharashtra"),
    ("ahamadnagar", "maharashtra"): ("ahmednagar", "maharashtra"),
    ("chhatrapati sambhajinagar", "maharashtra"): ("aurangabad", "maharashtra"),
    ("sambhajinagar", "maharashtra"): ("aurangabad", "maharashtra"),
    ("raigard", "maharashtra"): ("raigad", "maharashtra"),
    ("raygad", "maharashtra"): ("raigad", "maharashtra"),
    ("bid", "maharashtra"): ("beed", "maharashtra"),
    ("bhandara gondia", "maharashtra"): ("bhandara gondiya", "maharashtra"),
    # Odisha
    ("baleshwar", "odisha"): ("balasore", "odisha"),
    ("balangir", "odisha"): ("bolangir", "odisha"),
    ("kendujhar", "odisha"): ("keonjhar", "odisha"),
    ("nowrangpur", "odisha"): ("nabarangpur", "odisha"),
    ("brahmapur", "odisha"): ("berhampur", "odisha"),
    # Puducherry & Tamil Nadu
    ("pondicherry", "puducherry"): ("puducherry", "puducherry"),
    ("tiruvallur", "tamil nadu"): ("thiruvallur", "tamil nadu"),
    ("kanchipuram", "tamil nadu"): ("kancheepuram", "tamil nadu"),
    ("villupuram", "tamil nadu"): ("viluppuram", "tamil nadu"),
    ("kanyakumari", "tamil nadu"): ("kanniyakumari", "tamil nadu"),
    ("tiruchirapalli", "tamil nadu"): ("tiruchirappalli", "tamil nadu"),
    ("trichy", "tamil nadu"): ("tiruchirappalli", "tamil nadu"),
    ("thoothukudi", "tamil nadu"): ("thoothukkudi", "tamil nadu"),
    ("tuticorin", "tamil nadu"): ("thoothukkudi", "tamil nadu"),
    ("mayiladuturai", "tamil nadu"): ("mayiladuthurai", "tamil nadu"),
    # Rajasthan
    ("sri ganganagar", "rajasthan"): ("ganganagar", "rajasthan"),
    ("jhunjhunun", "rajasthan"): ("jhunjhunu", "rajasthan"),
    ("chittaurgarh", "rajasthan"): ("chittorgarh", "rajasthan"),
    # Uttar Pradesh & Uttarakhand
    ("prayagraj", "uttar pradesh"): ("allahabad", "uttar pradesh"),
    ("ayodhya", "uttar pradesh"): ("faizabad", "uttar pradesh"),
    ("baharaich", "uttar pradesh"): ("bahraich", "uttar pradesh"),
    ("gautam budh nagar", "uttar pradesh"): ("gautam buddha nagar", "uttar pradesh"),
    ("kushinagar", "uttar pradesh"): ("kushi nagar", "uttar pradesh"),
    ("sant kabirnagar", "uttar pradesh"): ("sant kabir nagar", "uttar pradesh"),
    ("raebareli", "uttar pradesh"): ("rae bareli", "uttar pradesh"),
    ("kanpur nagar", "uttar pradesh"): ("kanpur", "uttar pradesh"),
    ("lakhimpur kheri", "uttar pradesh"): ("kheri", "uttar pradesh"),
    ("shravasti", "uttar pradesh"): ("shrawasti", "uttar pradesh"),
    ("machhali shahr", "uttar pradesh"): ("machhlishahr", "uttar pradesh"),
    ("pauri garhwal", "uttarakhand"): ("garhwal", "uttarakhand"),
    ("nainital udham singh nagar", "uttarakhand"): ("nainital udhamsingh nagar", "uttarakhand"),
    ("hardwar", "uttarakhand"): ("haridwar", "uttarakhand"),
    # West Bengal
    ("coochbehar", "west bengal"): ("cooch behar", "west bengal"),
    ("koch bihar", "west bengal"): ("cooch behar", "west bengal"),
    ("barrackpur", "west bengal"): ("barrackpore", "west bengal"),
    ("sreerampur", "west bengal"): ("serampore", "west bengal"),
    ("arambag", "west bengal"): ("arambagh", "west bengal"),
    ("haora", "west bengal"): ("howrah", "west bengal"),
    ("hugli", "west bengal"): ("hooghly", "west bengal"),
    ("darjiling", "west bengal"): ("darjeeling", "west bengal"),
    ("maldah north", "west bengal"): ("maldaha uttar", "west bengal"),
    ("maldah south", "west bengal"): ("maldaha dakshin", "west bengal"),
    ("malda uttar", "west bengal"): ("maldaha uttar", "west bengal"),
    ("malda dakshin", "west bengal"): ("maldaha dakshin", "west bengal"),
    ("behrampur", "west bengal"): ("baharampur", "west bengal"),
    ("berhampore", "west bengal"): ("baharampur", "west bengal"),
    ("burdwan purba", "west bengal"): ("bardhaman purba", "west bengal"),
    ("barddhaman purba", "west bengal"): ("bardhaman purba", "west bengal"),
    ("burdwan durgapur", "west bengal"): ("bardhaman durgapur", "west bengal"),
    ("barddhaman durgapur", "west bengal"): ("bardhaman durgapur", "west bengal"),
    ("midnapore", "west bengal"): ("medinipur", "west bengal"),
    ("puruliya", "west bengal"): ("purulia", "west bengal"),
    ("alipurduar", "west bengal"): ("alipurduars", "west bengal"),
    ("joynagar", "west bengal"): ("jaynagar", "west bengal"),
    ("dumdum", "west bengal"): ("dum dum", "west bengal"),
    ("calcutta north", "west bengal"): ("kolkata uttar", "west bengal"),
    ("calcutta south", "west bengal"): ("kolkata dakshin", "west bengal"),
}


def _seed_constituencies(conn: sqlite3.Connection, state_id_by_canon: dict) -> dict:
    pcs_fc = _load_atlas_js_geojson(DATA_DIR / "constituencies.js", "constituencies")
    pc_name_counts = {}
    pc_rows = []
    by_key = {}
    for feat in pcs_fc.get("features", []):
        props = feat.get("properties") or {}
        pc_name = clean_str(props.get("pc_name") or props.get("PC_NAME") or "Unknown Constituency")
        st_name = clean_str(props.get("st_name") or props.get("ST_NM") or "")
        st_canon = canonical_state_key(st_name)
        pc_norm = norm_text(pc_name)
        pc_id = format_code_num(props.get("pc_id"))
        loc_id = f"pc:{st_canon}:{pc_norm}:{pc_id}"
        parent_id = state_id_by_canon.get(st_canon)
        pc_name_counts[pc_norm] = pc_name_counts.get(pc_norm, 0) + 1
        pc_rows.append((loc_id, pc_name, st_name, st_canon, parent_id, pc_id, pc_norm, props))
        by_key[(pc_norm, st_canon)] = loc_id

    conn.execute("DELETE FROM location_aliases WHERE geo_type = 'constituencies' AND is_user_confirmed = 0")
    for loc_id, pc_name, st_name, st_canon, parent_id, pc_id, pc_norm, props in pc_rows:
        conn.execute(
            """
            INSERT OR IGNORE INTO locations
                (id, name, geo_type, parent_state, parent_location_id, official_code, short_code, extra_json, aliases_json)
            VALUES (?, ?, 'constituencies', ?, ?, ?, '', ?, ?)
            """,
            (
                loc_id,
                pc_name,
                st_name,
                parent_id,
                pc_id,
                json.dumps({"pc_no": props.get("pc_no"), "pc_category": props.get("pc_category")}),
                json.dumps([f"{pc_norm}|{st_canon}"]),
            ),
        )
        conn.execute(
            "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies', ?, ?, 0)",
            (f"{pc_norm}|{st_canon}", loc_id),
        )
        # Also register pre-merger UT state tag when geojson parent_state is Dadra & Nagar Haveli / Daman & Diu
        st_raw_norm = norm_text(st_name)
        if st_raw_norm and st_raw_norm != st_canon:
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies', ?, ?, 0)",
                (f"{pc_norm}|{st_raw_norm}", loc_id),
            )
        if pc_name_counts.get(pc_norm, 0) == 1:
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies', ?, ?, 0)",
                (pc_norm, loc_id),
            )

    # Track alias uniqueness before adding bare aliases
    alias_targets = {}
    for (al_pc, al_st), (tgt_pc, tgt_st) in CONSTITUENCY_ALIASES.items():
        tgt_id = by_key.get((tgt_pc, tgt_st))
        if not tgt_id:
            continue
        conn.execute(
            "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies', ?, ?, 0)",
            (f"{al_pc}|{al_st}", tgt_id),
        )
        conn.execute(
            "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies', ?, ?, 0)",
            (f"{al_pc}|{tgt_st}", tgt_id),
        )
        # Also support DNHDD legacy parent state labels
        if al_st == "dadra and nagar haveli and daman and diu":
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies', ?, ?, 0)",
                (f"{al_pc}|dadra and nagar haveli", tgt_id),
            )
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies', ?, ?, 0)",
                (f"{al_pc}|daman and diu", tgt_id),
            )
        alias_targets.setdefault(al_pc, set()).add(tgt_id)

    for al_pc, ids_set in alias_targets.items():
        if len(ids_set) == 1 and al_pc not in pc_name_counts:
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies', ?, ?, 0)",
                (al_pc, next(iter(ids_set))),
            )

    conn.execute("INSERT OR REPLACE INTO db_meta (key, value) VALUES ('constituencies_vintage', 'pc_543_v3')")
    return {loc_id for loc_id, *_ in pc_rows}


def _sync_constituencies_if_needed(conn: sqlite3.Connection) -> None:
    row = conn.execute("SELECT value FROM db_meta WHERE key = 'constituencies_vintage'").fetchone()
    if row and row[0] == "pc_543_v3":
        return

    loc_count = conn.execute("SELECT COUNT(*) FROM locations WHERE geo_type = 'constituencies' AND short_code != 'pre2008'").fetchone()[0]
    if loc_count == 0:
        return

    for bare_dup in ("aurangabad", "hamirpur", "maharajganj"):
        conn.execute(
            "DELETE FROM location_aliases WHERE geo_type = 'constituencies' AND alias_norm = ?",
            (bare_dup,),
        )

    state_id_by_canon = {}
    for st in conn.execute("SELECT id, name FROM locations WHERE geo_type = 'states'").fetchall():
        state_id_by_canon[canonical_state_key(st["name"])] = st["id"]

    valid_ids = _seed_constituencies(conn, state_id_by_canon)

    # Migrate legacy pc:maharashtra:mumbai south:2730 -> pc:maharashtra:mumbai south central:2730
    old_id = "pc:maharashtra:mumbai south:2730"
    new_id = "pc:maharashtra:mumbai south central:2730"
    if old_id not in valid_ids and new_id in valid_ids:
        has_old = conn.execute("SELECT 1 FROM locations WHERE id = ?", (old_id,)).fetchone()
        if has_old:
            conn.execute(
                """
                INSERT OR IGNORE INTO observations
                    (location_id, indicator_id, period_label, period_sort, value_num, value_text, source, data_status, import_id, updated_at)
                SELECT ?, indicator_id, period_label, period_sort, value_num, value_text, source, data_status, import_id, updated_at
                FROM observations WHERE location_id = ?
                """,
                (new_id, old_id),
            )
            conn.execute("DELETE FROM observations WHERE location_id = ?", (old_id,))
            conn.execute("UPDATE historical_records SET location_id = ? WHERE location_id = ?", (new_id, old_id))
            conn.execute("DELETE FROM location_aliases WHERE location_id = ?", (old_id,))
            conn.execute("DELETE FROM locations WHERE id = ?", (old_id,))


CONSTITUENCY_ALIASES_PRE2008 = {
    # Andaman & Nicobar
    ("andaman and nicobar", "andaman and nicobar islands"): ("andaman and nicobar islands", "andaman and nicobar islands"),
    ("a and n islands", "andaman and nicobar islands"): ("andaman and nicobar islands", "andaman and nicobar islands"),
    # Andhra Pradesh (2004 undivided AP spellings + modern Telangana labels)
    ("tirupati", "andhra pradesh"): ("tirupathi", "andhra pradesh"),
    ("thirupathi", "andhra pradesh"): ("tirupathi", "andhra pradesh"),
    ("peddapalle", "andhra pradesh"): ("peddapalli", "andhra pradesh"),
    ("mahbubnagar", "andhra pradesh"): ("mahabubnagar", "andhra pradesh"),
    ("miryalaguda", "andhra pradesh"): ("miryalguda", "andhra pradesh"),
    ("narsaraopet", "andhra pradesh"): ("narasaraopet", "andhra pradesh"),
    ("narsapuram", "andhra pradesh"): ("narasapur", "andhra pradesh"),
    ("narasapuram", "andhra pradesh"): ("narasapur", "andhra pradesh"),
    ("narsapur", "andhra pradesh"): ("narasapur", "andhra pradesh"),
    ("kadapa", "andhra pradesh"): ("cuddapah", "andhra pradesh"),
    ("ysr kadapa", "andhra pradesh"): ("cuddapah", "andhra pradesh"),
    ("anakapalle", "andhra pradesh"): ("anakapalli", "andhra pradesh"),
    ("kurnoolu", "andhra pradesh"): ("kurnool", "andhra pradesh"),
    ("ananthapur", "andhra pradesh"): ("anantapur", "andhra pradesh"),
    ("parvatipuram", "andhra pradesh"): ("parvathipuram", "andhra pradesh"),
    ("rajamahendravaram", "andhra pradesh"): ("rajahmundry", "andhra pradesh"),
    ("vizag", "andhra pradesh"): ("visakhapatnam", "andhra pradesh"),
    # Assam
    ("guwahati", "assam"): ("gauhati", "assam"),
    ("nagaon", "assam"): ("nowgong", "assam"),
    # Bihar (including pre-2000 Jharkhand)
    ("munger", "bihar"): ("monghyr", "bihar"),
    ("purnia", "bihar"): ("purnea", "bihar"),
    ("koderma", "jharkhand"): ("kodarma", "jharkhand"),
    ("koderma", "bihar"): ("kodarma", "jharkhand"),
    # DNH & Daman & Diu
    ("dadar and nagar haveli", "dadra and nagar haveli and daman and diu"): ("dadra and nagar haveli", "dadra and nagar haveli and daman and diu"),
    ("daman diu", "dadra and nagar haveli and daman and diu"): ("daman and diu", "dadra and nagar haveli and daman and diu"),
    # Gujarat
    ("vadodara", "gujarat"): ("baroda", "gujarat"),
    ("bharuch", "gujarat"): ("broach", "gujarat"),
    ("valsad", "gujarat"): ("bulsar", "gujarat"),
    ("dahod", "gujarat"): ("dohad", "gujarat"),
    ("kheda", "gujarat"): ("kaira", "gujarat"),
    ("kachchh", "gujarat"): ("kutch", "gujarat"),
    ("mahesana", "gujarat"): ("mehsana", "gujarat"),
    ("banas kantha", "gujarat"): ("banaskantha", "gujarat"),
    ("sabar kantha", "gujarat"): ("sabarkantha", "gujarat"),
    ("chhota udepur", "gujarat"): ("chhota udaipur", "gujarat"),
    # Haryana & Himachal Pradesh
    ("hisar", "haryana"): ("hissar", "haryana"),
    ("sonipat", "haryana"): ("sonepat", "haryana"),
    ("shimla", "himachal pradesh"): ("simla", "himachal pradesh"),
    # Jammu & Kashmir / Ladakh
    ("ladakh", "ladakh"): ("ladakh", "jammu and kashmir"),
    ("baramula", "jammu and kashmir"): ("baramulla", "jammu and kashmir"),
    ("ananthnag", "jammu and kashmir"): ("anantnag", "jammu and kashmir"),
    ("anantnag rajouri", "jammu and kashmir"): ("anantnag", "jammu and kashmir"),
    # Karnataka
    ("chikkaballapur", "karnataka"): ("chikballapur", "karnataka"),
    ("chikkballapur", "karnataka"): ("chikballapur", "karnataka"),
    ("chickballapur", "karnataka"): ("chikballapur", "karnataka"),
    ("chikmaglur", "karnataka"): ("chikmagalur", "karnataka"),
    ("chikkamagaluru", "karnataka"): ("chikmagalur", "karnataka"),
    ("dharwar north", "karnataka"): ("dharwad north", "karnataka"),
    ("dharwar south", "karnataka"): ("dharwad south", "karnataka"),
    ("uttara kannada", "karnataka"): ("kanara", "karnataka"),
    ("dakshina kannada", "karnataka"): ("mangalore", "karnataka"),
    ("bengaluru north", "karnataka"): ("bangalore north", "karnataka"),
    ("bengaluru south", "karnataka"): ("bangalore south", "karnataka"),
    ("belagavi", "karnataka"): ("belgaum", "karnataka"),
    ("ballari", "karnataka"): ("bellary", "karnataka"),
    ("vijayapura", "karnataka"): ("bijapur", "karnataka"),
    ("kalaburagi", "karnataka"): ("gulbarga", "karnataka"),
    ("mysuru", "karnataka"): ("mysore", "karnataka"),
    ("shivamogga", "karnataka"): ("shimoga", "karnataka"),
    ("tumakuru", "karnataka"): ("tumkur", "karnataka"),
    ("chikodi", "karnataka"): ("chikkodi", "karnataka"),
    ("chamrajnagar", "karnataka"): ("chamarajanagar", "karnataka"),
    # Kerala
    ("alappuzha", "kerala"): ("alleppey", "kerala"),
    ("kozhikode", "kerala"): ("calicut", "kerala"),
    ("kannur", "kerala"): ("cannanore", "kerala"),
    ("mavelikkara", "kerala"): ("mavelikara", "kerala"),
    ("palakkad", "kerala"): ("palghat", "kerala"),
    ("kollam", "kerala"): ("quilon", "kerala"),
    ("thrissur", "kerala"): ("trichur", "kerala"),
    ("thiruvananthapuram", "kerala"): ("trivandrum", "kerala"),
    ("vadakara", "kerala"): ("badagara", "kerala"),
    ("kasargod", "kerala"): ("kasaragod", "kerala"),
    # Maharashtra
    ("bombay north", "maharashtra"): ("mumbai north", "maharashtra"),
    ("bombay north central", "maharashtra"): ("mumbai north central", "maharashtra"),
    ("bombay north east", "maharashtra"): ("mumbai north east", "maharashtra"),
    ("bombay north west", "maharashtra"): ("mumbai north west", "maharashtra"),
    ("bombay south", "maharashtra"): ("mumbai south", "maharashtra"),
    ("bombay south central", "maharashtra"): ("mumbai south central", "maharashtra"),
    ("raigad", "maharashtra"): ("kolaba", "maharashtra"),
    ("dharashiv", "maharashtra"): ("osmanabad", "maharashtra"),
    ("usmanabad", "maharashtra"): ("osmanabad", "maharashtra"),
    ("chhatrapati sambhajinagar", "maharashtra"): ("aurangabad", "maharashtra"),
    ("sambhajinagar", "maharashtra"): ("aurangabad", "maharashtra"),
    ("bid", "maharashtra"): ("beed", "maharashtra"),
    ("ahmed nagar", "maharashtra"): ("ahmednagar", "maharashtra"),
    ("ahilyanagar", "maharashtra"): ("ahmednagar", "maharashtra"),
    # Madhya Pradesh & Chhattisgarh
    ("mandsour", "madhya pradesh"): ("mandsaur", "madhya pradesh"),
    ("narmadapuram", "madhya pradesh"): ("hoshangabad", "madhya pradesh"),
    ("sarguja", "chhattisgarh"): ("surguja", "chhattisgarh"),
    ("sarguja", "madhya pradesh"): ("surguja", "chhattisgarh"),
    ("janjgir champa", "chhattisgarh"): ("janjgir", "chhattisgarh"),
    # Odisha
    ("baleshwar", "odisha"): ("balasore", "odisha"),
    ("brahmapur", "odisha"): ("berhampur", "odisha"),
    ("balangir", "odisha"): ("bolangir", "odisha"),
    ("kendujhar", "odisha"): ("keonjhar", "odisha"),
    ("nabarangpur", "odisha"): ("nowrangpur", "odisha"),
    ("bhubaneshwar", "odisha"): ("bhubaneswar", "odisha"),
    # Puducherry
    ("puducherry", "puducherry"): ("pondicherry", "puducherry"),
    # Punjab
    ("bathinda", "punjab"): ("bhatinda", "punjab"),
    ("firozpur", "punjab"): ("ferozepur", "punjab"),
    ("jalandhar", "punjab"): ("jullundur", "punjab"),
    ("rupnagar", "punjab"): ("ropar", "punjab"),
    # Rajasthan
    ("sri ganganagar", "rajasthan"): ("ganganagar", "rajasthan"),
    ("jhunjhunun", "rajasthan"): ("jhunjhunu", "rajasthan"),
    ("chittaurgarh", "rajasthan"): ("chittorgarh", "rajasthan"),
    # Tamil Nadu
    ("chennai central", "tamil nadu"): ("madras central", "tamil nadu"),
    ("chennai north", "tamil nadu"): ("madras north", "tamil nadu"),
    ("chennai south", "tamil nadu"): ("madras south", "tamil nadu"),
    ("mayiladuthurai", "tamil nadu"): ("mayiladuturai", "tamil nadu"),
    ("tiruchirapalli", "tamil nadu"): ("tiruchirappalli", "tamil nadu"),
    ("trichy", "tamil nadu"): ("tiruchirappalli", "tamil nadu"),
    ("kanchipuram", "tamil nadu"): ("chengalpattu", "tamil nadu"),
    ("tirupattur", "tamil nadu"): ("tiruppattur", "tamil nadu"),
    # Uttar Pradesh & Uttarakhand
    ("barabanki", "uttar pradesh"): ("bara banki", "uttar pradesh"),
    ("raebareli", "uttar pradesh"): ("rae bareli", "uttar pradesh"),
    ("prayagraj", "uttar pradesh"): ("allahabad", "uttar pradesh"),
    ("ayodhya", "uttar pradesh"): ("faizabad", "uttar pradesh"),
    ("lakhimpur kheri", "uttar pradesh"): ("kheri", "uttar pradesh"),
    ("baharaich", "uttar pradesh"): ("bahraich", "uttar pradesh"),
    ("machhali shahr", "uttar pradesh"): ("machhlishahr", "uttar pradesh"),
    ("haridwar", "uttarakhand"): ("hardwar", "uttarakhand"),
    ("haridwar", "uttar pradesh"): ("hardwar", "uttarakhand"),
    ("pauri garhwal", "uttarakhand"): ("garhwal", "uttarakhand"),
    ("pauri garhwal", "uttar pradesh"): ("garhwal", "uttarakhand"),
    ("nainital udham singh nagar", "uttarakhand"): ("nainital", "uttarakhand"),
    # West Bengal
    ("bardhaman", "west bengal"): ("burdwan", "west bengal"),
    ("kolkata north east", "west bengal"): ("calcutta north east", "west bengal"),
    ("kolkata north west", "west bengal"): ("calcutta north west", "west bengal"),
    ("kolkata south", "west bengal"): ("calcutta south", "west bengal"),
    ("kanthi", "west bengal"): ("contai", "west bengal"),
    ("coochbehar", "west bengal"): ("cooch behar", "west bengal"),
    ("koch bihar", "west bengal"): ("cooch behar", "west bengal"),
    ("hugli", "west bengal"): ("hooghly", "west bengal"),
    ("haora", "west bengal"): ("howrah", "west bengal"),
    ("jaynagar", "west bengal"): ("joynagar", "west bengal"),
    ("krishnanagar", "west bengal"): ("krishnagar", "west bengal"),
    ("maldaha", "west bengal"): ("malda", "west bengal"),
    ("medinipur", "west bengal"): ("midnapore", "west bengal"),
    ("sreerampur", "west bengal"): ("serampore", "west bengal"),
    ("srirampur", "west bengal"): ("serampore", "west bengal"),
    ("bishnupur", "west bengal"): ("vishnupur", "west bengal"),
    ("baharampur", "west bengal"): ("berhampore", "west bengal"),
    ("behrampur", "west bengal"): ("berhampore", "west bengal"),
    ("alipurduar", "west bengal"): ("alipurduars", "west bengal"),
}


def _seed_constituencies_pre2008(conn: sqlite3.Connection, state_id_by_canon: dict) -> set:
    pre_path = DATA_DIR / "constituencies_pre2008.js"
    if not pre_path.exists():
        return set()
    pcs_fc = _load_atlas_js_geojson(pre_path, "constituencies_pre2008")
    pc_name_counts = {}
    pc_rows = []
    by_key = {}
    for feat in pcs_fc.get("features", []):
        props = feat.get("properties") or {}
        pc_name = clean_str(props.get("pc_name") or "Unknown Constituency")
        st_name = clean_str(props.get("st_name") or "")
        st_canon = canonical_state_key(st_name)
        pc_norm = norm_text(pc_name)
        pc_id = clean_str(props.get("pc_id") or "")
        loc_id = f"pc04:{st_canon}:{pc_norm}:{pc_id}"
        parent_id = state_id_by_canon.get(st_canon)
        pc_name_counts[pc_norm] = pc_name_counts.get(pc_norm, 0) + 1
        pc_rows.append((loc_id, pc_name, st_name, st_canon, parent_id, pc_id, pc_norm, props))
        by_key[(pc_norm, st_canon)] = loc_id

    conn.execute("DELETE FROM location_aliases WHERE geo_type = 'constituencies_pre2008' AND is_user_confirmed = 0")
    telangana_2004 = {
        "adilabad", "peddapalli", "karimnagar", "hanamkonda", "warangal",
        "khammam", "bhadrachalam", "nalgonda", "miryalguda", "siddipet",
        "medak", "hyderabad", "secunderabad", "mahabubnagar", "nagarkurnool", "nizamabad",
    }
    legacy_pre2000_parent = {
        "jharkhand": "bihar",
        "chhattisgarh": "madhya pradesh",
        "uttarakhand": "uttar pradesh",
    }

    for loc_id, pc_name, st_name, st_canon, parent_id, pc_id, pc_norm, props in pc_rows:
        conn.execute(
            """
            INSERT OR IGNORE INTO locations
                (id, name, geo_type, parent_state, parent_location_id, official_code, short_code, extra_json, aliases_json)
            VALUES (?, ?, 'constituencies', ?, ?, ?, 'pre2008', ?, ?)
            """,
            (
                loc_id,
                pc_name,
                st_name,
                parent_id,
                pc_id,
                json.dumps({"pc_no": props.get("pc_no"), "pc_category": props.get("pc_category"), "delimitation": "pre2008"}),
                json.dumps([f"{pc_norm}|{st_canon}"]),
            ),
        )
        conn.execute(
            "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies_pre2008', ?, ?, 0)",
            (f"{pc_norm}|{st_canon}", loc_id),
        )
        st_raw_norm = norm_text(st_name)
        if st_raw_norm and st_raw_norm != st_canon:
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies_pre2008', ?, ?, 0)",
                (f"{pc_norm}|{st_raw_norm}", loc_id),
            )
        # Pre-2000 state splits (1977-1999): Bihar->Jharkhand, MP->Chhattisgarh, UP->Uttarakhand
        if st_canon in legacy_pre2000_parent:
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies_pre2008', ?, ?, 0)",
                (f"{pc_norm}|{legacy_pre2000_parent[st_canon]}", loc_id),
            )
        # Telangana 2004 seats if tagged as Telangana instead of Andhra Pradesh
        if st_canon == "andhra pradesh" and pc_norm in telangana_2004:
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies_pre2008', ?, ?, 0)",
                (f"{pc_norm}|telangana", loc_id),
            )
        # Pre-merger DNH / Daman & Diu
        if st_canon == "dadra and nagar haveli and daman and diu":
            for alt_ut in ("dadra and nagar haveli", "daman and diu"):
                conn.execute(
                    "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies_pre2008', ?, ?, 0)",
                    (f"{pc_norm}|{alt_ut}", loc_id),
                )
        if pc_name_counts.get(pc_norm, 0) == 1:
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies_pre2008', ?, ?, 0)",
                (pc_norm, loc_id),
            )

    alias_targets = {}
    for (al_pc, al_st), (tgt_pc, tgt_st) in CONSTITUENCY_ALIASES_PRE2008.items():
        tgt_id = by_key.get((tgt_pc, tgt_st))
        if not tgt_id:
            continue
        for st_key in (al_st, tgt_st):
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies_pre2008', ?, ?, 0)",
                (f"{al_pc}|{st_key}", tgt_id),
            )
        alias_targets.setdefault(al_pc, set()).add(tgt_id)

    for al_pc, ids_set in alias_targets.items():
        if len(ids_set) == 1 and al_pc not in pc_name_counts:
            conn.execute(
                "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('constituencies_pre2008', ?, ?, 0)",
                (al_pc, next(iter(ids_set))),
            )

    conn.execute("INSERT OR REPLACE INTO db_meta (key, value) VALUES ('constituencies_pre2008_vintage', 'pc04_543_v1')")
    return {loc_id for loc_id, *_ in pc_rows}


def _sync_constituencies_pre2008_if_needed(conn: sqlite3.Connection) -> None:
    row = conn.execute("SELECT value FROM db_meta WHERE key = 'constituencies_pre2008_vintage'").fetchone()
    if row and row[0] == "pc04_543_v1":
        return
    loc_count = conn.execute("SELECT COUNT(*) FROM locations WHERE geo_type = 'constituencies' AND short_code != 'pre2008'").fetchone()[0]
    if loc_count == 0:
        return
    state_id_by_canon = {}
    for st in conn.execute("SELECT id, name FROM locations WHERE geo_type = 'states'").fetchall():
        state_id_by_canon[canonical_state_key(st["name"])] = st["id"]
    _seed_constituencies_pre2008(conn, state_id_by_canon)


def _seed_locations(conn: sqlite3.Connection) -> None:
    count = conn.execute("SELECT COUNT(*) FROM locations").fetchone()[0]
    if count > 0:
        return

    # 1. National India reference location
    conn.execute(
        """
        INSERT OR IGNORE INTO locations
            (id, name, geo_type, parent_state, parent_location_id, official_code, short_code, extra_json, aliases_json)
        VALUES (?, ?, 'national', '', NULL, 'IN', 'IN', '{}', ?)
        """,
        ("in:india", "India", json.dumps(sorted(INDIA_NATIONAL_ALIASES))),
    )

    state_id_by_canon = {}

    # 2. States & UTs (36)
    states_fc = _load_atlas_js_geojson(DATA_DIR / "states.js", "states")
    for feat in states_fc.get("features", []):
        props = feat.get("properties") or {}
        raw_name = clean_str(props.get("ST_NM") or props.get("STNAME") or "Unknown State")
        display_name = "Tamil Nadu" if norm_text(raw_name) == "tamil nadu" else raw_name
        canon = canonical_state_key(raw_name)
        loc_id = f"st:{canon}"
        official_code = format_code_num(props.get("STCODE11") or props.get("State_LGD"))
        short_code = STATE_CODES.get(norm_text(raw_name), STATE_CODES.get(canon, ""))
        aliases = {norm_text(raw_name), canon}
        for k, v in STATE_ALIASES.items():
            if v == canon:
                aliases.add(k)
        if short_code:
            aliases.add(short_code.lower())
        if official_code:
            aliases.add(official_code.lower())

        state_id_by_canon[canon] = loc_id
        conn.execute(
            """
            INSERT OR IGNORE INTO locations
                (id, name, geo_type, parent_state, parent_location_id, official_code, short_code, extra_json, aliases_json)
            VALUES (?, ?, 'states', ?, 'in:india', ?, ?, ?, ?)
            """,
            (
                loc_id,
                display_name,
                display_name,
                official_code,
                short_code,
                json.dumps({"state_lgd": props.get("State_LGD")}),
                json.dumps(sorted(aliases)),
            ),
        )
        for al in aliases:
            if al:
                conn.execute(
                    "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('states', ?, ?, 0)",
                    (al, loc_id),
                )

    # 3. Districts (733 Survey of India boundaries)
    _seed_soi_districts(conn, state_id_by_canon)

    # 4. Lok Sabha Constituencies (543 post-2008 + 543 pre-2008 historical 1977-2004)
    _seed_constituencies(conn, state_id_by_canon)
    _seed_constituencies_pre2008(conn, state_id_by_canon)

    # 5. State Assembly Constituencies (26 Tier-1 2026 + Tier-2 states)
    _seed_assembly(conn, state_id_by_canon)


def _seed_assembly(conn: sqlite3.Connection, state_id_by_canon: dict) -> set:
    meta_path = DATA_DIR / "assembly_meta.js"
    if not meta_path.exists():
        return set()
    meta_list = _load_atlas_js_payload(
        meta_path,
        ("window.ATLAS_DATA.assemblyMeta=", "window.ATLAS_DATA.assemblyMeta ="),
    )
    ac_rows = []
    ac_name_counts = {}
    seen_ac_keys = set()

    # Include unmapped territorial/non-territorial seats so state house totals and CSV uploads stay complete
    extra_unmapped = [
        ("Madhya Pradesh", "S12", 205, "Indore-2", "GEN", "2008_delim"),
        ("Madhya Pradesh", "S12", 206, "Indore-3", "GEN", "2008_delim"),
        ("Madhya Pradesh", "S12", 207, "Indore-4", "GEN", "2008_delim"),
        ("Madhya Pradesh", "S12", 208, "Indore-5", "GEN", "2008_delim"),
        ("Sikkim", "S21", 32, "Sangha", "BL", "2008_delim"),
    ]

    for item in meta_list:
        st_name = clean_str(item.get("state"))
        slug = clean_str(item.get("slug"))
        js_path = DATA_DIR / "assembly" / f"{slug}.js"
        if not js_path.exists():
            continue
        fc = _load_atlas_js_payload(
            js_path,
            (
                f'window.ATLAS_DATA.assemblyByState[{json.dumps(st_name)}]=',
                f'window.ATLAS_DATA.assemblyByState[{json.dumps(st_name)}] =',
            ),
        )
        for feat in fc.get("features", []):
            props = feat.get("properties") or {}
            ac_no = int(props.get("ac_no") or 0)
            if ac_no <= 0:
                continue
            ac_name = clean_str(props.get("ac_name") or f"AC {ac_no}")
            ac_raw = clean_str(props.get("ac_name_raw") or ac_name)
            st_canon = canonical_state_key(st_name)
            ac_norm = norm_text(ac_name)
            loc_id = f"ac:{st_canon}:{ac_no:03d}"
            seen_ac_keys.add((st_canon, ac_no))
            ac_name_counts[ac_norm] = ac_name_counts.get(ac_norm, 0) + 1
            ac_rows.append((
                loc_id, ac_name, ac_raw, st_name, st_canon,
                state_id_by_canon.get(st_canon), ac_no, ac_norm,
                clean_str(props.get("ac_category") or "GEN"),
                clean_str(props.get("era") or item.get("era") or "2008_delim"),
                clean_str(props.get("dist_name") or ""),
                clean_str(props.get("pc_name") or ""),
                True,
            ))

    for st_name, st_code, ac_no, ac_name, ac_cat, era in extra_unmapped:
        st_canon = canonical_state_key(st_name)
        if (st_canon, ac_no) in seen_ac_keys:
            continue
        ac_norm = norm_text(ac_name)
        loc_id = f"ac:{st_canon}:{ac_no:03d}"
        ac_name_counts[ac_norm] = ac_name_counts.get(ac_norm, 0) + 1
        ac_rows.append((
            loc_id, ac_name, ac_name, st_name, st_canon,
            state_id_by_canon.get(st_canon), ac_no, ac_norm,
            ac_cat, era, "", "", False,
        ))

    conn.execute("DELETE FROM location_aliases WHERE geo_type = 'assembly' AND is_user_confirmed = 0")
    for (
        loc_id, ac_name, ac_raw, st_name, st_canon, parent_id,
        ac_no, ac_norm, ac_cat, era, dist_name, pc_name, is_mapped
    ) in ac_rows:
        conn.execute(
            """
            INSERT INTO locations
                (id, name, geo_type, parent_state, parent_location_id, official_code, short_code, extra_json, aliases_json)
            VALUES (?, ?, 'assembly', ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                parent_state = excluded.parent_state,
                parent_location_id = excluded.parent_location_id,
                official_code = excluded.official_code,
                short_code = excluded.short_code,
                extra_json = excluded.extra_json,
                aliases_json = excluded.aliases_json
            """,
            (
                loc_id,
                ac_name,
                st_name,
                parent_id,
                str(ac_no),
                era,
                json.dumps({
                    "ac_no": ac_no,
                    "ac_category": ac_cat,
                    "dist_name": dist_name,
                    "pc_name": pc_name,
                    "era": era,
                    "mapped": is_mapped,
                }),
                json.dumps([f"{ac_norm}|{st_canon}", f"acno:{ac_no}|{st_canon}"]),
            ),
        )
        aliases_to_add = [f"{ac_norm}|{st_canon}", f"acno:{ac_no}|{st_canon}"]
        raw_norm = norm_text(ac_raw)
        if raw_norm and raw_norm != ac_norm:
            aliases_to_add.append(f"{raw_norm}|{st_canon}")
        st_raw_norm = norm_text(st_name)
        if st_raw_norm and st_raw_norm != st_canon:
            aliases_to_add.append(f"{ac_norm}|{st_raw_norm}")
            aliases_to_add.append(f"acno:{ac_no}|{st_raw_norm}")
        if st_canon == "nct of delhi":
            aliases_to_add.append(f"{ac_norm}|delhi")
            aliases_to_add.append(f"acno:{ac_no}|delhi")
        if ac_name_counts.get(ac_norm, 0) == 1:
            aliases_to_add.append(ac_norm)
        for al in aliases_to_add:
            if al:
                conn.execute(
                    "INSERT OR IGNORE INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES ('assembly', ?, ?, 0)",
                    (al, loc_id),
                )

    conn.execute("INSERT OR REPLACE INTO db_meta (key, value) VALUES ('assembly_vintage', 'ac_31states_v2')")
    return {r[0] for r in ac_rows}


def _sync_assembly_if_needed(conn: sqlite3.Connection) -> None:
    row = conn.execute("SELECT value FROM db_meta WHERE key = 'assembly_vintage'").fetchone()
    if row and row[0] == "ac_31states_v2":
        return
    st_count = conn.execute("SELECT COUNT(*) FROM locations WHERE geo_type = 'states'").fetchone()[0]
    if st_count == 0:
        return
    state_id_by_canon = {}
    for st in conn.execute("SELECT id, name FROM locations WHERE geo_type = 'states'").fetchall():
        state_id_by_canon[canonical_state_key(st["name"])] = st["id"]
    _seed_assembly(conn, state_id_by_canon)


def _migrate_schema_for_assembly(target_path: Path) -> None:
    if not target_path.exists():
        return
    conn = sqlite3.connect(str(target_path), timeout=30.0)
    try:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            "SELECT name, sql FROM sqlite_master WHERE type='table' AND name IN ('locations', 'indicators')"
        ).fetchall()
        sql_by_name = {r["name"]: (r["sql"] or "") for r in rows}
        need_loc = "locations" in sql_by_name and "'assembly'" not in sql_by_name["locations"]
        need_ind = "indicators" in sql_by_name and "'assembly'" not in sql_by_name["indicators"]
        if not need_loc and not need_ind:
            return
        conn.execute("PRAGMA foreign_keys = OFF;")
        conn.execute("BEGIN IMMEDIATE;")
        if need_loc:
            conn.execute(
                """
                CREATE TABLE locations_new (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    geo_type TEXT NOT NULL CHECK(geo_type IN ('national', 'states', 'districts', 'constituencies', 'assembly')),
                    parent_state TEXT NOT NULL DEFAULT '',
                    parent_location_id TEXT REFERENCES locations_new(id) ON DELETE SET NULL,
                    official_code TEXT NOT NULL DEFAULT '',
                    short_code TEXT NOT NULL DEFAULT '',
                    extra_json TEXT NOT NULL DEFAULT '{}',
                    aliases_json TEXT NOT NULL DEFAULT '[]'
                )
                """
            )
            conn.execute("INSERT INTO locations_new SELECT * FROM locations")
            conn.execute("DROP TABLE locations")
            conn.execute("ALTER TABLE locations_new RENAME TO locations")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_locations_geo ON locations(geo_type, parent_state)")
        if need_ind:
            conn.execute(
                """
                CREATE TABLE indicators_new (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    slug TEXT NOT NULL,
                    name TEXT NOT NULL,
                    short_name TEXT NOT NULL DEFAULT '',
                    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
                    subcategory TEXT NOT NULL DEFAULT '',
                    geo_type TEXT NOT NULL CHECK(geo_type IN ('states', 'districts', 'constituencies', 'assembly')),
                    data_type TEXT NOT NULL CHECK(data_type IN ('numeric', 'categorical', 'descriptive', 'historical')),
                    unit TEXT NOT NULL DEFAULT '',
                    default_source TEXT NOT NULL DEFAULT '',
                    description TEXT NOT NULL DEFAULT '',
                    display_format TEXT NOT NULL DEFAULT 'auto',
                    ranking_preference TEXT NOT NULL DEFAULT 'higher_better',
                    color_scheme TEXT NOT NULL DEFAULT 'teal',
                    custom_stops_json TEXT,
                    category_colors_json TEXT,
                    weight_indicator_id INTEGER REFERENCES indicators_new(id) ON DELETE SET NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    UNIQUE(geo_type, slug, data_type)
                )
                """
            )
            conn.execute(
                """
                INSERT INTO indicators_new
                    (id, slug, name, short_name, category_id, subcategory, geo_type, data_type, unit, default_source,
                     description, display_format, ranking_preference, color_scheme, custom_stops_json, category_colors_json,
                     weight_indicator_id, created_at, updated_at)
                SELECT
                    id, slug, name, short_name, category_id, subcategory, geo_type, data_type, unit, default_source,
                    description, display_format, ranking_preference, color_scheme, custom_stops_json, category_colors_json,
                    weight_indicator_id, created_at, updated_at
                FROM indicators
                """
            )
            conn.execute("DROP TABLE indicators")
            conn.execute("ALTER TABLE indicators_new RENAME TO indicators")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_indicators_geo_type ON indicators(geo_type, data_type)")
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _ensure_indicator_columns(conn: sqlite3.Connection) -> None:
    cols = {r[1] for r in conn.execute("PRAGMA table_info(indicators)").fetchall()}
    if "short_name" not in cols:
        conn.execute("ALTER TABLE indicators ADD COLUMN short_name TEXT NOT NULL DEFAULT ''")
    if "variant_group" not in cols:
        conn.execute("ALTER TABLE indicators ADD COLUMN variant_group TEXT NOT NULL DEFAULT ''")
    if "variant_key" not in cols:
        conn.execute("ALTER TABLE indicators ADD COLUMN variant_key TEXT NOT NULL DEFAULT ''")


DEFAULT_INDICATOR_DIRECTION_RULES = [
    ("All women aged 15–49 who are anaemic (%)", "lower_better"),
    ("Children aged 6–59 months who are anaemic (<11.0 g/dl) (%)", "lower_better"),
    ("Men aged 15–49 who are anaemic (<13.0 g/dl) (%)", "lower_better"),
    ("Non-pregnant women aged 15–49 who are anaemic (<12.0 g/dl) (%)", "lower_better"),
    ("Pregnant women aged 15–49 who are anaemic (<11.0 g/dl) (%)", "lower_better"),
    ("All women aged 15–19 who are anaemic (%)", "lower_better"),
    ("Men aged 15–19 who are anaemic (<13.0 g/dl) (%)", "lower_better"),
    ("Blood sugar level - high (141-160 mg/dl) among men aged 15+ (%)", "lower_better"),
    ("Blood sugar level - high or very high (>140 mg/dl) or taking medicine to control blood sugar level among men aged 15+ (%)", "lower_better"),
    ("Blood sugar level - very high (>160 mg/dl) among men aged 15+ (%)", "lower_better"),
    ("Blood sugar level - high (141-160 mg/dl) among women aged 15+ (%)", "lower_better"),
    ("Blood sugar level - high or very high (>140 mg/dl) or taking medicine to control blood sugar level among women aged 15+ (%)", "lower_better"),
    ("Blood sugar level - very high (>160 mg/dl) among women aged 15+ (%)", "lower_better"),
    ("Blood sugar level - high (>140 mg/dl) among men (%)", "lower_better"),
    ("Blood sugar level - very high (>160 mg/dl) among men (%)", "lower_better"),
    ("Blood sugar level - high (>140 mg/dl) among women (%)", "lower_better"),
    ("Blood sugar level - very high (>160 mg/dl) among women (%)", "lower_better"),
    ("Men aged 15–49 who ever used the internet (%)", "higher_better"),
    ("Men aged 15–49 with 10 or more years of schooling (%)", "higher_better"),
    ("Women aged 15–49 who ever used the internet (%)", "higher_better"),
    ("Women aged 15–49 with 10 or more years of schooling (%)", "higher_better"),
    ("Men aged 15–49 who are literate (%)", "higher_better"),
    ("Women aged 15–49 who are literate (%)", "higher_better"),
    ("Breastfeeding children age 6–23 months receiving an adequate diet (%)", "higher_better"),
    ("Children aged 6–8 months receiving solid or semi-solid food and breastmilk (%)", "higher_better"),
    ("Children under 5 who are overweight (weight-for-height) (%)", "lower_better"),
    ("Children under 5 who are severely wasted (weight-for-height) (%)", "lower_better"),
    ("Children under 5 who are stunted (height-for-age) (%)", "lower_better"),
    ("Children under 5 who are underweight (weight-for-age) (%)", "lower_better"),
    ("Children under 5 who are wasted (weight-for-height) (%)", "lower_better"),
    ("Children under 3 breastfed within one hour of birth (%)", "higher_better"),
    ("Children under 6 months currently breastfeeding (%)", "higher_better"),
    ("Children under 6 months exclusively breastfed (%)", "higher_better"),
    ("Children under 6 months exclusively breastfed or breastfeeding and consuming plain water/other milk only (%)", "higher_better"),
    ("Non-breastfeeding children age 6–23 months receiving an adequate diet (%)", "higher_better"),
    ("Total children age 6–23 months receiving an adequate diet (%)", "higher_better"),
    ("Children aged 12–23 months fully vaccinated based on information from either vaccination card or mother's recall (%)", "higher_better"),
    ("Children aged 12–23 months who received 3 doses of DPT vaccine (%)", "higher_better"),
    ("Children aged 12–23 months who received 3 doses of hepatitis B vaccine (%)", "higher_better"),
    ("Children aged 12–23 months who received 3 doses of polio vaccine (%)", "higher_better"),
    ("Children aged 12–23 months who received BCG (%)", "higher_better"),
    ("Children aged 12–23 months who received the first dose of measles-containing vaccine (MCV) (%)", "higher_better"),
    ("Children aged 12–23 months who received most of their vaccinations in a private health facility (%)", "higher_better"),
    ("Children aged 12–23 months who received most of their vaccinations in a public health facility (%)", "higher_better"),
    ("Children aged 9–59 months who received a vitamin A dose in the last 6 months (%)", "higher_better"),
    ("Children aged 12–23 months fully vaccinated based on information from vaccination card only (%)", "higher_better"),
    ("Children aged 12–23 months who received 3 doses of pentavalent vaccine (%)", "higher_better"),
    ("Children aged 12–23 months who received 3 doses of rotavirus vaccine (%)", "higher_better"),
    ("Children aged 12–23 months who received any vaccine (%)", "higher_better"),
    ("Children aged 12–23 months who received birth dose of hepatitis B vaccine (%)", "higher_better"),
    ("Children aged 24–35 months who received a second dose of measles-containing vaccine (MCV) (%)", "higher_better"),
    ("Children aged 9–35 months who received a vitamin A dose in the last 6 months (%)", "higher_better"),
    ("Children aged 12–23 months who received 3 doses of penta or DPT vaccine (%)", "higher_better"),
    ("Children aged 12–23 months who received 3 doses of penta or hepatitis B vaccine (%)", "higher_better"),
    ("Any contraceptive method use among currently married women aged 15–49 (%)", "higher_better"),
    ("Any modern contraceptive method use among currently married women aged 15–49 (%)", "higher_better"),
    ("Any traditional contraceptive method use among currently married women aged 15–49 (%)", "higher_better"),
    ("Condom use among currently married women aged 15–49 (%)", "higher_better"),
    ("Female sterilization use among currently married women aged 15–49 (%)", "higher_better"),
    ("IUD/PPIUD use among currently married women aged 15–49 (%)", "higher_better"),
    ("Male sterilization use among currently married women aged 15–49 (%)", "higher_better"),
    ("Pill use among currently married women aged 15–49 (%)", "higher_better"),
    ("Injectables use among currently married women aged 15–49 (%)", "higher_better"),
    ("Births in a public health facility that were delivered by caesarean section (%)", "neutral"),
    ("Home deliveries conducted by skilled health personnel (% of total deliveries)", "neutral"),
    ("Home births conducted by skilled health personnel (%)", "neutral"),
    ("Births attended by skilled health personnel (%)", "higher_better"),
    ("Caesarean-section deliveries (%)", "neutral"),
    ("Births in a private health facility that were delivered by caesarean section (%)", "neutral"),
    ("Institutional births (%)", "higher_better"),
    ("Institutional births in public facilities (%)", "higher_better"),
    ("Ever-married women age 18–49 who ever experienced spousal violence (%)", "lower_better"),
    ("Ever-married women age 18–49 who experienced physical violence during any pregnancy (%)", "lower_better"),
    ("Young women age 18–29 who experienced sexual violence by age 18 (%)", "lower_better"),
    ("Ever-married women aged 15–49 who ever experienced spousal violence (%)", "lower_better"),
    ("Ever-married women aged 15–49 who experienced violence during any pregnancy (%)", "lower_better"),
    ("Elevated blood pressure (systolic ≥140 and/or diastolic ≥90 mmHg) or taking medication among men aged 15+ (%)", "lower_better"),
    ("Mildly elevated blood pressure (systolic 140–159 and/or diastolic 90–99 mmHg) among men aged 15+ (%)", "lower_better"),
    ("Moderately or severely elevated blood pressure (systolic ≥160 and/or diastolic ≥100 mmHg) among men aged 15+ (%)", "lower_better"),
    ("Elevated blood pressure (systolic ≥140 and/or diastolic ≥90 mmHg) or taking medication among women aged 15+ (%)", "lower_better"),
    ("Mildly elevated blood pressure (systolic 140–159 and/or diastolic 90–99 mmHg) among women aged 15+ (%)", "lower_better"),
    ("Moderately or severely elevated blood pressure (systolic ≥160 and/or diastolic ≥100 mmHg) among women aged 15+ (%)", "lower_better"),
    ("Moderately high blood pressure (systolic 160–179 and/or diastolic 100–109 mmHg) among men (%)", "lower_better"),
    ("Mildly elevated blood pressure (systolic 140–159 and/or diastolic 90–99 mmHg) among men (%)", "lower_better"),
    ("Very high blood pressure (systolic ≥180 and/or diastolic ≥110 mmHg) among men (%)", "lower_better"),
    ("Moderately high blood pressure (systolic 160–179 and/or diastolic 100–109 mmHg) among women (%)", "lower_better"),
    ("Mildly elevated blood pressure (systolic 140–159 and/or diastolic 90–99 mmHg) among women (%)", "lower_better"),
    ("Very high blood pressure (systolic ≥180 and/or diastolic ≥110 mmHg) among women (%)", "lower_better"),
    ("Infant mortality rate (per 1,000 live births)", "lower_better"),
    ("Neonatal mortality rate (per 1,000 live births)", "lower_better"),
    ("Under-five mortality rate (per 1,000 live births)", "lower_better"),
    ("Men aged 15–49 with comprehensive knowledge of HIV/AIDS (%)", "higher_better"),
    ("Men aged 15–49 who know consistent condom use reduces the chance of HIV/AIDS (%)", "higher_better"),
    ("Women aged 15–49 with comprehensive knowledge of HIV/AIDS (%)", "higher_better"),
    ("Women aged 15–49 who know consistent condom use reduces the chance of HIV/AIDS (%)", "higher_better"),
    ("Adolescent fertility rate (women aged 15–49)", "lower_better"),
    ("Adolescent fertility rate (women aged 15–19)", "lower_better"),
    ("Men aged 25–29 married before age 21 years (%)", "lower_better"),
    ("Total fertility rate (children per woman)", "lower_better"),
    ("Women aged 15-19 years who were already mothers or pregnant (%)", "lower_better"),
    ("Women aged 20–24 married before age 18 years (%)", "lower_better"),
    ("Mothers consuming iron–folic acid for 100 days or more during pregnancy (%)", "higher_better"),
    ("Mothers consuming iron–folic acid for 180 days or more during pregnancy (%)", "higher_better"),
    ("Mothers receiving an antenatal check-up in the first trimester (%)", "higher_better"),
    ("Mothers receiving any antenatal care (%)", "higher_better"),
    ("Mothers receiving at least 4 antenatal care visits (%)", "higher_better"),
    ("Mothers receiving full antenatal care (%)", "higher_better"),
    ("Mothers receiving Janani Suraksha Yojana (JSY) assistance for institutional births (%)", "higher_better"),
    ("Last births protected against neonatal tetanus (%)", "higher_better"),
    ("Registered pregnancies with a Mother and Child Protection (MCP) card (%)", "higher_better"),
    ("Home-born children taken to a health facility for a check-up within 24 hours of birth (%)", "higher_better"),
    ("Children receiving postnatal care from a doctor/nurse/LHV/ANM/midwife/other health personnel within 2 days of delivery (%)", "higher_better"),
    ("Mothers receiving postnatal care from a doctor/nurse/LHV/ANM/midwife/other health personnel within 2 days of delivery (%)", "higher_better"),
    ("Children receiving a health check within 2 days of birth from a doctor/nurse/LHV/ANM/midwife/other health personnel (%)", "higher_better"),
    ("Average out-of-pocket expenditure per delivery in a public health facility (Rs.)", "lower_better"),
    ("Men aged 15–49 overweight or obese (BMI ≥25.0 kg/m²) (%)", "lower_better"),
    ("Men aged 15–49 whose BMI is below normal (BMI <18.5 kg/m²) (%)", "lower_better"),
    ("Men aged 15–49 with high-risk waist-to-hip ratio (≥0.90) (%)", "lower_better"),
    ("Women aged 15–49 overweight or obese (BMI ≥25.0 kg/m²) (%)", "lower_better"),
    ("Women aged 15–49 whose BMI is below normal (BMI <18.5 kg/m²) (%)", "lower_better"),
    ("Women aged 15–49 with high-risk waist-to-hip ratio (≥0.85) (%)", "lower_better"),
    ("Children under 5 whose birth was registered with the civil authority (%)", "higher_better"),
    ("Deaths in the last 3 years registered with the civil authority (%)", "higher_better"),
    ("Households using clean fuel for cooking (%)", "higher_better"),
    ("Households using an improved sanitation facility (%)", "higher_better"),
    ("Population in households using an improved sanitation facility (%)", "higher_better"),
    ("Households with an improved drinking-water source (%)", "higher_better"),
    ("Population living in households with an improved drinking-water source (%)", "higher_better"),
    ("Households with a member covered by health insurance/financing (%)", "higher_better"),
    ("Households with electricity (%)", "higher_better"),
    ("Population in households with electricity (%)", "higher_better"),
    ("Females aged 6+ who ever attended school (%)", "higher_better"),
    ("Sex ratio at birth for children born in the last 5 years (females per 1,000 males)", "higher_better"),
    ("Sex ratio of the total population (females per 1,000 males)", "higher_better"),
    ("Children aged 2-4 years attending preschool (%)", "higher_better"),
    ("Children aged 5 years who attended pre-primary school in 2019-20 (%)", "higher_better"),
    ("Households using iodized salt (%)", "higher_better"),
    ("Households with a usual female member owning a house and/or land (%)", "higher_better"),
    ("Women aged 15–49 owning a house and/or land (alone or jointly) (%)", "higher_better"),
    ("Households with a member having a bank/post office account (%)", "higher_better"),
    ("Population aged 60+ years (%)", "neutral"),
    ("Population under age 15 (%)", "neutral"),
    ("Population under 5 years (%)", "neutral"),
    ("Women using family planning ever told about side effects of their current method (%)", "higher_better"),
    ("Female non-users ever talked to by a health worker about family planning (%)", "higher_better"),
    ("Men aged 15+ consuming alcohol (%)", "lower_better"),
    ("Men aged 15+ using any tobacco (%)", "lower_better"),
    ("Women aged 15+ consuming alcohol (%)", "lower_better"),
    ("Women aged 15+ using any tobacco (%)", "lower_better"),
    ("Men aged 15–49 consuming alcohol (%)", "lower_better"),
    ("Men aged 15–49 using any tobacco (%)", "lower_better"),
    ("Women aged 15–49 consuming alcohol (%)", "lower_better"),
    ("Women aged 15–49 using any tobacco (%)", "lower_better"),
    ("Men aged 15–49 who tried to quit tobacco in the past 12 months (%)", "higher_better"),
    ("Women aged 15–49 who tried to quit tobacco in the past 12 months (%)", "higher_better"),
    ("Children with diarrhoea taken to a health facility or provider (preceding 2 weeks) (%)", "higher_better"),
    ("Children with diarrhoea who received oral rehydration salts (ORS) (preceding 2 weeks) (%)", "higher_better"),
    ("Children with diarrhoea who received zinc (preceding 2 weeks) (%)", "higher_better"),
    ("Children with fever or ARI symptoms taken to a health facility or provider (preceding 2 weeks) (%)", "higher_better"),
    ("Diarrhoea prevalence in the 2 weeks before the survey (%)", "lower_better"),
    ("Severe diarrhoea prevalence in the 2 weeks before the survey (%)", "lower_better"),
    ("Acute respiratory infection (ARI) symptoms prevalence in the 2 weeks before the survey (%)", "lower_better"),
    ("Total unmet need for family planning among currently married women aged 15–49 (%)", "lower_better"),
    ("Unmet need for limiting among currently married women aged 15–49 (%)", "lower_better"),
    ("Unmet need for spacing among currently married women aged 15–49 (%)", "lower_better"),
    ("Women aged 15–49 who ever had a breast examination (%)", "higher_better"),
    ("Women aged 15–49 who ever had a cervical examination (%)", "higher_better"),
    ("Women aged 15–49 who ever had an oral cavity examination (%)", "higher_better"),
    ("Women aged 30–49 who ever had a breast cancer examination (%)", "higher_better"),
    ("Women aged 30–49 who ever had a cervical cancer screening (%)", "higher_better"),
    ("Women aged 30–49 who ever had an oral cancer examination (%)", "higher_better"),
    ("Men aged 30–49 who ever had an oral cancer examination (%)", "higher_better"),
    ("Currently married women aged 15–49 participating in three household decisions (%)", "higher_better"),
    ("Currently married women aged 15–49 participating in household decisions (%)", "higher_better"),
    ("Women aged 15–24 using hygienic menstrual protection (%)", "higher_better"),
    ("Women aged 15–49 having and using a bank or savings account (%)", "higher_better"),
    ("Women aged 15–49 having and using a mobile phone (%)", "higher_better"),
    ("Women aged 15–49 who worked in the last 12 months and were paid in cash (%)", "higher_better"),
]


def normalize_ranking_preference(val: str) -> str:
    s = clean_str(val).lower()
    if s in ("lower_better", "higher is bad", "bad", "lower", "lower_good"):
        return "lower_better"
    if s in ("neutral", "none", "both", "neither", ""):
        return "neutral" if s != "" else "higher_better"
    if s in ("higher_better", "higher is good", "good", "higher", "higher_good"):
        return "higher_better"
    return "higher_better"


def normalize_direction_key(name: str) -> str:
    s = clean_str(name)
    s = re.sub(r"\s+\((?:total|urban|rural)\)\s*$", "", s, flags=re.IGNORECASE)
    s = re.sub(r"^(?:total|urban|rural)\s+", "", s, flags=re.IGNORECASE)
    s = re.sub(r"([A-Za-z\)])\s*[,\+]?\s*\d{1,2}\s*(\(%\))", r"\1 \2", s)
    s = re.sub(r"\+\s*(\(%\))", r" \1", s)
    s = re.sub(r"\(%\)", " ", s)
    return norm_text(s)


def _strip_direction_qualifiers(norm_key: str) -> str:
    s = norm_key
    s = re.sub(r"\bkg m\s*2\b", "kg m", s)
    s = re.sub(r"\(\s*bmi\s*\)\s*", " ", s)
    s = re.sub(r"\bbmi\s+bmi\b", "bmi", s)
    s = re.sub(r"\buse\s+among\s+currently\s+married\s+women(?:\s+aged?\s+\d+(?:\s+\d+)?)?\b", "", s)
    s = re.sub(r"\bamong\s+currently\s+married\s+women(?:\s+aged?\s+\d+(?:\s+\d+)?)?\b", "", s)
    s = re.sub(r"\bamong\s+(?:men|women)\s+aged?\s+15\b", "", s)
    s = re.sub(r"\b(?:men|women)\s+aged?\s+15\s+49\b", lambda m: m.group(0).split()[0], s)
    s = re.sub(r"\b(?:men|women)\s+age\s+18\s+49\b", lambda m: m.group(0).split()[0], s)
    s = re.sub(r"\baged?\s+15\s+49\b", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def lookup_direction_for_name(conn: sqlite3.Connection, name: str):
    nk = normalize_direction_key(name)
    if not nk:
        return None
    row = conn.execute(
        "SELECT direction FROM indicator_direction_rules WHERE norm_key = ?",
        (nk,),
    ).fetchone()
    if row:
        return row["direction"]

    core = _strip_direction_qualifiers(nk)
    if not core:
        return None
    all_rules = conn.execute("SELECT norm_key, direction FROM indicator_direction_rules").fetchall()
    matched_dirs = set()
    for r in all_rules:
        if _strip_direction_qualifiers(r["norm_key"]) == core:
            matched_dirs.add(r["direction"])
    if len(matched_dirs) == 1:
        return next(iter(matched_dirs))

    # Truncated NFHS names in district datasets (e.g. missing trailing "within 2 days of delivery (%)")
    if len(core) >= 35:
        prefix_dirs = set()
        for r in all_rules:
            rc = _strip_direction_qualifiers(r["norm_key"])
            if rc.startswith(core) or core.startswith(rc):
                prefix_dirs.add(r["direction"])
        if len(prefix_dirs) == 1:
            return next(iter(prefix_dirs))
    return None


def upsert_direction_rule(conn: sqlite3.Connection, name: str, direction: str, source_note: str = "User") -> dict:
    clean_name = clean_str(name)
    if not clean_name:
        raise ValueError("Indicator name cannot be empty.")
    nk = normalize_direction_key(clean_name)
    if not nk:
        raise ValueError("Invalid indicator name.")
    norm_dir = "neutral" if clean_str(direction).lower() in ("neutral", "none", "") else normalize_ranking_preference(direction)
    ts = now_iso()
    conn.execute(
        """
        INSERT INTO indicator_direction_rules (name, norm_key, direction, source_note, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(norm_key) DO UPDATE SET
            name = excluded.name,
            direction = excluded.direction,
            source_note = excluded.source_note,
            updated_at = excluded.updated_at
        """,
        (clean_name, nk, norm_dir, clean_str(source_note) or "User", ts),
    )
    row = conn.execute("SELECT * FROM indicator_direction_rules WHERE norm_key = ?", (nk,)).fetchone()
    sync_indicator_directions_from_rules(conn)
    return dict(row)


def sync_indicator_directions_from_rules(conn: sqlite3.Connection) -> int:
    rows = conn.execute("SELECT id, name, variant_group, ranking_preference FROM indicators").fetchall()
    updated = 0
    ts = now_iso()
    for r in rows:
        target_dir = lookup_direction_for_name(conn, r["variant_group"] or r["name"])
        if target_dir is None and r["variant_group"]:
            target_dir = lookup_direction_for_name(conn, r["name"])
        if target_dir and target_dir != (r["ranking_preference"] or "higher_better"):
            conn.execute(
                "UPDATE indicators SET ranking_preference = ?, updated_at = ? WHERE id = ?",
                (target_dir, ts, r["id"]),
            )
            updated += 1
    return updated


def _seed_and_sync_direction_rules(conn: sqlite3.Connection) -> None:
    ts = now_iso()
    for raw_name, dir_val in DEFAULT_INDICATOR_DIRECTION_RULES:
        nk = normalize_direction_key(raw_name)
        if not nk:
            continue
        conn.execute(
            """
            INSERT OR IGNORE INTO indicator_direction_rules (name, norm_key, direction, source_note, updated_at)
            VALUES (?, ?, ?, 'Final Mapping', ?)
            """,
            (raw_name, nk, dir_val, ts),
        )
    applied = conn.execute("SELECT value FROM db_meta WHERE key = 'direction_rules_v1'").fetchone()
    if not applied:
        sync_indicator_directions_from_rules(conn)
        conn.execute("INSERT OR REPLACE INTO db_meta (key, value) VALUES ('direction_rules_v1', '1')")


def init_db(db_path: Path = None) -> None:
    target = db_path or DB_PATH
    _migrate_schema_for_assembly(target)
    with db_session(db_path) as conn:
        conn.executescript(SCHEMA_SQL)
        _ensure_indicator_columns(conn)
        conn.execute(
            "INSERT OR IGNORE INTO db_meta (key, value) VALUES ('schema_version', '1')"
        )
        _seed_categories(conn)
        _seed_locations(conn)
        _sync_soi_districts_if_needed(conn)
        _sync_constituencies_if_needed(conn)
        _sync_constituencies_pre2008_if_needed(conn)
        _sync_assembly_if_needed(conn)
        _seed_and_sync_direction_rules(conn)


def verify_and_validate_backup(candidate_path: Path) -> dict:
    """Validate an uploaded .db SQLite backup before restoring it."""
    if not candidate_path.exists() or candidate_path.stat().st_size < 1024:
        raise ValueError("Uploaded file is empty or not a valid SQLite database.")

    with open(candidate_path, "rb") as f:
        header = f.read(16)
    if not header.startswith(b"SQLite format 3\x00"):
        raise ValueError("Uploaded file does not have a valid SQLite header.")

    required_tables = {
        "locations",
        "categories",
        "indicators",
        "observations",
        "historical_records",
        "imports",
    }
    conn = sqlite3.connect(str(candidate_path))
    try:
        integrity = conn.execute("PRAGMA integrity_check;").fetchone()[0]
        if integrity != "ok":
            raise ValueError(f"SQLite integrity check failed: {integrity}")
        tables = {
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        missing = sorted(required_tables - tables)
        if missing:
            raise ValueError(
                f"Incompatible database schema. Missing tables: {', '.join(missing)}"
            )
        ind_count = conn.execute("SELECT COUNT(*) FROM indicators").fetchone()[0]
        obs_count = conn.execute("SELECT COUNT(*) FROM observations").fetchone()[0]
        hist_count = conn.execute("SELECT COUNT(*) FROM historical_records").fetchone()[0]
        cat_count = conn.execute("SELECT COUNT(*) FROM categories").fetchone()[0]
        return {
            "valid": True,
            "indicators": ind_count,
            "observations": obs_count,
            "historical_records": hist_count,
            "categories": cat_count,
        }
    finally:
        conn.close()


def create_consistent_backup(dest_path: Path, src_path: Path = None) -> None:
    src = src_path or DB_PATH
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    src_conn = sqlite3.connect(str(src))
    dst_conn = sqlite3.connect(str(dest_path))
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()


def restore_database_safely(candidate_path: Path, target_path: Path = None) -> dict:
    target = target_path or DB_PATH
    summary = verify_and_validate_backup(candidate_path)
    safety_dir = DB_DIR / "safety_backups"
    safety_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    safety_path = safety_dir / f"pre_restore_{ts}.db"

    if target.exists():
        create_consistent_backup(safety_path, target)

    # Copy validated candidate cleanly via sqlite3 backup API so WAL is flattened
    temp_target = target.with_suffix(".db.restoring")
    try:
        create_consistent_backup(temp_target, candidate_path)
        for suffix in ("-wal", "-shm"):
            sidecar = Path(str(target) + suffix)
            if sidecar.exists():
                sidecar.unlink()
        shutil.move(str(temp_target), str(target))
    except Exception:
        if temp_target.exists():
            temp_target.unlink()
        raise

    summary["safety_backup"] = safety_path.name
    return summary
