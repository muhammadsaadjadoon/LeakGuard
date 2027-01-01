"""The leakage checks. Each one is a small function that can be tested on its own."""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.metrics import r2_score, roc_auc_score
from sklearn.model_selection import KFold, StratifiedKFold

from .data import is_text, kind, to_time

LIMITS = {
    "auc": {"warn": 0.80, "fail": 0.95}, "r2": {"warn": 0.75, "fail": 0.95},
    "pure_values": {"warn": 0.10, "fail": 0.50},
    "gap_auc": {"warn": 0.70, "fail": 0.90}, "gap_r2": {"warn": 0.30, "fail": 0.75},
    "frozen_average": {"warn": 0.50, "fail": 0.98},
    "dated_later": {"warn": 0.01, "fail": 0.50},
}

CHECKS = [
    {"id": "availability", "name": "Known in time", "question": "Is it known when the prediction is made?",
     "how": "You answer this one. A column that is filled in later always fails."},
    {"id": "single_power", "name": "Too good alone", "question": "Can this column predict the target by itself?",
     "how": "One column at a time predicts rows it has not seen. An AUC or R² of 0.95 fails."},
    {"id": "pure_values", "name": "Gives the answer away", "question": "Does one value always mean the same outcome?",
     "how": "Looks for values where 99% of rows share an outcome. Covering half of those outcomes fails."},
    {"id": "missing_signal", "name": "Telling gaps", "question": "Does an empty cell reveal the outcome?",
     "how": "Predicts the target only from empty or filled."},
    {"id": "frozen_average", "name": "Average from the future", "question": "Was a group average computed over all rows?",
     "how": "A look-back average changes over time. One that never changes and matches the full-table average fails."},
    {"id": "dated_later", "name": "Dated later", "question": "Is this date after the prediction?",
     "how": "Compares each date with your time column. Later dates in half of the rows fail."},
    {"id": "id_like", "name": "Hidden row number", "question": "Is it only an identifier?",
     "how": "Almost every value is unique and has no meaning for new rows."},
]


def metric_of(task: str) -> str:
    return "r2" if task == "regression" else "auc"


def score(task: str, y: np.ndarray, p: np.ndarray) -> float:
    """AUC for classes, R squared for numbers. Never below the no-skill level."""
    if task == "regression":
        return float(max(r2_score(y, p), 0.0))
    if task == "binary":
        return float(roc_auc_score(y, p))
    present = np.unique(y).astype(int)
    parts = [roc_auc_score(y == k, p[:, k]) for k in present if 0 < (y == k).sum() < len(y)]
    return float(np.mean(parts))


def folds(task: str, y: np.ndarray, k: int = 3):
    s = KFold(k, shuffle=True, random_state=0) if task == "regression" else StratifiedKFold(k, shuffle=True, random_state=0)
    return s.split(np.zeros(len(y)), y)


def codes(s: pd.Series, bins: int = 60) -> np.ndarray:
    """Any column as integer codes. An empty cell gets its own code."""
    if pd.api.types.is_datetime64_any_dtype(s):
        s = (s - pd.Timestamp("2000-01-01")).dt.total_seconds()
    if pd.api.types.is_numeric_dtype(s):
        x = s.astype("float64")
        if x.nunique() > bins:
            x = pd.qcut(x, bins, labels=False, duplicates="drop")
        return pd.factorize(x)[0] + 1
    return pd.factorize(s.astype(object))[0] + 1


def power(code: np.ndarray, y: np.ndarray, task: str) -> float:
    """Held-out score of one column, from a smoothed target average per value."""
    base = 0.0 if task == "regression" else 0.5
    if len(np.unique(code)) < 2:
        return base
    size = int(code.max()) + 1
    out = []
    for tr, te in folds(task, y):
        n = np.bincount(code[tr], minlength=size)
        if task == "multiclass":
            p = np.empty((len(te), int(y.max()) + 1))
            for k in range(p.shape[1]):
                hit = (y[tr] == k).astype(float)
                p[:, k] = ((np.bincount(code[tr], weights=hit, minlength=size) + 10 * hit.mean()) / (n + 10))[code[te]]
        else:
            p = ((np.bincount(code[tr], weights=y[tr], minlength=size) + 5 * y[tr].mean()) / (n + 5))[code[te]]
        out.append(score(task, y[te], p))
    return float(max(np.mean(out), base))


def curve_power(x: np.ndarray, y: np.ndarray) -> float:
    """R squared of a number against a number: a straight line, or a curve through the nearest training points.

    Binning alone is too coarse for small files. A column that is only the target in other units must reach 1.0.
    """
    ok = np.isfinite(x)
    if ok.sum() < 60 or np.ptp(x[ok]) == 0:
        return 0.0
    line, curve = [], []
    for tr, te in folds("regression", y):
        a, b = tr[ok[tr]], te[ok[te]]
        p, q = np.full(len(te), y[tr].mean()), np.full(len(te), y[tr].mean())
        scale = x[a].std() or 1.0
        k = np.polyfit((x[a] - x[a].mean()) / scale, y[a], 1)
        p[ok[te]] = np.polyval(k, (x[b] - x[a].mean()) / scale)
        ux, inv = np.unique(x[a], return_inverse=True)
        q[ok[te]] = np.interp(x[b], ux, np.bincount(inv, weights=y[a]) / np.bincount(inv))
        line.append(r2_score(y[te], p))
        curve.append(r2_score(y[te], q))
    return float(max(np.mean(line), np.mean(curve), 0.0))


def pure_share(s: pd.Series, y: np.ndarray, task: str) -> float:
    """Share of the less common outcomes that sit in values which always mean one outcome."""
    n_values = s.nunique()
    if task == "regression" or n_values > min(2000, 0.5 * len(s)):
        return 0.0
    code, _ = pd.factorize(s.astype(object))
    ok = code >= 0
    if not ok.any():
        return 0.0
    common = np.bincount(y.astype(int)).argmax()
    size, caught = code.max() + 1, 0.0
    n = np.bincount(code[ok], minlength=size)
    for k in np.unique(y):
        if k == common:
            continue
        hit = np.bincount(code[ok], weights=(y[ok] == k).astype(float), minlength=size)
        caught += hit[(n >= 10) & (hit / np.maximum(n, 1) >= 0.99)].sum()
    return float(caught / max((y != common).sum(), 1))


def frozen_average(s: pd.Series, y: np.ndarray, group: pd.Series, task: str) -> tuple[float, str]:
    """How closely a column follows a per-group statistic of the FULL table. 0 when it changes inside a group."""
    if not pd.api.types.is_numeric_dtype(s) or s.nunique() <= 5:
        return 0.0, ""
    g = pd.DataFrame({"v": s.astype("float64"), "y": y, "g": group.astype(object)}).dropna()
    a = g.groupby("g").agg(k=("v", "nunique"), v=("v", "first"), mean=("y", "mean"), n=("y", "size"))
    a = a[a.n >= 5]
    if len(a) < 10 or (a.k == 1).mean() < 0.99:
        return 0.0, ""
    found = {"row count": a.v.corr(a.n)}
    if task != "multiclass":
        found["average outcome"] = a.v.corr(a["mean"])
    name = max(found, key=lambda k: abs(np.nan_to_num(found[k])))
    return float(abs(np.nan_to_num(found[name]))), name


def id_like(s: pd.Series) -> bool:
    if pd.api.types.is_float_dtype(s) and not (s.dropna() % 1 == 0).all():
        return False
    if pd.api.types.is_datetime64_any_dtype(s) or kind(s) in {"text", "date"}:
        return False
    v = s.dropna()
    if not len(v) or v.nunique() / len(v) < 0.99:
        return False
    if is_text(s):
        return True
    # Whole numbers count as IDs when they are packed closely or carry an id-like name.
    dense = (v.max() - v.min() + 1) <= 50 * len(v)
    return bool(dense or str(s.name).lower().endswith("id") or str(s.name).lower().startswith("id"))


def profile(s: pd.Series, y: np.ndarray, task: str, top: int = 7) -> list[dict]:
    """Outcome per value or range, for the detail panel. For classes: share of the least common class."""
    if task == "multiclass":
        rare = np.bincount(y.astype(int)).argmin() if len(np.unique(y)) else 0
        y = (y == rare).astype(float)
    d = pd.DataFrame({"y": y})
    order = None
    if pd.api.types.is_datetime64_any_dtype(s):
        d["v"] = s.dt.to_period("Y").astype(str).where(s.notna(), None).to_numpy()
    elif pd.api.types.is_numeric_dtype(s) and s.nunique() > 10:
        cut = pd.qcut(s.astype("float64"), 6, duplicates="drop")
        low = float(s.min())
        order = [f"{max(i.left, low):,.4g} to {i.right:,.4g}" for i in cut.cat.categories]
        d["v"] = pd.Series(cut.cat.codes.to_numpy()).map(dict(enumerate(order))).to_numpy()
    else:
        d["v"] = s.astype(object).to_numpy()
    d["v"] = d.v.where(d.v.notna(), "(empty)").astype(str)
    a = d.groupby("v").y.agg(["size", "mean"])
    if order:
        a = a.reindex([*dict.fromkeys(order), *(["(empty)"] if "(empty)" in a.index else [])]).dropna()
    else:
        a = a.sort_values("size", ascending=False).head(top)
    return [{"value": str(i)[:90], "rows": int(r["size"]), "mean": round(float(r["mean"]), 4)} for i, r in a.iterrows()]


def _level(v: float, limit: str) -> str:
    return "fail" if v >= LIMITS[limit]["fail"] else "warn" if v >= LIMITS[limit]["warn"] else "pass"


def scan_column(s: pd.Series, y: np.ndarray, task: str, time: pd.Series | None = None, group: pd.Series | None = None,
                answer: dict | None = None) -> dict:
    """Run every check on one column. `answer` is {"when": before|after|unsure, "why": optional text}."""
    when = (answer or {}).get("when", "unsure")
    why = (answer or {}).get("why")
    metric, name = metric_of(task), "R²" if task == "regression" else "AUC"
    found: list[dict] = []

    def add(check: str, status: str, value: float | None, message: str) -> None:
        found.append({"check": check, "status": status, "value": None if value is None else round(float(value), 4), "message": message})

    add("availability", {"before": "pass", "after": "fail"}.get(when, "none"), None, why or {
        "before": "You said it is known before the prediction.", "after": "You said it is filled in after the prediction."}.get(
        when, "Not answered. Is it known before the prediction?"))

    as_time = to_time(s) if kind(s) == "date" else None
    values = as_time if as_time is not None else s
    ident = id_like(s)
    strength = power(codes(values), y, task) if not (ident and is_text(s)) else (0.0 if task == "regression" else 0.5)
    if task == "regression" and not ident and pd.api.types.is_numeric_dtype(values):
        strength = max(strength, curve_power(values.astype("float64").to_numpy(), y))
    add("single_power", _level(strength, metric), strength, f"{name} {strength:.3f} with this column alone.")
    if task == "regression":
        add("pure_values", "none", None, "Only used when the target has classes.")
    else:
        pure = pure_share(s, y, task)
        add("pure_values", _level(pure, "pure_values"), pure, f"{pure:.0%} of the less common outcomes sit in values that always mean one outcome.")
    gap = power(s.isna().to_numpy().astype(int), y, task)
    add("missing_signal", _level(gap, f"gap_{metric}"), gap, f"{name} {gap:.3f} from empty or filled alone." if s.isna().any() else "No empty cells.")
    if group is not None:
        f, what = frozen_average(s, y, group, task)
        level = _level(f, "frozen_average")
        add("frozen_average", level, f, {
            "fail": f"Never changes inside a group and matches the full-table {what} ({f:.2f}).",
            "warn": f"Never changes inside a group and follows its {what} ({f:.2f}). It may include later rows."}.get(level, "Does not follow a full-table group statistic."))
    else:
        add("frozen_average", "none", None, "Needs a group column, such as customer or company.")
    if as_time is not None and time is not None:
        late = float((as_time > time).mean())
        add("dated_later", _level(late, "dated_later"), late, f"{late:.0%} of rows have a date after the prediction.")
    else:
        add("dated_later", "none", None, "Needs a date in this column and a time column.")
    add("id_like", "warn" if ident else "pass", None, "Almost every value is unique." if ident else "Not an identifier.")

    status = {f["check"]: f["status"] for f in found}
    evidence = [k for k, v in status.items() if v == "fail" and k != "availability"]
    doubt = [k for k, v in status.items() if v == "warn"]
    statistics = "leak" if evidence else "review" if doubt else "clean"
    if when == "after" or "dated_later" in evidence or "frozen_average" in evidence:
        verdict = "leak"  # a later date or a full-table average cannot be known in time, whatever the answer was
    elif when == "before":
        verdict = "review" if evidence or ident else "clean"
    else:
        verdict = statistics

    leak_type = fix = None
    if verdict != "clean":
        if "frozen_average" in evidence or (status["frozen_average"] == "warn" and not evidence and when != "after"):
            leak_type, fix = "Computed with the future", "Recompute it for each row from earlier rows only."
        elif status["dated_later"] == "fail" or (status["dated_later"] == "warn" and when != "before"):
            leak_type, fix = "Known too late", "Remove the column. Its date is after the prediction."
        elif ident and not evidence and when != "after":
            leak_type, fix = "Identifier", "Remove it. An ID has no meaning for new rows."
        elif "missing_signal" in evidence:
            leak_type, fix = "Telling gaps", "Remove it, or find out when this cell is filled in."
        elif evidence:
            leak_type, fix = "Answer in the inputs", "Remove it, or prove that it is recorded before the outcome."
        elif when == "after":
            leak_type, fix = "Known too late", "Remove it. It is still empty when the prediction is made."
        else:
            leak_type, fix = "Very strong column", "Find out when it is recorded. Keep it only if that is before the outcome."
    if when == "before" and verdict == "review" and evidence:
        fix = "You said it is known in time, but it gives the target away. Check once more when it is recorded. It is left out until you switch it on."
    floor = 0.0 if task == "regression" else 0.5
    return {
        "suspect": verdict == "leak" or bool(evidence), "name": str(s.name), "kind": kind(s), "verdict": verdict, "when": when, "leak_type": leak_type, "fix": fix,
        "score": round(strength, 4), "strength": round((strength - floor) / (1 - floor), 4),
        "missing_pct": round(float(s.isna().mean() * 100), 1), "unique": int(s.nunique()), "statistics_only": statistics,
        "findings": found, "profile": profile(values, y, task),
    }


RANK = {"leak": 0, "review": 1, "clean": 2}


def order(columns: list[dict]) -> list[dict]:
    return sorted(columns, key=lambda r: (RANK[r["verdict"]], -r["strength"], r["name"]))
