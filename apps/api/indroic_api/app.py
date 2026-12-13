"""Fábrica de la aplicación FastAPI con HexCore y Darwin."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import hexcore.fastapi as hx
from fastapi import FastAPI
from hexcore.config import LazyConfig
from hexcore.darwin import (
    IdentityConfig,
    build_identity_router,
    configure_identity,
    identity_startup_steps,
)

from .config import RuntimeSettings, build_identity_config, get_settings
from .routes.voice import build_voice_router


def create_application(
    *,
    identity_config: IdentityConfig | None = None,
    lifespan=None,
    settings: RuntimeSettings | None = None,
    configure: bool = True,
) -> FastAPI:
    """Construye la app.

    ``configure=False`` permite a los tests inyectar un contenedor Darwin de prueba y
    un lifespan propio sin que esta función vuelva a configurar identidad real.
    """

    LazyConfig.set_config_modules(["indroic_api.config"])
    LazyConfig.clear_cache()
    server_config = LazyConfig.get_config()
    runtime = settings or get_settings()

    if configure:
        identity_config = identity_config or build_identity_config()
        configure_identity(identity_config)
        if lifespan is None:
            lifespan = hx.build_lifespan(
                hx.SqlEngineStep(),
                *identity_startup_steps(identity_config),
            )

    routers = [
        build_identity_router(include_sign_up=runtime.allow_public_sign_up),
        build_voice_router(runtime),
    ]

    app = hx.create_app(
        lifespan=lifespan,
        features=hx.AppFeatures(auth_context=True, csrf=True),
        routers=routers,
        title=server_config.app_title,
        version=server_config.app_version,
    )
    _normalize_voice_stream_openapi(app)
    return app


def _normalize_voice_stream_openapi(app: FastAPI) -> None:
    """Declara el stream como ``text/event-stream`` puro para que HeyAPI genere SSE.

    FastAPI añade ``application/json`` cuando una respuesta documenta un ``model``.
    El esquema se conserva en ``components`` y se expone únicamente en
    ``text/event-stream``.
    """

    original_openapi = app.openapi

    def custom_openapi() -> dict:
        if app.openapi_schema is not None:
            return app.openapi_schema
        schema = original_openapi()
        try:
            response = schema["paths"]["/v1/voice/chat"]["post"]["responses"]["200"]
            response["content"] = {
                "text/event-stream": {
                    "schema": {"$ref": "#/components/schemas/VoiceStreamEvent"}
                }
            }
        except KeyError:  # pragma: no cover - defensivo
            pass
        app.openapi_schema = schema
        return schema

    app.openapi = custom_openapi  # type: ignore[method-assign]


@asynccontextmanager
async def _empty_lifespan(app: FastAPI) -> AsyncIterator[None]:  # pragma: no cover
    yield
