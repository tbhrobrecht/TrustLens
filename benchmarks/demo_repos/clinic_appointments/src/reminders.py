"""Reminder and retention jobs."""
from datetime import timedelta

REMINDER_LEAD = timedelta(hours=24)
RETENTION = timedelta(days=730)


def reminder_due(appointment, now):
    return appointment.slot - now <= REMINDER_LEAD


def send_reminder(patient, appointment, sms_client):
    sms_client.send(patient.phone, f"Reminder: appointment at {appointment.slot:%H:%M}")


def purge_old_records(records, now):
    return [r for r in records if now - r.slot < RETENTION]


def day_schedule_row(appointment, patient):
    return {"time": appointment.slot, "patient": patient.name, "phone": patient.phone}
