"""Exporta ``openapi.json`` sin levantar el servidor ni necesitar base de datos.

Uso::

    uv run python -m indroic_api.export_openapi
    uv run python -m indroic_api.export_openapi ruta/openapi.json

Si no existe ``HEXCORE_DARWIN_SECRET_KEY`` se genera una efímera: construir la app no
toca la base de datos ni valida sesiones, así que el contrato puede exportarse en CI.
"""

from __future__ import annotations

import argparse
import json
import os
import secrets
import sys
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent.parent


def export_openapi(output: Path) -> Path:
    os.environ.setdefault("HEXCORE_DARWIN_SECRET_KEY", secrets.token_urlsafe(48))
    os.environ.setdefault("DEBUG", "false")

    if str(APP_DIR) not in sys.path:
        sys.path.insert(0, str(APP_DIR))

    from .app import create_application

    app = create_application()
    schema = app.openapi()
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(
        json.dumps(schema, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return output


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Exporta el esquema OpenAPI.")
    parser.add_argument(
        "output",
        nargs="?",
        default=str(APP_DIR / "openapi.json"),
        help="Ruta del archivo de salida (por defecto apps/api/openapi.json)",
    )
    args = parser.parse_args(argv)
    written = export_openapi(Path(args.output))
    print(written)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
