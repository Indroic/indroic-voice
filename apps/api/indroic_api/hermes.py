"""Adaptador configurable hacia la instancia de Hermes.

Se conservan los tres modos del puente Node original:
- ``http``: reenvía la consulta a un endpoint HTTP/SSE/JSON de Hermes.
- ``command``: invoca el binario/CLI local de Hermes.
- ``mock``: stream simulado para desarrollo y tests.
"""

from __future__ import annotations

import asyncio
import json
import logging
import tempfile
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path

import httpx

from .config import RuntimeSettings
from .schemas import VoiceStatusEvent, VoiceStreamEventUnion, VoiceTokenEvent

logger = logging.getLogger(__name__)


class HermesBridgeError(RuntimeError):
    """Error al comunicarse con la instancia de Hermes."""


@dataclass(slots=True)
class HermesAdapter:
    settings: RuntimeSettings

    async def stream(
        self,
        *,
        session_id: str,
        text: str,
        device: str,
        timestamp: str,
    ) -> AsyncIterator[VoiceStreamEventUnion]:
        if self.settings.hermes_mode == "mock":
            async for event in self._stream_mock(text):
                yield event
            return
        if self.settings.hermes_mode == "http":
            async for event in self._stream_http(
                session_id=session_id,
                text=text,
                device=device,
                timestamp=timestamp,
            ):
                yield event
            return
        async for event in self._stream_command(
            session_id=session_id,
            text=text,
            device=device,
        ):
            yield event

    async def _stream_mock(self, text: str) -> AsyncIterator[VoiceStreamEventUnion]:
        yield VoiceStatusEvent(message="Procesando consulta en modo local...")
        response = (
            f'Recibí tu consulta: "{text}". '
            "Conexión SSE con Indroic Voice operativa."
        )
        yield VoiceStatusEvent(message="Generando respuesta...")
        for token in response.split(" "):
            yield VoiceTokenEvent(content=f"{token} ")
            await asyncio.sleep(0.01)

    async def _stream_http(
        self,
        *,
        session_id: str,
        text: str,
        device: str,
        timestamp: str,
    ) -> AsyncIterator[VoiceStreamEventUnion]:
        if not self.settings.hermes_upstream_url:
            raise HermesBridgeError("HERMES_UPSTREAM_URL no está configurado.")

        yield VoiceStatusEvent(message="Conectando con Hermes...")
        headers = {
            "content-type": "application/json",
            "accept": "text/event-stream, application/json, text/plain",
        }
        if self.settings.hermes_upstream_token:
            headers["authorization"] = f"Bearer {self.settings.hermes_upstream_token}"

        payload = {
            "sessionId": session_id,
            "text": text,
            "device": device,
            "timestamp": timestamp,
        }
        timeout = httpx.Timeout(self.settings.hermes_timeout_ms / 1000)

        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                async with client.stream(
                    "POST",
                    self.settings.hermes_upstream_url,
                    json=payload,
                    headers=headers,
                ) as response:
                    if response.status_code >= 400:
                        detail = (await response.aread()).decode("utf-8", "replace")
                        raise HermesBridgeError(
                            f"Hermes upstream devolvió HTTP {response.status_code}: "
                            f"{detail[:300]}"
                        )

                    content_type = response.headers.get("content-type", "")
                    if "application/json" in content_type:
                        data = json.loads((await response.aread()).decode("utf-8"))
                        if isinstance(data, dict):
                            reply = data.get("text") or data.get("reply") or data.get(
                                "message"
                            )
                            if reply:
                                yield VoiceTokenEvent(content=str(reply))
                        return

                    yield VoiceStatusEvent(message="Transmitiendo respuesta...")
                    async for chunk in response.aiter_text():
                        if chunk:
                            yield VoiceTokenEvent(content=chunk)
        except httpx.HTTPError as exc:
            raise HermesBridgeError(f"No se pudo conectar con Hermes: {exc}") from exc

    async def _stream_command(
        self,
        *,
        session_id: str,
        text: str,
        device: str,
    ) -> AsyncIterator[VoiceStreamEventUnion]:
        yield VoiceStatusEvent(message="Consultando a Hermes...")
        prompt = "\n".join(
            [
                f"[Consulta de voz desde {device} | session={session_id}]",
                text,
                "Responde de forma natural y concisa para ser leída en voz alta (TTS).",
            ]
        )
        args = list(self.settings.hermes_cli_args)
        use_stdin = "--query-file" in args and "-" in args
        if not use_stdin:
            args.extend(["-q", prompt])
        cwd = self.settings.hermes_workspace_dir or str(Path.cwd())

        process = await asyncio.create_subprocess_exec(
            self.settings.hermes_cli_bin,
            *args,
            cwd=cwd,
            stdin=asyncio.subprocess.PIPE if use_stdin else None,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )

        try:
            if use_stdin and process.stdin is not None:
                process.stdin.write(prompt.encode("utf-8"))
                await process.stdin.drain()
                process.stdin.close()

            assert process.stdout is not None
            while True:
                chunk = await process.stdout.read(4096)
                if not chunk:
                    break
                yield VoiceTokenEvent(content=chunk.decode("utf-8", "replace"))

            await asyncio.wait_for(
                process.wait(), timeout=self.settings.hermes_timeout_ms / 1000
            )
            if process.returncode != 0:
                stderr = b""
                if process.stderr is not None:
                    stderr = await process.stderr.read()
                raise HermesBridgeError(
                    stderr.decode("utf-8", "replace").strip()
                    or f"Hermes CLI finalizó con código {process.returncode}"
                )
        except TimeoutError as exc:
            process.kill()
            raise HermesBridgeError(
                f"Timeout superado ({self.settings.hermes_timeout_ms}ms) esperando a Hermes."
            ) from exc
        finally:
            if process.returncode is None:
                process.kill()
                await process.wait()


_MIME_TO_EXT = {
    "audio/wav": ".wav",
    "audio/ogg": ".ogg",
    "audio/mpeg": ".mp3",
    "audio/mp4": ".m4a",
}


def mime_to_extension(mime_type: str) -> str:
    return _MIME_TO_EXT.get(mime_type, ".wav")


def write_temp_audio(raw: bytes, mime_type: str) -> Path:
    suffix = mime_to_extension(mime_type)
    handle = tempfile.NamedTemporaryFile(prefix="indroic-voice-", suffix=suffix, delete=False)
    with handle:
        handle.write(raw)
    return Path(handle.name)
