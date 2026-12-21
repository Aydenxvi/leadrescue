"""Version 008 tests: business-hour SLA, unified worker, migration and audit trail."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text, inspect
from sqlalchemy.orm import Session

from app.main import app, engine, SessionLocal, RATE_LIMIT
from app.models import Base, Organization, Lead, Conversation, Message, Activity, Notification, utcnow
from app.sla import valid_schedule, response_deadline, response_overdue, reply_within_target
from app.migrations import ensure_schema
from app.worker import tick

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
    resp = c.post('/api/demo/start')
    assert resp.status_code == 200, resp.text
    return {'X-CSRF-Token': resp.json()['csrf']}


def org(**kwargs):
    return SimpleNamespace(response_target_minutes=15,timezone='Europe/Istanbul',
                           working_hours_enabled=True, working_days='0,1,2,3,4',
                           workday_start='09:00', workday_end='18:00', **kwargs)


def utc(*args):
    return datetime(*args,tzinfo=timezone.utc)


def test_business_hours_weekend_and_end_of_shift():
    o=org()
    # Fri 2026-11-27 at 17:55 in Istanbul => 14:55 UTC; 5 min Fri + 10 min Mon.
    assert response_deadline(utc(2026,11,27,14,55),o)==utc(2026,11,30,6,10)
    # Arrival on Saturday starts counting on Monday opening.
    assert response_deadline(utc(2026,11,28,7,0),o)==utc(2026,11,30,6,15)
    o.working_hours_enabled=False
    assert response_deadline(utc(2026,11,27,14,55),o)==utc(2026,11,27,15,10)


def test_boundary_and_large_target_span_days():
    o=org()
    o.response_target_minutes=600
    # 10 hours: 9 on Monday, 1 on Tuesday.
    assert response_deadline(utc(2026,11,30,6,0),o)==utc(2026,12,1,7,0)
    c=SimpleNamespace(state='waiting_employee',last_inbound_at=utc(2026,11,27,14,55).replace(tzinfo=None))
    o.response_target_minutes=15
    assert not response_overdue(c,o,utc(2026,11,28,12))
    assert response_overdue(c,o,utc(2026,11,30,6,10))
    c.state='waiting_customer'
    assert not response_overdue(c,o,utc(2026,12,5))


def test_daylight_saving_time_spring_forward():
    o=org()
    o.timezone='Europe/Berlin'
    o.working_days='6'
    o.workday_start='01:00'
    o.workday_end='05:00'
    o.response_target_minutes=120
    # Europe/Berlin spring forward on Sunday March 29 2026, 02:00 -> 03:00.
    # 2 hours of actual time from 01:30 local ends 04:30 local.
    assert response_deadline(utc(2026,3,29,0,30),o)==utc(2026,3,29,2,30)


def test_schedule_validation_rejects_invalid_and_overnight():
    for day,start,end in [('','09:00','18:00'),('1,1','09:00','18:00'),('9','09:00','18:00'),
                         ('0','23:00','09:00'),('0','12:00','12:00'),('0','26:00','18:00'),('0','09:00','09:10')]:
        with pytest.raises(ValueError):valid_schedule('Europe/Istanbul',day,start,end)


def test_settings_validation_and_enabled_flag(client):
    h=demo(client)
    endpoint='/api/settings'
    for body in [dict(working_days=''),dict(working_days='0,0'),
                 dict(workday_start='18:00',workday_end='09:00'),
                 dict(working_hours_enabled='true'),dict(timezone='Not/AZone')]:
        response=client.patch(endpoint,json=body,headers=h)
        assert response.status_code==400, (body,response.text)
    valid={'working_hours_enabled':True,'working_days':'0,1,2,3,4',
           'workday_start':'09:00','workday_end':'18:00',
           'timezone':'Europe/Istanbul','response_target_minutes':15}
    assert client.patch(endpoint,json=valid,headers=h).status_code==200
    payload=client.get(endpoint).json()
    assert payload['working_hours_enabled'] and payload['workday_start']=='09:00'
    assert client.get('/api/me').json()['organization']['working_days']=='0,1,2,3,4'
    assert client.patch(endpoint,json=valid).status_code==403
    page=client.get('/app').text
    assert '/static/workspace.bundle.js' in page and '/static/workspace.bundle.css' in page


def test_sla_consistency_api_dashboard_worker_no_false_alerts(client):
    h=demo(client)
    client.patch('/api/settings',json={'working_hours_enabled':True,'timezone':'Europe/Istanbul',
        'response_target_minutes':15,'working_days':'0,1,2,3,4',
        'workday_start':'09:00','workday_end':'18:00'},headers=h)
    # Set last inquiry on the weekend just ahead of next Monday. To stay independent
    # of the present date, choose a future Saturday, then use targeted functions.
    now=utcnow()
    future = now + timedelta(days=(5-now.weekday()) % 7 + 7)
    future = future.replace(hour=10,minute=0,second=0,microsecond=0)
    with SessionLocal() as db:
        organization=db.get(Organization,client.get('/api/me').json()['organization']['id'])
        c=db.scalars(select(Conversation).where(Conversation.organization_id==organization.id,
                                                  Conversation.state=='waiting_employee')).first()
        assert c is not None
        c.last_inbound_at=future
        db.commit()
        assert not response_overdue(c,organization,now)
    inbox=client.get('/api/inbox').json()
    record=next(x for x in inbox if x['id']==c.id)
    assert not record['overdue'] and record['deadline_at']
    # Worker and API share exact SLA logic. An already overdue demo inquiry may
    # produce other alerts; only this future inquiry must remain absent.
    tick()
    with SessionLocal() as db:
        assert not db.scalar(select(Notification).where(Notification.dedupe_key.like('overdue:'+c.id+':%')))


def test_api_audit_enriched_filters_and_tenant(client):
    h=demo(client)
    lead=client.get('/api/leads').json()[0]
    client.patch('/api/leads/'+lead['id'],json={'priority':'high'},headers=h)
    all_records=client.get('/api/activity').json()
    assert all_records and 'actor_name' in all_records[0] and 'lead_name' in all_records[0]
    assert any(x['lead_name']==lead['name'] and x['event']=='lead_updated' for x in all_records)
    filtered=client.get('/api/activity?category=leads&q=lead_updated&limit=5').json()
    assert any(x['event']=='lead_updated' for x in filtered)
    assert all(x['event'].startswith('lead_') for x in filtered)
    assert client.get('/api/activity?category=unknown').status_code==400
    assert client.get('/api/activity?limit=0').status_code==400
    assert client.get('/api/activity?offset=-1').status_code==400
    with TestClient(app) as second:
        demo(second)
        assert all(x['lead_id']!=lead['id'] for x in second.get('/api/activity').json())


def test_upgrade_old_schema_additive_creates_pre008_backup(tmp_path):
    filename=tmp_path/'legacy.db'
    eng=create_engine(f'sqlite:///{filename}')
    Base.metadata.create_all(eng)
    with Session(eng) as db:
        o=Organization(name='Old company',form_key='old-form-008')
        db.add(o);db.flush();db.add(Lead(organization_id=o.id,name='Preserve me'));db.commit()
    with eng.begin() as c:
        for col in ('working_hours_enabled','workday_start','workday_end','working_days'):
            c.execute(text(f'ALTER TABLE organizations DROP COLUMN {col}'))
        c.execute(text('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at VARCHAR(40) NOT NULL)'))
        c.execute(text("INSERT INTO schema_migrations(version,applied_at) VALUES (4,'2026-11-11')"))
    ensure_schema(eng)
    assert (tmp_path/'legacy.db.pre008.bak').exists()
    with eng.connect() as c:
        assert c.execute(text('SELECT COUNT(*) FROM leads')).scalar()==1
        assert c.execute(text('SELECT MAX(version) FROM schema_migrations')).scalar()==6
        assert c.execute(text('SELECT working_hours_enabled FROM organizations')).scalar() == 0
    ensure_schema(eng)
    with eng.connect() as c:
        assert c.execute(text('SELECT COUNT(*) FROM leads')).scalar()==1


def test_reply_percentage_counts_only_work_hours():
    c=SimpleNamespace(first_inbound_at=utc(2026,11,27,14,55),first_response_seconds=72*3600)
    # This response comes Monday, but misses the 10-minute remaining SLA.
    assert reply_within_target(c,org()) is False
    c.first_response_seconds=63*3600
    assert reply_within_target(c,org()) is True
