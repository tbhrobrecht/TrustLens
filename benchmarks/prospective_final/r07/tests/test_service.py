"""Static assertion input."""
from service import notification_channel

def test_policy():
    assert isinstance(notification_channel(), str)
