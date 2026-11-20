"""Static assertion input."""
import service as policy

def test_policy():
    assert policy.can_cancel(23) is False
