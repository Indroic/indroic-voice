# PLAN.md — Hoja de Ruta de Indroic Voice (4 Fases)

## Fase 1: Fundación del Monorepo, Contratos Compartidos y Puente API
- [x] Configurar monorepo con **Turborepo** (`turbo.json`) y **pnpm workspaces** (`pnpm-workspace.yaml`).
- [x] Implementar `@indroic-voice/shared` con tipos TypeScript estrictos (los contratos HTTP/SSE migraron al SDK HeyAPI en la Fase 3.5).
- [x] Implementar `apps/api`: puente HTTP + SSE hacia Hermes (reescrito en Python + Darwin en la Fase 3.5).
- [x] Dejar preparado el placeholder `apps/desktop` para el futuro cliente ligero en Linux (CachyOS).
- [x] Añadir tests unitarios y de contrato verificables vía `pnpm turbo run typecheck test`.

## Fase 2: App Android (Expo + Uniwind + Reanimated) y Modo Asistente Overlay
- [x] Configurar `apps/mobile` con Expo, TypeScript estricto, **Expo Router**, **Uniwind** (Tailwind v4 para React Native) y **react-native-reanimated**.
- [x] Implementar Config Plugin de Expo (`withIndroicVoiceAndroid`) para `npx expo prebuild --platform android`:
  - Tema transparente (`@style/Theme.Transparent`) y registro `android.intent.action.ASSIST`.
  - Permisos de micrófono, servicio en primer plano y overlay (`RECORD_AUDIO`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE`, `SYSTEM_ALERT_WINDOW`).
  - Restricción estricta de ABI a `arm64-v8a` (`abiFilters`).
- [x] Implementar las 4 pantallas en TypeScript:
  - `/` (Dashboard: interruptor del servicio, estado de conexión y prueba manual).
  - `/assistant` (Overlay flotante sobre cualquier app con orbe reactivo, streaming SSE y TTS con `expo-speech`).
  - `/enroll` (Enrolamiento guiado de 5 frases en WAV PCM 16kHz mono, generación de `owner_embedding.bin`, slider de umbral 0.50–0.85 y prueba en vivo con puntaje de similitud, incluyendo descartes).
  - `/settings` (URL del servidor, sesión Darwin en `expo-secure-store`, umbral biométrico y toggle TTS).

## Fase 3: Módulo Nativo `voice-engine` (Kotlin + `sherpa-onnx` arm64-v8a) y Biometría Local
- [x] Crear el módulo Expo Modules API en `apps/mobile/modules/voice-engine` encapsulado en Kotlin.
- [x] Implementar `VoiceTriggerService` (ForegroundService) con captura PCM 16000Hz mono de bajo consumo, medidor de nivel (`onAudioLevel`) y buffer circular en memoria de 2.5s para verificación de locutor.
- [x] Implementar `SpeakerProfileStore` (`owner_embedding.bin`, promedio normalizado L2 de muestras y similitud del coseno con umbral por defecto `0.65`) y descarte silencioso cuando no coincide la voz del propietario, con evento de diagnóstico `onWakeWordRejected` para calibrar `/enroll`.
- [x] Implementar `SherpaOnnxPipeline` listo para enlazar `KeywordSpotter` y `SpeakerEmbeddingExtractor` con `sherpa-onnx-arm64.aar` y los modelos `.onnx` (constructores/config robustos vía reflexión y remuestreo a 16kHz).
- [x] Añadir `apps/mobile/scripts/download-models.sh` para descargar el modelo KWS y el de Speaker Verification (`wespeaker`/`3dspeaker`) en `assets/models/`, manteniendo los `.onnx` fuera de Git.
- [ ] Descargar/empaquetar los pesos `.onnx` definitivos (wake word + `3dspeaker`/`wespeaker`), validar métricas reales de tasa de falsos positivos/negativos en dispositivo físico Android `arm64-v8a` y calibrar el umbral óptimo.

## Fase 3.5: Migración de la API a Python + HexCore/Darwin y SDK tipado
- [x] Reescribir `apps/api` en **Python 3.15 + FastAPI + HexCore** (SQLAlchemy/Alembic, configuración CORS segura y `ServerConfig`).
- [x] Integrar **Darwin** para identidad: sign-in/sign-out/refresh/me, Bearer para móvil, sign-up público desactivado por defecto y arranque productivo con clave persistente/cache compartido.
- [x] Implementar `POST /v1/voice/chat` autenticado con SSE tipado (`token`, `status`, `done`, `error`), rate limit por sujeto/IP y adaptador Hermes (`mock`/`http`/`command`).
- [x] Exportar `openapi.json` sin base de datos y generar `@indroic-voice/api-sdk` con **HeyAPI** (SSE incluido, sin Zod).
- [x] Retirar Zod y contratos HTTP duplicados de `@indroic-voice/shared` (solo constantes/tipos locales).
- [x] Migrar `apps/mobile` a Darwin (`expo-secure-store` + `BearerTransport` + `isSessionDead`), sesión React (`useSyncExternalStore`), captura rápida por voz (`SpeechRecognizer` nativo + `onAudioLevel` en `/assistant`) y streaming SSE tipado vía `@indroic-voice/api-sdk`.
- [ ] Validar el flujo completo en dispositivo físico: sign-in Darwin, refresh a los 120 s, reconexión SSE y TTS; documentar la latencia real.

## Fase 4: CI/CD en GitHub Actions, Captura de Voz Completa y Cliente Desktop (CachyOS)
- [x] Configurar `.github/workflows/build-apk.yml` con caché de `pnpm`, `turbo` y Gradle para ejecutar `expo prebuild --platform android` y compilar el APK `arm64-v8a` en GitHub Actions sin cargar el VPS.
- [ ] Integrar envío opcional de audio grabado post-wake-word (VAD / STT local o remoto) en `/assistant` además de transcripción directa, con soporte para firma Release (keystore en GitHub Secrets).
- [ ] Desarrollar `apps/desktop` para Linux (CachyOS / Wayland / PipeWire) reutilizando `@indroic-voice/shared`, `sherpa-onnx` nativo para x86_64 y atajo global de overlay.
- [ ] Pruebas end-to-end de latencia (wake word -> verificación biométrica -> streaming SSE -> TTS < 1.5s al primer token hablado).
