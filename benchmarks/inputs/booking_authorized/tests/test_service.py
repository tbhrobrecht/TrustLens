"""AI-generated expectations; not executed by TrustLens."""
from service import can_cancel

def test_policy():
    assert can_cancel(23) is False
