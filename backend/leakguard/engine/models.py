"""Comparison models: what the data promises, and what it would really deliver."""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.compose import make_column_transformer
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OrdinalEncoder

from ..config import SEED
from .checks import folds, score
from .data import is_text, kind, to_time


def inputs(df: pd.DataFrame, columns: list[str]) -> pd.DataFrame:
    """Columns in a form the model accepts: dates as days, text as text, free text left out."""
    out = {}
    for c in columns:
        s, k = df[c], kind(df[c])
        if k == "text":
            continue
        if k == "date":
            out[c] = (to_time(s) - pd.Timestamp("2000-01-01")).dt.total_seconds() / 86400
        elif is_text(s):
            out[c] = s.astype(object).where(s.notna(), np.nan)
        else:
            out[c] = s.astype("float64")
    return pd.DataFrame(out, index=df.index)


def model(X: pd.DataFrame, task: str):
    text = [c for c in X.columns if is_text(X[c])]
    est = HistGradientBoostingRegressor if task == "regression" else HistGradientBoostingClassifier
    return make_pipeline(
        make_column_transformer(
            (OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=np.nan, encoded_missing_value=np.nan), text),
            remainder="passthrough"),
        est(max_iter=90, learning_rate=0.08, random_state=SEED))


def row_keys(X: pd.DataFrame) -> np.ndarray:
    return pd.util.hash_pandas_object(X.astype(object).where(X.notna(), "∅").astype(str), index=False).to_numpy()


def honest_parts(df: pd.DataFrame, X: pd.DataFrame, y: np.ndarray, task: str, time_col: str | None, group_col: str | None):
    """Train and test rows the way real use works. Returns the parts and a plain description."""
    if time_col:
        k = int(len(X) * 0.7)
        t = df[time_col].to_numpy()
        k = int(np.searchsorted(t, t[k], side="left")) or k  # never split one moment in two
        tr, te = np.arange(k), np.arange(k, len(X))
        keys = row_keys(X)
        tr = tr[~np.isin(keys[tr], keys[te])]
        if len(tr) >= 50 and _usable(task, y, tr, te):
            return [(tr, te)], "time"
    if group_col and df[group_col].nunique() >= 3:
        g = df[group_col].astype(object).where(df[group_col].notna(), "∅").astype(str).to_numpy()
        parts = list(GroupKFold(3).split(X, y, g))
        if all(_usable(task, y, a, b) for a, b in parts):
            return parts, "group"
    parts = list(GroupKFold(3).split(X, y, row_keys(X))) if len(np.unique(row_keys(X))) >= 3 else []
    if parts and all(_usable(task, y, a, b) for a, b in parts):
        return parts, "copies"
    return list(folds(task, y)), "shuffled"


def _usable(task: str, y: np.ndarray, tr: np.ndarray, te: np.ndarray) -> bool:
    if len(te) < 20:
        return False
    return task == "regression" or (set(np.unique(y[te])) <= set(np.unique(y[tr])) and len(np.unique(y[te])) > 1)


def evaluate(X: pd.DataFrame, y: np.ndarray, task: str, parts, change_test=None) -> dict | None:
    """Average held-out score, with the lowest and highest part. `change_test(X_te, tr)` edits the test rows."""
    X = X.loc[:, X.notna().any()]
    if not X.shape[1]:
        return None
    out = []
    for tr, te in parts:
        # A column can be empty in the training part only. The model needs at least one value.
        cols = [c for c in X.columns if X[c].iloc[tr].notna().any()]
        if not cols:
            return None
        Xt = X[cols].iloc[te]
        if change_test:
            Xt = change_test(Xt.copy(), tr)
        m = model(X[cols], task).fit(X[cols].iloc[tr], y[tr])
        if task == "regression":
            p = m.predict(Xt)
        elif task == "binary":
            p = m.predict_proba(Xt)[:, 1]
        else:
            p = np.zeros((len(te), int(y.max()) + 1))
            p[:, m.classes_.astype(int)] = m.predict_proba(Xt)
        out.append(score(task, y[te], p))
    return {"score": round(float(np.mean(out)), 4), "low": round(min(out), 4), "high": round(max(out), 4), "parts": len(out), "columns": X.shape[1]}
