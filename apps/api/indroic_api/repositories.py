"""Repositorios de la aplicación.

Darwin gestiona su propio almacenamiento; este módulo existe porque HexCore exige una
lista explícita de rutas de descubrimiento (``repository_discovery_paths``) y falla al
construir el Unit of Work si el conjunto está vacío.
"""

from __future__ import annotations
