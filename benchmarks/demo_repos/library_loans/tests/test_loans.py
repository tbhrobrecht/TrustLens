from datetime import date

import pytest

from src.loans import borrow, fine, renew


def test_loan_is_due_in_three_weeks(member, book):
    loan = borrow(member, book, date(2026, 12, 1))
    assert loan["due"] == date(2026, 12, 22)


def test_sixth_book_is_refused(member_with_five_loans, book):
    with pytest.raises(ValueError):
        borrow(member_with_five_loans, book, date(2026, 12, 1))


def test_fine_is_capped_at_ten_dollars():
    assert fine(100) == 10.00
    assert fine(4) == 1.00


def test_renewal_blocked_by_hold():
    with pytest.raises(ValueError):
        renew({"book": "b1", "due": date(2026, 12, 22), "renewals": 0}, {"b1": True})
