"""Ruta de chat de voz con streaming SSE, autenticada por Darwin."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, Request
from hexcore.darwin import AuthContext, auth_from_request, provide_auth
from hexcore.fastapi import rate_limit, sse_stream

from ..config import RuntimeSettings
from ..hermes import HermesAdapter, HermesBridgeError
from ..schemas import (
    VoiceChatRequest,
    VoiceDoneEvent,
    VoiceErrorEvent,
    VoiceStatusEvent,
    VoiceStreamEvent,
    VoiceStreamEventUnion,
    VoiceTokenEvent,
)

logger = logging.getLogger(__name__)


def _rate_limit_key(request: Request) -> str:
    auth = auth_from_request(request)
    if auth is not None:
        return f"user:{auth.subject_id}"
    return f"ip:{request.client.host if request.client else 'unknown'}"


def build_voice_router(settings: RuntimeSettings) -> APIRouter:
    router = APIRouter(tags=["voice"])
    adapter = HermesAdapter(settings)
    limiter = rate_limit(
        settings.voice_rate_limit,
        settings.voice_rate_window,
        key=_rate_limit_key,
        namespace="indroic:voice:chat",
    )

    @router.post(
        "/v1/voice/chat",
        summary="Chat de voz con streaming SSE",
        description=(
            "Recibe una consulta ya transcrita y emite eventos SSE discriminados por "
            "`type`: `token`, `status`, `done` y `error`. Requiere un Bearer token "
            "emitido por Darwin (`/auth/sign-in`)."
        ),
        response_model=None,
        responses={
            200: {
                "model": VoiceStreamEvent,
                "description": "Flujo `text/event-stream` de `VoiceStreamEvent`.",
                "content": {"text/event-stream": {}},
            }
        },
        dependencies=[Depends(limiter)],
    )
    async def voice_chat(
        body: VoiceChatRequest,
        auth: AuthContext = Depends(provide_auth),
    ):
        logger.info(
            "voice_chat user=%s device=%s session=%s",
            auth.subject_id,
            body.device,
            body.session_id,
        )

        async def event_source() -> AsyncIterator[dict[str, object]]:
            full_text = ""
            try:
                async for event in adapter.stream(
                    session_id=body.session_id,
                    text=body.text,
                    device=body.device,
                    timestamp=body.timestamp,
                ):
                    if isinstance(event, VoiceTokenEvent):
                        full_text += event.content
                    yield _wire(event)
                yield _wire(VoiceDoneEvent(full_text=full_text))
            except HermesBridgeError as exc:
                logger.warning("Hermes bridge error: %s", exc)
                yield _wire(VoiceErrorEvent(message=str(exc)))
            except Exception:  # pragma: no cover - defensa ante fallos inesperados
                logger.exception("Error inesperado en voice_chat")
                yield _wire(
                    VoiceErrorEvent(
                        message="Error inesperado procesando la consulta de voz."
                    )
                )

        return sse_stream(event_source(), heartbeat_seconds=30)

    return router


def _wire(event: VoiceStreamEventUnion) -> dict[str, object]:
    return {"data": event.model_dump(by_alias=True, exclude_none=True)}
