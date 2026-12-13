import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useResolveClassNames, withUniwind } from "uniwind";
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
import { AudioBars } from "@/components/AudioBars";
import { SettingsPanel } from "@/components/SettingsPanel";
import {
  loadClientSettings,
  saveClientSettings,
} from "@/services/secureConfig";
import { configureDarwin } from "@/services/darwin";
import { createSessionId, streamVoiceChat } from "@/services/voiceApi";
import { speakResponse, stopSpeaking } from "@/services/tts";
import {
  STATE_STYLES,
  type AssistantState,
} from "@/theme/states";

const StyledSafeAreaView = withUniwind(SafeAreaView);

type AssistantView = "compact" | "expanded" | "liveVoice" | "settings";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
}

function messageId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

export default function AssistantScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    trigger?: string;
    keyword?: string;
    similarity?: string;
    autoListen?: string;
    view?: string;
  }>();

  const cancelStreamRef = useRef<(() => void) | null>(null);
  const sessionIdRef = useRef<string | undefined>(undefined);
  const settingsRef = useRef<ClientSettings | null>(null);
  const autoListenStartedRef = useRef(false);
  const settingsReturnViewRef = useRef<AssistantView>("expanded");
  const messagesScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const [settings, setSettings] = useState<ClientSettings | null>(null);
  const [view, setView] = useState<AssistantView>(() => {
    if (params.view === "liveVoice") return "liveVoice";
    if (params.view === "expanded" || params.view === "chat") return "expanded";
    return "compact";
  });
  const [mode, setMode] = useState<AssistantState>("idle");
  const [audioLevel, setAudioLevel] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [responseText, setResponseText] = useState("");
  const [statusLabel, setStatusLabel] = useState(
    "Toca el micrófono o escribe tu consulta"
  );
  const [promptInput, setPromptInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  const placeholderColor = useResolveClassNames("text-faint");
  const stateStyle = STATE_STYLES[mode];
  const glow = useResolveClassNames(stateStyle.glowColor);
  const glowStyle = {
    boxShadow: `0 0 2rem ${
      typeof glow.backgroundColor === "string"
        ? glow.backgroundColor
        : "transparent"
    }`,
  };

  const updateAssistantMessage = useCallback(
    (id: string, updater: (previous: string) => string) => {
      setMessages((previous) =>
        previous.map((message) =>
          message.id === id
            ? { ...message, text: updater(message.text) }
            : message
        )
      );
    },
    []
  );

  const sendQuery = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;

      const currentSettings = settingsRef.current;
      if (!currentSettings?.serverUrl) {
        setErrorText("Configura la URL del servidor en Ajustes.");
        setMode("error");
        return;
      }

      cancelStreamRef.current?.();
      stopSpeaking();
      void stopSpeechRecognition();
      setErrorText(null);
      setResponseText("");
      setMode("thinking");
      setStatusLabel("Conectando con Hermes...");

      const userMessage: ChatMessage = {
        id: messageId("u"),
        role: "user",
        text: clean,
      };
      const assistantId = messageId("a");
      const assistantMessage: ChatMessage = {
        id: assistantId,
        role: "assistant",
        text: "",
      };
      setMessages((previous) => [...previous, userMessage, assistantMessage]);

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
              setResponseText((previous) => previous + event.content);
              updateAssistantMessage(
                assistantId,
                (previous) => previous + event.content
              );
            } else if (event.type === "done") {
              const finalText = event.fullText.trim();
              if (finalText) {
                setResponseText(finalText);
                setMessages((previous) =>
                  previous.map((message) =>
                    message.id === assistantId
                      ? { ...message, text: finalText }
                      : message
                  )
                );
                if (currentSettings.ttsEnabled) {
                  setStatusLabel("Hablando");
                  setMode("speaking");
                  speakResponse(finalText, {
                    language: currentSettings.ttsLanguage,
                    onDone: () => {
                      setMode("idle");
                      setStatusLabel("Respuesta completada");
                    },
                    onError: () => {
                      setMode("idle");
                      setStatusLabel("Respuesta completada");
                    },
                  });
                } else {
                  setMode("idle");
                  setStatusLabel("Respuesta completada");
                }
              } else {
                setMode("idle");
                setStatusLabel("Respuesta completada");
              }
            } else if (event.type === "error") {
              setErrorText(event.message);
              setStatusLabel("Error en la consulta");
              setMode("error");
            }
          },
          onError: (err) => {
            setErrorText(err.message);
            setStatusLabel("Error en la consulta");
            setMode("error");
          },
          onComplete: () => {
            cancelStreamRef.current = null;
          },
        }
      );
    },
    [updateAssistantMessage]
  );

  const beginVoiceListening = useCallback(async (language?: string) => {
    if (!isVoiceEngineAvailable()) {
      setStatusLabel("Dictado nativo no disponible — escribe tu consulta");
      return;
    }
    cancelStreamRef.current?.();
    stopSpeaking();
    setErrorText(null);
    setMuted(false);
    setMode("listening");
    setStatusLabel("Escuchando tu consulta...");
    setTranscript("");
    try {
      await startSpeechRecognition(
        language ?? settingsRef.current?.ttsLanguage ?? "es-ES"
      );
    } catch (err) {
      setMode("error");
      setStatusLabel("No se pudo iniciar el dictado");
      setErrorText(
        err instanceof Error
          ? err.message
          : "Error iniciando SpeechRecognizer."
      );
    }
  }, []);

  const stopMicrophone = useCallback(async () => {
    await stopSpeechRecognition();
    setAudioLevel(0);
  }, []);

  const handleMicPress = useCallback(() => {
    if (mode === "listening") {
      void stopMicrophone();
      setMode("idle");
      setStatusLabel("Dictado detenido");
      return;
    }
    if (mode === "speaking" && settingsRef.current?.bargeInEnabled === false) {
      setStatusLabel("Barge-in desactivado: espera a que termine el TTS");
      return;
    }
    void beginVoiceListening(settingsRef.current?.ttsLanguage);
  }, [beginVoiceListening, mode, stopMicrophone]);

  const openSettingsPanel = useCallback(() => {
    settingsReturnViewRef.current = view === "settings" ? "expanded" : view;
    void stopMicrophone();
    stopSpeaking();
    setMode((previous) => (previous === "listening" ? "idle" : previous));
    setView("settings");
  }, [stopMicrophone, view]);

  const handleDismiss = useCallback(() => {
    cancelStreamRef.current?.();
    stopSpeaking();
    void stopSpeechRecognition();
    router.back();
  }, [router]);

  const handleCollapse = useCallback(() => {
    setView("compact");
  }, []);

  const handleBackToChat = useCallback(() => {
    void stopMicrophone();
    setMuted(false);
    setMode((previous) => (previous === "listening" ? "idle" : previous));
    setView("expanded");
  }, [stopMicrophone]);

  const handleToggleMute = useCallback(() => {
    if (muted || mode !== "listening") {
      void beginVoiceListening(settingsRef.current?.ttsLanguage);
    } else {
      setMuted(true);
      void stopMicrophone();
      setMode("idle");
      setStatusLabel("Micrófono silenciado");
    }
  }, [beginVoiceListening, mode, muted, stopMicrophone]);

  const handleStartLiveVoice = useCallback(() => {
    setView("liveVoice");
    void beginVoiceListening(settingsRef.current?.ttsLanguage);
  }, [beginVoiceListening]);

  const handleSendText = useCallback(() => {
    const clean = promptInput.trim();
    if (!clean) return;
    setPromptInput("");
    sendQuery(clean);
  }, [promptInput, sendQuery]);

  useEffect(() => {
    const audioSub = addAudioLevelListener((event) => {
      setAudioLevel(event.level);
    });

    const speechResultSub = addSpeechResultListener((event) => {
      const clean = event.text.trim();
      if (!clean) {
        if (event.isFinal) {
          setMode("idle");
          setStatusLabel("No se captó voz — intenta de nuevo o escribe");
        }
        return;
      }
      if (event.isFinal) {
        setTranscript(clean);
        setPromptInput("");
        sendQuery(clean);
      } else {
        setTranscript(clean);
        setPromptInput(clean);
        setStatusLabel(`Escuchando: "${clean}"`);
      }
    });

    const speechErrorSub = addSpeechErrorListener((event) => {
      setMode("error");
      setStatusLabel(event.message);
      if (event.code !== 7 && event.code !== 6) {
        setErrorText(event.message);
      }
    });

    void loadClientSettings().then((cfg) => {
      settingsRef.current = cfg;
      setSettings(cfg);
      if (cfg.serverUrl) configureDarwin(cfg.serverUrl);

      const shouldAutoListen =
        params.autoListen === "1" ||
        params.trigger === "assist" ||
        params.trigger === "wakeword";

      if (shouldAutoListen && !autoListenStartedRef.current) {
        autoListenStartedRef.current = true;
        if (isVoiceEngineAvailable()) {
          setStatusLabel(
            params.trigger === "wakeword"
              ? `Voz verificada (${params.similarity ?? "OK"}) — escuchando...`
              : "Asistente activado — escuchando..."
          );
          void beginVoiceListening(cfg.ttsLanguage);
        } else {
          setStatusLabel(
            params.trigger === "wakeword"
              ? `Voz verificada (${params.similarity ?? "OK"}) — escribe tu consulta`
              : "Escribe tu consulta a Hermes"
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
  }, [
    beginVoiceListening,
    params.autoListen,
    params.similarity,
    params.trigger,
    sendQuery,
  ]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") {
        cancelStreamRef.current?.();
        stopSpeaking();
        void stopSpeechRecognition();
        setAudioLevel(0);
        setMode((previous) => (previous === "listening" ? "idle" : previous));
      }
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      messagesScrollRef.current?.scrollToEnd({ animated: true });
    }, 60);
    return () => clearTimeout(timer);
  }, [messages]);

  const compactLine =
    transcript.trim() ||
    responseText.trim() ||
    statusLabel;

  if (view === "settings") {
    return (
      <StyledSafeAreaView className="flex-1 bg-glass" edges={["top", "bottom"]}>
        <SettingsPanel
          onClose={() => setView(settingsReturnViewRef.current)}
        />
      </StyledSafeAreaView>
    );
  }

  if (view === "compact") {
    return (
      <View className="flex-1 justify-end bg-void/40 px-4 pb-8">
        <Pressable className="absolute inset-0" onPress={handleDismiss} />
        <View
          className={`h-[3.625rem] flex-row items-center gap-3 rounded-[1.625rem] border px-4 ${stateStyle.border} bg-linear-to-b from-glass-top to-glass-bottom`}
          style={glowStyle}
        >
          <View className="absolute left-4 right-4 top-0 h-[0.0625rem] overflow-hidden rounded-full">
            <View className={`h-full w-full ${stateStyle.shimmer}`} />
          </View>
          <AudioBars
            level={mode === "idle" ? 0 : Math.max(0.12, audioLevel)}
            active={mode !== "idle"}
            ambient={mode === "thinking" || mode === "speaking"}
            barClassName={stateStyle.bar}
            maxHeight={26}
            minHeight={4}
          />
          <View className="flex-1">
            <Text
              numberOfLines={1}
              className="text-sm font-medium text-ink"
            >
              {compactLine}
            </Text>
            <Text className={`text-[0.625rem] ${stateStyle.text}`}>
              {stateStyle.label}
            </Text>
          </View>
          <Pressable
            onPress={() => setView("expanded")}
            className="h-8 w-8 items-center justify-center rounded-full border border-line bg-surface-low"
          >
            <Text className="text-sm text-ink">⌃</Text>
          </Pressable>
          <Pressable
            onPress={handleDismiss}
            className="h-8 w-8 items-center justify-center rounded-full border border-line bg-surface-low"
          >
            <Text className="text-sm text-ink">✕</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (view === "liveVoice") {
    return (
      <StyledSafeAreaView
        className="flex-1 justify-end bg-glass"
        edges={["top", "bottom"]}
      >
        <View className="flex-1 items-center justify-center gap-6 px-6">
          <View
            className={`h-28 w-28 items-center justify-center rounded-full border-2 bg-surface-low ${stateStyle.border}`}
            style={glowStyle}
          >
            <AudioBars
              level={muted ? 0 : Math.max(0.12, audioLevel)}
              active={!muted && mode !== "idle"}
              ambient={mode === "thinking" || mode === "speaking"}
              barClassName={stateStyle.bar}
              maxHeight={44}
              minHeight={8}
              gapClassName="gap-2"
            />
          </View>
          <View className="items-center gap-1">
            <Text
              className={`text-xs font-semibold uppercase tracking-widest ${stateStyle.text}`}
            >
              {muted ? "Micrófono silenciado" : stateStyle.label}
            </Text>
            <Text className="text-center text-base leading-6 text-ink">
              {transcript.trim() || statusLabel}
            </Text>
          </View>
          <View className="w-full gap-2">
            {responseText ? (
              <Text className="text-center text-sm leading-6 text-muted">
                {responseText}
              </Text>
            ) : null}
            {errorText ? (
              <Text className="text-center text-xs leading-5 text-error">
                {errorText}
              </Text>
            ) : null}
          </View>
        </View>

        <View className="gap-3 px-4 pb-6">
          <View className="flex-row gap-2">
            <Pressable
              onPress={() => void handleToggleMute()}
              className={`flex-1 items-center rounded-full border py-3 ${
                muted
                  ? "border-error-border bg-error-glow"
                  : "border-line bg-surface-low"
              }`}
            >
              <Text
                className={`text-sm font-semibold ${
                  muted ? "text-error" : "text-ink"
                }`}
              >
                {muted ? "Reanudar micrófono" : "Silenciar micrófono"}
              </Text>
            </Pressable>
            <Pressable
              onPress={handleBackToChat}
              className="flex-1 items-center rounded-full border border-line bg-surface-low py-3"
            >
              <Text className="text-sm font-semibold text-ink">
                Volver al chat
              </Text>
            </Pressable>
          </View>
          <Pressable
            onPress={handleDismiss}
            className="items-center rounded-full bg-error py-3"
          >
            <Text className="text-sm font-semibold text-void">Finalizar</Text>
          </Pressable>
        </View>
      </StyledSafeAreaView>
    );
  }

  return (
    <StyledSafeAreaView className="flex-1 bg-glass" edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <View className="flex-row items-center justify-between border-b border-line px-4 pb-3 pt-2">
          <View className="flex-1">
            <Text className="text-lg font-semibold text-ink">Indroic</Text>
            <Text className={`text-xs ${stateStyle.text}`}>
              {statusLabel}
            </Text>
          </View>
          <View className="flex-row items-center gap-2">
            <Pressable
              onPress={openSettingsPanel}
              className="rounded-full border border-line bg-surface-low px-3 py-1.5"
            >
              <Text className="text-xs font-medium text-ink">Ajustes</Text>
            </Pressable>
            <Pressable
              onPress={handleCollapse}
              className="rounded-full border border-line bg-surface-low px-3 py-1.5"
            >
              <Text className="text-xs font-medium text-ink">Colapsar</Text>
            </Pressable>
          </View>
        </View>

        <ScrollView
          ref={messagesScrollRef}
          className="minimal-scroll flex-1"
          contentContainerClassName="gap-3 px-4 py-4"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {messages.length === 0 ? (
            <View className="mt-10 items-center gap-2">
              <Text className="text-base font-semibold text-ink">
                ¿En qué puedo ayudarte?
              </Text>
              <Text className="text-center text-xs leading-5 text-muted">
                Habla con el micrófono o escribe una consulta para Hermes.
              </Text>
            </View>
          ) : (
            messages.map((message) => (
              <View
                key={message.id}
                className={
                  message.role === "user"
                    ? "max-w-[86%] self-end rounded-[1.125rem] rounded-br-sm bg-ink/10 px-3.5 py-2.5"
                    : "max-w-[92%] self-start rounded-[1.125rem] rounded-bl-sm border border-line bg-surface-low px-3.5 py-2.5"
                }
              >
                <Text className="text-sm leading-6 text-ink">
                  {message.text || "..."}
                </Text>
              </View>
            ))
          )}

          {errorText ? (
            <View className="rounded-[1.125rem] border border-error-border bg-error-glow px-3.5 py-2.5">
              <Text className="text-xs leading-5 text-error">{errorText}</Text>
            </View>
          ) : null}
        </ScrollView>

        <View className="gap-2 border-t border-line px-4 pb-3 pt-3">
          <View className="flex-row items-center gap-2">
            <Pressable
              onPress={() => {
                const next = !(settingsRef.current?.ttsEnabled ?? true);
                setSettings((previous) =>
                  previous ? { ...previous, ttsEnabled: next } : previous
                );
                if (settingsRef.current) {
                  settingsRef.current = {
                    ...settingsRef.current,
                    ttsEnabled: next,
                  };
                }
                void saveClientSettings({ ttsEnabled: next });
                if (!next) stopSpeaking();
              }}
              className={`rounded-full border px-3 py-1.5 ${
                settings?.ttsEnabled
                  ? "border-speaking-border bg-speaking-glow"
                  : "border-line bg-surface-low"
              }`}
            >
              <Text
                className={`text-xs font-semibold ${
                  settings?.ttsEnabled ? "text-speaking" : "text-faint"
                }`}
              >
                TTS
              </Text>
            </Pressable>
            <Pressable
              onPress={handleStartLiveVoice}
              className="rounded-full border border-thinking-border bg-thinking-glow px-3 py-1.5"
            >
              <Text className="text-xs font-semibold text-thinking">
                Voz en vivo
              </Text>
            </Pressable>
            <Text className="flex-1 text-right text-[0.625rem] text-faint">
              {STATE_STYLES[mode].label}
            </Text>
          </View>

          <View className="flex-row items-end gap-2">
            <TextInput
              value={promptInput}
              onChangeText={setPromptInput}
              placeholder="Escribe una consulta rápida a Hermes..."
              placeholderTextColor={placeholderColor.color}
              onSubmitEditing={handleSendText}
              returnKeyType="send"
              editable={mode !== "thinking"}
              className="max-h-28 flex-1 rounded-[1.125rem] border border-line bg-surface-low px-3.5 py-3 text-sm text-ink"
            />
            {promptInput.trim() ? (
              <Pressable
                onPress={handleSendText}
                disabled={mode === "thinking"}
                className="h-11 items-center justify-center rounded-[1.125rem] bg-listening px-4"
              >
                <Text className="text-sm font-semibold text-void">
                  Enviar
                </Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={handleMicPress}
                className={`h-11 w-11 items-center justify-center rounded-[1.125rem] ${
                  mode === "listening" ? "bg-error" : "bg-listening"
                }`}
              >
                <Text className="text-base font-semibold text-void">
                  {mode === "listening" ? "■" : "●"}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </StyledSafeAreaView>
  );
}
