import React, { useState } from "react";
import { Pressable, Text, View, type LayoutChangeEvent } from "react-native";
import {
  MAX_SIMILARITY_THRESHOLD,
  MIN_SIMILARITY_THRESHOLD,
} from "@indroic-voice/shared";

export interface ThresholdSliderProps {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
}

export function ThresholdSlider({
  value,
  onChange,
  min = MIN_SIMILARITY_THRESHOLD,
  max = MAX_SIMILARITY_THRESHOLD,
  step = 0.01,
}: ThresholdSliderProps) {
  const [trackWidth, setTrackWidth] = useState(1);

  const clamped = Math.max(min, Math.min(max, value));
  const ratio = (clamped - min) / Math.max(0.0001, max - min);

  const updateFromX = (locationX: number) => {
    const pct = Math.max(0, Math.min(1, locationX / Math.max(1, trackWidth)));
    const raw = min + pct * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(Number(Math.max(min, Math.min(max, snapped)).toFixed(2)));
  };

  const handleLayout = (evt: LayoutChangeEvent) => {
    setTrackWidth(evt.nativeEvent.layout.width);
  };

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between">
        <Text className="text-xs uppercase tracking-wider text-slate-400">
          Umbral de similitud (coseno)
        </Text>
        <Text className="font-mono text-base font-semibold text-sky-400">
          {clamped.toFixed(2)}
        </Text>
      </View>

      <View className="flex-row items-center gap-3">
        <Pressable
          onPress={() =>
            onChange(Number(Math.max(min, clamped - 0.05).toFixed(2)))
          }
          className="h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900"
        >
          <Text className="text-lg font-semibold text-slate-200">−</Text>
        </Pressable>

        <View
          onLayout={handleLayout}
          onStartShouldSetResponder={() => true}
          onResponderGrant={(e) => updateFromX(e.nativeEvent.locationX)}
          onResponderMove={(e) => updateFromX(e.nativeEvent.locationX)}
          className="h-9 flex-1 justify-center"
        >
          <View className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <View
              className="h-full rounded-full bg-sky-400"
              style={{ width: `${Math.round(ratio * 100)}%` }}
            />
          </View>
          <View
            className="absolute h-5 w-5 rounded-full border-2 border-sky-200 bg-sky-400"
            style={{ left: Math.max(0, ratio * trackWidth - 10) }}
          />
        </View>

        <Pressable
          onPress={() =>
            onChange(Number(Math.min(max, clamped + 0.05).toFixed(2)))
          }
          className="h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900"
        >
          <Text className="text-lg font-semibold text-slate-200">+</Text>
        </Pressable>
      </View>

      <View className="flex-row justify-between">
        <Text className="text-xs text-slate-500">Permisivo ({min.toFixed(2)})</Text>
        <Text className="text-xs text-slate-500">Recomendado (0.65)</Text>
        <Text className="text-xs text-slate-500">Estricto ({max.toFixed(2)})</Text>
      </View>
    </View>
  );
}
