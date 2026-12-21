"""Functional integration tests: real HTTP handlers + real SQLite database."""
import os
import secrets
from pathlib import Path

os.environ['DATABASE_URL'] = 'sqlite:////tmp/leadrescue_test_' + str(os.getpid()) + '.db'
from fastapi.testclient import TestClient
from app.main import app, engine, SessionLocal, RATE_LIMIT
from app.models import Base, Organization, Lead, Conversation, Message, Integration, Notification
from app.security import encrypt, random_token
from app.worker import tick
from sqlalchemy import select
import pytest

@pytest.fixture(autouse=True)
def fresh_tables():
    RATE_LIMIT.clear()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield

@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def register(c, suffix=''):
    email='owner'+(suffix or secrets.token_hex(4))+'@example.com'
    r=c.post('/api/auth/register',json={'name':'Morgan Owner','email':email,
                     'password':'safe-password-123','business_name':'Studio '+suffix})
    assert r.status_code==200, r.text
    return r.json()


def authheaders(response):
    return {'X-CSRF-Token':response['csrf']}


def demo(c):
    r=c.post('/api/demo/start')
    assert r.status_code==200,r.text
    return r.json()


def test_health_and_static(client):
    assert client.get('/health').json()=={'status':'ok'}
    assert 'Every lead deserves' in client.get('/').text
    assert 'Unified Inbox' not in client.get('/').text
    assert '<div id="app">' in client.get('/app').text
    assert 'Unified Inbox' in client.get('/static/app.js').text
    assert client.get('/static/app.js').status_code==200
    assert client.get('/api/me').status_code==401


def test_register_sign_in_logout_and_csrf(client):
    a=register(client,'login')
    assert client.get('/api/me').json()['role']=='owner'
    assert client.post('/api/leads',json={'name':'Alice'}).status_code==403
    assert client.post('/api/leads',json={'name':'Alice'},headers=authheaders(a)).status_code==200
    assert client.post('/api/auth/logout',headers=authheaders(a)).status_code==200
    assert client.get('/api/me').status_code==401
    assert client.post('/api/auth/login',json={'email':'ownerlogin@example.com','password':'incorrect'}).status_code==401
    login=client.post('/api/auth/login',json={'email':'ownerlogin@example.com','password':'safe-password-123'})
    assert login.status_code==200
    assert client.get('/api/leads').status_code==200


def test_tenant_isolation_and_public_form(client):
    a=register(client,'A')
    h=authheaders(a)
    lead=client.post('/api/leads',json={'name':'PRIVATE A'},headers=h).json()
    aform=client.get('/api/me').json()['organization']['form_key']
    public=client.post('/api/public/'+aform+'/leads',json={'name':'Site visitor','email':'visitor@example.com',
        'message':'Please contact me','website':''})
    assert public.status_code==200,public.text
    with TestClient(app) as c2:
        b=register(c2,'B')
        hb=authheaders(b)
        assert c2.get('/api/leads').json()==[]
        assert c2.patch('/api/leads/'+lead['id'],headers=hb,json={'name':'Attack'}).status_code==404
        assert c2.get('/api/leads/'+lead['id']+'/activity').status_code==404
        assert c2.get('/api/dashboard').json()['leads']==0
    assert len(client.get('/api/leads').json())==2
    assert len(client.get('/api/inbox').json())==1


def test_membership_invitation_and_viewer_rights(client):
    a=register(client,'I')
    orgid=client.get('/api/me').json()['organization']['id']
    token_url=client.post('/api/invitations',headers=authheaders(a),json={'role':'viewer'}).json()['invite_url']
    token=token_url.split('=')[1]
    with TestClient(app) as c2:
        b=register(c2,'V')
        hb=authheaders(b)
        r=c2.post('/api/invitations/accept',json={'token':token},headers=hb)
        assert r.status_code==200,r.text
        assert c2.post('/api/organizations/'+orgid+'/activate',headers=hb).status_code==200
        assert c2.get('/api/me').json()['role']=='viewer'
        assert c2.post('/api/leads',json={'name':'Forbidden'},headers=hb).status_code==403
        assert c2.get('/api/leads').status_code==200
        assert c2.post('/api/invitations/accept',json={'token':token},headers=hb).status_code==404


def test_demo_inbox_followup_pipeline_and_isolation(client):
    a=demo(client);h=authheaders(a)
    assert client.get('/api/dashboard').json()['leads']==12
    conv=client.get('/api/inbox').json()[0]
    c=client.get('/api/inbox/'+conv['id']).json()
    if c['conversation']['state']=='resolved':
        assert client.patch('/api/inbox/'+conv['id'],json={'state':'waiting_employee'},headers=h).status_code==200
    before=len(c['messages'])
    r=client.post('/api/inbox/'+conv['id']+'/messages',json={'direction':'outgoing','body':'This is a simulated reply'},headers=h)
    assert r.status_code==200,r.text
    assert r.json()['simulated'] is True
    after=client.get('/api/inbox/'+conv['id']).json()
    assert len(after['messages'])==before+1
    lead=client.get('/api/leads').json()[0]
    assert client.patch('/api/leads/'+lead['id'],headers=h,json={'status':'won','value':9999}).status_code==200
    assert client.get('/api/leads/'+lead['id']+'/activity').status_code==200
    f=client.post('/api/followups',headers=h,json={'lead_id':lead['id'],
                       'due_at':'2025-01-01T10:00:00Z','note':'Check with customer'}).json()
    assert f['ok']
    assert client.patch('/api/followups/'+f['id'],headers=h,json={'status':'completed'}).status_code==200
    with TestClient(app) as c2:
        b=demo(c2)
        assert c2.get('/api/leads').json()[0]['id']!=lead['id']
        assert c2.get('/api/inbox/'+conv['id']).status_code==404


def test_overdue_jobs_idempotent_and_automations(client):
    a=register(client,'jobs');h=authheaders(a)
    rule=client.post('/api/automations',headers=h,json={'name':'Overdue alert',
                            'trigger':'followup_overdue','action':'notify_owner'}).json()
    lead=client.post('/api/leads',headers=h,json={'name':'Timely'}).json()
    client.post('/api/followups',headers=h,json={'lead_id':lead['id'],
                     'due_at':'2025-01-01T10:00:00Z','note':'Reply today'})
    assert tick()>=1
    count=len(client.get('/api/notifications').json())
    assert count>=2
    assert tick()>=1
    assert len(client.get('/api/notifications').json())==count
    n=client.get('/api/notifications').json()[0]
    assert client.post('/api/notifications/'+n['id']+'/read',headers=h).status_code==200
    assert client.get('/api/notifications').json()[0]['read']


def test_csv_import_with_preview_and_duplicates(client):
    a=register(client,'csv');h=authheaders(a)
    content=b'name,email,phone,source,value\nAlice,alice@example.com,,website,300\nBob,bob@example.com,,manual,100\nAlice again,alice@example.com,,csv,100\n'
    hs={**h,'Content-Type':'text/csv'}
    prev=client.post('/api/leads/import?dry_run=true',headers=hs,content=content)
    assert prev.status_code==200,prev.text
    assert client.get('/api/leads').json()==[]
    created=client.post('/api/leads/import?dry_run=false',headers=hs,content=content)
    assert created.status_code==200,created.text
    assert created.json()['imported']==2
    assert len(client.get('/api/leads').json())==2
    second=client.post('/api/leads/import?dry_run=false',headers=hs,content=content)
    assert second.json()['imported']==0
    assert client.post('/api/leads/import',headers=hs,content=b'invalid,fields\nA,B').status_code==400


def test_webhook_secret_dedup_and_tenant(client):
    a=register(client,'TG');h=authheaders(a)
    secret='some-super-secret-token'
    org=a['organization']['id']
    with SessionLocal() as db:
        integration=Integration(organization_id=org,provider='telegram',token_encrypted=encrypt('123:testbot'),webhook_secret=secret)
        db.add(integration);db.commit();iid=integration.id
    url='/api/webhooks/telegram/'+iid
    event={'message':{'message_id':100,'chat':{'id':777},'from':{'first_name':'Alex'},'text':'How much?'}}
    assert client.post(url,json=event).status_code==403
    headers={'X-Telegram-Bot-Api-Secret-Token':secret}
    assert client.post(url,headers=headers,json=event).status_code==200
    assert client.post(url,headers=headers,json=event).json()['duplicate'] is True
    assert len(client.get('/api/inbox').json())==1
    assert len(client.get('/api/leads').json())==1
    conv=client.get('/api/inbox').json()[0]
    assert len(client.get('/api/inbox/'+conv['id']).json()['messages'])==1
    assert client.post('/api/inbox/'+conv['id']+'/messages',headers=h,json={'body':'test','direction':'incoming'}).status_code==403


def test_demo_reset(client):
    a=demo(client);h=authheaders(a)
    l=client.get('/api/leads').json()[0]
    assert client.patch('/api/leads/'+l['id'],headers=h,json={'name':'Modified'}).status_code==200
    assert client.post('/api/demo/reset',headers=h).status_code==200
    assert client.get('/api/dashboard').json()['leads']==12
    assert all(x['name']!='Modified' for x in client.get('/api/leads').json())

def test_notes_do_not_count_as_response_and_assignee_is_scoped(client):
    a=demo(client); h=authheaders(a)
    conv=next(x for x in client.get('/api/inbox').json() if x['state']=='waiting_employee'
              and x['first_response_seconds'] is None)
    url='/api/inbox/'+conv['id']
    assert client.post(url+'/messages',headers=h,json={'direction':'note','body':'Internal review'}).status_code==200
    one=client.get(url).json()
    assert one['conversation']['first_response_seconds'] is None
    assert one['conversation']['state']=='waiting_employee'
    assert client.patch(url,headers=h,json={'assigned_user_id':'00000000-0000-0000-0000-000000000000'}).status_code==400
    assert client.post(url+'/messages',headers=h,json={'direction':'outgoing','body':'Human reply (demo)'}).status_code==200
    two=client.get(url).json()
    assert two['conversation']['first_response_seconds'] is not None
    assert two['conversation']['state']=='waiting_customer'


def test_public_form_honeypot_and_required_contact(client):
    a=register(client,'public')
    form_key=client.get('/api/me').json()['organization']['form_key']
    url='/api/public/'+form_key+'/leads'
    assert client.get('/f/'+form_key).status_code==200
    assert client.post(url,json={'name':'X','message':'Hi'}).status_code==400
    assert client.post(url,json={'name':'X','email':'x@example.com','message':'Hi',
                                  'website':'spam'}).status_code==200
    assert client.get('/api/leads').json()==[]
    assert client.post(url,json={'name':'Jane','email':'jane@example.com','message':'Real request'}).status_code==200
    assert len(client.get('/api/leads').json())==1
