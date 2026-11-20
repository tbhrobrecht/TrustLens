"""Synthetic test input; not executed by TrustLens."""
from service import keep_event

def test_policy():
    assert keep_event(91) is False
