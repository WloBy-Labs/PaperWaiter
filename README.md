# PaperWaiter

一个论文精读用的 PDF 阅读器：**选中单词 / 短语 / 句子 → 右键 → AI 翻译或解释**。

- **Base**：Tauri v2 + React + TypeScript + PDF.js（带文本层，原生划词选择）
- **AI**：OpenAI 兼容 **Responses 接口**（`/v1/responses`，统一走 responses，如 OpenAI / codex 中转 TiMi CC 等），用户自带 Key（BYOK），流式返回
- **模型下拉**：从 `/v1/models` 实时拉取；**思考强度**下拉（minimal/low/medium/high，默认 low → `reasoning.effort`）
- **上下文增强**：翻译时会把选中文本所在页面作为上下文一起发送，术语更准

> 认证说明：Claude/ChatGPT 的**订阅账号 OAuth 登录不允许**在第三方 app 使用（见 Anthropic 2026 条款），因此本项目以 **API Key** 为认证方式。

## 开发

前置：Node ≥ 18、Rust（stable）。

```bash
npm install
npm run tauri dev      # 启动桌面开发环境
```

首次运行点右上角「设置」，填入 Base URL（如 `https://api.openai.com/v1`）、API Key、模型（如 `gpt-4o-mini`）。

## 打包

```bash
npm run tauri build    # 产出当前平台安装包（dmg / msi / AppImage 等）
```

## 图标

```bash
node scripts/gen-icon.mjs      # 生成占位图标源 app-icon.png
npm run tauri icon app-icon.png
```

## Release

推一个 `v*` tag 即触发 GitHub Actions，在 macOS(arm+x64) / Windows / Linux 三端打包并创建 **draft release**：

```bash
git tag v0.1.0 && git push origin v0.1.0
```

代码签名/公证与自动更新签名的密钥，按 `.github/workflows/release.yml` 里的注释加到仓库 Secrets 即可。

## 状态 / TODO

- [ ] API Key 迁移到系统钥匙串（当前 `plugin-store` 明文存储，见 `src/lib/settings.ts`）
- [ ] 扫描版 PDF 的 OCR
- [ ] 生词本 / 术语记忆
- [ ] 自动更新（tauri-plugin-updater）
- [ ] 多 Provider（原生 Anthropic / Gemini）
