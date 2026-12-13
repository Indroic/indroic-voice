#!/usr/bin/env bash
#
# Descarga los modelos ligeros de sherpa-onnx usados por el pipeline local de
# Indroic Voice:
#   - Keyword Spotting (KWS) para la wake word -> assets/models/kws/
#   - Speaker Verification para la biometría     -> assets/models/speaker/
#
# Los binarios .onnx se excluyen de Git (ver .gitignore). Este script es
# idempotente: vuelve a descargar solo si falta el archivo o si FORCE=1.
#
# Uso:
#   ./scripts/download-models.sh
#   FORCE=1 ./scripts/download-models.sh
#   WAKE_WORD_TOKENS="▁HE LL O ▁WORLD" ./scripts/download-models.sh
#
# Variables de entorno:
#   KWS_MODEL_ID       Id del modelo KWS (por defecto gigaspeech 3.3M mobile).
#   KWS_BASE_URL       URL base del release KWS.
#   SPEAKER_MODEL      Nombre del .onnx de speaker verification.
#   SPEAKER_BASE_URL   URL base del release de modelos de locutor.
#   WAKE_WORD_TOKENS   Tokens BPE de la wake word personalizada.
#   KWS_KEYWORDS_FILE  Archivo local con keywords ya tokenizadas (tiene prioridad).
#   FORCE              "1" para forzar la descarga aunque existan los archivos.
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MOBILE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
MODELS_DIR="${MOBILE_DIR}/assets/models"
KWS_DIR="${MODELS_DIR}/kws"
SPEAKER_DIR="${MODELS_DIR}/speaker"

KWS_MODEL_ID="${KWS_MODEL_ID:-sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01}"
KWS_BASE_URL="${KWS_BASE_URL:-https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models}"
KWS_ARCHIVE="${KWS_MODEL_ID}-mobile.tar.bz2"

SPEAKER_MODEL="${SPEAKER_MODEL:-wespeaker_en_voxceleb_resnet34_LM.onnx}"
SPEAKER_BASE_URL="${SPEAKER_BASE_URL:-https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models}"

# Tokenización BPE por defecto para "hola indroic" con el modelo gigaspeech.
# Puedes sobreescribirla con KWS_KEYWORDS_FILE o WAKE_WORD_TOKENS.
WAKE_WORD_TOKENS="${WAKE_WORD_TOKENS:-H ▁O ▁LA ▁IN D RO IC}"
FORCE="${FORCE:-0}"

log() { printf '[models] %s\n' "$*"; }
die() { printf '[models] ERROR: %s\n' "$*" >&2; exit 1; }

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "Falta el comando requerido: $1"
}

download() {
  local url="$1"
  local dest="$2"

  if [[ -s "${dest}" && "${FORCE}" != "1" ]]; then
    log "Ya existe $(basename "${dest}"), se omite la descarga."
    return 0
  fi

  mkdir -p "$(dirname "${dest}")"
  log "Descargando $(basename "${dest}") ..."
  curl -fL --retry 3 --retry-delay 2 --connect-timeout 20 -o "${dest}.part" "${url}"
  mv "${dest}.part" "${dest}"
}

first_match() {
  local dir="$1"
  local pattern="$2"
  find "${dir}" -maxdepth 1 -type f -name "${pattern}" | sort -V | head -n 1
}

need_cmd curl
need_cmd tar

mkdir -p "${KWS_DIR}" "${SPEAKER_DIR}"

tmp_dir="$(mktemp -d)"
cleanup() { rm -rf "${tmp_dir}"; }
trap cleanup EXIT

# ---------------------------------------------------------------------------
# 1. Wake word / Keyword Spotting
# ---------------------------------------------------------------------------
kws_archive_path="${tmp_dir}/${KWS_ARCHIVE}"
download "${KWS_BASE_URL}/${KWS_ARCHIVE}" "${kws_archive_path}"

log "Extrayendo ${KWS_ARCHIVE} ..."
tar -xjf "${kws_archive_path}" -C "${tmp_dir}"

kws_src="$(find "${tmp_dir}" -maxdepth 1 -type d -name 'sherpa-onnx-kws-*' | head -n 1)"
[[ -n "${kws_src}" && -d "${kws_src}" ]] || die "No se encontró el directorio del modelo KWS."

# El paquete "mobile" incluye quantización int8 en encoder/joiner.
encoder_path="$(first_match "${kws_src}" 'encoder*.int8.onnx')"
[[ -n "${encoder_path}" ]] || encoder_path="$(first_match "${kws_src}" 'encoder*.onnx')"
decoder_path="$(first_match "${kws_src}" 'decoder*.onnx')"
joiner_path="$(first_match "${kws_src}" 'joiner*.int8.onnx')"
[[ -n "${joiner_path}" ]] || joiner_path="$(first_match "${kws_src}" 'joiner*.onnx')"

[[ -n "${encoder_path}" ]] || die "No se encontró encoder.onnx en el paquete KWS."
[[ -n "${decoder_path}" ]] || die "No se encontró decoder.onnx en el paquete KWS."
[[ -n "${joiner_path}" ]] || die "No se encontró joiner.onnx en el paquete KWS."
[[ -f "${kws_src}/tokens.txt" ]] || die "No se encontró tokens.txt en el paquete KWS."

cp -f "${encoder_path}" "${KWS_DIR}/encoder.onnx"
cp -f "${decoder_path}" "${KWS_DIR}/decoder.onnx"
cp -f "${joiner_path}" "${KWS_DIR}/joiner.onnx"
cp -f "${kws_src}/tokens.txt" "${KWS_DIR}/tokens.txt"

if [[ ! -f "${KWS_DIR}/keywords.txt" || "${FORCE}" == "1" ]]; then
  if [[ -n "${KWS_KEYWORDS_FILE:-}" ]]; then
    [[ -f "${KWS_KEYWORDS_FILE}" ]] || die "KWS_KEYWORDS_FILE no existe: ${KWS_KEYWORDS_FILE}"
    cp -f "${KWS_KEYWORDS_FILE}" "${KWS_DIR}/keywords.txt"
  else
    {
      printf '%s\n' "${WAKE_WORD_TOKENS}"
      # Fallback incluido en el modelo para validar el pipeline sin retokenizar.
      grep -m 1 '▁HE LL O ▁WORLD' "${kws_src}/keywords.txt" || true
    } > "${KWS_DIR}/keywords.txt"
  fi
fi

# ---------------------------------------------------------------------------
# 2. Speaker Verification
# ---------------------------------------------------------------------------
download "${SPEAKER_BASE_URL}/${SPEAKER_MODEL}" "${SPEAKER_DIR}/speaker_model.onnx"

# ---------------------------------------------------------------------------
# Resumen
# ---------------------------------------------------------------------------
log "Modelos listos en ${MODELS_DIR}:"
find "${MODELS_DIR}" -maxdepth 2 -type f \
  ! -name '.gitkeep' \
  -printf '  %10s bytes  %p\n' 2>/dev/null \
  || find "${MODELS_DIR}" -maxdepth 2 -type f ! -name '.gitkeep'

log "Recuerda que los .onnx están ignorados por Git y se empaquetan solo en el APK."
