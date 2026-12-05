"""Readiness is an observation, never inferred from the existence of settings."""
from urllib.parse import urlsplit
import hashlib
import ipaddress

import httpx

from .config import Settings
from .models import Artifact, Snapshot


def verification_snapshot() -> Snapshot:
    """An explicitly authorized policy, with no repository acquisition or code."""
    contents = {"requirements.md": "# Human-authored requirement\nSend reservation notifications by email only.\n",
                "specification.md": "# AI-generated specification\nSend reservation notifications by email only.\n"}
    artifacts = [Artifact(path=path, content=content, kind="requirements" if path == "requirements.md" else "specification", size_bytes=len(content.encode())) for path, content in contents.items()]
    revision = hashlib.sha256(b"".join(a.path.encode() + b"\0" + a.content.encode() + b"\0" for a in artifacts)).hexdigest()
    return Snapshot(repository="synthetic / llm-readiness", branch="synthetic-v1", revision=revision, source="benchmark", scope="", artifacts=artifacts, warnings=["First-party synthetic readiness input; no repository source was acquired."])


def endpoint_scope(base_url: str) -> str:
    host = urlsplit(base_url).hostname
    if not host:
        return "unset"
    if host == "localhost":
        return "loopback"
    try:
        return "loopback" if ipaddress.ip_address(host).is_loopback else "explicit_remote"
    except ValueError:
        return "explicit_remote"


def configuration_status(settings: Settings) -> dict:
    return {"configured": settings.llm_configured, "model": settings.llm_model or None, "output_scope": settings.llm_output_scope,
            "endpoint_scope": endpoint_scope(settings.llm_base_url),
            "reachable": None, "model_available": None, "inference_verified": None,
            "verified_at": None, "error_code": None}


async def probe_llm(settings: Settings, transport=None) -> dict:
    result = configuration_status(settings)
    if not settings.llm_configured:
        return result
    try:
        async with httpx.AsyncClient(timeout=settings.llm_probe_timeout_seconds, transport=transport, follow_redirects=False, trust_env=False) as client:
            response = await client.get(settings.llm_base_url.rstrip("/") + "/models", headers={"Authorization": f"Bearer {settings.llm_api_key}"})
        result["reachable"] = True  # Any HTTP response establishes reachability only.
        if response.status_code != 200:
            result["error_code"] = "model_listing_unavailable"
            return result
        data = response.json()["data"]
        if not isinstance(data, list) or any(not isinstance(row.get("id"), str) for row in data):
            raise ValueError("Invalid model listing")
        result["model_available"] = any(row["id"] == settings.llm_model for row in data)
        if not result["model_available"]:
            result["error_code"] = "model_unavailable"
    except httpx.RequestError:
        result.update(reachable=False, error_code="unreachable")
    except (ValueError, KeyError, TypeError, AttributeError):
        result["error_code"] = "invalid_model_listing"
    return result
