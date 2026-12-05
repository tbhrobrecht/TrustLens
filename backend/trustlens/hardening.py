"""Request-boundary protections for the localhost-only, unauthenticated API.

* Host allowlist: blocks DNS-rebinding pages from becoming same-origin with the API.
* Custom-header CSRF check: a cross-site page cannot add ``X-TrustLens`` without a
  CORS preflight, which the origin allowlist refuses.
* Body size cap: bodies are bounded before JSON parsing or validation.
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

CSRF_HEADER = "X-TrustLens"
CSRF_VALUE = "1"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def allowed_hosts(value: str) -> list[str]:
    hosts = []
    for host in (h.strip().lower() for h in value.split(",")):
        if not host:
            continue
        # Starlette keeps the brackets of IPv6 literals from the Host header.
        if ":" in host and not host.startswith("["):
            host = f"[{host}]"
        hosts.append(host)
    return hosts


class CSRFHeaderMiddleware:
    """Refuse state-changing requests that lack the TrustLens request header."""

    def __init__(self, app: ASGIApp):
        self.app = app
        self.header = CSRF_HEADER.lower().encode()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] not in SAFE_METHODS:
            values = [v for k, v in scope["headers"] if k == self.header]
            if values != [CSRF_VALUE.encode()]:
                response = JSONResponse({"detail": "Request refused: missing the TrustLens request header. Use the TrustLens interface or send X-TrustLens: 1."}, status_code=403)
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


class BodySizeLimitMiddleware:
    """Read at most ``max_bytes`` of a request body, then replay it to the app."""

    def __init__(self, app: ASGIApp, max_bytes: int):
        self.app = app
        self.max_bytes = max_bytes

    def too_large(self):
        return JSONResponse({"detail": f"Request body too large (limit {self.max_bytes} bytes)."}, status_code=413)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] in SAFE_METHODS:
            await self.app(scope, receive, send)
            return
        for key, value in scope["headers"]:
            if key == b"content-length":
                try:
                    declared = int(value)
                except ValueError:
                    await JSONResponse({"detail": "Invalid Content-Length header."}, status_code=400)(scope, receive, send)
                    return
                if declared > self.max_bytes:
                    await self.too_large()(scope, receive, send)
                    return
        chunks, total = [], 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body = message.get("body", b"")
            total += len(body)
            if total > self.max_bytes:
                await self.too_large()(scope, receive, send)
                return
            chunks.append(body)
            if not message.get("more_body", False):
                break
        replayed = False

        async def replay():
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": b"".join(chunks), "more_body": False}
            return await receive()

        await self.app(scope, replay, send)


def install_request_protections(app: FastAPI, config) -> None:
    # Starlette runs the last-added middleware first: hosts, then CORS, then CSRF, then size.
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=config.max_request_bytes)
    app.add_middleware(CSRFHeaderMiddleware)
    app.add_middleware(CORSMiddleware, allow_origins=config.cors_origins.split(","), allow_credentials=False, allow_methods=["GET", "POST"], allow_headers=["Content-Type", CSRF_HEADER])
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts(config.allowed_hosts), www_redirect=False)
