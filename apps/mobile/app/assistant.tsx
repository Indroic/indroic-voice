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
import { useAudioRecorder, AudioModule, RecordingPresets } from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import { addAudioLevelListener } from "@indroic-voice/voice-engine";
import type { ClientSettings } from "@indroic-voice/shared";
import { VoiceOrb } from "@/components/VoiceOrb";
import { loadClientSettings } from "@/services/secureConfig";
import { streamHermesAssistant } from "@/services/hermesStream";
import { speakResponse, stopSpeaking } from "@/services/tts";

type OverlayMode = "idle" | "listening" | "thinking" | "speaking";

export default function AssistantOverlayScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    trigger?: string;
    keyword?: string;
    similarity?: string;
  }>();

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const cancelStreamRef = useRef<(() => void) | null>(null);
  const sessionIdRef = useRef<string | undefined>(undefined);

  const [settings, setSettings] = useState<ClientSettings | null>(null);
  const [mode, setMode] = useState<OverlayMode>("idle");
  const [audioLevel, setAudioLevel] = useState(0);
  const [statusLabel, setStatusLabel] = useState("Listo para escuchar");
  const [promptInput, setPromptInput] = useState("");
  const [responseText, setResponseText] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    void loadClientSettings().then(setSettings);

    const sub = addAudioLevelListener((evt) => {
      setAudioLevel(evt.level);
    });

    if (params.trigger === "wakeword") {
      setStatusLabel(
        `Voz verificada (${params.similarity ?? "OK"}) — escuchando consulta...`
      );
      void startVoiceCapture();
    }

    return () => {
      sub.remove();
      cancelStreamRef.current?.();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendToHermes = (payload: {
    transcript?: string;
    audio?: { mimeType: "audio/mp4" | "audio/wav"; base64: string };
  }) => {
    if (!settings?.serverUrl) {
      setErrorText("Configura la URL del servidor y el Bearer Token en Ajustes.");
      setMode("idle");
      return;
    }

    cancelStreamRef.current?.();
    stopSpeaking();
    setErrorText(null);
    setResponseText("");
    setMode("thinking");
    setStatusLabel("Conectando con Hermes...");

    const parsedSimilarity = params.similarity
      ? Number.parseFloat(params.similarity)
      : undefined;

    cancelStreamRef.current = streamHermesAssistant(
      settings.serverUrl,
      settings.bearerToken,
      {
        transcript: payload.transcript,
        audio: payload.audio,
        sessionId: sessionIdRef.current,
        platform: "android",
        locale: settings.ttsLanguage,
        wakeWordSimilarity:
          parsedSimilarity !== undefined && !Number.isNaN(parsedSimilarity)
            ? parsedSimilarity
            : undefined,
      },
      {
        onEvent: (evt) => {
          if (evt.type === "session") {
            sessionIdRef.current = evt.sessionId;
          } else if (evt.type === "status") {
            setStatusLabel(evt.message ?? `Estado: ${evt.stage}`);
          } else if (evt.type === "delta") {
            setMode("speaking");
            setResponseText((prev) => prev + evt.text);
          } else if (evt.type === "done") {
            setStatusLabel("Respuesta completada");
            const finalText = evt.fullText.trim();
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
          } else if (evt.type === "error") {
            setErrorText(evt.message);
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
  };

  const startVoiceCapture = async () => {
    try {
      setErrorText(null);
      stopSpeaking();
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setErrorText("Permiso de micrófono necesario para grabar tu consulta.");
        return;
      }
      await recorder.prepareToRecordAsync();
      recorder.record();
      setMode("listening");
      setStatusLabel("Escuchando... toca el orbe para enviar");
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : "No se pudo iniciar la grabación."
      );
      setMode("idle");
    }
  };

  const stopVoiceCaptureAndSend = async () => {
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) {
        setErrorText("No se capturó ningún archivo de audio.");
        setMode("idle");
        return;
      }
      const base64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      await FileSystem.deleteAsync(uri, { idempotent: true });
      sendToHermes({
        audio: {
          mimeType: uri.endsWith(".wav") ? "audio/wav" : "audio/mp4",
          base64,
        },
      });
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : "Error enviando el audio."
      );
      setMode("idle");
    }
  };

  const handleOrbPress = () => {
    if (mode === "listening") {
      void stopVoiceCaptureAndSend();
    } else if (mode === "speaking") {
      stopSpeaking();
      setMode("idle");
      setStatusLabel("Reproducción detenida");
    } else {
      void startVoiceCapture();
    }
  };

  const handleSendText = () => {
    const clean = promptInput.trim();
    if (!clean) return;
    setPromptInput("");
    sendToHermes({ transcript: clean });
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
            audioLevel={mode === "listening" ? Math.max(0.18, audioLevel) : audioLevel}
            mode={mode}
            size={96}
          />
          <Text className="mt-1 text-xs text-slate-400">
            {mode === "listening"
              ? "Toca para enviar audio"
              : mode === "speaking"
                ? "Toca para silenciar TTS"
                : "Toca el orbe para hablar"}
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
            placeholder="O escribe una consulta rápida a Hermes..."
            placeholderTextColor="#64748B"
            onSubmitEditing={handleSendText}
            returnKeyType="send"
            className="flex-1 rounded-xl border border-slate-800 bg-[#07090F] px-3.5 py-3 text-sm text-slate-100"
          />
          <Pressable
            onPress={handleSendText}
            className="rounded-xl bg-sky-500 px-4 py-3"
          >
            <Text className="text-sm font-semibold text-slate-950">Enviar</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
