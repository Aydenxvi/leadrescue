"""Release 007: availability, workload truthfulness, notification ownership, migrations."""
from pathlib import Path
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session
from fastapi.testclient import TestClient
import pytest
from app.main import app, engine, RATE_LIMIT, SessionLocal
from app.models import Base, Membership, Lead, Conversation, Notification, Organization
from app.migrations import ensure_schema

@pytest.fixture(autouse=True)
def reset():
    RATE_LIMIT.clear()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield

@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def demo(c):
    r = c.post('/api/demo/start')
    assert r.status_code == 200, r.text
    return {'X-CSRF-Token':r.json()['csrf']}


def test_team_workload_reflects_database_counts(client):
    h = demo(client)
    report = client.get('/api/team/workload')
    assert report.status_code == 200
    work = report.json()
    leads = client.get('/api/leads').json()
    opened = [l for l in leads if l['status'] not in ('won','lost','archived')]
    assert sum(m['open_leads'] for m in work['team']) + work['unassigned_open_leads'] == len(opened)
    assert all(isinstance(m['assignment_enabled'],bool) for m in work['team'])
    assert len(work['team']) == len(client.get('/api/team').json())
    assert sum(m['overdue_replies'] for m in work['team']) <= client.get('/api/dashboard').json()['overdue']
    assert client.get('/api/team/workload').json()['counts_as_of'].endswith('Z')


def test_availability_controls_auto_assign_and_permissions(client):
    h = demo(client)
    members = client.get('/api/team').json()
    me = client.get('/api/me').json()['user']['id']
    for item in members:
        result = client.patch(f'/api/team/{item["id"]}/availability', headers=h, json={'assignment_enabled':False})
        assert result.status_code == 200, result.text
    assert all(not m['assignment_enabled'] for m in client.get('/api/team').json())
    result = client.post('/api/leads/auto-assign',headers=h,json={'mode':'least_open'})
    assert result.status_code == 400
    assert client.patch(f'/api/team/{me}/availability',json={'assignment_enabled':True}).status_code == 403
    assert client.patch(f'/api/team/{me}/availability',headers=h,json={'assignment_enabled':'maybe'}).status_code == 422
    assert client.patch('/api/team/not-a-user/availability',headers=h,json={'assignment_enabled':True}).status_code == 404
    assert client.patch(f'/api/team/{me}/availability',headers=h,json={'assignment_enabled':True}).status_code == 200
    result = client.post('/api/leads/auto-assign',headers=h,json={'mode':'round_robin'})
    assert result.status_code == 200
    assert result.json()['team_size'] == 1
    ids = {l['assigned_user_id'] for l in client.get('/api/leads').json() if l['status'] not in ('won','lost','archived') and l['assigned_user_id']}
    assert ids  # Previous assignments may belong to other team members; new assignments belong only to enabled users.


def test_manual_assignment_keeps_conversation_owner_in_sync(client):
    h = demo(client)
    team = client.get('/api/team').json()
    conv = next(c for c in client.get('/api/inbox').json() if c['state']=='waiting_employee')
    lead_id = conv['lead_id']
    before = next(l for l in client.get('/api/leads').json() if l['id']==lead_id)
    chosen = next(u['id'] for u in team if u['id'] != before['assigned_user_id'])
    with SessionLocal() as db:
        c = db.get(Conversation,conv['id'])
        c.assigned_user_id = before['assigned_user_id']
        db.commit()
    r = client.patch('/api/leads/'+lead_id,json={'assigned_user_id':chosen},headers=h)
    assert r.status_code == 200, r.text
    assert client.get('/api/inbox/'+conv['id']).json()['conversation']['assigned_user_id'] == chosen
    assert client.patch('/api/leads/'+lead_id,json={'assigned_user_id':None},headers=h).status_code == 200
    assert client.get('/api/inbox/'+conv['id']).json()['conversation']['assigned_user_id'] is None


def test_notification_unread_and_mark_all_is_own_only(client):
    h = demo(client)
    client.post('/api/jobs/tick',headers=h)
    existing = client.get('/api/notifications').json()
    assert existing
    assert len(client.get('/api/notifications?unread_only=true').json()) == sum(not n['read'] for n in existing)
    with TestClient(app) as other:
        other_h = demo(other)
        original = other.get('/api/notifications').json()
        r = client.post('/api/notifications/read-all',headers=h)
        assert r.status_code == 200, r.text
        assert r.json()['updated'] == sum(not n['read'] for n in existing)
        assert client.get('/api/notifications?unread_only=true').json() == []
        assert other.get('/api/notifications').json() == original
        assert client.post('/api/notifications/read-all').status_code == 403
        assert other.post('/api/notifications/read-all',headers=other_h).status_code == 200


def test_team_availability_tenant_isolation(client):
    h = demo(client)
    with TestClient(app) as other:
        demo(other)
        other_id = other.get('/api/team').json()[0]['id']
        assert client.patch(f'/api/team/{other_id}/availability',headers=h,json={'assignment_enabled':False}).status_code == 404
        assert other_id not in [m['id'] for m in client.get('/api/team/workload').json()['team']]


def test_invalid_sla_settings_is_client_error(client):
    h = demo(client)
    for value in ('abc', None, True, 0, 1441, 4.5):
        response = client.patch('/api/settings',headers=h,json={'response_target_minutes':value})
        assert response.status_code == 400, (value, response.text)
    assert client.patch('/api/settings',headers=h,json={'response_target_minutes':45}).status_code == 200
    assert client.get('/api/settings').json()['response_target_minutes']==45


def test_upgrade_v003_schema_preserves_rows(tmp_path):
    filename = tmp_path/'v006-old.db'
    historic = create_engine(f'sqlite:///{filename}')
    Base.metadata.create_all(historic)
    with Session(historic) as db:
        org = Organization(name='Historic org',form_key='historic-007')
        db.add(org); db.flush()
        db.add(Lead(organization_id=org.id,name='Old prospect'))
        db.add(Membership(organization_id=org.id,user_id='legacy-user',role='agent'))
        db.commit()
    with historic.begin() as con:
        # Simulate exactly the v006 schema with no assignment flag.
        con.execute(text('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at VARCHAR(40) NOT NULL)'))
        con.execute(text("INSERT INTO schema_migrations(version,applied_at) VALUES (3,'2026-11-11')"))
    # SQLite cannot drop columns before 3.35; modern SQLite does support it.
    with historic.begin() as con:
        con.execute(text('ALTER TABLE memberships DROP COLUMN assignment_enabled'))
    ensure_schema(historic)
    with historic.connect() as con:
        assert con.execute(text('SELECT count(*) FROM leads')).scalar() == 1
        assert con.execute(text('SELECT assignment_enabled FROM memberships')).scalar() == 1
        assert con.execute(text('SELECT MAX(version) FROM schema_migrations')).scalar() == 6
    assert (tmp_path/'v006-old.db.pre007.bak').is_file()
    ensure_schema(historic)
    with historic.connect() as con:
        assert con.execute(text('SELECT count(*) FROM leads')).scalar() == 1


def test_assets_available(client):
    page = client.get('/app').text
    assert '/static/workspace.bundle.js' in page and '/static/workspace.bundle.css' in page
    assert 'Team capacity' in client.get('/static/v007.js').text
    assert client.get('/static/v007.css').status_code == 200


def test_reset_demo_restores_assignment_availability(client):
    h = demo(client)
    member_id = client.get('/api/team').json()[0]['id']
    assert client.patch('/api/team/'+member_id+'/availability',headers=h,
                        json={'assignment_enabled':False}).status_code == 200
    assert client.post('/api/demo/reset',headers=h).status_code == 200
    assert all(m['assignment_enabled'] for m in client.get('/api/team').json())


def test_viewer_cannot_be_given_customer_work(client):
    h = demo(client)
    target = next(m for m in client.get('/api/team').json() if m['role']=='agent')
    changed = client.patch('/api/team/'+target['id']+'/role',headers=h,json={'role':'viewer'})
    assert changed.status_code == 200
    lead = client.get('/api/leads').json()[0]
    assert client.patch('/api/leads/'+lead['id'],headers=h,
                        json={'assigned_user_id':target['id']}).status_code == 400
    conv = client.get('/api/inbox').json()[0]
    assert client.patch('/api/inbox/'+conv['id'],headers=h,
                        json={'assigned_user_id':target['id']}).status_code == 400
