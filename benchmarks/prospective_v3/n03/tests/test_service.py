"""Static expectation input."""
from service import notification_channel

def test_policy():
    assert notification_channel() is None
