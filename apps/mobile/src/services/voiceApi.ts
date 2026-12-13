import type {
  HealthReport,
  VoiceChatRequest,
  VoiceStreamEvent,
} from "@indroic-voice/api-sdk";
import {
  consumeVoiceSseBuffer,
  HEALTH_PATH,
  VOICE_CHAT_PATH,
} from "@indroic-voice/api-sdk/sse";
import {
  getDarwinAuthHeaders,
  getDarwinRuntime,
  getDarwinSessionSnapshot,
  isDarwinSessionDead,
  normalizeServerUrl,
  refreshDarwinSession,
} from "@/services/darwin";
import { loadClientSettings } from "@/services/secureConfig";

export interface VoiceStreamHandlers {
  onEvent: (event: VoiceStreamEvent) => void;
  onError: (error: Error) => void;
  onComplete: () => void;
}

export function createSessionId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface ResolvedVoiceAuth {
  headers: Record<string, string>;
  usingDarwin: boolean;
}

async function resolveVoiceAuth(): Promise<ResolvedVoiceAuth> {
  const runtime = getDarwinRuntime();
  const session = getDarwinSessionSnapshot();

  if (runtime && session.status === "authenticated") {
    try {
      return { headers: await getDarwinAuthHeaders(), usingDarwin: true };
    } catch {}
  }

  const settings = await loadClientSettings();
  if (settings.manualBearerToken) {
    return {
      headers: { authorization: `Bearer ${settings.manualBearerToken}` },
      usingDarwin: false,
    };
  }

  if (runtime) {
    return { headers: await getDarwinAuthHeaders(), usingDarwin: true };
  }

  throw new Error(
    "Inicia sesión con tu cuenta Darwin o configura un Bearer Token manual en Ajustes."
  );
}

export async function checkServerHealth(
  serverUrl: string
): Promise<HealthReport> {
  const baseUrl = normalizeServerUrl(serverUrl);
  if (!baseUrl) {
    throw new Error("Configura la URL del servidor en Ajustes.");
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${HEALTH_PATH}`, {
      headers: { accept: "application/json" },
    });
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? error.message
        : "El servidor no respondió al chequeo de salud."
    );
  }

  if (!response.ok) {
    throw new Error(`El servidor respondió HTTP ${response.status}.`);
  }

  const report = (await response.json()) as HealthReport;
  if (report.status !== "ok" && report.status !== "degraded" && report.status !== "down") {
    throw new Error("El servidor devolvió un estado de salud desconocido.");
  }
  return report;
}

function responseErrorMessage(status: number, body: string): string {
  if (status === 401) return "Sesión no válida o expirada (401).";
  if (status === 403) return "La cuenta no tiene permiso para usar la voz (403).";
  if (status === 429) return "Demasiadas consultas; espera un momento (429).";
  if (status === 422) return "La consulta no cumple el contrato de la API (422).";
  const detail = body.trim().slice(0, 200);
  return `Error del servidor (HTTP ${status})${detail ? `: ${detail}` : "."}`;
}

/**
 * Consume `/v1/voice/chat` con XMLHttpRequest: React Native/Hermes no expone
 * `TextDecoderStream`, así que el cliente fetch de HeyAPI no puede streamear SSE.
 * Los tipos y la ruta provienen del SDK generado.
 */
export function streamVoiceChat(
  serverUrl: string,
  request: VoiceChatRequest,
  handlers: VoiceStreamHandlers
): () => void {
  const baseUrl = normalizeServerUrl(serverUrl);
  if (!baseUrl) {
    handlers.onError(new Error("URL del servidor no configurada."));
    return () => undefined;
  }

  let xhr: XMLHttpRequest | null = null;
  let cancelled = false;
  let settled = false;

  const finishError = (error: Error) => {
    if (cancelled || settled) return;
    settled = true;
    handlers.onError(error);
  };

  const finishSuccess = () => {
    if (cancelled || settled) return;
    settled = true;
    handlers.onComplete();
  };

  const start = (allowAuthRetry: boolean) => {
    void resolveVoiceAuth()
      .then((auth) => {
        if (cancelled) return;

        let lastOffset = 0;
        let sseRemainder = "";
        const current = new XMLHttpRequest();
        xhr = current;

        const flush = (final: boolean) => {
          const text = current.responseText ?? "";
          if (text.length > lastOffset) {
            const delta = text.slice(lastOffset);
            lastOffset = text.length;
            const { events, remainder } = consumeVoiceSseBuffer(
              sseRemainder + delta
            );
            sseRemainder = remainder;
            for (const event of events) handlers.onEvent(event);
          }

          if (final && sseRemainder.trim()) {
            const { events } = consumeVoiceSseBuffer(`${sseRemainder}\n\n`);
            sseRemainder = "";
            for (const event of events) handlers.onEvent(event);
          }
        };

        current.open("POST", `${baseUrl}${VOICE_CHAT_PATH}`, true);
        current.setRequestHeader("content-type", "application/json");
        current.setRequestHeader("accept", "text/event-stream");
        for (const [name, value] of Object.entries(auth.headers)) {
          current.setRequestHeader(name, value);
        }

        current.onprogress = () => {
          if (current.status >= 200 && current.status < 300) {
            try {
              flush(false);
            } catch (error) {
              finishError(
                error instanceof Error
                  ? error
                  : new Error("Error parseando el flujo SSE.")
              );
            }
          }
        };

        current.onload = () => {
          if (current.status === 401 && allowAuthRetry && auth.usingDarwin) {
            void refreshDarwinSession()
              .then(() => {
                if (!cancelled) start(false);
              })
              .catch((error) => {
                finishError(
                  new Error(
                    isDarwinSessionDead(error)
                      ? "La sesión fue revocada por seguridad. Inicia sesión de nuevo en Ajustes."
                      : "La sesión expiró. Vuelve a iniciar sesión en Ajustes."
                  )
                );
              });
            return;
          }

          if (current.status < 200 || current.status >= 300) {
            finishError(
              new Error(
                responseErrorMessage(current.status, current.responseText ?? "")
              )
            );
            return;
          }

          try {
            flush(true);
            finishSuccess();
          } catch (error) {
            finishError(
              error instanceof Error
                ? error
                : new Error("Error finalizando el flujo SSE.")
            );
          }
        };

        current.onerror = () => {
          finishError(new Error("No se pudo conectar con el servidor de voz."));
        };

        current.send(JSON.stringify(request));
      })
      .catch((error) => {
        finishError(
          error instanceof Error
            ? error
            : new Error("No se pudo preparar la autenticación.")
        );
      });
  };

  start(true);

  return () => {
    cancelled = true;
    settled = true;
    xhr?.abort();
  };
}
