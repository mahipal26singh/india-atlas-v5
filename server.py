import csv
import io
import json
import os
import re
import sqlite3
import tempfile
from datetime import datetime
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_file, send_from_directory

import atlas_db as db
import atlas_importer as importer

BASE_DIR = Path(__file__).resolve().parent
ALLOWED_STATIC_FILES = {"index.html", "styles.css", "app.js", "db_ui.js"}
ALLOWED_STATIC_DIRS = ("data/", "templates/", "vendor/")

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024 * 1024  # 64 MB upload limit


def _json_error(message: str, status: int = 400):
    return jsonify({"error": message}), status


# ---------- Static Frontend Serving (Protected from exposing database/ or .py) ----------
def _no_store(resp):
    resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    resp.headers["Pragma"] = "no-cache"
    return resp


@app.route("/")
def serve_root():
    return _no_store(send_from_directory(BASE_DIR, "index.html"))


@app.route("/<path:rel_path>")
def serve_static(rel_path: str):
    clean_rel = rel_path.lstrip("/")
    if clean_rel in ALLOWED_STATIC_FILES:
        return _no_store(send_from_directory(BASE_DIR, clean_rel))
    if any(clean_rel.startswith(prefix) for prefix in ALLOWED_STATIC_DIRS):
        target = (BASE_DIR / clean_rel).resolve()
        if str(target).startswith(str(BASE_DIR.resolve())) and target.is_file():
            return send_from_directory(BASE_DIR, clean_rel)
    abort(404)


# ---------- Health & Summary ----------
CODE_MTIME = max(
    int((BASE_DIR / fn).stat().st_mtime)
    for fn in ("server.py", "atlas_db.py", "atlas_importer.py")
    if (BASE_DIR / fn).exists()
)


@app.route("/api/health")
def api_health():
    return jsonify({
        "ok": True,
        "app": "india-atlas",
        "sqlite": sqlite3.sqlite_version,
        "code_mtime": CODE_MTIME,
    })


@app.route("/api/summary")
def api_summary():
    with db.db_session() as conn:
        total_indicators = conn.execute("SELECT COUNT(*) FROM indicators").fetchone()[0]
        total_categories = conn.execute(
            "SELECT COUNT(DISTINCT category_id) FROM indicators WHERE category_id IS NOT NULL"
        ).fetchone()[0]
        total_obs = conn.execute("SELECT COUNT(*) FROM observations").fetchone()[0]
        total_hist = conn.execute("SELECT COUNT(*) FROM historical_records").fetchone()[0]
        last_imp = conn.execute(
            "SELECT created_at, filename FROM imports ORDER BY id DESC LIMIT 1"
        ).fetchone()
        by_geo = dict(
            conn.execute(
                "SELECT geo_type, COUNT(*) FROM indicators GROUP BY geo_type"
            ).fetchall()
        )
        total_files = conn.execute(
            """
            SELECT COUNT(*) FROM imports imp
            WHERE EXISTS (SELECT 1 FROM observations o WHERE o.import_id = imp.id)
               OR EXISTS (SELECT 1 FROM historical_records h WHERE h.import_id = imp.id)
               OR EXISTS (SELECT 1 FROM seat_candidates s WHERE s.import_id = imp.id)
            """
        ).fetchone()[0]
        return jsonify({
            "total_files": total_files,
            "total_indicators": total_indicators,
            "categories_in_use": total_categories,
            "total_observations": total_obs,
            "total_historical": total_hist,
            "last_import_date": last_imp["created_at"] if last_imp else None,
            "last_import_file": last_imp["filename"] if last_imp else None,
            "by_geo": {
                "states": by_geo.get("states", 0),
                "districts": by_geo.get("districts", 0),
                "constituencies": by_geo.get("constituencies", 0),
                "assembly": by_geo.get("assembly", 0),
            },
        })


@app.route("/api/locations")
def api_locations():
    geo_type = request.args.get("geo_type", "states")
    delim = request.args.get("delimitation", "")
    state_filter = db.clean_str(request.args.get("state", ""))
    state_canon = db.canonical_state_key(state_filter) if state_filter else ""
    with db.db_session() as conn:
        extra_clause = ""
        if geo_type == "constituencies":
            if delim == "pre2008":
                extra_clause = " AND short_code = 'pre2008'"
            elif delim != "all":
                extra_clause = " AND short_code != 'pre2008'"
        rows = conn.execute(
            f"""
            SELECT id, name, geo_type, parent_state, official_code, short_code
            FROM locations
            WHERE (geo_type = ?{extra_clause}) OR geo_type = 'national'
            ORDER BY CASE WHEN geo_type = 'national' THEN 0 ELSE 1 END, parent_state, CAST(CASE WHEN official_code GLOB '[0-9]*' THEN official_code ELSE '999999' END AS INTEGER), name
            """,
            (geo_type,),
        ).fetchall()
        if state_canon and geo_type == "assembly":
            rows = [r for r in rows if r["geo_type"] == "national" or db.canonical_state_key(r["parent_state"]) == state_canon]
        return jsonify([dict(r) for r in rows])


# ---------- Categories CRUD ----------
@app.route("/api/categories", methods=["GET"])
def api_list_categories():
    with db.db_session() as conn:
        rows = conn.execute(
            """
            SELECT c.id, c.name, c.sort_order, COUNT(i.id) AS indicator_count
            FROM categories c
            LEFT JOIN indicators i ON i.category_id = c.id
            GROUP BY c.id
            ORDER BY c.sort_order, c.name
            """
        ).fetchall()
        return jsonify([dict(r) for r in rows])


@app.route("/api/categories", methods=["POST"])
def api_create_category():
    data = request.get_json(silent=True) or {}
    name = db.clean_str(data.get("name"))
    if not name:
        return _json_error("Category name is required.")
    with db.db_session() as conn:
        existing = conn.execute("SELECT id FROM categories WHERE LOWER(name) = LOWER(?)", (name,)).fetchone()
        if existing:
            return _json_error(f"Category '{name}' already exists.")
        cur = conn.execute(
            "INSERT INTO categories (name, sort_order, created_at) VALUES (?, 200, ?)",
            (name, db.now_iso()),
        )
        return jsonify({"id": cur.lastrowid, "name": name, "indicator_count": 0}), 201


@app.route("/api/categories/<int:cat_id>", methods=["PATCH"])
def api_rename_category(cat_id: int):
    data = request.get_json(silent=True) or {}
    name = db.clean_str(data.get("name"))
    if not name:
        return _json_error("Category name is required.")
    with db.db_session() as conn:
        dup = conn.execute("SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND id != ?", (name, cat_id)).fetchone()
        if dup:
            return _json_error(f"Another category named '{name}' already exists.")
        conn.execute("UPDATE categories SET name = ? WHERE id = ?", (name, cat_id))
        return jsonify({"id": cat_id, "name": name})


@app.route("/api/categories/<int:cat_id>", methods=["DELETE"])
def api_delete_category(cat_id: int):
    with db.db_session() as conn:
        row = conn.execute("SELECT id, name FROM categories WHERE id = ?", (cat_id,)).fetchone()
        if not row:
            return _json_error("Category not found.", 404)
        if row["name"].lower() == "other":
            return _json_error("The default 'Other' category cannot be deleted.")
        other = conn.execute("SELECT id FROM categories WHERE LOWER(name) = 'other'").fetchone()
        other_id = other["id"] if other else None
        conn.execute("UPDATE indicators SET category_id = ? WHERE category_id = ?", (other_id, cat_id))
        conn.execute("DELETE FROM categories WHERE id = ?", (cat_id,))
        return jsonify({"deleted": True})


# ---------- Spelling Aliases CRUD ----------
@app.route("/api/aliases", methods=["GET"])
def api_list_aliases():
    geo_type = db.clean_str(request.args.get("geo_type"))
    query = db.clean_str(request.args.get("q")).lower()
    custom_only = request.args.get("custom_only", "").lower() in ("1", "true", "yes")
    try:
        limit = min(max(int(request.args.get("limit", 200)), 1), 500)
    except ValueError:
        limit = 200

    clauses = ["1=1"]
    params: list = []
    if geo_type in ("states", "districts", "constituencies", "constituencies_pre2008", "assembly"):
        if geo_type == "constituencies":
            clauses.append("a.geo_type IN ('constituencies', 'constituencies_pre2008')")
        else:
            clauses.append("a.geo_type = ?")
            params.append(geo_type)
    if custom_only:
        clauses.append("a.is_user_confirmed = 1")
    if query:
        like = f"%{query}%"
        clauses.append("(LOWER(a.alias_norm) LIKE ? OR LOWER(l.name) LIKE ? OR LOWER(COALESCE(l.parent_state, '')) LIKE ?)")
        params.extend([like, like, like])

    where_sql = " AND ".join(clauses)
    with db.db_session() as conn:
        total = conn.execute(
            f"SELECT COUNT(*) FROM location_aliases a JOIN locations l ON l.id = a.location_id WHERE {where_sql}",
            params,
        ).fetchone()[0]
        custom_count = conn.execute(
            "SELECT COUNT(*) FROM location_aliases WHERE is_user_confirmed = 1"
        ).fetchone()[0]
        rows = conn.execute(
            f"""
            SELECT a.id, a.geo_type, a.alias_norm, a.location_id, a.is_user_confirmed,
                   l.name AS location_name, l.parent_state
            FROM location_aliases a
            JOIN locations l ON l.id = a.location_id
            WHERE {where_sql}
            ORDER BY a.is_user_confirmed DESC, l.parent_state, l.name, a.alias_norm
            LIMIT ?
            """,
            params + [limit],
        ).fetchall()
        return jsonify({
            "total": total,
            "custom_count": custom_count,
            "aliases": [dict(r) for r in rows],
        })


@app.route("/api/aliases", methods=["POST"])
def api_create_alias():
    data = request.get_json(silent=True) or {}
    alias_name = db.clean_str(data.get("alias_name"))
    state_name = db.clean_str(data.get("state_name"))
    location_id = db.clean_str(data.get("location_id"))
    if not alias_name:
        return _json_error("Spelling variant name is required.")
    if not location_id:
        return _json_error("Official location must be selected.")

    loc_norm = db.norm_text(alias_name)
    if not loc_norm:
        return _json_error("Spelling variant must contain alphanumeric characters.")

    with db.db_session() as conn:
        loc_row = conn.execute(
            "SELECT id, name, geo_type, parent_state FROM locations WHERE id = ?",
            (location_id,),
        ).fetchone()
        if not loc_row:
            return _json_error("Selected location was not found.", 404)

        geo_type = (
            "constituencies_pre2008"
            if (loc_row["geo_type"] == "constituencies" and loc_row["short_code"] == "pre2008")
            else loc_row["geo_type"]
        )
        if geo_type == "states":
            target_norm = loc_norm
        else:
            st_source = state_name or db.clean_str(loc_row["parent_state"])
            st_canon = db.canonical_state_key(st_source) if st_source else ""
            target_norm = f"{loc_norm}|{st_canon}" if st_canon else loc_norm

        conn.execute(
            """
            INSERT INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed)
            VALUES (?, ?, ?, 1)
            ON CONFLICT(geo_type, alias_norm) DO UPDATE SET
                location_id = excluded.location_id,
                is_user_confirmed = 1
            """,
            (geo_type, target_norm, loc_row["id"]),
        )
        # Also add bare alias when location name is unique across India and bare key isn't taken by another location
        if geo_type in ("districts", "constituencies", "assembly") and "|" in target_norm:
            dup_cnt = conn.execute(
                "SELECT COUNT(*) FROM locations WHERE geo_type = ? AND LOWER(name) = LOWER(?)",
                (geo_type, loc_row["name"]),
            ).fetchone()[0]
            if dup_cnt <= 1:
                existing_bare = conn.execute(
                    "SELECT location_id FROM location_aliases WHERE geo_type = ? AND alias_norm = ?",
                    (geo_type, loc_norm),
                ).fetchone()
                if not existing_bare:
                    conn.execute(
                        "INSERT INTO location_aliases (geo_type, alias_norm, location_id, is_user_confirmed) VALUES (?, ?, ?, 1)",
                        (geo_type, loc_norm, loc_row["id"]),
                    )

        saved = conn.execute(
            """
            SELECT a.id, a.geo_type, a.alias_norm, a.location_id, a.is_user_confirmed,
                   l.name AS location_name, l.parent_state
            FROM location_aliases a
            JOIN locations l ON l.id = a.location_id
            WHERE a.geo_type = ? AND a.alias_norm = ?
            """,
            (geo_type, target_norm),
        ).fetchone()
        return jsonify(dict(saved)), 201


@app.route("/api/aliases/<int:alias_id>", methods=["DELETE"])
def api_delete_alias(alias_id: int):
    with db.db_session() as conn:
        row = conn.execute("SELECT id FROM location_aliases WHERE id = ?", (alias_id,)).fetchone()
        if not row:
            return _json_error("Alias not found.", 404)
        conn.execute("DELETE FROM location_aliases WHERE id = ?", (alias_id,))
        return jsonify({"deleted": True})


# ---------- Indicator Direction Rules (Higher is Good / Higher is Bad / Neutral) ----------
@app.route("/api/direction-rules", methods=["GET"])
def api_list_direction_rules():
    search = db.clean_str(request.args.get("search", "")).lower()
    direction = db.clean_str(request.args.get("direction", "")).lower()
    sort_by = db.clean_str(request.args.get("sort", "name_asc"))

    where = ["1=1"]
    params = []
    if search:
        where.append("(LOWER(name) LIKE ? OR LOWER(norm_key) LIKE ?)")
        params.extend([f"%{search}%", f"%{search}%"])
    if direction in ("higher_better", "lower_better", "neutral"):
        where.append("direction = ?")
        params.append(direction)

    order_sql = "updated_at DESC, name ASC" if sort_by == "updated_desc" else "name ASC"
    with db.db_session() as conn:
        rows = conn.execute(
            f"SELECT * FROM indicator_direction_rules WHERE {' AND '.join(where)} ORDER BY {order_sql}",
            params,
        ).fetchall()
        ind_rows = conn.execute("SELECT name, variant_group FROM indicators").fetchall()
        live_by_nk = {}
        for ir in ind_rows:
            nk = db.normalize_direction_key(ir["variant_group"] or ir["name"])
            if nk:
                live_by_nk[nk] = live_by_nk.get(nk, 0) + 1
            nk2 = db.normalize_direction_key(ir["name"])
            if nk2 and nk2 != nk:
                live_by_nk[nk2] = live_by_nk.get(nk2, 0) + 1

        counts_rows = conn.execute(
            "SELECT direction, COUNT(*) AS c FROM indicator_direction_rules GROUP BY direction"
        ).fetchall()
        counts = {r["direction"]: r["c"] for r in counts_rows}
        items = []
        for r in rows:
            d = dict(r)
            d["live_matches"] = live_by_nk.get(r["norm_key"], 0)
            items.append(d)
        return jsonify({"items": items, "total": len(items), "counts": counts})


@app.route("/api/direction-rules", methods=["POST"])
def api_upsert_direction_rule():
    data = request.get_json(silent=True) or {}
    name = db.clean_str(data.get("name", ""))
    direction = db.clean_str(data.get("direction", "neutral")).lower()
    if not name:
        return _json_error("Indicator name is required.")
    if direction not in ("higher_better", "lower_better", "neutral", "none"):
        return _json_error("Direction must be higher_better, lower_better, or neutral.")
    with db.db_session() as conn:
        saved = db.upsert_direction_rule(conn, name, "neutral" if direction == "none" else direction, "Database UI")
        return jsonify(saved), 201


@app.route("/api/direction-rules/<int:rule_id>", methods=["PATCH"])
def api_update_direction_rule(rule_id: int):
    data = request.get_json(silent=True) or {}
    with db.db_session() as conn:
        row = conn.execute("SELECT * FROM indicator_direction_rules WHERE id = ?", (rule_id,)).fetchone()
        if not row:
            return _json_error("Direction rule not found.", 404)
        new_name = db.clean_str(data.get("name", row["name"])) or row["name"]
        new_dir = db.clean_str(data.get("direction", row["direction"])).lower()
        if new_dir == "none":
            new_dir = "neutral"
        if new_dir not in ("higher_better", "lower_better", "neutral"):
            return _json_error("Direction must be higher_better, lower_better, or neutral.")
        new_nk = db.normalize_direction_key(new_name)
        conn.execute(
            """
            UPDATE indicator_direction_rules
            SET name = ?, norm_key = ?, direction = ?, source_note = 'Edited', updated_at = ?
            WHERE id = ?
            """,
            (new_name, new_nk, new_dir, db.now_iso(), rule_id),
        )
        db.sync_indicator_directions_from_rules(conn)
        updated = conn.execute("SELECT * FROM indicator_direction_rules WHERE id = ?", (rule_id,)).fetchone()
        return jsonify(dict(updated))


@app.route("/api/direction-rules/<int:rule_id>", methods=["DELETE"])
def api_delete_direction_rule(rule_id: int):
    with db.db_session() as conn:
        row = conn.execute("SELECT id FROM indicator_direction_rules WHERE id = ?", (rule_id,)).fetchone()
        if not row:
            return _json_error("Direction rule not found.", 404)
        conn.execute("DELETE FROM indicator_direction_rules WHERE id = ?", (rule_id,))
        return jsonify({"deleted": True})


# ---------- Global Category Colors ----------
def _norm_cat_key(label: str) -> str:
    s = db.clean_str(label).lower().replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _load_global_cat_colors(conn) -> dict:
    row = conn.execute("SELECT value FROM db_meta WHERE key = 'global_category_colors'").fetchone()
    if not row or not row["value"]:
        return {}
    try:
        parsed = json.loads(row["value"])
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


@app.route("/api/category-colors", methods=["GET"])
def api_get_category_colors():
    with db.db_session() as conn:
        return jsonify({"colors": _load_global_cat_colors(conn)})


@app.route("/api/category-colors", methods=["PATCH"])
def api_patch_category_colors():
    data = request.get_json(silent=True) or {}
    with db.db_session() as conn:
        cur = {} if data.get("reset") else _load_global_cat_colors(conn)
        for rem in (data.get("remove") or []):
            k = _norm_cat_key(rem)
            if k:
                cur.pop(k, None)
        updates = data.get("updates") or {}
        if isinstance(updates, dict):
            for lbl, hex_val in updates.items():
                k = _norm_cat_key(lbl)
                hx = db.clean_str(hex_val).upper()
                if k and re.fullmatch(r"#[0-9A-F]{6}", hx):
                    cur[k] = hx
        conn.execute(
            "INSERT OR REPLACE INTO db_meta (key, value) VALUES ('global_category_colors', ?)",
            (json.dumps(cur),),
        )
        return jsonify({"colors": cur})


# ---------- Indicators List & Management ----------
def _serialize_indicator_row(conn, r, state_canon: str = "") -> dict:
    geo = r["geo_type"]
    if geo == "assembly" and state_canon:
        all_locs = conn.execute(
            "SELECT id, parent_state FROM locations WHERE geo_type = 'assembly'"
        ).fetchall()
        state_loc_ids = {lr["id"] for lr in all_locs if db.canonical_state_key(lr["parent_state"]) == state_canon}
        total_geo = len(state_loc_ids)
    else:
        state_loc_ids = None
        total_geo = conn.execute(
            "SELECT COUNT(*) FROM locations WHERE geo_type = ?" + (" AND short_code != 'pre2008'" if geo == "constituencies" else ""),
            (geo,),
        ).fetchone()[0]
    if r["data_type"] == "historical":
        periods = []
        matched = conn.execute(
            "SELECT COUNT(DISTINCT location_id) FROM historical_records WHERE indicator_id = ?",
            (r["id"],),
        ).fetchone()[0]
        rec_total = conn.execute(
            "SELECT COUNT(*) FROM historical_records WHERE indicator_id = ?",
            (r["id"],),
        ).fetchone()[0]
        latest_period = "Historical"
        period_range = f"{rec_total} records"
    else:
        if state_loc_ids is not None:
            if not state_loc_ids:
                p_rows = []
            else:
                ph = ",".join(["?"] * len(state_loc_ids))
                p_rows = conn.execute(
                    f"""
                    SELECT period_label, MIN(period_sort) AS psort, COUNT(DISTINCT location_id) AS cnt
                    FROM observations o
                    WHERE o.indicator_id = ?
                      AND o.location_id IN ({ph})
                      AND (
                        (? = 'numeric' AND o.value_num IS NOT NULL)
                        OR (? != 'numeric' AND (o.value_num IS NOT NULL OR TRIM(COALESCE(o.value_text, '')) != ''))
                      )
                    GROUP BY period_label
                    ORDER BY psort ASC, period_label ASC
                    """,
                    [r["id"]] + sorted(state_loc_ids) + [r["data_type"], r["data_type"]],
                ).fetchall()
        else:
            p_rows = conn.execute(
                """
                SELECT period_label, MIN(period_sort) AS psort, COUNT(DISTINCT location_id) AS cnt
                FROM observations o
                JOIN locations l ON l.id = o.location_id
                WHERE o.indicator_id = ?
                  AND l.geo_type = ?
                  AND (
                    (? = 'numeric' AND o.value_num IS NOT NULL)
                    OR (? != 'numeric' AND (o.value_num IS NOT NULL OR TRIM(COALESCE(o.value_text, '')) != ''))
                  )
                GROUP BY period_label
                ORDER BY psort ASC, period_label ASC
                """,
                (r["id"], geo, r["data_type"], r["data_type"]),
            ).fetchall()
        periods = [{"label": p["period_label"], "sort": p["psort"], "count": p["cnt"]} for p in p_rows]
        if periods:
            if geo == "assembly" and not state_canon:
                all_matched = conn.execute(
                    f"""
                    SELECT COUNT(DISTINCT o.location_id)
                    FROM observations o
                    JOIN locations l ON l.id = o.location_id
                    WHERE o.indicator_id = ?
                      AND l.geo_type = 'assembly'
                      AND (
                        (? = 'numeric' AND o.value_num IS NOT NULL)
                        OR (? != 'numeric' AND (o.value_num IS NOT NULL OR TRIM(COALESCE(o.value_text, '')) != ''))
                      )
                    """,
                    (r["id"], r["data_type"], r["data_type"]),
                ).fetchone()[0]
                periods.append({"label": "Latest", "sort": 99999999, "count": all_matched, "is_latest_composite": True})
            latest_period = periods[-1]["label"]
            matched = periods[-1]["count"]
            actual_p = [p for p in periods if not p.get("is_latest_composite")]
            if len(actual_p) <= 1:
                period_range = actual_p[0]["label"] if actual_p else periods[0]["label"]
            else:
                period_range = f"{actual_p[0]['label']}–{actual_p[-1]['label']} ({len(actual_p)})"
        else:
            latest_period = ""
            matched = 0
            period_range = "Empty"

    return {
        "id": r["id"],
        "name": r["name"],
        "short_name": r["short_name"] if "short_name" in r.keys() else "",
        "slug": r["slug"],
        "category_id": r["category_id"],
        "category_name": r["category_name"] or "Other",
        "subcategory": r["subcategory"],
        "geo_type": geo,
        "data_type": r["data_type"],
        "unit": r["unit"],
        "default_source": r["default_source"],
        "description": r["description"],
        "display_format": r["display_format"],
        "ranking_preference": "neutral" if r["ranking_preference"] == "none" else (r["ranking_preference"] or "higher_better"),
        "color_scheme": r["color_scheme"],
        "custom_stops": json.loads(r["custom_stops_json"]) if r["custom_stops_json"] else None,
        "category_colors": json.loads(r["category_colors_json"]) if r["category_colors_json"] else None,
        "weight_indicator_id": r["weight_indicator_id"],
        "variant_group": r["variant_group"] if "variant_group" in r.keys() else "",
        "variant_key": r["variant_key"] if "variant_key" in r.keys() else "",
        "periods": periods,
        "period_range": period_range,
        "latest_period": latest_period,
        "latest_coverage": f"{matched}/{total_geo}",
        "matched_count": matched,
        "total_locations": total_geo,
        "created_at": r["created_at"],
        "updated_at": r["updated_at"],
    }


@app.route("/api/indicators", methods=["GET"])
def api_list_indicators():
    search = db.clean_str(request.args.get("search", "")).lower()
    category_id = request.args.get("category_id", "")
    geo_type = request.args.get("geo_type", "")
    data_type = request.args.get("data_type", "")
    direction = db.clean_str(request.args.get("direction", "")).lower()
    sort_by = request.args.get("sort", "updated_desc")

    where = ["1=1"]
    params = []
    if search:
        where.append("(LOWER(i.name) LIKE ? OR LOWER(i.short_name) LIKE ? OR LOWER(i.description) LIKE ?)")
        params.extend([f"%{search}%", f"%{search}%", f"%{search}%"])
    if category_id:
        where.append("i.category_id = ?")
        params.append(int(category_id))
    if geo_type:
        where.append("i.geo_type = ?")
        params.append(geo_type)
    if data_type:
        where.append("i.data_type = ?")
        params.append(data_type)
    if direction == "neutral":
        where.append("i.ranking_preference IN ('neutral', 'none')")
    elif direction in ("higher_better", "lower_better"):
        where.append("i.ranking_preference = ?")
        params.append(direction)

    order_map = {
        "name_asc": "i.name ASC",
        "name_desc": "i.name DESC",
        "updated_desc": "i.updated_at DESC",
        "category_asc": "category_name ASC, i.name ASC",
    }
    order_sql = order_map.get(sort_by, "i.updated_at DESC")

    with db.db_session() as conn:
        rows = conn.execute(
            f"""
            SELECT i.*, c.name AS category_name
            FROM indicators i
            LEFT JOIN categories c ON c.id = i.category_id
            WHERE {' AND '.join(where)}
            ORDER BY {order_sql}
            """,
            params,
        ).fetchall()
        items = [_serialize_indicator_row(conn, r) for r in rows]
        return jsonify({"items": items, "total": len(items)})


@app.route("/api/indicators/<int:ind_id>", methods=["GET"])
def api_get_indicator_data(ind_id: int):
    with db.db_session() as conn:
        row = conn.execute(
            """
            SELECT i.*, c.name AS category_name
            FROM indicators i
            LEFT JOIN categories c ON c.id = i.category_id
            WHERE i.id = ?
            """,
            (ind_id,),
        ).fetchone()
        if not row:
            return _json_error("Indicator not found.", 404)

        meta = _serialize_indicator_row(conn, row)
        if row["data_type"] == "historical":
            hrows = conn.execute(
                """
                SELECT hr.*, l.name AS location_name, l.parent_state
                FROM historical_records hr
                JOIN locations l ON l.id = hr.location_id
                WHERE hr.indicator_id = ?
                ORDER BY l.name ASC, hr.start_date ASC
                """,
                (ind_id,),
            ).fetchall()
            records = []
            for hr in hrows:
                d = dict(hr)
                d["attributes"] = json.loads(hr["attributes_json"] or "{}")
                records.append(d)
            return jsonify({"indicator": meta, "historical_records": records})

        # Observation matrix: locations x periods
        obs_rows = conn.execute(
            """
            SELECT o.*, l.name AS location_name, l.parent_state, l.geo_type AS loc_geo_type
            FROM observations o
            JOIN locations l ON l.id = o.location_id
            WHERE o.indicator_id = ?
            ORDER BY CASE WHEN l.geo_type = 'national' THEN 0 ELSE 1 END, l.parent_state, l.name, o.period_sort
            """,
            (ind_id,),
        ).fetchall()

        periods_map = {}
        loc_rows = {}
        for o in obs_rows:
            periods_map[o["period_label"]] = o["period_sort"]
            lid = o["location_id"]
            if lid not in loc_rows:
                loc_rows[lid] = {
                    "location_id": lid,
                    "location_name": o["location_name"],
                    "parent_state": "" if o["loc_geo_type"] == "states" else o["parent_state"],
                    "loc_geo_type": o["loc_geo_type"],
                    "values": {},
                    "sources": {},
                }
            val = o["value_num"] if o["value_num"] is not None else o["value_text"]
            if isinstance(val, float) and val.is_integer():
                val = int(val)
            loc_rows[lid]["values"][o["period_label"]] = val
            if o["source"]:
                loc_rows[lid]["sources"][o["period_label"]] = o["source"]

        periods_ordered = [p[0] for p in sorted(periods_map.items(), key=lambda x: (x[1], x[0]))]
        return jsonify({
            "indicator": meta,
            "periods": periods_ordered,
            "rows": list(loc_rows.values()),
        })


@app.route("/api/indicators/<int:ind_id>", methods=["PATCH"])
def api_update_indicator(ind_id: int):
    data = request.get_json(silent=True) or {}
    with db.db_session() as conn:
        row = conn.execute("SELECT * FROM indicators WHERE id = ?", (ind_id,)).fetchone()
        if not row:
            return _json_error("Indicator not found.", 404)

        name = db.clean_str(data.get("name")) or row["name"]
        short_name = db.clean_str(data["short_name"]) if "short_name" in data else (row["short_name"] if "short_name" in row.keys() else "")
        new_dtype = db.clean_str(data.get("data_type")) or row["data_type"]
        if new_dtype not in ("numeric", "categorical", "descriptive", "historical"):
            return _json_error("Invalid data_type.")
        slug = db.indicator_slug(name)
        dup = conn.execute(
            "SELECT id FROM indicators WHERE geo_type = ? AND slug = ? AND data_type = ? AND id != ?",
            (row["geo_type"], slug, new_dtype, ind_id),
        ).fetchone()
        if dup:
            return _json_error(f"An indicator named '{name}' already exists for {row['geo_type']}.")

        cat_id = row["category_id"]
        if "category_id" in data:
            cat_id = int(data["category_id"]) if data["category_id"] else None
        elif data.get("category_name"):
            cr = conn.execute("SELECT id FROM categories WHERE LOWER(name) = LOWER(?)", (data["category_name"],)).fetchone()
            if cr:
                cat_id = cr["id"]

        custom_stops_json = row["custom_stops_json"]
        if "custom_stops" in data:
            custom_stops_json = json.dumps(data["custom_stops"]) if data["custom_stops"] else None

        cat_colors_json = row["category_colors_json"]
        if "category_colors" in data:
            cat_colors_json = json.dumps(data["category_colors"]) if data["category_colors"] else None

        weight_id = row["weight_indicator_id"]
        if "weight_indicator_id" in data:
            weight_id = int(data["weight_indicator_id"]) if data["weight_indicator_id"] else None

        new_pref = data.get("ranking_preference", row["ranking_preference"])
        if new_pref == "none":
            new_pref = "neutral"
        if new_pref not in ("higher_better", "lower_better", "neutral"):
            new_pref = row["ranking_preference"] or "higher_better"

        conn.execute(
            """
            UPDATE indicators SET
                name = ?, short_name = ?, slug = ?, data_type = ?, category_id = ?, subcategory = ?, unit = ?,
                default_source = ?, description = ?, display_format = ?,
                ranking_preference = ?, color_scheme = ?, custom_stops_json = ?,
                category_colors_json = ?, weight_indicator_id = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                name,
                short_name,
                slug,
                new_dtype,
                cat_id,
                data.get("subcategory", row["subcategory"]),
                data.get("unit", row["unit"]),
                data.get("default_source", row["default_source"]),
                data.get("description", row["description"]),
                data.get("display_format", row["display_format"]),
                new_pref,
                data.get("color_scheme", row["color_scheme"]),
                custom_stops_json,
                cat_colors_json,
                weight_id,
                db.now_iso(),
                ind_id,
            ),
        )
        if "ranking_preference" in data and data.get("sync_rule", True):
            rule_name = (row["variant_group"] if "variant_group" in row.keys() and row["variant_group"] else "") or name
            db.upsert_direction_rule(conn, rule_name, new_pref, "Edited")

        # Convert existing observation representations if switching between numeric and text types
        if new_dtype != row["data_type"]:
            obs_rows = conn.execute(
                "SELECT id, value_num, value_text FROM observations WHERE indicator_id = ?",
                (ind_id,),
            ).fetchall()
            if new_dtype == "numeric":
                for ob in obs_rows:
                    if ob["value_num"] is None and ob["value_text"] is not None:
                        c = importer.clean_cell_value(ob["value_text"])
                        if c["kind"] == "numeric":
                            conn.execute(
                                "UPDATE observations SET value_num = ?, value_text = NULL WHERE id = ?",
                                (c["num"], ob["id"]),
                            )
            else:
                for ob in obs_rows:
                    if ob["value_text"] is None and ob["value_num"] is not None:
                        n = ob["value_num"]
                        txt = str(int(n)) if float(n).is_integer() else str(n)
                        conn.execute(
                            "UPDATE observations SET value_text = ?, value_num = NULL WHERE id = ?",
                            (txt, ob["id"]),
                        )
        updated = conn.execute(
            "SELECT i.*, c.name AS category_name FROM indicators i LEFT JOIN categories c ON c.id = i.category_id WHERE i.id = ?",
            (ind_id,),
        ).fetchone()
        return jsonify(_serialize_indicator_row(conn, updated))


@app.route("/api/indicators/<int:ind_id>", methods=["DELETE"])
def api_delete_indicator(ind_id: int):
    with db.db_session() as conn:
        conn.execute("DELETE FROM indicators WHERE id = ?", (ind_id,))
        return jsonify({"deleted": True})


def _make_safety_backup(prefix: str) -> str:
    if not db.DB_PATH.exists():
        return ""
    safety_dir = db.DB_DIR / "safety_backups"
    safety_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    safety_path = safety_dir / f"{prefix}_{ts}.db"
    db.create_consistent_backup(safety_path, db.DB_PATH)
    return safety_path.name


@app.route("/api/indicators/bulk-delete", methods=["POST"])
def api_bulk_delete_indicators():
    payload = request.get_json(force=True) or {}
    raw_ids = payload.get("ids") or []
    ids = []
    for x in raw_ids:
        try:
            ids.append(int(x))
        except (TypeError, ValueError):
            continue
    ids = sorted(set(ids))
    if not ids:
        return _json_error("No valid indicator IDs provided.")

    safety_name = _make_safety_backup("pre_bulk_delete") if len(ids) >= 2 else ""
    deleted = 0
    with db.db_session() as conn:
        for i in range(0, len(ids), 200):
            chunk = ids[i:i + 200]
            placeholders = ",".join("?" for _ in chunk)
            cur = conn.execute(f"DELETE FROM indicators WHERE id IN ({placeholders})", chunk)
            deleted += cur.rowcount or 0
    return jsonify({"deleted_count": deleted, "safety_backup": safety_name})


@app.route("/api/indicators/all", methods=["DELETE"])
def api_delete_all_indicators():
    safety_name = _make_safety_backup("pre_delete_all")
    with db.db_session() as conn:
        cur = conn.execute("DELETE FROM indicators")
        deleted = cur.rowcount or 0
        conn.execute("DELETE FROM seat_candidates")
        conn.execute("DELETE FROM imports")
    return jsonify({"deleted_count": deleted, "safety_backup": safety_name})


def _delete_imports_by_ids(conn, imp_ids: list) -> dict:
    """Remove only records belonging to the given import_ids and prune indicators left with zero rows."""
    deleted_obs = 0
    deleted_hist = 0
    deleted_seats = 0
    affected_ind_ids = set()

    for i in range(0, len(imp_ids), 200):
        chunk = imp_ids[i:i + 200]
        ph = ",".join("?" for _ in chunk)
        for r in conn.execute(f"SELECT DISTINCT indicator_id FROM observations WHERE import_id IN ({ph})", chunk).fetchall():
            affected_ind_ids.add(r["indicator_id"])
        for r in conn.execute(f"SELECT DISTINCT indicator_id FROM historical_records WHERE import_id IN ({ph})", chunk).fetchall():
            affected_ind_ids.add(r["indicator_id"])

        deleted_obs += conn.execute(f"DELETE FROM observations WHERE import_id IN ({ph})", chunk).rowcount or 0
        deleted_hist += conn.execute(f"DELETE FROM historical_records WHERE import_id IN ({ph})", chunk).rowcount or 0
        deleted_seats += conn.execute(f"DELETE FROM seat_candidates WHERE import_id IN ({ph})", chunk).rowcount or 0
        conn.execute(f"DELETE FROM imports WHERE id IN ({ph})", chunk)

    pruned_indicators = 0
    for iid in affected_ind_ids:
        has_obs = conn.execute("SELECT 1 FROM observations WHERE indicator_id = ? LIMIT 1", (iid,)).fetchone()
        has_hist = conn.execute("SELECT 1 FROM historical_records WHERE indicator_id = ? LIMIT 1", (iid,)).fetchone()
        if not has_obs and not has_hist:
            pruned_indicators += conn.execute("DELETE FROM indicators WHERE id = ?", (iid,)).rowcount or 0

    return {
        "deleted_files": len(imp_ids),
        "deleted_obs": deleted_obs,
        "deleted_hist": deleted_hist,
        "deleted_seats": deleted_seats,
        "pruned_indicators": pruned_indicators,
    }


@app.route("/api/imports", methods=["GET"])
def api_list_imports():
    search = db.clean_str(request.args.get("search", "")).lower()
    geo_type = db.clean_str(request.args.get("geo_type", ""))
    sort_by = db.clean_str(request.args.get("sort", "newest"))

    where = ["1=1"]
    params: list = []
    if search:
        where.append("(LOWER(imp.filename) LIKE ? OR LOWER(imp.sheet_name) LIKE ? OR LOWER(imp.notes) LIKE ?)")
        params.extend([f"%{search}%", f"%{search}%", f"%{search}%"])
    if geo_type in ("states", "districts", "constituencies", "assembly"):
        where.append("imp.geo_type = ?")
        params.append(geo_type)

    with db.db_session() as conn:
        imp_rows = conn.execute(
            f"SELECT * FROM imports imp WHERE {' AND '.join(where)} ORDER BY imp.id DESC",
            params,
        ).fetchall()
        if not imp_rows:
            return jsonify({"items": [], "total": 0})

        imp_ids = [r["id"] for r in imp_rows]
        meta = {
            iid: {
                "obs_count": 0,
                "hist_count": 0,
                "seat_count": 0,
                "locations": set(),
                "periods": {},   # label -> sort
                "indicators": {},  # id -> name
            }
            for iid in imp_ids
        }

        for i in range(0, len(imp_ids), 200):
            chunk = imp_ids[i:i + 200]
            ph = ",".join("?" for _ in chunk)

            for r in conn.execute(
                f"""
                SELECT o.import_id, o.indicator_id, ind.name AS ind_name,
                       o.period_label, o.period_sort, o.location_id
                FROM observations o
                JOIN indicators ind ON ind.id = o.indicator_id
                WHERE o.import_id IN ({ph})
                """,
                chunk,
            ).fetchall():
                m = meta.get(r["import_id"])
                if not m:
                    continue
                m["obs_count"] += 1
                m["locations"].add(r["location_id"])
                m["indicators"][r["indicator_id"]] = r["ind_name"]
                if r["period_label"]:
                    prev_s = m["periods"].get(r["period_label"])
                    if prev_s is None or (r["period_sort"] or 0) > prev_s:
                        m["periods"][r["period_label"]] = int(r["period_sort"] or 0)

            for r in conn.execute(
                f"""
                SELECT h.import_id, h.indicator_id, ind.name AS ind_name, h.location_id
                FROM historical_records h
                JOIN indicators ind ON ind.id = h.indicator_id
                WHERE h.import_id IN ({ph})
                """,
                chunk,
            ).fetchall():
                m = meta.get(r["import_id"])
                if not m:
                    continue
                m["hist_count"] += 1
                m["locations"].add(r["location_id"])
                m["indicators"][r["indicator_id"]] = r["ind_name"]

            for r in conn.execute(
                f"""
                SELECT s.import_id, s.period_label, s.period_sort, s.location_id
                FROM seat_candidates s
                WHERE s.import_id IN ({ph})
                """,
                chunk,
            ).fetchall():
                m = meta.get(r["import_id"])
                if not m:
                    continue
                m["seat_count"] += 1
                m["locations"].add(r["location_id"])
                if r["period_label"]:
                    prev_s = m["periods"].get(r["period_label"])
                    if prev_s is None or (r["period_sort"] or 0) > prev_s:
                        m["periods"][r["period_label"]] = int(r["period_sort"] or 0)

        items = []
        for imp in imp_rows:
            m = meta[imp["id"]]
            live_rows = m["obs_count"] + m["hist_count"] + m["seat_count"]
            if live_rows <= 0:
                continue
            sorted_periods = [p for p, _ in sorted(m["periods"].items(), key=lambda kv: (kv[1], kv[0]))]
            sorted_inds = [{"id": iid, "name": nm} for iid, nm in sorted(m["indicators"].items(), key=lambda kv: kv[1].lower())]
            items.append({
                "id": imp["id"],
                "filename": imp["filename"],
                "sheet_name": imp["sheet_name"] or "",
                "geo_type": imp["geo_type"],
                "detected_format": imp["detected_format"] or "",
                "created_at": imp["created_at"],
                "live_rows": live_rows,
                "obs_count": m["obs_count"],
                "hist_count": m["hist_count"],
                "seat_count": m["seat_count"],
                "location_count": len(m["locations"]),
                "periods": sorted_periods,
                "indicators": sorted_inds,
            })

        if sort_by == "oldest":
            items.sort(key=lambda x: x["id"])
        elif sort_by == "name_asc":
            items.sort(key=lambda x: (x["filename"].lower(), -x["id"]))
        elif sort_by == "rows_desc":
            items.sort(key=lambda x: (-x["live_rows"], -x["id"]))
        else:
            items.sort(key=lambda x: -x["id"])

        return jsonify({"items": items, "total": len(items)})


@app.route("/api/imports/<int:imp_id>/rows", methods=["GET"])
def api_get_import_rows(imp_id: int):
    with db.db_session() as conn:
        imp = conn.execute("SELECT * FROM imports WHERE id = ?", (imp_id,)).fetchone()
        if not imp:
            return _json_error("File import record not found.", 404)

        obs = conn.execute(
            """
            SELECT o.location_id, l.name AS location_name, l.parent_state, l.geo_type AS loc_geo_type,
                   o.indicator_id, i.name AS indicator_name, o.period_label, o.period_sort,
                   o.value_num, o.value_text
            FROM observations o
            JOIN locations l ON l.id = o.location_id
            JOIN indicators i ON i.id = o.indicator_id
            WHERE o.import_id = ?
            ORDER BY o.period_sort DESC, l.parent_state, l.name, i.name
            """,
            (imp_id,),
        ).fetchall()

        hist = conn.execute(
            """
            SELECT h.id, h.location_id, l.name AS location_name, i.name AS indicator_name,
                   h.record_title, h.attributes_json, h.start_date, h.end_date
            FROM historical_records h
            JOIN locations l ON l.id = h.location_id
            JOIN indicators i ON i.id = h.indicator_id
            WHERE h.import_id = ?
            ORDER BY l.name, h.start_date DESC
            LIMIT 500
            """,
            (imp_id,),
        ).fetchall()

        inds_map = {}
        periods_map = {}
        grouped = {}
        for r in obs:
            inds_map[r["indicator_id"]] = r["indicator_name"]
            periods_map[r["period_label"]] = int(r["period_sort"] or 0)
            key = (r["location_id"], r["period_label"])
            rec = grouped.get(key)
            if not rec:
                rec = {
                    "location_id": r["location_id"],
                    "location_name": r["location_name"],
                    "parent_state": r["parent_state"] or "",
                    "loc_geo_type": r["loc_geo_type"],
                    "period": r["period_label"],
                    "period_sort": int(r["period_sort"] or 0),
                    "values": {},
                }
                grouped[key] = rec
            val = r["value_num"] if r["value_num"] is not None else r["value_text"]
            rec["values"][r["indicator_name"]] = val

        sorted_inds = [{"id": iid, "name": nm} for iid, nm in sorted(inds_map.items(), key=lambda kv: kv[1].lower())]
        sorted_periods = [p for p, _ in sorted(periods_map.items(), key=lambda kv: (kv[1], kv[0]))]
        rows_list = sorted(
            grouped.values(),
            key=lambda x: (-x["period_sort"], x["parent_state"].lower(), x["location_name"].lower()),
        )[:800]

        hist_list = [
            {
                "id": hr["id"],
                "location_name": hr["location_name"],
                "indicator_name": hr["indicator_name"],
                "record_title": hr["record_title"],
                "attributes": json.loads(hr["attributes_json"] or "{}"),
                "start_date": hr["start_date"],
                "end_date": hr["end_date"],
            }
            for hr in hist
        ]

        return jsonify({
            "import": dict(imp),
            "indicators": sorted_inds,
            "periods": sorted_periods,
            "rows": rows_list,
            "total_row_groups": len(grouped),
            "historical_records": hist_list,
        })


@app.route("/api/imports/<int:imp_id>/rename-period", methods=["POST"])
def api_rename_import_period(imp_id: int):
    payload = request.get_json(force=True) or {}
    from_period = db.clean_str(payload.get("from_period") or "")
    to_period_raw = db.clean_str(payload.get("to_period") or "")
    if not from_period or not to_period_raw:
        return _json_error("Specify both existing period and new period.")

    parsed = importer.parse_period_token(to_period_raw)
    to_label = parsed[0] if parsed else to_period_raw
    to_sort = parsed[1] if parsed else 0
    if to_label == from_period:
        return jsonify({"updated_rows": 0, "to_period": to_label})

    with db.db_session() as conn:
        imp = conn.execute("SELECT id FROM imports WHERE id = ?", (imp_id,)).fetchone()
        if not imp:
            return _json_error("File import record not found.", 404)

        conn.execute(
            """
            DELETE FROM observations
            WHERE period_label = ?
              AND EXISTS (
                SELECT 1 FROM observations src
                WHERE src.import_id = ?
                  AND src.location_id = observations.location_id
                  AND src.indicator_id = observations.indicator_id
                  AND src.period_label = ?
              )
            """,
            (to_label, imp_id, from_period),
        )
        cur = conn.execute(
            "UPDATE observations SET period_label = ?, period_sort = ? WHERE import_id = ? AND period_label = ?",
            (to_label, to_sort, imp_id, from_period),
        )
        updated_obs = cur.rowcount or 0

        conn.execute(
            """
            DELETE FROM seat_candidates
            WHERE period_label = ?
              AND EXISTS (
                SELECT 1 FROM seat_candidates src
                WHERE src.import_id = ?
                  AND src.location_id = seat_candidates.location_id
                  AND src.candidate_name = seat_candidates.candidate_name
                  AND src.party_name = seat_candidates.party_name
                  AND src.period_label = ?
              )
            """,
            (to_label, imp_id, from_period),
        )
        cur_sc = conn.execute(
            "UPDATE seat_candidates SET period_label = ?, period_sort = ? WHERE import_id = ? AND period_label = ?",
            (to_label, to_sort, imp_id, from_period),
        )
        updated_sc = cur_sc.rowcount or 0
        return jsonify({"updated_rows": updated_obs + updated_sc, "to_period": to_label})


@app.route("/api/imports/<int:imp_id>", methods=["DELETE"])
def api_delete_import(imp_id: int):
    safety_name = _make_safety_backup("pre_delete_file")
    with db.db_session() as conn:
        imp = conn.execute("SELECT id FROM imports WHERE id = ?", (imp_id,)).fetchone()
        if not imp:
            return _json_error("File import record not found.", 404)
        res = _delete_imports_by_ids(conn, [imp_id])
    return jsonify({**res, "safety_backup": safety_name})


@app.route("/api/imports/bulk-delete", methods=["POST"])
def api_bulk_delete_imports():
    payload = request.get_json(force=True) or {}
    raw_ids = payload.get("ids") or []
    ids = []
    for x in raw_ids:
        try:
            ids.append(int(x))
        except (TypeError, ValueError):
            continue
    ids = sorted(set(ids))
    if not ids:
        return _json_error("No files selected.")
    safety_name = _make_safety_backup("pre_bulk_delete_files")
    with db.db_session() as conn:
        res = _delete_imports_by_ids(conn, ids)
    return jsonify({**res, "safety_backup": safety_name})


@app.route("/api/indicators/bulk-period", methods=["POST"])
def api_bulk_rename_period():
    payload = request.get_json(force=True) or {}
    raw_ids = payload.get("ids") or []
    ids = []
    for x in raw_ids:
        try:
            ids.append(int(x))
        except (TypeError, ValueError):
            continue
    ids = sorted(set(ids))
    from_period = db.clean_str(payload.get("from_period") or "Static")
    to_period_raw = db.clean_str(payload.get("to_period") or "")
    if not ids or not to_period_raw:
        return _json_error("Select indicators and specify a target period (e.g. 2024).")

    parsed = importer.parse_period_token(to_period_raw)
    to_label = parsed[0] if parsed else to_period_raw
    to_sort = parsed[1] if parsed else 0
    if to_label == from_period:
        return jsonify({"updated_rows": 0, "to_period": to_label})

    updated_rows = 0
    with db.db_session() as conn:
        for i in range(0, len(ids), 200):
            chunk = ids[i:i + 200]
            ph = ",".join("?" for _ in chunk)
            # Remove any colliding rows already in target period for same (location, indicator) before moving
            conn.execute(
                f"""
                DELETE FROM observations
                WHERE indicator_id IN ({ph}) AND period_label = ?
                  AND EXISTS (
                    SELECT 1 FROM observations src
                    WHERE src.location_id = observations.location_id
                      AND src.indicator_id = observations.indicator_id
                      AND src.period_label = ?
                  )
                """,
                chunk + [to_label, from_period],
            )
            cur = conn.execute(
                f"""
                UPDATE observations
                SET period_label = ?, period_sort = ?
                WHERE indicator_id IN ({ph}) AND period_label = ?
                """,
                [to_label, to_sort] + chunk + [from_period],
            )
            updated_rows += cur.rowcount or 0
        # Also rename matching seat_candidates period when constituencies indicators are renamed
        has_const = conn.execute(
            f"SELECT 1 FROM indicators WHERE id IN ({','.join('?' for _ in ids)}) AND geo_type = 'constituencies' LIMIT 1",
            ids,
        ).fetchone()
        if has_const:
            conn.execute(
                """
                DELETE FROM seat_candidates
                WHERE period_label = ?
                  AND EXISTS (
                    SELECT 1 FROM seat_candidates src
                    WHERE src.location_id = seat_candidates.location_id
                      AND src.candidate_name = seat_candidates.candidate_name
                      AND src.party_name = seat_candidates.party_name
                      AND src.period_label = ?
                  )
                """,
                (to_label, from_period),
            )
            conn.execute(
                "UPDATE seat_candidates SET period_label = ?, period_sort = ? WHERE period_label = ?",
                (to_label, to_sort, from_period),
            )
    return jsonify({"updated_rows": updated_rows, "to_period": to_label})


@app.route("/api/column-mappings", methods=["GET"])
def api_list_column_mappings():
    geo_type = db.clean_str(request.args.get("geo_type"))
    clauses = ["1=1"]
    params: list = []
    if geo_type in ("states", "districts", "constituencies", "assembly"):
        clauses.append("m.geo_type = ?")
        params.append(geo_type)
    with db.db_session() as conn:
        rows = conn.execute(
            f"""
            SELECT m.id, m.geo_type, m.column_norm, m.indicator_id, m.created_at,
                   i.name AS indicator_name
            FROM indicator_column_mappings m
            JOIN indicators i ON i.id = m.indicator_id
            WHERE {' AND '.join(clauses)}
            ORDER BY m.geo_type, m.column_norm
            """,
            params,
        ).fetchall()
        return jsonify({"mappings": [dict(r) for r in rows]})


@app.route("/api/column-mappings/<int:mapping_id>", methods=["DELETE"])
def api_delete_column_mapping(mapping_id: int):
    with db.db_session() as conn:
        cur = conn.execute("DELETE FROM indicator_column_mappings WHERE id = ?", (mapping_id,))
        if not cur.rowcount:
            return _json_error("Column mapping not found.", 404)
        return jsonify({"deleted": True})


@app.route("/api/indicators/<int:ind_id>/period", methods=["DELETE"])
def api_delete_indicator_period(ind_id: int):
    period = request.args.get("period", "")
    if not period:
        return _json_error("Period query parameter is required.")
    with db.db_session() as conn:
        cur = conn.execute(
            "DELETE FROM observations WHERE indicator_id = ? AND period_label = ?",
            (ind_id, period),
        )
        conn.execute("UPDATE indicators SET updated_at = ? WHERE id = ?", (db.now_iso(), ind_id))
        return jsonify({"deleted_rows": cur.rowcount})


@app.route("/api/indicators/<int:ind_id>/observation", methods=["PUT"])
def api_upsert_observation(ind_id: int):
    data = request.get_json(silent=True) or {}
    loc_id = data.get("location_id")
    period_label = db.clean_str(data.get("period_label")) or "Static"
    raw_val = data.get("value")
    source = db.clean_str(data.get("source"))
    data_status = db.clean_str(data.get("data_status")) or "actual"

    if not loc_id:
        return _json_error("location_id is required.")

    with db.db_session() as conn:
        ind = conn.execute("SELECT * FROM indicators WHERE id = ?", (ind_id,)).fetchone()
        if not ind:
            return _json_error("Indicator not found.", 404)

        cleaned = importer.clean_cell_value(raw_val)
        if cleaned["kind"] == "missing":
            conn.execute(
                "DELETE FROM observations WHERE location_id = ? AND indicator_id = ? AND period_label = ?",
                (loc_id, ind_id, period_label),
            )
            return jsonify({"deleted": True})

        if ind["data_type"] == "numeric":
            if cleaned["kind"] != "numeric":
                return _json_error("Numeric indicator requires a valid number.")
            v_num, v_txt = cleaned["num"], None
        else:
            v_num = None
            v_txt = cleaned["text"] if cleaned["text"] is not None else str(raw_val).strip()

        parsed_p = importer.parse_period_token(period_label)
        p_sort = parsed_p[1] if parsed_p else 0
        ts = db.now_iso()

        conn.execute(
            """
            INSERT INTO observations (
                location_id, indicator_id, period_label, period_sort,
                value_num, value_text, source, data_status, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(location_id, indicator_id, period_label) DO UPDATE SET
                value_num = excluded.value_num,
                value_text = excluded.value_text,
                period_sort = excluded.period_sort,
                source = CASE WHEN excluded.source != '' THEN excluded.source ELSE observations.source END,
                data_status = excluded.data_status,
                updated_at = excluded.updated_at
            """,
            (loc_id, ind_id, period_label, p_sort, v_num, v_txt, source, data_status, ts),
        )
        conn.execute("UPDATE indicators SET updated_at = ? WHERE id = ?", (ts, ind_id))
        return jsonify({"ok": True, "value": v_num if v_num is not None else v_txt})


@app.route("/api/indicators/<int:ind_id>/export", methods=["GET"])
def api_export_indicator_csv(ind_id: int):
    with db.db_session() as conn:
        row = conn.execute("SELECT * FROM indicators WHERE id = ?", (ind_id,)).fetchone()
        if not row:
            return _json_error("Indicator not found.", 404)

        buf = io.StringIO()
        writer = csv.writer(buf)
        geo = row["geo_type"]

        if row["data_type"] == "historical":
            hrows = conn.execute(
                """
                SELECT hr.*, l.name AS location_name, l.parent_state
                FROM historical_records hr
                JOIN locations l ON l.id = hr.location_id
                WHERE hr.indicator_id = ?
                ORDER BY l.name, hr.start_date
                """,
                (ind_id,),
            ).fetchall()
            attr_keys = []
            for hr in hrows:
                attrs = json.loads(hr["attributes_json"] or "{}")
                for k in attrs.keys():
                    if k not in attr_keys:
                        attr_keys.append(k)
            loc_hdr = "State" if geo == "states" else ("District" if geo == "districts" else "Constituency")
            headers = [loc_hdr] + ([ "State" ] if geo != "states" else []) + [row["name"], *attr_keys, "Start Date", "End Date", "Source"]
            writer.writerow(headers)
            for hr in hrows:
                attrs = json.loads(hr["attributes_json"] or "{}")
                r = [hr["location_name"]] + ([hr["parent_state"]] if geo != "states" else []) + [
                    hr["record_title"], *[attrs.get(k, "") for k in attr_keys], hr["start_date"], hr["end_date"], hr["source"]
                ]
                writer.writerow(r)
        else:
            obs_rows = conn.execute(
                """
                SELECT o.*, l.name AS location_name, l.parent_state, l.geo_type AS loc_geo_type
                FROM observations o
                JOIN locations l ON l.id = o.location_id
                WHERE o.indicator_id = ?
                ORDER BY CASE WHEN l.geo_type = 'national' THEN 0 ELSE 1 END, l.parent_state, l.name, o.period_sort
                """,
                (ind_id,),
            ).fetchall()
            periods_map = {o["period_label"]: o["period_sort"] for o in obs_rows}
            periods = [p[0] for p in sorted(periods_map.items(), key=lambda x: (x[1], x[0]))]
            by_loc = {}
            for o in obs_rows:
                lid = o["location_id"]
                if lid not in by_loc:
                    by_loc[lid] = {"name": o["location_name"], "state": o["parent_state"], "geo": o["loc_geo_type"], "vals": {}}
                v = o["value_num"] if o["value_num"] is not None else o["value_text"]
                if isinstance(v, float) and v.is_integer():
                    v = int(v)
                by_loc[lid]["vals"][o["period_label"]] = v

            loc_hdr = "State" if geo == "states" else ("District" if geo == "districts" else "Constituency")
            headers = [loc_hdr] + (["State"] if geo != "states" else []) + periods
            writer.writerow(headers)
            for item in by_loc.values():
                base = [item["name"]] + (["" if item["geo"] == "national" else item["state"]] if geo != "states" else [])
                writer.writerow(base + [item["vals"].get(p, "") for p in periods])

        safe_name = "".join(c if c.isalnum() or c in (" ", "-", "_") else "_" for c in row["name"]).strip()
        out_bytes = io.BytesIO(buf.getvalue().encode("utf-8-sig"))
        return send_file(
            out_bytes,
            mimetype="text/csv",
            as_attachment=True,
            download_name=f"{safe_name or 'indicator'}.csv",
        )


# ---------- Historical Records CRUD ----------
@app.route("/api/indicators/<int:ind_id>/historical", methods=["POST"])
def api_create_historical(ind_id: int):
    data = request.get_json(silent=True) or {}
    loc_id = data.get("location_id")
    title = db.clean_str(data.get("record_title"))
    start_date, _ = importer.clean_date_value(data.get("start_date", ""))
    end_date, _ = importer.clean_date_value(data.get("end_date", ""))
    attributes = data.get("attributes") or {}
    source = db.clean_str(data.get("source"))
    if not loc_id or not title:
        return _json_error("location_id and record_title are required.")
    ts = db.now_iso()
    with db.db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO historical_records (
                location_id, indicator_id, record_title, attributes_json,
                start_date, end_date, source, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (loc_id, ind_id, title, json.dumps(attributes), start_date, end_date, source, ts, ts),
        )
        conn.execute("UPDATE indicators SET updated_at = ? WHERE id = ?", (ts, ind_id))
        return jsonify({"id": cur.lastrowid}), 201


@app.route("/api/historical/<int:rec_id>", methods=["PATCH"])
def api_update_historical(rec_id: int):
    data = request.get_json(silent=True) or {}
    with db.db_session() as conn:
        row = conn.execute("SELECT * FROM historical_records WHERE id = ?", (rec_id,)).fetchone()
        if not row:
            return _json_error("Historical record not found.", 404)
        title = db.clean_str(data.get("record_title")) or row["record_title"]
        sd = importer.clean_date_value(data["start_date"])[0] if "start_date" in data else row["start_date"]
        ed = importer.clean_date_value(data["end_date"])[0] if "end_date" in data else row["end_date"]
        attrs = json.dumps(data["attributes"]) if "attributes" in data else row["attributes_json"]
        src = db.clean_str(data.get("source")) if "source" in data else row["source"]
        ts = db.now_iso()
        conn.execute(
            """
            UPDATE historical_records
            SET record_title = ?, attributes_json = ?, start_date = ?, end_date = ?, source = ?, updated_at = ?
            WHERE id = ?
            """,
            (title, attrs, sd, ed, src, ts, rec_id),
        )
        conn.execute("UPDATE indicators SET updated_at = ? WHERE id = ?", (ts, row["indicator_id"]))
        return jsonify({"ok": True})


@app.route("/api/historical/<int:rec_id>", methods=["DELETE"])
def api_delete_historical(rec_id: int):
    with db.db_session() as conn:
        conn.execute("DELETE FROM historical_records WHERE id = ?", (rec_id,))
        return jsonify({"deleted": True})


# ---------- Map Compatibility APIs (Lightweight & Fast) ----------
@app.route("/api/map/indicators")
def api_map_indicators():
    geo_type = request.args.get("geo_type", "states")
    state_filter = db.clean_str(request.args.get("state", ""))
    state_canon = db.canonical_state_key(state_filter) if (state_filter and geo_type == "assembly") else ""
    with db.db_session() as conn:
        if geo_type == "all":
            rows = conn.execute(
                """
                SELECT i.*, c.name AS category_name
                FROM indicators i
                LEFT JOIN categories c ON c.id = i.category_id
                WHERE i.data_type IN ('numeric', 'categorical')
                  AND EXISTS (
                      SELECT 1 FROM observations o
                      WHERE o.indicator_id = i.id
                        AND (o.value_num IS NOT NULL OR (o.value_text IS NOT NULL AND TRIM(o.value_text) != ''))
                  )
                ORDER BY c.sort_order, i.name
                """
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT i.*, c.name AS category_name
                FROM indicators i
                LEFT JOIN categories c ON c.id = i.category_id
                WHERE i.geo_type = ? AND i.data_type IN ('numeric', 'categorical')
                  AND EXISTS (
                      SELECT 1 FROM observations o
                      WHERE o.indicator_id = i.id
                        AND (o.value_num IS NOT NULL OR (o.value_text IS NOT NULL AND TRIM(o.value_text) != ''))
                  )
                ORDER BY c.sort_order, i.name
                """,
                (geo_type,),
            ).fetchall()
        items = [_serialize_indicator_row(conn, r, state_canon=state_canon) for r in rows]
        if state_canon:
            items = [it for it in items if it.get("periods")]
        return jsonify({"items": items})


@app.route("/api/map/series")
def api_map_series():
    ind_id = request.args.get("indicator_id", type=int)
    if not ind_id:
        return _json_error("indicator_id is required.")

    with db.db_session() as conn:
        ind = conn.execute("SELECT * FROM indicators WHERE id = ?", (ind_id,)).fetchone()
        if not ind:
            return _json_error("Indicator not found.", 404)

        obs = conn.execute(
            """
            SELECT o.location_id, o.period_label, o.period_sort, o.value_num, o.value_text,
                   o.source, o.data_status, l.geo_type AS loc_geo
            FROM observations o
            JOIN locations l ON l.id = o.location_id
            WHERE o.indicator_id = ?
            ORDER BY o.period_sort ASC, o.period_label ASC
            """,
            (ind_id,),
        ).fetchall()

        periods_map = {}
        global_min = None
        global_max = None
        cat_counts = {}
        include_latest = request.args.get("include_latest", "0") == "1" and ind["geo_type"] == "assembly"
        latest_values = {}
        latest_loc_periods = {}
        latest_sources = set()

        for o in obs:
            plabel = o["period_label"]
            if plabel not in periods_map:
                periods_map[plabel] = {
                    "label": plabel,
                    "sort": o["period_sort"],
                    "values": {},
                    "national_value": None,
                    "sources": set(),
                    "statuses": set(),
                }
            bucket = periods_map[plabel]
            v = o["value_num"] if o["value_num"] is not None else o["value_text"]
            if o["loc_geo"] == "national":
                bucket["national_value"] = v
            else:
                if ind["data_type"] == "numeric" and o["value_num"] is None:
                    continue
                if v is None or str(v).strip() == "":
                    continue
                bucket["values"][o["location_id"]] = v
                if include_latest:
                    latest_values[o["location_id"]] = v
                    latest_loc_periods[o["location_id"]] = plabel
                    if o["source"]:
                        latest_sources.add(o["source"])
                if o["value_num"] is not None:
                    fval = float(o["value_num"])
                    global_min = fval if global_min is None or fval < global_min else global_min
                    global_max = fval if global_max is None or fval > global_max else global_max
                elif o["value_text"] is not None and str(o["value_text"]).strip() != "":
                    lbl = str(o["value_text"]).strip()
                    cat_counts[lbl] = cat_counts.get(lbl, 0) + 1
            if o["source"]:
                bucket["sources"].add(o["source"])
            if o["data_status"]:
                bucket["statuses"].add(o["data_status"])

        periods = []
        for p in sorted(periods_map.values(), key=lambda x: (x["sort"], x["label"])):
            periods.append({
                "label": p["label"],
                "sort": p["sort"],
                "values": p["values"],
                "national_value": p["national_value"],
                "source": ", ".join(sorted(p["sources"])) or ind["default_source"],
                "statuses": sorted(p["statuses"]),
                "matched_count": len(p["values"]),
            })
        if include_latest and latest_values:
            periods.append({
                "label": "Latest",
                "sort": 99999999,
                "values": latest_values,
                "loc_periods": latest_loc_periods,
                "national_value": None,
                "source": ", ".join(sorted(latest_sources)) or ind["default_source"],
                "statuses": [],
                "matched_count": len(latest_values),
                "is_latest_composite": True,
            })

        all_categories = [k for k, _ in sorted(cat_counts.items(), key=lambda x: (-x[1], x[0]))]
        return jsonify({
            "indicator_id": ind_id,
            "data_type": ind["data_type"],
            "unit": ind["unit"],
            "periods": periods,
            "global_min": global_min,
            "global_max": global_max,
            "all_categories": all_categories,
        })


@app.route("/api/map/values")
def api_map_values():
    ind_id = request.args.get("indicator_id", type=int)
    period = request.args.get("period", "")
    if not ind_id:
        return _json_error("indicator_id is required.")

    with db.db_session() as conn:
        ind = conn.execute("SELECT * FROM indicators WHERE id = ?", (ind_id,)).fetchone()
        if not ind:
            return _json_error("Indicator not found.", 404)

        if not period:
            latest = conn.execute(
                """
                SELECT period_label FROM observations
                WHERE indicator_id = ?
                ORDER BY period_sort DESC, period_label DESC LIMIT 1
                """,
                (ind_id,),
            ).fetchone()
            period = latest["period_label"] if latest else "Static"

        if period == "Latest" and ind["geo_type"] == "assembly":
            obs = conn.execute(
                """
                SELECT o.location_id, o.value_num, o.value_text, o.source, o.period_label, l.geo_type AS loc_geo
                FROM observations o
                JOIN locations l ON l.id = o.location_id
                WHERE o.indicator_id = ?
                ORDER BY o.period_sort ASC, o.period_label ASC
                """,
                (ind_id,),
            ).fetchall()
            values = {}
            loc_periods = {}
            sources = set()
            for o in obs:
                v = o["value_num"] if o["value_num"] is not None else o["value_text"]
                if o["loc_geo"] == "national":
                    continue
                if ind["data_type"] == "numeric" and o["value_num"] is None:
                    continue
                if v is None or str(v).strip() == "":
                    continue
                values[o["location_id"]] = v
                loc_periods[o["location_id"]] = o["period_label"]
                if o["source"]:
                    sources.add(o["source"])
            return jsonify({
                "indicator_id": ind_id,
                "period": "Latest",
                "values": values,
                "loc_periods": loc_periods,
                "national_value": None,
                "source": ", ".join(sorted(sources)) or ind["default_source"],
                "matched_count": len(values),
            })

        obs = conn.execute(
            """
            SELECT o.location_id, o.value_num, o.value_text, o.source, l.geo_type AS loc_geo
            FROM observations o
            JOIN locations l ON l.id = o.location_id
            WHERE o.indicator_id = ? AND o.period_label = ?
            """,
            (ind_id, period),
        ).fetchall()

        values = {}
        national_value = None
        sources = set()
        for o in obs:
            v = o["value_num"] if o["value_num"] is not None else o["value_text"]
            if o["loc_geo"] == "national":
                national_value = v
            else:
                if ind["data_type"] == "numeric" and o["value_num"] is None:
                    continue
                if v is None or str(v).strip() == "":
                    continue
                values[o["location_id"]] = v
            if o["source"]:
                sources.add(o["source"])

        return jsonify({
            "indicator_id": ind_id,
            "period": period,
            "values": values,
            "national_value": national_value,
            "source": ", ".join(sorted(sources)) or ind["default_source"],
            "matched_count": len(values),
        })


@app.route("/api/map/constituency_hover_bundle")
def api_map_constituency_hover_bundle():
    """Pre-aggregated compact election records per constituency (Lok Sabha or Assembly) & period."""
    req_geo = db.clean_str(request.args.get("geo_type", "constituencies"))
    if req_geo not in ("constituencies", "assembly"):
        req_geo = "constituencies"
    delim = db.clean_str(request.args.get("delimitation", "modern"))
    state_filter = db.clean_str(request.args.get("state", ""))
    state_canon = db.canonical_state_key(state_filter) if state_filter else ""

    if req_geo == "assembly":
        delim_clause = "1=1"
    else:
        delim_clause = "l.short_code = 'pre2008'" if delim == "pre2008" else "l.short_code != 'pre2008'"

    with db.db_session() as conn:
        loc_rows = conn.execute(
            f"SELECT id, official_code, parent_state FROM locations l WHERE l.geo_type = ? AND {delim_clause}",
            (req_geo,),
        ).fetchall()
        if req_geo == "assembly" and state_canon:
            loc_rows = [r for r in loc_rows if db.canonical_state_key(r["parent_state"]) == state_canon]
        if not loc_rows:
            return jsonify({"geo_type": req_geo, "delimitation": delim, "state": state_filter, "periods": [], "by_location": {}})

        loc_ids = {r["id"] for r in loc_rows}
        obs_rows = conn.execute(
            f"""
            SELECT o.location_id, o.period_label, o.period_sort,
                   i.name AS ind_name, i.slug AS ind_slug, i.data_type, i.unit,
                   o.value_num, o.value_text
            FROM observations o
            JOIN locations l ON l.id = o.location_id
            JOIN indicators i ON i.id = o.indicator_id
            WHERE i.geo_type = ? AND l.geo_type = ? AND {delim_clause}
              AND (
                (i.data_type = 'numeric' AND o.value_num IS NOT NULL)
                OR (i.data_type != 'numeric' AND (o.value_num IS NOT NULL OR TRIM(COALESCE(o.value_text, '')) != ''))
              )
            ORDER BY o.period_sort ASC, o.period_label ASC
            """,
            (req_geo, req_geo),
        ).fetchall()

        sc_rows = conn.execute(
            f"""
            SELECT sc.location_id, sc.period_label, sc.period_sort, sc.rank_pos,
                   sc.candidate_name, sc.party_name, sc.party_code, sc.votes,
                   sc.vote_share_pct, sc.total_valid_votes, sc.turnout_pct
            FROM seat_candidates sc
            JOIN locations l ON l.id = sc.location_id
            WHERE l.geo_type = ? AND {delim_clause}
            ORDER BY sc.period_sort ASC, sc.period_label ASC,
                     CASE WHEN sc.rank_pos > 0 THEN sc.rank_pos ELSE 999999 END ASC,
                     COALESCE(sc.votes, -1) DESC
            """,
            (req_geo,),
        ).fetchall()

        periods_meta = {}
        by_loc = {lid: {"ctype": "", "records": {}} for lid in loc_ids}

        for r in obs_rows:
            lid = r["location_id"]
            if lid not in by_loc:
                continue
            plab = db.clean_str(r["period_label"])
            if not plab or plab == "Static":
                # Check static constituency type
                nm_st = re.sub(r"[^a-z0-9]+", " ", (r["ind_name"] or "").lower()).strip()
                if nm_st in ("constituency type", "seat type", "reservation") and r["value_text"]:
                    by_loc[lid]["ctype"] = db.clean_str(r["value_text"])
                continue

            psort = int(r["period_sort"] or 0)
            periods_meta.setdefault(plab, {
                "label": plab, "sort": psort, "winners": set(),
                "cand_seats": set(), "cand_votes_total": 0.0, "party_votes": {}
            })
            rec = by_loc[lid]["records"].setdefault(plab, {})

            nm = re.sub(r"[^a-z0-9]+", " ", (r["ind_name"] or "").lower()).strip()
            slug = (r["ind_slug"] or "").lower()
            is_pct = (r["unit"] or "").strip() == "%" or "pct" in slug or "%" in (r["ind_name"] or "") or "percent" in nm
            val_num = r["value_num"]
            val_txt = db.clean_str(r["value_text"] if r["value_text"] is not None else (int(val_num) if val_num is not None and float(val_num).is_integer() else val_num))

            if nm in ("constituency type", "seat type", "reservation") and val_txt:
                rec["ctype"] = val_txt
                by_loc[lid]["ctype"] = by_loc[lid]["ctype"] or val_txt
            elif nm in ("winner name", "winning candidate", "winner") or ("winner" in nm and "candidate" in nm):
                if val_txt:
                    rec["w_name"] = val_txt
            elif "runner" not in nm and "party" in nm and ("abbr" in nm or "code" in nm):
                if val_txt:
                    rec["w_party"] = val_txt
                    periods_meta[plab]["winners"].add(lid)
            elif "runner" not in nm and nm in ("winner party name", "winner party", "winning party", "ruling party", "party"):
                if val_txt:
                    rec["w_party_name"] = val_txt
                    if "w_party" not in rec:
                        rec["w_party"] = val_txt
                    periods_meta[plab]["winners"].add(lid)
            elif nm in ("runner up name", "runner up candidate"):
                if val_txt:
                    rec["r_name"] = val_txt
            elif "runner" in nm and "party" in nm and ("abbr" in nm or "code" in nm):
                if val_txt:
                    rec["r_party"] = val_txt
            elif "runner" in nm and "party" in nm and "symbol" not in nm:
                if val_txt:
                    rec["r_party_name"] = val_txt
                    if "r_party" not in rec:
                        rec["r_party"] = val_txt
            elif "runner" not in nm and ("winner vote" in nm or "winning vote" in nm or nm in ("candidate votes", "votes secured")) and val_num is not None and not is_pct:
                rec["w_votes"] = float(val_num)
            elif "runner" in nm and "vote" in nm and val_num is not None and not is_pct:
                rec["r_votes"] = float(val_num)
            elif "margin" in nm and not is_pct and val_num is not None:
                rec["margin"] = float(val_num)
            elif "margin" in nm and is_pct and val_num is not None:
                rec["margin_pct"] = float(val_num)
            elif ("turnout" in nm or "poll pct" in nm or "polling pct" in nm) and val_num is not None:
                rec["turnout_pct"] = float(val_num)
            elif ("elector" in nm or "registered voter" in nm) and val_num is not None:
                rec["electors"] = float(val_num)
            elif nm in ("total valid votes", "valid votes") and val_num is not None:
                rec["valid_votes"] = float(val_num)
            elif nm in ("total voters", "total votes polled", "votes polled") and val_num is not None:
                rec["total_voters"] = float(val_num)
            elif ("candidate vote share" in nm or "winner vote share" in nm) and val_num is not None:
                rec["w_share"] = float(val_num)
            elif "nota" in nm and val_num is not None:
                if is_pct:
                    rec["nota_pct"] = float(val_num)
                else:
                    rec["nota_votes"] = float(val_num)
            elif ("number of candidate" in nm or "candidates contested" in nm or nm == "candidates") and val_num is not None:
                rec["cand_count"] = int(round(val_num))

        # Enrich from seat_candidates (candidate count, NOTA, winner/runner-up fallback, uncontested check)
        sc_grouped = {}
        for sr in sc_rows:
            sc_grouped.setdefault((sr["location_id"], db.clean_str(sr["period_label"])), []).append(sr)

        for (lid, plab), srows in sc_grouped.items():
            if lid not in by_loc or not plab or plab == "Static":
                continue
            psort = int(srows[0]["period_sort"] or 0)
            pm = periods_meta.setdefault(plab, {
                "label": plab, "sort": psort, "winners": set(),
                "cand_seats": set(), "cand_votes_total": 0.0, "party_votes": {}
            })
            rec = by_loc[lid]["records"].setdefault(plab, {})
            non_nota = [x for x in srows if (x["candidate_name"] or "").strip().upper() != "NOTA" and (x["party_code"] or "").strip().upper() != "NOTA" and (x["party_name"] or "").strip().upper() != "NOTA"]
            seat_has_cand_votes = False
            for sr in srows:
                sv = sr["votes"]
                if sv is not None and float(sv) >= 0:
                    seat_has_cand_votes = True
                    pm["cand_votes_total"] += float(sv)
                    cname_u = (sr["candidate_name"] or "").strip().upper()
                    pcode_u = db.clean_str(sr["party_code"] or sr["party_name"]).upper()
                    if cname_u != "NOTA" and pcode_u != "NOTA":
                        pkey = db.clean_str(sr["party_code"] or sr["party_name"]) or "IND"
                        pm["party_votes"][pkey] = pm["party_votes"].get(pkey, 0.0) + float(sv)
            if seat_has_cand_votes:
                pm["cand_seats"].add(lid)
            if "cand_count" not in rec and non_nota:
                rec["cand_count"] = len(non_nota)
            nota_row = next((x for x in srows if (x["candidate_name"] or "").strip().upper() == "NOTA" or (x["party_code"] or "").strip().upper() == "NOTA"), None)
            if nota_row:
                if "nota_votes" not in rec and nota_row["votes"] is not None:
                    rec["nota_votes"] = float(nota_row["votes"])
                if "nota_pct" not in rec and nota_row["vote_share_pct"] is not None:
                    rec["nota_pct"] = float(nota_row["vote_share_pct"])
            if len(non_nota) == 1 and "r_name" not in rec and "margin" not in rec:
                rec["uncontested"] = True
            if non_nota:
                top = non_nota[0]
                if "w_name" not in rec and top["candidate_name"]:
                    rec["w_name"] = top["candidate_name"]
                if "w_party" not in rec and (top["party_code"] or top["party_name"]):
                    rec["w_party"] = top["party_code"] or top["party_name"]
                    periods_meta[plab]["winners"].add(lid)
                if "w_party_name" not in rec and top["party_name"]:
                    rec["w_party_name"] = top["party_name"]
                if "w_votes" not in rec and top["votes"] is not None:
                    rec["w_votes"] = float(top["votes"])
                if "w_share" not in rec and top["vote_share_pct"] is not None:
                    rec["w_share"] = float(top["vote_share_pct"])
                if "valid_votes" not in rec and top["total_valid_votes"] is not None:
                    rec["valid_votes"] = float(top["total_valid_votes"])
                if "turnout_pct" not in rec and top["turnout_pct"] is not None:
                    rec["turnout_pct"] = float(top["turnout_pct"])
            if len(non_nota) >= 2:
                sec = non_nota[1]
                if "r_name" not in rec and sec["candidate_name"]:
                    rec["r_name"] = sec["candidate_name"]
                if "r_party" not in rec and (sec["party_code"] or sec["party_name"]):
                    rec["r_party"] = sec["party_code"] or sec["party_name"]
                if "r_party_name" not in rec and sec["party_name"]:
                    rec["r_party_name"] = sec["party_name"]
                if "r_votes" not in rec and sec["votes"] is not None:
                    rec["r_votes"] = float(sec["votes"])
                if "margin" not in rec and non_nota[0]["votes"] is not None and sec["votes"] is not None:
                    rec["margin"] = float(non_nota[0]["votes"] - sec["votes"])

        # Compute derived vote shares and weighted national aggregates per period
        periods_out = []
        for plab, pm in sorted(periods_meta.items(), key=lambda kv: (kv[1]["sort"], kv[0])):
            sum_voters = 0.0
            sum_elec_for_voters = 0.0
            sum_valid = 0.0
            sum_elec_for_valid = 0.0
            cands_sum = 0
            cands_cnt = 0

            for loc_obj in by_loc.values():
                rec = loc_obj["records"].get(plab)
                if not rec:
                    continue
                if "w_share" not in rec and rec.get("w_votes") is not None and rec.get("valid_votes") and rec["valid_votes"] > 0:
                    rec["w_share"] = round((rec["w_votes"] / rec["valid_votes"]) * 100.0, 2)
                if "margin" not in rec and rec.get("w_votes") is not None and rec.get("r_votes") is not None:
                    rec["margin"] = float(rec["w_votes"] - rec["r_votes"])
                if "margin_pct" not in rec and rec.get("margin") is not None and rec.get("valid_votes") and rec["valid_votes"] > 0:
                    rec["margin_pct"] = round((rec["margin"] / rec["valid_votes"]) * 100.0, 2)
                if not rec.get("uncontested") and (rec.get("w_name") or rec.get("w_party")) and rec.get("margin") is None and rec.get("margin_pct") is None and rec.get("r_name") is None and rec.get("r_party") is None and not (rec.get("turnout_pct") and rec.get("turnout_pct") > 0):
                    rec["uncontested"] = True

                elec = rec.get("electors")
                if (not elec or elec <= 0) and not rec.get("uncontested") and rec.get("turnout_pct") and rec["turnout_pct"] > 0:
                    basis = rec.get("total_voters") if (rec.get("total_voters") and rec["total_voters"] > 0) else rec.get("valid_votes")
                    if basis and basis > 0:
                        elec = basis / (rec["turnout_pct"] / 100.0)
                if not rec.get("uncontested") and elec and elec > 0:
                    if rec.get("total_voters") is not None and rec["total_voters"] > 0:
                        sum_voters += rec["total_voters"]
                        sum_elec_for_voters += elec
                    elif rec.get("turnout_pct") is not None and rec["turnout_pct"] > 0:
                        sum_voters += (rec["turnout_pct"] / 100.0) * elec
                        sum_elec_for_voters += elec
                    if rec.get("valid_votes") is not None and rec["valid_votes"] > 0:
                        sum_valid += rec["valid_votes"]
                        sum_elec_for_valid += elec
                if rec.get("cand_count") is not None:
                    cands_sum += rec["cand_count"]
                    cands_cnt += 1

            w_turnout = None
            if sum_elec_for_voters > 0:
                w_turnout = round((sum_voters / sum_elec_for_voters) * 100.0, 2)
            elif sum_elec_for_valid > 0:
                w_turnout = round((sum_valid / sum_elec_for_valid) * 100.0, 2)

            winner_cnt = len(pm["winners"])
            cand_seats_cnt = len(pm["cand_seats"])
            has_cand_votes = cand_seats_cnt > 0 and pm["cand_votes_total"] > 0 and cand_seats_cnt >= max(1, int(winner_cnt * 0.9))

            periods_out.append({
                "label": plab,
                "sort": pm["sort"],
                "winner_count": winner_cnt,
                "total_constituencies": len(loc_rows),
                "weighted_turnout": w_turnout,
                "avg_candidates": round(cands_sum / cands_cnt, 1) if cands_cnt else None,
                "candidate_seat_count": cand_seats_cnt,
                "has_candidate_votes": has_cand_votes,
                "total_candidate_votes": round(pm["cand_votes_total"]) if has_cand_votes else None,
                "party_votes": {k: round(v) for k, v in pm["party_votes"].items()} if has_cand_votes else None,
                "has_alliances": False,
            })

        # All-India Assembly composite 'Latest' period (latest available election per constituency)
        if req_geo == "assembly" and not state_canon and periods_out:
            p_sort_lookup = {p["label"]: int(p["sort"] or 0) for p in periods_out}
            latest_winners = set()
            latest_cand_votes_total = 0.0
            latest_party_votes = {}
            latest_cand_seats = set()
            l_sum_voters = 0.0
            l_sum_elec_for_voters = 0.0
            l_sum_valid = 0.0
            l_sum_elec_for_valid = 0.0
            l_cands_sum = 0
            l_cands_cnt = 0
            reporting_states = set()
            loc_state_map = {r["id"]: db.clean_str(r["parent_state"]) for r in loc_rows}

            # Recompute per-seat latest candidate votes lookup
            latest_sc_by_loc = {}
            for (lid, plab), srows in sc_grouped.items():
                if lid not in by_loc or not plab or plab == "Static":
                    continue
                psort = int(srows[0]["period_sort"] or 0)
                prev_entry = latest_sc_by_loc.get(lid)
                if not prev_entry or (psort, plab) > (prev_entry[0], prev_entry[1]):
                    latest_sc_by_loc[lid] = (psort, plab, srows)

            for lid, loc_obj in by_loc.items():
                recs = loc_obj.get("records") or {}
                if not recs:
                    continue
                best_plab = max(recs.keys(), key=lambda k: (p_sort_lookup.get(k, 0), k))
                best_rec = dict(recs[best_plab])
                best_rec["actual_period"] = best_plab
                recs["Latest"] = best_rec
                loc_obj["latest_period"] = best_plab
                if best_rec.get("w_party") or best_rec.get("w_party_name"):
                    latest_winners.add(lid)
                    if loc_state_map.get(lid):
                        reporting_states.add(loc_state_map[lid])
                elec = best_rec.get("electors")
                if (not elec or elec <= 0) and not best_rec.get("uncontested") and best_rec.get("turnout_pct") and best_rec["turnout_pct"] > 0:
                    basis = best_rec.get("total_voters") if (best_rec.get("total_voters") and best_rec["total_voters"] > 0) else best_rec.get("valid_votes")
                    if basis and basis > 0:
                        elec = basis / (best_rec["turnout_pct"] / 100.0)
                if not best_rec.get("uncontested") and elec and elec > 0:
                    if best_rec.get("total_voters") is not None and best_rec["total_voters"] > 0:
                        l_sum_voters += best_rec["total_voters"]
                        l_sum_elec_for_voters += elec
                    elif best_rec.get("turnout_pct") is not None and best_rec["turnout_pct"] > 0:
                        l_sum_voters += (best_rec["turnout_pct"] / 100.0) * elec
                        l_sum_elec_for_voters += elec
                    if best_rec.get("valid_votes") is not None and best_rec["valid_votes"] > 0:
                        l_sum_valid += best_rec["valid_votes"]
                        l_sum_elec_for_valid += elec
                if best_rec.get("cand_count") is not None:
                    l_cands_sum += best_rec["cand_count"]
                    l_cands_cnt += 1

                sc_entry = latest_sc_by_loc.get(lid)
                if sc_entry and sc_entry[1] == best_plab:
                    seat_has_v = False
                    for sr in sc_entry[2]:
                        sv = sr["votes"]
                        if sv is not None and float(sv) >= 0:
                            seat_has_v = True
                            latest_cand_votes_total += float(sv)
                            cname_u = (sr["candidate_name"] or "").strip().upper()
                            pcode_u = db.clean_str(sr["party_code"] or sr["party_name"]).upper()
                            if cname_u != "NOTA" and pcode_u != "NOTA":
                                pkey = db.clean_str(sr["party_code"] or sr["party_name"]) or "IND"
                                latest_party_votes[pkey] = latest_party_votes.get(pkey, 0.0) + float(sv)
                    if seat_has_v:
                        latest_cand_seats.add(lid)

            l_turnout = None
            if l_sum_elec_for_voters > 0:
                l_turnout = round((l_sum_voters / l_sum_elec_for_voters) * 100.0, 2)
            elif l_sum_elec_for_valid > 0:
                l_turnout = round((l_sum_valid / l_sum_elec_for_valid) * 100.0, 2)
            l_win_cnt = len(latest_winners)
            l_cand_cnt = len(latest_cand_seats)
            l_has_votes = l_cand_cnt > 0 and latest_cand_votes_total > 0 and l_cand_cnt >= max(1, int(l_win_cnt * 0.9))

            periods_out.append({
                "label": "Latest",
                "sort": 99999999,
                "winner_count": l_win_cnt,
                "reporting_states": sorted(reporting_states),
                "total_constituencies": len(loc_rows),
                "weighted_turnout": l_turnout,
                "avg_candidates": round(l_cands_sum / l_cands_cnt, 1) if l_cands_cnt else None,
                "candidate_seat_count": l_cand_cnt,
                "has_candidate_votes": l_has_votes,
                "total_candidate_votes": round(latest_cand_votes_total) if l_has_votes else None,
                "party_votes": {k: round(v) for k, v in latest_party_votes.items()} if l_has_votes else None,
                "has_alliances": False,
                "is_latest_composite": True,
            })

        return jsonify({
            "delimitation": delim,
            "periods": periods_out,
            "by_location": {k: v for k, v in by_loc.items() if v["records"] or v["ctype"]},
        })


@app.route("/api/map/historical_context")
def api_map_historical_context():
    geo_type = request.args.get("geo_type", "states")
    with db.db_session() as conn:
        rows = conn.execute(
            """
            SELECT hr.location_id, hr.indicator_id, hr.record_title, hr.attributes_json,
                   hr.start_date, hr.end_date, hr.source,
                   i.name AS indicator_name, i.slug AS indicator_slug
            FROM historical_records hr
            JOIN indicators i ON i.id = hr.indicator_id
            WHERE i.geo_type = ?
            ORDER BY hr.location_id, i.name, CASE WHEN hr.end_date = '' THEN 0 ELSE 1 END, hr.start_date DESC
            """,
            (geo_type,),
        ).fetchall()
        by_loc = {}
        for hr in rows:
            lid = hr["location_id"]
            by_loc.setdefault(lid, []).append({
                "indicator_id": hr["indicator_id"],
                "indicator_name": hr["indicator_name"],
                "indicator_slug": hr["indicator_slug"],
                "record_title": hr["record_title"],
                "attributes": json.loads(hr["attributes_json"] or "{}"),
                "start_date": hr["start_date"],
                "end_date": hr["end_date"],
                "source": hr["source"],
            })
        return jsonify({"geo_type": geo_type, "by_location": by_loc})


@app.route("/api/map/location/<path:location_id>")
def api_map_location_details(location_id: str):
    with db.db_session() as conn:
        loc = conn.execute("SELECT * FROM locations WHERE id = ?", (location_id,)).fetchone()
        if not loc:
            return jsonify({"location": None, "location_id": location_id, "observations": [], "descriptive": [], "historical": []})

        loc_geo = loc["geo_type"]
        parent_state = loc["parent_state"] or ""
        req_period = db.clean_str(request.args.get("period", ""))
        if req_period == "Latest":
            req_period = ""

        obs_rows = conn.execute(
            """
            SELECT i.id AS indicator_id, i.name, i.slug, i.subcategory, i.data_type, i.unit,
                   i.default_source, i.ranking_preference, c.name AS category_name,
                   o.period_label, o.period_sort, o.value_num, o.value_text, o.source, o.data_status
            FROM indicators i
            LEFT JOIN categories c ON c.id = i.category_id
            JOIN observations o ON o.indicator_id = i.id AND o.location_id = ?
            WHERE i.geo_type = ?
              AND (
                (i.data_type = 'numeric' AND o.value_num IS NOT NULL)
                OR (i.data_type != 'numeric' AND (o.value_num IS NOT NULL OR TRIM(COALESCE(o.value_text, '')) != ''))
              )
            ORDER BY i.data_type, c.sort_order, i.name, o.period_sort DESC, o.period_label DESC
            """,
            (location_id, loc_geo),
        ).fetchall()

        grouped_rows = {}
        for r in obs_rows:
            grouped_rows.setdefault(r["indicator_id"], []).append(r)

        by_ind = {}
        profile_by_ind = {}
        for iid, rows_for_ind in grouped_rows.items():
            # rows_for_ind is ordered newest -> oldest
            prof_idx = 0
            if req_period and req_period != "Static":
                exact_idx = next((idx for idx, rr in enumerate(rows_for_ind) if rr["period_label"] == req_period), -1)
                if exact_idx >= 0:
                    prof_idx = exact_idx

            def _build_obs_entry(chosen_i: int) -> dict:
                rr = rows_for_ind[chosen_i]
                v = rr["value_num"] if rr["value_num"] is not None else rr["value_text"]
                p_row = rows_for_ind[chosen_i + 1] if (chosen_i + 1) < len(rows_for_ind) else None
                f_row = rows_for_ind[-1]
                p_val = (p_row["value_num"] if p_row["value_num"] is not None else p_row["value_text"]) if p_row else None
                f_val = f_row["value_num"] if f_row["value_num"] is not None else f_row["value_text"]
                return {
                    "indicator_id": iid,
                    "name": rr["name"],
                    "slug": rr["slug"],
                    "category": rr["category_name"] or "Other",
                    "subcategory": rr["subcategory"] or "",
                    "data_type": rr["data_type"],
                    "unit": rr["unit"] or "",
                    "ranking_preference": rr["ranking_preference"] or "higher_better",
                    "period": rr["period_label"],
                    "period_sort": rr["period_sort"],
                    "value": v,
                    "source": rr["source"] or rr["default_source"] or "",
                    "data_status": rr["data_status"] or "actual",
                    "history_count": len(rows_for_ind),
                    "prev_period": p_row["period_label"] if p_row else None,
                    "prev_value": p_val,
                    "first_period": f_row["period_label"],
                    "first_value": f_val,
                    "rank": None,
                    "rank_total": 0,
                    "parent_rank": None,
                    "parent_total": 0,
                }

            prof_entry = _build_obs_entry(prof_idx)
            profile_by_ind[iid] = prof_entry

            if req_period and req_period != "Static":
                exact_idx = next((idx for idx, rr in enumerate(rows_for_ind) if rr["period_label"] == req_period), -1)
                if exact_idx >= 0:
                    by_ind[iid] = dict(prof_entry)
                elif all(rr["period_label"] == "Static" for rr in rows_for_ind):
                    by_ind[iid] = dict(prof_entry)
            else:
                by_ind[iid] = dict(prof_entry)

        # Batch rank calculation for all numeric observations across both by_ind and profile_by_ind
        rank_targets = []
        seen_pairs = set()
        for item in list(by_ind.values()) + list(profile_by_ind.values()):
            if item["data_type"] == "numeric":
                pair = (item["indicator_id"], item["period"])
                if pair not in seen_pairs:
                    seen_pairs.add(pair)
                    rank_targets.append(pair)

        if rank_targets:
            pair_clauses = " OR ".join(["(o.indicator_id = ? AND o.period_label = ?)"] * len(rank_targets))
            pair_params = []
            for iid, plab in rank_targets:
                pair_params.extend([iid, plab])

            delim_clause = " AND l.short_code = ?" if loc_geo == "constituencies" else ""
            q_params = [loc_geo] + ([loc["short_code"] or ""] if loc_geo == "constituencies" else []) + pair_params
            peer_rows = conn.execute(
                f"""
                SELECT o.indicator_id, o.period_label, o.location_id, o.value_num, l.parent_state
                FROM observations o
                JOIN locations l ON l.id = o.location_id
                WHERE l.geo_type = ?{delim_clause} AND o.value_num IS NOT NULL AND ({pair_clauses})
                """,
                q_params,
            ).fetchall()

            peers_by_key = {}
            for pr in peer_rows:
                peers_by_key.setdefault((pr["indicator_id"], pr["period_label"]), []).append(pr)

            for item in list(by_ind.values()) + list(profile_by_ind.values()):
                if item["data_type"] != "numeric":
                    continue
                peers = peers_by_key.get((item["indicator_id"], item["period"]), [])
                if not peers:
                    continue
                lower_better = item["ranking_preference"] == "lower_better"
                sorted_peers = sorted(peers, key=lambda x: x["value_num"], reverse=not lower_better)
                cur_rank = 0
                prev_v = None
                for idx, pr in enumerate(sorted_peers):
                    if idx == 0 or pr["value_num"] != prev_v:
                        cur_rank = idx + 1
                        prev_v = pr["value_num"]
                    if pr["location_id"] == location_id:
                        item["rank"] = cur_rank
                        item["rank_total"] = len(sorted_peers)
                        break

                if loc_geo in ("districts", "assembly") and parent_state:
                    st_peers = [pr for pr in sorted_peers if (pr["parent_state"] or "").lower() == parent_state.lower()]
                    cur_r2 = 0
                    prev_v2 = None
                    for idx, pr in enumerate(st_peers):
                        if idx == 0 or pr["value_num"] != prev_v2:
                            cur_r2 = idx + 1
                            prev_v2 = pr["value_num"]
                        if pr["location_id"] == location_id:
                            item["parent_rank"] = cur_r2
                            item["parent_total"] = len(st_peers)
                            break

        obs_list = [v for v in by_ind.values() if v["data_type"] in ("numeric", "categorical")]
        desc_list = [v for v in by_ind.values() if v["data_type"] == "descriptive"]
        profile_obs_list = list(profile_by_ind.values())

        hrows = conn.execute(
            """
            SELECT hr.*, i.name AS indicator_name, i.slug AS indicator_slug
            FROM historical_records hr
            JOIN indicators i ON i.id = hr.indicator_id
            WHERE hr.location_id = ?
            ORDER BY i.name, CASE WHEN hr.end_date = '' THEN 0 ELSE 1 END, hr.start_date DESC
            """,
            (location_id,),
        ).fetchall()
        hist_list = []
        for hr in hrows:
            hist_list.append({
                "id": hr["id"],
                "indicator_id": hr["indicator_id"],
                "indicator_name": hr["indicator_name"],
                "indicator_slug": hr["indicator_slug"],
                "record_title": hr["record_title"],
                "attributes": json.loads(hr["attributes_json"] or "{}"),
                "start_date": hr["start_date"],
                "end_date": hr["end_date"],
                "source": hr["source"],
            })

        seat_candidates = []
        seat_timeline = []
        if loc_geo in ("constituencies", "assembly"):
            eff_sc_period = req_period
            if not eff_sc_period:
                latest_sc = conn.execute(
                    """
                    SELECT period_label FROM seat_candidates
                    WHERE location_id = ?
                    ORDER BY period_sort DESC, period_label DESC LIMIT 1
                    """,
                    (location_id,),
                ).fetchone()
                eff_sc_period = latest_sc["period_label"] if latest_sc else ""
            if eff_sc_period:
                sc_rows = conn.execute(
                    """
                    SELECT rank_pos, candidate_name, party_name, party_code, party_symbol,
                           gender, social_category, age, votes, vote_share_pct,
                           total_valid_votes, turnout_pct, period_label, source
                    FROM seat_candidates
                    WHERE location_id = ? AND period_label = ?
                    ORDER BY CASE WHEN rank_pos > 0 THEN rank_pos ELSE 999999 END ASC, COALESCE(votes, -1) DESC
                    """,
                    (location_id, eff_sc_period),
                ).fetchall()
                seat_candidates = [dict(sr) for sr in sc_rows]

            # Build chronological multi-year seat timeline across past and future elections (bridging pre-2008 <-> post-2008 sibling seats)
            tl_obs_rows = [r for rows_for_ind in grouped_rows.values() for r in rows_for_ind]
            sibling_loc_ids = [location_id]
            loc_short = loc["short_code"] or ""
            other_alias_geo = "constituencies_pre2008" if loc_short != "pre2008" else "constituencies"
            pc_norm_cur = db.norm_text(loc["name"])
            st_canon_cur = db.canonical_state_key(parent_state)
            comp_key = f"{pc_norm_cur}|{st_canon_cur}" if st_canon_cur else pc_norm_cur
            sib_row = None
            if loc_geo == "constituencies":
                sib_row = conn.execute(
                    "SELECT location_id FROM location_aliases WHERE geo_type = ? AND alias_norm = ?",
                    (other_alias_geo, comp_key),
                ).fetchone()
                if not sib_row and pc_norm_cur:
                    sib_row = conn.execute(
                        "SELECT location_id FROM location_aliases WHERE geo_type = ? AND alias_norm = ?",
                        (other_alias_geo, pc_norm_cur),
                    ).fetchone()
            if sib_row and sib_row["location_id"] != location_id:
                sib_id = sib_row["location_id"]
                sibling_loc_ids.append(sib_id)
                sib_obs = conn.execute(
                    """
                    SELECT i.id AS indicator_id, i.name, i.slug, i.subcategory, i.data_type, i.unit,
                           i.default_source, i.ranking_preference, c.name AS category_name,
                           o.period_label, o.period_sort, o.value_num, o.value_text, o.source, o.data_status
                    FROM indicators i
                    LEFT JOIN categories c ON c.id = i.category_id
                    JOIN observations o ON o.indicator_id = i.id AND o.location_id = ?
                    WHERE i.geo_type = 'constituencies'
                      AND o.period_label != 'Static'
                      AND ((i.data_type = 'numeric' AND o.value_num IS NOT NULL)
                           OR (i.data_type != 'numeric' AND (o.value_num IS NOT NULL OR TRIM(COALESCE(o.value_text, '')) != '')))
                    ORDER BY o.period_sort DESC, o.period_label DESC
                    """,
                    (sib_id,),
                ).fetchall()
                tl_obs_rows.extend(sib_obs)

            tl_by_period = {}
            for r in tl_obs_rows:
                plab = db.clean_str(r["period_label"])
                if not plab or plab == "Static":
                    continue
                rec = tl_by_period.setdefault(
                    plab,
                    {
                        "period": plab,
                        "period_sort": float(r["period_sort"] or 0),
                        "winner_name": "",
                        "party_name": "",
                        "party_code": "",
                        "margin": None,
                        "margin_pct": None,
                        "turnout_pct": None,
                    },
                )
                if (r["period_sort"] or 0) and not rec["period_sort"]:
                    rec["period_sort"] = float(r["period_sort"])
                nm = re.sub(r"[^a-z0-9]+", " ", (r["name"] or "").lower()).strip()
                slug = (r["slug"] or "").lower()
                is_pct = (
                    (r["unit"] or "").strip() == "%"
                    or "pct" in slug
                    or "%" in (r["name"] or "")
                    or "percent" in nm
                )
                val_txt = db.clean_str(r["value_text"] if r["value_text"] is not None else r["value_num"])
                val_num = r["value_num"]
                if nm in ("winner name", "winning candidate", "winner") or ("winner" in nm and "candidate" in nm):
                    if val_txt and not rec["winner_name"]:
                        rec["winner_name"] = val_txt
                elif "runner" not in nm and "party" in nm and ("abbr" in nm or "code" in nm):
                    if val_txt and not rec["party_code"]:
                        rec["party_code"] = val_txt
                elif "runner" not in nm and (
                    nm in ("winner party name", "winner party", "winning party", "ruling party", "party")
                    or (r["data_type"] == "categorical" and "party" in nm and "symbol" not in nm and "abbr" not in nm and "code" not in nm)
                ):
                    if val_txt and not rec["party_name"]:
                        rec["party_name"] = val_txt
                elif r["data_type"] == "numeric" and "margin" in nm and not is_pct:
                    if val_num is not None and rec["margin"] is None:
                        rec["margin"] = val_num
                elif r["data_type"] == "numeric" and "margin" in nm and is_pct:
                    if val_num is not None and rec["margin_pct"] is None:
                        rec["margin_pct"] = val_num
                elif r["data_type"] == "numeric" and ("turnout" in nm or "poll pct" in nm):
                    if val_num is not None and rec["turnout_pct"] is None:
                        rec["turnout_pct"] = val_num

            sib_ph = ",".join(["?"] * len(sibling_loc_ids))
            all_sc = conn.execute(
                f"""
                SELECT period_label, period_sort, rank_pos, candidate_name, party_name, party_code,
                       votes, vote_share_pct, total_valid_votes, turnout_pct
                FROM seat_candidates
                WHERE location_id IN ({sib_ph}) AND TRIM(period_label) != '' AND period_label != 'Static'
                ORDER BY period_sort ASC, period_label ASC,
                         CASE WHEN rank_pos > 0 THEN rank_pos ELSE 999999 END ASC, COALESCE(votes, -1) DESC
                """,
                sibling_loc_ids,
            ).fetchall()
            sc_grouped = {}
            for sr in all_sc:
                sc_grouped.setdefault(sr["period_label"], []).append(sr)
            for plab, srows in sc_grouped.items():
                top = srows[0]
                rec = tl_by_period.setdefault(
                    plab,
                    {
                        "period": plab,
                        "period_sort": float(top["period_sort"] or 0),
                        "winner_name": "",
                        "party_name": "",
                        "party_code": "",
                        "margin": None,
                        "margin_pct": None,
                        "turnout_pct": None,
                    },
                )
                if top["candidate_name"] and not rec["winner_name"]:
                    rec["winner_name"] = top["candidate_name"]
                if top["party_name"] and not rec["party_name"]:
                    rec["party_name"] = top["party_name"]
                if top["party_code"] and not rec["party_code"]:
                    rec["party_code"] = top["party_code"]
                if top["turnout_pct"] is not None and rec["turnout_pct"] is None:
                    rec["turnout_pct"] = top["turnout_pct"]
                if len(srows) >= 2 and top["votes"] is not None and srows[1]["votes"] is not None:
                    if rec["margin"] is None:
                        rec["margin"] = int(top["votes"] - srows[1]["votes"])
                    if rec["margin_pct"] is None and top["total_valid_votes"] and top["total_valid_votes"] > 0:
                        rec["margin_pct"] = round(((top["votes"] - srows[1]["votes"]) / top["total_valid_votes"]) * 100.0, 2)

            seat_timeline = sorted(
                [
                    rec
                    for rec in tl_by_period.values()
                    if rec["winner_name"] or rec["party_name"] or rec["party_code"]
                ],
                key=lambda x: (x["period_sort"], x["period"]),
            )

        return jsonify({
            "location": dict(loc),
            "period": req_period or "",
            "observations": obs_list,
            "descriptive": desc_list,
            "profile_observations": profile_obs_list,
            "historical": hist_list,
            "seat_candidates": seat_candidates,
            "seat_timeline": seat_timeline,
        })


@app.route("/api/map/india_summary")
def api_map_india_summary():
    """Return latest/requested national summary across all state-level indicators."""
    req_period = db.clean_str(request.args.get("period", ""))
    with db.db_session() as conn:
        inds = conn.execute(
            """
            SELECT i.id, i.name, i.slug, i.data_type, i.unit, i.default_source, i.ranking_preference,
                   c.name AS category_name
            FROM indicators i
            LEFT JOIN categories c ON c.id = i.category_id
            WHERE i.geo_type = 'states'
            ORDER BY c.sort_order, i.name
            """
        ).fetchall()

        obs_rows = conn.execute(
            """
            SELECT o.indicator_id, o.period_label, o.period_sort, o.location_id,
                   o.value_num, o.value_text, o.source, o.data_status, l.geo_type AS loc_geo
            FROM observations o
            JOIN locations l ON l.id = o.location_id
            JOIN indicators i ON i.id = o.indicator_id
            WHERE i.geo_type = 'states'
              AND l.geo_type IN ('states', 'national')
              AND (
                (i.data_type = 'numeric' AND o.value_num IS NOT NULL)
                OR (i.data_type != 'numeric' AND (o.value_num IS NOT NULL OR TRIM(COALESCE(o.value_text, '')) != ''))
              )
            ORDER BY o.period_sort DESC, o.period_label DESC
            """
        ).fetchall()

        by_ind_period = {}
        for r in obs_rows:
            iid = r["indicator_id"]
            p_map = by_ind_period.setdefault(iid, {})
            p_ent = p_map.setdefault(
                r["period_label"],
                {
                    "period": r["period_label"],
                    "sort": float(r["period_sort"] or 0),
                    "national": None,
                    "source": r["source"] or "",
                    "vals_num": [],
                },
            )
            if r["loc_geo"] == "national" or r["location_id"] == "in:india":
                v = r["value_num"] if r["value_num"] is not None else r["value_text"]
                p_ent["national"] = v
                if r["source"]:
                    p_ent["source"] = r["source"]
            elif r["value_num"] is not None:
                p_ent["vals_num"].append(float(r["value_num"]))
                if not p_ent["source"] and r["source"]:
                    p_ent["source"] = r["source"]

        items = []
        for ind in inds:
            iid = ind["id"]
            p_map = by_ind_period.get(iid, {})
            if not p_map:
                continue
            ordered_p = sorted(p_map.values(), key=lambda x: (x["sort"], x["period"]), reverse=True)
            chosen = ordered_p[0]
            if req_period and req_period != "Static" and req_period in p_map:
                chosen = p_map[req_period]

            vals = sorted(chosen["vals_num"])
            n_rep = len(vals)
            st_sum = sum(vals) if vals else None
            st_mean = (st_sum / n_rep) if n_rep else None
            if n_rep == 0:
                st_med = None
            elif n_rep % 2 == 1:
                st_med = vals[n_rep // 2]
            else:
                st_med = (vals[n_rep // 2 - 1] + vals[n_rep // 2]) / 2.0

            items.append({
                "indicator_id": iid,
                "name": ind["name"],
                "slug": ind["slug"],
                "category": ind["category_name"] or "Other",
                "data_type": ind["data_type"],
                "unit": ind["unit"] or "",
                "ranking_preference": ind["ranking_preference"] or "higher_better",
                "period": chosen["period"],
                "national_value": chosen["national"],
                "state_sum": st_sum,
                "state_mean": st_mean,
                "state_median": st_med,
                "reporting_count": n_rep,
                "source": chosen["source"] or ind["default_source"] or "",
            })

        return jsonify({"period": req_period or "", "indicators": items})


# ---------- Upload & Import Endpoints ----------
@app.route("/api/import/inspect", methods=["POST"])
def api_import_inspect():
    f = request.files.get("file")
    if not f or not f.filename:
        return _json_error("No file uploaded.")
    raw = f.read()
    try:
        info = importer.inspect_workbook(f.filename, raw)
        return jsonify({"filename": f.filename, **info})
    except Exception as exc:
        return _json_error(f"Could not read file: {exc}")


@app.route("/api/import/preview", methods=["POST"])
def api_import_preview():
    f = request.files.get("file")
    if not f or not f.filename:
        return _json_error("No file uploaded.")
    raw = f.read()
    options_str = request.form.get("options", "{}")
    try:
        options = json.loads(options_str) if options_str else {}
        res = importer.analyze_and_preview_import(f.filename, raw, options=options, commit=False)
        return jsonify(res)
    except Exception as exc:
        return _json_error(str(exc))


@app.route("/api/import/commit", methods=["POST"])
def api_import_commit():
    f = request.files.get("file")
    if not f or not f.filename:
        return _json_error("No file uploaded.")
    raw = f.read()
    options_str = request.form.get("options", "{}")
    try:
        options = json.loads(options_str) if options_str else {}
        res = importer.analyze_and_preview_import(f.filename, raw, options=options, commit=True)
        return jsonify(res)
    except Exception as exc:
        return _json_error(str(exc))


# ---------- LocalStorage Migration ----------
@app.route("/api/migrate/localstorage", methods=["POST"])
def api_migrate_localstorage():
    data = request.get_json(silent=True) or {}
    datasets = data.get("datasets")
    if datasets is None:
        return _json_error("Missing datasets array.")
    try:
        res = importer.migrate_legacy_datasets(
            datasets,
            year_group_indicator_name=data.get("year_group_indicator_name", "Population"),
            year_group_category=data.get("year_group_category", "Demographics"),
            merge_year_named=bool(data.get("merge_year_named", True)),
        )
        return jsonify(res)
    except Exception as exc:
        return _json_error(str(exc))


# ---------- Backup & Restore ----------
@app.route("/api/backup", methods=["GET"])
def api_backup():
    if not db.DB_PATH.exists():
        db.init_db()
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".db")
    tmp.close()
    tmp_path = Path(tmp.name)
    try:
        db.create_consistent_backup(tmp_path, db.DB_PATH)
        date_str = datetime.now().strftime("%Y-%m-%d")
        buf = io.BytesIO(tmp_path.read_bytes())
        return send_file(
            buf,
            mimetype="application/x-sqlite3",
            as_attachment=True,
            download_name=f"India_Atlas_Backup_{date_str}.db",
        )
    except Exception as exc:
        return _json_error(f"Backup failed: {exc}", 500)
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


@app.route("/api/restore/validate", methods=["POST"])
def api_restore_validate():
    f = request.files.get("file")
    if not f or not f.filename:
        return _json_error("Please select a .db backup file.")
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".db")
    tmp_path = Path(tmp.name)
    tmp.close()
    try:
        f.save(str(tmp_path))
        summary = db.verify_and_validate_backup(tmp_path)
        return jsonify(summary)
    except Exception as exc:
        return _json_error(str(exc))
    finally:
        if tmp_path.exists():
            tmp_path.unlink()


@app.route("/api/restore/commit", methods=["POST"])
def api_restore_commit():
    f = request.files.get("file")
    if not f or not f.filename:
        return _json_error("Please select a .db backup file.")
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".db")
    tmp_path = Path(tmp.name)
    tmp.close()
    try:
        f.save(str(tmp_path))
        summary = db.restore_database_safely(tmp_path, db.DB_PATH)
        return jsonify({"restored": True, **summary})
    except Exception as exc:
        return _json_error(f"Restore aborted (existing database unchanged): {exc}")
    finally:
        if tmp_path.exists():
            tmp_path.unlink()


if __name__ == "__main__":
    import socket
    port = int(os.environ.get("INDIA_ATLAS_PORT", "8768"))
    probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    in_use = probe.connect_ex(("127.0.0.1", port)) == 0
    probe.close()
    if in_use:
        raise SystemExit(f"Port {port} is already in use on 127.0.0.1. Stop the existing server first.")
    db.init_db()
    app.run(host="127.0.0.1", port=port, debug=False, threaded=True)
