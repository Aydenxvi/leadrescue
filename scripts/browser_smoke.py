"""Optional offline Chromium smoke test with real FastAPI TestClient responses.

Requires Playwright and Chromium, intentionally not a dependency for users.
All CSS and JS are inlined for environments that block localhost/navigation.
"""
from pathlib import Path
from fastapi.testclient import TestClient
from playwright.sync_api import sync_playwright
from app.main import app

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / 'app' / 'static'

SHIM = r"""
<script>
(() => {
  const data = new Map();
  const store = { getItem:k => data.has(k)?data.get(k):null, setItem:(k,v)=>data.set(k,String(v)), removeItem:k=>data.delete(k), clear:()=>data.clear() };
  try {Object.defineProperty(window, 'localStorage', {configurable:true,value:store});} catch(e) {}
  try {Object.defineProperty(window, 'sessionStorage', {configurable:true,value:store});} catch(e) {}
  window.fetch = async (url, opts={}) => {
    const payload = await window.backend({method:opts.method||'GET', path:String(url), body:opts.body||null,
      headers:opts.headers||{}});
    return new Response(payload.body,{status:payload.status,headers:{'Content-Type':payload.type}});
  };
})();
</script>
"""


def html():
    html = (STATIC / 'workspace.html').read_text(encoding='utf8')
    css = (STATIC / 'workspace.bundle.css').read_text(encoding='utf8')
    js = (STATIC / 'workspace.bundle.js').read_text(encoding='utf8')
    html = html.replace('<link rel="stylesheet" href="/static/workspace.bundle.css">',
                        '<style>' + css + '</style>')
    html = html.replace('<script src="/static/workspace.bundle.js" defer></script>',
                        '<script>' + js.replace('</script', '<' + '\\/' + 'script') + '</script>')
    html = html.replace('</head>', SHIM + '</head>')
    return html


def main():
    shots = ROOT / 'screenshots'
    shots.mkdir(exist_ok=True)
    with TestClient(app) as client:
        demo = client.post('/api/demo/start')
        assert demo.status_code == 200, demo.text
        errors = []
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, executable_path='/usr/bin/chromium', args=['--no-sandbox'])
            context = browser.new_context(viewport={'width':1440,'height':900},device_scale_factor=1)
            page = context.new_page()
            page.on('pageerror', lambda error:errors.append(str(error)))
            def backend(_source, arg):
                headers = arg.get('headers') or {}
                response = client.request(arg['method'],arg['path'], content=arg.get('body'), headers=headers)
                return {'status':response.status_code,'body':response.text,
                        'type':response.headers.get('content-type','application/json')}
            page.expose_binding('backend', backend)
            page.set_content(html(),wait_until='domcontentloaded')
            page.get_by_role('heading', name='Dashboard Overview').wait_for(timeout=25000)
            page.screenshot(path=str(shots/'v011-dashboard.png'), full_page=False)
            page.get_by_role('button', name='Inbox', exact=True).first.click()
            page.get_by_role('heading', name='Unified Inbox').wait_for(timeout=25000)
            page.screenshot(path=str(shots/'v011-inbox.png'), full_page=False)
            # Simulated replies must persist in the real demo database.
            composer = page.locator('#chat-form textarea[name="body"]')
            composer.fill('LeadRescue 011 browser smoke reply')
            page.locator('#chat-form button[type="submit"]').click()
            page.wait_for_timeout(700)
            assert 'LeadRescue 011 browser smoke reply' in page.locator('#chat-messages').inner_text()

            page.get_by_role('button', name='Clients', exact=True).first.click()
            page.get_by_role('heading', name='Clients & leads').wait_for(timeout=25000)
            page.get_by_role('button', name='All modules').click()
            page.get_by_role('button', name='Team', exact=True).last.click()
            page.get_by_role('heading', name='Team workspace').wait_for(timeout=25000)
            page.wait_for_timeout(3600)  # Let the prior success toast disappear before taking the screenshot.
            page.set_viewport_size({'width':390,'height':844})
            page.wait_for_timeout(250)
            width = page.evaluate('document.documentElement.scrollWidth')
            assert width <= 391, f'Mobile overflow: {width}px'
            page.screenshot(path=str(shots/'v011-mobile-team.png'), full_page=False)
            context.close()
            browser.close()
        if errors:
            raise RuntimeError('Browser JavaScript errors: ' + '; '.join(errors))
        print('Chromium: Dashboard, Inbox simulated reply, Clients, Team and 390px mobile passed; zero page JS errors')


if __name__ == '__main__':
    main()
