"""Create data/complaints.parquet from the full BankPulse dataset.

Usage: python scripts/prepare_data.py path/to/bankpulse_dataset/data/complaints.parquet

Keeps every row. Drops the long complaint text, which this project does not need,
so the file is small enough for a normal Git repository.
"""
import sys
from pathlib import Path

import pandas as pd

DROP = ["narrative", "narrative_missing_reason", "narrative_is_template", "product_original",
        "zip3", "year", "form_version", "split", "narrative_max_amount_usd",
        "is_older_american", "is_servicemember"]

if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    out = Path(__file__).resolve().parents[1] / "data" / "complaints.parquet"
    df = pd.read_parquet(sys.argv[1]).drop(columns=DROP)
    df.to_parquet(out, compression="zstd", index=False)
    print(f"{len(df):,} rows, {df.shape[1]} columns, {out.stat().st_size / 1e6:.1f} MB -> {out}")
