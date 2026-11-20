"""Static expectation input."""
from service import policy, acceptable

def test_policy():
    assert acceptable(policy()) is True
