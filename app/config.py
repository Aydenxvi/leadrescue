"""Load local .env without overriding explicit deployment environment values."""
import os
from pathlib import Path

def load_local_env():
    env=Path.cwd()/'.env'
    if not env.is_file():
        return
    for line in env.read_text(encoding='utf-8').splitlines():
        line=line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key,value=line.split('=',1)
        key=key.strip()
        if key and key.isidentifier():
            os.environ.setdefault(key,value.strip().strip('"').strip("'"))
