"""Compare a training file with a test file."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .checks import id_like
from .data import DataError, looks_like_time, to_time
from .models import row_keys


def check_split(train: pd.DataFrame, test: pd.DataFrame) -> dict:
    shared = [c for c in train.columns if c in test.columns]
    if len(shared) < 2:
        raise DataError("The two files share fewer than two column names. Upload a training and a test file of the same table.")
    a, b = train[shared], test[shared]
    # The same number can be read as 1 in one file and 1.0 in the other.
    both = pd.concat([a, b], ignore_index=True)
    for c in shared:
        if not pd.api.types.is_datetime64_any_dtype(both[c]):
            n = pd.to_numeric(both[c], errors="coerce")
            both[c] = n if n.notna().sum() == both[c].notna().sum() else both[c].astype(object).where(both[c].notna(), None).map(lambda v: v if v is None else str(v))
    a, b = both.iloc[:len(a)].reset_index(drop=True), both.iloc[len(a):].reset_index(drop=True)
    ka, kb = row_keys(a), row_keys(b)
    hit = np.isin(kb, ka)
    ids = []
    for c in shared:
        if id_like(a[c]) or str(c).lower().endswith("id"):
            n = int(b[c].dropna().isin(set(a[c].dropna())).sum())
            ids.append({"column": c, "shared": n, "pct": round(n / len(b) * 100, 2)})
    times = []
    for c in shared:
        if looks_like_time(train[c]) and looks_like_time(test[c]):
            ta, tb = to_time(train[c]).dropna(), to_time(test[c]).dropna()
            if len(ta) and len(tb):
                late = float((ta >= tb.min()).mean())
                times.append({"column": c, "train_start": str(ta.min().date()), "train_end": str(ta.max().date()),
                              "test_start": str(tb.min().date()), "test_end": str(tb.max().date()), "train_after_test_start_pct": round(late * 100, 1)})
    head = b[hit].head(5).astype(object).where(b[hit].head(5).notna(), None)
    problems = int(hit.any()) + sum(i["shared"] > 0 for i in ids) + sum(t["train_after_test_start_pct"] > 0 for t in times)
    return {
        "train_rows": len(train), "test_rows": len(test), "shared_columns": len(shared),
        "only_train": [c for c in train.columns if c not in test.columns], "only_test": [c for c in test.columns if c not in train.columns],
        "copies": int(hit.sum()), "copies_pct": round(float(hit.mean() * 100), 2),
        "ids": sorted(ids, key=lambda i: -i["shared"]), "times": times, "problems": problems,
        "example_columns": shared[:7], "examples": [[None if v is None else str(v)[:60] for v in r[:7]] for r in head.itertuples(index=False)],
    }
