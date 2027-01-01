"""One audit, from a table and the user's answers to a complete report."""
from __future__ import annotations

from collections.abc import Callable

import numpy as np
import pandas as pd

from ..config import MODEL_ROWS, SCAN_ROWS, SEED
from .checks import metric_of, order, scan_column
from .data import DataError, prepare_target, to_time
from .models import evaluate, folds, honest_parts, inputs, row_keys

Progress = Callable[[int, str], None]
SPLIT_TEXT = {
    "time": "Trained on the first 70% of the timeline, tested on the rest",
    "group": "Each group is either in training or in testing, never in both",
    "copies": "Three parts, with identical rows kept together",
    "shuffled": "Three shuffled parts",
}


def _prepare(df: pd.DataFrame, target: str, time_col: str | None, group_col: str | None):
    for role, c in (("target", target), ("time", time_col), ("group", group_col)):
        if c and c not in df.columns:
            raise DataError(f"The {role} column '{c}' is not in this file.")
    chosen = [c for c in (target, time_col, group_col) if c]
    if len(set(chosen)) < len(chosen):
        raise DataError("Target, time and group must be three different columns.")
    y, task, classes, note = prepare_target(df[target])
    df = df.assign(**{target: y})
    df = df[df[target].notna()]
    notes = [note] if note else []
    if time_col:
        t = to_time(df[time_col]) if not pd.api.types.is_numeric_dtype(df[time_col]) else None
        if t is None or t.isna().mean() > 0.05:
            raise DataError(f"'{time_col}' cannot be used as time. Choose a column with dates, or none.")
        if t.isna().any():
            notes.append(f"{int(t.isna().sum())} rows without a readable date were left out.")
        df = df.assign(**{time_col: t})[t.notna()]
    if len(df) < 100:
        raise DataError("Fewer than 100 usable rows remain. Check the target and time columns.")
    if task != "regression" and df[target].value_counts().min() < 10:
        raise DataError("Each outcome needs at least 10 rows.")
    if df[target].nunique() < 2:
        raise DataError("Only one outcome remains after removing unusable rows.")
    return df, task, classes, notes


def _sample(df: pd.DataFrame, n: int, time_col: str | None) -> pd.DataFrame:
    if len(df) > n:
        df = df.sample(n, random_state=SEED)
    if time_col:
        df = df.sort_values(time_col, kind="stable")
    return df.reset_index(drop=True)


def run_audit(df: pd.DataFrame, target: str, time_col: str | None = None, group_col: str | None = None,
              answers: dict[str, str] | None = None, progress: Progress = lambda p, t: None) -> dict:
    progress(4, "Reading your data")
    total = len(df)
    df, task, classes, notes = _prepare(df, target, time_col, group_col)
    scan = _sample(df, SCAN_ROWS, time_col)
    y = scan[target].to_numpy()
    skip = {target, time_col, group_col}
    names = [c for c in scan.columns if c not in skip]
    if not names:
        raise DataError("No input columns are left to check.")

    columns = []
    for i, c in enumerate(names):
        progress(6 + int(44 * i / len(names)), f"Checking {c}")
        columns.append(scan_column(scan[c], y, task, scan[time_col] if time_col else None,
                                   scan[group_col] if group_col else None, {"when": (answers or {}).get(c, "unsure")}))
    columns = order(columns)

    progress(52, "Looking for copies")
    work = _sample(df, MODEL_ROWS, time_col)
    rows = _row_report(scan, names, target, group_col, task)

    leaks = [c["name"] for c in columns if c["verdict"] == "leak"]
    keep = [c["name"] for c in columns if not c["suspect"] and c["leak_type"] != "Identifier"]
    scores, split = compare(work, target, task, names, keep, columns, time_col, group_col, progress)

    progress(96, "Writing the report")
    trust = trust_score(columns, scores, rows)
    return {
        "task": task, "metric": metric_of(task), "classes": classes, "target": target, "time": time_col, "group": group_col,
        "rows": total, "rows_used": len(df), "rows_scanned": len(scan), "rows_modelled": len(work), "notes": notes,
        "outcome": _outcome(df[target].to_numpy(), task, classes),
        "columns": columns, "leaks": leaks, "keep": keep, "row_checks": rows, "scores": scores, "split": split,
        "split_text": SPLIT_TEXT[split], "trust": trust, "actions": actions(columns, rows, time_col, scores),
    }


def compare(df: pd.DataFrame, target: str, task: str, names: list[str], keep: list[str], columns: list[dict],
            time_col: str | None, group_col: str | None, progress: Progress = lambda p, t: None) -> tuple[dict, str]:
    y = df[target].to_numpy()
    X = inputs(df, names)
    shuffled = list(folds(task, y))
    kept = [c for c in keep if c in X.columns]
    progress(56, "Training on everything")
    built = evaluate(X, y, task, shuffled)
    progress(68, "Training without the leaks")
    cleaned = evaluate(X[kept], y, task, shuffled)
    progress(78, "Testing it the honest way")
    parts, split = honest_parts(df, X[kept] if kept else X, y, task, time_col, group_col)
    fixed = evaluate(X[kept], y, task, parts)

    leaks = {c["name"]: c for c in columns if c["suspect"] and c["name"] in X.columns}

    def as_released(Xt: pd.DataFrame, tr: np.ndarray) -> pd.DataFrame:
        """Late cells are still empty. A group average can only use what was known at training time."""
        for name, c in leaks.items():
            if name not in Xt:
                continue
            if c["leak_type"] == "Computed with the future" and group_col and task != "multiclass":
                past = pd.Series(y[tr]).groupby(df[group_col].iloc[tr].astype(object).to_numpy())
                count = next((f for f in c["findings"] if f["check"] == "frozen_average" and "row count" in f["message"]), None)
                Xt[name] = df[group_col].loc[Xt.index].map(past.size() if count else past.mean()).astype("float64")
            else:
                Xt[name] = np.nan if pd.api.types.is_numeric_dtype(Xt[name]) else pd.Series(np.nan, index=Xt.index, dtype=object)
        return Xt

    progress(88, "Simulating the release")
    real = evaluate(X, y, task, parts, as_released)
    return {"built": built, "real": real, "cleaned": cleaned, "fixed": fixed}, split


def rescore(df: pd.DataFrame, result: dict, keep: list[str]) -> dict:
    """Honest score for a column choice the user makes in the fix studio."""
    df, task, _, _ = _prepare(df, result["target"], result["time"], result["group"])
    work = _sample(df, MODEL_ROWS, result["time"])
    X = inputs(work, keep)
    if not X.shape[1]:
        raise DataError("Keep at least one column that is not free text.")
    y = work[result["target"]].to_numpy()
    parts, split = honest_parts(work, X, y, task, result["time"], result["group"])
    out = evaluate(X, y, task, parts)
    if out is None:
        raise DataError("The kept columns are empty in the training part. Keep another column.")
    return {**out, "split_text": SPLIT_TEXT[split]}


def _row_report(df: pd.DataFrame, names: list[str], target: str, group_col: str | None, task: str) -> dict:
    X = df[names]
    keys = row_keys(X)
    copies = int(pd.Series(keys).duplicated(keep="first").sum())
    tr, te = next(iter(folds(task, df[target].to_numpy())))
    shared = float(np.isin(keys[te], keys[tr]).mean())
    out = {"copies": copies, "copies_pct": round(copies / len(df) * 100, 2), "shared_after_shuffle_pct": round(shared * 100, 2), "groups_shared_pct": None}
    if group_col:
        g = df[group_col].astype(object).to_numpy()
        out["groups_shared_pct"] = round(float(pd.Series(g[te]).isin(set(g[tr])).mean() * 100), 1)
        out["groups"] = int(df[group_col].nunique())
    return out


def _outcome(y: np.ndarray, task: str, classes: list[str]) -> list[dict]:
    if task == "regression":
        n, edge = np.histogram(y, bins=12, range=tuple(np.quantile(y, [0.005, 0.995])) if len(np.unique(np.quantile(y, [0.005, 0.995]))) == 2 else None)
        return [{"label": f"{edge[i]:,.4g} to {edge[i + 1]:,.4g}", "rows": int(n[i])} for i in range(len(n))]
    return [{"label": classes[i], "rows": int((y == i).sum())} for i in range(len(classes))]


def trust_score(columns: list[dict], scores: dict, rows: dict) -> dict:
    """100 minus clear deductions, so the number can always be explained."""
    leaks = sum(c["verdict"] == "leak" for c in columns)
    review = sum(c["verdict"] == "review" for c in columns)
    gap = max(0.0, (scores["built"] or {}).get("score", 0) - (scores["fixed"] or {}).get("score", 0)) if scores["built"] and scores["fixed"] else 0.0
    parts = [
        {"label": f"{leaks} leaking column{'' if leaks == 1 else 's'}", "points": -min(60, 25 + 7 * (leaks - 1)) if leaks else 0},
        {"label": f"{review} column{'' if review == 1 else 's'} to review", "points": -min(12, 4 * review)},
        {"label": "Score that disappears after the fix", "points": -min(20, round(gap * 60))},
        {"label": "Copied rows across the split", "points": -min(8, round(rows["shared_after_shuffle_pct"] / 3))},
    ]
    return {"score": max(0, 100 + sum(p["points"] for p in parts)), "parts": parts}


def actions(columns: list[dict], rows: dict, time_col: str | None, scores: dict) -> list[dict]:
    out = []
    drop = [c["name"] for c in columns if c["verdict"] == "leak" and c["leak_type"] != "Computed with the future"]
    redo = [c["name"] for c in columns if c["verdict"] == "leak" and c["leak_type"] == "Computed with the future"]
    ids = [c["name"] for c in columns if c["leak_type"] == "Identifier"]
    ask = [c["name"] for c in columns if c["verdict"] == "review" and c["leak_type"] != "Identifier"]
    unsure = [c["name"] for c in columns if c["when"] == "unsure" and c["verdict"] == "clean"]
    if drop:
        out.append({"title": "Remove the leaking columns", "columns": drop, "text": "They carry information from after the prediction."})
    if redo:
        out.append({"title": "Rebuild the averages", "columns": redo, "text": "Use only rows that came before each prediction."})
    if ids:
        out.append({"title": "Leave out the identifiers", "columns": ids, "text": "A model can memorise them, but they mean nothing for new rows."})
    if ask:
        out.append({"title": "Ask when these are recorded", "columns": ask, "text": "They look very strong. That is fine only if they are known in time. Until then, the strongest are left out."})
    if rows["shared_after_shuffle_pct"] >= 1:
        out.append({"title": "Keep copies together", "columns": [], "text": f"{rows['shared_after_shuffle_pct']:g}% of test rows have an identical row in training after a normal shuffle."})
    if not time_col:
        out.append({"title": "Add a time column if you have one", "columns": [], "text": "Training on the past and testing on the future is the closest thing to real use."})
    if unsure:
        out.append({"title": "Confirm the timing of the clean columns", "columns": unsure[:12], "text": "Statistics cannot see a weak leak. Only you know when these are filled in."})
    if not out:
        out.append({"title": "Nothing to fix", "columns": [], "text": "Every column passed and you confirmed the timing of each one."})
    return out
