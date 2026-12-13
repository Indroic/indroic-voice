import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { withUniwind } from "uniwind";
import {
  DEFAULT_CLIENT_SETTINGS,
  isValidServerUrl,
} from "@indroic-voice/shared";
import { setSimilarityThreshold } from "@indroic-voice/voice-engine";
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

const StyledSafeAreaView = withUniwind(SafeAreaView);

export default function SettingsScreen() {
  const session = useDarwinSession();
  const [serverUrl, setServerUrl] = useState(DEFAULT_CLIENT_SETTINGS.serverUrl);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [threshold, setThreshold] = useState(
    DEFAULT_CLIENT_SETTINGS.similarityThreshold
  );
  const [ttsEnabled, setTtsEnabled] = useState(
    DEFAULT_CLIENT_SETTINGS.ttsEnabled
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    void loadClientSettings().then((cfg) => {
      setServerUrl(cfg.serverUrl);
      setThreshold(cfg.similarityThreshold);
      setTtsEnabled(cfg.ttsEnabled);
      if (cfg.serverUrl) configureDarwin(cfg.serverUrl);
    });
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      if (!isValidServerUrl(serverUrl)) {
        throw new Error("La URL debe comenzar por http:// o https://.");
      }
      const saved = await saveClientSettings({
        serverUrl,
        similarityThreshold: threshold,
        ttsEnabled,
      });
      await setSimilarityThreshold(saved.similarityThreshold);
      configureDarwin(saved.serverUrl);
      setServerUrl(saved.serverUrl);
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
        ? ` · deps=${report.dependencies.map((dep) => `${dep.name}:${dep.status}`).join(",")}`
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

  const isAuthenticated = session.status === "authenticated";
  const sessionLabel =
    session.status === "loading"
      ? "Comprobando sesión..."
      : isAuthenticated
        ? `Sesión: ${session.me.email ?? session.me.username ?? session.me.actor_id}`
        : "Sin sesión Darwin";

  return (
    <StyledSafeAreaView
      className="flex-1 bg-[#07090F]"
      style={{ flex: 1, backgroundColor: "#07090F" }}
      edges={["bottom"]}
    >
      <ScrollView
        className="flex-1 px-5"
        contentContainerStyle={{ paddingTop: 16, paddingBottom: 40 }}
      >
        <View className="mb-4 gap-4 rounded-2xl border border-slate-800 bg-[#0F1420] p-4">
          <View>
            <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              URL de la API (HexCore + Darwin)
            </Text>
            <TextInput
              value={serverUrl}
              onChangeText={setServerUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="https://voice.tudominio.com"
              placeholderTextColor="#64748B"
              className="rounded-xl border border-slate-800 bg-[#07090F] px-3.5 py-3 text-sm text-slate-100"
            />
          </View>

          <View className="rounded-xl border border-slate-800 bg-[#07090F] p-3.5">
            <Text className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Cuenta Darwin
            </Text>
            <Text className="mt-1 text-xs leading-5 text-slate-400">
              {sessionLabel}
            </Text>

            {isAuthenticated ? (
              <Pressable
                disabled={authBusy}
                onPress={() => void handleSignOut()}
                className="mt-3 items-center rounded-xl border border-rose-500/40 bg-rose-950/40 py-3"
              >
                <Text className="text-sm font-semibold text-rose-200">
                  {authBusy ? "Cerrando..." : "Cerrar sesión"}
                </Text>
              </Pressable>
            ) : (
              <View className="mt-3 gap-2.5">
                <TextInput
                  value={identifier}
                  onChangeText={setIdentifier}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="correo o usuario"
                  placeholderTextColor="#64748B"
                  className="rounded-xl border border-slate-800 bg-[#0F1420] px-3.5 py-3 text-sm text-slate-100"
                />
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry
                  placeholder="contraseña"
                  placeholderTextColor="#64748B"
                  onSubmitEditing={() => void handleSignIn()}
                  className="rounded-xl border border-slate-800 bg-[#0F1420] px-3.5 py-3 text-sm text-slate-100"
                />
                <Pressable
                  disabled={authBusy}
                  onPress={() => void handleSignIn()}
                  className="items-center rounded-xl bg-sky-500 py-3"
                >
                  {authBusy ? (
                    <ActivityIndicator color="#0F1420" />
                  ) : (
                    <Text className="text-sm font-semibold text-slate-950">
                      Iniciar sesión
                    </Text>
                  )}
                </Pressable>
              </View>
            )}
          </View>
        </View>

        <View className="mb-4 gap-5 rounded-2xl border border-slate-800 bg-[#0F1420] p-4">
          <ThresholdSlider value={threshold} onChange={setThreshold} />

          <View className="flex-row items-center justify-between border-t border-slate-800 pt-4">
            <View className="flex-1 pr-3">
              <Text className="text-sm font-semibold text-slate-100">
                Respuesta hablada (TTS con expo-speech)
              </Text>
              <Text className="mt-0.5 text-xs text-slate-400">
                Reproduce automáticamente en voz alta las respuestas de Hermes
              </Text>
            </View>
            <Switch
              value={ttsEnabled}
              onValueChange={setTtsEnabled}
              trackColor={{ false: "#1E293B", true: "#0284C7" }}
              thumbColor={ttsEnabled ? "#E0F2FE" : "#94A3B8"}
            />
          </View>
        </View>

        {statusMsg ? (
          <View className="mb-4 rounded-xl border border-sky-500/30 bg-sky-950/40 p-3.5">
            <Text className="text-xs leading-5 text-sky-200">{statusMsg}</Text>
          </View>
        ) : null}

        <View className="gap-3">
          <Pressable
            disabled={saving}
            onPress={() => void handleSave()}
            className="items-center rounded-2xl bg-sky-500 py-4"
          >
            <Text className="text-sm font-semibold text-slate-950">
              {saving ? "Guardando..." : "Guardar configuración"}
            </Text>
          </Pressable>

          <Pressable
            disabled={testing}
            onPress={() => void handleTest()}
            className="items-center rounded-2xl border border-slate-700 bg-[#0F1420] py-3.5"
          >
            <Text className="text-sm font-semibold text-slate-100">
              {testing ? "Comprobando..." : "Probar servidor ahora"}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </StyledSafeAreaView>
  );
}
