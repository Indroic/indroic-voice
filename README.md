# Indroic Voice

Monorepo gestionado con **Turborepo** y **pnpm workspaces** para centralizar el ecosistema de asistente de voz personalizado conectado a **Hermes** (Android con biometría de voz local `sherpa-onnx`, puente HTTP+SSE y futuro cliente Linux/CachyOS).

## Arquitectura del Monorepo

```text
indroic-voice/
├── apps/
│   ├── mobile/                  # Cliente Android (Expo + Uniwind + Reanimated + Prebuild)
│   │   ├── app/                 # Pantallas Expo Router (/, /assistant, /enroll, /settings)
│   │   ├── modules/voice-engine/# Módulo nativo Kotlin (ForegroundService + sherpa-onnx arm64-v8a)
│   │   ├── plugins/             # Expo Config Plugin (Theme.Transparent, ASSIST, arm64-v8a)
│   │   └── src/                 # UI, SecureStore, SSE streaming, TTS
│   ├── api/                     # Puente ligero HTTP + SSE con Bearer Auth hacia Hermes
│   └── desktop/                 # Placeholder preparado para el cliente Linux (CachyOS)
├── packages/
│   └── shared/                  # Tipos TypeScript, esquemas Zod y contratos SSE compartidos
├── .github/workflows/
│   └── build-apk.yml            # CI/CD: prebuild + compilación APK arm64-v8a en GitHub Actions
├── PLAN.md                      # Hoja de ruta en 4 fases
├── pnpm-workspace.yaml
└── turbo.json
```

## Requisitos Previos

- **Node.js** `>= 22`
- **pnpm** `>= 10` (`corepack enable` o instalación global)
- Para compilar Android localmente (opcional; recomendado usar GitHub Actions): JDK 17 + Android SDK con `arm64-v8a`

## Comandos Principales (`pnpm` + `turbo`)

```bash
# Instalar todas las dependencias del workspace
pnpm install

# Compilar todos los paquetes compartidos y la API
pnpm build

# Verificación de tipos estricta en todo el monorepo
pnpm typecheck

# Ejecutar tests unitarios y de contrato
pnpm test

# Levantar el puente HTTP + SSE en local (desarrollo)
pnpm dev:api

# Iniciar Metro para desarrollo de la app móvil
pnpm dev:mobile

# Generar proyecto nativo Android (Expo Prebuild)
pnpm prebuild:android
```

## Descarga de Modelos `.onnx` y `sherpa-onnx` (`arm64-v8a`)

Los pesos `.onnx` y el binario `.aar` se excluyen de Git para mantener el repositorio liviano. Antes de compilar un APK con inferencia local activa, descarga los modelos ligeros con el script incluido:

```bash
# Desde la raíz del monorepo (KWS + Speaker Verification -> apps/mobile/assets/models/)
pnpm --filter @indroic-voice/mobile models:download

# o directamente
bash apps/mobile/scripts/download-models.sh
```

El script es idempotente y permite personalizar la wake word:

```bash
# Tokens BPE para el modelo KWS (por defecto "hola indroic")
WAKE_WORD_TOKENS="H ▁O ▁LA ▁IN D RO IC" bash apps/mobile/scripts/download-models.sh

# O usar un archivo de keywords ya tokenizado
KWS_KEYWORDS_FILE=./mi-keywords.txt bash apps/mobile/scripts/download-models.sh

# Forzar la redescarga
FORCE=1 bash apps/mobile/scripts/download-models.sh
```

Los archivos generados (`*.onnx`, `*.bin`, `tokens.txt`, `keywords.txt`) quedan ignorados por Git.

### 1. Librería nativa `sherpa-onnx` (solo `arm64-v8a`)

Descarga el release oficial de `sherpa-onnx` para Android (`arm64-v8a`) o compílalo únicamente para `arm64-v8a` y cópialo en:

```text
apps/mobile/modules/voice-engine/android/libs/sherpa-onnx-arm64.aar
```

Ejemplo rápido desde releases oficiales de `k2-fsa/sherpa-onnx`:

```bash
mkdir -p apps/mobile/modules/voice-engine/android/libs
# Sustituye <VERSION> por el tag deseado en https://github.com/k2-fsa/sherpa-onnx/releases
curl -L -o apps/mobile/modules/voice-engine/android/libs/sherpa-onnx-arm64.aar \
  "https://github.com/k2-fsa/sherpa-onnx/releases/download/<VERSION>/sherpa-onnx-<VERSION>.aar"
```

> El plugin de Expo (`withIndroicVoiceAndroid`) y `modules/voice-engine/android/build.gradle` aplican `abiFilters "arm64-v8a"` para empaquetar únicamente `arm64-v8a` en el APK final.

### 2. Modelo de Wake Word (Keyword Spotting — KWS)

Descarga un modelo compacto KWS (por ejemplo `sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01` o `sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01`) desde [k2-fsa/sherpa-onnx kws-models](https://github.com/k2-fsa/sherpa-onnx/releases/tag/kws-models) y coloca en `apps/mobile/assets/models/kws/`:

```bash
mkdir -p apps/mobile/assets/models/kws
# Archivos esperados:
# - encoder.onnx
# - decoder.onnx
# - joiner.onnx
# - tokens.txt
# - keywords.txt   (tu wake word personalizada, p. ej. "O L A I N D R O I C @hola indroic")
```

### 3. Modelo de Biometría de Voz (Speaker Verification)

Descarga un extractor de embeddings ligero (`wespeaker` o `3dspeaker`, ~6–28 MB) desde [k2-fsa/sherpa-onnx speaker-recongition-models](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models):

```bash
mkdir -p apps/mobile/assets/models/speaker

# Opción A (3D-Speaker CAM++ — recomendado por precisión/tamaño):
curl -L -o apps/mobile/assets/models/speaker/speaker_model.onnx \
  "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx"

# Opción B (WeSpeaker ResNet34 — alternativa muy ligera):
# curl -L -o apps/mobile/assets/models/speaker/speaker_model.onnx \
#   "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx"
```

Al completar el flujo `/enroll` en la app Android (5 frases grabadas con tu voz), el módulo nativo guarda tu huella vocal normalizada en el almacenamiento privado de la app (`filesDir/owner_embedding.bin`).

## Puente API + SSE (`apps/api`)

```bash
cp apps/api/.env.example apps/api/.env
# Edita INDROIC_API_TOKEN y HERMES_UPSTREAM_CMD o HERMES_UPSTREAM_URL
pnpm dev:api
```

Endpoints principales:
- `GET /health` — estado del servicio.
- `POST /v1/assistant/test` — verificación de conectividad y Bearer Token.
- `POST /v1/assistant/stream` — recibe `{ transcript, sessionId, ... }` o audio en base64 y emite eventos SSE (`session`, `status`, `delta`, `done`, `error`).

## Compilación en la Nube (GitHub Actions)

El workflow [`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml) ejecuta:
1. Instalación con caché de `pnpm` y `turbo`.
2. `pnpm turbo run typecheck test`.
3. `npx expo prebuild --platform android` dentro de `apps/mobile`.
4. Compilación de Gradle **solo para `arm64-v8a`** (`-PreactNativeArchitectures=arm64-v8a`) y publicación del `.apk` como artefacto descargable.

## Hoja de Ruta

Consulta [`PLAN.md`](./PLAN.md) para ver el plan completo dividido en 4 fases.

## Licencia

Copyright © 2026 David Latosefki.

Este proyecto está licenciado bajo la **GNU Affero General Public License v3.0 (AGPL-3.0)**. Consulta el archivo [`LICENSE`](./LICENSE) para más detalles.
