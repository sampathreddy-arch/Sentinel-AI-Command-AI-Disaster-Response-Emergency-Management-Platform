"""Shared pytest configuration.

Force the deterministic local reasoning engine during tests so the suite is
fast, reproducible, never calls an external LLM provider (or consumes quota)
and always exercises the offline fallback path. Production behaviour with a
configured key is covered by the live API smoke checks instead.
"""
from __future__ import annotations

import os

os.environ["LLM_ENABLED"] = "false"
os.environ["MONGODB_URI"] = ""
