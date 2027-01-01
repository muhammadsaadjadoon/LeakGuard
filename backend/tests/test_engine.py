"""The engine must catch planted leaks and must not blame honest columns."""
import subprocess
import sys

import numpy as np
import pandas as pd
import pytest

from leakguard.config import SAMPLES
from leakguard.engine.audit import rescore, run_audit
from leakguard.engine.codegen import write_script
from leakguard.engine.data import DataError, describe, read_table
from leakguard.engine.split_check import check_split


def table(task: str, n: int = 3000) -> pd.DataFrame:
    r = np.random.default_rng(0)
    x, group = r.normal(size=n), r.choice([f"g{i}" for i in range(50)], n)
    raw = x + r.normal(size=n) * 1.5
    y = {"binary": np.where(raw > 1.2, "Yes", "No"), "multiclass": np.array(["low", "mid", "high"])[np.digitize(raw, [-1, 1.4])], "regression": raw.round(4)}[task]
    df = pd.DataFrame({"when": pd.date_range("2024-01-01", periods=n, freq="6h").astype(str), "group": group, "honest": x, "noise": r.normal(size=n),
                       "row_id": np.arange(n) + 1, "y": y})
    df["copy_of_answer"] = df.y.map({"Yes": "won", "No": "lost", "low": "a", "mid": "b", "high": "c"}) if task != "regression" else df.y * 3 + 1
    df["note"] = [f"some free text about row number {i} that is long enough" for i in range(n)]
    return df


@pytest.mark.parametrize("task", ["binary", "multiclass", "regression"])
def test_every_task_finds_the_answer_and_spares_honest_columns(task):
    r = run_audit(table(task), "y", "when", "group")
    v = {c["name"]: c["verdict"] for c in r["columns"]}
    assert r["task"] == task and v["copy_of_answer"] == "leak" and v["row_id"] == "review"
    assert v["honest"] == v["noise"] == v["note"] == "clean"
    s = {k: x["score"] for k, x in r["scores"].items()}
    assert s["built"] > 0.97 and s["built"] > s["fixed"] > s["real"] - 0.05


@pytest.mark.parametrize("rows", [150, 900])
def test_small_file_with_the_target_in_other_units(rows):
    df = table("regression", rows)
    df["in_other_units"], df["squared"] = (df.y / 10).round(2), (df.y - df.y.min() + 1) ** 2
    c = {x["name"]: x for x in run_audit(df, "y")["columns"]}
    assert c["in_other_units"]["verdict"] == c["squared"]["verdict"] == "leak" and c["honest"]["verdict"] == "clean" and c["noise"]["score"] < 0.1


def test_average_from_the_future_and_look_back_average():
    df = table("binary")
    y = (df.y == "Yes").astype(float)
    df["future_average"] = y.groupby(df.group).transform("mean")
    df["past_average"] = y.groupby(df.group).transform(lambda s: s.shift().expanding().mean())
    c = {x["name"]: x for x in run_audit(df, "y", "when", "group")["columns"]}
    assert c["future_average"]["leak_type"] == "Computed with the future" and c["future_average"]["verdict"] == "leak"
    assert c["past_average"]["verdict"] == "clean"


def test_gaps_and_later_dates():
    df = table("binary")
    yes = df.y == "Yes"
    df["paid_amount"] = np.where(yes, 5.0, np.nan)
    df["closed_on"] = (pd.to_datetime(df.when) + pd.Timedelta(days=9)).astype(str)
    c = {x["name"]: x for x in run_audit(df, "y", "when")["columns"]}
    assert c["paid_amount"]["verdict"] == "leak" and c["closed_on"]["leak_type"] == "Known too late"


def test_the_users_answer_decides():
    df = table("binary")
    c = {x["name"]: x for x in run_audit(df, "y", answers={"noise": "after", "honest": "before"})["columns"]}
    assert c["noise"]["verdict"] == "leak" and c["noise"]["leak_type"] == "Known too late" and c["honest"]["when"] == "before"


def test_a_wrong_answer_cannot_hide_a_leak():
    """Marking everything as known in time must not let strong leaks into the fixed model."""
    df = table("binary")
    df["closed_on"] = (pd.to_datetime(df.when) + pd.Timedelta(days=9)).astype(str)
    r = run_audit(df, "y", "when", answers={c: "before" for c in df.columns})
    c = {x["name"]: x for x in r["columns"]}
    assert c["closed_on"]["verdict"] == "leak" and c["copy_of_answer"]["verdict"] == "review"
    assert not {"closed_on", "copy_of_answer", "row_id"} & set(r["keep"]) and r["scores"]["fixed"]["score"] < 0.9
    assert r["scores"]["real"]["score"] < 0.9


def test_time_split_keeps_the_future_out():
    from leakguard.engine.models import honest_parts, inputs
    df = table("binary").assign(y=lambda d: (d.y == "Yes").astype(float), when=lambda d: pd.to_datetime(d.when))
    parts, kind = honest_parts(df, inputs(df, ["honest"]), df.y.to_numpy(), "binary", "when", None)
    (tr, te), = parts
    assert kind == "time" and df.when.iloc[tr].max() < df.when.iloc[te].min()


def test_copies_stay_together():
    from leakguard.engine.models import honest_parts, inputs, row_keys
    df = pd.concat([table("binary", 600)] * 2, ignore_index=True).assign(y=lambda d: (d.y == "Yes").astype(float))
    X = inputs(df, ["honest", "noise"])
    parts, kind = honest_parts(df, X, df.y.to_numpy(), "binary", None, None)
    k = row_keys(X)
    assert kind == "copies" and all(not set(k[a]) & set(k[b]) for a, b in parts)


@pytest.mark.parametrize("name, target, group, leaks", [
    ("complaints", "got_money_back", "company", {"company_response", "company_average_result"}),
    ("churn", "churned", None, {"cancel_reason", "account_closed_on"}),
    ("houses", "sale_price", "neighbourhood", {"agent_commission", "transfer_tax", "area_average_price"})])
def test_samples_and_generated_script(name, target, group, leaks, tmp_path):
    raw = (SAMPLES / f"{name}.csv").read_bytes()
    df = read_table(f"{name}.csv", raw)
    s = describe(df)["suggested"]
    assert (s["target"], s["group"]) == (target, group)
    r = run_audit(df, s["target"], s["time"], s["group"])
    assert set(r["leaks"]) == leaks
    (tmp_path / "data.csv").write_bytes(raw)
    (tmp_path / "train_clean.py").write_text(write_script(r, r["keep"], "data.csv"), encoding="utf-8")
    p = subprocess.run([sys.executable, "train_clean.py"], cwd=tmp_path, capture_output=True, text=True)
    assert p.returncode == 0, p.stderr
    assert abs(float(p.stdout.split()[-1]) - r["scores"]["fixed"]["score"]) < 0.05


@pytest.mark.parametrize("task", ["multiclass", "regression", "binary"])
def test_script_runs_without_time(task, tmp_path):
    df = table(task)
    df['odd "name" {x}'] = df.honest
    r = run_audit(df, "y", None, "group" if task == "multiclass" else None)
    df.to_csv(tmp_path / "d.csv", index=False)
    (tmp_path / "s.py").write_text(write_script(r, r["keep"], "d.csv"), encoding="utf-8")
    p = subprocess.run([sys.executable, "s.py"], cwd=tmp_path, capture_output=True, text=True)
    assert p.returncode == 0 and "Honest" in p.stdout, p.stderr


@pytest.mark.parametrize("sep", [",", ";", "\t", "|"])
def test_every_separator_in_app_and_script(sep, tmp_path):
    df = table("binary", 400).rename(columns={"honest": 'honest, "quoted" ; name'})
    raw = df.to_csv(index=False, sep=sep).encode()
    assert list(read_table("d.csv", raw).columns) == list(df.columns)
    r = run_audit(read_table("d.csv", raw), "y", "when")
    (tmp_path / "d.csv").write_bytes(raw)
    (tmp_path / "s.py").write_text(write_script(r, r["keep"], "d.csv"), encoding="utf-8")
    p = subprocess.run([sys.executable, "s.py"], cwd=tmp_path, capture_output=True, text=True)
    assert p.returncode == 0, p.stderr


def test_rescore_changes_with_the_columns():
    df = table("binary")
    r = run_audit(df, "y", "when")
    assert rescore(df, r, ["honest"])["score"] > rescore(df, r, ["noise"])["score"] + 0.1


def test_file_types(tmp_path):
    df = table("binary", 200)
    df.to_excel(tmp_path / "a.xlsx", index=False)
    df.to_parquet(tmp_path / "a.parquet")
    (tmp_path / "a.csv").write_text(df.to_csv(index=False, sep=";"), encoding="utf-8")
    for f in ("a.xlsx", "a.parquet", "a.csv"):
        assert read_table(f, (tmp_path / f).read_bytes()).shape == df.shape


@pytest.mark.parametrize("name, raw, word", [("a.csv", b"", "empty"), ("a.csv", b"a,b\n1,2\n", "100"), ("a.csv", b"PK\x03\x04\x00\x00", "CSV"),
                                             ("a.xlsx", b"nope", "Excel"), ("a.pdf", b"x", "not supported")])
def test_bad_files(name, raw, word):
    with pytest.raises(DataError, match=word):
        read_table(name, raw)


def test_bad_choices():
    df = table("binary")
    for kw, word in [(dict(target="nope"), "not in this file"), (dict(target="y", time_col="y"), "different"), (dict(target="y", time_col="noise"), "dates"), (dict(target="note"), "20 classes")]:
        with pytest.raises(DataError, match=word):
            run_audit(df, **kw)


def test_difficult_tables():
    """Empty columns, one value, booleans, infinities, mixed types and rare classes must not break an audit."""
    df = table("multiclass", 400)
    df["flag"], df["constant"], df["mixed"] = df.honest > 0, 1, [i if i % 2 else f"t{i}" for i in range(len(df))]
    df["infinite"] = np.where(df.honest > 1, np.inf, df.honest)
    df["late_start"] = np.where(np.arange(len(df)) > 380, 1.0, np.nan)
    df.loc[:2, "y"] = "tiny"
    from leakguard.engine.data import tidy
    r = run_audit(tidy(df), "y", "when", "group")
    assert len(r["classes"]) == 3 and r["notes"]


def test_split_check():
    df = table("binary", 600)
    train, test = df.iloc[:400], df.iloc[380:]
    r = check_split(train, test)
    assert r["copies"] == 20 and r["ids"][0]["column"] == "row_id" and r["times"][0]["train_after_test_start_pct"] > 0
    assert check_split(df.iloc[:400], df.iloc[400:])["problems"] == 0
