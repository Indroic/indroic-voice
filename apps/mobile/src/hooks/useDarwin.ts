import { useSyncExternalStore } from "react";
import type { SessionState } from "@hexcore-js/darwin-client";
import {
  getDarwinRuntimeSnapshot,
  getDarwinSessionSnapshot,
  subscribeDarwinRuntime,
  subscribeDarwinSession,
  type DarwinRuntime,
} from "@/services/darwin";

export function useDarwinSession(): SessionState {
  return useSyncExternalStore(
    subscribeDarwinSession,
    getDarwinSessionSnapshot,
    getDarwinSessionSnapshot
  );
}

export function useDarwinRuntime(): DarwinRuntime | null {
  return useSyncExternalStore(
    subscribeDarwinRuntime,
    getDarwinRuntimeSnapshot,
    getDarwinRuntimeSnapshot
  );
}
