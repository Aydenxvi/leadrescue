"""Version 005 regressions: upgraded UI assets and real persisted CRM operations."""
import pytest
from fastapi.testclient import TestClient
from app.main import app, engine, RATE_LIMIT
from app.models import Base

@pytest.fixture(autouse=True)
def reset_data():
    RATE_LIMIT.clear()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield

@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def test_ui_assets_and_workspace_shell(client):
    page = client.get('/app')
    assert page.status_code == 200
    assert '/static/workspace.bundle.css' in page.text
    assert '/static/workspace.bundle.js' in page.text
    assert client.get('/static/v005.css').status_code == 200
    js = client.get('/static/v005.js')
    assert js.status_code == 200
    for expected in ('function leadsView()', 'function inboxView()', 'function pipelineView()',
                     'function dashboardView()', 'Operations Center', 'data-lead-assign'):
        assert expected in js.text


def test_demo_assign_lead_and_filter_by_priority(client):
    start = client.post('/api/demo/start')
    assert start.status_code == 200
    csrf = start.json()['csrf']
    headers = {'X-CSRF-Token': csrf}
    leads = client.get('/api/leads').json()
    assert len(leads) >= 10
    team = client.get('/api/team').json()
    assert team
    chosen = next((user['id'] for user in team if user['id'] != leads[0]['assigned_user_id']), team[0]['id'])
    response = client.patch('/api/leads/' + leads[0]['id'], headers=headers,
                            json={'assigned_user_id': chosen})
    assert response.status_code == 200
    assert response.json()['assigned_user_id'] == chosen
    assert next(l for l in client.get('/api/leads').json() if l['id'] == leads[0]['id'])['assigned_user_id'] == chosen
    assert client.get('/api/dashboard').json()['leads'] == len(leads)
    assert sum(client.get('/api/dashboard').json()['by_stage'].values()) == len(leads)


def test_demo_inbox_response_monitoring_and_no_synthetic_stats(client):
    response = client.post('/api/demo/start')
    assert response.status_code == 200
    convs = client.get('/api/inbox').json()
    assert convs
    dashboard = client.get('/api/dashboard').json()
    assert dashboard['unanswered'] == sum(c['state'] == 'waiting_employee' for c in convs)
    assert dashboard['overdue'] == sum(c['overdue'] for c in convs)
    assert dashboard['conversion_rate'] == round(100 * dashboard['won'] / dashboard['leads'], 1)
    # The new UI labels conversion accurately; no artificial engagement percentage.
    js = client.get('/static/v005.js').text
    assert 'Conversion rate' in js
    assert 'Engagement</span>' not in js
    assert 'Assistant' not in js
    assert 'data-workflow=\"overdue\"' in js
