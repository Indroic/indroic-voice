import React, { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

export interface VoiceOrbProps {
  /** Nivel normalizado del micrófono [0.0 - 1.0] */
  audioLevel: number;
  /** Estado visual del asistente */
  mode?: "idle" | "listening" | "thinking" | "speaking";
  /** Diámetro base en px */
  size?: number;
}

const BARS = [0.45, 0.78, 1.0, 0.82, 0.5];

export function VoiceOrb({
  audioLevel,
  mode = "idle",
  size = 112,
}: VoiceOrbProps) {
  const clamped = Math.max(0, Math.min(1, audioLevel));
  const level = useSharedValue(clamped);
  const pulse = useSharedValue(1);

  useEffect(() => {
    level.value = withSpring(clamped, { damping: 14, stiffness: 180 });
  }, [clamped, level]);

  useEffect(() => {
    if (mode === "thinking" || mode === "speaking") {
      pulse.value = withRepeat(
        withTiming(1.16, { duration: 900, easing: Easing.inOut(Easing.ease) }),
        -1,
        true
      );
    } else if (mode === "listening") {
      pulse.value = withRepeat(
        withTiming(1.07, { duration: 1300, easing: Easing.inOut(Easing.ease) }),
        -1,
        true
      );
    } else {
      pulse.value = withTiming(1, { duration: 300 });
    }
  }, [mode, pulse]);

  const outerRingStyle = useAnimatedStyle(() => {
    const scale = pulse.value + level.value * 0.35;
    return {
      transform: [{ scale }],
      opacity: 0.22 + level.value * 0.42,
    };
  });

  const coreStyle = useAnimatedStyle(() => {
    const scale = 1 + level.value * 0.16;
    return {
      transform: [{ scale }],
    };
  });

  const coreBgColor =
    mode === "thinking"
      ? "rgba(99, 102, 241, 0.25)"
      : mode === "speaking"
        ? "rgba(52, 211, 153, 0.25)"
        : mode === "listening"
          ? "rgba(56, 189, 248, 0.25)"
          : "rgba(71, 85, 105, 0.25)";

  const ringBorderColor =
    mode === "thinking"
      ? "#818CF8"
      : mode === "speaking"
        ? "#34D399"
        : "#38BDF8";

  return (
    <View
      className="items-center justify-center"
      style={{ width: size * 1.45, height: size * 1.45 }}
    >
      <Animated.View
        style={[
          {
            position: "absolute",
            width: size * 1.2,
            height: size * 1.2,
            borderRadius: (size * 1.2) / 2,
            borderWidth: 2,
            borderColor: ringBorderColor,
          },
          outerRingStyle,
        ]}
      />
      <Animated.View
        style={[
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: coreBgColor,
            borderWidth: 1,
            borderColor: "rgba(255, 255, 255, 0.15)",
          },
          coreStyle,
        ]}
      >
        <View className="flex-row items-center gap-1.5">
          {BARS.map((weight, idx) => (
            <SpectrumBar
              key={idx}
              level={level}
              weight={weight}
              maxHeight={size * 0.48}
              active={mode !== "idle"}
            />
          ))}
        </View>
      </Animated.View>
    </View>
  );
}

interface SpectrumBarProps {
  level: SharedValue<number>;
  weight: number;
  maxHeight: number;
  active: boolean;
}

function SpectrumBar({ level, weight, maxHeight, active }: SpectrumBarProps) {
  const animatedStyle = useAnimatedStyle(() => {
    const base = active ? 0.24 : 0.14;
    const h = Math.max(8, (base + level.value * 0.76 * weight) * maxHeight);
    return { height: h };
  });

  return (
    <Animated.View
      style={[
        {
          width: 6,
          borderRadius: 9999,
          backgroundColor: "#7DD3FC",
        },
        animatedStyle,
      ]}
    />
  );
}
