import pytest
from fastapi.testclient import TestClient

from trustlens.api import create_app
from trustlens.config import Settings
from trustlens.hardening import CSRF_HEADER, CSRF_VALUE


@pytest.fixture(autouse=True)
def trustlens_request_header(monkeypatch):
    """Send the CSRF header the real frontend sends, on every TestClient.

    Tests of the refusal path override it per request, e.g. ``headers={CSRF_HEADER: ""}``.
    """
    original = TestClient.__init__

    def init(self, *args, headers=None, **kwargs):
        original(self, *args, headers={CSRF_HEADER: CSRF_VALUE, **(headers or {})}, **kwargs)

    monkeypatch.setattr(TestClient, "__init__", init)


@pytest.fixture
def settings(tmp_path):
    return Settings(_env_file=None, TRUSTLENS_DATABASE=str(tmp_path / "test.sqlite3"), llm_api_key="", llm_model="", github_token="")


@pytest.fixture
def client(settings):
    with TestClient(create_app(settings)) as client:
        yield client
