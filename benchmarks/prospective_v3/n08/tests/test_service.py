"""Static expectation input."""
from service import retry_delay

def test_policy():
    assert retry_delay() == 4
