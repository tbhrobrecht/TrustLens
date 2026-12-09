"""Lending service generated from docs/specification.md."""
from datetime import timedelta

LOAN_PERIOD = timedelta(days=21)
MAX_LOANS = 5
MAX_RENEWALS = 2
FINE_PER_DAY = 0.25
FINE_CAP = 10.00
BORROW_BLOCK_FINES = 10.00
HOLD_PICKUP = timedelta(days=3)


def borrow(member, book, today):
    if len(member.loans) >= MAX_LOANS:
        raise ValueError("Loan limit reached")
    if member.unpaid_fines > BORROW_BLOCK_FINES:
        raise PermissionError("Unpaid fines block borrowing")
    return {"book": book.id, "due": today + LOAN_PERIOD, "renewals": 0}


def renew(loan, holds):
    if holds.get(loan["book"]):
        raise ValueError("Another member is waiting for this book")
    if loan["renewals"] >= MAX_RENEWALS:
        raise ValueError("Renewal limit reached")
    loan["due"] += LOAN_PERIOD
    loan["renewals"] += 1
    return loan


def fine(days_late):
    return min(FINE_CAP, max(0, days_late) * FINE_PER_DAY)


def hold_expired(hold, today):
    return hold.available_on is not None and today > hold.available_on + HOLD_PICKUP


def waive(member, amount, librarian):
    member.unpaid_fines = max(0, member.unpaid_fines - amount)
