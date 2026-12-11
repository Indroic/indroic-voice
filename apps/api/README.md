# Indroic Voice API Bridge (`apps/api`)

Puente ligero **HTTP + Server-Sent Events (SSE)** sin dependencias externas pesadas (Node.js 22 + `@indroic-voice/shared`) para conectar `apps/mobile` y el futuro `apps/desktop` con tu instancia de Hermes.

## Endpoints

- `GET /health`: Estado básico del servicio (sin autenticación).
- `POST /v1/assistant/test`: Verifica Bearer Token y devuelve latencia y modo upstream.
- `POST /v1/assistant/stream`: Valida el payload con `AssistantTurnRequestSchema` (`transcript` o `audio`) y emite eventos SSE (`session`, `status`, `transcript`, `delta`, `done`, `error`).

## Uso local

```bash
cp .env.example .env
pnpm --filter @indroic-voice/api dev
```
