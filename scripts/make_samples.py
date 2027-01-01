"""Create the three sample datasets in backend/samples.

complaints.csv is real (CFPB). churn.csv and houses.csv are simulated, with leaks planted on purpose.
"""
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "backend" / "samples"


def complaints() -> pd.DataFrame:
    df = pd.read_parquet(ROOT / "data" / "complaints.parquet").sample(6000, random_state=7).sort_values("date_received")
    keep = ["complaint_id", "date_received", "company", "product_group", "issue", "state", "submitted_via",
            "days_to_route", "company_hist_relief_rate", "company_response", "company_public_response"]
    out = df[keep].copy()
    out["company_average_result"] = df.groupby("company", observed=True).target_monetary_relief.transform("mean").round(6)
    out["got_money_back"] = df.target_monetary_relief
    return out


def churn(n: int = 5000) -> pd.DataFrame:
    r = np.random.default_rng(11)
    start = pd.Timestamp("2024-01-01") + pd.to_timedelta(np.sort(r.integers(0, 700, n)), unit="D")
    plan = r.choice(["Basic", "Plus", "Premium"], n, p=[.5, .33, .17])
    months, calls = r.gamma(2.2, 9, n).round().astype(int), r.poisson(1.4, n)
    fee = pd.Series(plan).map({"Basic": 15, "Plus": 29, "Premium": 49}).to_numpy() + r.normal(0, 2, n)
    logins = np.clip(r.normal(14, 6, n), 0, None).round(1)
    z = -1.7 + .55 * calls - .045 * months - .06 * (logins - 14) + .012 * fee + r.normal(0, 1, n)
    y = r.random(n) < 1 / (1 + np.exp(-z))
    left = start + pd.to_timedelta(r.integers(20, 90, n), unit="D")
    return pd.DataFrame({
        "customer_id": [f"C{100000 + i}" for i in r.permutation(n)], "snapshot_date": start.strftime("%Y-%m-%d"), "plan": plan,
        "months_active": months, "monthly_fee": fee.round(2), "support_calls_30d": calls, "logins_30d": logins,
        "region": r.choice(["North", "South", "East", "West"], n),
        "cancel_reason": np.where(y, r.choice(["Price", "Moved", "Competitor", "No longer needed"], n), None),
        "account_closed_on": np.where(y, left.strftime("%Y-%m-%d"), None),
        "retention_offer_sent": np.where(y, r.random(n) < .8, r.random(n) < .1).astype(int),
        "churned": np.where(y, "Yes", "No")})


def houses(n: int = 4000) -> pd.DataFrame:
    r = np.random.default_rng(5)
    area = np.clip(r.lognormal(7.45, .35, n), 500, 6000).round()
    beds, age = np.clip((area / 620 + r.normal(0, .7, n)).round(), 1, 7).astype(int), r.integers(0, 90, n)
    hood = r.choice([f"Area {i:02d}" for i in range(1, 41)], n)
    level = {h: v for h, v in zip(sorted(set(hood)), r.normal(0, .28, 40))}
    price = np.exp(8.1 + .62 * np.log(area) + .04 * beds - .0035 * age + pd.Series(hood).map(level).to_numpy() + r.normal(0, .19, n)).round(-2)
    df = pd.DataFrame({
        "listing_id": 500000 + np.arange(n), "listed_on": (pd.Timestamp("2023-01-01") + pd.to_timedelta(np.sort(r.integers(0, 900, n)), unit="D")).strftime("%Y-%m-%d"),
        "neighbourhood": hood, "living_area_sqft": area, "bedrooms": beds, "age_years": age, "garage": r.choice(["None", "Single", "Double"], n),
        "agent_commission": (price * .025 + r.normal(0, 45, n)).round(2), "transfer_tax": (price * .0125).round(2), "sale_price": price})
    df.insert(8, "area_average_price", df.groupby("neighbourhood").sale_price.transform("mean").round(2))
    return df


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name, make in (("complaints", complaints), ("churn", churn), ("houses", houses)):
        t = make()
        t.to_csv(OUT / f"{name}.csv", index=False)
        print(name, t.shape)
