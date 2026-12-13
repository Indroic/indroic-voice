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
import { withUniwind } from "uniwind";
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
        setStepIndex(Math.min(status.pendingSamples, REQUIRED_ENROLLMENT_SAMPLES - 1));
        setServiceRunning(status.running);
      }
    );

    const levelSub = addAudioLevelListener((evt) => setAudioLevel(evt.level));
    const verifiedSub = addWakeWordVerifiedListener((evt) => {
      setLiveCheck(
        `Verificado: "${evt.keyword}" · similitud ${evt.similarity.toFixed(3)} ≥ umbral ${evt.threshold.toFixed(2)}`
      );
    });
    const rejectedSub = addWakeWordRejectedListener((evt) => {
      setLiveCheck(
        `Descartado: "${evt.keyword}" · similitud ${evt.similarity.toFixed(3)} < umbral ${evt.threshold.toFixed(2)} (no abre el overlay)`
      );
    });

    return () => {
      levelSub.remove();
      verifiedSub.remove();
      rejectedSub.remove();
      stream.stop();
    };
    // El stream se recrea solo si cambian sampleRate/channels/encoding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        // El servicio de escucha también usa el micrófono: se detiene para grabar limpio.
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
        err instanceof Error ? err.message : "Error grabando la muestra vocal."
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
          err instanceof Error ? err.message : "No se pudo detener el servicio."
        );
      } finally {
        setServiceBusy(false);
      }
      return;
    }

    if (recording) {
      setFeedback("Detén la grabación actual antes de activar la prueba en vivo.");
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
    <StyledSafeAreaView
      className="flex-1 bg-[#07090F]"
      style={{ flex: 1, backgroundColor: "#07090F" }}
      edges={["bottom"]}
    >
      <ScrollView
        className="flex-1 px-5"
        contentContainerStyle={{ paddingTop: 16, paddingBottom: 40 }}
      >
        {/* Progreso de las 5 frases */}
        <View className="mb-4 rounded-2xl border border-slate-800 bg-[#0F1420] p-4">
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-semibold uppercase tracking-wider text-sky-400">
              Frase {Math.min(stepIndex + 1, REQUIRED_ENROLLMENT_SAMPLES)} de{" "}
              {REQUIRED_ENROLLMENT_SAMPLES}
            </Text>
            <Text className="text-xs text-slate-400">
              {completedSamples}/{REQUIRED_ENROLLMENT_SAMPLES} muestras
            </Text>
          </View>

          <View className="mt-2.5 flex-row gap-1.5">
            {Array.from({ length: REQUIRED_ENROLLMENT_SAMPLES }).map((_, i) => (
              <View
                key={i}
                className={`h-1.5 flex-1 rounded-full ${
                  i < completedSamples ? "bg-sky-400" : "bg-slate-800"
                }`}
              />
            ))}
          </View>

          <Text className="mt-4 text-lg font-semibold leading-7 text-slate-50">
            “{currentPhrase}”
          </Text>

          <View className="my-4 items-center">
            <VoiceOrb
              audioLevel={recording ? Math.max(0.25, audioLevel) : audioLevel}
              mode={recording ? "listening" : "idle"}
              size={88}
            />
          </View>

          <Pressable
            onPress={() => void handleRecordToggle()}
            className={`items-center rounded-xl py-3.5 ${
              recording ? "bg-rose-500" : "bg-sky-500"
            }`}
          >
            <Text className="text-sm font-semibold text-slate-950">
              {recording
                ? "Detener y procesar muestra"
                : "Grabar esta frase (WAV 16kHz mono)"}
            </Text>
          </Pressable>

          {canSaveProfile ? (
            <Pressable
              disabled={saving}
              onPress={() => void handleSaveProfile()}
              className="mt-3 items-center rounded-xl bg-emerald-400 py-3.5"
            >
              <Text className="text-sm font-semibold text-slate-950">
                {saving ? "Guardando perfil..." : "Generar owner_embedding.bin"}
              </Text>
            </Pressable>
          ) : null}

          {profileSaved ? (
            <View className="mt-3 flex-row items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-3.5 py-2.5">
              <Text className="flex-1 pr-3 text-xs leading-5 text-emerald-200">
                Perfil activo: las 5 muestras se promediaron con normalización L2.
              </Text>
              <Pressable onPress={() => void handleResetEnrollment()}>
                <Text className="text-xs font-semibold text-emerald-300">
                  Regrabar
                </Text>
              </Pressable>
            </View>
          ) : null}

          {feedback ? (
            <Text className="mt-3 text-xs leading-5 text-sky-300">
              {feedback}
            </Text>
          ) : null}
        </View>

        {/* Umbral biométrico + prueba en vivo */}
        <View className="rounded-2xl border border-slate-800 bg-[#0F1420] p-4">
          <ThresholdSlider
            value={threshold}
            onChange={(val) => void handleThresholdChange(val)}
            min={LIVE_TEST_MIN_THRESHOLD}
            max={LIVE_TEST_MAX_THRESHOLD}
          />

          <Pressable
            disabled={serviceBusy}
            onPress={() => void handleToggleLiveTest()}
            className={`mt-5 items-center rounded-xl py-3.5 ${
              serviceRunning ? "bg-rose-500" : "bg-sky-500"
            }`}
          >
            {serviceBusy ? (
              <ActivityIndicator color="#0F1420" />
            ) : (
              <Text className="text-sm font-semibold text-slate-950">
                {serviceRunning
                  ? "Detener prueba en vivo"
                  : "Activar prueba en vivo"}
              </Text>
            )}
          </Pressable>

          <View className="mt-4 rounded-xl border border-slate-800 bg-[#07090F] p-3.5">
            <View className="flex-row items-center justify-between">
              <Text className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Prueba en vivo
              </Text>
              <Text
                className={`text-xs font-medium ${
                  profileSaved ? "text-emerald-300" : "text-amber-300"
                }`}
              >
                {profileSaved ? "Perfil activo" : "Sin perfil"}
              </Text>
            </View>
            <Text className="mt-1.5 text-xs leading-5 text-slate-200">
              {liveCheck}
            </Text>
            <Text className="mt-2 text-xs text-slate-500">
              Umbral actual: {threshold.toFixed(2)} · el puntaje se muestra incluso
              cuando la voz se descarta.
            </Text>
          </View>
        </View>
      </ScrollView>
    </StyledSafeAreaView>
  );
}
