"""Static expectation input."""
from service import keep_record

def test_policy():
    assert keep_record(15) is False
