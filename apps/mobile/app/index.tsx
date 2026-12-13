import React, { useCallback, useEffect, useState } from "react";
import {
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
import { useResolveClassNames, withUniwind } from "uniwind";
import {
  addAudioLevelListener,
  getStatus,
  isDefaultAssistant,
  isVoiceEngineAvailable,
  openAssistantSettings,
  startService,
  stopService,
  type VoiceEngineStatus,
} from "@indroic-voice/voice-engine";
import { VoiceOrb } from "@/components/VoiceOrb";
import {
  loadClientSettings,
  saveClientSettings,
} from "@/services/secureConfig";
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
  const listeningColor = useResolveClassNames("bg-listening");
  const offTrackColor = useResolveClassNames("bg-surface-low");
  const thumbOnColor = useResolveClassNames("bg-ink");
  const thumbOffColor = useResolveClassNames("bg-muted");

  const [engineStatus, setEngineStatus] = useState<VoiceEngineStatus | null>(
    null
  );
  const [defaultAssistant, setDefaultAssistant] = useState(false);
  const [assistantBusy, setAssistantBusy] = useState(false);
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

      if (isVoiceEngineAvailable()) {
        try {
          setDefaultAssistant(await isDefaultAssistant());
        } catch {
          setDefaultAssistant(false);
        }
      }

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
        if (report.status === "down") {
          setConnection({
            status: "offline",
            message: "La API respondió pero se reporta caída (down).",
          });
        } else {
          setConnection({
            status: "online",
            message: `API operativa (${report.status})`,
          });
        }
      } catch (err) {
        setConnection({
          status: "offline",
          message: err instanceof Error ? err.message : "Servidor inaccesible",
        });
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : "No se pudo consultar el motor vocal."
      );
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshState();
    }, [refreshState])
  );

  useEffect(() => {
    const subscription = addAudioLevelListener((event) => {
      setAudioLevel(event.level);
    });
    return () => subscription.remove();
  }, []);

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
        if (!isVoiceEngineAvailable()) {
          throw new Error(
            "El motor nativo solo está disponible en un build Android."
          );
        }
        await startService();
      } else {
        await stopService();
        setAudioLevel(0);
      }
      await saveClientSettings({ continuousListeningEnabled: nextValue });
      const updated = await getStatus();
      setEngineStatus(updated);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : "Error cambiando el estado del servicio."
      );
    } finally {
      setServiceBusy(false);
    }
  };

  const handleActivateAssistant = async () => {
    setAssistantBusy(true);
    setErrorBanner(null);
    try {
      const opened = await openAssistantSettings();
      if (!opened) {
        throw new Error(
          "Este dispositivo no expone los ajustes de asistente digital."
        );
      }
      setTimeout(() => {
        void refreshState();
      }, 800);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "No se pudo abrir los ajustes."
      );
    } finally {
      setAssistantBusy(false);
    }
  };

  const openAssistant = (view: "compact" | "expanded" | "liveVoice") => {
    router.push({
      pathname: "/assistant",
      params: { trigger: "manual", view },
    });
  };

  const isRunning = engineStatus?.running ?? false;

  return (
    <StyledSafeAreaView className="flex-1 bg-void">
      <ScrollView
        className="minimal-scroll flex-1"
        contentContainerClassName="gap-4 px-4 pb-12 pt-4"
        showsVerticalScrollIndicator={false}
      >
        <View className="flex-row items-center justify-between">
          <View>
            <Text className="text-xs font-semibold uppercase tracking-widest text-muted">
              Hermes Voice Ecosystem
            </Text>
            <Text className="mt-1 text-2xl font-bold text-ink">
              Indroic Voice
            </Text>
          </View>
          <Pressable
            onPress={() => router.push("/settings")}
            className="rounded-full border border-line bg-surface-low px-3.5 py-2"
          >
            <Text className="text-sm font-medium text-ink">Ajustes</Text>
          </Pressable>
        </View>

        <View className="items-center gap-3 rounded-[1.625rem] border border-line bg-glass p-5">
          <VoiceOrb
            audioLevel={isRunning ? audioLevel : 0}
            mode={isRunning ? "listening" : "idle"}
            size={104}
          />
          <View className="items-center gap-1">
            <Text className="text-base font-semibold text-ink">
              Asistente Nativo Android
            </Text>
            <Text className="text-center text-xs leading-5 text-muted">
              {defaultAssistant
                ? "Indroic Voice es tu asistente digital predeterminado."
                : "Invócalo por gesto o botón, sin micrófono siempre abierto."}
            </Text>
          </View>

          {!defaultAssistant ? (
            <Pressable
              disabled={assistantBusy}
              onPress={() => void handleActivateAssistant()}
              className="w-full items-center rounded-full bg-listening py-3"
            >
              <Text className="text-sm font-semibold text-void">
                {assistantBusy
                  ? "Abriendo ajustes..."
                  : "Configurar como asistente predeterminado"}
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => openAssistant("compact")}
            className="w-full items-center rounded-full bg-listening py-3.5"
          >
            <Text className="text-sm font-semibold text-void">
              Abrir asistente
            </Text>
          </Pressable>

          <View className="w-full flex-row gap-2">
            <Pressable
              onPress={() => openAssistant("expanded")}
              className="flex-1 items-center rounded-full border border-line bg-surface-low py-3"
            >
              <Text className="text-xs font-semibold text-ink">Chat</Text>
            </Pressable>
            <Pressable
              onPress={() => openAssistant("liveVoice")}
              className="flex-1 items-center rounded-full border border-thinking-border bg-thinking-glow py-3"
            >
              <Text className="text-xs font-semibold text-thinking">
                Voz en vivo
              </Text>
            </Pressable>
          </View>
        </View>

        {errorBanner ? (
          <View className="rounded-[1.625rem] border border-error-border bg-error-glow p-3.5">
            <Text className="text-sm text-error">{errorBanner}</Text>
          </View>
        ) : null}

        <View className="gap-3 rounded-[1.625rem] border border-line bg-glass p-4">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2.5">
              <View
                className={`h-2.5 w-2.5 rounded-full ${
                  connection.status === "online"
                    ? "bg-speaking"
                    : connection.status === "checking"
                      ? "bg-thinking"
                      : "bg-error"
                }`}
              />
              <Text className="text-base font-semibold text-ink">
                Conexión con la API
              </Text>
            </View>
            <Pressable
              onPress={() => void refreshState()}
              className="rounded-full bg-surface-low px-3 py-1.5"
            >
              <Text className="text-xs font-medium text-listening">
                Reprobar
              </Text>
            </Pressable>
          </View>
          <Text className="text-xs text-muted">{connection.message}</Text>
          <Text className="text-xs text-faint">
            {session.status === "loading"
              ? "Comprobando sesión Darwin..."
              : session.status === "authenticated"
                ? `Sesión: ${session.me.email ?? session.me.username ?? session.me.actor_id}`
                : "Sin sesión Darwin ni Bearer Token manual"}
          </Text>
        </View>

        <View className="gap-3 rounded-[1.625rem] border border-line bg-glass p-4">
          <View className="flex-row items-center justify-between">
            <View className="flex-1 pr-3">
              <Text className="text-base font-semibold text-ink">
                Escucha continua (opcional)
              </Text>
              <Text className="mt-0.5 text-xs leading-5 text-muted">
                "Hey Indroic" en segundo plano. Apagada por defecto; consume
                batería y mantiene el indicador de micrófono visible.
              </Text>
            </View>
            <Switch
              value={isRunning}
              onValueChange={(next) => void handleToggleService(next)}
              trackColor={{
                false: offTrackColor.backgroundColor,
                true: listeningColor.backgroundColor,
              }}
              thumbColor={
                isRunning
                  ? thumbOnColor.backgroundColor
                  : thumbOffColor.backgroundColor
              }
            />
          </View>

          <View className="flex-row flex-wrap gap-2">
            <View className="rounded-full bg-surface-low px-3 py-1">
              <Text className="text-xs text-muted">
                Perfil vocal:{" "}
                {engineStatus?.hasOwnerProfile ? "Enrolado" : "Pendiente"}
              </Text>
            </View>
            <View className="rounded-full bg-surface-low px-3 py-1">
              <Text className="text-xs text-muted">
                Umbral: {(engineStatus?.similarityThreshold ?? 0.65).toFixed(2)}
              </Text>
            </View>
            <View className="rounded-full bg-surface-low px-3 py-1">
              <Text className="text-xs text-muted">
                Motor nativo:{" "}
                {isVoiceEngineAvailable()
                  ? engineStatus?.abi ?? "arm64-v8a"
                  : "Expo Go / Dev"}
              </Text>
            </View>
          </View>
        </View>

        <View className="flex-row gap-2">
          <Pressable
            onPress={() => router.push("/settings")}
            className="flex-1 items-center rounded-full border border-line bg-surface-low py-3.5"
          >
            <Text className="text-sm font-semibold text-ink">
              Servidor y voz
            </Text>
          </Pressable>
          <Pressable
            onPress={() => router.push("/enroll")}
            className="flex-1 items-center rounded-full border border-line bg-surface-low py-3.5"
          >
            <Text className="text-sm font-semibold text-ink">
              Enrolamiento
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </StyledSafeAreaView>
  );
}
