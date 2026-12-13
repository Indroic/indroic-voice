"""Fixtures de pytest para la API (anyio + Darwin testing)."""

from __future__ import annotations

import os
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault(
    "HEXCORE_DARWIN_SECRET_KEY", "indroic-voice-test-secret-key-0123456789"
)
os.environ.setdefault("DEBUG", "true")
os.environ.setdefault("HERMES_UPSTREAM_MODE", "mock")

pytest_plugins = [
    "hexcore.testing.fixtures",
    "hexcore.darwin.testing.fixtures",
]


@pytest.fixture(autouse=True)
def _isolated_hexcore_state():
    from hexcore.config import LazyConfig
    from hexcore.darwin import reset_identity

    reset_identity()
    LazyConfig.clear_cache()
    yield
    reset_identity()
    LazyConfig.clear_cache()


@pytest.fixture
def make_app(identity_container):
    from indroic_api.app import create_application
    from indroic_api.config import get_settings

    def factory(*, voice_rate_limit: int | None = None):
        settings = get_settings()
        if voice_rate_limit is not None:
            settings = replace(settings, voice_rate_limit=voice_rate_limit)
        return create_application(
            configure=False,
            lifespan=None,
            settings=settings,
        )

    return factory


@pytest.fixture
def app(make_app):
    return make_app()


@pytest.fixture
def client(app):
    # El `with` ejecuta el lifespan si lo hubiera. La app de tests usa fakes de Darwin.
    with TestClient(app) as test_client:
        yield test_client
