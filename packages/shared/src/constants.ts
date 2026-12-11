export const AUDIO_SAMPLE_RATE = 16000 as const;
export const AUDIO_CHANNELS = 1 as const;
export const AUDIO_BIT_DEPTH = 16 as const;

export const DEFAULT_SIMILARITY_THRESHOLD = 0.65;
export const MIN_SIMILARITY_THRESHOLD = 0.4;
export const MAX_SIMILARITY_THRESHOLD = 0.9;

export const REQUIRED_ENROLLMENT_SAMPLES = 5 as const;
export const OWNER_EMBEDDING_FILENAME = "owner_embedding.bin" as const;
export const DEFAULT_WAKE_WORD = "Hola Indroic" as const;

export const ENROLLMENT_PHRASES: readonly string[] = [
  "Hola Indroic, ¿cómo va todo hoy?",
  "Indroic, resume mis tareas pendientes del día.",
  "Hola Indroic, revisa el estado de mis servicios.",
  "Indroic, recuérdame preparar el despliegue esta tarde.",
  "Hola Indroic, confirma que reconoces mi voz.",
] as const;

export const API_ROUTES = {
  health: "/health",
  testConnection: "/v1/assistant/test",
  assistantStream: "/v1/assistant/stream",
} as const;
