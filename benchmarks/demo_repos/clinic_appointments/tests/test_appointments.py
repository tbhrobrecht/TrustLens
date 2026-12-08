"""Tests generated alongside the implementation."""
from datetime import date, datetime

from src.appointments import available_slots, cancellation_fee, reschedule


def test_slots_are_thirty_minutes_during_opening_hours():
    slots = available_slots(date(2026, 12, 1), set())
    assert len(slots) == 20
    assert slots[0] == datetime(2026, 12, 1, 8, 0)


def test_third_reschedule_is_rejected(appointment_rescheduled_twice):
    try:
        reschedule(appointment_rescheduled_twice, datetime(2026, 12, 2, 9, 0))
        assert False
    except ValueError:
        pass


def test_late_cancellation_costs_25_eur(appointment_in_six_hours, now):
    assert cancellation_fee(appointment_in_six_hours, now) == 25
