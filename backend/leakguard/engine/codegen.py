"""Write a ready-to-run training script for the fixed dataset."""
from __future__ import annotations

HEADER = '''"""Clean training pipeline, written by LeakGuard.

Save this file next to your data, set DATA_FILE, then run it:
    pip install pandas scikit-learn
    python {file}
"""
import re

import numpy as np
import pandas as pd
from sklearn.compose import make_column_transformer
from sklearn.ensemble import {est}
from sklearn.metrics import {metric_import}
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OrdinalEncoder
{extra_import}
DATA_FILE = {data!r}
TARGET = {target!r}
{consts}
# Columns that passed the audit. Do not add a column before you know when it is recorded.
FEATURES = [
{features}
]

# Removed by the audit:
{removed}

def load(path):
    if path.lower().endswith((".xlsx", ".xlsm")):
        return pd.read_excel(path)
    if path.lower().endswith((".parquet", ".pq")):
        return pd.read_parquet(path)
    with open(path, encoding="utf-8-sig", errors="replace") as f:
        header = re.sub(r'"[^"]*"', "", f.readline())
    return pd.read_csv(path, sep=max(",;\\t|", key=header.count), encoding_errors="replace", low_memory=False)


df = load(DATA_FILE)
df.columns = [str(c).strip() for c in df.columns]
df = df[df[TARGET].notna()].reset_index(drop=True)
{prepare}
X = df[FEATURES].copy()
for c in DATES:
    X[c] = (pd.to_datetime(X[c], errors="coerce", format="mixed", utc=True) - pd.Timestamp("2000-01-01", tz="UTC")).dt.total_seconds() / 86400
text = [c for c in FEATURES if c not in DATES and not pd.api.types.is_numeric_dtype(X[c])]
X[text] = X[text].astype(object).where(X[text].notna(), np.nan).map(lambda v: v if v is np.nan else str(v))
y = {y}

# The encoder is inside the pipeline, so it learns from training rows only.
model = make_pipeline(
    make_column_transformer(
        (OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=np.nan, encoded_missing_value=np.nan), text),
        remainder="passthrough"),
    {est}(random_state=42))

{split}
scores = []
for train, test in parts:
    model.fit(X.iloc[train], y.iloc[train])
    {predict}
print(f"Honest {metric_name}: {{np.mean(scores):.3f}}")
'''


def write_script(result: dict, keep: list[str], file_name: str) -> str:
    task = result["task"]
    kinds = {c["name"]: c["kind"] for c in result["columns"]}
    features = [c for c in keep if kinds.get(c) != "text"]
    dates = [c for c in features if kinds.get(c) == "date"]
    gone = [c for c in result["columns"] if c["name"] not in features]
    consts, prepare, extra = [f"DATES = {dates!r}"], [], ""
    if result["split"] == "time":
        consts.append(f"TIME = {result['time']!r}")
        prepare += ['df[TIME] = pd.to_datetime(df[TIME], errors="coerce", format="mixed", utc=True)',
                    "df = df[df[TIME].notna()].sort_values(TIME, kind=\"stable\").reset_index(drop=True)"]
        split = ("# Train on the past, test on the future.\ncut = df[TIME].iloc[int(len(df) * 0.7)]\n"
                 "parts = [(np.flatnonzero(df[TIME] < cut), np.flatnonzero(df[TIME] >= cut))]\n")
    elif result["split"] == "group":
        consts.append(f"GROUP = {result['group']!r}")
        extra = "from sklearn.model_selection import GroupKFold\n"
        split = "# A group is never in training and testing at the same time.\nparts = GroupKFold(5).split(X, y, df[GROUP].fillna(\"?\").astype(str))\n"
    else:
        extra = "from sklearn.model_selection import GroupKFold\n"
        split = ("# Identical rows stay together.\nkeys = pd.util.hash_pandas_object(X.astype(str), index=False)\n"
                 "parts = GroupKFold(5).split(X, y, keys)\n")
    if task == "binary":
        consts.append(f"POSITIVE = {result['classes'][1]!r}")
        prepare.append('clean = df[TARGET].astype(str).str.replace(r"\\.0$", "", regex=True)')
        y = "(clean == POSITIVE).astype(int)"
        predict = "scores.append(roc_auc_score(y.iloc[test], model.predict_proba(X.iloc[test])[:, 1]))"
    elif task == "multiclass":
        consts.append(f"CLASSES = {result['classes']!r}")
        prepare += ['clean = df[TARGET].astype(str).str.replace(r"\\.0$", "", regex=True)', "df = df[clean.isin(CLASSES)].reset_index(drop=True)"]
        y = 'df[TARGET].astype(str).str.replace(r"\\.0$", "", regex=True)'
        predict = ("p = pd.DataFrame(model.predict_proba(X.iloc[test]), columns=model.classes_)\n"
                   "    truth = y.iloc[test].to_numpy()\n"
                   "    scores.append(np.mean([roc_auc_score(truth == c, p[c]) for c in p if 0 < (truth == c).sum() < len(truth)]))")
    else:
        y = "df[TARGET].astype(float)"
        predict = "scores.append(r2_score(y.iloc[test], model.predict(X.iloc[test])))"
    return HEADER.format(
        file="train_clean.py", est="HistGradientBoostingRegressor" if task == "regression" else "HistGradientBoostingClassifier",
        metric_import="r2_score" if task == "regression" else "roc_auc_score", metric_name="R2" if task == "regression" else "AUC",
        extra_import=extra, data=file_name, target=result["target"], consts="\n".join(consts),
        features="\n".join(f"    {f!r}," for f in features),
        removed="\n".join(f"#   {ascii(c['name'])[1:-1]}: {c['leak_type'] or ('free text' if c['kind'] == 'text' else 'your choice')}" for c in gone) or "#   nothing",
        prepare="\n".join(prepare), y=y, split=split, predict=predict)
