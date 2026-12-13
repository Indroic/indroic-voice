"""Pruebas de autenticación, validación, streaming SSE y contrato OpenAPI."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from hexcore.darwin import provide_auth
from hexcore.darwin.testing import authenticated_context, create_test_user, make_user

from indroic_api.export_openapi import export_openapi


def _data_events(body: str) -> list[dict]:
    events: list[dict] = []
    for block in body.split("\n\n"):
        for line in block.splitlines():
            if line.startswith("data:"):
                payload = line[len("data:") :].strip()
                if payload:
                    events.append(json.loads(payload))
    return events


def test_health_is_public(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200


def test_voice_requires_authentication(client: TestClient) -> None:
    response = client.post(
        "/v1/voice/chat",
        json={
            "sessionId": "sess-1",
            "text": "Hola Indroic",
            "device": "android",
            "timestamp": "2026-12-13T00:00:00Z",
        },
    )
    assert response.status_code == 401


@pytest.mark.anyio
async def test_sign_in_and_stream_sse(identity_container, client: TestClient) -> None:
    await create_test_user(
        identity_container,
        "ana@example.com",
        "correct-horse-battery-staple",
    )

    sign_in = client.post(
        "/auth/sign-in",
        headers={"X-Darwin-Transport": "bearer"},
        json={
            "identifier": "ana@example.com",
            "password": "correct-horse-battery-staple",
        },
    )
    assert sign_in.status_code == 200, sign_in.text
    access_token = sign_in.json()["access_token"]
    assert access_token

    response = client.post(
        "/v1/voice/chat",
        headers={"authorization": f"Bearer {access_token}"},
        json={
            "sessionId": "sess-voice-1",
            "text": "¿Cómo está el sistema?",
            "device": "android",
            "timestamp": "2026-12-13T00:00:00Z",
        },
    )

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    events = _data_events(response.text)
    assert events, response.text
    assert {event["type"] for event in events} <= {"token", "status", "done", "error"}
    assert any(event["type"] == "token" for event in events)
    done = next(event for event in events if event["type"] == "done")
    assert "Indroic" in done["fullText"] or "consulta" in done["fullText"]


def test_voice_validates_request_body(make_app, identity_container) -> None:
    app = make_app()
    context = authenticated_context(make_user("ana@example.com"))
    app.dependency_overrides[provide_auth] = lambda: context

    with TestClient(app) as client:
        response = client.post(
            "/v1/voice/chat",
            json={"sessionId": "s", "device": "android", "timestamp": "t"},
        )
    assert response.status_code == 422


def test_voice_rate_limit(make_app, identity_container) -> None:
    app = make_app(voice_rate_limit=2)
    context = authenticated_context(make_user("ana@example.com"))
    app.dependency_overrides[provide_auth] = lambda: context

    payload = {
        "sessionId": "sess-rate",
        "text": "Hola",
        "device": "linux",
        "timestamp": "2026-12-13T00:00:00Z",
    }

    with TestClient(app) as client:
        first = client.post("/v1/voice/chat", json=payload)
        second = client.post("/v1/voice/chat", json=payload)
        third = client.post("/v1/voice/chat", json=payload)

    assert first.status_code == 200
    assert second.status_code == 200
    assert third.status_code == 429


def test_openapi_exports_voice_stream_contract(tmp_path: Path) -> None:
    output = export_openapi(tmp_path / "openapi.json")
    schema = json.loads(output.read_text(encoding="utf-8"))

    components = schema["components"]["schemas"]
    assert "VoiceChatRequest" in components
    assert "VoiceStreamEvent" in components
    assert "VoiceTokenEvent" in components
    assert "VoiceDoneEvent" in components

    response = schema["paths"]["/v1/voice/chat"]["post"]["responses"]["200"]
    assert "text/event-stream" in response["content"]
