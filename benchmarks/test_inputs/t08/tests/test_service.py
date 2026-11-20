"""Synthetic test input; not executed by TrustLens."""
import service

def test_policy():
    assert service.notification_channel() == "sms"
