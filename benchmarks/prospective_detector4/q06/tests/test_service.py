"""Unexecuted expectation input."""
from service import keep_cache

def test_policy():
    assert keep_cache(3) is False
