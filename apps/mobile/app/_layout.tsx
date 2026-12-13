import "../src/global.css";
import React, { useEffect, useRef } from "react";
import { Linking, ScrollView, Text, View } from "react-native";
import {
  Stack,
  usePathname,
  useRouter,
  type ErrorBoundaryProps,
} from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useResolveClassNames } from "uniwind";
import {
  addAssistTriggeredListener,
  addWakeWordVerifiedListener,
  consumePendingAssistLaunch,
} from "@indroic-voice/voice-engine";
import { loadClientSettings } from "@/services/secureConfig";
import { configureDarwin, disposeDarwin } from "@/services/darwin";

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View className="flex-1 justify-center bg-void p-6">
      <Text className="text-lg font-bold text-error">
        Error en Indroic Voice
      </Text>
      <ScrollView className="my-3 max-h-[17.5rem]">
        <Text className="text-sm text-ink">
          {error.message || String(error)}
        </Text>
      </ScrollView>
      <Text
        onPress={retry}
        className="text-base font-semibold text-listening"
      >
        Reintentar
      </Text>
    </View>
  );
}

export default function RootLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const lastAssistNavigationRef = useRef(0);
  const voidColor = useResolveClassNames("bg-void");
  const inkColor = useResolveClassNames("text-ink");

  useEffect(() => {
    let cancelled = false;
    void loadClientSettings().then((settings) => {
      if (!cancelled && settings.serverUrl) {
        configureDarwin(settings.serverUrl);
      }
    });
    return () => {
      cancelled = true;
      disposeDarwin();
    };
  }, []);

  useEffect(() => {
    const openAssistant = () => {
      const now = Date.now();
      if (now - lastAssistNavigationRef.current < 1200) return;
      lastAssistNavigationRef.current = now;
      router.navigate({
        pathname: "/assistant",
        params: { trigger: "assist", autoListen: "1" },
      });
    };

    let cancelled = false;
    void consumePendingAssistLaunch().then((pending) => {
      if (!cancelled && pending) openAssistant();
    });

    const assistSub = addAssistTriggeredListener(() => {
      openAssistant();
    });

    const linkingSub = Linking.addEventListener("url", ({ url }) => {
      if (url.includes("assistant")) {
        openAssistant();
      }
    });

    return () => {
      cancelled = true;
      assistSub.remove();
      linkingSub.remove();
    };
  }, [router]);

  useEffect(() => {
    const subscription = addWakeWordVerifiedListener((event) => {
      if (pathname === "/assistant") return;
      router.push({
        pathname: "/assistant",
        params: {
          trigger: "wakeword",
          keyword: event.keyword,
          similarity: event.similarity.toFixed(2),
          autoListen: "1",
        },
      });
    });
    return () => subscription.remove();
  }, [pathname, router]);

  return (
    <SafeAreaProvider
      style={{
        flex: 1,
        backgroundColor: voidColor.backgroundColor,
      }}
    >
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: voidColor.backgroundColor },
          headerTintColor: inkColor.color,
          headerTitleStyle: { fontWeight: "600" },
          contentStyle: { backgroundColor: voidColor.backgroundColor },
        }}
      >
        <Stack.Screen
          name="index"
          options={{ title: "Indroic Voice", headerShown: false }}
        />
        <Stack.Screen
          name="assistant"
          options={{
            headerShown: false,
            presentation: "transparentModal",
            animation: "fade",
            contentStyle: { backgroundColor: "transparent" },
          }}
        />
        <Stack.Screen
          name="enroll"
          options={{ title: "Enrolamiento de Voz" }}
        />
        <Stack.Screen name="settings" options={{ title: "Ajustes" }} />
      </Stack>
    </SafeAreaProvider>
  );
}
