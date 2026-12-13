import * as SecureStore from "expo-secure-store";
import {
  BearerTransport,
  createDarwinClient,
  isSessionDead,
  type DarwinClient,
  type SessionState,
  type TokenStorage,
} from "@hexcore-js/darwin-client";

export interface DarwinRuntime {
  baseUrl: string;
  client: DarwinClient;
  transport: BearerTransport;
}

const UNAUTHENTICATED: SessionState = {
  status: "unauthenticated",
  reason: "signed-out",
};

let activeRuntime: DarwinRuntime | null = null;
let activeSessionUnsubscribe: (() => void) | null = null;
let sessionSnapshot: SessionState = UNAUTHENTICATED;
const runtimeListeners = new Set<() => void>();
const sessionListeners = new Set<() => void>();

function notifyRuntime(): void {
  for (const listener of runtimeListeners) listener();
}

function notifySession(): void {
  for (const listener of sessionListeners) listener();
}

function hashServerUrl(baseUrl: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < baseUrl.length; index += 1) {
    hash ^= baseUrl.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

function secureStorageFor(baseUrl: string): TokenStorage {
  const prefix = `indroic.darwin.${hashServerUrl(baseUrl)}.`;
  return {
    get: (key) => SecureStore.getItemAsync(prefix + key),
    set: (key, value) => SecureStore.setItemAsync(prefix + key, value),
    remove: (key) => SecureStore.deleteItemAsync(prefix + key),
  };
}

export function normalizeServerUrl(serverUrl: string): string {
  return serverUrl.trim().replace(/\/+$/, "");
}

export function configureDarwin(serverUrl: string): DarwinRuntime | null {
  const baseUrl = normalizeServerUrl(serverUrl);
  if (!baseUrl) {
    disposeDarwin();
    return null;
  }
  if (activeRuntime?.baseUrl === baseUrl) return activeRuntime;

  disposeDarwin();

  const transport = new BearerTransport({
    storage: secureStorageFor(baseUrl),
  });
  const client = createDarwinClient({ baseUrl, transport });

  const runtime: DarwinRuntime = { baseUrl, client, transport };
  activeRuntime = runtime;
  sessionSnapshot = client.session.getSnapshot();
  activeSessionUnsubscribe = client.session.subscribe(() => {
    if (activeRuntime !== runtime) return;
    sessionSnapshot = runtime.client.session.getSnapshot();
    notifySession();
  });
  notifyRuntime();
  notifySession();
  return runtime;
}

export function disposeDarwin(): void {
  const runtime = activeRuntime;
  if (!runtime) return;
  activeSessionUnsubscribe?.();
  activeSessionUnsubscribe = null;
  runtime.client.dispose();
  activeRuntime = null;
  sessionSnapshot = UNAUTHENTICATED;
  notifyRuntime();
  notifySession();
}

export function getDarwinRuntime(): DarwinRuntime | null {
  return activeRuntime;
}

export function requireDarwinRuntime(): DarwinRuntime {
  if (!activeRuntime) {
    throw new Error("Configura la URL del servidor en Ajustes.");
  }
  return activeRuntime;
}

export function subscribeDarwinRuntime(listener: () => void): () => void {
  runtimeListeners.add(listener);
  return () => runtimeListeners.delete(listener);
}

export function getDarwinRuntimeSnapshot(): DarwinRuntime | null {
  return activeRuntime;
}

export function subscribeDarwinSession(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

export function getDarwinSessionSnapshot(): SessionState {
  return sessionSnapshot;
}

export async function signInDarwin(
  identifier: string,
  password: string
): Promise<void> {
  const runtime = requireDarwinRuntime();
  const result = await runtime.client.signIn(identifier.trim(), password);
  if (result.status === "two-factor-required") {
    throw new Error(
      "Esta cuenta tiene 2FA activo; completa el segundo factor en un cliente compatible."
    );
  }
}

export async function signOutDarwin(): Promise<void> {
  const runtime = activeRuntime;
  if (!runtime) return;
  await runtime.client.signOut();
}

export function isDarwinSessionDead(error: unknown): boolean {
  return isSessionDead(error);
}

export async function refreshDarwinSession(): Promise<void> {
  const runtime = activeRuntime;
  if (!runtime) return;
  try {
    await runtime.client.refresh();
  } catch (error) {
    if (isSessionDead(error)) {
      await runtime.transport.clear();
      sessionSnapshot = UNAUTHENTICATED;
      notifySession();
    }
    throw error;
  }
}

export async function getDarwinAuthHeaders(): Promise<Record<string, string>> {
  const runtime = requireDarwinRuntime();
  return runtime.transport.requestHeaders("POST");
}
