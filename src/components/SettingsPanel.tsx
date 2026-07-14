import { useEffect, useState } from "react";
import { PRESETS, type ReasoningEffort, type Settings } from "../lib/settings";
import { listModels } from "../lib/translate";

interface Props {
  initial: Settings;
  onSave: (s: Settings) => void;
  onClose: () => void;
}

const EFFORTS: ReasoningEffort[] = ["minimal", "low", "medium", "high"];

export default function SettingsPanel({ initial, onSave, onClose }: Props) {
  const [baseUrl, setBaseUrl] = useState(initial.provider.baseUrl);
  const [apiKey, setApiKey] = useState(initial.provider.apiKey);
  const [model, setModel] = useState(initial.provider.model);
  const [effort, setEffort] = useState<ReasoningEffort>(initial.provider.reasoningEffort);
  const [targetLang, setTargetLang] = useState(initial.targetLang);

  const [models, setModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);

  const refreshModels = async () => {
    if (!baseUrl) return;
    setLoadingModels(true);
    setModelError(null);
    try {
      const ids = await listModels({ baseUrl, apiKey, model, reasoningEffort: effort });
      setModels(ids);
      if (ids.length && !ids.includes(model)) setModel(ids[0]);
    } catch (e) {
      setModelError(e instanceof Error ? e.message : String(e));
      setModels([]);
    } finally {
      setLoadingModels(false);
    }
  };

  // Auto-load models once when the panel opens (Ollama needs no key).
  useEffect(() => {
    if (baseUrl && (apiKey || baseUrl.includes("11434"))) void refreshModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyPreset = (label: string) => {
    const p = PRESETS.find((x) => x.label === label);
    if (!p) return;
    setBaseUrl(p.baseUrl);
    setModel(p.model);
    setModels([]);
    setModelError(null);
  };

  const save = () =>
    onSave({
      provider: {
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        model: model.trim(),
        reasoningEffort: effort,
      },
      targetLang: targetLang.trim() || "简体中文",
    });

  const modelOptions = model && !models.includes(model) ? [model, ...models] : models;

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-card" onClick={(e) => e.stopPropagation()}>
        <h2>设置</h2>
        <p className="hint">
          OpenAI 兼容 Responses 接口（/v1/responses）；本地 Ollama（:11434）自动直连并关闭思考。
        </p>

        <div className="field">
          <label>预设</label>
          <div className="preset-row">
            {PRESETS.map((p) => (
              <button key={p.label} onClick={() => applyPreset(p.label)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label>Base URL</label>
          <input
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.openai.com/v1"
          />
          <div className="sub">需以 /v1 结尾，程序会请求 /v1/responses</div>
        </div>

        <div className="field">
          <label>API Key</label>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="sk-..."
          />
          <div className="sub">本地保存；公开发布前将迁移至系统钥匙串。</div>
        </div>

        <div className="field">
          <label>
            模型{" "}
            <button className="link" onClick={refreshModels} disabled={loadingModels}>
              {loadingModels ? "加载中…" : "刷新模型列表"}
            </button>
          </label>
          {modelOptions.length > 0 ? (
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {modelOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          ) : (
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="gpt-5.4-mini"
            />
          )}
          {modelError ? <div className="sub error">{modelError}</div> : null}
        </div>

        <div className="row2">
          <div className="field">
            <label>思考强度</label>
            <select value={effort} onChange={(e) => setEffort(e.target.value as ReasoningEffort)}>
              {EFFORTS.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>目标语言</label>
            <input
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              placeholder="简体中文"
            />
          </div>
        </div>

        <div className="settings-actions">
          <button onClick={onClose}>取消</button>
          <button className="primary" onClick={save}>
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
