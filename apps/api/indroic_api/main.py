"""Punto de entrada ASGI (``uv run uvicorn indroic_api.main:app``)."""

from __future__ import annotations

from .app import create_application

app = create_application()
