"""Read the user's file and prepare it for an audit."""
from __future__ import annotations

import io
import re
import warnings
from pathlib import Path

import numpy as np
import pandas as pd

from ..config import MAX_COLUMNS


class DataError(ValueError):
    """A problem the user can fix. The message is shown as it is."""


POSITIVE = {"1", "yes", "true", "y", "t", "positive", "fraud", "default", "churn", "churned"}
LATE_WORDS = re.compile(
    r"result|outcome|status|clos(e|ed|ing)|resol|respon|repl(y|ied)|final|_end|end_|cancel|reason|refund|settle|discharg|"
    r"approv|reject|decision|actual|after|post_|exit|complet|deliver|return|recover|collect|penalt|late_fee|last_", re.I)


def read_table(name: str, raw: bytes) -> pd.DataFrame:
    """CSV, TSV, Excel or Parquet to a DataFrame, with messages a person can act on."""
    if not raw.strip():
        raise DataError("The file is empty.")
    ext = Path(name).suffix.lower()
    if ext in {".parquet", ".pq"}:
        try:
            df = pd.read_parquet(io.BytesIO(raw))
        except Exception as e:
            raise DataError("This Parquet file could not be read. It may be damaged.") from e
    elif ext in {".xlsx", ".xlsm"}:
        try:
            df = pd.read_excel(io.BytesIO(raw))
        except Exception as e:
            raise DataError("This Excel file could not be read. Open it, save it again as .xlsx and retry.") from e
    elif ext in {".csv", ".tsv", ".txt", ""}:
        df = _read_text(raw)
    else:
        raise DataError(f"Files of type {ext} are not supported. Use CSV, Excel (.xlsx) or Parquet.")
    return tidy(df)


def separator(header: str) -> str:
    """The delimiter that appears most often in the header, outside quotes."""
    return max(",;\t|", key=re.sub(r'"[^"]*"', "", header).count)


def _read_text(raw: bytes) -> pd.DataFrame:
    if b"\x00" in raw[:4096]:
        raise DataError("This does not look like a CSV file. Export your table as CSV and try again.")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", errors="replace")
    try:
        return pd.read_csv(io.StringIO(text), sep=separator(text.split("\n", 1)[0]), low_memory=False)
    except (pd.errors.ParserError, pd.errors.EmptyDataError) as e:
        raise DataError("The rows do not line up with the header. Check for missing quotes or commas.") from e


def tidy(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df.columns = [str(c).strip() or f"column_{i + 1}" for i, c in enumerate(df.columns)]
    dup = df.columns[df.columns.duplicated()]
    if len(dup):
        raise DataError(f"Two columns have the same name: {dup[0]}. Rename one of them.")
    df = df.dropna(axis=1, how="all").dropna(axis=0, how="all").reset_index(drop=True)
    if df.shape[1] < 2:
        raise DataError("The file needs at least two columns: a target and one input.")
    if df.shape[1] > MAX_COLUMNS:
        raise DataError(f"The file has {df.shape[1]} columns. The limit is {MAX_COLUMNS}.")
    if len(df) < 100:
        raise DataError(f"The file has {len(df)} row{'' if len(df) == 1 else 's'}. At least 100 are needed for a reliable audit.")
    for c in df.columns:
        s = df[c]
        if isinstance(s.dtype, pd.CategoricalDtype) or not (
                pd.api.types.is_numeric_dtype(s) or pd.api.types.is_datetime64_any_dtype(s)):
            v = s.astype(object).where(s.notna(), None)
            kinds = {type(x) for x in v if x is not None}
            df[c] = v if kinds <= {str} else v.map(lambda x: x if x is None else str(x))
        elif pd.api.types.is_extension_array_dtype(s) and not pd.api.types.is_datetime64_any_dtype(s):
            df[c] = s.astype("float64")
        elif isinstance(s.dtype, pd.DatetimeTZDtype):
            df[c] = s.dt.tz_convert("UTC").dt.tz_localize(None)
        elif pd.api.types.is_float_dtype(s):
            df[c] = s.replace([np.inf, -np.inf], np.nan)
    return df


def is_text(s: pd.Series) -> bool:
    return not (pd.api.types.is_numeric_dtype(s) or pd.api.types.is_datetime64_any_dtype(s))


def to_time(s: pd.Series) -> pd.Series:
    if pd.api.types.is_datetime64_any_dtype(s):
        return s
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return pd.to_datetime(s, errors="coerce", format="mixed", utc=True).dt.tz_localize(None)


def looks_like_time(s: pd.Series) -> bool:
    if pd.api.types.is_datetime64_any_dtype(s):
        return True
    if not is_text(s) or s.nunique() < 10:
        return False
    head = s.dropna().head(200).astype(str)
    if not head.str.contains(r"\d{1,4}[-/.: ]\d{1,2}|\d{1,2} [A-Za-z]{3}|[A-Za-z]{3} \d{1,2}").mean() > 0.9:
        return False
    return bool(to_time(head).notna().mean() > 0.95)


def kind(s: pd.Series) -> str:
    if looks_like_time(s):
        return "date"
    if not is_text(s):
        return "number"
    v = s.dropna().astype(str)
    return "text" if len(v) and v.str.len().mean() > 40 else "category"


def describe(df: pd.DataFrame) -> dict:
    """What the setup screen needs: columns, sensible defaults and a preview."""
    cols = []
    for c in df.columns:
        s, n, k = df[c], int(df[c].nunique()), kind(df[c])
        cols.append({
            "name": c, "kind": k, "unique": n, "missing_pct": round(float(s.isna().mean() * 100), 1),
            "can_be_target": (2 <= n <= 20) or (k == "number" and n > 20),
            "can_be_time": k == "date",
            "can_be_group": k != "date" and 10 <= n <= 0.5 * len(df) and k != "text",
            "maybe_late": bool(LATE_WORDS.search(c)),
        })
    head = df.head(6).astype(object).where(df.head(6).notna(), None)
    preview = [[None if v is None else str(v)[:80] for v in row] for row in head.itertuples(index=False)]
    usable = [c for c in cols if c["can_be_target"]]
    hint = re.compile(r"target|label|^y$|churn|default|fraud|got_|^is_|price|sales?$|amount$", re.I)
    ranked = sorted(usable, key=lambda c: (not hint.search(c["name"]), c["unique"] != 2, -cols.index(c)))
    target = ranked[0]["name"] if ranked else None
    groups = [c for c in cols if c["can_be_group"] and c["kind"] == "category" and c["name"] != target]
    named = [c for c in groups if re.search(r"company|customer|client|user|group|account|patient|store|seller|city|area|hood", c["name"], re.I)]
    group = named[0]["name"] if named else None
    return {"rows": len(df), "columns": cols, "preview": preview,
            "suggested": {"target": target, "time": next((c["name"] for c in cols if c["can_be_time"]), None), "group": group}}


def prepare_target(s: pd.Series) -> tuple[pd.Series, str, list[str], str]:
    """Return a numeric target, the task, the class names and a note."""
    n = s.nunique()
    if n < 2:
        raise DataError(f"'{s.name}' has only one value, so there is nothing to predict.")
    if n == 2:
        values = sorted(s.dropna().unique(), key=str)
        named = [v for v in values if str(v).strip().lower().removesuffix(".0") in POSITIVE]
        pos = named[0] if len(named) == 1 else values[1]
        neg = values[0] if pos == values[1] else values[1]
        return (s == pos).astype("float64").where(s.notna()), "binary", [_label(neg), _label(pos)], ""
    if not is_text(s) and n > 20:
        return s.astype("float64"), "regression", [], ""
    if n > 20:
        raise DataError(f"'{s.name}' has {n} different text values. A target needs at most 20 classes, or numbers.")
    count = s.value_counts()
    keep = count[count >= 10].index
    if len(keep) < 2:
        raise DataError("At least two classes need 10 rows or more.")
    names = sorted(keep, key=str)
    note = f"{len(count) - len(keep)} classes with fewer than 10 rows were left out." if len(keep) < len(count) else ""
    return s.map({v: float(i) for i, v in enumerate(names)}).astype("float64"), "multiclass", [_label(v) for v in names], note


def _label(v: object) -> str:
    return str(int(v)) if isinstance(v, (float, np.floating)) and float(v).is_integer() else str(v)
