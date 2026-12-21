"""Local launcher that selects an available port and opens the correct URL."""
import os
import secrets
import socket
import sys
import threading
import time
import webbrowser
from pathlib import Path
from urllib.request import urlopen

root = Path(__file__).resolve().parent.parent
os.chdir(root)
sys.path.insert(0, str(root))
env = root / '.env'
if not env.exists():
    env.write_text(
        'DATABASE_URL=sqlite:///./leadrescue.db\n'
        'APP_SECRET=' + secrets.token_urlsafe(48) + '\n'
        'COOKIE_SECURE=false\nDEMO_ENABLED=true\nPUBLIC_BASE_URL=\n'
        'POSTGRES_PASSWORD=' + secrets.token_urlsafe(24) + '\n',
        encoding='utf-8',
    )
    print('[LeadRescue] Created a private local .env with a unique secret.')

from app.config import load_local_env
load_local_env()
from app.worker import tick
import uvicorn


def port_is_available(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        try:
            probe.bind(('127.0.0.1', port))
        except OSError:
            return False
    return True


def select_port() -> int:
    selected = os.environ.get('LEADRESCUE_PORT', '').strip()
    if selected:
        try:
            preferred = int(selected)
            if not 1 <= preferred <= 65535:
                raise ValueError('Port must be between 1 and 65535')
        except ValueError as exc:
            raise SystemExit(f'Invalid LEADRESCUE_PORT={selected!r}: {exc}')
        candidates = [preferred]
    else:
        candidates = range(8000, 8011)
    for port in candidates:
        if port_is_available(port):
            if port != 8000 and not selected:
                print(f'[LeadRescue] Port 8000 is busy; switching to {port}.')
            return port
    if selected:
        raise SystemExit(f'Port {selected} is occupied. Choose another LEADRESCUE_PORT.')
    raise SystemExit('All ports from 8000 to 8010 are occupied. Free one and try again.')


def reminder_loop():
    while True:
        try:
            tick()
        except Exception as exc:
            print('[Reminder worker warning]', exc)
        time.sleep(30)


def open_browser_when_ready(url: str):
    # Never open an unrelated app's page if our own server failed to start.
    for _ in range(40):
        try:
            with urlopen(url + '/health', timeout=1) as response:
                if response.status == 200:
                    webbrowser.open(url)
                    return
        except Exception:
            pass
        time.sleep(.25)


if __name__ == '__main__':
    port = select_port()
    url = f'http://127.0.0.1:{port}'
    threading.Thread(target=reminder_loop, daemon=True).start()
    threading.Thread(target=open_browser_when_ready, args=(url,), daemon=True).start()
    print(f'\n[LeadRescue] Open {url}')
    print('[LeadRescue] Stop with Ctrl+C. Data remains in leadrescue.db.\n')
    uvicorn.run('app.main:app', host='127.0.0.1', port=port, log_level='info')
