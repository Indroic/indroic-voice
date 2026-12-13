"""Configuración del servicio.

Este módulo es el candidato de configuración de HexCore
(``LazyConfig.set_config_modules(["indroic_api.config"])``). La clave de firma de Darwin
nunca vive aquí: se lee de ``HEXCORE_DARWIN_SECRET_KEY`` al construir ``IdentityConfig``.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv
from hexcore.config import ServerConfig
from hexcore.darwin import IdentityConfig

APP_DIR = Path(__file__).resolve().parent.parent

load_dotenv(APP_DIR / ".env")


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def _bool_env(name: str, default: bool = False) -> bool:
    raw = _env(name)
    if not raw:
        return default
    return raw.lower() in {"1", "true", "yes", "on", "si", "sí"}


def _csv_env(name: str) -> list[str]:
    raw = _env(name)
    return [item.strip() for item in raw.split(",") if item.strip()]


def _int_env(name: str, default: int) -> int:
    raw = _env(name)
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


DEBUG = _bool_env("DEBUG", default=False)
PORT = _int_env("PORT", 8787)
SQL_DSN = _env("DATABASE_URL_SYNC", "sqlite:///./data/indroic_voice.db")
ASYNC_SQL_DSN = _env(
    "DATABASE_URL_ASYNC", "sqlite+aiosqlite:///./data/indroic_voice.db"
)

CORS_ORIGINS = _csv_env("CORS_ORIGINS") or ["http://localhost:8081"]
# "*" con credenciales es inválido por especificación (y por HexCore). Si alguien pide
# explícitamente el comodín, se desactivan las credenciales en lugar de arrancar inseguro.
CORS_ALLOW_CREDENTIALS = "*" not in CORS_ORIGINS

config = ServerConfig(
    base_dir=APP_DIR,
    app_title="Indroic Voice API",
    app_version="0.3.0",
    debug=DEBUG,
    host=_env("HOST", "127.0.0.1"),
    port=PORT,
    sql_database_url=SQL_DSN,
    async_sql_database_url=ASYNC_SQL_DSN,
    allow_origins=CORS_ORIGINS,
    allow_credentials=CORS_ALLOW_CREDENTIALS,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["authorization", "content-type", "x-csrf-token", "x-darwin-transport"],
    repository_discovery_paths={"indroic_api.repositories"},
)


@dataclass(frozen=True, slots=True)
class RuntimeSettings:
    """Ajustes que no forman parte del contrato de ``ServerConfig``."""

    trusted_origins: tuple[str, ...]
    allow_public_sign_up: bool
    voice_rate_limit: int
    voice_rate_window: int
    hermes_mode: str
    hermes_cli_bin: str
    hermes_cli_args: tuple[str, ...]
    hermes_workspace_dir: str
    hermes_upstream_url: str
    hermes_upstream_token: str
    hermes_timeout_ms: int


def get_settings() -> RuntimeSettings:
    mode = _env("HERMES_UPSTREAM_MODE", "mock").lower()
    if mode not in {"http", "command", "mock"}:
        mode = "mock"

    trusted = tuple(_csv_env("DARWIN_TRUSTED_ORIGINS") or CORS_ORIGINS)
    if "*" in trusted:
        # Darwin rechaza "*" para CSRF; se filtra en lugar de arrancar inseguro.
        trusted = tuple(origin for origin in trusted if origin != "*")

    return RuntimeSettings(
        trusted_origins=trusted,
        allow_public_sign_up=_bool_env("DARWIN_ALLOW_PUBLIC_SIGN_UP", default=False),
        voice_rate_limit=_int_env("VOICE_RATE_LIMIT", 30),
        voice_rate_window=_int_env("VOICE_RATE_WINDOW_SECONDS", 60),
        hermes_mode=mode,
        hermes_cli_bin=_env("HERMES_CLI_BIN", "hermes"),
        hermes_cli_args=tuple(
            part.strip()
            for part in _env(
                "HERMES_CLI_ARGS", "chat,-Q,--oneshot,--format,text,--query-file,-"
            ).split(",")
            if part.strip()
        ),
        hermes_workspace_dir=_env("HERMES_WORKSPACE_DIR"),
        hermes_upstream_url=_env("HERMES_UPSTREAM_URL"),
        hermes_upstream_token=_env("HERMES_UPSTREAM_TOKEN"),
        hermes_timeout_ms=_int_env("HERMES_TIMEOUT_MS", 120_000),
    )


def build_identity_config() -> IdentityConfig:
    """Construye Darwin leyendo ``HEXCORE_DARWIN_SECRET_KEY`` del entorno.

    No hay default en código: en producción la ausencia de la clave hace fallar el
    arranque, que es justamente el comportamiento seguro.
    """

    trusted = get_settings().trusted_origins
    return IdentityConfig(
        trusted_origins=trusted,
        require_verified_email=True,
        sign_in_identifiers=("email",),
    )
