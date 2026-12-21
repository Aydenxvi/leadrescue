"""Release 003 integration and additive-upgrade regression tests."""
import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session

from app.main import app, engine, RATE_LIMIT
from app.migrations import ensure_schema
from app.models import Base, SavedReply, Organization, Lead


@pytest.fixture(autouse=True)
def reset_tables():
    RATE_LIMIT.clear()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


def register(client, tag):
    unique = secrets.token_hex(5)
    r = client.post('/api/auth/register', json={
        'name': f'Owner {tag}', 'email': f'{tag}{unique}@example.com',
        'password': 'secure-password-123', 'business_name': f'{tag} business',
    })
    assert r.status_code == 200, r.text
    return r.json()


def headers(result):
    return {'X-CSRF-Token': result['csrf']}


def test_saved_replies_crud_validation_and_tenant_isolation():
    with TestClient(app) as a, TestClient(app) as b:
        ra = register(a, 'templatesa')
        rb = register(b, 'templatesb')
        ha, hb = headers(ra), headers(rb)
        payload = {'title': 'Booking details', 'category': 'Appointments',
                   'body': 'Hello {{name}}, when would you like to book?'}
        created = a.post('/api/saved-replies', json=payload, headers=ha)
        assert created.status_code == 201, created.text
        reply_id = created.json()['id']
        assert a.get('/api/saved-replies').json()[0]['body'] == payload['body']
        assert b.get('/api/saved-replies').json() == []
        assert b.patch(f'/api/saved-replies/{reply_id}', json={'title':'Stolen'},headers=hb).status_code == 404
        assert b.delete(f'/api/saved-replies/{reply_id}',headers=hb).status_code == 404
        assert a.post('/api/saved-replies', json=payload,headers=ha).status_code == 409
        assert a.post('/api/saved-replies', json={'title':'   ','body':'Hello'},headers=ha).status_code == 422
        assert a.patch(f'/api/saved-replies/{reply_id}', json={'body':'New body','category':'General'},headers=ha).status_code == 200
        assert a.get('/api/saved-replies').json()[0]['body'] == 'New body'
        assert a.delete(f'/api/saved-replies/{reply_id}', headers=ha).status_code == 200
        assert a.get('/api/saved-replies').json() == []


def test_owner_role_editor_and_saved_reply_manager_permissions():
    with TestClient(app) as owner, TestClient(app) as colleague, TestClient(app) as outsider:
        ro = register(owner, 'owneredit')
        org = ro['organization']['id']
        hc = headers(register(colleague, 'colleague'))
        ho = headers(ro)
        register(outsider, 'outsider')
        invite = owner.post('/api/invitations', json={'role':'viewer'}, headers=ho).json()['invite_url'].split('=')[1]
        assert colleague.post('/api/invitations/accept',json={'token':invite},headers=hc).status_code == 200
        assert colleague.post(f'/api/organizations/{org}/activate',headers=hc).status_code == 200
        colleague_id = colleague.get('/api/me').json()['user']['id']
        payload = {'title':'Response', 'body':'We will review this inquiry.'}
        assert colleague.get('/api/saved-replies').status_code == 200
        assert colleague.post('/api/saved-replies',json=payload,headers=hc).status_code == 403
        assert colleague.patch(f'/api/team/{colleague_id}/role',json={'role':'manager'},headers=hc).status_code == 403
        assert owner.patch(f'/api/team/{colleague_id}/role',json={'role':'agent'},headers=ho).status_code == 200
        assert colleague.get('/api/me').json()['role'] == 'agent'
        assert colleague.post('/api/saved-replies',json=payload,headers=hc).status_code == 403
        assert owner.patch(f'/api/team/{colleague_id}/role',json={'role':'manager'},headers=ho).status_code == 200
        assert colleague.get('/api/me').json()['role'] == 'manager'
        assert colleague.post('/api/saved-replies',json=payload,headers=hc).status_code == 201
        owner_id = owner.get('/api/me').json()['user']['id']
        assert owner.patch(f'/api/team/{owner_id}/role',json={'role':'viewer'},headers=ho).status_code == 403
        assert owner.patch(f'/api/team/{colleague_id}/role',json={'role':'owner'},headers=ho).status_code == 422
        outsider_id = outsider.get('/api/me').json()['user']['id']
        assert owner.patch(f'/api/team/{outsider_id}/role',json={'role':'viewer'},headers=ho).status_code == 404


def test_followup_reschedule_cancel_and_validation():
    with TestClient(app) as client:
        h = headers(register(client, 'followchange'))
        lead = client.post('/api/leads',json={'name':'Robin'},headers=h).json()
        f = client.post('/api/followups',json={'lead_id':lead['id'],'note':'Call','due_at':'2026-12-01T10:00:00Z'},headers=h).json()
        path = '/api/followups/' + f['id']
        assert client.patch(path,json={'due_at':'bad-date'},headers=h).status_code == 400
        assert client.patch(path,json={'note':''},headers=h).status_code == 400
        assert client.patch(path,json={'due_at':'2026-12-05T14:00:00Z','note':'Send revised proposal','priority':'high'},headers=h).status_code == 200
        loaded = next(x for x in client.get('/api/followups').json() if x['id'] == f['id'])
        assert loaded['due_at'].startswith('2026-12-05T14:00:00')
        assert loaded['priority'] == 'high'
        assert loaded['note'] == 'Send revised proposal'
        assert client.patch(path,json={'status':'cancelled'},headers=h).status_code == 200
        assert client.get('/api/followups').json()[0]['status'] == 'cancelled'


def test_002_database_upgrade_preserves_data_and_creates_backup(tmp_path):
    db_file = tmp_path / 'old_leadrescue.db'
    historical_engine = create_engine(f'sqlite:///{db_file}')
    Base.metadata.create_all(historical_engine)
    with Session(historical_engine) as db:
        org=Organization(name='Old business', form_key='old-key')
        db.add(org);db.flush()
        db.add(Lead(organization_id=org.id,name='Existing customer',source='manual'))
        db.commit()
    SavedReply.__table__.drop(historical_engine)
    assert 'saved_replies' not in inspect(historical_engine).get_table_names()
    ensure_schema(historical_engine)
    assert 'saved_replies' in inspect(historical_engine).get_table_names()
    assert db_file.with_name(db_file.name+'.pre003.bak').is_file()
    with historical_engine.connect() as db:
        assert db.execute(text('SELECT count(*) FROM leads')).scalar() == 1
        assert db.execute(text('SELECT max(version) FROM schema_migrations')).scalar() == 6
    ensure_schema(historical_engine)  # idempotent
    with historical_engine.connect() as db:
        assert db.execute(text('SELECT count(*) FROM leads')).scalar() == 1


def test_v003_workspace_has_reply_and_reschedule_controls():
    with TestClient(app) as client:
        js = client.get('/static/app.js').text
        assert 'Saved Replies' in js
        assert 'Insert template' in js
        assert 'data-edit-followup' in js
        assert 'data-pipeline-move' in js
        assert 'data-role-user' in js
