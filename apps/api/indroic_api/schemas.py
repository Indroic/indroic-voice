"""Contratos Pydantic expuestos en OpenAPI (origen del SDK con HeyAPI)."""

from __future__ import annotations

from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, RootModel


def to_camel(value: str) -> str:
    head, *tail = value.split("_")
    return head + "".join(part.capitalize() for part in tail)


class VoiceChatRequest(BaseModel):
    """Consulta textual del asistente de voz."""

    model_config = ConfigDict(
        populate_by_name=True,
        alias_generator=to_camel,
        extra="forbid",
    )

    session_id: str = Field(min_length=1, max_length=128)
    text: str = Field(min_length=1, max_length=8000)
    device: Literal["android", "linux"]
    timestamp: str = Field(min_length=1)


class VoiceTokenEvent(BaseModel):
    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)

    type: Literal["token"] = "token"
    content: str


class VoiceStatusEvent(BaseModel):
    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)

    type: Literal["status"] = "status"
    message: str


class VoiceDoneEvent(BaseModel):
    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)

    type: Literal["done"] = "done"
    full_text: str


class VoiceErrorEvent(BaseModel):
    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)

    type: Literal["error"] = "error"
    message: str


VoiceStreamEventUnion = Annotated[
    Union[VoiceTokenEvent, VoiceStatusEvent, VoiceDoneEvent, VoiceErrorEvent],
    Field(discriminator="type"),
]


class VoiceStreamEvent(RootModel[VoiceStreamEventUnion]):
    """Unión discriminada por ``type`` de cada evento SSE de ``/v1/voice/chat``."""


class OpenApiInfo(BaseModel):
    """Respuesta auxiliar para documentar el stream en clientes generados."""

    model_config = ConfigDict(populate_by_name=True)

    events: list[VoiceStreamEvent]
