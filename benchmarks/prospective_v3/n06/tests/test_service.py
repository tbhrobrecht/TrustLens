"""Static expectation input."""
import service

def test_policy():
    assert service.notification_channel() == "email"
