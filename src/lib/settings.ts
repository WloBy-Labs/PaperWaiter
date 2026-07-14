import { load, type Store } from "@tauri-apps/plugin-store";

/** Reasoning depth for the Responses API. */
export type ReasoningEffort = "minimal" | "low" | "medium" | "high";

export interface ProviderConfig {
  /** OpenAI-compatible base URL ending in /v1, e.g. https://api.openai.com/v1 */
  baseUrl: string;
  apiKey: string;
  model: string;
  reasoningEffort: ReasoningEffort;
}

export interface Settings {
  provider: ProviderConfig;
  targetLang: string;
}

export const DEFAULT_SETTINGS: Settings = {
  provider: {
    baseUrl: "https://api.openai.com/v1",
    apiKey: "",
    model: "gpt-4o-mini",
    reasoningEffort: "low",
  },
  targetLang: "简体中文",
};

/** One-click presets for the settings panel. */
export interface Preset {
  label: string;
  baseUrl: string;
  model: string;
}

export const PRESETS: Preset[] = [
  { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { label: "TiMi CC", baseUrl: "https://timicc.com/v1", model: "gpt-5.4-mini" },
  { label: "Ollama (本地)", baseUrl: "http://127.0.0.1:11434/v1", model: "qwen3.5:0.8b" },
];

const FILE = "settings.json";
const KEY = "settings";

let storePromise: Promise<Store> | null = null;
function getStore(): Promise<Store> {
  // NOTE(security): plugin-store persists plaintext JSON under the app data dir.
  // TODO: migrate apiKey to the OS keychain before public release.
  if (!storePromise) storePromise = load(FILE, { autoSave: true, defaults: {} });
  return storePromise;
}

export async function getSettings(): Promise<Settings> {
  const store = await getStore();
  const saved = await store.get<Settings>(KEY);
  if (!saved) return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    provider: { ...DEFAULT_SETTINGS.provider, ...saved.provider },
  };
}

export async function saveSettings(settings: Settings): Promise<void> {
  const store = await getStore();
  await store.set(KEY, settings);
  await store.save();
}
