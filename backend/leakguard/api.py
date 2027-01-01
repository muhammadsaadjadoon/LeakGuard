"""HTTP API and hosting for the web app."""
from __future__ import annotations

import base64
import binascii
import json
import re
from contextlib import asynccontextmanager
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, File, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import func, select

from . import __version__, jobs
from .config import CASE_STUDY_FILE, FRONTEND_DIST, MAX_UPLOAD_MB, SAMPLES
from .db import Audit, Dataset, Login, User
from .engine.audit import rescore
from .engine.checks import CHECKS
from .engine.codegen import write_script
from .engine.data import DataError, describe, read_table
from .engine.split_check import check_split
from .security import Db, Me, check_password, cleared, failed, hash_password, optional_user, same_site, sign_in, sign_out, slow_down

SAMPLE_INFO = {
    "complaints": {"title": "Bank complaints", "about": "Will the bank pay this customer?", "kind": "Yes or no", "source": "Real data from the CFPB"},
    "churn": {"title": "Customer churn", "about": "Will this customer leave?", "kind": "Yes or no", "source": "Simulated, with planted leaks"},
    "houses": {"title": "House prices", "about": "What will this house sell for?", "kind": "A number", "source": "Simulated, with planted leaks"},
}


@asynccontextmanager
async def lifespan(_: FastAPI):
    jobs.tidy_up()
    jobs.open_pool()
    yield
    jobs.close_pool()


app = FastAPI(title="LeakGuard API", version=__version__, lifespan=lifespan, dependencies=[Depends(same_site)])


@app.exception_handler(DataError)
def data_error(_: Request, e: DataError) -> JSONResponse:
    return JSONResponse({"detail": str(e)}, 422)


# Accounts ------------------------------------------------------------------

Name = Annotated[str, Field(min_length=1, max_length=80)]
Password = Annotated[str, Field(min_length=8, max_length=200)]


class Clean(BaseModel):
    @field_validator("name", "role", mode="before", check_fields=False)
    @classmethod
    def trim(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v


class Register(Clean):
    name: Name
    email: EmailStr
    password: Password


class SignIn(BaseModel):
    email: Annotated[str, Field(max_length=254)]
    password: Annotated[str, Field(max_length=200)]


class ProfileChange(Clean):
    name: Name | None = None
    role: Annotated[str, Field(max_length=80)] | None = None
    avatar: Annotated[str, Field(max_length=700_000)] | None = None


class PasswordChange(BaseModel):
    current: Annotated[str, Field(max_length=200)]
    new: Password


class Confirm(BaseModel):
    password: Annotated[str, Field(max_length=200)] = ""


def me_view(u: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "role": u.role, "avatar": u.avatar, "guest": u.is_guest, "since": u.created.isoformat() + "Z"}


@app.get("/api/me")
def me(user: Annotated[User | None, Depends(optional_user)]) -> dict:
    return {"user": me_view(user) if user else None}


@app.post("/api/auth/register", status_code=201)
def register(body: Register, response: Response, db: Db, user: Annotated[User | None, Depends(optional_user)]) -> dict:
    """Create an account. A guest keeps their work: the guest becomes the account."""
    email = body.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists. Sign in instead.")
    if user and user.is_guest:
        user.name, user.email, user.password, user.is_guest = body.name, email, hash_password(body.password), False
        db.commit()
        return {"user": me_view(user)}
    user = User(name=body.name, email=email, password=hash_password(body.password))
    db.add(user)
    db.commit()
    sign_in(db, user, response)
    return {"user": me_view(user)}


@app.post("/api/auth/login")
def login(body: SignIn, response: Response, db: Db) -> dict:
    email = body.email.strip().lower()
    slow_down(email)
    user = db.scalar(select(User).where(User.email == email))
    if not check_password(body.password, user.password if user else None):
        failed(email)
        raise HTTPException(401, "Email or password is not correct.")
    cleared(email)
    sign_in(db, user, response)
    return {"user": me_view(user)}


@app.post("/api/auth/guest", status_code=201)
def guest(response: Response, db: Db) -> dict:
    user = User(name="Guest", is_guest=True)
    db.add(user)
    db.commit()
    sign_in(db, user, response)
    return {"user": me_view(user)}


@app.post("/api/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: Db) -> None:
    sign_out(db, request, response)


@app.patch("/api/me")
def change_profile(body: ProfileChange, user: Me, db: Db) -> dict:
    if body.name is not None:
        user.name = body.name
    if body.role is not None:
        user.role = body.role
    if body.avatar is not None:
        user.avatar = _picture(body.avatar) if body.avatar else None
    db.commit()
    return {"user": me_view(user)}


def _picture(url: str) -> str:
    m = re.fullmatch(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)", url)
    try:
        raw = base64.b64decode(m[2], validate=True) if m else b""
    except binascii.Error:
        raw = b""
    start = {b"\x89PNG": "png", b"\xff\xd8\xff": "jpeg", b"RIFF": "webp"}
    if not m or not any(raw.startswith(k) and v == m[1] for k, v in start.items()):
        raise HTTPException(422, "Choose a PNG, JPG or WebP picture.")
    return url


@app.post("/api/me/password", status_code=204)
def change_password(body: PasswordChange, user: Me, db: Db, request: Request, response: Response) -> None:
    """Change the password and sign out every other device."""
    key = f"password:{user.id}"
    slow_down(key)
    if not check_password(body.current, user.password):
        failed(key)
        raise HTTPException(422, "The current password is not correct.")
    user.password = hash_password(body.new)
    db.query(Login).filter(Login.user_id == user.id).delete()
    db.commit()
    sign_in(db, user, response)


@app.post("/api/me/delete", status_code=204)
def delete_account(body: Confirm, user: Me, db: Db, response: Response) -> None:
    key = f"password:{user.id}"
    slow_down(key)
    if not user.is_guest and not check_password(body.password, user.password):
        failed(key)
        raise HTTPException(422, "The password is not correct.")
    for d in db.scalars(select(Dataset.id).where(Dataset.user_id == user.id)):
        jobs.drop_dataset(d)
    db.delete(user)
    db.commit()
    response.delete_cookie("leakguard_session", path="/")


# Data ----------------------------------------------------------------------

def _upload(file: UploadFile) -> tuple[str, bytes]:
    raw = file.file.read(MAX_UPLOAD_MB * 1024 * 1024 + 1)
    if len(raw) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"The file is larger than {MAX_UPLOAD_MB} MB. Upload a sample of the rows.")
    return Path(file.filename or "data.csv").name[:200], raw


def _store(db: Db, user: User, name: str, raw: bytes) -> dict:
    df = read_table(name, raw)
    d = Dataset(id=jobs.new_id(), user_id=user.id, name=name, rows=len(df), info=describe(df))
    df.to_parquet(jobs.file_of(d.id), index=False)
    db.add(d)
    db.commit()
    return {"id": d.id, "name": d.name, **d.info}


@app.get("/api/samples")
def samples() -> list[dict]:
    return [{"id": k, **v} for k, v in SAMPLE_INFO.items()]


@app.post("/api/datasets/sample/{name}", status_code=201)
def use_sample(name: Literal["complaints", "churn", "houses"], user: Me, db: Db) -> dict:
    return _store(db, user, f"{name}.csv", (SAMPLES / f"{name}.csv").read_bytes())


@app.post("/api/datasets", status_code=201)
def upload(file: Annotated[UploadFile, File()], user: Me, db: Db) -> dict:
    return _store(db, user, *_upload(file))


@app.post("/api/split-check")
def split_check(train: Annotated[UploadFile, File()], test: Annotated[UploadFile, File()], user: Me) -> dict:
    """Nothing is stored."""
    return check_split(read_table(*_upload(train)), read_table(*_upload(test)))


# Audits --------------------------------------------------------------------

class NewAudit(Clean):
    dataset_id: str
    name: Annotated[str, Field(min_length=1, max_length=120)]
    target: str
    time: str | None = None
    group: str | None = None
    answers: dict[str, Literal["before", "after", "unsure"]] = {}


class AuditChange(Clean):
    name: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    keep: Annotated[list[str], Field(max_length=300)] | None = None


class Keep(BaseModel):
    keep: Annotated[list[str], Field(min_length=1, max_length=300)]


def _own(db: Db, user: User, audit_id: str) -> Audit:
    a = db.get(Audit, audit_id)
    if not a or a.user_id != user.id:
        raise HTTPException(404, "This audit does not exist.")
    return a


def _done(a: Audit) -> dict:
    if a.status != "done":
        raise HTTPException(409, "This audit is not finished.")
    return a.result


def _known(result: dict, keep: list[str]) -> list[str]:
    names = {c["name"] for c in result["columns"]}
    bad = [k for k in keep if k not in names]
    if bad:
        raise HTTPException(422, f"Unknown column: {bad[0]}")
    return list(dict.fromkeys(keep))


def _card(a: Audit, file_name: str) -> dict:
    return {"id": a.id, "name": a.name, "file": file_name, "status": a.status, "progress": a.progress, "step": a.step,
            "summary": a.summary, "created": a.created.isoformat() + "Z"}


@app.post("/api/audits", status_code=201)
def new_audit(body: NewAudit, user: Me, db: Db) -> dict:
    d = db.get(Dataset, body.dataset_id)
    if not d or d.user_id != user.id:
        raise HTTPException(404, "Upload the file again. It is no longer here.")
    a = Audit(id=jobs.new_id(), user_id=user.id, dataset_id=d.id, name=body.name,
              setup={"target": body.target, "time": body.time or None, "group": body.group or None, "answers": body.answers})
    db.add(a)
    db.commit()
    jobs.start(a.id)
    return _card(a, d.name)


@app.get("/api/audits")
def list_audits(user: Me, db: Db) -> list[dict]:
    q = select(Audit, Dataset.name).join(Dataset, Dataset.id == Audit.dataset_id).where(Audit.user_id == user.id).order_by(Audit.created.desc())
    return [_card(a, n) for a, n in db.execute(q)]


@app.get("/api/audits/{audit_id}")
def one_audit(audit_id: str, user: Me, db: Db) -> dict:
    a = _own(db, user, audit_id)
    return {**_card(a, db.get(Dataset, a.dataset_id).name), "setup": a.setup, "result": a.result if a.status == "done" else None, "keep": a.keep}


@app.patch("/api/audits/{audit_id}")
def change_audit(audit_id: str, body: AuditChange, user: Me, db: Db) -> dict:
    a = _own(db, user, audit_id)
    if body.name is not None:
        a.name = body.name
    if body.keep is not None:
        a.keep = _known(_done(a), body.keep)
    db.commit()
    return {"name": a.name, "keep": a.keep}


@app.post("/api/audits/{audit_id}/rerun")
def rerun(audit_id: str, user: Me, db: Db) -> dict:
    a = _own(db, user, audit_id)
    if a.status == "running":
        raise HTTPException(409, "This audit is already running.")
    a.status, a.progress, a.step, a.result, a.summary = "running", 0, "Waiting to start", None, None
    db.commit()
    jobs.start(a.id)
    return _card(a, db.get(Dataset, a.dataset_id).name)


@app.delete("/api/audits/{audit_id}", status_code=204)
def delete_audit(audit_id: str, user: Me, db: Db) -> None:
    a = _own(db, user, audit_id)
    dataset_id = a.dataset_id
    db.delete(a)
    db.flush()
    if not db.scalar(select(func.count()).select_from(Audit).where(Audit.dataset_id == dataset_id)):
        db.delete(db.get(Dataset, dataset_id))
        jobs.drop_dataset(dataset_id)
    db.commit()


@app.post("/api/audits/{audit_id}/score")
def try_columns(audit_id: str, body: Keep, user: Me, db: Db) -> dict:
    a = _own(db, user, audit_id)
    r = _done(a)
    return rescore(jobs.load(a.dataset_id), r, _known(r, body.keep))


def _file(text: str, name: str, kind: str) -> PlainTextResponse:
    safe = re.sub(r"[^A-Za-z0-9_.-]+", "_", name).strip("_") or "file"
    return PlainTextResponse(text, media_type=kind, headers={"Content-Disposition": f'attachment; filename="{safe}"'})


@app.get("/api/audits/{audit_id}/clean.csv")
def clean_csv(audit_id: str, user: Me, db: Db) -> PlainTextResponse:
    """The user's rows with only the kept columns, plus time, group and target."""
    a = _own(db, user, audit_id)
    r = _done(a)
    df = jobs.load(a.dataset_id)
    wanted = {*(a.keep or []), r["time"], r["group"], r["target"]}
    return _file(df[[c for c in df.columns if c in wanted]].to_csv(index=False), f"{Path(db.get(Dataset, a.dataset_id).name).stem}_clean.csv", "text/csv; charset=utf-8")


@app.get("/api/audits/{audit_id}/train_clean.py")
def script(audit_id: str, user: Me, db: Db) -> PlainTextResponse:
    a = _own(db, user, audit_id)
    return _file(write_script(_done(a), a.keep or [], db.get(Dataset, a.dataset_id).name), "train_clean.py", "text/x-python; charset=utf-8")


# Reference -----------------------------------------------------------------

@app.get("/api/checks")
def checks() -> list[dict]:
    return CHECKS


@lru_cache(maxsize=1)
def _case_study() -> dict:
    return json.loads(CASE_STUDY_FILE.read_text(encoding="utf-8"))


@app.get("/api/case-study")
def case_study() -> dict:
    return _case_study()


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "version": __version__}


@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
def no_such_api(path: str) -> None:
    raise HTTPException(404, "Not found")


if FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def web_app(path: str) -> FileResponse:
        """Unknown paths open the app, so page links work."""
        f = (FRONTEND_DIST / path).resolve()
        inside = f.is_file() and FRONTEND_DIST.resolve() in f.parents
        return FileResponse(f if inside else FRONTEND_DIST / "index.html")
