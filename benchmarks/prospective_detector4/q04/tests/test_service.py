"""Unexecuted expectation input."""
from service import retry_interval

def test_policy():
    assert retry_interval() == 60
