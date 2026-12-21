"""Isolated, idempotent overdue checker for local/Docker worker mode.

Each organization is committed independently. If one has an invalid setting,
a transient failure or corrupted row, healthy organizations still get alerts.
Only a single worker is expected per deployment; database uniqueness makes
repeated notifications harmless if more than one process performs a tick.
"""
import logging
import signal
import time
from sqlalchemy import select

from app.main import SessionLocal
from app.models import Organization
from app.notification_engine import process_organization

logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
LOG = logging.getLogger(__name__)
stop = False


def shutdown(*_):
    global stop
    stop = True


for name in ('SIGTERM', 'SIGINT'):
    try:
        signal.signal(getattr(signal, name), shutdown)
    except (ValueError, AttributeError):
        pass


def tick_detail() -> dict[str, int]:
    """Return verified counts; failures in one tenant do not poison the batch."""
    with SessionLocal() as db:
        org_ids = db.scalars(select(Organization.id)).all()

    summary = {'organizations': len(org_ids), 'processed': 0, 'failed': 0,
               'overdue_followups': 0, 'overdue_conversations': 0,
               'new_notifications': 0, 'rule_executions': 0}
    for org_id in org_ids:
        try:
            with SessionLocal() as db:
                org = db.get(Organization, org_id)
                if org is None:
                    continue
                result = process_organization(db, org)
                db.commit()
                summary['processed'] += 1
                for key, value in result.items():
                    summary[key] += value
        except Exception:
            summary['failed'] += 1
            LOG.exception('Overdue check failed for organization %s', org_id)
    return summary


def tick() -> int:
    """Backwards-compatible count of overdue items checked by the worker."""
    results = tick_detail()
    return results['overdue_followups'] + results['overdue_conversations']


if __name__ == '__main__':
    LOG.info('LeadRescue worker started')
    while not stop:
        try:
            LOG.info('Overdue check result: %s', tick_detail())
        except Exception:
            LOG.exception('Reminder worker error')
        for _ in range(30):
            if stop:
                break
            time.sleep(1)
