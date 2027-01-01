"""Repeat the case study: python -m leakguard.case_study.run"""
from __future__ import annotations

import json
import platform
import time

import sklearn

from ..config import CASE_STUDY_FILE
from .constants import COMPANY, TARGETS, TIME_COL
from .experiment import run
from .pipeline import load_data


def main() -> None:
    start = time.time()
    df = load_data()
    print(f"Loaded {len(df):,} complaints")
    out = {"environment": {"python": platform.python_version(), "scikit_learn": sklearn.__version__},
           "dataset": {"rows": len(df), "companies": int(df[COMPANY].nunique()),
                       "start": str(df[TIME_COL].min().date()), "end": str(df[TIME_COL].max().date())}, "targets": {}}
    for t, info in TARGETS.items():
        print(info["label"])
        result, _ = run(df, t)
        out["targets"][t] = {**info, **result}
    CASE_STUDY_FILE.write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(f"Saved in {time.time() - start:.0f} seconds")


if __name__ == "__main__":
    main()
