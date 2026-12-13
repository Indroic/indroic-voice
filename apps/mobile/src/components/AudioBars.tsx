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
import { withUniwind } from "uniwind";

const StyledAnimatedView = withUniwind(Animated.View);

export const BAR_MULTIPLIERS = [0.4, 0.75, 1.0, 0.75, 0.4] as const;

export interface AudioBarsProps {
  level: number;
  active: boolean;
  ambient?: boolean;
  barClassName: string;
  maxHeight: number;
  minHeight?: number;
  barWidthClassName?: string;
  gapClassName?: string;
}

export function AudioBars({
  level,
  active,
  ambient = false,
  barClassName,
  maxHeight,
  minHeight = 4,
  barWidthClassName = "w-[0.1875rem]",
  gapClassName = "gap-1",
}: AudioBarsProps) {
  const clamped = Math.max(0, Math.min(1, level));
  const amplitude = useSharedValue(clamped);
  const pulse = useSharedValue(0);

  useEffect(() => {
    amplitude.value = withSpring(clamped, { damping: 16, stiffness: 180 });
  }, [amplitude, clamped]);

  useEffect(() => {
    if (active && (ambient || clamped > 0.02)) {
      pulse.value = withRepeat(
        withTiming(1, { duration: 780, easing: Easing.inOut(Easing.ease) }),
        -1,
        true
      );
    } else {
      pulse.value = withTiming(0, { duration: 240 });
    }
  }, [active, ambient, clamped, pulse]);

  return (
    <View className={`flex-row items-center ${gapClassName}`}>
      {BAR_MULTIPLIERS.map((weight, index) => (
        <Bar
          key={index}
          amplitude={amplitude}
          pulse={pulse}
          weight={weight}
          active={active}
          ambient={ambient}
          barClassName={barClassName}
          barWidthClassName={barWidthClassName}
          maxHeight={maxHeight}
          minHeight={minHeight}
        />
      ))}
    </View>
  );
}

interface BarProps {
  amplitude: SharedValue<number>;
  pulse: SharedValue<number>;
  weight: number;
  active: boolean;
  ambient: boolean;
  barClassName: string;
  barWidthClassName: string;
  maxHeight: number;
  minHeight: number;
}

function Bar({
  amplitude,
  pulse,
  weight,
  active,
  ambient,
  barClassName,
  barWidthClassName,
  maxHeight,
  minHeight,
}: BarProps) {
  const animatedStyle = useAnimatedStyle(() => {
    const energy = active ? amplitude.value * 0.75 : 0;
    const breathe = active && ambient ? pulse.value * 0.22 : 0;
    const ratio = Math.max(0.16, (0.24 + energy + breathe) * weight);
    return { height: Math.max(minHeight, Math.min(maxHeight, ratio * maxHeight)) };
  });

  return (
    <StyledAnimatedView
      className={`${barWidthClassName} rounded-full ${barClassName}`}
      style={animatedStyle}
    />
  );
}
