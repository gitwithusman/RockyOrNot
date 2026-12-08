import io

import joblib
import numpy as np
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st
from sklearn.base import clone
from sklearn.inspection import permutation_importance
from sklearn.metrics import precision_recall_curve, roc_curve
from sklearn.model_selection import StratifiedKFold, cross_validate

import pipeline_core as core

st.set_page_config(page_title="Rocky or Not? Exoplanet ML Pipeline", page_icon="🪐", layout="wide")
st.markdown("""<style>
.block-container{padding-top:2rem;max-width:1250px}
div[data-testid="stMetric"]{background:rgba(120,140,170,.12);border:1px solid rgba(120,140,170,.3);
border-radius:10px;padding:12px 16px}
.hint{color:#8a99b0;font-size:.9rem;margin:-4px 0 12px 0}
</style>""", unsafe_allow_html=True)


def caption(t):
    st.markdown(f'<div class="hint">{t}</div>', unsafe_allow_html=True)


@st.cache_data(show_spinner="Downloading planets from NASA...")
def get_raw():
    return core.load_raw()


@st.cache_data
def get_df(cutoff):
    return core.prepare(get_raw(), cutoff)


# ---------------- Sidebar: pipeline settings ----------------
sb = st.sidebar
sb.title("Pipeline settings")
sb.caption("Change anything here, then press Train in the 'Build your pipeline' tab.")
cutoff = sb.slider("Rocky cutoff radius (Earth radii)", 1.0, 4.0, 1.6, 0.1,
                   help="Planets smaller than this count as rocky.")
test_size = sb.slider("Test set size", 0.10, 0.40, 0.20, 0.05)
seed = int(sb.number_input("Random seed", 0, 9999, 42))
sb.subheader("Preprocessing")
imputer = sb.selectbox("Fill missing numbers with", ["median", "mean", "most_frequent"])
scaler = sb.selectbox("Scale numbers with", ["StandardScaler", "MinMaxScaler", "RobustScaler", "None"])
groups = sb.multiselect("Feature groups", list(core.GROUPS), default=list(core.GROUPS),
                        help="The detection group describes HOW a planet was found, not the planet itself.")
sb.subheader("Model")
model_name = sb.selectbox("Model", ["Logistic Regression", "Random Forest", "HistGradientBoosting"], index=1)
balanced = sb.checkbox("Balance class weights", value=True)
params = {}
if model_name == "Logistic Regression":
    params["C"] = sb.select_slider("C (regularization strength)", [0.01, 0.1, 1.0, 10.0, 100.0], 1.0)
elif model_name == "Random Forest":
    params["n_estimators"] = sb.slider("Trees", 50, 600, 300, 50)
    d = sb.slider("Max depth (0 = unlimited)", 0, 30, 0)
    params["max_depth"] = d or None
    params["min_samples_leaf"] = sb.slider("Min samples per leaf", 1, 20, 1)
else:
    params["learning_rate"] = sb.select_slider("Learning rate", [0.03, 0.05, 0.1, 0.2, 0.3], 0.1)
    d = sb.slider("Max depth (0 = unlimited)", 0, 12, 0)
    params["max_depth"] = d or None
    params["max_leaf_nodes"] = sb.slider("Max leaves", 8, 128, 31)
sb.subheader("Tuning")
tuning = sb.radio("Hyperparameter search", ["Off", "RandomizedSearchCV", "GridSearchCV"])
folds = sb.slider("Cross-validation folds", 3, 10, 5)
n_iter = sb.slider("Random search iterations", 3, 40, 10) if tuning == "RandomizedSearchCV" else 10

# ---------------- Data ----------------
try:
    df = get_df(cutoff)
except Exception as e:
    st.error(f"Could not load the NASA data ({e}). Download the pscomppars table as 'pscomppars.csv' "
             "into this folder and refresh.")
    st.stop()

cols = [c for g in groups for c in core.GROUPS[g] if c in df.columns]
cfg = dict(cols=cols, test_size=test_size, seed=seed, imputer=imputer, scaler=scaler, model=model_name,
           params=params, balanced=balanced, tuning=tuning, folds=folds, n_iter=n_iter)
n_rocky, n_other = int(df.is_rocky.sum()), int((1 - df.is_rocky).sum())

st.title("🪐 Rocky or Not?")
st.markdown("**Can a star and its orbit alone reveal whether a planet is rocky?** "
            "An end-to-end scikit-learn pipeline on NASA's exoplanet catalog, with every step adjustable.")

tabs = st.tabs(["Overview", "Explore the data", "Build your pipeline", "Compare models",
                "Why does it predict that?", "Try a planet"])

# ---------------- Tab 1 ----------------
with tabs[0]:
    c = st.columns(4)
    c[0].metric("Planets used", f"{len(df):,}")
    c[1].metric("Rocky", f"{n_rocky:,}", f"{n_rocky / len(df):.0%}", delta_color="off")
    c[2].metric("Not rocky", f"{n_other:,}", f"{n_other / len(df):.0%}", delta_color="off")
    c[3].metric("Rocky means", f"< {cutoff} R⊕")
    left, right = st.columns([1, 1])
    with left:
        st.subheader("The idea")
        st.markdown(
            "- **Data:** NASA Exoplanet Archive, composite planet table.\n"
            "- **Target:** rocky if the planet's radius is under the cutoff. The radius is used only to make "
            "this label, then deleted from the features, so the model never sees it.\n"
            "- **Features:** orbit and star properties, plus how the planet was discovered.\n"
            "- **Goal:** build a leak-free pipeline, and measure how much of the skill comes from real physics "
            "versus telescope bias.")
        st.subheader("The pipeline, step by step")
        st.markdown(
            "1. **Split first.** The test set is locked away before anything is learned.\n"
            "2. **Clean inside the pipeline.** Imputing, scaling and encoding are fit on training data only.\n"
            "3. **Compare models** with cross-validation.\n"
            "4. **Tune** the chosen model with a cross-validated search.\n"
            "5. **Test once** on the held-out planets.\n"
            "6. **Check for bias** by removing the detection features.")
    with right:
        miss = (df.drop(columns="is_rocky").isna().mean() * 100).sort_values().tail(12)
        fig = px.bar(miss, orientation="h", title="Missing values by column (%)",
                     labels={"value": "% missing", "index": ""})
        fig.update_layout(showlegend=False, height=420, margin=dict(l=0, r=0, t=40, b=0))
        st.plotly_chart(fig, width="stretch")
        caption("Real data has gaps. The pipeline fills them in using only the training planets.")

# ---------------- Tab 2 ----------------
with tabs[1]:
    st.subheader("Explore the planets")
    methods = sorted(df.discoverymethod.dropna().unique())
    f1, f2 = st.columns(2)
    sel = f1.multiselect("Discovery methods", methods, default=methods)
    yr = f2.slider("Discovery year", int(df.disc_year.min()), int(df.disc_year.max()),
                   (int(df.disc_year.min()), int(df.disc_year.max())))
    sub = df[df.discoverymethod.isin(sel) & df.disc_year.between(*yr)].copy()
    sub["class"] = np.where(sub.is_rocky == 1, "rocky", "not rocky")
    nums = [c for c in sub.columns if c not in core.CATEGORICAL + ["is_rocky", "class"]]
    a, b, lg = st.columns([2, 2, 1])
    xv = a.selectbox("X axis", nums, index=nums.index("pl_orbper") if "pl_orbper" in nums else 0,
                     format_func=lambda c: core.LABELS.get(c, c))
    yv = b.selectbox("Y axis", nums, index=nums.index("st_teff") if "st_teff" in nums else 1,
                     format_func=lambda c: core.LABELS.get(c, c))
    logx = lg.checkbox("Log X"); logy = lg.checkbox("Log Y")
    fig = px.scatter(sub, x=xv, y=yv, color="class", log_x=logx, log_y=logy, opacity=.6,
                     color_discrete_map={"rocky": "#1e9aa3", "not rocky": "#7b6bd0"},
                     hover_data=["discoverymethod", "disc_year"],
                     labels={xv: core.LABELS.get(xv, xv), yv: core.LABELS.get(yv, yv)})
    fig.update_layout(height=480, margin=dict(t=20))
    st.plotly_chart(fig, width="stretch")
    caption("Each dot is a planet. Look for regions where one color dominates: that is what a model can learn.")
    share = sub.groupby("discoverymethod").is_rocky.agg(["mean", "count"]).reset_index()
    fig = px.bar(share, x="discoverymethod", y="mean", hover_data=["count"],
                 title="Rocky share by discovery method (selection bias)",
                 labels={"mean": "share that is rocky", "discoverymethod": ""})
    st.plotly_chart(fig, width="stretch")
    caption("Each method finds different kinds of planets. A model could cheat by learning the method, not the physics.")

# ---------------- Tab 3 ----------------
with tabs[2]:
    st.subheader("Build and train your pipeline")
    st.write(f"**{model_name}** on **{len(cols)}** features | imputer **{imputer}** | scaler **{scaler}** | "
             f"tuning **{tuning}** | test size **{test_size:.0%}**")
    problem = None
    if not cols:
        problem = "Pick at least one feature group in the sidebar."
    elif min(n_rocky, n_other) < max(30, folds * 3):
        problem = (f"With a cutoff of {cutoff} R⊕ one class has only {min(n_rocky, n_other)} planets. "
                   "Move the cutoff slider so both classes have enough planets.")
    if problem:
        st.warning(problem)
    if st.button("Train pipeline", type="primary", disabled=bool(problem), key="train"):
        with st.spinner("Training... tuning can take a minute."):
            st.session_state["res"] = core.train(df, cfg)
    res = st.session_state.get("res")
    if res:
        r, t = res, res["test"]
        c = st.columns(5)
        c[0].metric("CV F1 (train)", f"{r['cv_f1']:.3f}")
        c[1].metric("Test F1", f"{t['F1']:.3f}")
        c[2].metric("Test ROC-AUC", f"{t['ROC-AUC']:.3f}")
        c[3].metric("Test PR-AUC", f"{t['PR-AUC']:.3f}")
        c[4].metric("Test accuracy", f"{t['Accuracy']:.3f}")
        caption("CV F1 comes from the training planets only. Test scores come from planets the model never saw. "
                "If they are close, the model generalizes.")
        if r["best"]:
            st.write("**Best settings found:**", {k.replace("model__", ""): v for k, v in r["best"].items()})
        thr = st.slider("Decision threshold (probability needed to call a planet rocky)", 0.05, 0.95, 0.5, 0.05)
        yt, pr = r["yte"].values, r["proba"]
        pred = (pr >= thr).astype(int)
        m = core.metrics(r["yte"], pr, thr)
        cm = np.array([[((yt == 0) & (pred == 0)).sum(), ((yt == 0) & (pred == 1)).sum()],
                       [((yt == 1) & (pred == 0)).sum(), ((yt == 1) & (pred == 1)).sum()]])
        k1, k2, k3 = st.columns(3)
        fig = px.imshow(cm, text_auto=True, x=["Predicted not rocky", "Predicted rocky"],
                        y=["Actually not rocky", "Actually rocky"], color_continuous_scale="Teal",
                        title=f"Confusion matrix (F1 = {m['F1']:.3f})")
        fig.update_layout(coloraxis_showscale=False, height=360)
        k1.plotly_chart(fig, width="stretch")
        fpr, tpr, _ = roc_curve(yt, pr)
        fig = go.Figure([go.Scatter(x=fpr, y=tpr, name="model"),
                         go.Scatter(x=[0, 1], y=[0, 1], line=dict(dash="dash"), name="chance")])
        fig.update_layout(title=f"ROC curve (AUC {t['ROC-AUC']:.3f})", xaxis_title="false positive rate",
                          yaxis_title="true positive rate", height=360, showlegend=False)
        k2.plotly_chart(fig, width="stretch")
        p, rc, _ = precision_recall_curve(yt, pr)
        fig = go.Figure(go.Scatter(x=rc, y=p))
        fig.update_layout(title=f"Precision-recall (AP {t['PR-AUC']:.3f})", xaxis_title="recall",
                          yaxis_title="precision", height=360)
        k3.plotly_chart(fig, width="stretch")
        caption("Raise the threshold to be pickier about calling a planet rocky; lower it to catch more rocky planets.")
        b1, b2 = st.columns(2)
        if b1.button("Save this run to history", key="save"):
            row = {"model": model_name, "tuning": tuning, "features": len(cols), "imputer": imputer,
                   "scaler": scaler, "cutoff": cutoff, **{k: round(v, 3) for k, v in t.items()}}
            st.session_state.setdefault("hist", []).append(row)
            st.success("Saved. See the Compare models tab.")
        buf = io.BytesIO(); joblib.dump(r["pipe"], buf)
        b2.download_button("Download trained pipeline (.joblib)", buf.getvalue(), "exoplanet_pipeline.joblib")
    else:
        st.info("Set your options in the sidebar, then press **Train pipeline**.")

# ---------------- Tab 4 ----------------
with tabs[3]:
    st.subheader("Compare models")
    st.write("Runs a dummy baseline and all three models with cross-validation on the training planets, "
             "using your current preprocessing and feature choices.")
    if st.button("Compare all models", key="compare", disabled=not cols):
        Xtr, _, ytr, _ = core.train_test_split(df[cols], df.is_rocky, test_size=test_size,
                                               stratify=df.is_rocky, random_state=seed)
        cv = StratifiedKFold(folds, shuffle=True, random_state=seed)
        rows = []
        prog = st.progress(0.0)
        names = ["Dummy (baseline)", "Logistic Regression", "Random Forest", "HistGradientBoosting"]
        for i, nm in enumerate(names):
            mdl = core.make_model(nm, {}, balanced, seed)
            res_cv = cross_validate(core.make_pipeline(cols, mdl, imputer, scaler), Xtr, ytr, cv=cv,
                                    scoring=["f1", "roc_auc", "average_precision"], n_jobs=-1)
            rows.append({"model": nm, "F1": res_cv["test_f1"].mean(), "ROC-AUC": res_cv["test_roc_auc"].mean(),
                         "PR-AUC": res_cv["test_average_precision"].mean()})
            prog.progress((i + 1) / len(names))
        st.session_state["cmp"] = pd.DataFrame(rows).round(3)
    if "cmp" in st.session_state:
        tb = st.session_state["cmp"]
        st.dataframe(tb.style.highlight_max(subset=["F1", "ROC-AUC", "PR-AUC"], color="#1e7f86"),
                     width="stretch", hide_index=True)
        fig = px.bar(tb.melt("model", var_name="metric", value_name="score"), x="model", y="score",
                     color="metric", barmode="group", title="Cross-validated scores")
        st.plotly_chart(fig, width="stretch")
        caption("The dummy model always guesses the majority class. Any real model must clearly beat it.")
    if st.session_state.get("hist"):
        st.subheader("Saved runs")
        h = pd.DataFrame(st.session_state["hist"])
        st.dataframe(h, width="stretch", hide_index=True)
        st.download_button("Download history (CSV)", h.to_csv(index=False), "run_history.csv", "text/csv")

# ---------------- Tab 5 ----------------
with tabs[4]:
    st.subheader("Why does it predict that?")
    res = st.session_state.get("res")
    if not res:
        st.info("Train a pipeline first (tab 3).")
    else:
        reps = st.slider("Shuffles per feature (more = steadier)", 3, 20, 8)
        pi = permutation_importance(res["pipe"], res["Xte"], res["yte"], scoring="average_precision",
                                    n_repeats=reps, random_state=seed, n_jobs=-1)
        imp = pd.DataFrame({"feature": [core.LABELS.get(c, c) for c in res["Xte"].columns],
                            "drop": pi.importances_mean, "std": pi.importances_std}).sort_values("drop")
        fig = px.bar(imp, x="drop", y="feature", orientation="h", error_x="std",
                     title="Permutation importance (test set)", labels={"drop": "drop in PR-AUC when shuffled"})
        fig.update_layout(height=max(320, 28 * len(imp)))
        st.plotly_chart(fig, width="stretch")
        caption("Each feature is scrambled on the test planets. A big score drop means the model depends on it.")
        st.subheader("Bias ablation")
        st.write("Retrain the same model with and without the detection features "
                 "(method, facility, year, brightness, distance).")
        if st.button("Run bias ablation", key="ablate"):
            full = res["cols"]
            phys = [c for c in full if c not in core.BIAS]
            if len(phys) == len(full):
                st.warning("Your feature set has no detection features. Add the detection group in the sidebar and retrain.")
            elif not phys:
                st.warning("Removing detection features would leave nothing to train on.")
            else:
                base = res["pipe"].named_steps["model"]
                out = {}
                for nm, cs in [("With detection features", full), ("Physics only", phys)]:
                    p = core.make_pipeline(cs, clone(base), res["cfg"]["imputer"], res["cfg"]["scaler"])
                    p.fit(res["Xtr"][cs], res["ytr"])
                    out[nm] = core.metrics(res["yte"], p.predict_proba(res["Xte"][cs])[:, 1])
                st.session_state["abl"] = pd.DataFrame(out).T.round(3).reset_index(names="feature set")
        if "abl" in st.session_state:
            ab = st.session_state["abl"]
            st.dataframe(ab, width="stretch", hide_index=True)
            fig = px.bar(ab.melt("feature set", ["F1", "ROC-AUC", "PR-AUC"], "metric", "score"),
                         x="feature set", y="score", color="metric", barmode="group")
            st.plotly_chart(fig, width="stretch")
            gap = ab.loc[0, "ROC-AUC"] - ab.loc[1, "ROC-AUC"]
            if gap > 0.03:
                msg = (f"Removing detection features drops ROC-AUC by {gap:.3f}, so part of the model's skill "
                       "comes from how planets were found, not from planet physics.")
            elif gap < -0.03:
                msg = f"Surprisingly, physics-only scores {-gap:.3f} higher: the detection features added noise."
            else:
                msg = (f"ROC-AUC changes by only {gap:.3f}, so the model's skill comes mostly from star and orbit "
                       "physics rather than detection bias.")
            st.success(msg)

# ---------------- Tab 6 ----------------
PRESETS = {
    "Earth-like": dict(pl_orbper=365.0, pl_orbsmax=1.0, pl_orbeccen=0.02, pl_insol=1.0, st_teff=5772.0,
                       st_rad=1.0, st_mass=1.0, st_met=0.0, st_logg=4.44, st_class="G", sy_snum=1.0,
                       sy_pnum=1.0, sy_dist=10.0, sy_vmag=5.0, disc_year=2015.0),
    "Hot Jupiter": dict(pl_orbper=3.0, pl_orbsmax=0.04, pl_orbeccen=0.0, pl_insol=1500.0, st_teff=6000.0,
                        st_rad=1.2, st_mass=1.1, st_met=0.2, st_logg=4.3, st_class="G", sy_snum=1.0,
                        sy_pnum=1.0, sy_dist=150.0, sy_vmag=11.0, disc_year=2010.0, discoverymethod="Transit"),
    "Sub-Neptune": dict(pl_orbper=12.0, pl_orbsmax=0.1, pl_orbeccen=0.05, pl_insol=40.0, st_teff=5200.0,
                        st_rad=0.9, st_mass=0.9, st_met=0.0, st_logg=4.5, st_class="K", sy_snum=1.0,
                        sy_pnum=3.0, sy_dist=100.0, sy_vmag=12.0, disc_year=2016.0, discoverymethod="Transit"),
}


def apply_preset(name):
    for c, v in PRESETS[name].items():
        if f"in_{c}" in st.session_state or c in st.session_state.get("_cols", []):
            st.session_state[f"in_{c}"] = v
            st.session_state[f"unk_{c}"] = False


with tabs[5]:
    st.subheader("Try a planet")
    res = st.session_state.get("res")
    if not res:
        st.info("Train a pipeline first (tab 3). Then describe a star and orbit here and the model will guess.")
    else:
        st.session_state["_cols"] = res["cols"]
        st.write("Quick examples:")
        pc = st.columns(3)
        for i, nm in enumerate(PRESETS):
            pc[i].button(nm, on_click=apply_preset, args=(nm,), key=f"pre_{nm}", width="stretch")
        row, grid = {}, st.columns(4)
        for i, c in enumerate(res["cols"]):
            with grid[i % 4]:
                lab = core.LABELS.get(c, c)
                if c in core.CATEGORICAL:
                    opts = ["unknown"] + sorted(df[c].dropna().unique())
                    if st.session_state.get(f"in_{c}", "unknown") not in opts:
                        st.session_state[f"in_{c}"] = "unknown"
                    v = st.selectbox(lab, opts, key=f"in_{c}")
                    row[c] = np.nan if v == "unknown" else v
                else:
                    med = float(df[c].median()) if df[c].notna().any() else 0.0
                    if f"in_{c}" in st.session_state:
                        v = st.number_input(lab, key=f"in_{c}", format="%.4f")
                    else:
                        v = st.number_input(lab, value=med, key=f"in_{c}", format="%.4f")
                    unk = st.checkbox("unknown", key=f"unk_{c}")
                    row[c] = np.nan if unk else v
        if st.button("Predict", type="primary", key="predict"):
            pr = float(res["pipe"].predict_proba(pd.DataFrame([row])[res["cols"]])[0, 1])
            st.progress(pr, text=f"Probability rocky: {pr:.0%}")
            (st.success if pr >= .5 else st.info)(
                f"The model says this planet is **{'rocky' if pr >= .5 else 'not rocky'}** "
                f"({pr:.0%} rocky, {1 - pr:.0%} not rocky).")
            caption("Fields marked unknown are filled in by the pipeline's imputer, exactly as during training.")
