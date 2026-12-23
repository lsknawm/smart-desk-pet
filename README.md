# 智能桌宠（Smart Desk Pet）全栈桌面端对话应用

[![License: MIT](https://img.shields.io/badge/Code%20License-MIT-blue.svg)](./LICENSE)
[![Assets: Non-Commercial](https://img.shields.io/badge/Assets-Attribution%20%26%20NC-orange.svg)](./THIRD-PARTY-NOTICES.md)

基于 **Vue3 + Electron + Java Spring Boot (WebClient + SSE) + Dify (DeepSeek + RAG 知识库 + 飞书机器人推送)** 构建的开源智能桌宠桌面端对话系统，支持本地一键 Docker 复现。

## 分支说明

| 分支 | 定位 | 核心亮点 |
| --- | --- | --- |
| [`main`](https://github.com/lsknawm/smart-desk-pet/tree/main) | 实训标准工作台版 | 完整覆盖 4 天实训需求：多会话管理、SSE 流式渲染、Markdown/代码高亮、RAG 知识库、飞书推送、一键部署脚本 |
| [`feat/waifu-pet-widget`](https://github.com/lsknawm/smart-desk-pet/tree/feat/waifu-pet-widget) | 桌面悬浮小助理版（当前分支） | 在标准版基础上新增 **Electron 透明无边框置顶浮窗**、**Codex 风格悬浮对话/提醒面板**、**右键切换双形象皮肤**（多帧动态软萌 Q 版 + 精致全身立绘）与定时飞书联动提醒 |

> **当前分支 `feat/waifu-pet-widget` 新增：桌面悬浮小助理（Codex 浮窗风格 + 双形态桌宠皮肤）**
> - **双形象皮肤随时切换（右键小人或进入设置）**：
>   - **软萌 Q 版（多帧动图）**（`desktop/src/assets/pet-chibi/`）：5 套 30–50 帧透明动态大肥鱼（`idle` 软糯眨眼、`thinking` 放大镜调查、`talking` ciallo 招手、`notify` 拉炮通知、`happy` 狂扒白米饭）。素材署名详见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。
>   - **精致全身立绘（2.8 头身）**（`desktop/src/assets/pet/`）：6 帧锚定同一角色生成的透明立绘（待机/自然眨眼/托腮思考/元气招手/举信封通知/开心捧饭）。
> - **右键上下文菜单 + Electron 透明置顶浮窗 + 系统托盘**：右键点击小人可秒切形象、打开设置、摸头、发飞书、设提醒或切回完整多会话工作台。
> - **能发消息 + 会通知**：内置「直接发飞书群」快捷模式、倒计时提醒（可勾选到点自动触发 Dify 推送飞书群）、Web Audio 提示音与原生 OS 桌面通知（Windows/macOS）。

## 项目架构

```text
Vue3 + Electron 桌面端 (desktop/)
        │  SSE (text/event-stream) + REST
        ▼
Java 21 + Spring Boot WebFlux 后端 (backend/, 8080)
        │  WebClient (response_mode: streaming)
        ▼
Dify Chatflow (dify-config/, 80)
   ├── IF 含飞书指令关键词 ──▶ DeepSeek 提取正文 ─▶ JS 拼装 JSON ─▶ 自定义工具 sendFeishuMessage ─▶ 飞书群推送
   └── ELSE 知识问答分支   ──▶ RAG 知识库检索 ────▶ DeepSeek (含多轮记忆) ─────────────────────────▶ 流式回复
```

## 目录结构

```text
smart-desk-pet/
├── backend/                          # Spring Boot 3.4 + Java 21 + WebClient SSE 后端
│   ├── pom.xml
│   ├── Dockerfile
│   └── src/
├── desktop/                          # Vue3 + Vite + TypeScript + Electron 桌面端
│   ├── electron/                     # Electron 主进程与 preload 安全桥
│   ├── src/                          # 会话管理、SSE 解析、Markdown/代码高亮、设置弹窗
│   └── package.json
├── dify-config/
│   ├── desk-pet-chatflow.yml         # 实测验证通过的 Dify Chatflow DSL（不含敏感密钥）
│   ├── feishu-tool-openapi.json      # 飞书自定义机器人 OpenAPI 3.1.0 Schema 模板
│   ├── knowledge-base/
│   │   └── smart-desk-pet-kb.md      # RAG 知识库文档（可替换为你的业务文档）
│   └── setup_dify.py                 # Dify 一键全自动配置脚本
├── docker-compose.yml                # 后端一键容器化部署配置
├── .env.example                      # 环境变量模板
├── AI_DEPLOY_GUIDE.md                # 面向 AI Agent / 开发者的全自动复现与验收手册
└── README.md
```

## 核心特性清单

- **桌面端（Vue3 + Electron）**
  - 会话列表：新建、切换、重命名、删除会话，`localStorage` 本地持久化保存历史与 `conversation_id`
  - 多轮连续对话：透传 Dify `conversation_id`，保持上下文记忆
  - SSE 流式渲染：实时逐字输出，展示工作流节点执行状态，支持 DeepSeek 思考过程折叠展示
  - Markdown 与代码块：支持标题、表格、引用、`highlight.js` 代码语法高亮与一键复制
  - 交互体验：支持「停止生成」（前端 `AbortController` + 后端 `/api/chat/stop`）、加载动画、清晰错误提示与重试、动态配置后端地址与一键连通性检测
- **后端服务（Spring Boot）**
  - `application.yml` + 环境变量管理 `DIFY_BASE_URL` 与 `DIFY_API_KEY`
  - WebFlux `WebClient` 以 `streaming` 模式调用 Dify `/v1/chat-messages`
  - 对外暴露 `POST /api/chat/stream`（`text/event-stream`）、`POST /api/chat/stop`、`GET /api/app/info`、`GET /api/health`
  - 针对密钥缺失、401/403 鉴权失败、404、超时、连接失败返回结构化中文错误事件
- **Dify 智能体**
  - 开源 Dify Chatflow，支持 `deepseek-flash` 等 DeepSeek 模型，配置开场白与推荐问题
  - 关联经济模式 RAG 知识库（免 Embedding Key 即可完成分段、索引与召回）
  - 自定义飞书工具 `sendFeishuMessage`，自动识别「发送消息到飞书 / 发送到飞书 / 发送飞书 / 发飞书 / 通知飞书」并推送到目标飞书群

## 本地快速启动

详细步骤与面向 AI 的一键复现命令请参阅 [AI_DEPLOY_GUIDE.md](./AI_DEPLOY_GUIDE.md)。

### 1. 启动开源 Dify（Docker）
```bash
git clone --depth 1 https://github.com/langgenius/dify.git
cd dify/docker
cp .env.example .env
docker compose up -d
```

### 2. 一键初始化 Dify（模型 + 知识库 + 飞书工具 + Chatflow）
```bash
pip install pyyaml requests
export LLM_API_KEY="你的DeepSeek_API_Key"
export FEISHU_WEBHOOK_URL="你的飞书自定义机器人Webhook地址"
python3 dify-config/setup_dify.py
```
执行完成后会自动在项目根目录生成 `.env`（含新生成的 `DIFY_API_KEY`）。

### 3. 启动 Spring Boot 后端
方式 A（Docker Compose 一键起后端，容器内自动对接宿主机 80 端口 Dify）：
```bash
docker compose up -d --build
```
方式 B（本机 JDK 21 直接运行）：
```bash
set -a && source .env && set +a
cd backend && mvn spring-boot:run
```

### 4. 启动 Vue3 + Electron 桌面端
```bash
cd desktop
npm install
# 启动 Electron 桌面窗口（开发模式）
npm run electron:dev
# 或仅启动浏览器预览
npm run dev
# 打包成 Windows / macOS / Linux 安装包
npm run electron:build
```
