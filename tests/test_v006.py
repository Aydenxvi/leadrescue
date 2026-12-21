"""LeadRescue 006: deployment assets and manager-triggered bulk distribution."""
import pytest
from fastapi.testclient import TestClient
from app.main import app, engine, RATE_LIMIT
from app.models import Base

@pytest.fixture(autouse=True)
def clear_state():
    RATE_LIMIT.clear()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield

@pytest.fixture
def c():
    with TestClient(app) as client:
        yield client


def test_workspace_v006_assets(c):
    html = c.get('/app').text
    assert '/static/workspace.bundle.css' in html and '/static/workspace.bundle.js' in html
    assert 'v6-top-nav' in html and 'toggle-sidebar' in html
    assert c.get('/static/v006.js').status_code == 200
    assert c.get('/static/v006.css').status_code == 200
    assert 'v6SourceRing' in c.get('/static/v006.js').text


def test_auto_assign_open_leads_and_preserve_status(c):
    start = c.post('/api/demo/start').json()
    h = {'X-CSRF-Token':start['csrf']}
    before = c.get('/api/leads').json()
    targets = {l['id'] for l in before if l['assigned_user_id'] is None and l['status'] not in ('won','lost','archived')}
    response = c.post('/api/leads/auto-assign', headers=h, json={'mode':'least_open'})
    assert response.status_code == 200, response.text
    assert response.json()['assigned'] == len(targets)
    after = c.get('/api/leads').json()
    assert all(l['assigned_user_id'] is not None for l in after if l['id'] in targets)
    assert {l['id']:l['status'] for l in after} == {l['id']:l['status'] for l in before}
    assert c.post('/api/leads/auto-assign',headers=h,json={'mode':'round_robin'}).json()['assigned']==0


def test_auto_assign_requires_manager_and_csrf(c):
    start = c.post('/api/demo/start').json()
    assert c.post('/api/leads/auto-assign', json={'mode':'least_open'}).status_code == 403
    assert c.post('/api/leads/auto-assign',headers={'X-CSRF-Token':start['csrf']},
                  json={'mode':'invalid-mode'}).status_code == 422


def test_round_robin_distribution_is_tenant_scoped(c):
    start = c.post('/api/demo/start').json()
    h={'X-CSRF-Token':start['csrf']}
    first_before = len(c.get('/api/leads').json())
    with TestClient(app) as second:
        other = second.post('/api/demo/start').json()
        oh={'X-CSRF-Token':other['csrf']}
        result=second.post('/api/leads/auto-assign',headers=oh,json={'mode':'round_robin'})
        assert result.status_code==200
        assert result.json()['assigned'] >= 0
        assert len(second.get('/api/leads').json()) == first_before
    assert len(c.get('/api/leads').json()) == first_before
