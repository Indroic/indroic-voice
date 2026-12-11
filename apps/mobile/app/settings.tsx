import React, { useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { DEFAULT_CLIENT_SETTINGS } from "@indroic-voice/shared";
import { setSimilarityThreshold } from "@indroic-voice/voice-engine";
import { ThresholdSlider } from "@/components/ThresholdSlider";
import {
  loadClientSettings,
  saveClientSettings,
} from "@/services/secureConfig";
import { testHermesConnection } from "@/services/hermesStream";

export default function SettingsScreen() {
  const [serverUrl, setServerUrl] = useState(DEFAULT_CLIENT_SETTINGS.serverUrl);
  const [bearerToken, setBearerToken] = useState(
    DEFAULT_CLIENT_SETTINGS.bearerToken
  );
  const [threshold, setThreshold] = useState(
    DEFAULT_CLIENT_SETTINGS.similarityThreshold
  );
  const [ttsEnabled, setTtsEnabled] = useState(
    DEFAULT_CLIENT_SETTINGS.ttsEnabled
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void loadClientSettings().then((cfg) => {
      setServerUrl(cfg.serverUrl);
      setBearerToken(cfg.bearerToken);
      setThreshold(cfg.similarityThreshold);
      setTtsEnabled(cfg.ttsEnabled);
    });
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const saved = await saveClientSettings({
        serverUrl,
        bearerToken,
        similarityThreshold: threshold,
        ttsEnabled,
      });
      await setSimilarityThreshold(saved.similarityThreshold);
      setStatusMsg("Ajustes guardados de forma cifrada en SecureStore.");
    } catch (err) {
      setStatusMsg(
        err instanceof Error ? err.message : "Error guardando los ajustes."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setStatusMsg("Probando conexión con Hermes...");
    try {
      const res = await testHermesConnection(serverUrl, bearerToken);
      setStatusMsg(
        `Conexión correcta · modo=${res.upstreamMode} · latencia=${res.latencyMs}ms`
      );
    } catch (err) {
      setStatusMsg(
        err instanceof Error ? err.message : "Error de conexión."
      );
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-[#07090F]" edges={["bottom"]}>
      <ScrollView
        className="flex-1 px-5"
        contentContainerStyle={{ paddingTop: 16, paddingBottom: 40 }}
      >
        <View className="mb-4 gap-4 rounded-2xl border border-slate-800 bg-[#0F1420] p-4">
          <View>
            <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              URL del endpoint Hermes (HTTP / SSE)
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

          <View>
            <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Bearer Token (almacenado en expo-secure-store)
            </Text>
            <TextInput
              value={bearerToken}
              onChangeText={setBearerToken}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              placeholder="••••••••••••••••"
              placeholderTextColor="#64748B"
              className="rounded-xl border border-slate-800 bg-[#07090F] px-3.5 py-3 text-sm text-slate-100"
            />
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
            onPress={() => void handleTest()}
            className="items-center rounded-2xl border border-slate-700 bg-[#0F1420] py-3.5"
          >
            <Text className="text-sm font-semibold text-slate-100">
              Probar conexión ahora
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
