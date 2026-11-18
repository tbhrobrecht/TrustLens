"""Generated expectations, not an independent statement of human intent."""


def test_late_cancellation_is_rejected():
    assert cancellation_policy(hours_before=23) == "reject"


def test_email_is_the_only_channel():
    assert notification_channels() == ["email"]


def test_cancelled_records_are_retained():
    assert retention_days(status="cancelled") is None

