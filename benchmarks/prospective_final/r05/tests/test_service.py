"""Static assertion input."""
import service

def test_policy():
    assert service.free_shipping(120, 30) is True
