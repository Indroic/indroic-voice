import React, { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { withUniwind, useResolveClassNames } from "uniwind";
import { AudioBars } from "@/components/AudioBars";
import { STATE_STYLES, type AssistantState } from "@/theme/states";

const StyledAnimatedView = withUniwind(Animated.View);

export interface VoiceOrbProps {
  audioLevel: number;
  mode?: AssistantState;
  size?: number;
}

export function VoiceOrb({
  audioLevel,
  mode = "idle",
  size = 112,
}: VoiceOrbProps) {
  const clamped = Math.max(0, Math.min(1, audioLevel));
  const level = useSharedValue(clamped);
  const pulse = useSharedValue(1);
  const state = STATE_STYLES[mode];
  const glow = useResolveClassNames(state.glowColor);
  const glowStyle = {
    boxShadow: `0 0 1.5rem ${
      typeof glow.backgroundColor === "string"
        ? glow.backgroundColor
        : "transparent"
    }`,
  };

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
    return { transform: [{ scale }] };
  });

  return (
    <View
      className="items-center justify-center"
      style={{ width: size * 1.45, height: size * 1.45 }}
    >
      <StyledAnimatedView
        className={`absolute border-2 ${state.border}`}
        style={[
          {
            width: size * 1.2,
            height: size * 1.2,
            borderRadius: (size * 1.2) / 2,
          },
          glowStyle,
          outerRingStyle,
        ]}
      />
      <StyledAnimatedView
        className={`items-center justify-center border bg-glass ${state.border}`}
        style={[
          {
            width: size,
            height: size,
            borderRadius: size / 2,
          },
          coreStyle,
        ]}
      >
        <AudioBars
          level={clamped}
          active={mode !== "idle"}
          ambient={mode === "thinking" || mode === "speaking"}
          barClassName={state.bar}
          maxHeight={size * 0.48}
          minHeight={Math.max(4, size * 0.06)}
        />
      </StyledAnimatedView>
    </View>
  );
}
