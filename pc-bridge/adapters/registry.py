"""Maps an agent name to an adapter instance. Unimplemented agents are explicit, never silent."""

from __future__ import annotations

from typing import Callable

from .base import PcAgentAdapter
from .opencode import OpenCodeAdapter


class UnknownAgent(Exception):
    pass


class AgentNotImplemented(Exception):
    pass


AdapterFactory = Callable[[], PcAgentAdapter]

DEFAULT_FACTORIES: dict[str, AdapterFactory | None] = {
    "opencode": OpenCodeAdapter,
    "codex": None,
    "workbuddy": None,
}


def get_adapter(agent_type: str, factories: dict[str, AdapterFactory | None] | None = None) -> PcAgentAdapter:
    table = DEFAULT_FACTORIES if factories is None else factories
    if agent_type not in table:
        raise UnknownAgent(agent_type)
    factory = table[agent_type]
    if factory is None:
        raise AgentNotImplemented(agent_type)
    return factory()
