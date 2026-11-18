"""AI-generated expectations; not executed by TrustLens."""
from service import free_shipping

def test_policy():
    assert free_shipping(120, 90) is False
