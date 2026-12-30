"""Unit tests for MongoStateStore and store factory (no network required)."""
from __future__ import annotations

import copy
from types import SimpleNamespace

from app.store import MIRRORED_COLLECTIONS, MongoStateStore, SNAPSHOT_DOC_ID, StateStore, create_state_store


class _FakeCollection:
    def __init__(self) -> None:
        self.docs: dict[str, dict] = {}

    def find_one(self, query: dict) -> dict | None:
        doc = self.docs.get(query.get("_id"))
        return copy.deepcopy(doc) if doc is not None else None

    def replace_one(self, query: dict, doc: dict, upsert: bool = False) -> None:
        key = query["_id"]
        if key in self.docs or upsert:
            self.docs[key] = copy.deepcopy(doc)

    def bulk_write(self, ops: list, ordered: bool = False) -> None:
        for op in ops:
            self.replace_one(op._filter, op._doc, upsert=op._upsert)

    def delete_many(self, query: dict) -> None:
        nin = query.get("_id", {}).get("$nin")
        if nin is None:
            self.docs.clear()
            return
        keep = set(nin)
        for key in list(self.docs):
            if key not in keep:
                del self.docs[key]


class _FakeAdmin:
    def command(self, name: str) -> dict:
        return {"ok": 1}


class _FakeClient:
    def __init__(self) -> None:
        self.admin = _FakeAdmin()
        self.dbs: dict[str, dict[str, _FakeCollection]] = {}
        self.closed = False

    def __getitem__(self, db_name: str) -> dict[str, _FakeCollection]:
        if db_name not in self.dbs:
            self.dbs[db_name] = _FakeDB()
        return self.dbs[db_name]

    def close(self) -> None:
        self.closed = True


class _FakeDB(dict):
    def __getitem__(self, name: str) -> _FakeCollection:
        if name not in self:
            super().__setitem__(name, _FakeCollection())
        return super().__getitem__(name)


def test_mongo_state_store_round_trip_and_mirrors_collections():
    client = _FakeClient()
    store = MongoStateStore("mongodb://unused", "sentinel_test", "state_snapshot", client=client)

    assert store.ping() is True
    assert store.load() is None

    state = {
        "version": 1,
        "zones": [{"id": "dharavi", "name": "Dharavi"}],
        "incidents": [{"id": "INC-1", "title": "Flood"}, {"id": "INC-2", "title": "Road block"}],
        "resources": [],
    }
    store.save(state)

    loaded = store.load()
    assert loaded == state
    assert SNAPSHOT_DOC_ID in client["sentinel_test"]["state_snapshot"].docs
    assert set(client["sentinel_test"]["zones"].docs.keys()) == {"dharavi"}
    assert set(client["sentinel_test"]["incidents"].docs.keys()) == {"INC-1", "INC-2"}
    assert client["sentinel_test"]["resources"].docs == {}

    # Deleting an incident removes the stale mirrored document on next save.
    state["incidents"] = [{"id": "INC-2", "title": "Road block"}]
    store.save(state)
    assert set(client["sentinel_test"]["incidents"].docs.keys()) == {"INC-2"}

    store.close()
    assert client.closed is True
    assert "zones" in MIRRORED_COLLECTIONS


def test_create_state_store_uses_sqlite_when_mongodb_unset():
    settings = SimpleNamespace(
        mongodb_configured=False,
        mongodb_uri=None,
        mongodb_db="sentinel_ai",
        mongodb_collection="state_snapshot",
        database_path=":memory:",
    )
    store = create_state_store(settings)
    assert isinstance(store, StateStore)
    assert store.backend_name == "sqlite"
    assert store.ping() is True
    store.close()
