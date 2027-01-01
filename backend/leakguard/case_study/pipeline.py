"""Data loading, the deliberately leaky features, the honest split and the models."""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.compose import make_column_transformer
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline, make_pipeline
from sklearn.preprocessing import OrdinalEncoder

from ..config import SEED
from .constants import COMPANY, DATA_FILE, EMBARGO_DAYS, TEMPLATE, TEST_START, TIME_COL
from .contract import check_features


def load_data() -> pd.DataFrame:
    if not DATA_FILE.exists():
        raise FileNotFoundError(f"Dataset not found at {DATA_FILE}. See data/README.md.")
    df = pd.read_parquet(DATA_FILE)
    for c in df.select_dtypes("category"):
        df[c] = df[c].astype(object).where(df[c].notna(), np.nan)
    df["narrative_words"] = df.narrative_words.astype("float64")
    return df


def add_alltime_features(df: pd.DataFrame, target: str) -> pd.DataFrame:
    """THE MISTAKE, on purpose: group statistics over the whole table, before any split.

    Each row sees its own answer and everything that happened later.
    """
    g = df.groupby(COMPANY)[target]
    return df.assign(company_target_rate_alltime=g.transform("mean"),
                     company_volume_alltime=g.transform("size").astype("int64"))


def random_split(df: pd.DataFrame, target: str, test_size: int) -> tuple[pd.DataFrame, pd.DataFrame]:
    """The common mistake for time-ordered data: shuffle, then split."""
    return train_test_split(df, test_size=test_size, random_state=SEED, stratify=df[target])


def honest_split(df: pd.DataFrame, test_start: str = TEST_START, embargo_days: int = EMBARGO_DAYS):
    """Past for training, future for testing, with an embargo and no shared text templates."""
    start = pd.Timestamp(test_start)
    test = df[df[TIME_COL] >= start]
    past = df[df[TIME_COL] < start]
    train = past[past[TIME_COL] < start - pd.Timedelta(days=embargo_days)]
    shared = train[TEMPLATE].notna() & train[TEMPLATE].isin(set(test[TEMPLATE].dropna()))
    info = {"embargoed": len(past) - len(train), "shared_templates": int(shared.sum()),
            "train_end": str(train[TIME_COL].max().date()), "test_start": str(start.date())}
    return train[~shared], test, info


def make_model(df: pd.DataFrame, columns: list[str], guard: bool = True) -> Pipeline:
    """Encoder and model in one Pipeline, so everything is fitted on training rows only.

    With guard=True, columns that are not cleared by the contract are refused.
    """
    if guard:
        check_features(columns)
    cat = [c for c in columns if not (pd.api.types.is_numeric_dtype(df[c]) or pd.api.types.is_bool_dtype(df[c]))]
    num = [c for c in columns if c not in cat]
    encode = make_column_transformer(
        (OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=np.nan, encoded_missing_value=np.nan), cat),
        ("passthrough", num))
    return make_pipeline(encode, HistGradientBoostingClassifier(max_iter=150, learning_rate=0.07, random_state=SEED))
