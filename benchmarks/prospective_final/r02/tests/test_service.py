"""Static assertion input."""
from service import can_cancel

def test_policy():
    assert can_cancel(23) is False
