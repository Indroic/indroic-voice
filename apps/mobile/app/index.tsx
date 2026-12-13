import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { withUniwind } from "uniwind";
import {
  addAudioLevelListener,
  getStatus,
  isVoiceEngineAvailable,
  startService,
  stopService,
  type VoiceEngineStatus,
} from "@indroic-voice/voice-engine";
import { VoiceOrb } from "@/components/VoiceOrb";
import { loadClientSettings } from "@/services/secureConfig";
import { configureDarwin } from "@/services/darwin";
import { checkServerHealth } from "@/services/voiceApi";
import { useDarwinSession } from "@/hooks/useDarwin";

type ConnectionState =
  | { status: "idle"; message: string }
  | { status: "checking"; message: string }
  | { status: "online"; message: string }
  | { status: "offline"; message: string };

const StyledSafeAreaView = withUniwind(SafeAreaView);

export default function DashboardScreen() {
  const router = useRouter();
  const session = useDarwinSession();
  const [engineStatus, setEngineStatus] = useState<VoiceEngineStatus | null>(null);
  const [serviceBusy, setServiceBusy] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionState>({
    status: "idle",
    message: "Sin comprobar",
  });

  const refreshState = useCallback(async () => {
    try {
      const [status, settings] = await Promise.all([
        getStatus(),
        loadClientSettings(),
      ]);
      setEngineStatus(status);

      if (!settings.serverUrl) {
        setConnection({
          status: "offline",
          message: "Sin URL configurada (ve a Ajustes)",
        });
        return;
      }

      configureDarwin(settings.serverUrl);
      setConnection({ status: "checking", message: "Comprobando API..." });
      try {
        const report = await checkServerHealth(settings.serverUrl);
        setConnection({
          status: "online",
          message: `API operativa (${report.status})`,
        });
      } catch (err) {
        setConnection({
          status: "offline",
          message: err instanceof Error ? err.message : "Servidor inaccesible",
        });
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "No se pudo consultar el motor vocal."
      );
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshState();
    }, [refreshState])
  );

  useEffect(() => {
    const sub = addAudioLevelListener((evt) => {
      setAudioLevel(evt.level);
    });
    return () => sub.remove();
  }, []);

  const ensureAudioPermissions = async (): Promise<boolean> => {
    if (Platform.OS !== "android") return true;
    const mic = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
    );
    if (Platform.Version >= 33 && PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS) {
      await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
      );
    }
    return mic === PermissionsAndroid.RESULTS.GRANTED;
  };

  const handleToggleService = async (nextValue: boolean) => {
    setErrorBanner(null);
    setServiceBusy(true);
    try {
      if (nextValue) {
        const granted = await ensureAudioPermissions();
        if (!granted) {
          setErrorBanner("Permiso de micrófono denegado.");
          return;
        }
        await startService();
      } else {
        await stopService();
        setAudioLevel(0);
      }
      const updated = await getStatus();
      setEngineStatus(updated);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Error cambiando el estado del servicio."
      );
    } finally {
      setServiceBusy(false);
    }
  };

  const isRunning = engineStatus?.running ?? false;

  return (
    <StyledSafeAreaView
      className="flex-1 bg-[#07090F]"
      style={{ flex: 1, backgroundColor: "#07090F" }}
    >
      <ScrollView
        className="flex-1 px-5"
        contentContainerStyle={{ paddingTop: 20, paddingBottom: 36 }}
      >
        <View className="flex-row items-center justify-between">
          <View>
            <Text className="text-xs font-semibold uppercase tracking-widest text-sky-400">
              Hermes Voice Ecosystem
            </Text>
            <Text className="mt-1 text-2xl font-bold text-slate-50">
              Indroic Voice
            </Text>
          </View>
          <Pressable
            onPress={() => router.push("/settings")}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2"
          >
            <Text className="text-sm font-medium text-slate-200">Ajustes</Text>
          </Pressable>
        </View>

        <View className="my-6 items-center">
          <VoiceOrb
            audioLevel={isRunning ? audioLevel : 0}
            mode={isRunning ? "listening" : "idle"}
            size={120}
          />
          <Text className="mt-3 text-sm text-slate-400">
            {isRunning
              ? "Escuchando wake word localmente (16kHz mono)"
              : "Servicio en segundo plano detenido"}
          </Text>
        </View>

        {errorBanner ? (
          <View className="mb-4 rounded-2xl border border-rose-500/40 bg-rose-950/50 p-3.5">
            <Text className="text-sm text-rose-200">{errorBanner}</Text>
          </View>
        ) : null}

        {/* Interruptor del servicio en segundo plano */}
        <View className="mb-4 rounded-2xl border border-slate-800 bg-[#0F1420] p-4">
          <View className="flex-row items-center justify-between">
            <View className="flex-1 pr-3">
              <Text className="text-base font-semibold text-slate-100">
                Servicio de escucha activa
              </Text>
              <Text className="mt-0.5 text-xs text-slate-400">
                ForegroundService + sherpa-onnx (arm64-v8a) con biometría local
              </Text>
            </View>
            {serviceBusy ? (
              <ActivityIndicator color="#38BDF8" />
            ) : (
              <Switch
                value={isRunning}
                onValueChange={handleToggleService}
                trackColor={{ false: "#1E293B", true: "#0284C7" }}
                thumbColor={isRunning ? "#E0F2FE" : "#94A3B8"}
              />
            )}
          </View>

          <View className="mt-3 flex-row flex-wrap gap-2">
            <View className="rounded-full bg-slate-900 px-3 py-1">
              <Text className="text-xs text-slate-300">
                Perfil vocal:{" "}
                {engineStatus?.hasOwnerProfile ? "Enrolado" : "Pendiente"}
              </Text>
            </View>
            <View className="rounded-full bg-slate-900 px-3 py-1">
              <Text className="text-xs text-slate-300">
                Umbral: {(engineStatus?.similarityThreshold ?? 0.65).toFixed(2)}
              </Text>
            </View>
            <View className="rounded-full bg-slate-900 px-3 py-1">
              <Text className="text-xs text-slate-300">
                Motor nativo: {isVoiceEngineAvailable() ? engineStatus?.abi ?? "arm64-v8a" : "Expo Go / Dev"}
              </Text>
            </View>
          </View>
        </View>

        {/* Estado de conexión con la API */}
        <View className="mb-4 rounded-2xl border border-slate-800 bg-[#0F1420] p-4">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2.5">
              <View
                className={`h-2.5 w-2.5 rounded-full ${
                  connection.status === "online"
                    ? "bg-emerald-400"
                    : connection.status === "checking"
                      ? "bg-amber-400"
                      : "bg-rose-400"
                }`}
              />
              <Text className="text-base font-semibold text-slate-100">
                Conexión con la API
              </Text>
            </View>
            <Pressable
              onPress={() => void refreshState()}
              className="rounded-lg bg-slate-800 px-3 py-1.5"
            >
              <Text className="text-xs font-medium text-sky-300">Reprobar</Text>
            </Pressable>
          </View>
          <Text className="mt-2 text-xs text-slate-400">{connection.message}</Text>
          <Text className="mt-1 text-xs text-slate-500">
            {session.status === "loading"
              ? "Comprobando sesión Darwin..."
              : session.status === "authenticated"
                ? `Sesión: ${session.me.email ?? session.me.username ?? session.me.actor_id}`
                : "Sin sesión Darwin: inicia sesión en Ajustes"}
          </Text>
        </View>

        {/* Acciones principales */}
        <View className="gap-3">
          <Pressable
            onPress={() =>
              router.push({
                pathname: "/assistant",
                params: { trigger: "manual" },
              })
            }
            className="items-center rounded-2xl bg-sky-500 py-4"
          >
            <Text className="text-base font-semibold text-slate-950">
              Prueba manual del Overlay Asistente
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.push("/enroll")}
            className="items-center rounded-2xl border border-slate-700 bg-[#0F1420] py-3.5"
          >
            <Text className="text-sm font-semibold text-slate-100">
              Enrolamiento de Voz (5 frases · owner_embedding.bin)
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </StyledSafeAreaView>
  );
}
