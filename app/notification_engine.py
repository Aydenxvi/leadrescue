"""Alerts and rule executions share a transaction so they roll back together."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.models import (
    AutomationRule, Conversation, FollowUp, Membership, Notification,
    RuleExecution, uid, utcnow,
)
from app.sla import response_overdue


def _insert_once(db: Session, model, values: dict, unique_cols: tuple[str, ...]) -> bool:
    """Let the unique constraint settle races between workers."""
    dialect = db.get_bind().dialect.name
    if dialect == 'sqlite':
        statement = sqlite_insert(model).values(**values).on_conflict_do_nothing(
            index_elements=list(unique_cols))
    elif dialect == 'postgresql':
        statement = pg_insert(model).values(**values).on_conflict_do_nothing(
            index_elements=list(unique_cols))
    else:
        raise RuntimeError('Notifications require SQLite or PostgreSQL')
    return bool(db.execute(statement).rowcount)


def owner_id(db: Session, org_id: str) -> str | None:
    member = db.scalar(select(Membership.user_id).where(
        Membership.organization_id == org_id,
        Membership.role == 'owner',
    ))
    return member


def notify(db: Session, org_id: str, user_id: str | None,
           title: str, body: str, dedupe: str) -> bool:
    """Persist an in-app notification at most once per idempotency key."""
    if not user_id:
        return False
    return _insert_once(db, Notification, {
        'id': uid(), 'organization_id': org_id, 'user_id': user_id,
        'title': title[:200], 'body': body, 'dedupe_key': dedupe[:200],
        'read': False, 'created_at': utcnow(),
    }, ('dedupe_key',))


def _claim_rule(db: Session, rule_id: str, entity_id: str) -> bool:
    """Claim a rule execution before its effects, in the same transaction."""
    return _insert_once(db, RuleExecution, {
        'id': uid(), 'rule_id': rule_id, 'entity_id': entity_id,
        'created_at': utcnow(),
    }, ('rule_id', 'entity_id'))


def run_rules(db: Session, org, trigger: str, entity_id: str, lead=None) -> int:
    """Perform each rule once; retry remains possible if transaction aborts."""
    rules = db.scalars(select(AutomationRule).where(
        AutomationRule.organization_id == org.id,
        AutomationRule.trigger == trigger,
        AutomationRule.enabled.is_(True),
    )).all()
    applied = 0
    for rule in rules:
        if not _claim_rule(db, rule.id, entity_id):
            continue
        if rule.action == 'assign_owner' and lead is not None and not lead.assigned_user_id:
            lead.assigned_user_id = owner_id(db, org.id)
        elif rule.action == 'notify_owner':
            notify(db, org.id, owner_id(db, org.id), 'Automation: ' + rule.name,
                   (lead.name if lead is not None else 'Follow-up') + ' requires attention',
                   'rule:' + rule.id + ':' + entity_id)
        applied += 1
    return applied


def process_organization(db: Session, org, now: datetime | None = None) -> dict[str, int]:
    """Check one organization. Callers own commit/rollback and retry policy.

    The count of *checks* is intentionally distinct from newly created alerts;
    repeated ticks may check the same overdue items without re-notifying.
    """
    current = now or utcnow()
    result = {'overdue_followups': 0, 'overdue_conversations': 0,
              'new_notifications': 0, 'rule_executions': 0}
    followups = db.scalars(select(FollowUp).where(
        FollowUp.organization_id == org.id,
        FollowUp.status == 'pending', FollowUp.due_at <= current,
    )).all()
    for item in followups:
        result['overdue_followups'] += 1
        result['new_notifications'] += int(notify(
            db, org.id, item.assigned_user_id or owner_id(db, org.id),
            'Follow-up overdue', item.note, 'follow:' + item.id,
        ))
        result['rule_executions'] += run_rules(db, org, 'followup_overdue', item.id)

    conversations = db.scalars(select(Conversation).where(
        Conversation.organization_id == org.id, Conversation.state == 'waiting_employee',
        Conversation.last_inbound_at.is_not(None),
    )).all()
    for conversation in conversations:
        if response_overdue(conversation, org, current):
            result['overdue_conversations'] += 1
            result['new_notifications'] += int(notify(
                db, org.id, conversation.assigned_user_id or owner_id(db, org.id),
                'Response target missed', 'An inquiry has not received a reply',
                'overdue:' + conversation.id + ':' + str(int(conversation.last_inbound_at.timestamp())),
            ))
    return result
