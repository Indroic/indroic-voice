import "../src/global.css";
import React, { useEffect } from "react";
import { ScrollView, Text, View } from "react-native";
import { Stack, useRouter, type ErrorBoundaryProps } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { addWakeWordVerifiedListener } from "@indroic-voice/voice-engine";
import { loadClientSettings } from "@/services/secureConfig";
import { configureDarwin, disposeDarwin } from "@/services/darwin";

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: "#07090F",
        padding: 24,
        justifyContent: "center",
      }}
    >
      <Text style={{ color: "#F87171", fontSize: 18, fontWeight: "700" }}>
        Error en Indroic Voice
      </Text>
      <ScrollView style={{ maxHeight: 280, marginVertical: 12 }}>
        <Text style={{ color: "#E2E8F0", fontSize: 13 }}>
          {error.message || String(error)}
        </Text>
      </ScrollView>
      <Text
        onPress={retry}
        style={{ color: "#38BDF8", fontSize: 15, fontWeight: "600" }}
      >
        Reintentar
      </Text>
    </View>
  );
}

export default function RootLayout() {
  const router = useRouter();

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
    const sub = addWakeWordVerifiedListener((evt) => {
      router.push({
        pathname: "/assistant",
        params: {
          trigger: "wakeword",
          keyword: evt.keyword,
          similarity: evt.similarity.toFixed(2),
        },
      });
    });
    return () => sub.remove();
  }, [router]);

  return (
    <SafeAreaProvider style={{ flex: 1, backgroundColor: "#07090F" }}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: "#07090F" },
          headerTintColor: "#F8FAFC",
          headerTitleStyle: { fontWeight: "600" },
          contentStyle: { backgroundColor: "#07090F" },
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
