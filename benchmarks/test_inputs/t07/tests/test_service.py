"""Synthetic test input; not executed by TrustLens."""
from service import notification_channel

def test_policy():
    assert notification_channel() == notification_channel()
