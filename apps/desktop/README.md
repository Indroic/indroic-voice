# Indroic Voice Desktop (Linux / CachyOS)

Placeholder preparado para el futuro cliente de voz ligero en **Linux (CachyOS)** dentro del monorepo `indroic-voice`.

## Arquitectura Prevista (Fase 4)

- **Audio local:** Captura 16kHz mono sobre **PipeWire** / `pw-record` o binding nativo Rust/C++.
- **Biometría y Wake Word:** Reutilización de los mismos modelos `.onnx` de `sherpa-onnx` (compilados para `x86_64`) y el perfil `owner_embedding.bin` compatible con `apps/mobile`.
- **UI Overlay:** Ventana flotante minimalista para Wayland (Hyprland/KDE Plasma en CachyOS) activable por wake word verificada o atajo global.
- **Contratos Compartidos:** Importa tipos HTTP/SSE desde `@indroic-voice/api-sdk` (HeyAPI) y constantes locales desde `@indroic-voice/shared`; usa el mismo flujo de auth Darwin que `apps/mobile`.

## Estado Actual

Paquete mínimo enlazado al workspace (`pnpm` + `turbo`) para garantizar compatibilidad de contratos con `apps/api` y `apps/mobile`.
