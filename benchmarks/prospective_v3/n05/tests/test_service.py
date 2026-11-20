"""Static expectation input."""
import service as svc

def test_policy():
    assert svc.notification_channel() == "push"
