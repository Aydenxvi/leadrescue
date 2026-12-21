"""LeadRescue 011: atomic notification engine, tenant fault isolation, bundle."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import sys

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, func

from app.main import app, engine, SessionLocal, RATE_LIMIT
from app.models import (Base, Notification, RuleExecution, Organization,
                        AutomationRule, FollowUp, Lead, utcnow)
from app.notification_engine import notify, process_organization, run_rules
from app import worker

ROOT = Path(__file__).parents[1]


@pytest.fixture(autouse=True)
def fresh_database():
    RATE_LIMIT.clear()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


def new_demo(client):
    result = client.post('/api/demo/start')
    assert result.status_code == 200, result.text
    return result.json()


def test_bundles_reproducible_and_used_by_workspace():
    result = subprocess.run([sys.executable, 'scripts/build_frontend.py', '--check'],
                            cwd=ROOT, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr + result.stdout
    with TestClient(app) as client:
        html = client.get('/app').text
        assert html.count('src="/static/workspace.bundle.js"') == 1
        assert html.count('href="/static/workspace.bundle.css"') == 1
        assert 'src="/static/v005.js"' not in html
        assert 'href="/static/v009.css"' not in html
        js = client.get('/static/workspace.bundle.js')
        css = client.get('/static/workspace.bundle.css')
        assert js.status_code == css.status_code == 200
        for token in ('Unified Inbox', 'Team capacity', 'Operations Center',
                      'v6ActivityChart', 'settingsView', 'lr9DashboardOriginal'):
            assert token in js.text
        for token in ('--lr9-navy:', '--lr9-amber:', '--lr9-ice:'):
            assert token in css.text


def test_atomic_notification_deduplication_across_sessions():
    with TestClient(app) as client:
        session = new_demo(client)
    org_id, user_id = session['organization']['id'], session['user']['id']
    for _ in range(2):
        with SessionLocal() as db:
            assert notify(db, org_id, user_id, 'Attention', 'Original', 'same-event') is (_ == 0)
            db.commit()
    with SessionLocal() as db:
        notifications = db.scalars(select(Notification).where(Notification.dedupe_key == 'same-event')).all()
        assert len(notifications) == 1
        assert notifications[0].body == 'Original'
        assert notifications[0].organization_id == org_id


def test_overdue_worker_and_http_share_one_engine_without_duplicate_alerts():
    with TestClient(app) as client:
        session = new_demo(client)
        org_id = session['organization']['id']
        headers = {'X-CSRF-Token': session['csrf']}
        lead = client.get('/api/leads').json()[0]
        create = client.post('/api/followups', headers=headers, json={
            'lead_id': lead['id'], 'due_at': '2025-01-01T12:00:00Z',
            'note': 'Call customer',
        })
        assert create.status_code == 200, create.text
        item_id = create.json()['id']
        first = worker.tick_detail()
        assert first['failed'] == 0 and first['processed'] == 1
        second = client.post('/api/jobs/tick', headers=headers)
        assert second.status_code == 200, second.text
        assert second.json()['new_notifications'] == 0
        with SessionLocal() as db:
            rows = db.scalars(select(Notification).where(Notification.organization_id == org_id,
                                    Notification.dedupe_key == 'follow:' + item_id)).all()
            assert len(rows) == 1
        third = worker.tick_detail()
        assert third['new_notifications'] == 0
        assert worker.tick() >= 1  # retains legacy integer API


def test_automation_rule_claim_rolls_back_and_retries():
    with TestClient(app) as client:
        session = new_demo(client)
        org_id = session['organization']['id']
        with SessionLocal() as db:
            org = db.get(Organization, org_id)
            rule = AutomationRule(organization_id=org_id, name='Notify on lead',
                                  trigger='rollback_test', action='notify_owner', enabled=True)
            db.add(rule)
            db.commit()
            rule_id = rule.id
        with SessionLocal() as db:
            org = db.get(Organization, org_id)
            assert run_rules(db, org, 'rollback_test', 'rollback-entity') == 1
            db.rollback()  # Both claim and notification must disappear.
        with SessionLocal() as db:
            assert db.scalar(select(func.count()).select_from(RuleExecution).where(
                RuleExecution.rule_id == rule_id,
                RuleExecution.entity_id == 'rollback-entity')) == 0
            org = db.get(Organization, org_id)
            assert run_rules(db, org, 'rollback_test', 'rollback-entity') == 1
            db.commit()
        with SessionLocal() as db:
            org = db.get(Organization, org_id)
            assert run_rules(db, org, 'rollback_test', 'rollback-entity') == 0
            db.commit()
            assert db.scalar(select(func.count()).select_from(RuleExecution).where(
                RuleExecution.rule_id == rule_id,
                RuleExecution.entity_id == 'rollback-entity')) == 1
            assert db.scalar(select(func.count()).select_from(Notification).where(
                Notification.dedupe_key == f'rule:{rule_id}:rollback-entity')) == 1


def test_worker_failure_in_one_tenant_does_not_block_next(monkeypatch):
    with TestClient(app) as client_a, TestClient(app) as client_b:
        a = new_demo(client_a)
        b = new_demo(client_b)
        org_a, org_b = a['organization']['id'], b['organization']['id']
        lead_b = client_b.get('/api/leads').json()[0]
        result = client_b.post('/api/followups',
            headers={'X-CSRF-Token': b['csrf']},
            json={'lead_id': lead_b['id'], 'due_at': '2025-01-01T09:00:00Z', 'note': 'Due B'})
        assert result.status_code == 200, result.text
        item_id = result.json()['id']
        original = worker.process_organization
        def flaky(db, org, now=None):
            if org.id == org_a:
                raise ValueError('Corrupt tenant data')
            return original(db, org, now)
        monkeypatch.setattr(worker, 'process_organization', flaky)
        summary = worker.tick_detail()
        assert summary['failed'] == 1 and summary['processed'] == 1
        with SessionLocal() as db:
            count = db.scalar(select(func.count()).select_from(Notification).where(
                Notification.organization_id == org_b,
                Notification.dedupe_key == 'follow:' + item_id))
            assert count == 1


def test_two_worker_calls_do_not_duplicate_events():
    with TestClient(app) as client:
        session = new_demo(client)
        lead = client.get('/api/leads').json()[0]
        result = client.post('/api/followups',
            headers={'X-CSRF-Token':session['csrf']},
            json={'lead_id': lead['id'], 'due_at': '2025-01-01T09:00:00Z',
                  'note': 'Inspect'})
        assert result.status_code == 200
        item_id = result.json()['id']
        org_id = session['organization']['id']
    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(lambda _: worker.tick_detail(), range(2)))
    assert all(item['failed'] == 0 for item in results), results
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Notification).where(
            Notification.organization_id == org_id, Notification.dedupe_key == 'follow:' + item_id)) == 1
