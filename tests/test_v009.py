"""Version 009 — navy/amber/ice assets, real-data chart rendering and API compatibility."""
import os
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from app.main import app, engine, RATE_LIMIT
from app.models import Base

ROOT = Path(__file__).parents[1]
STATIC = ROOT/'app'/'static'

@pytest.fixture(autouse=True)
def clean_database():
    RATE_LIMIT.clear()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


def test_v009_assets_delivered_without_external_dependencies():
    with TestClient(app) as client:
        html=client.get('/app').text
        assert 'LeadRescue 011' in html
        assert '/static/workspace.bundle.css' in html
        assert '/static/workspace.bundle.js' in html
        for path in ('v009.css','v009.js'):
            response=client.get('/static/'+path)
            assert response.status_code == 200
            assert len(response.content)>3000


def test_v009_has_distinct_light_dark_and_accessible_focus_colors():
    css=(STATIC/'v009.css').read_text()
    for phrase in ['--lr9-navy:', '--lr9-amber:', '--lr9-ice:',
                   'body.workspace.dark', 'focus-visible', '.pill.overdue',
                   '.v6-bar-name', '.v6-source-name', '.refined-chat .bubble']:
        assert phrase in css
    assert '#e5a84e' in css and '#73c6e5' not in css or '--lr9-ice:#75c5e6' in css


def test_v009_source_chart_is_multicolor_grounded_and_escapes_channel_names():
    node=shutil.which('node')
    if not node:
        pytest.skip('Node.js is required for standalone renderer verification')
    script = r'''
const fs=require('fs'), vm=require('vm'),assert=require('assert');
const env={
  console,
  esc:(s)=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  caps:(s)=>String(s), fmtNum:n=>String(n), empty:()=>'<div>Empty</div>',
  v6SourceRing:null,v6ActivityChart:null,v6Operations:null,dashboardView:()=>'<p>● Live workspace</p>'
};
vm.createContext(env);
vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),env);
const ring=env.v6SourceRing({by_source:{Website:6,Telegram:5,Manual:1}});
assert(ring.includes('50%') && ring.includes('42%') && ring.includes('8%'));
assert(ring.includes('#edae4e') && ring.includes('#73c6e5') && ring.includes('#887fd1'));
assert((ring.match(/<line /g)||[]).length===41);
const escaped=env.v6SourceRing({by_source:{'<script>':2,Email:1}});
assert(!escaped.includes('<script>') && escaped.includes('&lt;script&gt;'));
const many=env.v6SourceRing({by_source:{a:1,b:1,c:1,d:1,e:1,f:1}});
assert(many.includes('Other') && (many.match(/v6-source-dot/g)||[]).length===5);
const bars=env.v6ActivityChart({by_stage:{new:3,contacted:2,qualified:3}});
assert(bars.includes('Lead counts by stage') && bars.includes('3') && bars.includes('#edb153'));
assert(env.dashboardView().includes('Stored workspace data'));
'''
    result=subprocess.run([node,'-e',script,str(STATIC/'v009.js')],capture_output=True,text=True,timeout=12)
    assert result.returncode==0,result.stderr


def test_existing_demo_api_and_schema_unchanged():
    with TestClient(app) as client:
        started=client.post('/api/demo/start')
        assert started.status_code==200
        assert len(client.get('/api/leads').json())==12
        dashboard=client.get('/api/dashboard').json()
        assert dashboard['leads']==12
        assert sum(dashboard['by_source'].values())==12
        assert client.get('/api/inbox').status_code==200
        assert client.get('/api/settings').status_code==200
