import pytest
from fastapi.testclient import TestClient

from trustlens.api import create_app
from trustlens.config import Settings


@pytest.fixture
def settings(tmp_path):
    return Settings(_env_file=None, TRUSTLENS_DATABASE=str(tmp_path / "test.sqlite3"), llm_api_key="", llm_model="", github_token="")


@pytest.fixture
def client(settings):
    with TestClient(create_app(settings)) as client:
        yield client

