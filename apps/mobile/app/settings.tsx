import React from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { withUniwind } from "uniwind";
import { SettingsPanel } from "@/components/SettingsPanel";

const StyledSafeAreaView = withUniwind(SafeAreaView);

export default function SettingsScreen() {
  return (
    <StyledSafeAreaView className="flex-1 bg-void" edges={["bottom"]}>
      <SettingsPanel />
    </StyledSafeAreaView>
  );
}
