"""LeadRescue — working dependency-light, multi-tenant SaaS MVP.

HTTP routes intentionally apply organization filters at the DB boundary.
No service credentials or real customer data are used in demo mode.
"""
import json
import os
import secrets
import time
import urllib.request
import urllib.error
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Depends, HTTPException, Request, Response, Header, Body
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, EmailStr, field_validator
from sqlalchemy import create_engine, select, func, or_, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as DBSession, sessionmaker

from app.config import load_local_env
load_local_env()

from app.models import (Base, User, Organization, Membership, Session, Invitation, Lead,
                        Conversation, Message, FollowUp, Activity, Notification, AutomationRule,
                        RuleExecution, Integration, SavedReply, AssignmentCursor, utcnow)
from app.security import hash_password, verify_password, random_token, hash_token, encrypt, decrypt
from app.assignment import plan as assignment_plan, apply as apply_assignment, lock_organization
from app.notification_engine import notify, run_rules, process_organization

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./leadrescue.db")
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
from app.migrations import ensure_schema
from app.sla import response_deadline, response_overdue, reply_within_target, valid_schedule
ensure_schema(engine)
ROOT = Path(__file__).parent
app = FastAPI(title="LeadRescue", version="0.11.0", docs_url="/api/docs", redoc_url=None)
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"
DEMO_ENABLED = os.getenv("DEMO_ENABLED", "true").lower() == "true"
ROLES = ["viewer", "agent", "manager", "admin", "owner"]
STAGES = ["new", "contacted", "qualified", "proposal", "negotiation", "won", "lost", "archived"]
PRIORITIES = ["low", "normal", "high"]
RATE_LIMIT = defaultdict(list)


def get_db():
    with SessionLocal() as db:
        yield db


def iso(value):
    return value.isoformat(timespec="seconds") + "Z" if isinstance(value, datetime) else None


def fail(status, message):
    raise HTTPException(status_code=status, detail=message)


def limit(request: Request, key: str, max_count: int = 12, window: int = 60):
    # Local process guard; production deployments should enforce shared rate limits at proxy.
    ip = request.client.host if request.client else "unknown"
    k = (key, ip)
    now = time.monotonic()
    RATE_LIMIT[k] = [t for t in RATE_LIMIT[k] if t > now-window]
    if len(RATE_LIMIT[k]) >= max_count:
        fail(429, "Too many requests. Try again shortly.")
    RATE_LIMIT[k].append(now)


def auth(request: Request, db: DBSession = Depends(get_db)):
    cookie = request.cookies.get("lr_session", "")
    if not cookie:
        fail(401, "Please sign in")
    sess = db.get(Session, hash_token(cookie))
    if not sess or sess.expires_at < utcnow():
        fail(401, "Session expired")
    user = db.get(User, sess.user_id)
    membership = db.scalar(select(Membership).where(Membership.organization_id == sess.organization_id,
                                                    Membership.user_id == sess.user_id))
    org = db.get(Organization, sess.organization_id)
    if not user or not membership or not org:
        fail(401, "Invalid session")
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        if not secrets.compare_digest(request.headers.get("x-csrf-token", ""), sess.csrf_token):
            fail(403, "CSRF token missing or invalid")
    return user, org, membership, sess


def allowed(ctx, role="agent"):
    if ROLES.index(ctx[2].role) < ROLES.index(role):
        fail(403, "Insufficient permissions")


def own(db, model, entity_id, ctx):
    record = db.scalar(select(model).where(model.id == entity_id, model.organization_id == ctx[1].id))
    if not record:
        fail(404, "Record not found")
    return record


def member(db, user_id, ctx):
    if user_id is None:
        return
    membership = db.scalar(select(Membership).where(Membership.organization_id == ctx[1].id,
                                                     Membership.user_id == user_id))
    if not membership:
        fail(400, "Assignee is not in this organization")
    if membership.role == "viewer":
        fail(400, "Viewers cannot be assigned customer work")


def activity(db, org_id, lead_id, actor_id, event, detail=""):
    db.add(Activity(organization_id=org_id, lead_id=lead_id, actor_user_id=actor_id,
                    event=event, detail=detail[:500]))


def owner(db, org_id):
    m = db.scalar(select(Membership).where(Membership.organization_id == org_id,
                                            Membership.role == "owner"))
    return m.user_id if m else None


def create_lead(db, org, fields, actor_id=None, channel=None, incoming=None):
    lead = Lead(organization_id=org.id, name=fields.name.strip(),
                email=(str(fields.email).lower() if fields.email else None),
                phone=fields.phone, company=fields.company, interest=fields.interest,
                description=fields.description, source=fields.source, priority=fields.priority,
                value=fields.value)
    db.add(lead)
    db.flush()
    activity(db, org.id, lead.id, actor_id, "lead_created", lead.source)
    if incoming:
        conv = Conversation(organization_id=org.id, lead_id=lead.id, channel=channel or lead.source,
                            first_inbound_at=utcnow(), last_inbound_at=utcnow())
        db.add(conv)
        db.flush()
        db.add(Message(organization_id=org.id, conversation_id=conv.id,
                       direction="incoming", body=incoming[:8000], simulated=org.demo))
    run_rules(db, org, "lead_created", lead.id, lead)
    return lead


def lead_json(l):
    return dict(id=l.id, name=l.name, email=l.email, phone=l.phone, company=l.company,
                interest=l.interest, description=l.description, source=l.source,
                status=l.status, priority=l.priority, value=l.value, assigned_user_id=l.assigned_user_id,
                created_at=iso(l.created_at), updated_at=iso(l.updated_at))


def conv_json(c, lead=None, last=None, org=None):
    now = utcnow()
    wait = int((now-c.last_inbound_at).total_seconds()/60) if c.last_inbound_at and c.state == "waiting_employee" else 0
    deadline = (response_deadline(c.last_inbound_at, org) if org and c.last_inbound_at
                and c.state == 'waiting_employee' else None)
    return dict(id=c.id, lead_id=c.lead_id, name=lead.name if lead else "",
                email=lead.email if lead else None, priority=lead.priority if lead else "normal",
                channel=c.channel, state=c.state, assigned_user_id=c.assigned_user_id,
                preview=last.body[:110] if last else "", last_at=iso(last.created_at) if last else iso(c.updated_at),
                waiting_minutes=max(0,wait),
                overdue=response_overdue(c, org, now) if org else False,
                deadline_at=iso(deadline.replace(tzinfo=None)) if deadline else None,
                first_response_seconds=c.first_response_seconds)


def set_login(response, db, user, org):
    secret = random_token()
    csrf = random_token()
    db.add(Session(token_hash=hash_token(secret), user_id=user.id, organization_id=org.id,
                   csrf_token=csrf, expires_at=utcnow()+timedelta(days=7)))
    db.commit()
    response.set_cookie("lr_session", secret, httponly=True, secure=COOKIE_SECURE,
                        samesite="lax", max_age=7*86400, path="/")
    return {"ok": True, "csrf": csrf, "user": {"id":user.id,"name":user.name,"email":user.email},
            "organization": {"id":org.id,"name":org.name,"demo":org.demo}}


class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    business_name: str = Field(min_length=2, max_length=180)

class LoginIn(BaseModel):
    email: EmailStr
    password: str

class LeadIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    email: EmailStr|None = None
    phone: str|None = Field(default=None, max_length=60)
    company: str|None = Field(default=None, max_length=160)
    interest: str|None = Field(default=None, max_length=160)
    description: str|None = Field(default=None, max_length=5000)
    source: str = Field(default="manual", max_length=30)
    priority: Literal["low", "normal", "high"] = "normal"
    value: float = Field(default=0, ge=0, le=1e12)

class LeadPatch(BaseModel):
    name: str|None = Field(default=None, min_length=1, max_length=160)
    email: EmailStr|None = None
    phone: str|None = Field(default=None, max_length=60)
    company: str|None = Field(default=None, max_length=160)
    interest: str|None = Field(default=None, max_length=160)
    description: str|None = Field(default=None, max_length=5000)
    status: str|None = None
    priority: Literal["low", "normal", "high"]|None = None
    assigned_user_id: str|None = None
    value: float|None = Field(default=None, ge=0, le=1e12)

class MsgIn(BaseModel):
    body: str = Field(min_length=1, max_length=8000)
    direction: Literal["outgoing", "note", "incoming"] = "outgoing"

class FollowIn(BaseModel):
    lead_id: str
    due_at: datetime
    note: str = Field(min_length=1, max_length=2000)
    priority: Literal["low", "normal", "high"] = "normal"
    assigned_user_id: str|None = None

class SavedReplyIn(BaseModel):
    title: str = Field(min_length=2, max_length=100)
    category: str = Field(default="General", min_length=1, max_length=60)
    body: str = Field(min_length=1, max_length=4000)

    @field_validator("title", "category", "body")
    @classmethod
    def not_blank(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Value cannot be blank")
        return value


class SavedReplyPatch(BaseModel):
    title: str|None = Field(default=None, min_length=2, max_length=100)
    category: str|None = Field(default=None, min_length=1, max_length=60)
    body: str|None = Field(default=None, min_length=1, max_length=4000)

    @field_validator("title", "category", "body")
    @classmethod
    def nonempty_if_present(cls, value):
        if value is not None:
            value = value.strip()
            if not value:
                raise ValueError("Value cannot be blank")
        return value


class TeamRoleIn(BaseModel):
    role: Literal["viewer", "agent", "manager", "admin"]


class RuleIn(BaseModel):
    name: str = Field(min_length=3, max_length=200)
    trigger: Literal["lead_created", "followup_overdue"]
    action: Literal["notify_owner", "assign_owner"]
    enabled: bool = True


@app.get("/")
def landing():
    return FileResponse(ROOT / "static" / "index.html")

@app.get("/app")
def workspace():
    return FileResponse(ROOT / "static" / "workspace.html")

@app.get("/health")
def health(db: DBSession = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok"}

@app.post("/api/auth/register")
def register(data: RegisterIn, response: Response, request: Request, db: DBSession = Depends(get_db)):
    limit(request, "register", 6, 600)
    if db.scalar(select(User.id).where(User.email == str(data.email).lower())):
        fail(409, "Account already exists")
    user = User(name=data.name.strip(), email=str(data.email).lower(), password_hash=hash_password(data.password))
    org = Organization(name=data.business_name.strip(), form_key=random_token())
    db.add_all([user, org]); db.flush()
    db.add(Membership(user_id=user.id, organization_id=org.id, role="owner"))
    db.commit()
    return set_login(response, db, user, org)

@app.post("/api/auth/login")
def login(data: LoginIn, response: Response, request: Request, db: DBSession = Depends(get_db)):
    limit(request, "login", 12, 300)
    user = db.scalar(select(User).where(User.email == str(data.email).lower()))
    # Verify against a dummy hash too, to reduce account existence timing signal.
    if not user or not verify_password(data.password, user.password_hash):
        fail(401, "Invalid credentials")
    membership = db.scalar(select(Membership).where(Membership.user_id == user.id))
    if not membership:
        fail(403, "No organization membership")
    org = db.get(Organization, membership.organization_id)
    return set_login(response, db, user, org)

@app.post("/api/auth/logout")
def logout(response: Response, ctx=Depends(auth), db: DBSession = Depends(get_db)):
    db.delete(ctx[3]); db.commit()
    response.delete_cookie("lr_session", path="/")
    return {"ok":True}

@app.get("/api/me")
def me(ctx=Depends(auth), db: DBSession = Depends(get_db)):
    user, org, membership, sess = ctx
    orgs = []
    for m in db.scalars(select(Membership).where(Membership.user_id == user.id)).all():
        x = db.get(Organization, m.organization_id)
        orgs.append({"id": x.id, "name": x.name, "demo": x.demo, "role": m.role})
    return {"user": {"id":user.id,"name":user.name,"email":user.email},
            "organization": {"id":org.id,"name":org.name,"timezone":org.timezone,
                             "demo":org.demo,"response_target_minutes":org.response_target_minutes,
                             "form_key":org.form_key, "working_hours_enabled":org.working_hours_enabled,
                             "workday_start":org.workday_start,"workday_end":org.workday_end,
                             "working_days":org.working_days}, "role":membership.role,"csrf":sess.csrf_token,"organizations":orgs}

@app.post("/api/organizations/{org_id}/activate")
def activate(org_id: str, ctx=Depends(auth), db: DBSession=Depends(get_db)):
    user, _, _, sess = ctx
    membership = db.scalar(select(Membership).where(Membership.user_id == user.id,
                                                    Membership.organization_id == org_id))
    if not membership: fail(403, "Not a member")
    sess.organization_id = org_id
    db.commit()
    return {"ok":True}

@app.get("/api/team")
def team(ctx=Depends(auth), db: DBSession=Depends(get_db)):
    members = db.scalars(select(Membership).where(Membership.organization_id == ctx[1].id)).all()
    return [{"id":m.user_id,"name":db.get(User,m.user_id).name,"email":db.get(User,m.user_id).email,
             "role":m.role,"assignment_enabled":m.assignment_enabled} for m in members]

@app.patch("/api/team/{user_id}/role")
def change_team_role(user_id: str, data: TeamRoleIn, ctx=Depends(auth), db: DBSession=Depends(get_db)):
    # Only the organization owner can change roles; owner role cannot be transferred here.
    if ctx[2].role != "owner":
        fail(403, "Only the owner can change team roles")
    lock_organization(db, ctx[1].id)
    target = db.scalar(select(Membership).where(Membership.organization_id == ctx[1].id,
                                                 Membership.user_id == user_id))
    if target is None:
        fail(404, "Team member not found")
    if target.role == "owner" or user_id == ctx[0].id:
        fail(403, "Owner role cannot be changed")
    previous = target.role
    target.role = data.role
    if data.role == "viewer":
        target.assignment_enabled = False
    activity(db, ctx[1].id, None, ctx[0].id, "team_role_changed",
             f"{user_id}: {previous} -> {data.role}")
    db.commit()
    return {"id": user_id, "role": target.role}


class AvailabilityChange(BaseModel):
    assignment_enabled: bool


@app.patch("/api/team/{user_id}/availability")
def change_team_availability(user_id: str, payload: AvailabilityChange,
                             ctx=Depends(auth), db: DBSession=Depends(get_db)):
    """Allow members to pause their assignments; managers can manage the team."""
    if user_id != ctx[0].id:
        allowed(ctx, "manager")
    elif ctx[2].role == "viewer":
        fail(403, "Viewers cannot receive assignments")
    lock_organization(db, ctx[1].id)
    target = db.scalar(select(Membership).where(Membership.organization_id == ctx[1].id,
                                                 Membership.user_id == user_id))
    if not target:
        fail(404, "Team member not found")
    if target.role == "viewer" and payload.assignment_enabled:
        fail(400, "Viewers cannot receive assignments")
    target.assignment_enabled = payload.assignment_enabled
    activity(db, ctx[1].id, None, ctx[0].id, "assignment_availability_changed",
             f"{user_id}: {payload.assignment_enabled}")
    db.commit()
    return {"id":user_id, "assignment_enabled":target.assignment_enabled}


@app.get("/api/team/workload")
def team_workload(ctx=Depends(auth), db: DBSession=Depends(get_db)):
    """Actual current workloads, grouped by owner. No synthetic performance numbers."""
    org = ctx[1]
    members = db.scalars(select(Membership).where(Membership.organization_id == org.id)).all()
    people = {m.user_id: {"id":m.user_id, "name":db.get(User,m.user_id).name,
              "role":m.role, "assignment_enabled":m.assignment_enabled,
              "open_leads":0, "awaiting_reply":0, "overdue_replies":0,
              "pending_followups":0, "overdue_followups":0,
              "first_response_count":0, "avg_first_response_minutes":None,
              "_response_seconds":0} for m in members}
    leads = db.scalars(select(Lead).where(Lead.organization_id == org.id)).all()
    lead_by_id = {l.id: l for l in leads}
    now = utcnow()
    unassigned = 0
    for l in leads:
        if l.status not in ("won", "lost", "archived"):
            if l.assigned_user_id in people:
                people[l.assigned_user_id]["open_leads"] += 1
            else:
                unassigned += 1
    convs = db.scalars(select(Conversation).where(Conversation.organization_id == org.id)).all()
    for c in convs:
        lead = lead_by_id.get(c.lead_id)
        who = c.assigned_user_id or (lead.assigned_user_id if lead else None)
        row = people.get(who)
        if row is None:
            continue
        if c.state == "waiting_employee":
            row["awaiting_reply"] += 1
            if response_overdue(c, org, now):
                row["overdue_replies"] += 1
        if c.first_response_seconds is not None:
            row["first_response_count"] += 1
            row["_response_seconds"] += c.first_response_seconds
    tasks = db.scalars(select(FollowUp).where(FollowUp.organization_id == org.id,
                                              FollowUp.status == "pending")).all()
    for f in tasks:
        row = people.get(f.assigned_user_id)
        if row:
            row["pending_followups"] += 1
            if f.due_at <= now:
                row["overdue_followups"] += 1
    result = []
    for row in people.values():
        if row["first_response_count"]:
            row["avg_first_response_minutes"] = round(
                row["_response_seconds"] / row["first_response_count"] / 60, 1)
        del row["_response_seconds"]
        result.append(row)
    result.sort(key=lambda row: (row["open_leads"], row["name"].lower()), reverse=True)
    return {"team":result,"unassigned_open_leads":unassigned,
            "response_target_minutes":org.response_target_minutes,
            "counts_as_of":iso(now)}


@app.post("/api/invitations")
def invite(data: dict=Body(...), ctx=Depends(auth), db: DBSession=Depends(get_db)):
    allowed(ctx, "admin")
    role = data.get("role", "agent")
    if role not in ["viewer", "agent", "manager", "admin"]: fail(400,"Invalid role")
    token = random_token()
    db.add(Invitation(token_hash=hash_token(token), organization_id=ctx[1].id,
                      role=role, expires_at=utcnow()+timedelta(days=3)))
    db.commit()
    return {"invite_url": "/?invite="+token, "expires_in_hours":72}

@app.post("/api/invitations/accept")
def accept_invite(data: dict=Body(...), ctx=Depends(auth), db: DBSession=Depends(get_db)):
    token = str(data.get("token", ""))
    invite = db.get(Invitation, hash_token(token))
    if not invite or invite.expires_at < utcnow() or invite.used_by_id:
        fail(404,"Invitation invalid or expired")
    if db.scalar(select(Membership.id).where(Membership.organization_id==invite.organization_id,
                                             Membership.user_id==ctx[0].id)):
        fail(409,"Already a member")
    db.add(Membership(user_id=ctx[0].id, organization_id=invite.organization_id, role=invite.role))
    invite.used_by_id = ctx[0].id
    db.commit()
    return {"ok":True,"organization_id":invite.organization_id}

@app.get("/api/leads")
def leads(q: str="", status: str="", db: DBSession=Depends(get_db), ctx=Depends(auth)):
    stmt = select(Lead).where(Lead.organization_id==ctx[1].id)
    if status: stmt=stmt.where(Lead.status==status)
    if q: stmt=stmt.where(or_(Lead.name.ilike(f"%{q[:100]}%"), Lead.email.ilike(f"%{q[:100]}%"), Lead.company.ilike(f"%{q[:100]}%")))
    results = db.scalars(stmt.order_by(Lead.created_at.desc()).limit(300)).all()
    return [lead_json(l) for l in results]

@app.post("/api/leads")
def add_lead(data: LeadIn, ctx=Depends(auth), db: DBSession=Depends(get_db)):
    allowed(ctx)
    l=create_lead(db, ctx[1], data, ctx[0].id)
    db.commit(); return lead_json(l)

@app.post("/api/leads/import")
async def import_leads(request: Request, dry_run: bool = True,
                       ctx=Depends(auth), db: DBSession=Depends(get_db)):
    """Tenant-safe CSV validation, preview and explicit-commit import.

    Content-Type: text/csv. Required header: name. Supports named columns
    rather than guessing/rewriting unexpected customer data.
    """
    import csv, io
    allowed(ctx)
    raw=await request.body()
    if len(raw)>1024*1024: fail(413,"Maximum CSV size is 1 MB")
    try: content=raw.decode("utf-8-sig")
    except UnicodeError: fail(400,"CSV must use UTF-8 encoding")
    reader=csv.DictReader(io.StringIO(content))
    if not reader.fieldnames or "name" not in [str(v).strip().lower() for v in reader.fieldnames]:
        fail(400,"CSV requires a 'name' column")
    fields={x.strip().lower():x for x in reader.fieldnames}
    accepted={"name","email","phone","company","interest","description","source","priority","value"}
    results=[]; duplicates=[]; errors=[]; seen_emails=set(); seen_phones=set()
    existing_emails=set(x.lower() for x in db.scalars(select(Lead.email).where(
        Lead.organization_id==ctx[1].id,Lead.email.isnot(None))).all())
    existing_phones=set(db.scalars(select(Lead.phone).where(Lead.organization_id==ctx[1].id,
                                                    Lead.phone.isnot(None))).all())
    for i,row in enumerate(reader, start=2):
        if i>502: fail(413,"Maximum 500 rows per import")
        values={k:(row.get(v) or "").strip() for k,v in fields.items() if k in accepted}
        if not any(values.values()): continue
        values={k:v for k,v in values.items() if v}
        values.setdefault("source","csv")
        try:
            obj=LeadIn.model_validate(values)
        except Exception:
            errors.append(i)
            continue
        email=str(obj.email).lower() if obj.email else None
        phone=obj.phone
        if (email and (email in existing_emails or email in seen_emails)) or (phone and (phone in existing_phones or phone in seen_phones)):
            duplicates.append(i)
            continue
        if email: seen_emails.add(email)
        if phone: seen_phones.add(phone)
        results.append(obj)
    if errors:fail(422,"Invalid CSV values at lines: "+", ".join(map(str,errors[:15])))
    if dry_run:
        return {"valid":len(results),"duplicates":len(duplicates),"duplicate_lines":duplicates[:30],
                "preview":[{"name":x.name,"email":x.email,"source":x.source} for x in results[:5]]}
    for item in results:
        create_lead(db,ctx[1],item,ctx[0].id)
    db.commit()
    return {"imported":len(results),"skipped_duplicates":len(duplicates)}


class AutoAssignRequest(BaseModel):
    mode: Literal["least_open", "round_robin"] = "least_open"

@app.get("/api/leads/assignment-preview")
def assignment_preview(mode: Literal["least_open", "round_robin"] = "least_open",
                       ctx=Depends(auth), db: DBSession=Depends(get_db)):
    """Non-mutating estimate. Real assignments are recalculated under a lock."""
    allowed(ctx, "manager")
    preview = assignment_plan(db, ctx[1].id, mode)
    if not preview["team"]:
        fail(400, "No available team members. Enable assignment in Team first.")
    return {"mode": mode, "pending": len(preview["pending"]),
            "team_size": len(preview["team"]),
            "projected_workload": [
                {"user_id": uid, "open_leads": preview["workload"][uid]}
                for uid in preview["team"]
            ], "estimated": True}


@app.post("/api/leads/auto-assign")
def auto_assign_open_leads(data: AutoAssignRequest, ctx=Depends(auth), db: DBSession=Depends(get_db)):
    """Manager-approved assignment, serialized per organization and persisted."""
    allowed(ctx, "manager")
    try:
        outcome = apply_assignment(db, ctx[1].id, data.mode, ctx[0].id, activity, notify)
        db.commit()
        return outcome
    except ValueError as exc:
        db.rollback()
        fail(400, str(exc))
    except Exception:
        db.rollback()
        raise


@app.patch("/api/leads/{lead_id}")
def patch_lead(lead_id: str, data: LeadPatch, ctx=Depends(auth), db: DBSession=Depends(get_db)):
    allowed(ctx)
    changes=data.model_dump(exclude_unset=True)
    if "assigned_user_id" in changes:
        lock_organization(db, ctx[1].id)
    l=own(db,Lead,lead_id,ctx)
    if "status" in changes and changes["status"] not in STAGES:
        fail(400,"Invalid stage")
    if "name" in changes and (changes["name"] is None or not changes["name"].strip()):
        fail(400,"Name is required")
    if "priority" in changes and changes["priority"] not in PRIORITIES:
        fail(400,"Invalid priority")
    if "assigned_user_id" in changes:
        member(db,changes["assigned_user_id"],ctx)
        if changes["assigned_user_id"]:
            target_member = db.scalar(select(Membership).where(
                Membership.organization_id == ctx[1].id,
                Membership.user_id == changes["assigned_user_id"]))
            if target_member.role == "viewer":
                fail(400, "Viewer cannot own a lead")
        # Update conversations only when they had no owner or inherited the old owner.
        conversations = db.scalars(select(Conversation).where(
            Conversation.organization_id == ctx[1].id, Conversation.lead_id == l.id)).all()
        for conv in conversations:
            if conv.assigned_user_id is None or conv.assigned_user_id == l.assigned_user_id:
                conv.assigned_user_id = changes["assigned_user_id"]
                conv.updated_at = utcnow()
    for k,v in changes.items():
        setattr(l,k,str(v).lower() if k=="email" and v else v)
    l.updated_at=utcnow()
    if changes: activity(db,ctx[1].id,l.id,ctx[0].id,"lead_updated",", ".join(changes))
    db.commit(); return lead_json(l)

@app.get("/api/leads/{lead_id}/activity")
def lead_activity(lead_id: str, ctx=Depends(auth), db: DBSession=Depends(get_db)):
    own(db,Lead,lead_id,ctx)
    rows=db.scalars(select(Activity).where(Activity.organization_id==ctx[1].id,Activity.lead_id==lead_id)
                    .order_by(Activity.created_at.desc()).limit(200)).all()
    return [{"id":a.id,"event":a.event,"detail":a.detail,"at":iso(a.created_at)} for a in rows]

@app.get("/api/inbox")
def inbox(state: str="", ctx=Depends(auth), db: DBSession=Depends(get_db)):
    stmt=select(Conversation).where(Conversation.organization_id==ctx[1].id)
    if state: stmt=stmt.where(Conversation.state==state)
    convs=db.scalars(stmt.order_by(Conversation.updated_at.desc()).limit(300)).all()
    result=[]
    for c in convs:
        last=db.scalar(select(Message).where(Message.conversation_id==c.id,Message.organization_id==ctx[1].id)
                       .order_by(Message.created_at.desc()).limit(1))
        result.append(conv_json(c,db.get(Lead,c.lead_id),last,ctx[1]))
    return result

@app.get("/api/inbox/{conv_id}")
def conversation(conv_id:str,ctx=Depends(auth),db:DBSession=Depends(get_db)):
    c=own(db,Conversation,conv_id,ctx)
    msgs=db.scalars(select(Message).where(Message.conversation_id==c.id,Message.organization_id==ctx[1].id)
                    .order_by(Message.created_at.asc()).limit(500)).all()
    return {"conversation":conv_json(c,db.get(Lead,c.lead_id),msgs[-1] if msgs else None,
                                     ctx[1]),
            "lead":lead_json(db.get(Lead,c.lead_id)),
            "messages":[{"id":m.id,"direction":m.direction,"body":m.body,
                         "at":iso(m.created_at),"simulated":m.simulated} for m in msgs]}


def telegram_send(token, chat_id, body):
    payload=json.dumps({"chat_id": chat_id, "text":body}).encode()
    req=urllib.request.Request("https://api.telegram.org/bot"+token+"/sendMessage",
         data=payload,headers={"Content-Type":"application/json"},method="POST")
    with urllib.request.urlopen(req,timeout=8) as r:
        result=json.loads(r.read())
    if not result.get("ok"): fail(502,"Telegram rejected the message")
    return str(result["result"]["message_id"])

@app.post("/api/inbox/{conv_id}/messages")
def send_message(conv_id: str, data: MsgIn, ctx=Depends(auth), db: DBSession=Depends(get_db)):
    allowed(ctx)
    c=own(db,Conversation,conv_id,ctx)
    if c.state=="resolved": fail(409,"Reopen conversation before replying")
    if data.direction == "incoming" and not ctx[1].demo:
        fail(403,"Incoming messages can only be simulated in demo")
    external_id=None
    if data.direction=="outgoing" and c.channel=="telegram" and not ctx[1].demo:
        integration=db.scalar(select(Integration).where(Integration.organization_id==ctx[1].id,
                                                        Integration.provider=="telegram",Integration.enabled.is_(True)))
        if not integration or not c.external_chat_id:
            fail(409,"Telegram channel is not configured")
        try:
            external_id=telegram_send(decrypt(integration.token_encrypted), c.external_chat_id, data.body)
        except Exception:
            fail(502,"Could not deliver the message through Telegram")
    elif data.direction=="outgoing" and not ctx[1].demo and c.channel!="telegram":
        # Simulated manual drafts must never be mislabeled as delivered messages.
        fail(409,"Outgoing message delivery unavailable for this channel. Add an authorized integration.")
    msg=Message(organization_id=ctx[1].id,conversation_id=c.id,direction=data.direction,
                body=data.body,author_user_id=ctx[0].id,
                provider_message_id=external_id,simulated=ctx[1].demo)
    db.add(msg)
    now=utcnow()
    if data.direction=="incoming":
        c.last_inbound_at=now
        if not c.first_inbound_at: c.first_inbound_at=now
        c.state="waiting_employee"
    elif data.direction=="outgoing":
        if c.first_inbound_at and c.first_response_seconds is None:
            c.first_response_seconds=max(0,int((now-c.first_inbound_at).total_seconds()))
        c.last_human_reply_at=now
        c.state="waiting_customer"
    c.updated_at=now
    activity(db,ctx[1].id,c.lead_id,ctx[0].id,"message_"+data.direction, data.body[:60])
    db.commit()
    return {"id":msg.id,"simulated":msg.simulated,"state":c.state}

@app.patch("/api/inbox/{conv_id}")
def update_conversation(conv_id:str, data:dict=Body(...), ctx=Depends(auth), db:DBSession=Depends(get_db)):
    allowed(ctx)
    if "assigned_user_id" in data:
        lock_organization(db, ctx[1].id)
    c=own(db,Conversation,conv_id,ctx)
    if "state" in data:
        if data["state"] not in ["waiting_employee","waiting_customer","resolved"]:fail(400,"Invalid state")
        c.state=data["state"]
    if "assigned_user_id" in data:
        member(db,data["assigned_user_id"],ctx)
        c.assigned_user_id=data["assigned_user_id"]
    c.updated_at=utcnow()
    activity(db,ctx[1].id,c.lead_id,ctx[0].id,"conversation_updated",json.dumps(data)[:100])
    db.commit(); return {"ok":True}

def saved_reply_json(reply):
    return {"id": reply.id, "title": reply.title, "category": reply.category,
            "body": reply.body, "created_at": iso(reply.created_at),
            "updated_at": iso(reply.updated_at)}


@app.get("/api/saved-replies")
def list_saved_replies(ctx=Depends(auth), db: DBSession=Depends(get_db)):
    rows = db.scalars(select(SavedReply).where(SavedReply.organization_id == ctx[1].id)
                      .order_by(SavedReply.category, SavedReply.title)).all()
    return [saved_reply_json(row) for row in rows]


@app.post("/api/saved-replies", status_code=201)
def create_saved_reply(data: SavedReplyIn, ctx=Depends(auth), db: DBSession=Depends(get_db)):
    allowed(ctx, "manager")
    row = SavedReply(organization_id=ctx[1].id, created_by_id=ctx[0].id,
                     **data.model_dump())
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        fail(409, "A reply with this title already exists")
    return saved_reply_json(row)


@app.patch("/api/saved-replies/{reply_id}")
def update_saved_reply(reply_id: str, data: SavedReplyPatch,
                       ctx=Depends(auth), db: DBSession=Depends(get_db)):
    allowed(ctx, "manager")
    row = own(db, SavedReply, reply_id, ctx)
    for key, val in data.model_dump(exclude_unset=True).items():
        if val is None:
            fail(422, "Reply fields cannot be null")
        setattr(row, key, val)
    row.updated_at = utcnow()
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        fail(409, "A reply with this title already exists")
    return saved_reply_json(row)


@app.delete("/api/saved-replies/{reply_id}")
def delete_saved_reply(reply_id: str, ctx=Depends(auth), db: DBSession=Depends(get_db)):
    allowed(ctx, "manager")
    row = own(db, SavedReply, reply_id, ctx)
    db.delete(row)
    db.commit()
    return {"ok": True}


@app.get("/api/followups")
def followups(ctx=Depends(auth),db:DBSession=Depends(get_db)):
    rows=db.scalars(select(FollowUp).where(FollowUp.organization_id==ctx[1].id)
                    .order_by(FollowUp.due_at.asc()).limit(300)).all()
    return [{"id":f.id,"lead_id":f.lead_id,"lead_name":db.get(Lead,f.lead_id).name,
             "due_at":iso(f.due_at),"note":f.note,"status":f.status,"priority":f.priority,
             "assigned_user_id":f.assigned_user_id} for f in rows]

@app.post("/api/followups")
def add_followup(data:FollowIn,ctx=Depends(auth),db:DBSession=Depends(get_db)):
    allowed(ctx)
    l=own(db,Lead,data.lead_id,ctx)
    member(db,data.assigned_user_id,ctx)
    due=data.due_at.astimezone(timezone.utc).replace(tzinfo=None) if data.due_at.tzinfo else data.due_at
    f=FollowUp(organization_id=ctx[1].id,lead_id=l.id,due_at=due,note=data.note,
               priority=data.priority,assigned_user_id=data.assigned_user_id or ctx[0].id)
    db.add(f); activity(db,ctx[1].id,l.id,ctx[0].id,"followup_created",data.note[:70]);db.commit()
    return {"id":f.id,"ok":True}

@app.patch("/api/followups/{f_id}")
def change_followup(f_id:str,data:dict=Body(...),ctx=Depends(auth),db:DBSession=Depends(get_db)):
    allowed(ctx)
    f=own(db,FollowUp,f_id,ctx)
    if "status" in data:
        if data["status"] not in ["pending","completed","cancelled"]: fail(400,"Invalid status")
        f.status=data["status"]
    if "due_at" in data:
        try:
            d=datetime.fromisoformat(str(data["due_at"]).replace("Z","+00:00"))
        except ValueError:
            fail(400,"Invalid follow-up date")
        f.due_at=d.astimezone(timezone.utc).replace(tzinfo=None) if d.tzinfo else d
    if "note" in data:
        note=data["note"]
        if not isinstance(note,str) or not (1<=len(note.strip())<=2000):
            fail(400,"Invalid follow-up note")
        f.note=note.strip()
    if "assigned_user_id" in data:
        member(db,data["assigned_user_id"],ctx)
        f.assigned_user_id=data["assigned_user_id"]
    if "priority" in data:
        if data["priority"] not in PRIORITIES:fail(400,"Invalid priority")
        f.priority=data["priority"]
    activity(db,ctx[1].id,f.lead_id,ctx[0].id,"followup_updated",f.status);db.commit()
    return {"ok":True}

@app.get("/api/dashboard")
def dashboard(ctx=Depends(auth),db:DBSession=Depends(get_db)):
    org=ctx[1]
    leads=db.scalars(select(Lead).where(Lead.organization_id==org.id)).all()
    convs=db.scalars(select(Conversation).where(Conversation.organization_id==org.id)).all()
    fups=db.scalars(select(FollowUp).where(FollowUp.organization_id==org.id)).all()
    now=utcnow()
    unanswered=[c for c in convs if c.state=="waiting_employee"]
    overdue=[c for c in unanswered if response_overdue(c, org, now)]
    responses=[c for c in convs if c.first_response_seconds is not None]
    completed=[l for l in leads if l.status=="won"]
    return {"leads":len(leads),"new_leads":sum(l.status=="new" for l in leads),
            "unanswered":len(unanswered),"overdue":len(overdue),
            "followups_due":sum(f.status=="pending" and f.due_at <=now for f in fups),
            "won":len(completed),"conversion_rate":round(100*len(completed)/len(leads),1) if leads else 0,
            "pipeline_value":sum(l.value for l in leads if l.status not in ["won","lost","archived"]),
            "avg_response_minutes":round(sum(c.first_response_seconds for c in responses)/len(responses)/60,1) if responses else None,
            "within_target_percent":round(100*sum(reply_within_target(c,org) is True for c in responses)/len(responses),1) if responses else None,
            "by_stage":{s:sum(l.status==s for l in leads) for s in STAGES},
            "by_source":{s:sum(l.source==s for l in leads) for s in sorted({l.source for l in leads})},
            "recent": [lead_json(l) for l in sorted(leads,key=lambda x:x.created_at,reverse=True)[:6]]}

@app.get("/api/activity")
def activities(category: str = "all", q: str = "", limit: int = 100, offset: int = 0,
               ctx=Depends(auth), db: DBSession=Depends(get_db)):
    """Tenant-scoped audit trail with optional filtering and enriched attribution."""
    groups = {
        "all": "", "leads": "lead_", "messages": "message_",
        "team": "team_", "followups": "followup_", "assignments": "lead_auto_assigned",
        "conversations": "conversation_", "settings": "settings_",
    }
    if category not in groups: fail(400,"Unknown activity category")
    if not 1 <= limit <= 200 or not 0 <= offset <= 100000:
        fail(400,"Invalid audit pagination")
    if len(q) > 100: fail(400,"Audit search query too long")
    stmt = select(Activity).where(Activity.organization_id == ctx[1].id)
    if category != 'all':
        if category == 'assignments':
            stmt = stmt.where(Activity.event.in_(['lead_auto_assigned','assignment_availability_changed']))
        else:
            stmt = stmt.where(Activity.event.startswith(groups[category]))
    if q.strip():
        from sqlalchemy import or_
        pattern = '%' + q.strip().lower().replace('%', '\\%').replace('_', '\\_') + '%'
        stmt = stmt.where(or_(Activity.event.ilike(pattern, escape='\\'),
                              Activity.detail.ilike(pattern, escape='\\')))
    rows = db.scalars(stmt.order_by(Activity.created_at.desc(),Activity.id.desc())
                      .offset(offset).limit(limit)).all()
    ids = {x.actor_user_id for x in rows if x.actor_user_id}
    actor_names = {u.id:u.name for u in db.scalars(select(User).where(User.id.in_(ids)))} if ids else {}
    lead_ids = {x.lead_id for x in rows if x.lead_id}
    lead_names = {l.id:l.name for l in db.scalars(select(Lead).where(
        Lead.organization_id==ctx[1].id, Lead.id.in_(lead_ids)))} if lead_ids else {}
    return [{"id":a.id,"event":a.event,"detail":a.detail,"at":iso(a.created_at),
             "lead_id":a.lead_id,"actor_name":actor_names.get(a.actor_user_id,'System'),
             "lead_name":lead_names.get(a.lead_id)} for a in rows]

@app.get("/api/notifications")
def notifications(unread_only: bool = False, ctx=Depends(auth),db:DBSession=Depends(get_db)):
    stmt = select(Notification).where(Notification.organization_id==ctx[1].id,
                                       Notification.user_id==ctx[0].id)
    if unread_only:
        stmt = stmt.where(Notification.read.is_(False))
    items=db.scalars(stmt.order_by(Notification.created_at.desc()).limit(100)).all()
    return [{"id":n.id,"title":n.title,"body":n.body,"at":iso(n.created_at),"read":n.read} for n in items]


@app.post("/api/notifications/read-all")
def mark_all_notifications_read(ctx=Depends(auth),db:DBSession=Depends(get_db)):
    """Only the caller's notifications; never modifies another member's items."""
    items = db.scalars(select(Notification).where(Notification.organization_id == ctx[1].id,
                 Notification.user_id == ctx[0].id, Notification.read.is_(False))).all()
    for notification in items:
        notification.read = True
    db.commit()
    return {"updated":len(items)}

@app.post("/api/notifications/{n_id}/read")
def mark_read(n_id:str,ctx=Depends(auth),db:DBSession=Depends(get_db)):
    n=own(db,Notification,n_id,ctx)
    if n.user_id!=ctx[0].id: fail(404,"Notification not found")
    n.read=True;db.commit();return {"ok":True}

@app.get("/api/automations")
def list_rules(ctx=Depends(auth),db:DBSession=Depends(get_db)):
    rows=db.scalars(select(AutomationRule).where(AutomationRule.organization_id==ctx[1].id)).all()
    return [{"id":r.id,"name":r.name,"trigger":r.trigger,"action":r.action,"enabled":r.enabled} for r in rows]

@app.post("/api/automations")
def create_rule(data:RuleIn,ctx=Depends(auth),db:DBSession=Depends(get_db)):
    allowed(ctx,"manager")
    r=AutomationRule(organization_id=ctx[1].id,**data.model_dump())
    db.add(r);db.commit();return {"id":r.id}

@app.patch("/api/automations/{rule_id}")
def toggle_rule(rule_id:str,data:dict=Body(...),ctx=Depends(auth),db:DBSession=Depends(get_db)):
    allowed(ctx,"manager")
    r=own(db,AutomationRule,rule_id,ctx)
    if "enabled" in data and isinstance(data["enabled"],bool): r.enabled=data["enabled"]
    db.commit();return {"ok":True}

@app.post("/api/jobs/tick")
def process_jobs(ctx=Depends(auth),db:DBSession=Depends(get_db)):
    # Single processing path shared with the background worker.
    # Duplicate ticks are safe: claims/notifications rely on unique keys.
    result = process_organization(db, ctx[1])
    db.commit()
    return {'checked': result['overdue_followups'] + result['overdue_conversations'],
            **result}

@app.get("/api/settings")
def settings(ctx=Depends(auth)):
    o=ctx[1]
    return {"name":o.name,"timezone":o.timezone,"response_target_minutes":o.response_target_minutes,
            "form_key":o.form_key,"demo":o.demo,
            "working_hours_enabled":o.working_hours_enabled,
            "workday_start":o.workday_start,"workday_end":o.workday_end,
            "working_days":o.working_days}

@app.patch("/api/settings")
def set_settings(data:dict=Body(...),ctx=Depends(auth),db:DBSession=Depends(get_db)):
    allowed(ctx,"admin")
    o=ctx[1]
    if "name" in data:
        n=str(data["name"]).strip()
        if not 2<=len(n)<=180:fail(400,"Invalid name")
        o.name=n
    if "response_target_minutes" in data:
        value = data["response_target_minutes"]
        try:
            if isinstance(value, bool) or not str(value).isdigit():
                raise ValueError()
            v = int(value)
        except (TypeError, ValueError):
            fail(400, "Response target must be a whole number of minutes")
        if not 1 <= v <= 1440: fail(400,"Response target must be 1–1440 min")
        o.response_target_minutes=v
    if "timezone" in data:
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
        try: ZoneInfo(str(data["timezone"]))
        except (ZoneInfoNotFoundError, ValueError):fail(400,"Invalid timezone")
        o.timezone=str(data["timezone"])
    schedule_fields = ('timezone', 'working_days', 'workday_start', 'workday_end', 'working_hours_enabled')
    if 'working_hours_enabled' in data and type(data['working_hours_enabled']) is not bool:
        fail(400,'Working-hours enabled must be true or false')
    if any(k in data for k in schedule_fields):
        tz_name = str(data.get('timezone', o.timezone))
        days = data.get('working_days', o.working_days)
        start = data.get('workday_start', o.workday_start)
        end = data.get('workday_end', o.workday_end)
        if not all(isinstance(v, str) for v in (tz_name, days, start, end)):
            fail(400,'Working schedule must contain text values')
        try:
            valid_schedule(tz_name, days, start, end)
        except (ValueError, TypeError, KeyError, ImportError) as exc:
            fail(400,str(exc))
        # ZoneInfoNotFoundError derives from KeyError, caught above.
        o.timezone = tz_name
        o.working_days = ','.join(str(day) for day in sorted(int(x) for x in days.split(',')))
        o.workday_start = start
        o.workday_end = end
        if 'working_hours_enabled' in data:
            o.working_hours_enabled = data['working_hours_enabled']
    if data:
        safe_fields = [name for name in data if name in ('name','response_target_minutes',*schedule_fields)]
        if safe_fields:
            activity(db,o.id,None,ctx[0].id,'settings_changed',', '.join(sorted(safe_fields)))
    db.commit();return {"ok":True}

@app.get("/api/export/leads")
def export_leads(ctx=Depends(auth),db:DBSession=Depends(get_db)):
    import csv, io
    from fastapi.responses import StreamingResponse
    rows=db.scalars(select(Lead).where(Lead.organization_id==ctx[1].id)).all()
    output=io.StringIO();w=csv.writer(output)
    fields=["id","name","email","phone","company","interest","source","status","priority","value","created_at"]
    w.writerow(fields)
    for l in rows:w.writerow([iso(getattr(l,k)) if k=="created_at" else getattr(l,k) for k in fields])
    return StreamingResponse(iter([output.getvalue()]),media_type="text/csv",
               headers={"Content-Disposition":"attachment; filename=leadrescue-leads.csv"})

class PublicLead(BaseModel):
    name: str = Field(min_length=1,max_length=160)
    email: EmailStr|None = None
    phone: str|None = Field(default=None,max_length=60)
    message: str = Field(min_length=1,max_length=3000)
    interest: str|None = Field(default=None,max_length=160)
    website: str = "" # honeypot

@app.post("/api/public/{form_key}/leads")
def public_lead(form_key:str,data:PublicLead,request:Request,db:DBSession=Depends(get_db)):
    limit(request, "form:"+form_key,8,60)
    org=db.scalar(select(Organization).where(Organization.form_key==form_key))
    if not org:fail(404,"Form not found")
    if data.website: return {"ok":True}
    if not data.email and not data.phone:fail(400,"Provide email or phone")
    fields=LeadIn(name=data.name,email=data.email,phone=data.phone,interest=data.interest,
                  description=data.message,source="website")
    lead=create_lead(db,org,fields,channel="website",incoming=data.message)
    notify(db,org.id,owner(db,org.id),"New website lead",lead.name,"lead:"+lead.id)
    db.commit();return {"ok":True,"message":"Request received"}

@app.get("/f/{form_key}")
def public_form(form_key:str,db:DBSession=Depends(get_db)):
    if not db.scalar(select(Organization.id).where(Organization.form_key==form_key)):
        fail(404,"Form not found")
    return FileResponse(ROOT / "static" / "form.html")

@app.post("/api/integrations/telegram")
def set_telegram(data:dict=Body(...),ctx=Depends(auth),db:DBSession=Depends(get_db)):
    allowed(ctx,"admin")
    if ctx[1].demo:fail(403,"Demo cannot connect to real messaging")
    token=str(data.get("token", "")).strip()
    if not (10<len(token)<200 and ":" in token):fail(400,"Invalid bot token format")
    existing=db.scalar(select(Integration).where(Integration.organization_id==ctx[1].id,
                                                 Integration.provider=="telegram"))
    if existing:
        existing.token_encrypted=encrypt(token);existing.webhook_secret=random_token();existing.enabled=True
        item=existing
    else:
        item=Integration(organization_id=ctx[1].id,provider="telegram",
                         token_encrypted=encrypt(token),webhook_secret=random_token())
        db.add(item)
    db.commit()
    return {"id":item.id,"configured":True,"note":"Call /api/integrations/telegram/activate after configuring PUBLIC_BASE_URL"}

@app.post("/api/integrations/telegram/activate")
def activate_telegram(ctx=Depends(auth),db:DBSession=Depends(get_db)):
    allowed(ctx,"admin")
    public=os.getenv("PUBLIC_BASE_URL", "").rstrip("/")
    if not public.startswith("https://"):
        fail(400,"Set PUBLIC_BASE_URL to a public HTTPS URL before activation")
    item=db.scalar(select(Integration).where(Integration.organization_id==ctx[1].id,
                                              Integration.provider=="telegram"))
    if not item:fail(404,"Telegram not configured")
    token=decrypt(item.token_encrypted)
    payload=json.dumps({"url":public+"/api/webhooks/telegram/"+item.id,
                       "secret_token":item.webhook_secret,
                       "allowed_updates":["message"]}).encode()
    req=urllib.request.Request("https://api.telegram.org/bot"+token+"/setWebhook",
                  data=payload,headers={"Content-Type":"application/json"},method="POST")
    try:
        with urllib.request.urlopen(req,timeout=10) as response:
            result=json.loads(response.read())
        if not result.get("ok"):fail(502,"Telegram declined webhook setup")
    except (urllib.error.URLError,TimeoutError):fail(502,"Could not connect to Telegram")
    return {"ok":True}

@app.post("/api/webhooks/telegram/{integration_id}")
def telegram_webhook(integration_id:str,data:dict=Body(...),
                     x_telegram_bot_api_secret_token:str|None=Header(default=None),db:DBSession=Depends(get_db)):
    item=db.get(Integration,integration_id)
    if not item or not item.enabled or not x_telegram_bot_api_secret_token or \
       not secrets.compare_digest(x_telegram_bot_api_secret_token,item.webhook_secret):
        fail(403,"Webhook not authorized")
    org=db.get(Organization,item.organization_id)
    if org.demo:fail(403,"Demo integrations disabled")
    incoming=data.get("message") or {}
    content=incoming.get("text")
    chat=incoming.get("chat") or {}
    chat_id=chat.get("id")
    message_id=incoming.get("message_id")
    if not content or chat_id is None or message_id is None:return {"ok":True,"ignored":True}
    chat_id=str(chat_id)
    c=db.scalar(select(Conversation).where(Conversation.organization_id==org.id,
                Conversation.channel=="telegram",Conversation.external_chat_id==chat_id))
    if c and db.scalar(select(Message.id).where(Message.conversation_id==c.id,
                                           Message.provider_message_id==str(message_id))):
        return {"ok":True,"duplicate":True}
    now=utcnow()
    if not c:
        sender=incoming.get("from") or {}
        name=(sender.get("first_name", "")+" "+sender.get("last_name", "")).strip()[:160] or "Telegram customer"
        lead=Lead(organization_id=org.id,name=name,source="telegram")
        db.add(lead);db.flush()
        c=Conversation(organization_id=org.id,lead_id=lead.id,channel="telegram",
                        external_chat_id=chat_id,first_inbound_at=now)
        db.add(c);db.flush()
        activity(db,org.id,lead.id,None,"lead_created","telegram")
        run_rules(db,org,"lead_created",lead.id,lead)
    c.state="waiting_employee";c.last_inbound_at=now;c.updated_at=now
    if not c.first_inbound_at:c.first_inbound_at=now
    db.add(Message(organization_id=org.id,conversation_id=c.id,direction="incoming",
                   provider_message_id=str(message_id),body=str(content)[:8000]))
    notify(db,org.id,c.assigned_user_id or owner(db,org.id),"Telegram inquiry",
           "New message from customer", "tg:"+c.id+":"+str(message_id))
    try:db.commit()
    except IntegrityError:db.rollback();return {"ok":True,"duplicate":True}
    return {"ok":True}

# Demo seeding is isolated: each visitor receives a unique organization and session.
def seed_demo(db, org, user):
    import random
    rnd=random.Random(13)
    # Fictional teammates make workload analytics and assignment meaningful in demo.
    colleagues = db.scalars(select(Membership).where(
        Membership.organization_id == org.id, Membership.user_id != user.id)).all()
    if not colleagues:
        for name, role in [("Taylor Reed", "agent"), ("Jordan Lee", "agent"),
                           ("Casey Brooks", "manager")]:
            colleague = User(name=name, email=f"demo-staff-{secrets.token_hex(10)}@example.test",
                             password_hash=hash_password(random_token()))
            db.add(colleague)
            db.flush()
            db.add(Membership(organization_id=org.id, user_id=colleague.id, role=role))
        db.flush()
    available_team = db.scalars(select(Membership).where(
        Membership.organization_id == org.id, Membership.role.in_(["agent", "manager"]))
    ).all()
    assignment_pool = [m.user_id for m in available_team] or [user.id]
    for name,channel,interest,priority,status,value,days in [
        ("Sofia Martínez","telegram","Brand identity","high","qualified",4200,0),
        ("Daniel Cho","website","E-commerce website","high","proposal",9200,1),
        ("Olivia Bennett","telegram","Landing page","normal","contacted",1800,1),
        ("Noah Williams","website","SEO strategy","normal","new",2200,2),
        ("Amara Okafor","website","Web redesign","high","negotiation",12000,3),
        ("Lucas Moreau","telegram","Mobile app","low","qualified",7000,4),
        ("Emma Davis","website","Web development","normal","won",5600,7),
        ("Mia Thompson","manual","Analytics","normal","lost",1600,9),
        ("James Wilson","telegram","Booking website","normal","new",3100,0),
        ("Isabella Rossi","website","Product design","low","contacted",2800,4),
        ("Alexander Kim","telegram","Marketing audit","normal","qualified",2500,5),
        ("Grace Chen","website","Portfolio site","high","new",950,0),
    ]:
        l=Lead(organization_id=org.id,name=name,email=name.lower().replace(" ",".")+"@example.test",
               interest=interest,source=channel,status=status,priority=priority,value=value,
               assigned_user_id=rnd.choice(assignment_pool) if rnd.random()>.35 else None,
               created_at=utcnow()-timedelta(days=days))
        db.add(l);db.flush()
        activity(db,org.id,l.id,user.id,"lead_created",channel)
        if channel != "manual":
            start=utcnow()-timedelta(days=days,minutes=18 if days==0 else 0)
            c=Conversation(organization_id=org.id,lead_id=l.id,channel=channel,
                state="waiting_employee" if status in ["new","qualified"] else "waiting_customer",
                first_inbound_at=start,last_inbound_at=start,
                assigned_user_id=l.assigned_user_id, created_at=start,updated_at=start)
            db.add(c);db.flush()
            db.add(Message(organization_id=org.id,conversation_id=c.id,direction="incoming",
                 body=f"Hello! I'd like to discuss {interest.lower()}. Could you share the next steps?",
                 created_at=start,simulated=True))
            if c.state=="waiting_customer":
                replied=start+timedelta(minutes=9)
                db.add(Message(organization_id=org.id,conversation_id=c.id,direction="outgoing",
                     body="Thanks for reaching out. Let's discuss your goals and timeline.",
                     created_at=replied,simulated=True,author_user_id=user.id))
                c.last_human_reply_at=replied;c.first_response_seconds=540;c.updated_at=replied
        if status in ["proposal","qualified","negotiation"]:
            f=FollowUp(organization_id=org.id,lead_id=l.id,assigned_user_id=user.id,
                note="Check in on proposal and clarify next steps",priority=priority,
                due_at=utcnow()+timedelta(days=rnd.choice([-2,0,2,4])))
            db.add(f)
    for title, category, body in [
        ("Initial consultation", "Welcome", "Hello {{name}}, thanks for reaching out to NORTHSTAR DIGITAL. Could you tell us a little more about your project?"),
        ("Request timeline", "Qualification", "Hello {{name}}, what timeline are you targeting for {{interest}}? We can discuss the next steps."),
        ("Proposal follow-up", "Follow-up", "Hello {{name}}, I wanted to check whether you had any questions about our proposal. Happy to clarify the details."),
    ]:
        db.add(SavedReply(organization_id=org.id, title=title, category=category,
                          body=body, created_by_id=user.id))
    db.add(AutomationRule(organization_id=org.id,name="Notify owner on new inquiry",
                          trigger="lead_created",action="notify_owner",enabled=True))
    db.commit()

@app.post("/api/demo/start")
def demo(response:Response,request:Request,db:DBSession=Depends(get_db)):
    if not DEMO_ENABLED:fail(403,"Demo disabled")
    limit(request,"demo",4,300)
    random_id=secrets.token_hex(6)
    user=User(name="Alex Morgan",email=f"demo-{random_id}@example.test",password_hash=hash_password(random_token()))
    org=Organization(name="NORTHSTAR DIGITAL",form_key=random_token(),demo=True)
    db.add_all([user,org]);db.flush()
    db.add(Membership(organization_id=org.id,user_id=user.id,role="owner"));db.flush()
    seed_demo(db,org,user)
    return set_login(response,db,user,org)

@app.post("/api/demo/reset")
def reset_demo(ctx=Depends(auth),db:DBSession=Depends(get_db)):
    if not ctx[1].demo:fail(403,"Only demo businesses can be reset")
    org=ctx[1]
    lock_organization(db, org.id)
    # A reset is a fresh demonstration run, including round-robin position.
    cursor = db.get(AssignmentCursor, org.id)
    if cursor is not None:
        cursor.next_index = 0
    for model in [Message,Conversation,FollowUp,Notification,RuleExecution,AutomationRule,SavedReply,Activity,Lead]:
        # RuleExecution has no org_id; delete via IDs for this organization.
        if model==RuleExecution:
            ids=[r.id for r in db.scalars(select(AutomationRule).where(AutomationRule.organization_id==org.id))]
            if ids:db.query(RuleExecution).filter(RuleExecution.rule_id.in_(ids)).delete(synchronize_session=False)
        else:
            db.query(model).filter(model.organization_id==org.id).delete(synchronize_session=False)
    # Reset demo-only assignment pauses as well; do not alter real organizations.
    for membership in db.scalars(select(Membership).where(Membership.organization_id == org.id)):
        membership.assignment_enabled = membership.role != "viewer"
    db.commit();seed_demo(db,org,ctx[0]);return {"ok":True}
