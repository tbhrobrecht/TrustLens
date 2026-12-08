import pytest

from src.recovery import LINK_TTL, record_failed_login, set_password


def test_link_lasts_thirty_minutes():
    assert LINK_TTL.total_seconds() == 1800


def test_fifth_failure_locks(user, now):
    for _ in range(5):
        record_failed_login(user, now)
    assert user.locked_until is not None


def test_short_password_rejected(user, sessions, mailer):
    with pytest.raises(ValueError):
        set_password(user, "short1", sessions, mailer)
