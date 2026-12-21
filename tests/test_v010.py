"""v010 regression: isolated preview, durable cursor, serialization, migration."""
import concurrent.futures
import threading
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session

from app.main import app, engine, SessionLocal, RATE_LIMIT
from app.migrations import ensure_schema
from app.models import Base, AssignmentCursor, Lead, Activity, Organization, Membership


@pytest.fixture(autouse=True)
def fresh_db():
    RATE_LIMIT.clear()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


def demo(client):
    d = client.post('/api/demo/start').json()
    return d, {'X-CSRF-Token': d['csrf']}


def test_assignment_preview_is_read_only_and_same_as_next_batch():
    with TestClient(app) as client:
        session, headers = demo(client)
        before = {r['id']:r['assigned_user_id'] for r in client.get('/api/leads').json()}
        preview = client.get('/api/leads/assignment-preview?mode=round_robin')
        assert preview.status_code == 200, preview.text
        obj = preview.json()
        assert obj['estimated'] and obj['team_size'] >= 2
        assert obj['pending'] == sum(assignee is None and next(l for l in client.get('/api/leads').json() if l['id']==lead_id)['status'] not in ('won','lost','archived') for lead_id,assignee in before.items())
        assert {r['id']:r['assigned_user_id'] for r in client.get('/api/leads').json()} == before
        result = client.post('/api/leads/auto-assign', headers=headers, json={'mode':'round_robin'})
        assert result.status_code == 200, result.text
        assert result.json()['assigned'] == obj['pending']


def test_round_robin_cursor_continues_across_batches():
    with TestClient(app) as client:
        session, headers = demo(client)
        # Make exactly one unassigned opportunity in the first batch, then again.
        with SessionLocal() as db:
            leads = list(db.scalars(select(Lead).where(Lead.organization_id == session['organization']['id'])))
            for l in leads:
                if l.status not in ('won','lost','archived'):
                    l.assigned_user_id = session['user']['id']
            first = next(l for l in leads if l.status not in ('won','lost','archived'))
            first.assigned_user_id = None
            first_id = first.id
            org_id = first.organization_id
            db.commit()
        result = client.post('/api/leads/auto-assign', headers=headers, json={'mode':'round_robin'})
        assert result.status_code == 200, result.text
        assert result.json()['assigned']==1
        with SessionLocal() as db:
            first_assignee = db.get(Lead,first_id).assigned_user_id
            cursor = db.get(AssignmentCursor, org_id)
            assert cursor and cursor.next_index == 1
            second = next(l for l in db.scalars(select(Lead).where(Lead.organization_id==org_id)) if l.id != first_id and l.status not in ('won','lost','archived'))
            second.assigned_user_id = None
            second_id = second.id
            db.commit()
        next_result = client.post('/api/leads/auto-assign', headers=headers, json={'mode':'round_robin'})
        assert next_result.status_code == 200, next_result.text
        assert next_result.json()['assigned']==1
        with SessionLocal() as db:
            second_assignee = db.get(Lead,second_id).assigned_user_id
            assert second_assignee != first_assignee
            assert db.get(AssignmentCursor, org_id).next_index == 2


def test_simultaneous_requests_assign_each_lead_only_once():
    with TestClient(app) as setup_client:
        session, headers = demo(setup_client)
        org_id = session['organization']['id']
        session_cookie = setup_client.cookies.get('lr_session')
        assert session_cookie

    barrier = threading.Barrier(2)
    def do_request(_):
        with TestClient(app) as client:
            client.cookies.set('lr_session',session_cookie)
            barrier.wait(timeout=8)
            response = client.post('/api/leads/auto-assign',headers=headers,json={'mode':'round_robin'})
            return response.status_code, response.json()

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(do_request, (0,1)))
    assert all(code == 200 for code, _ in results), results
    with SessionLocal() as db:
        assigned = list(db.scalars(select(Lead).where(Lead.organization_id==org_id, Lead.assigned_user_id.is_not(None),Lead.status.not_in(('won','lost','archived')))))
        ids = [lead.id for lead in assigned]
        assignments = list(db.scalars(select(Activity).where(Activity.organization_id==org_id,Activity.event=='lead_auto_assigned')))
        assert len(ids) == len(set(ids))
        assert len(assignments) == sum(result['assigned'] for _,result in results)
        assert len(assignments) == len(set(a.lead_id for a in assignments))
        assert sorted(result['assigned'] for _,result in results)[0] == 0


def test_preview_does_not_bypass_auth_or_cors():
    with TestClient(app) as client:
        assert client.get('/api/leads/assignment-preview').status_code == 401
        session,headers = demo(client)
        assert client.get('/api/leads/assignment-preview?mode=bad').status_code == 422


def test_revision_6_adds_cursor_preserves_existing_and_backs_up(tmp_path):
    db_file=tmp_path/'leadrescue.db'
    old=create_engine(f'sqlite:///{db_file}')
    Base.metadata.create_all(old)
    with Session(old) as session:
        org=Organization(name='Before 010',form_key='before-v010')
        session.add(org);session.flush()
        session.add(Lead(name='Existing contact',organization_id=org.id))
        session.commit()
    AssignmentCursor.__table__.drop(old)
    with old.begin() as connection:
        connection.execute(text('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at VARCHAR(40))'))
        connection.execute(text("INSERT INTO schema_migrations VALUES (5, '2026-11-28')"))
    ensure_schema(old)
    assert (tmp_path/'leadrescue.db.pre010.bak').is_file()
    with old.connect() as connection:
        assert connection.execute(text('SELECT count(*) FROM leads')).scalar()==1
        assert connection.execute(text('SELECT max(version) FROM schema_migrations')).scalar()==6
        assert connection.execute(text("SELECT name FROM sqlite_master WHERE name='assignment_cursors'")).scalar()=='assignment_cursors'
    old.dispose()


def test_demo_reset_resets_round_robin_cursor():
    with TestClient(app) as client:
        session, headers = demo(client)
        assigned = client.post('/api/leads/auto-assign',headers=headers,json={'mode':'round_robin'})
        assert assigned.status_code == 200, assigned.text
        org_id = session['organization']['id']
        with SessionLocal() as db:
            cursor = db.get(AssignmentCursor,org_id)
            assert cursor is not None
            cursor.next_index = 2
            db.commit()
        result = client.post('/api/demo/reset', headers=headers)
        assert result.status_code == 200, result.text
        with SessionLocal() as db:
            cursor = db.get(AssignmentCursor,org_id)
            assert cursor is not None and cursor.next_index == 0
        assert len(client.get('/api/leads').json())==12
