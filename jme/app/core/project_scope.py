"""One normalisation of a project id, shared by writers and derived readers.

JME schema v6 has no ``project_id`` column, so a memory's project binding lives
in ``metadata_json``. Every writer (auto-capture candidate, approval bridge) and
every reader (MCE, JKG) has to apply the *same* normalisation, otherwise two
spellings of one project would silently become two projects and cross-project
isolation would be decided by spelling instead of by data.

The rules are deliberately narrow:

* trim only, then reject empty / over-long / control-bearing values;
* case-fold ASCII letters only. No NFKC and no Unicode casefold: those map
  distinct explicit ids onto the same key (``①`` vs ``1``, ``ß`` vs ``ss``),
  which would weaken the isolation boundary;
* non-ASCII ids are preserved verbatim.

A value that does not survive normalisation is rejected (``None``) rather than
rewritten: a bad id must never collapse two projects into one.

This module is intentionally dependency-free (stdlib only) so ``app.core``
callers, ``app.services`` and the derived ``app.mce`` package can all import it
without creating a cycle or inverting the JME -> MCE dependency direction.
"""
from __future__ import annotations

import re
from typing import Any, Dict, Mapping, Optional

MAX_PROJECT_ID_LENGTH = 64
MAX_PROJECT_NAME_LENGTH = 120

_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_WHITESPACE = re.compile(r"\s+")

#: Metadata keys that explicitly declare a project. Only these are accepted;
#: a project name guessed from the body is never treated as a declaration.
PROJECT_ID_KEYS = ("project_id", "projectId", "project")
PROJECT_NAME_KEYS = ("project_name", "projectName", "project_title")


def normalize_project_id(value: Any) -> Optional[str]:
    """Return a safe project id, or ``None`` when the value is unusable."""
    if value is None:
        return None
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not text or len(text) > MAX_PROJECT_ID_LENGTH:
        return None
    if _CONTROL.search(text):
        return None
    return "".join(char.lower() if "A" <= char <= "Z" else char for char in text)


def project_id_from_metadata(metadata: Any) -> Optional[str]:
    """The explicit project declaration of a metadata mapping, if any."""
    if not isinstance(metadata, Mapping):
        return None
    for key in PROJECT_ID_KEYS:
        candidate = normalize_project_id(metadata.get(key))
        if candidate is not None:
            return candidate
    return None


def clean_project_name(value: Any) -> Optional[str]:
    """Collapse a display label to one prompt/UI-safe line."""
    if not isinstance(value, str):
        return None
    text = _WHITESPACE.sub(" ", _CONTROL.sub(" ", value)).strip()
    if not text:
        return None
    return text[:MAX_PROJECT_NAME_LENGTH]


def project_metadata(metadata: Any) -> Dict[str, str]:
    """The whitelisted project fields copied from a candidate to a memory.

    Only ``project_id`` and ``project_name`` survive. Candidate metadata is
    client-influenced, so copying it wholesale into the authoritative row would
    let a caller plant arbitrary keys (``tags``, ``decision_status``, nested
    secrets) that readers trust.
    """
    project_id = project_id_from_metadata(metadata)
    if project_id is None:
        return {}
    result: Dict[str, str] = {"project_id": project_id}
    if isinstance(metadata, Mapping):
        for key in PROJECT_NAME_KEYS:
            name = clean_project_name(metadata.get(key))
            if name is not None:
                result["project_name"] = name
                break
    return result


__all__ = [
    "MAX_PROJECT_ID_LENGTH",
    "MAX_PROJECT_NAME_LENGTH",
    "PROJECT_ID_KEYS",
    "PROJECT_NAME_KEYS",
    "clean_project_name",
    "normalize_project_id",
    "project_id_from_metadata",
    "project_metadata",
]