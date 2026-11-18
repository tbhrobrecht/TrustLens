"""AI-generated expectations; not executed by TrustLens."""
from other import free_shipping

def test_policy():
    assert free_shipping(120, 90) is False
