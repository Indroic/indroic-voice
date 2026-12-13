import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useResolveClassNames } from "uniwind";
import {
  DEFAULT_CLIENT_SETTINGS,
  isValidServerUrl,
} from "@indroic-voice/shared";
import {
  isDefaultAssistant,
  isVoiceEngineAvailable,
  openAssistantSettings,
  setSimilarityThreshold,
  startService,
  stopService,
} from "@indroic-voice/voice-engine";
import { ThresholdSlider } from "@/components/ThresholdSlider";
import {
  loadClientSettings,
  saveClientSettings,
} from "@/services/secureConfig";
import {
  configureDarwin,
  signInDarwin,
  signOutDarwin,
} from "@/services/darwin";
import { checkServerHealth } from "@/services/voiceApi";
import { useDarwinSession } from "@/hooks/useDarwin";

export interface SettingsPanelProps {
  onClose?: () => void;
}

export function SettingsPanel({ onClose }: SettingsPanelProps) {
  const router = useRouter();
  const session = useDarwinSession();

  const listeningColor = useResolveClassNames("bg-listening");
  const offTrackColor = useResolveClassNames("bg-surface-low");
  const thumbOnColor = useResolveClassNames("bg-ink");
  const thumbOffColor = useResolveClassNames("bg-muted");
  const accentText = useResolveClassNames("text-listening");
  const placeholderColor = useResolveClassNames("text-faint");

  const [serverUrl, setServerUrl] = useState(
    DEFAULT_CLIENT_SETTINGS.serverUrl
  );
  const [manualToken, setManualToken] = useState(
    DEFAULT_CLIENT_SETTINGS.manualBearerToken
  );
  const [showToken, setShowToken] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [threshold, setThreshold] = useState(
    DEFAULT_CLIENT_SETTINGS.similarityThreshold
  );
  const [ttsEnabled, setTtsEnabled] = useState(
    DEFAULT_CLIENT_SETTINGS.ttsEnabled
  );
  const [bargeInEnabled, setBargeInEnabled] = useState(
    DEFAULT_CLIENT_SETTINGS.bargeInEnabled
  );
  const [wakeWord, setWakeWord] = useState(DEFAULT_CLIENT_SETTINGS.wakeWord);
  const [continuousListening, setContinuousListening] = useState(
    DEFAULT_CLIENT_SETTINGS.continuousListeningEnabled
  );
  const [defaultAssistant, setDefaultAssistant] = useState(false);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  const refreshDefaultAssistant = useCallback(async () => {
    if (!isVoiceEngineAvailable()) {
      setDefaultAssistant(false);
      return;
    }
    try {
      setDefaultAssistant(await isDefaultAssistant());
    } catch {
      setDefaultAssistant(false);
    }
  }, []);

  useEffect(() => {
    void loadClientSettings().then((cfg) => {
      setServerUrl(cfg.serverUrl);
      setManualToken(cfg.manualBearerToken);
      setThreshold(cfg.similarityThreshold);
      setTtsEnabled(cfg.ttsEnabled);
      setBargeInEnabled(cfg.bargeInEnabled);
      setWakeWord(cfg.wakeWord);
      setContinuousListening(cfg.continuousListeningEnabled);
      if (cfg.serverUrl) configureDarwin(cfg.serverUrl);
    });
    void refreshDefaultAssistant();
  }, [refreshDefaultAssistant]);

  const ensureAudioPermissions = async (): Promise<boolean> => {
    if (Platform.OS !== "android") return true;
    const mic = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
    );
    if (
      Platform.Version >= 33 &&
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
    ) {
      await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
      ).catch(() => undefined);
    }
    return mic === PermissionsAndroid.RESULTS.GRANTED;
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      if (!isValidServerUrl(serverUrl)) {
        throw new Error("La URL debe comenzar por http:// o https://.");
      }
      const saved = await saveClientSettings({
        serverUrl,
        manualBearerToken: manualToken,
        similarityThreshold: threshold,
        ttsEnabled,
        bargeInEnabled,
        wakeWord,
        continuousListeningEnabled: continuousListening,
      });
      await setSimilarityThreshold(saved.similarityThreshold);
      configureDarwin(saved.serverUrl);
      setServerUrl(saved.serverUrl);
      setManualToken(saved.manualBearerToken);
      setWakeWord(saved.wakeWord);
      setStatusMsg("Ajustes guardados de forma cifrada en SecureStore.");
    } catch (err) {
      setStatusMsg(
        err instanceof Error ? err.message : "Error guardando los ajustes."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSignIn = async () => {
    setAuthBusy(true);
    setStatusMsg(null);
    try {
      if (!isValidServerUrl(serverUrl) || !serverUrl.trim()) {
        throw new Error("Guarda primero una URL de servidor válida.");
      }
      if (!identifier.trim() || !password) {
        throw new Error("Introduce tu correo/usuario y contraseña.");
      }
      const saved = await saveClientSettings({ serverUrl });
      configureDarwin(saved.serverUrl);
      await signInDarwin(identifier, password);
      setPassword("");
      setStatusMsg("Sesión Darwin iniciada. Tokens guardados en SecureStore.");
    } catch (err) {
      setStatusMsg(
        err instanceof Error ? err.message : "No se pudo iniciar sesión."
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    setStatusMsg(null);
    try {
      await signOutDarwin();
      setStatusMsg("Sesión cerrada y tokens locales eliminados.");
    } catch (err) {
      setStatusMsg(
        err instanceof Error ? err.message : "No se pudo cerrar la sesión."
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setStatusMsg("Comprobando el servidor...");
    try {
      const report = await checkServerHealth(serverUrl);
      const deps = report.dependencies?.length
        ? ` · deps=${report.dependencies
            .map((dep) => `${dep.name}:${dep.status}`)
            .join(",")}`
        : "";
      setStatusMsg(`Servidor operativo · estado=${report.status}${deps}`);
    } catch (err) {
      setStatusMsg(
        err instanceof Error ? err.message : "Error de conexión."
      );
    } finally {
      setTesting(false);
    }
  };

  const handleOpenAssistantSettings = async () => {
    setAssistantBusy(true);
    setStatusMsg(null);
    try {
      const opened = await openAssistantSettings();
      if (!opened) {
        throw new Error("Este dispositivo no expone los ajustes de asistente.");
      }
      setStatusMsg(
        "Elige Indroic Voice como asistente digital predeterminado del sistema."
      );
    } catch (err) {
      setStatusMsg(
        err instanceof Error ? err.message : "No se pudo abrir los ajustes."
      );
    } finally {
      setAssistantBusy(false);
      void refreshDefaultAssistant();
    }
  };

  const handleToggleContinuousListening = async (nextValue: boolean) => {
    setStatusMsg(null);
    setAssistantBusy(true);
    try {
      if (nextValue) {
        const granted = await ensureAudioPermissions();
        if (!granted) {
          setStatusMsg("Permiso de micrófono denegado.");
          return;
        }
        if (!isVoiceEngineAvailable()) {
          throw new Error(
            "El motor nativo solo está disponible en un build Android."
          );
        }
        await startService();
      } else {
        await stopService();
      }
      setContinuousListening(nextValue);
      await saveClientSettings({ continuousListeningEnabled: nextValue });
      setStatusMsg(
        nextValue
          ? "Escucha continua activada. El indicador de micrófono permanecerá visible."
          : "Escucha continua desactivada. El micrófono queda libre."
      );
    } catch (err) {
      setStatusMsg(
        err instanceof Error
          ? err.message
          : "No se pudo cambiar la escucha continua."
      );
    } finally {
      setAssistantBusy(false);
    }
  };

  const isAuthenticated = session.status === "authenticated";
  const sessionLabel =
    session.status === "loading"
      ? "Comprobando sesión..."
      : isAuthenticated
        ? `Sesión: ${session.me.email ?? session.me.username ?? session.me.actor_id}`
        : "Sin sesión Darwin";

  return (
    <ScrollView
      className="minimal-scroll flex-1"
      contentContainerClassName="gap-4 px-4 pb-12 pt-2"
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <View className="flex-row items-center justify-between">
        <Text className="text-lg font-semibold text-ink">Configuración</Text>
        {onClose ? (
          <Pressable
            onPress={onClose}
            className="rounded-full border border-line bg-surface-low px-3 py-1.5"
          >
            <Text className="text-xs font-medium text-ink">Cerrar</Text>
          </Pressable>
        ) : null}
      </View>

      <View className="gap-4 rounded-[1.625rem] border border-line bg-glass p-4">
        <Text className="text-xs font-semibold uppercase tracking-widest text-muted">
          Asistente Nativo Android
        </Text>

        <View className="flex-row items-center justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-sm font-semibold text-ink">
              App de asistente predeterminada
            </Text>
            <Text className="mt-0.5 text-xs text-muted">
              {defaultAssistant
                ? "Indroic Voice es el asistente digital del sistema."
                : "Aún no eres el asistente digital predeterminado."}
            </Text>
          </View>
          <View
            className={`h-2.5 w-2.5 rounded-full ${
              defaultAssistant ? "bg-speaking" : "bg-faint"
            }`}
          />
        </View>

        <Pressable
          disabled={assistantBusy}
          onPress={() => void handleOpenAssistantSettings()}
          className="items-center rounded-full bg-listening py-3"
        >
          <Text className="text-sm font-semibold text-void">
            {defaultAssistant
              ? "Revisar asistente predeterminado"
              : "Configurar como asistente predeterminado"}
          </Text>
        </Pressable>

        <View className="flex-row items-center justify-between border-t border-line pt-4">
          <View className="flex-1 pr-3">
            <Text className="text-sm font-semibold text-ink">
              Escucha continua ("Hey Indroic")
            </Text>
            <Text className="mt-0.5 text-xs text-muted">
              Apagada por defecto. Consume batería y mantiene el indicador de
              micrófono activo mientras el servicio esté encendido.
            </Text>
          </View>
          <Switch
            value={continuousListening}
            onValueChange={(next) => void handleToggleContinuousListening(next)}
            trackColor={{
              false: offTrackColor.backgroundColor,
              true: listeningColor.backgroundColor,
            }}
            thumbColor={
              continuousListening
                ? thumbOnColor.backgroundColor
                : thumbOffColor.backgroundColor
            }
          />
        </View>
      </View>

      <View className="gap-4 rounded-[1.625rem] border border-line bg-glass p-4">
        <Text className="text-xs font-semibold uppercase tracking-widest text-muted">
          Servidor / VPS
        </Text>

        <View>
          <Text className="mb-1.5 text-xs font-medium text-muted">
            URL HTTPS del endpoint
          </Text>
          <TextInput
            value={serverUrl}
            onChangeText={setServerUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="https://voice.tudominio.com"
            placeholderTextColor={placeholderColor.color}
            className="rounded-2xl border border-line bg-surface-low px-3.5 py-3 text-sm text-ink"
          />
        </View>

        <View>
          <View className="mb-1.5 flex-row items-center justify-between">
            <Text className="text-xs font-medium text-muted">
              Bearer Token manual (opcional)
            </Text>
            <Pressable onPress={() => setShowToken((prev) => !prev)}>
              <Text className="text-xs font-semibold text-listening">
                {showToken ? "Ocultar" : "Mostrar"}
              </Text>
            </Pressable>
          </View>
          <TextInput
            value={manualToken}
            onChangeText={setManualToken}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry={!showToken}
            placeholder="token de acceso"
            placeholderTextColor={placeholderColor.color}
            className="rounded-2xl border border-line bg-surface-low px-3.5 py-3 text-sm text-ink"
          />
          <Text className="mt-1.5 text-xs leading-5 text-faint">
            Se usa solo cuando no hay una sesión Darwin activa.
          </Text>
        </View>

        <View className="gap-2.5 rounded-2xl border border-line bg-surface-low p-3.5">
          <Text className="text-xs font-semibold uppercase tracking-wider text-muted">
            Cuenta Darwin
          </Text>
          <Text className="text-xs leading-5 text-muted">{sessionLabel}</Text>

          {isAuthenticated ? (
            <Pressable
              disabled={authBusy}
              onPress={() => void handleSignOut()}
              className="items-center rounded-full border border-error-border bg-error-glow py-3"
            >
              <Text className="text-sm font-semibold text-error">
                {authBusy ? "Cerrando..." : "Cerrar sesión"}
              </Text>
            </Pressable>
          ) : (
            <View className="gap-2.5">
              <TextInput
                value={identifier}
                onChangeText={setIdentifier}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="correo o usuario"
                placeholderTextColor={placeholderColor.color}
                className="rounded-2xl border border-line bg-glass px-3.5 py-3 text-sm text-ink"
              />
              <TextInput
                value={password}
                onChangeText={setPassword}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                placeholder="contraseña"
                placeholderTextColor={placeholderColor.color}
                onSubmitEditing={() => void handleSignIn()}
                className="rounded-2xl border border-line bg-glass px-3.5 py-3 text-sm text-ink"
              />
              <Pressable
                disabled={authBusy}
                onPress={() => void handleSignIn()}
                className="items-center rounded-full bg-listening py-3"
              >
                {authBusy ? (
                  <ActivityIndicator color={accentText.color} />
                ) : (
                  <Text className="text-sm font-semibold text-void">
                    Iniciar sesión
                  </Text>
                )}
              </Pressable>
            </View>
          )}
        </View>

        <Pressable
          disabled={testing}
          onPress={() => void handleTest()}
          className="items-center rounded-full border border-line bg-surface-low py-3"
        >
          <Text className="text-sm font-semibold text-ink">
            {testing ? "Comprobando..." : "Probar /health"}
          </Text>
        </Pressable>
      </View>

      <View className="gap-4 rounded-[1.625rem] border border-line bg-glass p-4">
        <Text className="text-xs font-semibold uppercase tracking-widest text-muted">
          Voz y Biometría Local
        </Text>

        <View>
          <Text className="mb-1.5 text-xs font-medium text-muted">
            Wake Word configurable
          </Text>
          <TextInput
            value={wakeWord}
            onChangeText={setWakeWord}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="hey indroic"
            placeholderTextColor={placeholderColor.color}
            className="rounded-2xl border border-line bg-surface-low px-3.5 py-3 text-sm text-ink"
          />
        </View>

        <ThresholdSlider value={threshold} onChange={setThreshold} />

        <Pressable
          onPress={() => router.push("/enroll")}
          className="items-center rounded-full border border-line bg-surface-low py-3"
        >
          <Text className="text-sm font-semibold text-ink">
            Abrir enrolamiento vocal (5 frases)
          </Text>
        </Pressable>
      </View>

      <View className="gap-4 rounded-[1.625rem] border border-line bg-glass p-4">
        <Text className="text-xs font-semibold uppercase tracking-widest text-muted">
          Audio y Respuesta
        </Text>

        <View className="flex-row items-center justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-sm font-semibold text-ink">
              Respuesta hablada (TTS)
            </Text>
            <Text className="mt-0.5 text-xs text-muted">
              Reproduce automáticamente con expo-speech.
            </Text>
          </View>
          <Switch
            value={ttsEnabled}
            onValueChange={(next) => {
              setTtsEnabled(next);
              void saveClientSettings({ ttsEnabled: next });
            }}
            trackColor={{
              false: offTrackColor.backgroundColor,
              true: listeningColor.backgroundColor,
            }}
            thumbColor={
              ttsEnabled
                ? thumbOnColor.backgroundColor
                : thumbOffColor.backgroundColor
            }
          />
        </View>

        <View className="flex-row items-center justify-between border-t border-line pt-4">
          <View className="flex-1 pr-3">
            <Text className="text-sm font-semibold text-ink">
              Interrupción fluida (barge-in)
            </Text>
            <Text className="mt-0.5 text-xs text-muted">
              Detiene el TTS cuando empiezas a hablar.
            </Text>
          </View>
          <Switch
            value={bargeInEnabled}
            onValueChange={(next) => {
              setBargeInEnabled(next);
              void saveClientSettings({ bargeInEnabled: next });
            }}
            trackColor={{
              false: offTrackColor.backgroundColor,
              true: listeningColor.backgroundColor,
            }}
            thumbColor={
              bargeInEnabled
                ? thumbOnColor.backgroundColor
                : thumbOffColor.backgroundColor
            }
          />
        </View>
      </View>

      {statusMsg ? (
        <View className="rounded-2xl border border-line bg-surface-low p-3.5">
          <Text className="text-xs leading-5 text-muted">{statusMsg}</Text>
        </View>
      ) : null}

      <Pressable
        disabled={saving}
        onPress={() => void handleSave()}
        className="items-center rounded-full bg-listening py-4"
      >
        <Text className="text-sm font-semibold text-void">
          {saving ? "Guardando..." : "Guardar configuración cifrada"}
        </Text>
      </Pressable>
    </ScrollView>
  );
}
