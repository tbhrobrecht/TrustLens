"""Unexecuted expectation input."""
from service import keep_logs

def test_policy():
    assert keep_logs(49) is False
