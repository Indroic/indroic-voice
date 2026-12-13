"""Alias de configuración en la raíz de ``apps/api``.

HexCore busca por defecto un módulo llamado ``config``. La definición real vive en
``indroic_api.config`` para que también sea importable como paquete.
"""

from __future__ import annotations

from indroic_api.config import config

__all__ = ["config"]
