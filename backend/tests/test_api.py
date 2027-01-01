import io
import time

import pytest
from fastapi.testclient import TestClient

from leakguard.api import app

H = {"X-LeakGuard": "1"}
PASSWORD = "a-long-test-password"


@pytest.fixture()
def client():
    with TestClient(app, headers=H) as c:
        yield c


def account(c, email):
    r = c.post("/api/auth/register", json={"name": "Test", "email": email, "password": PASSWORD})
    assert r.status_code == 201, r.text
    return r.json()["user"]


def audit(c, sample="churn"):
    d = c.post(f"/api/datasets/sample/{sample}").json()
    s = d["suggested"]
    a = c.post("/api/audits", json={"dataset_id": d["id"], "name": "First", "target": s["target"], "time": s["time"], "group": s["group"]}).json()
    for _ in range(300):
        r = c.get(f"/api/audits/{a['id']}").json()
        if r["status"] != "running":
            return r
        time.sleep(0.1)
    raise AssertionError("audit did not finish")


def test_accounts(client):
    u = account(client, "A@Example.com")
    assert u["email"] == "a@example.com" and "password" not in u
    assert client.post("/api/auth/register", json={"name": "B", "email": "a@example.com", "password": PASSWORD}).status_code == 409
    client.post("/api/auth/logout")
    assert client.get("/api/me").json()["user"] is None and client.get("/api/audits").status_code == 401
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": "wrong"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": PASSWORD}).status_code == 200
    assert client.post("/api/me/password", json={"current": "bad", "new": PASSWORD + "2"}).status_code == 422
    assert client.post("/api/me/password", json={"current": PASSWORD, "new": PASSWORD + "2"}).status_code == 204
    assert client.get("/api/me").json()["user"]["name"] == "Test"
    assert client.post("/api/me/delete", json={"password": PASSWORD + "2"}).status_code == 204
    assert client.get("/api/me").json()["user"] is None


def test_login_is_slowed_down(client):
    codes = [client.post("/api/auth/login", json={"email": "x@example.com", "password": "n"}).status_code for _ in range(10)]
    assert codes[:8] == [401] * 8 and codes[-1] == 429


def test_other_websites_cannot_send_changes(client):
    assert client.post("/api/auth/guest", headers={"X-LeakGuard": ""}).status_code == 403


def test_whole_audit(client):
    client.post("/api/auth/guest")
    r = audit(client)
    assert r["status"] == "done" and set(r["result"]["leaks"]) == {"cancel_reason", "account_closed_on"} and r["summary"]["leaks"] == 2
    i = r["id"]
    keep = [k for k in r["keep"] if k != "region"]
    assert client.post(f"/api/audits/{i}/score", json={"keep": keep}).json()["score"] > 0.8
    assert client.patch(f"/api/audits/{i}", json={"name": " New name ", "keep": keep}).json() == {"name": "New name", "keep": keep}
    csv = client.get(f"/api/audits/{i}/clean.csv")
    head = csv.text.split("\n")[0].strip().split(",")
    assert "cancel_reason" not in head and "region" not in head and "churned" in head and len(csv.text.strip().split("\n")) == 5001
    assert "region" in client.get(f"/api/audits/{i}/train_clean.py").text
    assert client.patch(f"/api/audits/{i}", json={"keep": ["nope"]}).status_code == 422
    # The guest creates an account and keeps the work.
    account(client, "guest@example.com")
    assert [a["name"] for a in client.get("/api/audits").json()] == ["New name"]
    assert client.delete(f"/api/audits/{i}").status_code == 204 and client.get("/api/audits").json() == []


def test_people_cannot_see_each_other(client):
    account(client, "one@example.com")
    r = audit(client)
    with TestClient(app, headers=H) as other:
        account(other, "two@example.com")
        i = r["id"]
        for call in (other.get(f"/api/audits/{i}"), other.delete(f"/api/audits/{i}"), other.get(f"/api/audits/{i}/clean.csv"),
                     other.get(f"/api/audits/{i}/train_clean.py"), other.post(f"/api/audits/{i}/score", json={"keep": ["plan"]}),
                     other.patch(f"/api/audits/{i}", json={"name": "x"}), other.post(f"/api/audits/{i}/rerun")):
            assert call.status_code == 404
    assert client.get(f"/api/audits/{i}").status_code == 200


def test_failed_audit_explains_itself(client):
    client.post("/api/auth/guest")
    d = client.post("/api/datasets/sample/churn").json()
    a = client.post("/api/audits", json={"dataset_id": d["id"], "name": "Bad", "target": "churned", "time": "plan"}).json()
    for _ in range(100):
        r = client.get(f"/api/audits/{a['id']}").json()
        if r["status"] == "failed":
            break
        time.sleep(0.05)
    assert "cannot be used as time" in r["step"]


def test_uploads(client):
    client.post("/api/auth/guest")
    assert client.post("/api/datasets", files={"file": ("a.csv", io.BytesIO(b"a,b\n1,2\n"))}).status_code == 422
    body = "id,x,y\n" + "\n".join(f"{i},{i % 7},{i % 2}" for i in range(300))
    r = client.post("/api/datasets", files={"file": ("../../t.csv", io.BytesIO(body.encode()))})
    assert r.status_code == 201 and r.json()["name"] == "t.csv" and r.json()["suggested"]["target"] == "y"
    f = {"train": ("a.csv", io.BytesIO(body.encode())), "test": ("b.csv", io.BytesIO(body.encode()))}
    assert client.post("/api/split-check", files=f).json()["copies_pct"] == 100


def test_avatar(client):
    client.post("/api/auth/guest")
    assert client.patch("/api/me", json={"avatar": "data:image/svg+xml;base64,PHN2Zz4="}).status_code == 422
    assert client.patch("/api/me", json={"avatar": "data:image/png;base64,iVBORw0KGgo="}).status_code == 200


def test_case_study(client):
    for t in client.get("/api/case-study").json()["targets"].values():
        s = {x["id"]: x["auc"] for x in t["steps"]}
        assert s["leaky"] > 0.99 and s["leaky"] > s["honest"] > t["production"]["auc"]
        assert t["split"]["overlap"]["honest"]["rows"] == 0
    assert client.get("/api/nothing").status_code == 404
