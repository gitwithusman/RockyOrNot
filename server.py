"""Web backend for "Rocky or Not?".

A Flask app that serves the website AND exposes the existing scikit-learn pipeline
(`pipeline_core.py`, unchanged) as a JSON API. The original Streamlit app (`app.py`) still works.

Run:   python server.py            (http://localhost:8000)
Prod:  gunicorn -w 1 --threads 8 -b 0.0.0.0:8000 server:app
"""
import gzip
import io
import json
import os
import re
import socket
import threading
import time
import urllib.request
from collections import OrderedDict
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from flask import Flask, Response, jsonify, render_template, request, send_file
from sklearn.base import clone
from sklearn.inspection import permutation_importance
from sklearn.metrics import accuracy_score, f1_score, precision_recall_curve, roc_curve
from sklearn.model_selection import StratifiedKFold, cross_validate

import pipeline_core as core

BASE = Path(__file__).resolve().parent
DATA_PATH = os.environ.get("EXO_DATA", str(BASE / "pscomppars.csv"))
MESSAGES_PATH = Path(os.environ.get("EXO_MESSAGES", str(BASE / "data" / "contact_messages.jsonl")))
MODELS = ["Logistic Regression", "Random Forest", "HistGradientBoosting"]
IMPUTERS = ["median", "mean", "most_frequent"]
SCALERS = ["StandardScaler", "MinMaxScaler", "RobustScaler", "None"]
TUNINGS = ["Off", "RandomizedSearchCV", "GridSearchCV"]
REQUIRED = {"pl_rade", "discoverymethod", "disc_year", "pl_orbper", "st_teff"}

PRESETS = {  # same example planets as the Streamlit app
    "Earth-like": dict(pl_orbper=365.0, pl_orbsmax=1.0, pl_orbeccen=0.02, pl_insol=1.0, st_teff=5772.0,
                       st_rad=1.0, st_mass=1.0, st_met=0.0, st_logg=4.44, st_class="G", sy_snum=1.0,
                       sy_pnum=1.0, sy_dist=10.0, sy_vmag=5.0, disc_year=2015.0),
    "Hot Jupiter": dict(pl_orbper=3.0, pl_orbsmax=0.04, pl_orbeccen=0.0, pl_insol=1500.0, st_teff=6000.0,
                        st_rad=1.2, st_mass=1.1, st_met=0.2, st_logg=4.3, st_class="G", sy_snum=1.0,
                        sy_pnum=1.0, sy_dist=150.0, sy_vmag=11.0, disc_year=2010.0,
                        discoverymethod="Transit"),
    "Sub-Neptune": dict(pl_orbper=12.0, pl_orbsmax=0.1, pl_orbeccen=0.05, pl_insol=40.0, st_teff=5200.0,
                        st_rad=0.9, st_mass=0.9, st_met=0.0, st_logg=4.5, st_class="K", sy_snum=1.0,
                        sy_pnum=3.0, sy_dist=100.0, sy_vmag=12.0, disc_year=2016.0,
                        discoverymethod="Transit"),
}

app = Flask(__name__, template_folder=str(BASE / "web" / "templates"),
            static_folder=str(BASE / "web" / "static"), static_url_path="/static")
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024
app.config["JSON_SORT_KEYS"] = False
app.json.sort_keys = False


# --------------------------------------------------------------------------- errors / helpers
class ApiError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


@app.errorhandler(ApiError)
def _api_error(e):
    return jsonify(error=e.code, message=e.message), e.status


@app.errorhandler(404)
def _not_found(e):
    if request.path.startswith("/api/"):
        return jsonify(error="not_found", message="Unknown API endpoint."), 404
    return render_template("404.html", active=""), 404


@app.errorhandler(413)
def _too_big(e):
    return jsonify(error="too_large", message="Request too large."), 413


@app.errorhandler(500)
def _server_error(e):
    if request.path.startswith("/api/"):
        return jsonify(error="server_error", message="Unexpected server error."), 500
    return "Server error", 500


_GZ_TYPES = ("text/", "application/json", "application/javascript", "image/svg+xml")
_gz_cache = {}


@app.context_processor
def _asset_helper():
    def asset(path):
        """URL for a static file with a version query (file mtime) so browsers can cache it for a year."""
        try:
            v = int((Path(app.static_folder) / path).stat().st_mtime)
        except OSError:
            v = 0
        return f"/static/{path}?v={v}"
    return dict(asset=asset)


@app.after_request
def _headers(resp):
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    path = request.path
    if path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    elif path.startswith("/static/"):
        if request.args.get("v"):
            resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        else:
            resp.headers["Cache-Control"] = "public, max-age=86400"
    elif resp.mimetype == "text/html":
        resp.headers["Cache-Control"] = "no-cache"
    # gzip text responses (stdlib only). Static files are compressed once and kept in memory.
    ctype = resp.headers.get("Content-Type", "")
    if (resp.status_code == 200 and "gzip" in request.headers.get("Accept-Encoding", "") and "Content-Encoding" not in resp.headers
            and not resp.direct_passthrough and ctype.startswith(_GZ_TYPES) and not path.endswith("/download")):
        body = resp.get_data()
        if len(body) > 600:
            key = (path, request.args.get("v"), len(body)) if path.startswith("/static/") else None
            gz = _gz_cache.get(key) if key else None
            if gz is None:
                gz = gzip.compress(body, compresslevel=6, mtime=0)
                if key and len(_gz_cache) < 200:
                    _gz_cache[key] = gz
            resp.set_data(gz)
            resp.headers["Content-Encoding"] = "gzip"
            resp.headers["Content-Length"] = str(len(gz))
        resp.headers["Vary"] = "Accept-Encoding"
    return resp


def clean(o):
    """Make numpy / NaN values JSON safe."""
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, np.ndarray):
        return clean(o.tolist())
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating, float)):
        f = float(o)
        return None if (np.isnan(f) or np.isinf(f)) else f
    if isinstance(o, (np.bool_,)):
        return bool(o)
    return o


def j(**kw):
    return jsonify(clean(kw))


def num(v, lo, hi, default, cast=float):
    try:
        v = cast(v)
    except (TypeError, ValueError):
        v = default
    return min(max(v, lo), hi)


def choice(v, options, default):
    return v if v in options else default


# --------------------------------------------------------------------------- data store
class DataStore:
    """Loads NASA's pscomppars table once, in the background, and caches prepared frames."""

    def __init__(self):
        self.lock = threading.Lock()
        self.state, self.error, self.raw = "idle", None, None
        self.cache, self.loaded_at, self.source = {}, None, DATA_PATH

    def start(self, force=False):
        with self.lock:
            if self.state == "loading" or (self.state == "ready" and not force):
                return
            self.state, self.error, self.raw = "loading", None, None
            self.cache.clear()
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        existed = os.path.exists(DATA_PATH)
        old = socket.getdefaulttimeout()
        try:
            socket.setdefaulttimeout(40)
            raw = core.load_raw(DATA_PATH)
            missing = REQUIRED - set(raw.columns)
            if missing:
                raise ValueError(f"Data file is missing columns: {', '.join(sorted(missing))}")
            self.raw, self.state, self.loaded_at = raw, "ready", time.time()
        except Exception as e:  # network down, bad file, ...
            if not existed and os.path.exists(DATA_PATH):
                try:
                    os.remove(DATA_PATH)  # do not keep a half-downloaded file
                except OSError:
                    pass
            self.state, self.error = "error", f"{type(e).__name__}: {str(e)[:220]}"
        finally:
            socket.setdefaulttimeout(old)

    def df(self, cutoff=1.6):
        if self.state != "ready":
            msg = ("NASA data is still loading. Try again in a moment." if self.state in ("loading", "idle")
                   else "The NASA exoplanet table could not be loaded. Save it as 'pscomppars.csv' in the "
                        "project folder (or set EXO_DATA) and press Retry.")
            raise ApiError(503, "data_unavailable", msg)
        key = round(float(cutoff), 2)
        if key not in self.cache:
            if len(self.cache) > 12:
                self.cache.clear()
            self.cache[key] = core.prepare(self.raw, key)
        return self.cache[key]


store = DataStore()
store.start()
TRAIN_SLOTS = threading.Semaphore(2)

# --------------------------------------------------------------------------- per-visitor state (memory only)
SESSIONS = OrderedDict()
SESS_LOCK = threading.Lock()


def sess():
    sid = request.headers.get("X-Session") or request.args.get("sid", "anon")  # ?sid= lets plain download links work
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", sid):
        sid = "anon"
    with SESS_LOCK:
        if sid not in SESSIONS:
            SESSIONS[sid] = {"res": None, "hist": [], "log": [], "cmp": None, "abl": None, "cutoff": 1.6}
            while len(SESSIONS) > 200:
                SESSIONS.popitem(last=False)
        SESSIONS.move_to_end(sid)
        return SESSIONS[sid]


def log(s, action, detail=""):
    s["log"].insert(0, {"t": datetime.now(timezone.utc).strftime("%H:%M:%S"), "action": action, "detail": detail})
    del s["log"][60:]


def body():
    d = request.get_json(silent=True)
    return d if isinstance(d, dict) else {}


def parse_cfg(p, df):
    """Validate dashboard settings and build the same cfg dict the Streamlit app builds."""
    groups = [g for g in (p.get("groups") or list(core.GROUPS)) if g in core.GROUPS]
    model = choice(p.get("model"), MODELS, "Random Forest")
    q = p.get("params") if isinstance(p.get("params"), dict) else {}
    if model == "Logistic Regression":
        params = {"C": choice(num(q.get("C"), 0.0, 1000.0, 1.0), [0.01, 0.1, 1.0, 10.0, 100.0], 1.0)}
    elif model == "Random Forest":
        params = {"n_estimators": num(q.get("n_estimators"), 50, 600, 300, int),
                  "max_depth": num(q.get("max_depth"), 0, 30, 0, int) or None,
                  "min_samples_leaf": num(q.get("min_samples_leaf"), 1, 20, 1, int)}
    else:
        params = {"learning_rate": num(q.get("learning_rate"), 0.01, 0.5, 0.1),
                  "max_depth": num(q.get("max_depth"), 0, 12, 0, int) or None,
                  "max_leaf_nodes": num(q.get("max_leaf_nodes"), 8, 128, 31, int)}
    cols = [c for g in groups for c in core.GROUPS[g] if c in df.columns]
    cfg = dict(cols=cols, test_size=num(p.get("test_size"), 0.10, 0.40, 0.20),
               seed=num(p.get("seed"), 0, 9999, 42, int), imputer=choice(p.get("imputer"), IMPUTERS, "median"),
               scaler=choice(p.get("scaler"), SCALERS, "StandardScaler"), model=model, params=params,
               balanced=bool(p.get("balanced", True)), tuning=choice(p.get("tuning"), TUNINGS, "Off"),
               folds=num(p.get("folds"), 3, 10, 5, int), n_iter=num(p.get("n_iter"), 3, 40, 10, int))
    return cfg


def check_problem(df, cfg, cutoff):
    n1, n0 = int(df.is_rocky.sum()), int((1 - df.is_rocky).sum())
    if not cfg["cols"]:
        raise ApiError(400, "no_features", "Pick at least one feature group.")
    if min(n1, n0) < max(30, cfg["folds"] * 3):
        raise ApiError(400, "class_too_small",
                       f"With a cutoff of {cutoff} R⊕ one class has only {min(n1, n0)} planets. "
                       "Move the cutoff so both classes have enough planets.")


def cutoff_of(p):
    return num(p.get("cutoff"), 1.0, 4.0, 1.6)


def conf(yt, pr, thr):
    pred = (pr >= thr).astype(int)
    tn, fp = int(((yt == 0) & (pred == 0)).sum()), int(((yt == 0) & (pred == 1)).sum())
    fn, tp = int(((yt == 1) & (pred == 0)).sum()), int(((yt == 1) & (pred == 1)).sum())
    m = core.metrics(pd.Series(yt), pr, thr)
    m["Precision"] = tp / (tp + fp) if tp + fp else 0.0
    m["Recall"] = tp / (tp + fn) if tp + fn else 0.0
    m["Specificity"] = tn / (tn + fp) if tn + fp else 0.0
    return {"matrix": [[tn, fp], [fn, tp]], "metrics": m, "threshold": thr}


def thin(*arrs, n=160):
    k = len(arrs[0])
    if k <= n:
        return [a.tolist() for a in arrs]
    idx = np.unique(np.linspace(0, k - 1, n).astype(int))
    return [a[idx].tolist() for a in arrs]


# --------------------------------------------------------------------------- pages
PAGES = {"/": ("index.html", "home"), "/about": ("about.html", "about"), "/discover": ("discover.html", "discover"),
         "/dashboard": ("dashboard.html", "dashboard"), "/docs": ("docs.html", "docs"),
         "/contact": ("contact.html", "contact"), "/presentation": ("presentation.html", "presentation"), "/privacy": ("privacy.html", "privacy"),
         "/terms": ("terms.html", "terms")}


def _make_page(tpl, active):
    def view():
        return render_template(tpl, active=active)
    view.__name__ = f"page_{active}"
    return view


for _path, (_tpl, _act) in PAGES.items():
    app.add_url_rule(_path, view_func=_make_page(_tpl, _act))


@app.route("/healthz")
def healthz():
    return jsonify(ok=True, data=store.state)


# --------------------------------------------------------------------------- API: status / data
@app.get("/api/status")
def api_status():
    if store.state == "idle":
        store.start()
    rows = len(store.raw) if store.raw is not None else None
    used = int(store.raw["pl_rade"].notna().sum()) if store.raw is not None else None
    return j(state=store.state, error=store.error, rows_raw=rows, rows_with_radius=used,
             source=os.path.basename(DATA_PATH), loaded_at=store.loaded_at,
             versions={"python": ".".join(map(str, __import__("sys").version_info[:3])), "scikit-learn": sklearn.__version__,
                       "pandas": pd.__version__, "numpy": np.__version__},
             models=MODELS, imputers=IMPUTERS, scalers=SCALERS, tunings=TUNINGS, groups=core.GROUPS,
             labels=core.LABELS, categorical=core.CATEGORICAL, bias=core.BIAS, grids=core.GRIDS,
             presets=PRESETS, defaults={"cutoff": 1.6, "test_size": 0.2, "seed": 42, "folds": 5, "n_iter": 10})


@app.post("/api/reload")
def api_reload():
    store.start(force=True)
    return j(state=store.state)


@app.get("/api/overview")
def api_overview():
    cutoff = cutoff_of(request.args)
    df = store.df(cutoff)
    feat = df.drop(columns="is_rocky")
    miss = (feat.isna().mean() * 100).sort_values(ascending=False)
    by_m = df.groupby("discoverymethod").is_rocky.agg(["mean", "count"]).sort_values("count", ascending=False)
    yr = df.dropna(subset=["disc_year"]).copy()
    yr["disc_year"] = yr["disc_year"].astype(int)
    yc = yr.groupby(["disc_year", "is_rocky"]).size().unstack(fill_value=0)
    for k in (0, 1):
        if k not in yc.columns:
            yc[k] = 0
    numeric = [c for c in feat.columns if c not in core.CATEGORICAL and pd.api.types.is_numeric_dtype(feat[c])]
    cols = []
    for c in feat.columns:
        row = {"col": c, "label": core.LABELS.get(c, c), "missing": float(miss[c]),
               "type": "category" if c in core.CATEGORICAL or c not in numeric else "number",
               "unique": int(feat[c].nunique())}
        if c in numeric and feat[c].notna().any():
            row.update(min=float(feat[c].min()), median=float(feat[c].median()), max=float(feat[c].max()))
        cols.append(row)
    st = df.st_class.value_counts() if "st_class" in df else pd.Series(dtype=int)
    n1 = int(df.is_rocky.sum())
    return j(cutoff=cutoff, n=len(df), rocky=n1, other=len(df) - n1, n_raw=len(store.raw),
             n_no_radius=int(store.raw["pl_rade"].isna().sum()),
             missing=[{"col": c, "label": core.LABELS.get(c, c), "pct": float(v)} for c, v in miss.head(12).items()],
             methods=[{"method": m, "share": float(r["mean"]), "count": int(r["count"])} for m, r in by_m.iterrows()],
             years=[{"year": int(y), "rocky": int(r.get(1, 0)), "other": int(r.get(0, 0))} for y, r in yc.iterrows()],
             spectral=[{"cls": k, "count": int(v)} for k, v in st.items()], columns=cols)


@app.get("/api/explore")
def api_explore():
    a = request.args
    df = store.df(cutoff_of(a))
    nums = [c for c in df.columns if c not in core.CATEGORICAL + ["is_rocky"] and pd.api.types.is_numeric_dtype(df[c])]
    x = a.get("x") if a.get("x") in nums else "pl_orbper"
    y = a.get("y") if a.get("y") in nums else "st_teff"
    methods = sorted(df.discoverymethod.dropna().unique())
    sel = [m for m in (a.get("methods") or "").split("|") if m in methods] if a.get("methods") else methods
    y0 = num(a.get("y0"), 1900, 2100, int(df.disc_year.min()), int)
    y1 = num(a.get("y1"), 1900, 2100, int(df.disc_year.max()), int)
    sub = df[df.discoverymethod.isin(sel) & df.disc_year.between(y0, y1)]
    sub = sub.dropna(subset=[x, y])
    if a.get("logx") == "1":
        sub = sub[sub[x] > 0]
    if a.get("logy") == "1":
        sub = sub[sub[y] > 0]
    total = len(sub)
    if total > 3000:
        sub = sub.sample(3000, random_state=1)
    pts = [[float(r[x]), float(r[y]), int(r.is_rocky), r.discoverymethod, None if pd.isna(r.disc_year) else int(r.disc_year)]
           for _, r in sub.iterrows()]
    corr = None
    if total > 3:
        corr = float(df.loc[sub.index, [x, y]].corr(method="spearman").iloc[0, 1]) if len(sub) > 3 else None
    return j(x=x, y=y, xl=core.LABELS.get(x, x), yl=core.LABELS.get(y, y), points=pts, total=total,
             shown=len(pts), spearman=corr, methods=methods, year_min=int(df.disc_year.min()),
             year_max=int(df.disc_year.max()),
             numeric=[{"col": c, "label": core.LABELS.get(c, c)} for c in nums],
             share=[{"method": m, "share": float(r["mean"]), "count": int(r["count"])}
                    for m, r in sub.groupby("discoverymethod").is_rocky.agg(["mean", "count"]).iterrows()])


@app.get("/api/feature-options")
def api_feature_options():
    df = store.df(1.6)
    opts, med = {}, {}
    for c in core.CATEGORICAL:
        if c in df:
            opts[c] = sorted(map(str, df[c].dropna().unique()))
    for c in df.columns:
        if c not in core.CATEGORICAL and c != "is_rocky" and df[c].notna().any():
            med[c] = float(df[c].median())
    return j(options=opts, medians=med)


@app.get("/api/download/dataset.csv")
def dl_dataset():
    df = store.df(cutoff_of(request.args))
    return Response(df.to_csv(index=False), mimetype="text/csv",
                    headers={"Content-Disposition": "attachment; filename=exoplanets_prepared.csv"})


# --------------------------------------------------------------------------- API: ML
def audit_info(cfg, res):
    """Facts a reviewer can check against the code: how the split, search and baseline were set up.
    Everything is derived from the settings and the real training result; nothing is estimated."""
    folds, tun = cfg["folds"], cfg["tuning"]
    grid, size = None, None
    if tun == "Off":
        cands = 1
    else:
        grid = core.GRIDS[cfg["model"]]
        size = int(np.prod([len(v) for v in grid.values()]))
        cands = min(cfg["n_iter"], size) if tun == "RandomizedSearchCV" else size
    ytr, yte = res["ytr"].values, res["yte"].values
    major = int(yte.mean() >= 0.5)
    const = np.full(len(yte), major)
    return dict(
        split=dict(test_size=cfg["test_size"], random_state=cfg["seed"], stratified=True, n_train=int(len(ytr)),
                   n_test=int(len(yte)), train_rocky=int(ytr.sum()), test_rocky=int(yte.sum()),
                   train_share=float(ytr.mean()), test_share=float(yte.mean())),
        search=dict(method=tun, scoring="f1", folds=folds, cv=f"StratifiedKFold({folds}, shuffle=True, random_state={cfg['seed']})",
                    candidates=int(cands), grid_size=size, cv_fits=int(cands * folds), final_fit=1, total_fits=int(cands * folds + 1),
                    grid={k: [("None" if v is None else v) for v in vals] for k, vals in (grid or {}).items()}),
        baseline=dict(strategy="most_frequent", predicts="rocky" if major else "not rocky",
                      accuracy=float(accuracy_score(yte, const)), f1=float(f1_score(yte, const, zero_division=0))))


@app.post("/api/train")
def api_train():
    p, s = body(), sess()
    cutoff = cutoff_of(p)
    df = store.df(cutoff)
    cfg = parse_cfg(p, df)
    check_problem(df, cfg, cutoff)
    if not TRAIN_SLOTS.acquire(timeout=1):
        raise ApiError(429, "busy", "The server is training other pipelines. Try again in a few seconds.")
    try:
        t0 = time.time()
        res = core.train(df, cfg)
        elapsed = time.time() - t0
    finally:
        TRAIN_SLOTS.release()
    s.update(res=res, cutoff=cutoff, abl=None)
    yt, pr = res["yte"].values, res["proba"]
    fpr, tpr, _ = roc_curve(yt, pr)
    prec, rec, _ = precision_recall_curve(yt, pr)
    fpr, tpr = thin(fpr, tpr)
    rec, prec = thin(rec, prec)
    bins = np.linspace(0, 1, 21)
    h1, _ = np.histogram(pr[yt == 1], bins=bins)
    h0, _ = np.histogram(pr[yt == 0], bins=bins)
    rng = np.random.RandomState(cfg["seed"])
    idx = rng.choice(len(yt), size=min(14, len(yt)), replace=False)
    show = [c for c in ("pl_orbper", "pl_orbsmax", "st_teff", "st_class", "discoverymethod") if c in res["Xte"].columns]
    samples = []
    for i in idx:
        r = res["Xte"].iloc[i]
        samples.append({"features": {c: (None if pd.isna(r[c]) else (r[c] if isinstance(r[c], str) else float(r[c])))
                                     for c in show}, "actual": int(yt[i]), "proba": float(pr[i])})
    log(s, "Trained pipeline", f"{cfg['model']} · {len(cfg['cols'])} features · tuning {cfg['tuning']}")
    out = dict(cfg={k: v for k, v in cfg.items() if k != "cols"}, cols=cfg["cols"], cutoff=cutoff,
               n_train=len(res["ytr"]), n_test=len(yt), n_test_rocky=int(yt.sum()), elapsed=elapsed,
               cv_f1=res["cv_f1"], test=res["test"],
               best={k.replace("model__", ""): v for k, v in (res["best"] or {}).items()} or None,
               roc={"fpr": fpr, "tpr": tpr}, pr={"recall": rec, "precision": prec},
               hist={"bins": bins.tolist(), "rocky": h1.tolist(), "other": h0.tolist()},
               conf=conf(yt, pr, 0.5), samples=samples)
    out.update(audit_info(cfg, res))
    s["last"] = clean(out)  # lets the dashboard restore the last run after a page reload
    return j(**out)


@app.get("/api/threshold")
def api_threshold():
    s = sess()
    if not s["res"]:
        raise ApiError(409, "no_model", "Train a pipeline first.")
    thr = num(request.args.get("thr"), 0.0, 1.0, 0.5)
    return j(**conf(s["res"]["yte"].values, s["res"]["proba"], thr))


@app.post("/api/history/save")
def api_hist_save():
    s, p = sess(), body()
    r = s["res"]
    if not r:
        raise ApiError(409, "no_model", "Train a pipeline first.")
    c = r["cfg"]
    row = {"model": c["model"], "tuning": c["tuning"], "features": len(r["cols"]), "imputer": c["imputer"],
           "scaler": c["scaler"], "cutoff": s["cutoff"], **{k: round(v, 3) for k, v in r["test"].items()}}
    s["hist"].append(row)
    log(s, "Saved run", f"{c['model']} · ROC-AUC {row['ROC-AUC']}")
    return j(history=s["hist"])


@app.get("/api/history")
def api_hist():
    s = sess()
    return j(history=s["hist"], log=s["log"], compare=s["cmp"], has_model=bool(s["res"]), last=s.get("last") if s["res"] else None,
             ablation=s["abl"])


@app.post("/api/history/clear")
def api_hist_clear():
    s = sess()
    s["hist"].clear()
    log(s, "Cleared history")
    return j(history=[])


@app.get("/api/history.csv")
def api_hist_csv():
    s = sess()
    return Response(pd.DataFrame(s["hist"]).to_csv(index=False), mimetype="text/csv",
                    headers={"Content-Disposition": "attachment; filename=run_history.csv"})


@app.get("/api/download/pipeline")
def dl_pipeline():
    s = sess()
    if not s["res"]:
        raise ApiError(409, "no_model", "Train a pipeline first.")
    buf = io.BytesIO()
    joblib.dump(s["res"]["pipe"], buf)
    buf.seek(0)
    log(s, "Downloaded pipeline", ".joblib")
    return send_file(buf, mimetype="application/octet-stream", as_attachment=True,
                     download_name="exoplanet_pipeline.joblib")


@app.post("/api/compare")
def api_compare():
    p, s = body(), sess()
    cutoff = cutoff_of(p)
    df = store.df(cutoff)
    cfg = parse_cfg(p, df)
    check_problem(df, cfg, cutoff)
    cols = cfg["cols"]
    if not TRAIN_SLOTS.acquire(timeout=1):
        raise ApiError(429, "busy", "The server is busy. Try again in a few seconds.")
    try:
        t0 = time.time()
        Xtr, _, ytr, _ = core.train_test_split(df[cols], df.is_rocky, test_size=cfg["test_size"],
                                               stratify=df.is_rocky, random_state=cfg["seed"])
        cv = StratifiedKFold(cfg["folds"], shuffle=True, random_state=cfg["seed"])
        rows = []
        for nm in ["Dummy (baseline)"] + MODELS:
            mdl = core.make_model(nm, {}, cfg["balanced"], cfg["seed"])
            r = cross_validate(core.make_pipeline(cols, mdl, cfg["imputer"], cfg["scaler"]), Xtr, ytr, cv=cv,
                               scoring=["f1", "roc_auc", "average_precision"], n_jobs=-1)
            rows.append({"model": nm, "F1": float(r["test_f1"].mean()), "ROC-AUC": float(r["test_roc_auc"].mean()),
                         "PR-AUC": float(r["test_average_precision"].mean())})
        elapsed = time.time() - t0
    finally:
        TRAIN_SLOTS.release()
    out = {"rows": [{k: (round(v, 3) if isinstance(v, float) else v) for k, v in r.items()} for r in rows],
           "folds": cfg["folds"], "n_features": len(cols), "elapsed": elapsed, "cutoff": cutoff}
    s["cmp"] = out
    log(s, "Compared models", f"{cfg['folds']}-fold CV on {len(cols)} features")
    return j(**out)


@app.post("/api/importance")
def api_importance():
    s, p = sess(), body()
    res = s["res"]
    if not res:
        raise ApiError(409, "no_model", "Train a pipeline first.")
    reps = num(p.get("reps"), 3, 20, 8, int)
    with TRAIN_SLOTS:
        pi = permutation_importance(res["pipe"], res["Xte"], res["yte"], scoring="average_precision",
                                    n_repeats=reps, random_state=res["cfg"]["seed"], n_jobs=-1)
    rows = sorted(({"feature": core.LABELS.get(c, c), "col": c, "drop": float(m), "std": float(sd),
                    "bias": c in core.BIAS}
                   for c, m, sd in zip(res["Xte"].columns, pi.importances_mean, pi.importances_std)),
                  key=lambda r: r["drop"])
    log(s, "Permutation importance", f"{reps} shuffles per feature")
    return j(rows=rows, reps=reps)


@app.post("/api/ablation")
def api_ablation():
    s = sess()
    res = s["res"]
    if not res:
        raise ApiError(409, "no_model", "Train a pipeline first.")
    full = res["cols"]
    phys = [c for c in full if c not in core.BIAS]
    if len(phys) == len(full):
        raise ApiError(400, "no_bias_features", "Your feature set has no detection features. "
                                                "Add the detection group in the pipeline settings and retrain.")
    if not phys:
        raise ApiError(400, "only_bias_features", "Removing detection features would leave nothing to train on.")
    base = res["pipe"].named_steps["model"]
    out = []
    with TRAIN_SLOTS:
        for nm, cs in [("With detection features", full), ("Physics only", phys)]:
            pipe = core.make_pipeline(cs, clone(base), res["cfg"]["imputer"], res["cfg"]["scaler"])
            pipe.fit(res["Xtr"][cs], res["ytr"])
            m = core.metrics(res["yte"], pipe.predict_proba(res["Xte"][cs])[:, 1])
            out.append({"set": nm, "n_features": len(cs), **{k: round(v, 3) for k, v in m.items()}})
    gap = round(out[0]["ROC-AUC"] - out[1]["ROC-AUC"], 3)
    if gap > 0.03:
        msg = (f"Removing detection features drops ROC-AUC by {gap:.3f}, so part of the model's skill "
               "comes from how planets were found, not from planet physics.")
    elif gap < -0.03:
        msg = f"Surprisingly, physics-only scores {-gap:.3f} higher: the detection features added noise."
    else:
        msg = (f"ROC-AUC changes by only {gap:.3f}, so the model's skill comes mostly from star and orbit "
               "physics rather than detection bias.")
    s["abl"] = {"rows": out, "gap": gap, "message": msg}
    log(s, "Bias ablation", f"ROC-AUC gap {gap:+.3f}")
    return j(**s["abl"])


@app.post("/api/predict")
def api_predict():
    s, p = sess(), body()
    res = s["res"]
    if not res:
        raise ApiError(409, "no_model", "Train a pipeline first.")
    vals = p.get("row") if isinstance(p.get("row"), dict) else {}
    row = {}
    for c in res["cols"]:
        v = vals.get(c)
        if c in core.CATEGORICAL:
            row[c] = np.nan if v in (None, "", "unknown") else str(v)[:60]
        else:
            try:
                f = float(v)
                row[c] = np.nan if (v is None or np.isnan(f) or np.isinf(f)) else f
            except (TypeError, ValueError):
                row[c] = np.nan
    X = pd.DataFrame([row])[res["cols"]]
    for c in core.CATEGORICAL:
        if c in X:
            X[c] = X[c].astype(object)  # lets the imputer fill "missing" even when the value is unknown
    pr = float(res["pipe"].predict_proba(X)[0, 1])
    log(s, "Predicted a planet", f"{pr:.0%} rocky")
    return j(proba=pr, rocky=pr >= 0.5, cols=res["cols"])


@app.post("/api/contact")
def api_contact():
    p = body()
    name, email = str(p.get("name", "")).strip(), str(p.get("email", "")).strip()
    subject, msg = str(p.get("subject", "")).strip(), str(p.get("message", "")).strip()
    errs = {}
    if not 2 <= len(name) <= 80:
        errs["name"] = "Please enter your name (2-80 characters)."
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]{2,}", email) or len(email) > 120:
        errs["email"] = "Please enter a valid email address."
    if not 3 <= len(subject) <= 120:
        errs["subject"] = "Please add a subject (3-120 characters)."
    if not 10 <= len(msg) <= 3000:
        errs["message"] = "Your message should be 10-3000 characters."
    if p.get("website"):  # honeypot field, hidden from people
        return j(ok=True)
    if errs:
        return jsonify(error="validation", fields=errs), 422
    MESSAGES_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(MESSAGES_PATH, "a", encoding="utf-8") as f:
        f.write(json.dumps({"time": datetime.now(timezone.utc).isoformat(timespec="seconds"), "name": name,
                            "email": email, "subject": subject, "message": msg}, ensure_ascii=False) + "\n")
    return j(ok=True)


if __name__ == "__main__":
    app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", 8000)), threaded=True)
