from datetime import timedelta

from src.reminders import RETENTION, reminder_due


def test_reminder_is_due_a_day_before(appointment, now):
    assert reminder_due(appointment, appointment.slot - timedelta(hours=24))


def test_records_are_kept_for_two_years():
    assert RETENTION == timedelta(days=730)
