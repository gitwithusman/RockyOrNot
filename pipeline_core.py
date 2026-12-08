"""Shared data + pipeline logic for the Exoplanet Streamlit app."""
import os
import shutil
import urllib.parse
import urllib.request

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, f1_score, roc_auc_score, accuracy_score
from sklearn.model_selection import (GridSearchCV, RandomizedSearchCV, StratifiedKFold,
                                     cross_val_score, train_test_split)
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import MinMaxScaler, OneHotEncoder, RobustScaler, StandardScaler

COLUMNS = ["pl_name", "discoverymethod", "disc_year", "disc_facility", "pl_orbper", "pl_orbsmax",
           "pl_orbeccen", "pl_insol", "st_teff", "st_rad", "st_mass", "st_met", "st_logg",
           "st_spectype", "sy_dist", "sy_vmag", "sy_snum", "sy_pnum", "pl_rade"]

GROUPS = {
    "Orbit": ["pl_orbper", "pl_orbsmax", "pl_orbeccen", "pl_insol"],
    "Star": ["st_teff", "st_rad", "st_mass", "st_met", "st_logg", "st_class"],
    "System": ["sy_snum", "sy_pnum"],
    "Detection (bias) features": ["discoverymethod", "disc_facility", "disc_year", "sy_vmag", "sy_dist"],
}
BIAS = GROUPS["Detection (bias) features"]
CATEGORICAL = ["discoverymethod", "disc_facility", "st_class"]

LABELS = {
    "pl_orbper": "Orbital period (days)", "pl_orbsmax": "Distance from star (AU)",
    "pl_orbeccen": "Orbit eccentricity", "pl_insol": "Starlight received (Earth = 1)",
    "st_teff": "Star temperature (K)", "st_rad": "Star radius (Sun = 1)",
    "st_mass": "Star mass (Sun = 1)", "st_met": "Star metal content [Fe/H]",
    "st_logg": "Star surface gravity (log g)", "st_class": "Star spectral class",
    "sy_snum": "Stars in system", "sy_pnum": "Planets in system",
    "discoverymethod": "Discovery method", "disc_facility": "Discovery facility",
    "disc_year": "Discovery year", "sy_vmag": "Star brightness (V mag)", "sy_dist": "Distance from Earth (pc)",
}

GRIDS = {
    "Logistic Regression": {"model__C": [0.01, 0.1, 1, 10, 100]},
    # Bound tree depth to keep the search reproducible and avoid pathological
    # unbounded trees on the high-cardinality NASA catalogue features.
    "Random Forest": {"model__n_estimators": [100, 200], "model__max_depth": [8, 16],
                      "model__min_samples_leaf": [1, 5]},
    "HistGradientBoosting": {"model__learning_rate": [0.05, 0.1, 0.2], "model__max_depth": [None, 4, 8],
                             "model__max_leaf_nodes": [15, 31]},
}


def load_raw(path="pscomppars.csv"):
    if not os.path.exists(path):
        q = f"select {','.join(COLUMNS)} from pscomppars"
        url = ("https://exoplanetarchive.ipac.caltech.edu/TAP/sync?"
               + urllib.parse.urlencode({"query": q, "format": "csv"}))
        destination = os.path.abspath(path)
        os.makedirs(os.path.dirname(destination), exist_ok=True)
        temporary = destination + ".download"
        try:
            with urllib.request.urlopen(url, timeout=60) as response, open(temporary, "wb") as output:
                shutil.copyfileobj(response, output)
            os.replace(temporary, destination)
        except Exception as exc:
            try:
                if os.path.exists(temporary):
                    os.remove(temporary)
            finally:
                raise RuntimeError(
                    "Could not download NASA pscomppars data. Keep the supplied pscomppars.csv "
                    "in the project folder or check your network connection."
                ) from exc
    return pd.read_csv(path, comment="#")


def _spectral(s):
    if isinstance(s, str) and s.strip() and s.strip()[0].upper() in "OBAFGKM":
        return s.strip()[0].upper()
    return np.nan


def prepare(raw, cutoff=1.6):
    """Build the target from radius, then drop radius (leakage guard)."""
    df = raw.dropna(subset=["pl_rade"]).copy()
    df["is_rocky"] = (df["pl_rade"] < cutoff).astype(int)
    df["st_class"] = df["st_spectype"].map(_spectral)
    # Explicitly remove target and known composition proxies even if a future
    # dataset export happens to include them.
    df = df.drop(columns=["pl_rade", "st_spectype", "pl_name", "pl_bmasse", "pl_dens"], errors="ignore")
    assert not {"pl_rade", "pl_bmasse", "pl_dens"} & set(df.columns)
    return df


def make_model(name, params, balanced, seed):
    cw = "balanced" if balanced else None
    if name == "Logistic Regression":
        return LogisticRegression(C=params.get("C", 1.0), max_iter=3000, class_weight=cw)
    if name == "Random Forest":
        return RandomForestClassifier(n_estimators=params.get("n_estimators", 300),
                                      max_depth=params.get("max_depth"),
                                      min_samples_leaf=params.get("min_samples_leaf", 1),
                                      class_weight=cw, n_jobs=1, random_state=seed)
    if name == "HistGradientBoosting":
        return HistGradientBoostingClassifier(learning_rate=params.get("learning_rate", 0.1),
                                              max_depth=params.get("max_depth"),
                                              max_leaf_nodes=params.get("max_leaf_nodes", 31),
                                              class_weight=cw, random_state=seed)
    raise ValueError(f"Unsupported model name: {name!r}")


def make_pipeline(cols, model, imputer="median", scaler="StandardScaler"):
    scalers = {"StandardScaler": StandardScaler(), "MinMaxScaler": MinMaxScaler(),
               "RobustScaler": RobustScaler(), "None": "passthrough"}
    num = [c for c in cols if c not in CATEGORICAL]
    cat = [c for c in cols if c in CATEGORICAL]
    parts = []
    if num:
        parts.append(("num", Pipeline([("imputer", SimpleImputer(strategy=imputer, add_indicator=True)),
                                       ("scaler", scalers[scaler])]), num))
    if cat:
        parts.append(("cat", Pipeline([("imputer", SimpleImputer(strategy="constant", fill_value="missing")),
                                       ("onehot", OneHotEncoder(handle_unknown="infrequent_if_exist",
                                                                min_frequency=10, sparse_output=False))]), cat))
    return Pipeline([("prep", ColumnTransformer(parts)), ("model", model)])


def metrics(y, proba, thr=0.5):
    pred = (proba >= thr).astype(int)
    return {"F1": f1_score(y, pred), "ROC-AUC": roc_auc_score(y, proba),
            "PR-AUC": average_precision_score(y, proba), "Accuracy": accuracy_score(y, pred)}


def train(df, cfg):
    cols = cfg["cols"]
    X, y = df[cols], df["is_rocky"]
    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=cfg["test_size"], stratify=y,
                                          random_state=cfg["seed"])
    pipe = make_pipeline(cols, make_model(cfg["model"], cfg["params"], cfg["balanced"], cfg["seed"]),
                         cfg["imputer"], cfg["scaler"])
    cv = StratifiedKFold(cfg["folds"], shuffle=True, random_state=cfg["seed"])
    # Avoid nested parallelism: the search parallelizes folds/candidates while each
    # RandomForest uses one worker. A small cap is more reliable on student laptops.
    search_jobs = int(cfg.get("n_jobs", 1))
    best = None
    if cfg["tuning"] == "Off":
        cv_f1 = cross_val_score(pipe, Xtr, ytr, cv=cv, scoring="f1", n_jobs=search_jobs).mean()
        pipe.fit(Xtr, ytr)
    else:
        grid = GRIDS[cfg["model"]]
        size = int(np.prod([len(v) for v in grid.values()]))
        if cfg["tuning"] == "RandomizedSearchCV":
            s = RandomizedSearchCV(pipe, grid, n_iter=min(cfg["n_iter"], size), cv=cv, scoring="f1",
                                   n_jobs=search_jobs, random_state=cfg["seed"], refit=True,
                                   error_score="raise", pre_dispatch=search_jobs)
        else:
            s = GridSearchCV(pipe, grid, cv=cv, scoring="f1", n_jobs=search_jobs,
                             refit=True, error_score="raise", pre_dispatch=search_jobs)
        s.fit(Xtr, ytr)
        pipe, cv_f1, best = s.best_estimator_, s.best_score_, s.best_params_
    proba = pipe.predict_proba(Xte)[:, 1]
    return {"pipe": pipe, "cfg": cfg, "cols": cols, "Xte": Xte, "yte": yte, "Xtr": Xtr, "ytr": ytr,
            "proba": proba, "cv_f1": cv_f1, "best": best, "test": metrics(yte, proba)}
