"""JKG write service and JME-lifecycle reconciliation.

Boundary rules (Authority Spec §12 / §13):

* JME code must not import JKG. This module is therefore a downstream reader:
  it reads source memories through ``ReadOnlyProjection.for_module("JKG")`` and
  only writes the three proposed jkg_* tables.
* No code here writes ``memory_records`` / ``memory_candidates``.
* An edge is never created without at least one valid JME memory source.
* Relation validity is never trusted from a stored flag alone: every read also
  checks the current memory status, so an unsynced forget cannot leave a
  forgotten fact visible.
"""
from __future__ import annotations

import uuid
from collections.abc import Iterable
from typing import Any, Callable, Dict, List, Optional, Tuple

from sqlalchemy.exc import IntegrityError

from ..core.errors import ValidationError
from ..core.timeutils import utc_now_iso
from ..governance.projection import ReadOnlyProjection
from .errors import (
    JkgEdgeNotFoundError,
    JkgInvalidEntityError,
    JkgInvalidSourceError,
    JkgNodeNotFoundError,
    JkgSchemaNotReadyError,
    JkgSelfEdgeError,
    JkgSourceRequiredError,
)
from .extraction import RULE_VERSION, extract_candidates
from .matching import entity_match_key
from .models import JkgEdge, JkgEdgeSource, JkgNode
from .normalization import (
    VALID_SOURCE_STATUSES,
    canonicalize_entity_name,
    deserialize_metadata,
    normalize_entity_name,
    serialize_metadata,
    validate_endpoint_types,
    validate_entity_type,
    validate_relation_type,
)
from .repository import JkgRepository
from .schema import missing_jkg_tables
from .serialization import edge_payload, node_payload


def _new_id() -> str:
    return uuid.uuid4().hex


def _auto_reason_for_status(status: Optional[str]) -> str:
    if status is None:
        return "MEMORY_MISSING"
    return f"MEMORY_{status or 'UNKNOWN'}"


def _is_auto_reason(reason: Optional[str]) -> bool:
    return bool(reason) and str(reason).startswith("MEMORY_")


#: Invalidation reason of a source whose memory body was rewritten. It does not
#: start with ``MEMORY_``, so only a caller naming it in ``reactivate_reasons``
#: can clear it again.
CONTENT_STALE_REASON = "CONTENT_UPDATED_STALE"

#: Metadata key of a *manual* hide (JKG-WEB-ADMIN-01). Stored on both a node and
#: an edge; an active marker is the one signal that an automatic writer must not
#: flip the row back to ACTIVE. Only the admin restore path clears it.
MANUAL_INVALIDATION_KEY = "manual_invalidation"
MANUAL_REASON_ADMIN = "ADMIN_MANUAL"
MANUAL_REASON_CASCADE = "CASCADE_NODE_INVALIDATED"
MANUAL_SOURCE = "jkg-admin"


def _manual_invalidation_active(raw_metadata: Optional[str]) -> bool:
    """Whether a row carries an *active* manual-hide marker.

    Deliberately strict: a missing key, a non-dict value or a non-boolean
    ``active`` all mean "not manually hidden", as the frozen contract requires.
    A corrupt metadata blob must never accidentally freeze a row forever.
    """
    metadata = deserialize_metadata(raw_metadata)
    if not isinstance(metadata, dict):
        return False
    marker = metadata.get(MANUAL_INVALIDATION_KEY)
    if not isinstance(marker, dict):
        return False
    return marker.get("active") is True


def _set_manual_invalidation(
    raw_metadata: Optional[str],
    *,
    active: bool,
    reason: str,
    now: str,
) -> Optional[str]:
    """Write (or clear) the manual-hide marker and return serialised metadata.

    The key is kept after a restore — only ``active`` flips to ``false`` and
    ``restored_at`` is stamped — so the audit trail says the row was hidden and
    then restored. A pre-existing ``at`` / ``reason`` is preserved on restore; a
    row that was invalidated by the stale-node pass and is restored by an admin
    gets the admin reason as the best available explanation.
    """
    metadata = deserialize_metadata(raw_metadata)
    if not isinstance(metadata, dict):
        metadata = {}
    marker = metadata.get(MANUAL_INVALIDATION_KEY)
    if not isinstance(marker, dict):
        marker = {}
    updated = {**marker, "source": MANUAL_SOURCE}
    if active:
        updated["active"] = True
        updated["reason"] = reason
        updated["at"] = now
        updated["restored_at"] = None
    else:
        updated["active"] = False
        if not updated.get("reason"):
            updated["reason"] = reason
        updated.setdefault("at", now)
        updated["restored_at"] = now
    metadata[MANUAL_INVALIDATION_KEY] = updated
    return serialize_metadata(metadata)


def _edge_endpoint_manually_hidden(
    repo: JkgRepository, edge: JkgEdge
) -> bool:
    """Whether either endpoint node carries an active manual-hide marker."""
    return any(
        node is not None and _manual_invalidation_active(node.metadata_json)
        for node in (
            repo.get_node(edge.subject_id),
            repo.get_node(edge.object_id),
        )
    )


def _force_manual_cascade_invalidation(edge: JkgEdge, now: str) -> bool:
    """Force ``edge`` INVALID with a CASCADE_NODE_INVALIDATED marker.

    Used by the automatic re-computation paths: when an endpoint is manually
    hidden they must not flip the relation ACTIVE even if its sources are valid
    again. The marker is (re)written when missing or inactive so every later
    pass also respects it. Returns ``True`` only when the stored *status*
    changed; a marker written onto an already-INVALID row updates ``updated_at``
    but does not inflate a caller's "edges invalidated" counter.
    """
    status_changed = edge.status != "INVALID"
    edge.status = "INVALID"
    marker_written = False
    if not _manual_invalidation_active(edge.metadata_json):
        edge.metadata_json = _set_manual_invalidation(
            edge.metadata_json,
            active=True,
            reason=MANUAL_REASON_CASCADE,
            now=now,
        )
        marker_written = True
    if status_changed or marker_written:
        edge.updated_at = now
    return status_changed


#: Invalidation reason of a derived NODE whose source memories no longer produce
#: it under the current extraction rules (rule evolution, e.g. jkg-rules/1 -> /2).
#: Soft invalidation only: the row is kept and can be reactivated.
STALE_NODE_REASON = "NO_LONGER_PRODUCED_BY_CURRENT_RULES"

#: Largest stale-node reconcile batch. Bounded so one call cannot scan the whole
#: graph plus every source memory in an unbounded loop.
_MAX_STALE_LIMIT = 1000
_MAX_STALE_EDGES_PER_NODE = 200


def _mark_node_reactivated(raw_metadata: Optional[str], now: str) -> Optional[str]:
    """Record the reactivation on a node that previously carried the stale mark.

    The marker is kept (it is the audit trail of the invalidation) and annotated
    with ``reactivated_at``; a node without a marker is left untouched so an
    ordinary upsert does not rewrite metadata.
    """
    metadata = deserialize_metadata(raw_metadata)
    if not isinstance(metadata, dict):
        return raw_metadata
    marker = metadata.get("stale_invalidation")
    if not isinstance(marker, dict):
        return raw_metadata
    updated = dict(metadata)
    updated["stale_invalidation"] = {**marker, "reactivated_at": now}
    return serialize_metadata(updated)


class JkgService:
    """Write operations for entities, edges, and edge sources."""

    def __init__(self, manager, *, projection=None) -> None:
        self.manager = manager
        self.projection = projection or ReadOnlyProjection(manager).for_module("JKG")

    # ------------------------------------------------------------- preconditions
    def _require_schema(self) -> None:
        with self.manager.session() as session:
            missing = missing_jkg_tables(session)
        if missing:
            raise JkgSchemaNotReadyError(
                "The JKG schema has not been approved and installed",
                detail={"code": "jkg_schema_not_ready", "missing": missing},
            )

    def _memory_status(self, memory_id: str) -> Optional[str]:
        row = self.projection.read_memory(memory_id)
        if row is None:
            return None
        return str(row.get("status") or "")

    def _memory_statuses(self, memory_ids: Iterable[str]) -> Dict[str, Optional[str]]:
        statuses: Dict[str, Optional[str]] = {}
        for memory_id in memory_ids:
            if memory_id not in statuses:
                statuses[memory_id] = self._memory_status(memory_id)
        return statuses

    def _collect_memory_ids(self, memory_ids: Any) -> List[str]:
        if memory_ids is None or isinstance(memory_ids, (str, bytes)):
            raise JkgSourceRequiredError(
                detail={"reason": "memory_ids must be a non-empty sequence"}
            )
        if not isinstance(memory_ids, Iterable):
            raise JkgSourceRequiredError(
                detail={"reason": "memory_ids must be a non-empty sequence"}
            )
        raw_items = list(memory_ids)
        if isinstance(memory_ids, (set, frozenset)):
            raw_items.sort()
        ordered: List[str] = []
        seen = set()
        for raw in raw_items:
            if not isinstance(raw, str) or not raw.strip():
                raise JkgInvalidSourceError(
                    detail={"reason": "memory_id must be a non-empty string"}
                )
            memory_id = raw.strip()
            if memory_id not in seen:
                seen.add(memory_id)
                ordered.append(memory_id)
        if not ordered:
            raise JkgSourceRequiredError()
        return ordered

    def _validate_sources(self, memory_ids: Any) -> Dict[str, str]:
        """Validate every source and return ``{memory_id: status}``.

        The whole operation is refused if any id is missing or in DELETED /
        MERGED state; silently dropping a bad source would create a fact with
        less provenance than the caller claimed.
        """
        ordered = self._collect_memory_ids(memory_ids)
        statuses: Dict[str, str] = {}
        missing: List[str] = []
        ineligible: List[Dict[str, str]] = []
        for memory_id in ordered:
            row = self.projection.read_memory(memory_id)
            if row is None:
                missing.append(memory_id)
                continue
            status = str(row.get("status") or "")
            if status not in VALID_SOURCE_STATUSES:
                ineligible.append({"memory_id": memory_id, "status": status})
                continue
            statuses[memory_id] = status
        if missing or ineligible:
            raise JkgInvalidSourceError(
                "One or more source memories are missing or not eligible",
                detail={
                    "missing_memory_ids": missing,
                    "ineligible_sources": ineligible,
                    "valid_statuses": sorted(VALID_SOURCE_STATUSES),
                },
            )
        return statuses

    # ------------------------------------------------------------------ entities
    def upsert_node(
        self,
        *,
        entity_type: Any,
        name: str,
        source_memory_id: str,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Create an entity, or return the existing one for the same key.

        Dedupe key: ``(entity_type, normalized_key)``. The same name may exist
        under different entity types. The first establishing source memory is
        kept; a later call never rewrites an existing entity's label.

        The payload carries ``created``: ``True`` only when this call inserted
        the node.
        """
        self._require_schema()
        canonical = canonicalize_entity_name(name)
        normalized = normalize_entity_name(canonical)
        entity = validate_entity_type(entity_type)
        metadata_json = serialize_metadata(metadata)
        source_statuses = self._validate_sources([source_memory_id])
        source_status = source_statuses[source_memory_id]
        now = utc_now_iso()

        try:
            with self.manager.session() as session:
                repo = JkgRepository(session)
                existing = repo.find_node(entity, normalized)
                if existing is not None:
                    # Reversibility: a node the current rules (or a new memory)
                    # produce again comes back from soft invalidation.
                    # Exception (JKG-WEB-ADMIN-01): a node an operator hid on
                    # purpose stays hidden across ingest/re-sync. Return the row
                    # untouched so a rebuild cannot rewrite its metadata or
                    # updated_at either.
                    if existing.status != "ACTIVE":
                        if _manual_invalidation_active(existing.metadata_json):
                            payload = node_payload(
                                existing,
                                source_memory_status=self._memory_status(
                                    existing.source_memory_id
                                ),
                            )
                            payload["created"] = False
                            return payload
                        existing.status = "ACTIVE"
                        existing.updated_at = now
                        existing.metadata_json = _mark_node_reactivated(
                            existing.metadata_json, now
                        )
                    payload = node_payload(
                        existing,
                        source_memory_status=self._memory_status(
                            existing.source_memory_id
                        ),
                    )
                    payload["created"] = False
                    return payload
                node = JkgNode(
                    node_id=_new_id(),
                    entity_type=entity,
                    name=canonical,
                    canonical_name=canonical,
                    normalized_key=normalized,
                    source_memory_id=source_memory_id,
                    status="ACTIVE",
                    generation=1,
                    metadata_json=metadata_json,
                    created_at=now,
                    updated_at=now,
                )
                repo.create_node(node)
                payload = node_payload(node, source_memory_status=source_status)
                payload["created"] = True
                return payload
        except IntegrityError:
            # A concurrent writer created the same (type, key). Re-read it.
            with self.manager.session() as session:
                existing = JkgRepository(session).find_node(entity, normalized)
                if existing is None:
                    raise
                payload = node_payload(
                    existing,
                    source_memory_status=self._memory_status(
                        existing.source_memory_id
                    ),
                )
                payload["created"] = False
                return payload

    # -------------------------------------------------------------------- edges
    @staticmethod
    def _validate_confidence(confidence: Any) -> float:
        if isinstance(confidence, bool):
            raise ValidationError("confidence must be a number in [0, 1]")
        try:
            value = float(confidence)
        except (TypeError, ValueError) as exc:
            raise ValidationError("confidence must be a number in [0, 1]") from exc
        if not 0.0 <= value <= 1.0:
            raise ValidationError("confidence must be a number in [0, 1]")
        return value

    def create_edge(
        self,
        *,
        subject_id: str,
        predicate: Any,
        object_id: str,
        source_memory_ids: Any,
        confidence: float = 0.5,
        metadata: Optional[Dict[str, Any]] = None,
        reactivate_reasons: Iterable[str] = (),
    ) -> Dict[str, Any]:
        """Create a relation, or attach new sources to the existing one.

        The edge unique key is ``(subject_id, predicate, object_id)``. A second
        call with the same triple returns the same edge and adds sources rather
        than creating a duplicate.

        ``reactivate_reasons`` lists extra invalidation reasons that this
        re-attestation may clear, on top of the automatic ``MEMORY_`` ones. The
        default is empty, so existing callers keep their behaviour.
        """
        self._require_schema()
        relation = validate_relation_type(predicate)
        score = self._validate_confidence(confidence)
        metadata_json = serialize_metadata(metadata)
        reactivate = frozenset(str(reason) for reason in reactivate_reasons)
        if not isinstance(subject_id, str) or not subject_id.strip():
            raise JkgInvalidEntityError(
                detail={"reason": "subject_id must be a non-empty string"}
            )
        if not isinstance(object_id, str) or not object_id.strip():
            raise JkgInvalidEntityError(
                detail={"reason": "object_id must be a non-empty string"}
            )
        subject_id = subject_id.strip()
        object_id = object_id.strip()
        if subject_id == object_id:
            raise JkgSelfEdgeError(
                detail={"node_id": subject_id, "predicate": relation}
            )
        source_ids = self._collect_memory_ids(source_memory_ids)
        self._validate_sources(source_ids)
        now = utc_now_iso()

        try:
            return self._upsert_edge_once(
                subject_id=subject_id,
                relation=relation,
                object_id=object_id,
                source_ids=source_ids,
                confidence=score,
                metadata_json=metadata_json,
                now=now,
                reactivate_reasons=reactivate,
            )
        except IntegrityError:
            # Concurrent edge/source insert: retry once against the committed
            # rows. The second pass finds the existing edge and only adds
            # missing sources.
            return self._upsert_edge_once(
                subject_id=subject_id,
                relation=relation,
                object_id=object_id,
                source_ids=source_ids,
                confidence=score,
                metadata_json=metadata_json,
                now=utc_now_iso(),
                reactivate_reasons=reactivate,
            )

    def _upsert_edge_once(
        self,
        *,
        subject_id: str,
        relation: str,
        object_id: str,
        source_ids: List[str],
        confidence: float,
        metadata_json: Optional[str],
        now: str,
        reactivate_reasons: frozenset = frozenset(),
    ) -> Dict[str, Any]:
        with self.manager.session() as session:
            repo = JkgRepository(session)
            subject = repo.get_node(subject_id)
            target = repo.get_node(object_id)
            missing = [
                node_id
                for node_id, node in (
                    (subject_id, subject),
                    (object_id, target),
                )
                if node is None
            ]
            if missing:
                raise JkgInvalidEntityError(
                    "One or more edge endpoints do not exist",
                    detail={"missing_node_ids": missing},
                )
            validate_endpoint_types(
                relation, subject.entity_type, target.entity_type
            )

            edge = repo.find_edge(subject_id, relation, object_id)
            created_edge = edge is None
            # JKG-WEB-ADMIN-01: a relation cannot be authoritative while one
            # of its endpoints is manually hidden. This covers the *new edge*
            # case too: hiding a node only cascaded the edges that existed at
            # that moment, so a later ingest could otherwise attach an ACTIVE
            # edge to an INVALID node and bypass the user's persistent hide.
            hidden_endpoint = any(
                node is not None and _manual_invalidation_active(node.metadata_json)
                for node in (subject, target)
            )
            if edge is None:
                edge_metadata = metadata_json
                if hidden_endpoint:
                    edge_metadata = _set_manual_invalidation(
                        metadata_json,
                        active=True,
                        reason=MANUAL_REASON_CASCADE,
                        now=now,
                    )
                edge = JkgEdge(
                    edge_id=_new_id(),
                    predicate=relation,
                    subject_id=subject_id,
                    object_id=object_id,
                    status="INVALID" if hidden_endpoint else "ACTIVE",
                    generation=1,
                    confidence=confidence,
                    metadata_json=edge_metadata,
                    recorded_at=now,
                    updated_at=now,
                )
                repo.create_edge(edge)

            added: List[str] = []
            reactivated: List[str] = []
            for memory_id in source_ids:
                existing_source = repo.get_source(edge.edge_id, memory_id)
                if existing_source is None:
                    repo.create_source(
                        JkgEdgeSource(
                            source_id=_new_id(),
                            edge_id=edge.edge_id,
                            memory_id=memory_id,
                            created_at=now,
                            invalidated_at=None,
                            invalidation_reason=None,
                        )
                    )
                    added.append(memory_id)
                elif existing_source.invalidated_at is not None:
                    # Re-attesting clears automatic lifecycle invalidation and the
                    # content-stale reasons the caller names. A manual, merged or
                    # deleted source is never revived by this path.
                    reason = existing_source.invalidation_reason
                    if _is_auto_reason(reason) or reason in reactivate_reasons:
                        existing_source.invalidated_at = None
                        existing_source.invalidation_reason = None
                        reactivated.append(memory_id)

            # JKG-WEB-ADMIN-01: an edge an operator hid on purpose is not
            # revived by re-attestation. New sources are still attached above
            # (sources_added is reported normally); only the status and the
            # manual marker stay as the operator left them.
            if hidden_endpoint:
                # The endpoint hide wins over any previous status: an existing
                # ACTIVE/stale edge becomes INVALID with a cascade marker, and a
                # freshly created one is born hidden. The marker is what stops
                # every later re-attestation and lifecycle pass from reviving it.
                changed = edge.status != "INVALID"
                edge.status = "INVALID"
                if not _manual_invalidation_active(edge.metadata_json):
                    edge.metadata_json = _set_manual_invalidation(
                        edge.metadata_json,
                        active=True,
                        reason=MANUAL_REASON_CASCADE,
                        now=now,
                    )
                    changed = True
                if changed or added or reactivated:
                    edge.updated_at = now
            else:
                reactivated_edge = False
                if edge.status != "ACTIVE" and not _manual_invalidation_active(
                    edge.metadata_json
                ):
                    edge.status = "ACTIVE"
                    reactivated_edge = True
                if added or reactivated or reactivated_edge:
                    edge.updated_at = now

            sources = repo.list_sources(edge.edge_id)
            statuses = self._memory_statuses(
                source.memory_id for source in sources
            )
            payload = edge_payload(
                edge, sources, statuses, include_sources=True
            )
            payload["created"] = created_edge
            payload["sources_added"] = added
            payload["sources_reactivated"] = reactivated
            return payload

    def add_edge_sources(
        self, *, edge_id: str, memory_ids: Any
    ) -> Dict[str, Any]:
        """Attach additional JME memories to an existing edge."""
        self._require_schema()
        if not isinstance(edge_id, str) or not edge_id.strip():
            raise ValidationError("edge_id must be a non-empty string")
        edge_id = edge_id.strip()
        source_ids = self._collect_memory_ids(memory_ids)
        self._validate_sources(source_ids)
        now = utc_now_iso()

        with self.manager.session() as session:
            repo = JkgRepository(session)
            edge = repo.get_edge(edge_id)
            if edge is None:
                raise JkgInvalidEntityError(
                    "The edge does not exist",
                    detail={"missing_edge_id": edge_id},
                )
            # Same endpoint-hide rule as ``_upsert_edge_once``: attaching a
            # source to a relation that touches a manually hidden node must not
            # leave (or make) the edge authoritative.
            hidden_endpoint = any(
                node is not None and _manual_invalidation_active(node.metadata_json)
                for node in (
                    repo.get_node(edge.subject_id),
                    repo.get_node(edge.object_id),
                )
            )
            added: List[str] = []
            reactivated: List[str] = []
            for memory_id in source_ids:
                existing = repo.get_source(edge_id, memory_id)
                if existing is None:
                    repo.create_source(
                        JkgEdgeSource(
                            source_id=_new_id(),
                            edge_id=edge_id,
                            memory_id=memory_id,
                            created_at=now,
                            invalidated_at=None,
                            invalidation_reason=None,
                        )
                    )
                    added.append(memory_id)
                elif existing.invalidated_at is not None and _is_auto_reason(
                    existing.invalidation_reason
                ):
                    existing.invalidated_at = None
                    existing.invalidation_reason = None
                    reactivated.append(memory_id)
            if hidden_endpoint:
                changed = edge.status != "INVALID"
                edge.status = "INVALID"
                if not _manual_invalidation_active(edge.metadata_json):
                    edge.metadata_json = _set_manual_invalidation(
                        edge.metadata_json,
                        active=True,
                        reason=MANUAL_REASON_CASCADE,
                        now=now,
                    )
                    changed = True
                if changed or added or reactivated:
                    edge.updated_at = now
            else:
                reactivated_edge = False
                if edge.status != "ACTIVE" and not _manual_invalidation_active(
                    edge.metadata_json
                ):
                    edge.status = "ACTIVE"
                    reactivated_edge = True
                if added or reactivated or reactivated_edge:
                    edge.updated_at = now
            sources = repo.list_sources(edge_id)
            statuses = self._memory_statuses(
                source.memory_id for source in sources
            )
            payload = edge_payload(edge, sources, statuses, include_sources=True)
            payload["sources_added"] = added
            payload["sources_reactivated"] = reactivated
            return payload

    # ------------------------------------------------- controlled admin writes
    def patch_node(
        self,
        node_id: str,
        *,
        display_name: Optional[str] = None,
        status: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Rename and/or hide/restore one node (JKG-WEB-ADMIN-01).

        This is **not** a general graph write API. It only edits the derived
        ``jkg_nodes`` row and, on a hide, the incident ``jkg_edges`` rows; it
        never touches ``memory_records`` / ``memory_audit_logs`` and creates no
        table.

        * ``display_name``: canonicalised, then written to ``name`` only.
          ``canonical_name`` / ``normalized_key`` are intentionally left as they
          were so the dedupe key does not move. ``metadata.admin_edit`` records
          the change.
        * ``status=INVALID``: soft-invalidate the node and, in the same
          transaction, every incident edge that is currently ACTIVE. The count
          is returned as ``edges_invalidated``.
        * ``status=ACTIVE``: clear the node's manual marker and set ACTIVE.
          Incident edges are **not** restored (the operator restores each one).
        * Same status: idempotent, no writes, ``edges_invalidated == 0``.
        """
        self._require_schema()
        if not isinstance(node_id, str) or not node_id.strip():
            raise ValidationError("node_id must be a non-empty string")
        node_id = node_id.strip()
        new_name: Optional[str] = None
        if display_name is not None:
            # The frozen normaliser raises ValidationError (422) for an empty,
            # non-string or over-long name. Reusing it keeps the admin edit and
            # the ingest path on exactly one name rule.
            new_name = canonicalize_entity_name(display_name)
        if status is not None and status not in ("ACTIVE", "INVALID"):
            raise ValidationError("status must be ACTIVE or INVALID")
        now = utc_now_iso()

        with self.manager.session() as session:
            repo = JkgRepository(session)
            node = repo.get_node(node_id)
            if node is None:
                raise JkgNodeNotFoundError(detail={"node_id": node_id})

            if new_name is not None and new_name != node.name:
                metadata = deserialize_metadata(node.metadata_json) or {}
                metadata["admin_edit"] = {
                    "at": now,
                    "previous_name": node.name,
                    "new_name": new_name,
                    "source": MANUAL_SOURCE,
                }
                node.metadata_json = serialize_metadata(metadata)
                node.name = new_name
                node.updated_at = now

            edges_invalidated = 0
            if status is not None and status != node.status:
                if status == "INVALID":
                    node.metadata_json = _set_manual_invalidation(
                        node.metadata_json,
                        active=True,
                        reason=MANUAL_REASON_ADMIN,
                        now=now,
                    )
                    node.status = "INVALID"
                    node.updated_at = now
                    edges_invalidated = self._cascade_invalidate_node_edges(
                        repo, node_id, now
                    )
                else:
                    node.metadata_json = _set_manual_invalidation(
                        node.metadata_json,
                        active=False,
                        reason=MANUAL_REASON_ADMIN,
                        now=now,
                    )
                    node.status = "ACTIVE"
                    node.updated_at = now

            payload = node_payload(
                node,
                source_memory_status=self._memory_status(node.source_memory_id),
            )
            payload["edges_invalidated"] = edges_invalidated
            return payload

    def _cascade_invalidate_node_edges(
        self, repo: JkgRepository, node_id: str, now: str
    ) -> int:
        """Invalidate every ACTIVE edge incident to ``node_id`` in this session.

        Paged so a hub node cannot turn one admin call into an unbounded fetch.
        Editing ``edge.status`` does not affect the ``recorded_at, edge_id``
        ordering the pages rely on.
        """
        page_size = 200
        offset = 0
        invalidated = 0
        while True:
            edges, _total = repo.list_edges(
                node_id=node_id,
                direction="both",
                limit=page_size,
                offset=offset,
            )
            for edge in edges:
                if edge.status != "ACTIVE":
                    continue
                edge.status = "INVALID"
                edge.updated_at = now
                edge.metadata_json = _set_manual_invalidation(
                    edge.metadata_json,
                    active=True,
                    reason=MANUAL_REASON_CASCADE,
                    now=now,
                )
                invalidated += 1
            if len(edges) < page_size:
                break
            offset += len(edges)
        return invalidated

    def patch_edge(self, edge_id: str, *, status: str) -> Dict[str, Any]:
        """Hide or restore one edge (JKG-WEB-ADMIN-01).

        ``INVALID`` writes an ``ADMIN_MANUAL`` manual marker; ``ACTIVE`` clears
        it. Endpoint node state is deliberately not consulted: restoring an edge
        whose node is still INVALID is allowed and the read path will keep
        reporting it as such. Same status is an idempotent no-write response.
        """
        self._require_schema()
        if not isinstance(edge_id, str) or not edge_id.strip():
            raise ValidationError("edge_id must be a non-empty string")
        edge_id = edge_id.strip()
        if status not in ("ACTIVE", "INVALID"):
            raise ValidationError("status must be ACTIVE or INVALID")
        now = utc_now_iso()

        with self.manager.session() as session:
            repo = JkgRepository(session)
            edge = repo.get_edge(edge_id)
            if edge is None:
                raise JkgEdgeNotFoundError(detail={"edge_id": edge_id})
            if edge.status != status:
                edge.metadata_json = _set_manual_invalidation(
                    edge.metadata_json,
                    active=status == "INVALID",
                    reason=MANUAL_REASON_ADMIN,
                    now=now,
                )
                edge.status = status
                edge.updated_at = now
            sources = repo.list_sources(edge.edge_id)
            statuses = self._memory_statuses(
                source.memory_id for source in sources
            )
            return edge_payload(
                edge, sources, statuses, include_sources=True
            )

    # --------------------------------------------------------------- lifecycle
    def sync_memory(self, memory_id: str) -> Dict[str, Any]:
        """Reconcile edge sources when a JME memory changes lifecycle state.

        Called by JKG-owned consumers (a future scheduled/event worker), never
        by JME itself. ``DELETED`` / ``MERGED`` / missing memories invalidate
        their source rows; a later valid status clears only automatic
        invalidation. Edges with zero valid sources become ``INVALID``.
        """
        self._require_schema()
        if not isinstance(memory_id, str) or not memory_id.strip():
            raise ValidationError("memory_id must be a non-empty string")
        memory_id = memory_id.strip()
        status = self._memory_status(memory_id)
        now = utc_now_iso()

        with self.manager.session() as session:
            repo = JkgRepository(session)
            sources = repo.list_sources_for_memory(memory_id)
            affected_edges = sorted({source.edge_id for source in sources})
            invalidated = 0
            reactivated = 0
            for source in sources:
                if status in VALID_SOURCE_STATUSES:
                    if source.invalidated_at is not None and _is_auto_reason(
                        source.invalidation_reason
                    ):
                        source.invalidated_at = None
                        source.invalidation_reason = None
                        reactivated += 1
                elif source.invalidated_at is None:
                    source.invalidated_at = now
                    source.invalidation_reason = _auto_reason_for_status(status)
                    invalidated += 1

            edges_invalidated: List[str] = []
            edges_reactivated: List[str] = []
            for edge_id in affected_edges:
                edge = repo.get_edge(edge_id)
                if edge is None:
                    continue
                edge_sources = repo.list_sources(edge_id)
                statuses = self._memory_statuses(
                    source.memory_id for source in edge_sources
                )
                valid_count = sum(
                    1
                    for source in edge_sources
                    if source.invalidated_at is None
                    and statuses.get(source.memory_id) in VALID_SOURCE_STATUSES
                )
                new_status = "ACTIVE" if valid_count > 0 else "INVALID"
                if _manual_invalidation_active(edge.metadata_json):
                    # JKG-WEB-ADMIN-01: a manual hide outlives lifecycle re-sync.
                    # Source rows above are still updated; only the edge status
                    # the operator set is left alone.
                    continue
                if _edge_endpoint_manually_hidden(repo, edge):
                    # A legacy non-manual INVALID edge can reach this branch with
                    # valid sources and no manual marker (e.g. it was stale when
                    # its endpoint was hidden, so the node cascade skipped it).
                    # Recomputing ACTIVE here would bypass the endpoint's
                    # persistent hide; pin it INVALID and write the cascade
                    # marker so later passes respect it too.
                    if _force_manual_cascade_invalidation(edge, now):
                        edges_invalidated.append(edge_id)
                    continue
                if edge.status != new_status:
                    previous = edge.status
                    edge.status = new_status
                    edge.updated_at = now
                    if new_status == "INVALID":
                        edges_invalidated.append(edge_id)
                    elif previous == "INVALID":
                        edges_reactivated.append(edge_id)

            return {
                "memory_id": memory_id,
                "memory_status": status,
                "sources_invalidated": invalidated,
                "sources_reactivated": reactivated,
                "edges_invalidated": edges_invalidated,
                "edges_reactivated": edges_reactivated,
                "affected_edges": affected_edges,
            }

    def reconcile(self, *, limit: int = 1000) -> Dict[str, Any]:
        """Reconcile every distinct source memory, bounded by ``limit``.

        This is a maintenance entry point for a future JKG worker and for the
        migration verification checklist; it is not called from startup.
        """
        self._require_schema()
        if limit < 1 or limit > 5000:
            raise ValidationError("limit must be between 1 and 5000")
        with self.manager.session() as session:
            memory_ids = JkgRepository(session).distinct_source_memory_ids(limit)
        totals = {
            "memories_checked": len(memory_ids),
            "sources_invalidated": 0,
            "sources_reactivated": 0,
            "edges_invalidated": [],
            "edges_reactivated": [],
        }
        for memory_id in memory_ids:
            result = self.sync_memory(memory_id)
            totals["sources_invalidated"] += result["sources_invalidated"]
            totals["sources_reactivated"] += result["sources_reactivated"]
            totals["edges_invalidated"].extend(result["edges_invalidated"])
            totals["edges_reactivated"].extend(result["edges_reactivated"])
        return totals

    # ------------------------------------------------------- stale-node repair
    def reactivate_node(self, node_id: str) -> bool:
        """Bring a soft-invalidated node back to ``ACTIVE``.

        Called by the ingestor when a memory re-derives a node that the stale
        reconcile marked ``INVALID`` (new rules, or a new memory). A node that is
        already ACTIVE is left byte-identical, so the ordinary ingest path pays
        one indexed UPDATE at most. Returns whether anything changed.
        """
        self._require_schema()
        if not isinstance(node_id, str) or not node_id.strip():
            raise ValidationError("node_id must be a non-empty string")
        now = utc_now_iso()
        with self.manager.session() as session:
            node = JkgRepository(session).get_node(node_id.strip())
            if node is None or node.status == "ACTIVE":
                return False
            # JKG-WEB-ADMIN-01: a manually hidden node is restored only by the
            # admin endpoint, never by the ingest path.
            if _manual_invalidation_active(node.metadata_json):
                return False
            node.status = "ACTIVE"
            node.updated_at = now
            node.metadata_json = _mark_node_reactivated(node.metadata_json, now)
            return True

    def reconcile_stale_nodes(
        self,
        *,
        limit: int = 200,
        offset: int = 0,
        dry_run: bool = True,
        extractor: Optional[Callable[..., Any]] = None,
    ) -> Dict[str, Any]:
        """Soft-invalidate ACTIVE nodes the current rules no longer produce.

        Rule evolution leaves derivations behind: a node extracted by
        ``jkg-rules/1`` can be unfindable by ``jkg-rules/2`` even though the
        source memory is unchanged. This pass re-extracts every source memory
        that could support the node (its establishing ``source_memory_id`` plus
        the source memories of every edge touching it) with the CURRENT rules:

        * if any still-evaluable source memory produces the node, it stays ACTIVE;
        * if none does, the node becomes ``INVALID`` and every edge touching it
          is invalidated in the same pass (a relation cannot outlive its
          endpoint);
        * if no source memory can be evaluated at all (forgotten, missing,
          non-live), the node is left alone and counted under ``skipped`` — an
          unevaluable node is not evidence of a stale one.

        Nothing is deleted: ``INVALID`` is reversible, and an upsert / ingest
        that produces the node again flips it back to ``ACTIVE``
        (``reactivate_node``).

        ``dry_run`` (the default) performs every read and extraction and then
        writes nothing; the report says exactly what a real run would change.

        STAGE2-P1-CLOSURE-01 (P1-01): ``offset`` pages the ACTIVE node window.
        Without it the pass always re-scanned the first page, so once that page
        was entirely healthy (``still_produced``) every later call re-read the
        same nodes and a stale node beyond the window was never reachable. The
        report echoes ``offset`` and hands back ``next_offset`` while more
        ACTIVE nodes remain, so a caller can drain the whole table.
        """
        self._require_schema()
        if not isinstance(limit, int) or isinstance(limit, bool):
            raise ValidationError("limit must be an integer")
        if limit < 1 or limit > _MAX_STALE_LIMIT:
            raise ValidationError(
                f"limit must be between 1 and {_MAX_STALE_LIMIT}"
            )
        if not isinstance(offset, int) or isinstance(offset, bool):
            raise ValidationError("offset must be an integer")
        if offset < 0:
            raise ValidationError("offset must be >= 0")
        extract = extractor or extract_candidates

        with self.manager.session() as session:
            repo = JkgRepository(session)
            nodes, total = repo.list_nodes(
                status="ACTIVE", limit=limit, offset=offset
            )
            candidates_by_node: Dict[str, List[str]] = {}
            edges_by_node: Dict[str, List[str]] = {}
            #: P2-01: nodes whose edge page was truncated cannot be judged.
            edges_truncated_nodes: set = set()
            for node in nodes:
                memory_ids = [node.source_memory_id]
                edge_ids: List[str] = []
                edges, edge_total = repo.list_edges(
                    node_id=node.node_id,
                    limit=_MAX_STALE_EDGES_PER_NODE,
                    offset=0,
                )
                # STAGE2-P1-CLOSURE-01 (P2-01): the edge total used to be
                # discarded. A node with more edges than one page may still be
                # produced by a source memory beyond the cut, so judging it on
                # a partial edge set risks a false-positive invalidation. Skip
                # it conservatively and count it instead.
                if int(edge_total) > len(edges):
                    edges_truncated_nodes.add(node.node_id)
                for edge in edges:
                    edge_ids.append(edge.edge_id)
                    memory_ids.extend(
                        source.memory_id for source in repo.list_sources(edge.edge_id)
                    )
                candidates_by_node[node.node_id] = list(dict.fromkeys(memory_ids))
                edges_by_node[node.node_id] = edge_ids
            snapshot = [
                (
                    node.node_id,
                    node.entity_type,
                    node.normalized_key,
                    deserialize_metadata(node.metadata_json) or {},
                )
                for node in nodes
            ]

        produced_cache: Dict[str, Optional[set]] = {}
        invalidated: List[Dict[str, Any]] = []
        skipped: Dict[str, int] = {
            "no_evaluable_source": 0,
            "still_produced": 0,
            "extraction_failed": 0,
            "edges_truncated": 0,
        }
        for node_id, entity_type, normalized_key, metadata in snapshot:
            if node_id in edges_truncated_nodes:
                skipped["edges_truncated"] += 1
                continue
            jkg_meta = metadata.get("jkg") if isinstance(metadata, dict) else None
            stored_keys = {(entity_type, normalized_key)}
            if isinstance(jkg_meta, dict) and jkg_meta.get("match_key"):
                stored_keys.add((entity_type, str(jkg_meta["match_key"])))
            evaluable = 0
            still_produced = False
            for memory_id in candidates_by_node.get(node_id, ()):
                if memory_id not in produced_cache:
                    try:
                        produced_cache[memory_id] = self._produced_node_keys(
                            memory_id, extract
                        )
                    except Exception:  # noqa: BLE001 - one bad memory is isolated
                        produced_cache[memory_id] = None
                        skipped["extraction_failed"] += 1
                keys = produced_cache[memory_id]
                if keys is None:
                    continue
                evaluable += 1
                if stored_keys & keys:
                    still_produced = True
                    break
            if evaluable == 0:
                skipped["no_evaluable_source"] += 1
                continue
            if still_produced:
                skipped["still_produced"] += 1
                continue
            invalidated.append(
                {
                    "node_id": node_id,
                    "edge_ids": sorted(set(edges_by_node.get(node_id, ()))),
                }
            )

        scanned = len(snapshot)
        has_more = int(total) > int(offset) + scanned
        result: Dict[str, Any] = {
            "state": "ready",
            "rule_version": RULE_VERSION,
            "dry_run": bool(dry_run),
            "wrote": False,
            "scanned_nodes": scanned,
            "scanned_total": int(total),
            "offset": int(offset),
            "next_offset": (int(offset) + scanned) if has_more else None,
            "truncated": has_more,
            "nodes_invalidated": [item["node_id"] for item in invalidated],
            # A cascade between two stale nodes lists the same edge once per
            # endpoint. Report the real number of invalidated edges: keep the
            # first-seen order, drop repeats.
            "edges_invalidated": list(
                dict.fromkeys(
                    edge_id
                    for item in invalidated
                    for edge_id in item["edge_ids"]
                )
            ),
            "skipped": skipped,
        }
        if dry_run or not invalidated:
            return result

        now = utc_now_iso()
        with self.manager.session() as session:
            repo = JkgRepository(session)
            for item in invalidated:
                node = repo.get_node(item["node_id"])
                if node is None or node.status != "ACTIVE":
                    # Already gone or changed by a concurrent writer: leave it.
                    continue
                marker = {
                    "reason": STALE_NODE_REASON,
                    "rule_version": RULE_VERSION,
                    "invalidated_at": now,
                }
                metadata = deserialize_metadata(node.metadata_json) or {}
                metadata["stale_invalidation"] = marker
                node.metadata_json = serialize_metadata(metadata)
                node.status = "INVALID"
                node.updated_at = now
                for edge_id in item["edge_ids"]:
                    edge = repo.get_edge(edge_id)
                    if edge is None or edge.status != "ACTIVE":
                        continue
                    edge.status = "INVALID"
                    edge.updated_at = now
                    edge_meta = deserialize_metadata(edge.metadata_json) or {}
                    edge_meta["stale_invalidation"] = dict(marker)
                    edge.metadata_json = serialize_metadata(edge_meta)
        result["wrote"] = True
        return result

    def _produced_node_keys(
        self, memory_id: str, extract: Callable[..., Any]
    ) -> Optional[set]:
        """Node keys one memory produces under the current rules.

        ``None`` means the memory cannot be evaluated (missing, forgotten, not a
        live source, or ineligible): that is *not* evidence the node is stale.
        Both the normalized key and the match key are recorded, mirroring the
        ingestor's two-step existing-node lookup.
        """
        row = self.projection.read_memory(memory_id)
        if row is None:
            return None
        status = str(row.get("status") or "")
        if status not in VALID_SOURCE_STATUSES:
            return None
        result = extract(
            str(row.get("content") or ""),
            memory_id=memory_id,
            metadata=deserialize_metadata(row.get("metadata_json")),
            memory_status=status,
            exact_tokens=(),
        )
        if not getattr(result, "eligible", False):
            return None
        keys = set()
        for candidate in getattr(result, "nodes", ()) or ():
            keys.add((candidate.entity_type, candidate.normalized_key))
            keys.add(
                (
                    candidate.entity_type,
                    entity_match_key(candidate.entity_type, candidate.name),
                )
            )
        return keys


__all__ = ["JkgService"]
