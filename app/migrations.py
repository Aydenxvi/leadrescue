"""Conservative, additive schema upgrades for LeadRescue's current SQLAlchemy stack.

Version 3 adds saved reply templates. Existing tables and rows are not rewritten.
For SQLite, an on-disk snapshot is made before changing an existing v002 DB.
This is not a replacement for a full migrations framework for complex upgrades.
"""
import logging
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import text, inspect
from app.models import Base

LOG = logging.getLogger(__name__)
SCHEMA_VERSION = 6


def _backup_sqlite(engine):
    source_path = engine.url.database
    if not source_path or source_path == ':memory:':
        return None
    source = Path(source_path).resolve()
    if not source.is_file():
        return None
    backup_path = source.with_name(source.name + '.pre003.bak')
    if not backup_path.exists():
        with sqlite3.connect(str(source)) as original, sqlite3.connect(str(backup_path)) as backup:
            original.backup(backup)
        LOG.info('Pre-upgrade SQLite backup saved at %s', backup_path)
    return backup_path


def ensure_schema(engine):
    """Install and upgrade additive schema through revision 6 without dropping user tables.

    A snapshot precedes the SQLite column addition. Existing v002 backups are kept.
    """
    schema_inspector = inspect(engine)
    tables = set(schema_inspector.get_table_names())
    if 'schema_migrations' in tables:
        with engine.connect() as con:
            version = con.execute(text('SELECT MAX(version) FROM schema_migrations')).scalar() or 0
    else:
        version = 2 if 'users' in tables else 0
    if version > SCHEMA_VERSION:
        raise RuntimeError(f'Database version {version} is newer than application v{SCHEMA_VERSION}')
    if version == 5 and engine.dialect.name == 'sqlite':
        _backup_sqlite_version(engine, 'pre010')
    if version == 2 and engine.dialect.name == 'sqlite':
        _backup_sqlite(engine)
    memberships_needs_column = ('memberships' in tables and
        'assignment_enabled' not in {c['name'] for c in schema_inspector.get_columns('memberships')})
    if memberships_needs_column and engine.dialect.name == 'sqlite':
        _backup_sqlite_before_007(engine)
    org_columns = ({col['name'] for col in schema_inspector.get_columns('organizations')}
                   if 'organizations' in tables else set())
    missing_schedule = [name for name in (
        'working_hours_enabled','workday_start','workday_end','working_days')
        if 'organizations' in tables and name not in org_columns]
    if missing_schedule and engine.dialect.name == 'sqlite':
        _backup_sqlite_version(engine, 'pre008')
    # create_all adds missing tables; existing tables are preserved.
    Base.metadata.create_all(bind=engine, checkfirst=True)
    with engine.begin() as con:
        if memberships_needs_column:
            con.execute(text('ALTER TABLE memberships ADD COLUMN assignment_enabled BOOLEAN NOT NULL DEFAULT TRUE'))
        for col in missing_schedule:
            sql_type = {
                'working_hours_enabled': 'BOOLEAN NOT NULL DEFAULT FALSE',
                'workday_start': "VARCHAR(5) NOT NULL DEFAULT '09:00'",
                'workday_end': "VARCHAR(5) NOT NULL DEFAULT '18:00'",
                'working_days': "VARCHAR(20) NOT NULL DEFAULT '0,1,2,3,4'",
            }[col]
            con.execute(text(f'ALTER TABLE organizations ADD COLUMN {col} {sql_type}'))
        con.execute(text('CREATE TABLE IF NOT EXISTS schema_migrations '
                         '(version INTEGER PRIMARY KEY, applied_at VARCHAR(40) NOT NULL)'))
        # SQLite and PostgreSQL both support ON CONFLICT.
        for revision in (2, 3, 4, 5, 6):
            if revision == 2 and version == 0:
                continue
            con.execute(text('INSERT INTO schema_migrations (version,applied_at) VALUES (:v,:now) '
                             'ON CONFLICT (version) DO NOTHING'),
                        {'v': revision, 'now': datetime.now(timezone.utc).isoformat()})


def _backup_sqlite_before_007(engine):
    source_path = engine.url.database
    if not source_path or source_path == ':memory:':
        return None
    source = Path(source_path).resolve()
    if not source.is_file():
        return None
    backup = source.with_name(source.name + '.pre007.bak')
    if not backup.exists():
        with sqlite3.connect(str(source)) as original, sqlite3.connect(str(backup)) as target:
            original.backup(target)
        LOG.info('Pre-007 SQLite backup saved at %s', backup)
    return backup


def _backup_sqlite_version(engine, suffix):
    source_name = engine.url.database
    if not source_name or source_name == ':memory:':
        return None
    source = Path(source_name).resolve()
    if not source.is_file():
        return None
    backup_file = source.with_name(source.name + f'.{suffix}.bak')
    if not backup_file.exists():
        with sqlite3.connect(str(source)) as original, sqlite3.connect(str(backup_file)) as backup:
            original.backup(backup)
    return backup_file
