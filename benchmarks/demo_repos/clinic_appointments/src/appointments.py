"""Appointment booking service generated from docs/specification.md."""
from datetime import datetime, time, timedelta

SLOT_MINUTES = 30
OPENING, CLOSING = time(8, 0), time(18, 0)
MAX_RESCHEDULES = 2
LATE_CANCEL_HOURS = 12
LATE_CANCEL_FEE_EUR = 25
NO_SHOW_LIMIT = 3


def available_slots(day, booked):
    start = datetime.combine(day, OPENING)
    end = datetime.combine(day, CLOSING)
    slots = []
    while start < end:
        if start not in booked:
            slots.append(start)
        start += timedelta(minutes=SLOT_MINUTES)
    return slots


def book(patient, doctor, slot, schedule):
    if (doctor.id, slot) in schedule:
        raise ValueError("Doctor already booked for this slot")
    if patient.no_shows >= NO_SHOW_LIMIT:
        raise PermissionError("Online booking blocked after repeated no-shows")
    schedule[(doctor.id, slot)] = patient.id
    return slot


def reschedule(appointment, new_slot):
    if appointment.reschedules >= MAX_RESCHEDULES:
        raise ValueError("Appointment cannot be rescheduled again")
    appointment.slot = new_slot
    appointment.reschedules += 1
    return appointment


def cancellation_fee(appointment, now):
    if appointment.slot - now < timedelta(hours=LATE_CANCEL_HOURS):
        return LATE_CANCEL_FEE_EUR
    return 0
