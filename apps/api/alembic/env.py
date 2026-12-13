"""Alembic para Indroic Voice (HexCore + Darwin).

Las tres llamadas son obligatorias: sin ellas ``--autogenerate`` puede emitir un
``op.drop_table`` contra tablas que existen en la base (incluida toda la credencial
de Darwin) en una migración que se genera limpiamente.
"""

from __future__ import annotations

import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

from hexcore.config import LazyConfig
from hexcore.sql import Base, ensure_framework_models_loaded, import_all_models

import indroic_api.models as models

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

LazyConfig.set_config_modules(["indroic_api.config"])
server_config = LazyConfig.get_config()

# ── Las tres llamadas obligatorias ──────────────────────────────────────────────
# 1. Tablas propias del framework (cron, event store, etc.).
ensure_framework_models_loaded()

# 2. Tablas de Darwin y sus plugins. No usamos plugins adicionales.
from hexcore.darwin import ensure_identity_schema_loaded  # noqa: E402

DARWIN_PLUGINS: list[str] = []
ensure_identity_schema_loaded(plugins=DARWIN_PLUGINS)

# 3. Modelos propios, recursivamente.
import_all_models(models)

target_metadata = Base.metadata

config.set_main_option("sqlalchemy.url", server_config.sql_database_url)


def run_migrations_offline() -> None:
    context.configure(
        url=config.get_main_option("sqlalchemy.url"),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    section = config.get_section(config.config_ini_section, {})
    section["sqlalchemy.url"] = server_config.async_sql_database_url
    connectable = async_engine_from_config(
        section,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
