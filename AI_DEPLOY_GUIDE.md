# 智能桌宠全栈复现与一键部署手册（AI / 开发者通用）

> 本文档既可以由开发者直接照做，也可以直接交给任意 AI Coding Agent（例如 Antigravity / Claude Code / Cursor）在新电脑或 Linux 服务器上一键复现整套「智能桌宠」系统。

---

## 1. 给 AI Agent 的执行前置要求

在开始复现前，只需要用户提供以下 **2 个敏感环境变量**（切勿硬编码进代码库）：
- `LLM_API_KEY`：DeepSeek API Key（默认接口 `https://api.deepseek.com`，默认模型 `deepseek-flash`；也可通过 `LLM_BASE_URL`、`LLM_MODEL_NAME` 覆盖）
- `FEISHU_WEBHOOK_URL`：飞书群「自定义机器人」生成的 Webhook 地址（`https://open.feishu.cn/open-apis/bot/v2/hook/...`，安全设置默认不勾选）

环境前置检查：
- Docker + Docker Compose（建议内存 ≥ 4GB，若服务器为 2GB 请先配置 4GB Swap）
- Java 21 + Maven 3.9（如用 `docker compose up -d` 跑后端则宿主机可不装 Java/Maven）
- Node.js 20+ + npm（用于运行或打包 `desktop/` Vue3 + Electron 桌面端）
- Python 3.10+（用于执行 `dify-config/setup_dify.py`）

---

## 2. 一键部署步骤（按顺序执行）

### Step 1：部署开源 Dify
```bash
git clone --depth 1 --branch 1.21.0 https://github.com/langgenius/dify.git ../dify
cd ../dify/docker
cp .env.example .env
docker compose up -d
```
等待 `http://localhost/console/api/setup` 返回 HTTP `200`（通常 30–60 秒）。
*(国内环境若拉取镜像报 403/超时，请在 Docker Engine 配置 `registry-mirrors` 后重试。)*

### Step 2：自动初始化 Dify（模型 + RAG 知识库 + 飞书工具 + Chatflow）
回到本仓库根目录执行：
```bash
python3 -m pip install -q pyyaml requests
python3 dify-config/setup_dify.py
```
脚本会自动完成：
1. 初始化 Dify 管理员账号（默认 `admin@deskpet.local` / `DeskPet2026!`，可用环境变量自定义）
2. 安装官方 `langgenius/deepseek` 插件并写入 `LLM_API_KEY`，设默认模型为 `deepseek-flash`
3. 注册自定义工具「飞书工具」（`sendFeishuMessage`），自动替换 `dify-config/feishu-tool-openapi.json` 中的 Webhook 地址
4. 创建经济模式 RAG 知识库「智能桌宠实训知识库」，上传 `dify-config/knowledge-base/smart-desk-pet-kb.md` 并等待分段索引完成
5. 导入 `dify-config/desk-pet-chatflow.yml` 的工作流结构，自动绑定新建的知识库 ID 与飞书工具 Provider ID，保存并发布
6. 生成 App API Key 并自动写入仓库根目录 `.env`

> **手动导入备选方案**：若想在 Dify 网页界面手动操作，顺序为：① 在设置安装 DeepSeek 插件并填 Key → ② 在「工具 → 自定义」导入 `dify-config/feishu-tool-openapi.json`（把 `servers[0].url` 改为真实 Webhook）→ ③ 在「知识库」新建经济模式知识库上传 `smart-desk-pet-kb.md` → ④ 在「工作室 → 导入 DSL 文件」选择 `dify-config/desk-pet-chatflow.yml`，在画布中重新点选「知识库检索」节点关联刚才的知识库，点击发布并复制「访问 API」里的密钥填入 `.env` 的 `DIFY_API_KEY`。

### Step 3：启动 Spring Boot 后端（8080 端口）
- **Docker Compose 方式（推荐，跨平台免配 JDK）**：
  注意：容器内访问宿主机 80 端口的 Dify 时，请确认 `.env` 中 `DIFY_BASE_URL=http://host.docker.internal/v1`（若 Dify 在独立公网机器，则填 `http://<Dify_IP>/v1`）。
  ```bash
  docker compose up -d --build
  ```
- **宿主机直接运行方式**：
  确保 `.env` 中 `DIFY_BASE_URL=http://localhost/v1`，然后：
  ```bash
  set -a && source .env && set +a
  cd backend
  mvn -B package -DskipTests
  java -jar target/deskpet-backend-1.0.0.jar
  ```

### Step 4：启动 Vue3 + Electron 桌面端
```bash
cd desktop
npm install
# Windows / macOS / 带桌面环境的 Linux 启动 Electron 桌面窗口：
npm run electron:dev
# 若只需浏览器端联调：
npm run dev
# 打包桌面安装包（产物输出至 desktop/release/）：
npm run electron:build
```
在桌面端点击左下角「基本设置」，确认后端地址为 `http://localhost:8080`（若后端部署在云服务器则填 `http://<服务器公网IP>:8080`），点击「测试后端与 Dify 连接」确认绿灯通过。

---

## 3. 全链路一键验收测试命令

后端与 Dify 启动后，直接执行以下 4 条命令验收核心功能：

### 3.1 健康检查与开场白
```bash
curl -s http://localhost:8080/api/health
curl -s http://localhost:8080/api/app/info
```
预期：`status: "UP"`, `difyReachable: true`。

### 3.2 RAG 知识库流式问答（SSE）
```bash
curl -N -X POST http://localhost:8080/api/chat/stream \
  -H "Content-Type: application/json" \
  -H "Accept: text/event-stream" \
  -d '{"query":"智能桌宠实训项目的实训代号是什么？默认本地端口约定有哪些？","conversationId":"","user":"test-user"}'
```
预期：逐段输出 `event:status`、`event:message`、`event:done`，回答准确包含 `DESKPET-2026-4D`、`80`、`8080`、`5173`，且 `done` 事件包含 `conversationId` 与 `retrieverResources`。

### 3.3 多轮上下文连贯测试
把上一步返回的 `conversationId` 填入下式：
```bash
curl -N -X POST http://localhost:8080/api/chat/stream \
  -H "Content-Type: application/json" \
  -H "Accept: text/event-stream" \
  -d '{"query":"我刚才问你的实训代号是什么？","conversationId":"<替换成上一步的conversationId>","user":"test-user"}'
```
预期：准确复述 `DESKPET-2026-4D`。

### 3.4 飞书群消息推送测试
```bash
curl -N -X POST http://localhost:8080/api/chat/stream \
  -H "Content-Type: application/json" \
  -H "Accept: text/event-stream" \
  -d '{"query":"发送消息到飞书：全链路联调测试消息","conversationId":"","user":"test-user"}'
```
预期：返回「✅ 飞书消息发送成功！」，并且飞书测试群收到对应文本消息。

---

## 4. 常见排错表

| 现象 | 原因 | 解决方法 |
| --- | --- | --- |
| 后端健康检查报 `Dify 鉴权失败 (401)` | `DIFY_API_KEY` 填错或 Chatflow 未发布 | 在 Dify 点击「发布」，重新复制「访问 API」中的 `app-...` 密钥更新 `.env` 后重启后端 |
| 后端容器内连接 `http://localhost/v1` 失败 | Docker 容器内 `localhost` 指向容器自身 | 将 `.env` 中 `DIFY_BASE_URL` 改为 `http://host.docker.internal/v1` |
| 飞书群未收到消息或报关键词/签名错误 | 飞书机器人勾选了安全校验 | 在飞书群机器人设置取消勾选自定义关键词/IP白名单/签名校验 |
| `npm install` 后 Vite 报 `esbuild` 找不到可执行文件 | npm 安全策略拦截了 postinstall | 在 `desktop/` 执行 `node node_modules/esbuild/install.js`（Electron 同理执行 `node node_modules/electron/install.js`） |
| 远程云服务器无法从本机桌面端连上 `8080` | 云厂商安全组未放行端口 | 在阿里云/腾讯云控制台安全组放行 TCP `8080`（以及如需网页访问 Dify 则放行 `80`） |
