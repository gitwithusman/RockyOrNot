# Rocky or Not? — Exoplanet Classification

An end-to-end machine-learning project that classifies exoplanets using a radius-based educational label. It demonstrates data preparation, train/test splitting, preprocessing inside a scikit-learn Pipeline, cross-validated hyperparameter search, held-out evaluation, and saving/loading the fitted Pipeline.

**Scientific limitation:** the target `is_rocky` is a proxy label defined by `pl_rade < 1.6` Earth radii. It is not a direct measurement of planetary composition. Model predictions are educational estimates, not scientific determinations.

## Project files

- `pipeline_core.py` — dataset preparation, feature definitions, preprocessing, estimators, search spaces, and evaluation logic.
- `verify_workflow.py` — runs the reproducible ML workflow and saves the fitted model as `exoplanet_pipeline.joblib`.
- `pscomppars.csv` — included NASA Exoplanet Archive data snapshot.
- `exoplanet_pipeline.joblib` — fitted preprocessing and classification Pipeline.
- `server.py` and `web/` — Flask website and its templates, styles, scripts, and local visual assets.
- `app.py` — Streamlit/Plotly ML lab interface.
- `requirements.txt` — dependencies for the project interfaces.
- `requirements-tested.txt` — tested dependency versions for the ML workflow.
- `Rocky_or_Not_Project_Report.pdf` — project report.
- `file.pptx` — project presentation.

## Setup (Windows PowerShell)

Use Python 3.11–3.13. Open PowerShell in this project folder and run:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

## Run the ML workflow

```powershell
python verify_workflow.py
```

This runs the data split, baseline, preprocessing Pipeline, cross-validated search, held-out test evaluation, and model saving. It writes the run summary to `verification_report.txt`.

## Run the website

```powershell
python server.py
```

Then open `http://127.0.0.1:8000` in your browser.

## Run the Streamlit lab

```powershell
streamlit run app.py
```

Run Streamlit in the same activated virtual environment.
