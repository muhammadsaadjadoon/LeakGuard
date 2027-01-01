"""Run audits in the background and keep files tidy."""
from __future__ import annotations

import datetime as dt
import logging
import secrets
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
from sqlalchemy import delete, select, update

from .config import GUEST_DAYS, STORAGE
from .db import Audit, Dataset, Login, SessionLocal, User, now
from .engine.audit import run_audit
from .engine.data import DataError

log = logging.getLogger("leakguard")
FILES = STORAGE / "files"
FILES.mkdir(parents=True, exist_ok=True)
_pool: ThreadPoolExecutor | None = None


def open_pool() -> None:
    global _pool
    _pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="audit")


def close_pool() -> None:
    if _pool:
        _pool.shutdown(wait=False, cancel_futures=True)


def new_id() -> str:
    return secrets.token_hex(8)


def file_of(dataset_id: str) -> Path:
    return FILES / f"{dataset_id}.parquet"


def load(dataset_id: str) -> pd.DataFrame:
    f = file_of(dataset_id)
    if not f.exists():
        raise DataError("The file behind this audit is gone. Upload it again.")
    df = pd.read_parquet(f)
    for c in df.columns:
        if not pd.api.types.is_numeric_dtype(df[c]) and not pd.api.types.is_datetime64_any_dtype(df[c]):
            df[c] = df[c].astype(object).where(df[c].notna(), None)
    return df


def start(audit_id: str) -> None:
    assert _pool, "the server has not started"
    _pool.submit(_run, audit_id)


def _run(audit_id: str) -> None:
    def save(**values) -> None:
        with SessionLocal() as db:
            db.execute(update(Audit).where(Audit.id == audit_id).values(**values))
            db.commit()

    with SessionLocal() as db:
        a = db.get(Audit, audit_id)
        if not a:
            return
        dataset_id, setup = a.dataset_id, a.setup
    try:
        r = run_audit(load(dataset_id), setup["target"], setup.get("time"), setup.get("group"), setup.get("answers"),
                      lambda p, text: save(progress=p, step=text))
        s = r["scores"]
        summary = {
            "trust": r["trust"]["score"], "leaks": len(r["leaks"]), "review": sum(c["verdict"] == "review" for c in r["columns"]),
            "columns": len(r["columns"]), "rows": r["rows"], "metric": r["metric"], "task": r["task"], "target": r["target"],
            "built": s["built"] and s["built"]["score"], "real": s["real"] and s["real"]["score"], "fixed": s["fixed"] and s["fixed"]["score"],
            "types": pd.Series([c["leak_type"] for c in r["columns"] if c["verdict"] == "leak"], dtype=object).value_counts().to_dict(),
        }
        save(status="done", progress=100, step="Finished", result=r, summary=summary, keep=r["keep"])
    except DataError as e:
        save(status="failed", step=str(e)[:200])
    except Exception:
        log.exception("Audit %s failed", audit_id)
        save(status="failed", step="Something in this file could not be processed. Check the target and time columns, then run it again.")


def drop_dataset(dataset_id: str) -> None:
    file_of(dataset_id).unlink(missing_ok=True)


def tidy_up() -> None:
    """On start: close interrupted audits, remove old guests, expired logins and unused files."""
    with SessionLocal() as db:
        db.execute(update(Audit).where(Audit.status == "running").values(status="failed", step="The server stopped during this audit. Run it again."))
        db.execute(delete(Login).where(Login.expires < now()))
        db.execute(delete(User).where(User.is_guest, User.created < now() - dt.timedelta(days=GUEST_DAYS)))
        used = select(Audit.dataset_id)
        db.execute(delete(Dataset).where(Dataset.id.not_in(used), Dataset.created < now() - dt.timedelta(days=1)))
        db.commit()
        known = set(db.scalars(select(Dataset.id)))
    for f in FILES.glob("*.parquet"):
        if f.stem not in known:
            f.unlink(missing_ok=True)
