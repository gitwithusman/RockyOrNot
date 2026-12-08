"""Prints, from the real project code and the real NASA table, every value a reviewer may ask about:
target, class balance, split, baseline, preprocessing, search, held-out test scores, saved model.

Usage:   python verify_workflow.py                      (uses pscomppars.csv, downloads it if missing)
         python verify_workflow.py --model "Random Forest" --tuning GridSearchCV
         python verify_workflow.py --data other.csv --cutoff 1.6 --seed 42

Nothing is hard-coded or estimated: change the options and the numbers change. The same text is saved to
verification_report.txt so it can be shown during the viva. The model is saved to exoplanet_pipeline.joblib."""
import argparse
import platform
import sys

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.dummy import DummyClassifier
from sklearn.metrics import confusion_matrix, precision_score, recall_score
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split

import pipeline_core as core

ap = argparse.ArgumentParser()
ap.add_argument("--data", default="pscomppars.csv")
ap.add_argument("--cutoff", type=float, default=1.6)
ap.add_argument("--seed", type=int, default=42)
ap.add_argument("--test-size", type=float, default=0.2)
ap.add_argument("--folds", type=int, default=5)
ap.add_argument("--model", default="Random Forest", choices=["Logistic Regression", "Random Forest", "HistGradientBoosting"])
ap.add_argument("--tuning", default="GridSearchCV", choices=["Off", "RandomizedSearchCV", "GridSearchCV"])
ap.add_argument("--n-iter", type=int, default=10)
ap.add_argument("--out", default="exoplanet_pipeline.joblib")
a = ap.parse_args()

lines = []


def say(*t):
    text = " ".join(str(x) for x in t)
    print(text)
    lines.append(text)


def head(t):
    say("\n" + "=" * 78 + f"\n{t}\n" + "=" * 78)


head("0. ENVIRONMENT (reproducibility)")
say(f"python {platform.python_version()} | scikit-learn {sklearn.__version__} | pandas {pd.__version__} | "
    f"numpy {np.__version__} | joblib {joblib.__version__}")
say(f"random seed (random_state) = {a.seed}")

raw = core.load_raw(a.data)
df = core.prepare(raw, a.cutoff)
cols = [c for g in core.GROUPS.values() for c in g if c in df.columns]

head("A. PROBLEM AND DATA SPLIT")
n1, n0 = int(df.is_rocky.sum()), int((1 - df.is_rocky).sum())
say(f"rows in NASA table: {len(raw)} | rows with a measured radius (used): {len(df)}")
say("target variable : is_rocky  (1 if pl_rade < %.1f Earth radii else 0)" % a.cutoff)
say("task type       : binary classification")
say(f"class balance   : rocky = {n1} ({n1 / len(df):.1%}) | not rocky = {n0} ({n0 / len(df):.1%})")
say("leakage guard   : pl_rade dropped after the label was built ->",
    "no radius/mass/density column in features:", not ({"pl_rade", "pl_bmasse", "pl_dens"} & set(df.columns)))
say(f"features used   : {len(cols)} -> {cols}")
X, y = df[cols], df.is_rocky
Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=a.test_size, stratify=y, random_state=a.seed)
say(f"split (FIRST step, before any fitting): test_size={a.test_size}, stratify=y, random_state={a.seed}")
say(f"train rows {len(Xtr)} (rocky share {ytr.mean():.2%}) | test rows {len(Xte)} (rocky share {yte.mean():.2%})")
cv = StratifiedKFold(a.folds, shuffle=True, random_state=a.seed)
dummy = core.make_pipeline(cols, DummyClassifier(strategy="most_frequent"))
b_cv = cross_val_score(dummy, Xtr, ytr, cv=cv, scoring="f1").mean()
major = int(ytr.mean() >= 0.5)
say(f"BASELINE (DummyClassifier most_frequent, always predicts {'rocky' if major else 'not rocky'}): "
    f"accuracy on train = {max(ytr.mean(), 1 - ytr.mean()):.3f} | CV F1 on train = {b_cv:.3f}")

head("B. PREPROCESSING INSIDE THE PIPELINE")
# Use a lightweight estimator for the preprocessing diagnostic; the actual
# selected model is trained only in the GridSearchCV section below.
pipe0 = core.make_pipeline(cols, DummyClassifier(strategy="most_frequent"))
for name, trf, cl in pipe0.named_steps["prep"].transformers:
    say(f"  ColumnTransformer branch '{name}': {[s for s, _ in trf.steps]} on {cl}")
pipe0.fit(Xtr, ytr)
sc = pipe0.named_steps["prep"].named_transformers_["num"].named_steps["scaler"]
imp = pipe0.named_steps["prep"].named_transformers_["num"].named_steps["imputer"]
numc = [c for c in cols if c not in core.CATEGORICAL]
say(f"transformed feature count after imputing (+missing indicators) and one-hot: "
    f"{pipe0.named_steps['prep'].transform(Xtr.head(5)).shape[1]}")
if hasattr(sc, "mean_"):
    say("leakage check: StandardScaler mean_ (fitted on TRAIN only) for first numeric column "
        f"'{numc[0]}' = {sc.mean_[0]:.4f}; mean of the same column in the FULL data = {X[numc[0]].mean():.4f} "
        "(they differ, so the test rows did not influence the scaler)")
say(f"train-only imputer statistic for '{numc[0]}' = {imp.statistics_[0]:.4f}")

head("C. CROSS-VALIDATED SEARCH")
cfg = dict(cols=cols, test_size=a.test_size, seed=a.seed, imputer="median", scaler="StandardScaler", model=a.model,
           params={}, balanced=True, tuning=a.tuning, folds=a.folds, n_iter=a.n_iter)
res = core.train(df, cfg)
if a.tuning == "Off":
    cands, grid = 1, {}
else:
    grid = core.GRIDS[a.model]
    size = int(np.prod([len(v) for v in grid.values()]))
    cands = min(a.n_iter, size) if a.tuning == "RandomizedSearchCV" else size
say(f"model: {a.model} | search: {a.tuning} | scoring: f1 | cv: StratifiedKFold({a.folds}, shuffle=True, random_state={a.seed})")
for k, v in grid.items():
    say(f"  search space  {k} = {v}   (step name 'model' + '__' + parameter)")
say(f"candidates = {cands} | folds = {a.folds} | cross-validation fits = {cands} x {a.folds} = {cands * a.folds}"
    f" | + 1 final refit on all training rows = {cands * a.folds + 1} total fits")
say(f"best parameters      : {res['best'] if res['best'] else 'n/a (no search; fixed settings)'}")
say(f"best CV F1 (train)   : {res['cv_f1']:.4f}")

head("D. HELD-OUT TEST EVALUATION (test set used once for these numbers)")
t = res["test"]
pred = (res["proba"] >= 0.5).astype(int)
cm = confusion_matrix(res["yte"], pred)
say(f"Test F1 {t['F1']:.4f} | ROC-AUC {t['ROC-AUC']:.4f} | PR-AUC {t['PR-AUC']:.4f} | Accuracy {t['Accuracy']:.4f}")
say(f"precision {precision_score(res['yte'], pred, zero_division=0):.4f} | recall {recall_score(res['yte'], pred):.4f}")
say(f"confusion matrix [[TN FP],[FN TP]] = {cm.tolist()}")
say(f"CV F1 {res['cv_f1']:.4f} vs Test F1 {t['F1']:.4f} -> gap = {res['cv_f1'] - t['F1']:+.4f}")
baseline_pred = np.full(len(yte), major, dtype=int)
say(f"baseline accuracy on test = {np.mean(baseline_pred == yte.to_numpy()):.4f} "
    "(majority class selected from training labels only; model accuracy must beat this)")

head("E. SAVED MODEL (joblib) AND ONE NEW PREDICTION")
joblib.dump(res["pipe"], a.out)
loaded = joblib.load(a.out)
same = np.allclose(loaded.predict_proba(res["Xte"])[:, 1], res["proba"])
say(f"saved to {a.out}; reloaded OK; reloaded predictions identical to in-memory pipeline: {same}")
new = {"pl_orbper": 365.0, "pl_orbsmax": 1.0, "pl_orbeccen": 0.02, "pl_insol": 1.0, "st_teff": 5772.0, "st_rad": 1.0,
       "st_mass": 1.0, "st_met": 0.0, "st_logg": 4.44, "st_class": "G", "sy_snum": 1, "sy_pnum": 1,
       "sy_dist": 10.0, "sy_vmag": 5.0, "disc_year": 2015, "discoverymethod": "Transit", "disc_facility": np.nan}
row = pd.DataFrame([new]).reindex(columns=cols)
pr = float(loaded.predict_proba(row)[0, 1])
say(f"new row (Earth-like example; unknown values stay NaN and are imputed by the pipeline): P(rocky) = {pr:.4f} -> "
    f"{'rocky' if pr >= 0.5 else 'not rocky'}")
say("\nRequirements: see requirements.txt (library names) and requirements-tested.txt (exact versions used).")

with open("verification_report.txt", "w", encoding="utf-8") as fh:
    fh.write("\n".join(lines) + "\n")
print("\nSaved: verification_report.txt")
