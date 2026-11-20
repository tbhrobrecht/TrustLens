"""Synthetic test input; not executed by TrustLens."""
from service import free_shipping

def test_policy():
    assert free_shipping(120, 30) is False
