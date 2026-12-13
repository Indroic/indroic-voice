import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  addAudioLevelListener,
  addSpeechErrorListener,
  addSpeechResultListener,
  isVoiceEngineAvailable,
  startSpeechRecognition,
  stopSpeechRecognition,
} from "@indroic-voice/voice-engine";
import type { ClientSettings } from "@indroic-voice/shared";
import type { VoiceChatRequest } from "@indroic-voice/api-sdk";
import { VoiceOrb } from "@/components/VoiceOrb";
import { loadClientSettings } from "@/services/secureConfig";
import { configureDarwin } from "@/services/darwin";
import { createSessionId, streamVoiceChat } from "@/services/voiceApi";
import { speakResponse, stopSpeaking } from "@/services/tts";
import { useDarwinSession } from "@/hooks/useDarwin";

type OverlayMode = "idle" | "listening" | "thinking" | "speaking";

export default function AssistantOverlayScreen() {
  const router = useRouter();
  const session = useDarwinSession();
  const params = useLocalSearchParams<{
    trigger?: string;
    keyword?: string;
    similarity?: string;
  }>();

  const cancelStreamRef = useRef<(() => void) | null>(null);
  const sessionIdRef = useRef<string | undefined>(undefined);
  const settingsRef = useRef<ClientSettings | null>(null);
  const sessionStatusRef = useRef(session.status);
  const autoListenStartedRef = useRef(false);

  const [settings, setSettings] = useState<ClientSettings | null>(null);
  const [mode, setMode] = useState<OverlayMode>("idle");
  const [audioLevel, setAudioLevel] = useState(0.15);
  const [statusLabel, setStatusLabel] = useState(
    "Toca el orbe para hablar o escribe tu consulta"
  );
  const [promptInput, setPromptInput] = useState("");
  const [responseText, setResponseText] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    sessionStatusRef.current = session.status;
  }, [session.status]);

  const sendQuery = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean) return;

    const currentSettings = settingsRef.current;
    if (!currentSettings?.serverUrl) {
      setErrorText("Configura la URL del servidor en Ajustes.");
      setMode("idle");
      return;
    }
    if (sessionStatusRef.current !== "authenticated") {
      setErrorText("Inicia sesión con tu cuenta Darwin en Ajustes.");
      setMode("idle");
      return;
    }

    cancelStreamRef.current?.();
    stopSpeaking();
    void stopSpeechRecognition();
    setErrorText(null);
    setResponseText("");
    setMode("thinking");
    setStatusLabel("Conectando con Hermes...");

    const request: VoiceChatRequest = {
      sessionId: sessionIdRef.current ?? createSessionId(),
      text: clean,
      device: Platform.OS === "android" ? "android" : "linux",
      timestamp: new Date().toISOString(),
    };
    sessionIdRef.current = request.sessionId;

    cancelStreamRef.current = streamVoiceChat(
      currentSettings.serverUrl,
      request,
      {
        onEvent: (event) => {
          if (event.type === "status") {
            setStatusLabel(event.message);
          } else if (event.type === "token") {
            setMode("speaking");
            setResponseText((prev) => prev + event.content);
          } else if (event.type === "done") {
            setStatusLabel("Respuesta completada");
            const finalText = event.fullText.trim();
            if (finalText) {
              setResponseText(finalText);
              if (currentSettings.ttsEnabled) {
                setMode("speaking");
                speakResponse(finalText, {
                  language: currentSettings.ttsLanguage,
                  onDone: () => setMode("idle"),
                  onError: () => setMode("idle"),
                });
              } else {
                setMode("idle");
              }
            } else {
              setMode("idle");
            }
          } else if (event.type === "error") {
            setErrorText(event.message);
            setStatusLabel("Error en la consulta");
            setMode("idle");
          }
        },
        onError: (err) => {
          setErrorText(err.message);
          setStatusLabel("Error en la consulta");
          setMode("idle");
        },
        onComplete: () => {
          cancelStreamRef.current = null;
        },
      }
    );
  }, []);

  const beginVoiceListening = useCallback(
    async (language?: string) => {
      if (!isVoiceEngineAvailable()) {
        setStatusLabel("Dictado nativo no disponible — escribe tu consulta");
        return;
      }
      cancelStreamRef.current?.();
      stopSpeaking();
      setErrorText(null);
      setMode("listening");
      setStatusLabel("Escuchando tu consulta...");
      try {
        await startSpeechRecognition(
          language ?? settingsRef.current?.ttsLanguage ?? "es-ES"
        );
      } catch (err) {
        setMode("idle");
        setStatusLabel("No se pudo iniciar el dictado");
        setErrorText(
          err instanceof Error
            ? err.message
            : "Error iniciando SpeechRecognizer."
        );
      }
    },
    []
  );

  useEffect(() => {
    const audioSub = addAudioLevelListener((evt) => {
      setAudioLevel(evt.level);
    });

    const speechResultSub = addSpeechResultListener((evt) => {
      const clean = evt.text.trim();
      if (!clean) {
        if (evt.isFinal) {
          setMode("idle");
          setStatusLabel("No se captó voz — intenta de nuevo o escribe");
        }
        return;
      }

      if (evt.isFinal) {
        setPromptInput("");
        sendQuery(clean);
      } else {
        setPromptInput(clean);
        setStatusLabel(`Escuchando: "${clean}"`);
      }
    });

    const speechErrorSub = addSpeechErrorListener((evt) => {
      setMode("idle");
      setStatusLabel(evt.message);
      if (evt.code !== 7 && evt.code !== 6) {
        setErrorText(evt.message);
      }
    });

    void loadClientSettings().then((cfg) => {
      settingsRef.current = cfg;
      setSettings(cfg);
      if (cfg.serverUrl) configureDarwin(cfg.serverUrl);

      if (params.trigger === "wakeword" && !autoListenStartedRef.current) {
        autoListenStartedRef.current = true;
        if (isVoiceEngineAvailable()) {
          setStatusLabel(
            `Voz verificada (${params.similarity ?? "OK"}) — escuchando...`
          );
          void beginVoiceListening(cfg.ttsLanguage);
        } else {
          setStatusLabel(
            `Voz verificada (${params.similarity ?? "OK"}) — escribe tu consulta`
          );
        }
      }
    });

    return () => {
      audioSub.remove();
      speechResultSub.remove();
      speechErrorSub.remove();
      cancelStreamRef.current?.();
      stopSpeaking();
      void stopSpeechRecognition();
    };
  }, [beginVoiceListening, params.similarity, params.trigger, sendQuery]);

  const handleOrbPress = () => {
    if (mode === "speaking") {
      stopSpeaking();
      setMode("idle");
      setStatusLabel("Reproducción detenida");
      return;
    }
    if (mode === "listening") {
      void stopSpeechRecognition();
      setMode("idle");
      setStatusLabel("Dictado detenido");
      return;
    }
    if (mode === "idle") {
      void beginVoiceListening(settings?.ttsLanguage);
    }
  };

  const handleSendText = () => {
    const clean = promptInput.trim();
    if (!clean) return;
    setPromptInput("");
    sendQuery(clean);
  };

  const handleDismiss = () => {
    cancelStreamRef.current?.();
    stopSpeaking();
    void stopSpeechRecognition();
    router.back();
  };

  const orbLevel =
    mode === "listening"
      ? Math.max(0.18, audioLevel)
      : mode === "speaking"
        ? Math.max(0.32, audioLevel)
        : Math.max(0.1, audioLevel * 0.6);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 justify-end bg-black/55"
      style={{ flex: 1 }}
    >
      <Pressable className="flex-1" onPress={handleDismiss} />

      <View className="rounded-t-3xl border-t border-slate-700/80 bg-[#0B101C] px-5 pb-8 pt-4">
        <View className="mb-3 items-center">
          <View className="h-1 w-12 rounded-full bg-slate-700" />
        </View>

        <View className="flex-row items-center justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-xs font-semibold uppercase tracking-widest text-sky-400">
              Indroic Overlay
            </Text>
            <Text className="text-xs text-slate-400" numberOfLines={2}>
              {statusLabel}
            </Text>
          </View>
          <Pressable
            onPress={handleDismiss}
            className="rounded-xl bg-slate-800/90 px-3 py-1.5"
          >
            <Text className="text-xs font-medium text-slate-300">Cerrar</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={handleOrbPress}
          className="my-4 items-center justify-center"
        >
          <VoiceOrb audioLevel={orbLevel} mode={mode} size={96} />
          <Text className="mt-1 text-xs text-slate-400">
            {mode === "speaking"
              ? "Toca para silenciar TTS"
              : mode === "listening"
                ? "Escuchando voz... toca para detener"
                : mode === "thinking"
                  ? "Esperando respuesta de Hermes..."
                  : "Toca el orbe para dictar por voz"}
          </Text>
        </Pressable>

        {errorText ? (
          <View className="mb-3 rounded-xl border border-rose-500/40 bg-rose-950/60 p-3">
            <Text className="text-xs text-rose-200">{errorText}</Text>
          </View>
        ) : null}

        {responseText ? (
          <ScrollView className="mb-3 max-h-48 rounded-2xl border border-slate-800 bg-[#07090F] p-3.5">
            <Text className="text-sm leading-6 text-slate-100">
              {responseText}
            </Text>
          </ScrollView>
        ) : null}

        <View className="flex-row items-center gap-2">
          <TextInput
            value={promptInput}
            onChangeText={setPromptInput}
            placeholder="Escribe una consulta rápida a Hermes..."
            placeholderTextColor="#64748B"
            onSubmitEditing={handleSendText}
            returnKeyType="send"
            editable={mode !== "thinking"}
            className="flex-1 rounded-xl border border-slate-800 bg-[#07090F] px-3.5 py-3 text-sm text-slate-100"
          />
          <Pressable
            onPress={handleSendText}
            disabled={mode === "thinking"}
            className="rounded-xl bg-sky-500 px-4 py-3"
          >
            <Text className="text-sm font-semibold text-slate-950">Enviar</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
