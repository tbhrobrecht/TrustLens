"""Static assertion input."""
from service import retain_record

def test_policy():
    assert retain_record(31) is False
