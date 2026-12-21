"""Single source of truth for SLA due dates across the API and worker.

UTC instants are naive in persistence, but are always interpreted as UTC here.
Business intervals are wall-clock local calendar windows converted using IANA
zoneinfo; this respects daylight-saving changes when windows cross DST days.
No holidays or overnight shifts; the product explicitly advertises that limit.
"""
from datetime import datetime, timedelta, timezone, time as clock
from zoneinfo import ZoneInfo


def utc_aware(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def valid_schedule(timezone_name: str, days: str, start: str, end: str) -> tuple:
    zone = ZoneInfo(timezone_name)
    raw = [part.strip() for part in days.split(',')]
    if not raw or len(set(raw)) != len(raw) or any(part not in '0123456' or len(part)!=1 for part in raw):
        raise ValueError('Select distinct working days from 0 to 6')
    try:
        begin = clock.fromisoformat(start)
        finish = clock.fromisoformat(end)
    except (ValueError, TypeError):
        raise ValueError('Working hours must use HH:MM') from None
    if begin.isoformat(timespec='minutes') != start or finish.isoformat(timespec='minutes') != end:
        raise ValueError('Working hours must use HH:MM')
    if not begin < finish:
        raise ValueError('Working day must end later than it starts; overnight shifts are not supported')
    minutes = (datetime.combine(datetime.min.date(), finish) -
               datetime.combine(datetime.min.date(), begin)).total_seconds()/60
    if minutes < 60:
        raise ValueError('Working interval must be at least one hour long')
    return zone, frozenset(int(x) for x in raw), begin, finish


def response_deadline(received_at: datetime, org) -> datetime:
    """Return an aware UTC deadline. Workday minutes count only when enabled.

    An inbound arriving outside office hours starts its SLA clock next opening.
    An inbound at exactly closing waits until the next working day.
    """
    instant = utc_aware(received_at)
    remaining = org.response_target_minutes * 60
    if not getattr(org, 'working_hours_enabled', False):
        return instant + timedelta(seconds=remaining)
    zone, days, begin, finish = valid_schedule(
        org.timezone, org.working_days, org.workday_start, org.workday_end)
    date = instant.astimezone(zone).date()
    # A target of up to 1,440 minutes with at least one 60-minute shift per
    # week finishes within 25 weeks; the loop guard is deliberately generous.
    for _ in range(370):
        if date.weekday() in days:
            open_at = datetime.combine(date, begin, zone).astimezone(timezone.utc)
            close_at = datetime.combine(date, finish, zone).astimezone(timezone.utc)
            starts = max(instant, open_at)
            available = int((close_at - starts).total_seconds())
            if available > 0:
                if remaining <= available:
                    return starts + timedelta(seconds=remaining)
                remaining -= available
                instant = close_at
        date += timedelta(days=1)
    raise ValueError('Unable to calculate SLA deadline from working-hours schedule')


def response_overdue(conversation, org, now: datetime | None = None) -> bool:
    if conversation.state != 'waiting_employee' or not conversation.last_inbound_at:
        return False
    return utc_aware(now or datetime.now(timezone.utc)) >= response_deadline(conversation.last_inbound_at, org)


def reply_within_target(conversation, org) -> bool | None:
    if conversation.first_inbound_at is None or conversation.first_response_seconds is None:
        return None
    replied = utc_aware(conversation.first_inbound_at) + timedelta(seconds=conversation.first_response_seconds)
    return replied <= response_deadline(conversation.first_inbound_at, org)
