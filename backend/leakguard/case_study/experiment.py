"""Before/after experiment: remove one kind of leak at a time and measure each step."""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.inspection import permutation_importance
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score, roc_curve

from ..config import SEED
from ..engine.checks import order, scan_column
from .constants import COMPANY, TEMPLATE, TEST_START, TIME_COL
from .contract import ALL_TIME, ANSWERS, CONTRACT, SAFE
from .pipeline import add_alltime_features, honest_split, make_model, random_split

LEAKY = SAFE + ANSWERS + ALL_TIME

STEPS = [
    {"id": "leaky", "name": "First version", "removed": None,
     "detail": "Every column goes in. Rows are shuffled before the split."},
    {"id": "no_answers", "name": "Late columns removed", "removed": "Answer in the inputs, known too late, identifier",
     "detail": "The six columns that are written later, or only number the rows, are gone."},
    {"id": "no_future", "name": "Look-back averages", "removed": "Computed with the future",
     "detail": "Company averages now use only earlier, finished complaints."},
    {"id": "honest", "name": "Split by time", "removed": "Shuffled split",
     "detail": "Train on the past, test on 2025 and later, with a 60-day gap and no shared texts."},
]


def group_overlap(train_groups: pd.Series, test_groups: pd.Series) -> dict:
    """Test rows whose group (for example a copied text) is also in the training set."""
    hit = test_groups.dropna().isin(set(train_groups.dropna()))
    return {"rows": int(hit.sum()), "pct_of_test": round(float(hit.sum() / max(len(test_groups), 1) * 100), 2)}


def top_share_precision(y: np.ndarray, p: np.ndarray, share: float = 0.05) -> float:
    k = max(1, int(len(p) * share))
    return float(y[np.argsort(-p, kind="stable")[:k]].mean())


def metrics(y: np.ndarray, p: np.ndarray, boot: int = 200) -> dict:
    rng = np.random.default_rng(SEED)
    aucs = []
    for _ in range(boot):
        i = rng.integers(0, len(y), len(y))
        if 0 < y[i].sum() < len(i):
            aucs.append(roc_auc_score(y[i], p[i]))
    lo, hi = np.percentile(aucs, [2.5, 97.5])
    return {"auc": round(float(roc_auc_score(y, p)), 4), "auc_low": round(float(lo), 4), "auc_high": round(float(hi), 4),
            "pr_auc": round(float(average_precision_score(y, p)), 4), "brier": round(float(brier_score_loss(y, p)), 4),
            "precision_top5": round(top_share_precision(y, p), 4), "base_rate": round(float(y.mean()), 4)}


def roc_points(y: np.ndarray, p: np.ndarray, n: int = 80) -> list[list[float]]:
    fpr, tpr, _ = roc_curve(y, p)
    grid = np.linspace(0, 1, n) ** 1.6
    return [[0.0, 0.0]] + [[round(float(x), 4), round(float(v), 4)] for x, v in zip(grid, np.interp(grid, fpr, tpr))]


def importance(model, X: pd.DataFrame, y: pd.Series, n: int = 12_000) -> list[dict]:
    """AUC lost when one column is shuffled."""
    s = X.sample(min(n, len(X)), random_state=SEED)
    r = permutation_importance(model, s, y.loc[s.index], scoring="roc_auc", n_repeats=3, random_state=SEED)
    out = [{"column": c, "drop": round(float(max(v, 0)), 4)} for c, v in zip(X.columns, r.importances_mean)]
    return sorted(out, key=lambda d: -d["drop"])[:8]


def as_seen_in_production(test: pd.DataFrame) -> pd.DataFrame:
    """At prediction time the late columns are still empty."""
    out = test.copy()
    for c in ANSWERS:
        if not CONTRACT[c].is_safe:
            numeric = pd.api.types.is_numeric_dtype(out[c])
            out[c] = np.nan if numeric else pd.Series(np.nan, index=out.index, dtype=object)
    return out


def run(raw: pd.DataFrame, target: str, log=print) -> tuple[dict, dict]:
    df = add_alltime_features(raw, target)
    train, test, split_info = honest_split(df)
    r_train, r_test = random_split(df, target, len(test))
    y_r, y_t = r_test[target].to_numpy(), test[target].to_numpy()

    log("  scanning columns")
    y_all = df[target].to_numpy().astype(float)
    columns = order([
        {**scan_column(df[c], y_all, "binary", df[TIME_COL], df[COMPANY],
                       {"when": "before" if CONTRACT[c].is_safe else "after", "why": CONTRACT[c].why}),
         "stage": CONTRACT[c].stage} for c in LEAKY])

    log("  training the four steps")
    plan = {"leaky": (LEAKY, r_train, r_test, y_r), "no_answers": (SAFE + ALL_TIME, r_train, r_test, y_r),
            "no_future": (SAFE, r_train, r_test, y_r), "honest": (SAFE, train, test, y_t)}
    steps, models, roc, imp = [], {}, {}, {}
    for s in STEPS:
        cols, tr, te, y = plan[s["id"]]
        m = make_model(df, cols, guard=cols is SAFE).fit(tr[cols], tr[target])
        p = m.predict_proba(te[cols])[:, 1]
        steps.append({**s, **metrics(y, p), "columns": len(cols), "train_rows": len(tr), "test_rows": len(te)})
        if s["id"] in ("leaky", "honest"):
            models[s["id"]], roc[s["id"]] = m, roc_points(y, p)
            imp[s["id"]] = importance(m, te[cols], te[target])
        log(f"    {s['name']}: AUC {steps[-1]['auc']}")

    log("  simulating the leaky model after release")
    # Everything known before the release goes into training, exactly as a leaky team would do.
    # All-time averages are frozen at the release date. New companies have no average yet.
    before = raw[raw[TIME_COL] < pd.Timestamp(TEST_START)]
    pre = add_alltime_features(before, target)
    prod_model = make_model(df, LEAKY, guard=False).fit(pre[LEAKY], pre[target])
    g = before.groupby(COMPANY)[target]
    live = as_seen_in_production(test)
    live["company_target_rate_alltime"] = live[COMPANY].map(g.mean())
    live["company_volume_alltime"] = live[COMPANY].map(g.size()).astype(float)
    p_live = prod_model.predict_proba(live[LEAKY])[:, 1]
    production = {**metrics(y_t, p_live), "roc": roc_points(y_t, p_live)}
    log(f"    in production: AUC {production['auc']}")

    past = df[df[TIME_COL] < pd.Timestamp(TEST_START)]
    overlap = {"random": group_overlap(r_train[TEMPLATE], r_test[TEMPLATE]),
               "time_only": group_overlap(past[TEMPLATE], test[TEMPLATE]),
               "honest": group_overlap(train[TEMPLATE], test[TEMPLATE])}
    future_rows = {"random": round(float((r_train[TIME_COL] > r_test[TIME_COL].median()).mean() * 100), 1), "honest": 0.0}
    result = {"columns": columns, "steps": steps, "production": production, "roc": roc, "importance": imp,
              "split": {**split_info, "train_rows": len(train), "test_rows": len(test), "overlap": overlap,
                        "train_rows_later_than_median_test": future_rows},
              "positive_rate": round(float(df[target].mean()), 4)}
    return result, models
