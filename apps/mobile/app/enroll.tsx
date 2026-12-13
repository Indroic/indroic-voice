import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useResolveClassNames, withUniwind } from "uniwind";
import {
  AudioModule,
  useAudioStream,
  type AudioStreamBuffer,
} from "expo-audio";
import {
  DEFAULT_SIMILARITY_THRESHOLD,
  ENROLLMENT_PHRASES,
  REQUIRED_ENROLLMENT_SAMPLES,
} from "@indroic-voice/shared";
import {
  addAudioLevelListener,
  addWakeWordRejectedListener,
  addWakeWordVerifiedListener,
  enrollVoiceSample,
  getStatus,
  resetEnrollment,
  saveVoiceProfile,
  setSimilarityThreshold,
  startService,
  stopService,
} from "@indroic-voice/voice-engine";
import { ThresholdSlider } from "@/components/ThresholdSlider";
import { VoiceOrb } from "@/components/VoiceOrb";
import {
  loadClientSettings,
  saveClientSettings,
} from "@/services/secureConfig";

const STREAM_SAMPLE_RATE = 16000;
const LIVE_TEST_MIN_THRESHOLD = 0.5;
const LIVE_TEST_MAX_THRESHOLD = 0.85;

const StyledSafeAreaView = withUniwind(SafeAreaView);

export default function EnrollScreen() {
  const accentColor = useResolveClassNames("text-listening");

  const [stepIndex, setStepIndex] = useState(0);
  const [recording, setRecording] = useState(false);
  const [pendingSamples, setPendingSamples] = useState(0);
  const [completedSamples, setCompletedSamples] = useState(0);
  const [profileSaved, setProfileSaved] = useState(false);
  const [threshold, setThreshold] = useState(DEFAULT_SIMILARITY_THRESHOLD);
  const [audioLevel, setAudioLevel] = useState(0);
  const [serviceRunning, setServiceRunning] = useState(false);
  const [serviceBusy, setServiceBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [liveCheck, setLiveCheck] = useState<string>(
    "Activa la prueba en vivo y di tu wake word para ver el puntaje de similitud."
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  const lastBufferLevelMs = useRef(0);
  const recordingUriRef = useRef<string | null>(null);

  const handleBuffer = useCallback((buffer: AudioStreamBuffer) => {
    const now = Date.now();
    if (now - lastBufferLevelMs.current < 60) return;
    lastBufferLevelMs.current = now;

    const pcm = new Int16Array(buffer.data);
    if (pcm.length === 0) return;
    let sumSq = 0;
    for (let i = 0; i < pcm.length; i += 1) {
      const sample = (pcm[i] ?? 0) / 32768;
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / pcm.length);
    setAudioLevel(Math.max(0, Math.min(1, rms * 4)));
  }, []);

  const { stream } = useAudioStream({
    sampleRate: STREAM_SAMPLE_RATE,
    channels: 1,
    encoding: "int16",
    onBuffer: handleBuffer,
  });

  useEffect(() => {
    void Promise.all([loadClientSettings(), getStatus()]).then(
      ([cfg, status]) => {
        setThreshold(cfg.similarityThreshold);
        setProfileSaved(status.hasOwnerProfile);
        setPendingSamples(status.pendingSamples);
        setCompletedSamples(status.pendingSamples);
        setStepIndex(
          Math.min(status.pendingSamples, REQUIRED_ENROLLMENT_SAMPLES - 1)
        );
        setServiceRunning(status.running);
      }
    );

    const levelSub = addAudioLevelListener((event) =>
      setAudioLevel(event.level)
    );
    const verifiedSub = addWakeWordVerifiedListener((event) => {
      setLiveCheck(
        `Verificado: "${event.keyword}" · similitud ${event.similarity.toFixed(
          3
        )} ≥ umbral ${event.threshold.toFixed(2)}`
      );
    });
    const rejectedSub = addWakeWordRejectedListener((event) => {
      setLiveCheck(
        `Descartado: "${event.keyword}" · similitud ${event.similarity.toFixed(
          3
        )} < umbral ${event.threshold.toFixed(
          2
        )} (no abre el overlay)`
      );
    });

    return () => {
      levelSub.remove();
      verifiedSub.remove();
      rejectedSub.remove();
      stream.stop();
    };
  }, []);

  const currentPhrase =
    ENROLLMENT_PHRASES[stepIndex] ?? ENROLLMENT_PHRASES[0] ?? "";

  const requestMicrophonePermission = async (): Promise<boolean> => {
    const perm = await AudioModule.requestRecordingPermissionsAsync();
    if (!perm.granted) return false;

    if (
      Platform.OS === "android" &&
      Platform.Version >= 33 &&
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
    ) {
      await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
      ).catch(() => undefined);
    }
    return true;
  };

  const stopLiveService = async () => {
    if (!serviceRunning) return;
    await stopService();
    setServiceRunning(false);
  };

  const handleRecordToggle = async () => {
    setFeedback(null);
    try {
      if (!recording) {
        await stopLiveService();

        const granted = await requestMicrophonePermission();
        if (!granted) {
          setFeedback("Necesitas conceder permiso de micrófono.");
          return;
        }

        await stream.start();
        const { uri } = await stream.startFileRecordingAsync({ format: "wav" });
        recordingUriRef.current = uri;
        setRecording(true);
        setFeedback("Grabando en WAV 16kHz mono. Di la frase y pulsa Detener.");
      } else {
        setRecording(false);
        const result = await stream.stopFileRecordingAsync();
        stream.stop();
        const uri = result.uri || recordingUriRef.current;
        recordingUriRef.current = null;

        if (!uri) {
          setFeedback("No se pudo obtener el archivo grabado.");
          return;
        }

        const res = await enrollVoiceSample(uri);
        setPendingSamples(res.sampleCount);
        setCompletedSamples(res.sampleCount);
        setFeedback(
          `Muestra ${res.sampleCount}/${REQUIRED_ENROLLMENT_SAMPLES} procesada (${res.durationMs}ms, dim=${res.embeddingDim}).`
        );
        if (stepIndex + 1 < REQUIRED_ENROLLMENT_SAMPLES) {
          setStepIndex(stepIndex + 1);
        }
      }
    } catch (err) {
      setRecording(false);
      recordingUriRef.current = null;
      try {
        stream.stop();
      } catch {
        // El stream ya pudo haberse detenido.
      }
      setFeedback(
        err instanceof Error
          ? err.message
          : "Error grabando la muestra vocal."
      );
    }
  };

  const handleSaveProfile = async () => {
    setFeedback(null);
    setSaving(true);
    try {
      const res = await saveVoiceProfile();
      setProfileSaved(true);
      setPendingSamples(0);
      setFeedback(
        `Perfil biométrico guardado (${res.sampleCount} muestras, dim=${res.embeddingDim}) en owner_embedding.bin.`
      );
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : "No se pudo guardar el perfil."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetEnrollment = async () => {
    try {
      await resetEnrollment();
    } catch {
      // Si el módulo nativo no está disponible, la UI se reinicia igualmente.
    }
    setPendingSamples(0);
    setCompletedSamples(0);
    setStepIndex(0);
    setFeedback(
      "Puedes volver a grabar las 5 frases y guardar un nuevo owner_embedding.bin."
    );
  };

  const handleThresholdChange = async (value: number) => {
    setThreshold(value);
    await Promise.all([
      setSimilarityThreshold(value),
      saveClientSettings({ similarityThreshold: value }),
    ]);
  };

  const handleToggleLiveTest = async () => {
    setFeedback(null);

    if (serviceRunning) {
      setServiceBusy(true);
      try {
        await stopService();
        setServiceRunning(false);
        setLiveCheck("Prueba en vivo detenida.");
      } catch (err) {
        setFeedback(
          err instanceof Error
            ? err.message
            : "No se pudo detener el servicio."
        );
      } finally {
        setServiceBusy(false);
      }
      return;
    }

    if (recording) {
      setFeedback(
        "Detén la grabación actual antes de activar la prueba en vivo."
      );
      return;
    }
    if (!profileSaved) {
      setFeedback(
        "Genera owner_embedding.bin con las 5 muestras antes de probar la detección."
      );
      return;
    }

    setServiceBusy(true);
    try {
      const granted = await requestMicrophonePermission();
      if (!granted) {
        setFeedback("Necesitas conceder permiso de micrófono.");
        return;
      }
      await startService();
      setServiceRunning(true);
      setLiveCheck(
        "Escuchando en segundo plano. Di tu wake word para medir la similitud."
      );
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : "No se pudo iniciar el servicio."
      );
    } finally {
      setServiceBusy(false);
    }
  };

  const canSaveProfile = pendingSamples >= REQUIRED_ENROLLMENT_SAMPLES;

  return (
    <StyledSafeAreaView className="flex-1 bg-void" edges={["bottom"]}>
      <ScrollView
        className="minimal-scroll flex-1"
        contentContainerClassName="gap-4 px-4 pb-12 pt-4"
        showsVerticalScrollIndicator={false}
      >
        <View className="gap-4 rounded-[1.625rem] border border-line bg-glass p-4">
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-semibold uppercase tracking-wider text-listening">
              Frase {Math.min(stepIndex + 1, REQUIRED_ENROLLMENT_SAMPLES)} de{" "}
              {REQUIRED_ENROLLMENT_SAMPLES}
            </Text>
            <Text className="text-xs text-muted">
              {completedSamples}/{REQUIRED_ENROLLMENT_SAMPLES} muestras
            </Text>
          </View>

          <View className="flex-row gap-1.5">
            {Array.from({ length: REQUIRED_ENROLLMENT_SAMPLES }).map((_, i) => (
              <View
                key={i}
                className={`h-1.5 flex-1 rounded-full ${
                  i < completedSamples ? "bg-listening" : "bg-surface-low"
                }`}
              />
            ))}
          </View>

          <Text className="text-lg font-semibold leading-7 text-ink">
            “{currentPhrase}”
          </Text>

          <View className="items-center">
            <VoiceOrb
              audioLevel={recording ? Math.max(0.25, audioLevel) : audioLevel}
              mode={recording ? "listening" : "idle"}
              size={88}
            />
          </View>

          <Pressable
            onPress={() => void handleRecordToggle()}
            className={`items-center rounded-full py-3.5 ${
              recording ? "bg-error" : "bg-listening"
            }`}
          >
            <Text className="text-sm font-semibold text-void">
              {recording
                ? "Detener y procesar muestra"
                : "Grabar esta frase (WAV 16kHz mono)"}
            </Text>
          </Pressable>

          {canSaveProfile ? (
            <Pressable
              disabled={saving}
              onPress={() => void handleSaveProfile()}
              className="items-center rounded-full bg-speaking py-3.5"
            >
              <Text className="text-sm font-semibold text-void">
                {saving ? "Guardando perfil..." : "Generar owner_embedding.bin"}
              </Text>
            </Pressable>
          ) : null}

          {profileSaved ? (
            <View className="flex-row items-center justify-between rounded-2xl border border-speaking-border bg-speaking-glow px-3.5 py-2.5">
              <Text className="flex-1 pr-3 text-xs leading-5 text-speaking">
                Perfil activo: las 5 muestras se promediaron con normalización
                L2.
              </Text>
              <Pressable onPress={() => void handleResetEnrollment()}>
                <Text className="text-xs font-semibold text-speaking">
                  Regrabar
                </Text>
              </Pressable>
            </View>
          ) : null}

          {feedback ? (
            <Text className="text-xs leading-5 text-listening">
              {feedback}
            </Text>
          ) : null}
        </View>

        <View className="rounded-[1.625rem] border border-line bg-glass p-4">
          <ThresholdSlider
            value={threshold}
            onChange={(value) => void handleThresholdChange(value)}
            min={LIVE_TEST_MIN_THRESHOLD}
            max={LIVE_TEST_MAX_THRESHOLD}
          />

          <Pressable
            disabled={serviceBusy}
            onPress={() => void handleToggleLiveTest()}
            className={`mt-5 items-center rounded-full py-3.5 ${
              serviceRunning ? "bg-error" : "bg-listening"
            }`}
          >
            {serviceBusy ? (
              <ActivityIndicator color={accentColor.color} />
            ) : (
              <Text className="text-sm font-semibold text-void">
                {serviceRunning
                  ? "Detener prueba en vivo"
                  : "Activar prueba en vivo"}
              </Text>
            )}
          </Pressable>

          <View className="mt-4 rounded-2xl border border-line bg-surface-low p-3.5">
            <View className="flex-row items-center justify-between">
              <Text className="text-xs font-semibold uppercase tracking-wider text-muted">
                Prueba en vivo
              </Text>
              <Text
                className={`text-xs font-medium ${
                  profileSaved ? "text-speaking" : "text-thinking"
                }`}
              >
                {profileSaved ? "Perfil activo" : "Sin perfil"}
              </Text>
            </View>
            <Text className="mt-1.5 text-xs leading-5 text-ink">
              {liveCheck}
            </Text>
            <Text className="mt-2 text-xs text-faint">
              Umbral actual: {threshold.toFixed(2)} · el puntaje se muestra
              incluso cuando la voz se descarta.
            </Text>
          </View>
        </View>
      </ScrollView>
    </StyledSafeAreaView>
  );
}
