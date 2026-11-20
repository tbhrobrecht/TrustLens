"""Synthetic test input; not executed by TrustLens."""
from service import export_format

def test_policy():
    assert isinstance(export_format(), str)
