import {
  API_ROUTES,
  ConnectionTestResponseSchema,
  consumeSseBuffer,
  type AssistantTurnRequest,
  type ConnectionTestResponse,
  type SseEvent,
} from "@indroic-voice/shared";

export interface StreamHandlers {
  onEvent: (event: SseEvent) => void;
  onError: (error: Error) => void;
  onComplete: () => void;
}

function normalizeBaseUrl(serverUrl: string): string {
  return serverUrl.trim().replace(/\/+$/, "");
}

export async function testHermesConnection(
  serverUrl: string,
  bearerToken: string
): Promise<ConnectionTestResponse> {
  const base = normalizeBaseUrl(serverUrl);
  if (!base) {
    throw new Error("Configura la URL del servidor en Ajustes.");
  }

  const res = await fetch(`${base}${API_ROUTES.testConnection}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${bearerToken}`,
      "content-type": "application/json",
    },
  });

  if (res.status === 401) {
    throw new Error("Bearer Token rechazado (401 Unauthorized).");
  }
  if (!res.ok) {
    throw new Error(`El servidor respondió HTTP ${res.status}.`);
  }

  const json = (await res.json()) as unknown;
  return ConnectionTestResponseSchema.parse(json);
}

/**
 * Consume el endpoint SSE de Hermes de forma incremental en React Native
 * usando XMLHttpRequest (soporta chunks progresivos en Android/Hermes JS engine).
 */
export function streamHermesAssistant(
  serverUrl: string,
  bearerToken: string,
  payload: AssistantTurnRequest,
  handlers: StreamHandlers
): () => void {
  const base = normalizeBaseUrl(serverUrl);
  if (!base) {
    handlers.onError(new Error("URL del servidor no configurada."));
    return () => undefined;
  }

  const xhr = new XMLHttpRequest();
  let lastOffset = 0;
  let sseRemainder = "";
  let settled = false;

  const finishError = (err: Error) => {
    if (settled) return;
    settled = true;
    handlers.onError(err);
  };

  const finishSuccess = () => {
    if (settled) return;
    settled = true;
    handlers.onComplete();
  };

  const flushResponseText = (final: boolean) => {
    const text = xhr.responseText ?? "";
    if (text.length > lastOffset) {
      const delta = text.slice(lastOffset);
      lastOffset = text.length;
      const { events, remainder } = consumeSseBuffer(sseRemainder + delta);
      sseRemainder = remainder;
      for (const evt of events) {
        handlers.onEvent(evt);
      }
    }
    if (final && sseRemainder.trim().length > 0) {
      const { events } = consumeSseBuffer(sseRemainder + "\n\n");
      sseRemainder = "";
      for (const evt of events) {
        handlers.onEvent(evt);
      }
    }
  };

  xhr.open("POST", `${base}${API_ROUTES.assistantStream}`, true);
  xhr.setRequestHeader("authorization", `Bearer ${bearerToken}`);
  xhr.setRequestHeader("content-type", "application/json");
  xhr.setRequestHeader("accept", "text/event-stream");

  xhr.onprogress = () => {
    if (xhr.status >= 200 && xhr.status < 300) {
      try {
        flushResponseText(false);
      } catch (err) {
        finishError(
          err instanceof Error ? err : new Error("Error parseando flujo SSE.")
        );
      }
    }
  };

  xhr.onload = () => {
    if (xhr.status === 401) {
      finishError(new Error("Bearer Token inválido (401)."));
      return;
    }
    if (xhr.status < 200 || xhr.status >= 300) {
      finishError(
        new Error(`Error del servidor (HTTP ${xhr.status}): ${xhr.responseText.slice(0, 200)}`)
      );
      return;
    }
    try {
      flushResponseText(true);
      finishSuccess();
    } catch (err) {
      finishError(
        err instanceof Error ? err : new Error("Error finalizando flujo SSE.")
      );
    }
  };

  xhr.onerror = () => {
    finishError(new Error("No se pudo conectar con el servidor de Hermes."));
  };

  xhr.ontimeout = () => {
    finishError(new Error("Tiempo de espera agotado conectando con Hermes."));
  };

  xhr.send(JSON.stringify(payload));

  return () => {
    settled = true;
    xhr.abort();
  };
}
