"""FastAPI dependencies shared by the routers."""
from __future__ import annotations

from typing import Callable, Optional

from fastapi import Header, Request

from ..container import Container
from ..core.errors import AuthenticationError
from ..core.security import extract_token, token_matches


def get_container(request: Request) -> Container:
    container = getattr(request.app.state, "container", None)
    if container is None:
        raise RuntimeError("Application container is not initialized")
    return container


class TokenAuth:
    """Callable dependency enforcing the shared API token."""

    def __init__(self, expected: str) -> None:
        self.expected = expected

    async def __call__(
        self,
        x_api_token: Optional[str] = Header(default=None),
        authorization: Optional[str] = Header(default=None),
    ) -> str:
        candidate = extract_token(x_api_token, authorization)
        if not token_matches(candidate, self.expected):
            raise AuthenticationError("A valid API token is required")
        return candidate


def build_token_dependency(settings) -> Callable:
    return TokenAuth(settings.api_token)