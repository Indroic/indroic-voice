import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  AudioModule,
  RecordingPresets,
  useAudioRecorder,
} from "expo-audio";
import {
  DEFAULT_SIMILARITY_THRESHOLD,
  ENROLLMENT_PHRASES,
  REQUIRED_ENROLLMENT_SAMPLES,
} from "@indroic-voice/shared";
import {
  addAudioLevelListener,
  addWakeWordVerifiedListener,
  enrollVoiceSample,
  getStatus,
  saveVoiceProfile,
  setSimilarityThreshold,
} from "@indroic-voice/voice-engine";
import { ThresholdSlider } from "@/components/ThresholdSlider";
import { VoiceOrb } from "@/components/VoiceOrb";
import {
  loadClientSettings,
  saveClientSettings,
} from "@/services/secureConfig";

export default function EnrollScreen() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const [stepIndex, setStepIndex] = useState(0);
  const [recording, setRecording] = useState(false);
  const [completedSamples, setCompletedSamples] = useState(0);
  const [profileSaved, setProfileSaved] = useState(false);
  const [threshold, setThreshold] = useState(DEFAULT_SIMILARITY_THRESHOLD);
  const [audioLevel, setAudioLevel] = useState(0);
  const [liveCheck, setLiveCheck] = useState<string>(
    "Di tu wake word cuando el servicio esté activo para ver la similitud en vivo."
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([loadClientSettings(), getStatus()]).then(
      ([cfg, status]) => {
        setThreshold(cfg.similarityThreshold);
        setProfileSaved(status.hasOwnerProfile);
        setCompletedSamples(status.pendingSamples);
      }
    );

    const levelSub = addAudioLevelListener((evt) => setAudioLevel(evt.level));
    const wakeSub = addWakeWordVerifiedListener((evt) => {
      setLiveCheck(
        `Verificado: "${evt.keyword}" · similitud ${evt.similarity.toFixed(2)} (umbral ${evt.threshold.toFixed(2)})`
      );
    });

    return () => {
      levelSub.remove();
      wakeSub.remove();
    };
  }, []);

  const currentPhrase =
    ENROLLMENT_PHRASES[stepIndex] ?? ENROLLMENT_PHRASES[0] ?? "";

  const handleRecordToggle = async () => {
    setFeedback(null);
    try {
      if (!recording) {
        const perm = await AudioModule.requestRecordingPermissionsAsync();
        if (!perm.granted) {
          setFeedback("Necesitas conceder permiso de micrófono.");
          return;
        }
        await recorder.prepareToRecordAsync();
        recorder.record();
        setRecording(true);
      } else {
        await recorder.stop();
        setRecording(false);
        const uri = recorder.uri;
        if (!uri) {
          setFeedback("No se pudo obtener el archivo grabado.");
          return;
        }
        const res = await enrollVoiceSample(uri);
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
      setFeedback(
        err instanceof Error ? err.message : "Error grabando la muestra vocal."
      );
    }
  };

  const handleSaveProfile = async () => {
    setFeedback(null);
    try {
      const res = await saveVoiceProfile();
      setProfileSaved(true);
      setFeedback(
        `Perfil biométrico guardado (${res.sampleCount} muestras, dim=${res.embeddingDim}) en owner_embedding.bin.`
      );
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : "No se pudo guardar el perfil."
      );
    }
  };

  const handleThresholdChange = async (value: number) => {
    setThreshold(value);
    await Promise.all([
      setSimilarityThreshold(value),
      saveClientSettings({ similarityThreshold: value }),
    ]);
  };

  return (
    <SafeAreaView className="flex-1 bg-[#07090F]" edges={["bottom"]}>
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
              {recording ? "Detener y procesar muestra" : "Grabar esta frase"}
            </Text>
          </Pressable>

          {completedSamples >= REQUIRED_ENROLLMENT_SAMPLES ? (
            <Pressable
              onPress={() => void handleSaveProfile()}
              className="mt-3 items-center rounded-xl bg-emerald-400 py-3.5"
            >
              <Text className="text-sm font-semibold text-slate-950">
                Generar owner_embedding.bin
              </Text>
            </Pressable>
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
          />

          <View className="mt-5 rounded-xl border border-slate-800 bg-[#07090F] p-3.5">
            <Text className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Prueba en vivo ({profileSaved ? "Perfil activo" : "Sin perfil"})
            </Text>
            <Text className="mt-1.5 text-xs leading-5 text-slate-200">
              {liveCheck}
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
