import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AssistantTurnRequest, SseEvent } from "@indroic-voice/shared";

export type UpstreamMode = "command" | "http" | "mock";

export interface HermesBridgeConfig {
  mode: UpstreamMode;
  cliBin: string;
  cliArgs: string[];
  workspaceDir: string;
  upstreamUrl: string;
  upstreamToken: string;
  timeoutMs: number;
}

const MIME_TO_EXT: Record<string, string> = {
  "audio/wav": ".wav",
  "audio/ogg": ".ogg",
  "audio/mpeg": ".mp3",
  "audio/mp4": ".m4a",
};

export async function streamFromHermes(
  request: AssistantTurnRequest,
  sessionId: string,
  config: HermesBridgeConfig,
  emit: (event: SseEvent) => void,
  signal: AbortSignal
): Promise<string> {
  if (config.mode === "mock") {
    return runMockStream(request, emit, signal);
  }
  if (config.mode === "http") {
    return runHttpUpstream(request, sessionId, config, emit, signal);
  }
  return runCommandUpstream(request, sessionId, config, emit, signal);
}

async function runMockStream(
  request: AssistantTurnRequest,
  emit: (event: SseEvent) => void,
  signal: AbortSignal
): Promise<string> {
  emit({ type: "status", stage: "thinking", message: "Procesando consulta en modo local..." });
  const inputSummary = request.transcript
    ? `Recibí tu consulta: "${request.transcript}".`
    : "Recibí tu audio de voz correctamente.";
  const responseText = `${inputSummary} Conexión SSE con Indroic Voice operativa.`;
  const tokens = responseText.split(/(\s+)/);

  emit({ type: "status", stage: "streaming" });
  let full = "";
  for (const token of tokens) {
    if (signal.aborted) break;
    full += token;
    emit({ type: "delta", text: token });
    await new Promise((r) => setTimeout(r, 15));
  }
  return full;
}

async function runHttpUpstream(
  request: AssistantTurnRequest,
  sessionId: string,
  config: HermesBridgeConfig,
  emit: (event: SseEvent) => void,
  signal: AbortSignal
): Promise<string> {
  if (!config.upstreamUrl) {
    throw new Error("HERMES_UPSTREAM_URL no está configurado.");
  }

  emit({ type: "status", stage: "thinking", message: "Conectando con Hermes..." });
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "text/event-stream, application/json, text/plain",
  };
  if (config.upstreamToken) {
    headers.authorization = `Bearer ${config.upstreamToken}`;
  }

  const res = await fetch(config.upstreamUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({ ...request, sessionId }),
    signal,
  });

  if (!res.ok) {
    const errText = (await res.text()).slice(0, 300);
    throw new Error(`Hermes upstream devolvió HTTP ${res.status}: ${errText}`);
  }

  emit({ type: "status", stage: "streaming" });
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const data = (await res.json()) as { text?: string; reply?: string; message?: string };
    const text = data.text ?? data.reply ?? data.message ?? "";
    if (text) emit({ type: "delta", text });
    return text;
  }

  if (!res.body) {
    return "";
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let full = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    if (chunk) {
      full += chunk;
      emit({ type: "delta", text: chunk });
    }
  }
  return full;
}

async function runCommandUpstream(
  request: AssistantTurnRequest,
  sessionId: string,
  config: HermesBridgeConfig,
  emit: (event: SseEvent) => void,
  signal: AbortSignal
): Promise<string> {
  let tempDir: string | null = null;
  try {
    let promptText = request.transcript ?? "";
    if (request.audio) {
      tempDir = await mkdtemp(join(tmpdir(), "indroic-voice-"));
      await chmod(tempDir, 0o700);
      const ext = MIME_TO_EXT[request.audio.mimeType] ?? ".wav";
      const filePath = join(tempDir, `voice_${randomBytes(4).toString("hex")}${ext}`);
      const rawAudio = Buffer.from(request.audio.base64, "base64");
      await writeFile(filePath, rawAudio, { mode: 0o600 });
      promptText = [
        `[Consulta de voz desde ${request.platform} | session=${sessionId}]`,
        `Audio temporal: ${filePath}`,
        request.transcript ? `Transcripción previa: ${request.transcript}` : "",
        "Responde de forma natural y concisa para ser leída en voz alta (TTS).",
      ]
        .filter(Boolean)
        .join("\n");
    }

    emit({ type: "status", stage: "thinking", message: "Consultando a Hermes..." });

    const args = [...config.cliArgs, "-p", promptText];
    return await new Promise<string>((resolve, reject) => {
      const child = spawn(config.cliBin, args, {
        cwd: config.workspaceDir || process.cwd(),
        stdio: ["ignore", "pipe", "pipe"],
      });

      let full = "";
      let stderr = "";
      let streamingStarted = false;

      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        reject(new Error(`Timeout superado (${config.timeoutMs}ms) esperando a Hermes.`));
      }, config.timeoutMs);

      const onAbort = () => {
        child.kill("SIGTERM");
      };
      signal.addEventListener("abort", onAbort, { once: true });

      child.stdout.on("data", (buf: Buffer) => {
        const text = buf.toString("utf8");
        if (!text) return;
        if (!streamingStarted) {
          streamingStarted = true;
          emit({ type: "status", stage: "streaming" });
        }
        full += text;
        emit({ type: "delta", text });
      });

      child.stderr.on("data", (buf: Buffer) => {
        stderr += buf.toString("utf8");
      });

      child.on("error", (err) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        reject(err);
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        if (code === 0) {
          resolve(full.trim());
        } else {
          reject(new Error(stderr.trim() || `Hermes CLI finalizó con código ${code}`));
        }
      });
    });
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
