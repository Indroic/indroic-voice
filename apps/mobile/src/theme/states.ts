export type AssistantState =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "error";

export interface AssistantStateStyle {
  bar: string;
  border: string;
  shimmer: string;
  glowColor: string;
  text: string;
  label: string;
}

export const STATE_STYLES: Record<AssistantState, AssistantStateStyle> = {
  idle: {
    bar: "bg-idle",
    border: "border-line",
    shimmer: "bg-idle",
    glowColor: "bg-idle-glow",
    text: "text-muted",
    label: "Listo",
  },
  listening: {
    bar: "bg-listening",
    border: "border-listening-border",
    shimmer: "bg-listening-shimmer",
    glowColor: "bg-listening-glow",
    text: "text-listening",
    label: "Escuchando",
  },
  thinking: {
    bar: "bg-thinking",
    border: "border-thinking-border",
    shimmer: "bg-thinking-shimmer",
    glowColor: "bg-thinking-glow",
    text: "text-thinking",
    label: "Pensando...",
  },
  speaking: {
    bar: "bg-speaking",
    border: "border-speaking-border",
    shimmer: "bg-speaking-shimmer",
    glowColor: "bg-speaking-glow",
    text: "text-speaking",
    label: "Hablando",
  },
  error: {
    bar: "bg-error",
    border: "border-error-border",
    shimmer: "bg-error-shimmer",
    glowColor: "bg-error-glow",
    text: "text-error",
    label: "Sin conexión",
  },
};
