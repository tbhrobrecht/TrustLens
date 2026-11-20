"""Static assertion input."""
from service import retain_record as keep

def test_policy():
    assert keep(31) is False
