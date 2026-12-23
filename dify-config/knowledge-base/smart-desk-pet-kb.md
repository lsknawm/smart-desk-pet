# 智能桌宠实训项目知识库手册

本文档为「智能桌宠桌面端对话应用」的专属知识库（RAG Knowledge Base），供 Dify 智能体在回答项目规范、架构设计、飞书推送约定及实训常见问题时检索使用。

---

## 一、项目基本信息与代号

- **项目名称**：智能桌宠（Smart Desk Pet）桌面端对话应用
- **实训代号**：`DESKPET-2026-4D`
- **实训周期**：共 4 天（第 1 天 Dify 与 RAG、第 2 天 Spring Boot SSE 后端、第 3 天 Vue3 + Electron 桌面端、第 4 天飞书推送接入与整体验收）
- **核心架构**：`Vue3 + Electron 桌面端` → `Java + Spring Boot (WebClient + SSE) 后端` → `Dify Chatflow (DeepSeek + RAG 知识库 + 飞书自定义工具)`
- **默认本地端口约定**：
  - Dify Web 与 API 入口：`http://localhost`（API 基地址 `http://localhost/v1`）
  - Spring Boot 后端服务：`http://localhost:8080`
  - Vue3 前端开发服务：`http://localhost:5173`

---

## 二、桌面端功能验收标准

1. **窗口与界面结构**：基于 Vue3 + Electron 构建桌面端对话窗口，包含左侧会话列表、右侧消息展示区、底部输入区和设置弹窗。
2. **多轮会话管理**：支持新建会话、切换会话、重命名与删除会话，按会话维度持久化保存 Dify 返回的 `conversation_id`，确保多轮连续对话具备上下文记忆。
3. **SSE 流式渲染**：实时接收 Spring Boot 后端推送的 `text/event-stream` 事件流，逐字/逐段展示助手回复内容，并展示当前工作流节点执行状态。
4. **消息排版能力**：清晰区分用户消息与助手消息，支持完整 Markdown 格式（标题、列表、表格、引用、行内代码）及带语法高亮与一键复制的代码块。
5. **交互与配置能力**：提供「停止生成」按钮、加载动画、清晰错误提示（含重试），并支持在设置界面动态配置后端服务地址与一键连通性测试。

---

## 三、Spring Boot 后端接口规范

1. **配置管理**：通过 `application.yml` 与环境变量读取 `DIFY_BASE_URL` 和 `DIFY_API_KEY`，严禁将密钥硬编码提交到 Git 仓库。
2. **流式对话接口**：`POST /api/chat/stream`，响应类型 `text/event-stream;charset=UTF-8`。请求体包含 `query`、`conversationId`（首轮可为空）、`user`。后端通过 `WebClient` 以 `response_mode: "streaming"` 调用 Dify `POST /v1/chat-messages`。
3. **停止生成接口**：`POST /api/chat/stop`，透传 `taskId` 与 `user` 通知 Dify 终止生成任务。
4. **应用信息与健康检查接口**：
   - `GET /api/app/info`：获取 Dify 开场白与推荐问题；
   - `GET /api/health`：检查后端服务状态与 Dify 连通性。
5. **异常处理约定**：当发生 `DIFY_API_KEY` 未配置、鉴权失败（401/403）、超时或连接被拒绝时，统一以结构化 SSE `error` 事件返回可读中文错误信息。

---

## 四、飞书消息推送触发规则与格式约定

1. **触发关键词**：当用户输入包含以下任意意图关键词时，Chatflow 路由至飞书推送分支：
   - `发送消息到飞书`
   - `发送到飞书`
   - `发送飞书`
   - `发飞书`
   - `通知飞书`
2. **标准调用示例**：
   - `发送消息到飞书：今天下午3点在302会议室进行实训中期汇报`
   - `发飞书：后端 SSE 接口已联调通过，请前端同学开始测试`
3. **消息体格式**：Dify 自定义工具 `sendFeishuMessage` 向飞书群机器人 Webhook 发送 POST JSON，包含 `msg_type: "text"` 和 `content: {"text": "提取后的消息正文"}`。
4. **成功判定**：飞书接口返回 JSON 中 `StatusCode == 0` 或 `code == 0` 即判定为「消息发送成功」，否则返回「消息发送失败」及错误原因。

---

## 五、常见问题排查（FAQ）

- **Q1：为什么本地对话没有记住上一轮内容？**
  A：请检查前端是否把第一轮返回的 `conversationId` 传给了后端，以及 Dify Chatflow 中「知识问答」LLM 节点的「记忆（Memory）」开关是否已开启。
- **Q2：Dify 鉴权失败（401）怎么处理？**
  A：在 Dify 应用页面点击右上角「发布」更新版本，再进入左侧「访问 API」生成或复制最新的 `app-...` API Key，更新到后端环境变量 `DIFY_API_KEY` 后重启后端。
- **Q3：Docker 拉取 Dify 镜像超时或报 403 怎么办？**
  A：在 Docker Desktop 的 `Settings → Docker Engine` 中配置国内镜像加速源（`registry-mirrors`），点击 `Apply & restart` 后再执行 `docker compose up -d`。
- **Q4：如何确认 RAG 知识库真的生效了？**
  A：向桌宠提问「智能桌宠实训项目的实训代号是什么？默认本地端口约定有哪些？」，如果能准确回答 `DESKPET-2026-4D` 以及 `80 / 8080 / 5173` 端口，说明知识库检索已成功命中。
