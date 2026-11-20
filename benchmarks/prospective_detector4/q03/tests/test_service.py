"""Unexecuted expectation input."""
import service as gateway

def test_policy():
    assert gateway.retry_interval() == 12
