"""Static assertion input."""
from service import export_policy, valid

def test_policy():
    assert valid(export_policy()) is True
