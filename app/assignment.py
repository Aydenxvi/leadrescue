"""Transactional bulk assignment shared by the HTTP API and future workflows.

A serialized organization lock makes member selection, workload snapshots and
round-robin cursor updates part of the same database transaction. This supports
SQLite's single-writer model and PostgreSQL row-level locks; do not reuse for
other SQL dialects without reviewing their locking guarantees.
"""
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models import Organization, Membership, Lead, Conversation, AssignmentCursor, utcnow

ACTIVE_ROLES = ("agent", "manager", "admin", "owner")
CLOSED_STAGES = ("won", "lost", "archived")
ROLE_PRIORITY = {"agent": 0, "manager": 1, "admin": 2, "owner": 3}


def lock_organization(db: Session, org_id: str) -> None:
    """Acquire serialization before looking at eligible leads or team members.

    SQLite's standard Python driver uses legacy transaction management where
    SELECT statements don't open a DB-level transaction. Authentication's
    earlier SELECTs are therefore compatible with BEGIN IMMEDIATE.
    """
    dialect = db.get_bind().dialect.name
    if dialect == "sqlite":
        db.execute(text("BEGIN IMMEDIATE"))
    elif dialect == "postgresql":
        if db.scalar(select(Organization.id).where(Organization.id == org_id).with_for_update()) is None:
            raise LookupError("Organization not found")
    else:
        raise RuntimeError("Bulk assignment requires SQLite or PostgreSQL")


def plan(db: Session, org_id: str, mode: str, limit: int = 300):
    """Return an in-memory preview; callers decide whether to lock and commit."""
    members = list(db.scalars(select(Membership).where(
        Membership.organization_id == org_id,
        Membership.role.in_(ACTIVE_ROLES),
        Membership.assignment_enabled.is_(True)
    )))
    members.sort(key=lambda member: (ROLE_PRIORITY[member.role], member.user_id))
    ids = [member.user_id for member in members]
    if not ids:
        return {"team": ids, "pending": [], "workload": {}, "assignments": [], "next_index": 0}

    active = list(db.scalars(select(Lead).where(
        Lead.organization_id == org_id, Lead.status.not_in(CLOSED_STAGES)
    )))
    workload = {member_id: 0 for member_id in ids}
    for lead in active:
        if lead.assigned_user_id in workload:
            workload[lead.assigned_user_id] += 1
    pending = sorted((lead for lead in active if not lead.assigned_user_id),
                     key=lambda lead: (lead.created_at, lead.id))[:limit]
    cursor = db.get(AssignmentCursor, org_id)
    start = (cursor.next_index if cursor else 0) % len(ids)
    assignments = []
    for index, lead in enumerate(pending):
        if mode == "round_robin":
            selected = ids[(start + index) % len(ids)]
        else:
            # Explicit stable tie breaker; a paused teammate is already excluded.
            selected = min(ids, key=lambda uid: (workload[uid], ids.index(uid)))
        workload[selected] += 1
        assignments.append((lead, selected))
    return {"team": ids, "pending": pending, "workload": workload,
            "assignments": assignments, "next_index": (start + len(pending)) % len(ids)}


def apply(db: Session, org_id: str, mode: str, actor_id: str, record_activity, send_notification):
    """Apply one locked batch and leave commit/rollback to the caller."""
    lock_organization(db, org_id)
    result = plan(db, org_id, mode)
    ids = result["team"]
    if not ids:
        raise ValueError("No available team members. Enable assignment in Team first.")
    for lead, assignee in result["assignments"]:
        lead.assigned_user_id = assignee
        lead.updated_at = utcnow()
        for conv in db.scalars(select(Conversation).where(
            Conversation.organization_id == org_id,
            Conversation.lead_id == lead.id,
            Conversation.assigned_user_id.is_(None)
        )):
            conv.assigned_user_id = assignee
            conv.updated_at = utcnow()
        record_activity(db, org_id, lead.id, actor_id,
                        "lead_auto_assigned", f"{mode} -> {assignee}")
        send_notification(db, org_id, assignee, "New assigned lead", lead.name,
                          "assigned:" + lead.id + ":" + assignee)
    if mode == "round_robin" and result["assignments"]:
        cursor = db.get(AssignmentCursor, org_id)
        if cursor is None:
            cursor = AssignmentCursor(organization_id=org_id)
            db.add(cursor)
        cursor.next_index = result["next_index"]
    return {"assigned": len(result["assignments"]), "team_size": len(ids),
            "mode": mode, "workload": [
                {"user_id": uid, "open_leads": result["workload"][uid]} for uid in ids
            ]}
