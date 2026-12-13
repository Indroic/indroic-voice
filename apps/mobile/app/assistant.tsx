import React, { useEffect, useRef, useState } from "react";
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

  const [settings, setSettings] = useState<ClientSettings | null>(null);
  const [mode, setMode] = useState<OverlayMode>("idle");
  const [statusLabel, setStatusLabel] = useState("Listo para escribir tu consulta");
  const [promptInput, setPromptInput] = useState("");
  const [responseText, setResponseText] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    void loadClientSettings().then((cfg) => {
      setSettings(cfg);
      if (cfg.serverUrl) configureDarwin(cfg.serverUrl);
    });

    if (params.trigger === "wakeword") {
      setStatusLabel(
        `Voz verificada (${params.similarity ?? "OK"}) — escribe tu consulta`
      );
    }

    return () => {
      cancelStreamRef.current?.();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendQuery = (text: string) => {
    const clean = text.trim();
    if (!clean) return;

    if (!settings?.serverUrl) {
      setErrorText("Configura la URL del servidor en Ajustes.");
      setMode("idle");
      return;
    }
    if (session.status !== "authenticated") {
      setErrorText("Inicia sesión con tu cuenta Darwin en Ajustes.");
      setMode("idle");
      return;
    }

    cancelStreamRef.current?.();
    stopSpeaking();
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

    cancelStreamRef.current = streamVoiceChat(settings.serverUrl, request, {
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
            if (settings.ttsEnabled) {
              setMode("speaking");
              speakResponse(finalText, {
                language: settings.ttsLanguage,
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
    });
  };

  const handleOrbPress = () => {
    if (mode === "speaking") {
      stopSpeaking();
      setMode("idle");
      setStatusLabel("Reproducción detenida");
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
    router.back();
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 justify-end bg-black/55"
    >
      <Pressable className="flex-1" onPress={handleDismiss} />

      <View className="rounded-t-3xl border-t border-slate-700/80 bg-[#0B101C] px-5 pb-8 pt-4">
        <View className="mb-3 items-center">
          <View className="h-1 w-12 rounded-full bg-slate-700" />
        </View>

        <View className="flex-row items-center justify-between">
          <View>
            <Text className="text-xs font-semibold uppercase tracking-widest text-sky-400">
              Indroic Overlay
            </Text>
            <Text className="text-xs text-slate-400">{statusLabel}</Text>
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
          <VoiceOrb
            audioLevel={mode === "speaking" ? 0.35 : 0.15}
            mode={mode}
            size={96}
          />
          <Text className="mt-1 text-xs text-slate-400">
            {mode === "speaking"
              ? "Toca para silenciar TTS"
              : mode === "thinking"
                ? "Esperando respuesta de Hermes..."
                : "La captura de audio se habilitará en la Fase 4"}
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
