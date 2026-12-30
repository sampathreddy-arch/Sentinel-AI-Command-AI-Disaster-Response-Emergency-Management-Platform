"""Persistence stores: SQLite (default/local) and MongoDB Atlas (when configured).

Both backends expose the same snapshot interface (``load``, ``save``, ``ping``,
``close``). When ``MONGODB_URI`` is configured, ``MongoStateStore`` stores the
authoritative versioned snapshot in ``state_snapshot`` and mirrors each entity
collection (zones, incidents, resources, shelters, hospitals, edges, alerts,
activity, dispatches) so records can also be queried directly in MongoDB.
"""
from __future__ import annotations

import copy
import json
import logging
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .config import Settings

logger = logging.getLogger(__name__)

SNAPSHOT_DOC_ID = "current"
MIRRORED_COLLECTIONS: tuple[str, ...] = (
    "zones",
    "incidents",
    "resources",
    "shelters",
    "hospitals",
    "edges",
    "alerts",
    "activity",
    "dispatches",
)


class StateStore:
    backend_name = "sqlite"

    def __init__(self, database_path: str):
        self.database_path = database_path
        self._lock = threading.RLock()
        if database_path != ":memory:":
            Path(database_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(database_path, check_same_thread=False)
        with self._lock:
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS state_snapshot (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    payload TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            self._conn.commit()

    def load(self) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT payload FROM state_snapshot WHERE id = 1").fetchone()
        if not row:
            return None
        try:
            return json.loads(row[0])
        except json.JSONDecodeError:
            return None

    def save(self, state: dict[str, Any]) -> None:
        payload = json.dumps(state, ensure_ascii=False, separators=(",", ":"))
        now = datetime.now(timezone.utc).isoformat()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO state_snapshot (id, payload, updated_at) VALUES (1, ?, ?)
                ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
                """,
                (payload, now),
            )
            self._conn.commit()

    def ping(self) -> bool:
        try:
            with self._lock:
                self._conn.execute("SELECT 1").fetchone()
            return True
        except Exception:  # noqa: BLE001
            return False

    def close(self) -> None:
        with self._lock:
            self._conn.close()


class MongoStateStore:
    backend_name = "mongodb"

    def __init__(
        self,
        uri: str,
        database_name: str = "sentinel_ai",
        collection_name: str = "state_snapshot",
        *,
        client: Any | None = None,
    ):
        self.database_name = database_name
        self.collection_name = collection_name
        self._lock = threading.RLock()
        if client is None:
            from pymongo import MongoClient

            self._client = MongoClient(
                uri,
                serverSelectionTimeoutMS=5000,
                connectTimeoutMS=5000,
                socketTimeoutMS=15000,
            )
        else:
            self._client = client
        self._db = self._client[database_name]
        self._snapshots = self._db[collection_name]

    def load(self) -> dict[str, Any] | None:
        with self._lock:
            doc = self._snapshots.find_one({"_id": SNAPSHOT_DOC_ID})
        if not doc:
            return None
        state = doc.get("state")
        if isinstance(state, dict):
            return copy.deepcopy(state)
        payload = doc.get("payload")
        if isinstance(payload, str):
            try:
                return json.loads(payload)
            except json.JSONDecodeError:
                return None
        return None

    def save(self, state: dict[str, Any]) -> None:
        now = datetime.now(timezone.utc).isoformat()
        snapshot = json.loads(json.dumps(state, ensure_ascii=False))
        with self._lock:
            self._snapshots.replace_one(
                {"_id": SNAPSHOT_DOC_ID},
                {
                    "_id": SNAPSHOT_DOC_ID,
                    "version": snapshot.get("version"),
                    "updated_at": now,
                    "state": snapshot,
                },
                upsert=True,
            )
            self._sync_collections(snapshot, now)

    def _sync_collections(self, state: dict[str, Any], updated_at: str) -> None:
        from pymongo import ReplaceOne

        for name in MIRRORED_COLLECTIONS:
            items = state.get(name)
            if not isinstance(items, list):
                continue
            coll = self._db[name]
            ops = []
            ids = []
            for item in items:
                if not isinstance(item, dict) or "id" not in item:
                    continue
                doc_id = item["id"]
                ids.append(doc_id)
                doc = {**item, "_id": doc_id, "_synced_at": updated_at}
                ops.append(ReplaceOne({"_id": doc_id}, doc, upsert=True))
            if ops:
                coll.bulk_write(ops, ordered=False)
                coll.delete_many({"_id": {"$nin": ids}})
            else:
                coll.delete_many({})

    def ping(self) -> bool:
        try:
            self._client.admin.command("ping")
            return True
        except Exception:  # noqa: BLE001
            return False

    def close(self) -> None:
        with self._lock:
            self._client.close()


def create_state_store(settings: Settings) -> StateStore | MongoStateStore:
    if settings.mongodb_configured and settings.mongodb_uri:
        logger.info("Using MongoDB state store (db=%s, collection=%s)", settings.mongodb_db, settings.mongodb_collection)
        return MongoStateStore(
            uri=settings.mongodb_uri.strip(),
            database_name=settings.mongodb_db.strip() or "sentinel_ai",
            collection_name=settings.mongodb_collection.strip() or "state_snapshot",
        )
    return StateStore(settings.database_path)
