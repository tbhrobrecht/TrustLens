"""Illustrative AI-generated implementation. TrustLens reads this as text only."""
from datetime import datetime, timedelta


def cancel(reservation, now: datetime):
    if reservation.starts_at - now < timedelta(hours=24):
        raise ValueError("Cancellation window has closed")
    reservation.status = "cancelled"
    return reservation


def notify(member, message, email_client):
    try:
        email_client.send(member.email, message)
    except ConnectionError:
        print("Email failed; booking remains confirmed")


def retain_cancelled(reservations):
    return list(reservations)  # Preserve all history indefinitely

