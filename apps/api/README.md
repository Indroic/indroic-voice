# Indroic Voice API (`apps/api`)

API **HTTP + Server-Sent Events (SSE)** en **Python 3.15** construida con **HexCore + Darwin**. Expone identidad (sign-in, sesiones, refresh) y el chat de voz autenticado hacia Hermes.

## Endpoints

- `GET /health` y `GET /health/ready`: liveness/readiness (públicos).
- `POST /auth/sign-in`, `POST /auth/refresh`, `POST /auth/sign-out`, `GET /auth/me`: identidad Darwin (Bearer o cookie).
- `POST /v1/voice/chat`: recibe `{ sessionId, text, device, timestamp }` y emite SSE `token`, `status`, `done`, `error`. Requiere Bearer emitido por Darwin.

El contrato `openapi.json` se exporta sin levantar el servidor ni tocar la base de datos:

```bash
pnpm export:openapi
pnpm generate:sdk   # regenera packages/api-sdk con HeyAPI
```

## Uso local

```bash
cp .env.example .env
# Opcional: uv run hexcore identity generate-secret  -> HEXCORE_DARWIN_SECRET_KEY
# Ajusta HERMES_UPSTREAM_MODE (mock | http | command) y la base SQLite/Postgres.
pnpm dev:api        # desde la raíz del monorepo
pnpm test:api
```

`DEBUG=true` (valor del `.env.example`) usa clave efímera y cache en memoria para desarrollo. En producción usa `DEBUG=false`, una `HEXCORE_DARWIN_SECRET_KEY` persistente (≥32 caracteres) y un key store/cache compartido: Darwin rechaza el arranque productivo con almacenamiento efímero.

El registro público (`POST /auth/sign-up`) está desactivado por defecto (`DARWIN_ALLOW_PUBLIC_SIGN_UP=false`) para evitar enumeración de correos. Crea usuarios con el flujo administrativo/CLI de HexCore o activa el flag temporalmente.
