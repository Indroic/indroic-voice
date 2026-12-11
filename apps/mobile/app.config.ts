import type { ExpoConfig, ConfigContext } from "expo/config";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Indroic Voice",
  slug: "indroic-voice",
  version: "0.1.0",
  scheme: "indroicvoice",
  orientation: "portrait",
  userInterfaceStyle: "dark",
  android: {
    package: "com.indroic.voice",
    adaptiveIcon: {
      backgroundColor: "#07090F",
    },
    permissions: [
      "android.permission.RECORD_AUDIO",
      "android.permission.FOREGROUND_SERVICE",
      "android.permission.FOREGROUND_SERVICE_MICROPHONE",
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.POST_NOTIFICATIONS",
    ],
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    [
      "expo-audio",
      {
        microphonePermission:
          "Indroic Voice necesita acceso al micrófono para detectar tu wake word y verificar tu voz localmente.",
      },
    ],
    "./plugins/withIndroicVoiceAndroid",
  ],
  experiments: {
    typedRoutes: false,
  },
});
