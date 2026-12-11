import { z } from "zod";
import {
  DEFAULT_SIMILARITY_THRESHOLD,
  MAX_SIMILARITY_THRESHOLD,
  MIN_SIMILARITY_THRESHOLD,
} from "../constants.js";

export const ClientPlatformSchema = z.enum(["android", "linux-desktop"]);
export type ClientPlatform = z.infer<typeof ClientPlatformSchema>;

export const SimilarityThresholdSchema = z
  .number()
  .min(MIN_SIMILARITY_THRESHOLD)
  .max(MAX_SIMILARITY_THRESHOLD)
  .default(DEFAULT_SIMILARITY_THRESHOLD);

export const ClientSettingsSchema = z.object({
  serverUrl: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || /^https?:\/\/.+/.test(val),
      "La URL debe comenzar por http:// o https://"
    )
    .default(""),
  bearerToken: z.string().trim().default(""),
  similarityThreshold: SimilarityThresholdSchema,
  ttsEnabled: z.boolean().default(true),
  ttsLanguage: z.string().trim().min(2).max(16).default("es-ES"),
});

export type ClientSettings = z.infer<typeof ClientSettingsSchema>;

export const DEFAULT_CLIENT_SETTINGS: ClientSettings = {
  serverUrl: "",
  bearerToken: "",
  similarityThreshold: DEFAULT_SIMILARITY_THRESHOLD,
  ttsEnabled: true,
  ttsLanguage: "es-ES",
};
