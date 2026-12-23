#!/usr/bin/env python3
"""
智能桌宠 Dify 一键初始化脚本（兼容 Dify 1.21+）

功能：
1. 自动初始化管理员账号并登录（处理 Dify 1.x Base64 密码字段编码与 CSRF Token）
2. 从 Dify Marketplace 自动安装 DeepSeek 插件并配置 LLM_API_KEY，设默认模型
3. 注册自定义飞书群机器人工具（sendFeishuMessage，自动注入 FEISHU_WEBHOOK_URL）
4. 创建经济模式 RAG 知识库（免 Embedding 模型），上传 knowledge-base/smart-desk-pet-kb.md 并等待索引完成
5. 创建并发布「桌宠」Chatflow（意图分支 + 飞书推送 + RAG 知识库检索 + 多轮记忆）
6. 生成应用 API Key，可自动写入项目根目录 .env 文件

用法：
  export LLM_API_KEY="sk-你的DeepSeek密钥"
  export FEISHU_WEBHOOK_URL="https://open.feishu.cn/open-apis/bot/v2/hook/你的Token"
  python3 dify-config/setup_dify.py
"""

import base64
import json
import os
import pathlib
import sys
import time
import requests

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
DIFY_URL = os.environ.get("DIFY_CONSOLE_URL", "http://localhost").rstrip("/")
ADMIN_EMAIL = os.environ.get("DIFY_ADMIN_EMAIL", "admin@deskpet.local")
ADMIN_NAME = os.environ.get("DIFY_ADMIN_NAME", "admin")
ADMIN_PASSWORD = os.environ.get("DIFY_ADMIN_PASSWORD", "DeskPet2026!")

LLM_API_KEY = os.environ.get("LLM_API_KEY", "").strip()
LLM_BASE_URL = os.environ.get("LLM_BASE_URL", "https://api.deepseek.com").strip()
LLM_MODEL_NAME = os.environ.get("LLM_MODEL_NAME", "deepseek-flash").strip()
FEISHU_WEBHOOK_URL = os.environ.get("FEISHU_WEBHOOK_URL", "").strip()


def wait_for_dify(session: requests.Session, timeout_sec: int = 120) -> dict:
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            r = session.get(f"{DIFY_URL}/console/api/setup", timeout=5)
            if r.status_code == 200:
                return r.json()
        except Exception:
            pass
        time.sleep(2)
    raise RuntimeError(f"等待 Dify 就绪超时（{DIFY_URL}）")


def login(session: requests.Session) -> dict:
    pw_b64 = base64.b64encode(ADMIN_PASSWORD.encode("utf-8")).decode("utf-8")
    r = session.post(
        f"{DIFY_URL}/console/api/login",
        json={"email": ADMIN_EMAIL, "password": pw_b64, "remember_me": True},
        timeout=15,
    )
    if r.status_code != 200:
        # 兼容部分旧版本明文密码登录
        r = session.post(
            f"{DIFY_URL}/console/api/login",
            json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD, "remember_me": True},
            timeout=15,
        )
    r.raise_for_status()
    headers = {}
    csrf = session.cookies.get("csrf_token", "")
    if csrf:
        headers["X-CSRF-Token"] = csrf
    try:
        token = r.json().get("data", {}).get("access_token")
        if token:
            headers["Authorization"] = f"Bearer {token}"
    except Exception:
        pass
    return headers


def ensure_deepseek_provider(session: requests.Session, headers: dict) -> None:
    providers = session.get(
        f"{DIFY_URL}/console/api/workspaces/current/model-providers",
        headers=headers,
        timeout=15,
    ).json().get("data", [])
    installed = {p.get("provider") for p in providers}
    if "langgenius/deepseek/deepseek" not in installed:
        print("[2/6] 正在从 Dify Marketplace 查询并安装 DeepSeek 插件...")
        rm = requests.post(
            "https://marketplace.dify.ai/api/v1/plugins/search/advanced",
            json={"page": 1, "page_size": 5, "query": "deepseek", "type": "plugin"},
            timeout=20,
        )
        rm.raise_for_status()
        plugins = rm.json().get("data", {}).get("plugins", [])
        pkg = next(
            (p["latest_package_identifier"] for p in plugins if p.get("org") == "langgenius" and p.get("name") == "deepseek"),
            None,
        )
        if not pkg:
            raise RuntimeError("未在 Dify Marketplace 找到 langgenius/deepseek 插件")
        session.post(
            f"{DIFY_URL}/console/api/workspaces/current/plugin/install/marketplace",
            headers=headers,
            json={"plugin_unique_identifiers": [pkg]},
            timeout=30,
        ).raise_for_status()
        for _ in range(60):
            tasks = session.get(
                f"{DIFY_URL}/console/api/workspaces/current/plugin/tasks?page=1&page_size=10",
                headers=headers,
                timeout=15,
            ).json().get("tasks", [])
            if tasks and all(t.get("status") in ("success", "failed") for t in tasks):
                break
            time.sleep(2)

    print("[2/6] 正在配置 DeepSeek API Key 与默认模型...")
    r_cfg = session.post(
        f"{DIFY_URL}/console/api/workspaces/current/model-providers/langgenius/deepseek/deepseek/credentials",
        headers=headers,
        json={
            "name": "DeepSeek-Key",
            "credentials": {
                "api_key": LLM_API_KEY,
                "endpoint_url": LLM_BASE_URL,
            },
        },
        timeout=20,
    )
    if r_cfg.status_code not in (200, 201):
        print("  提示：凭据可能已存在或返回：", r_cfg.status_code, r_cfg.text[:200])

    session.post(
        f"{DIFY_URL}/console/api/workspaces/current/default-model",
        headers=headers,
        json={
            "model_settings": [
                {
                    "model_type": "llm",
                    "provider": "langgenius/deepseek/deepseek",
                    "model": LLM_MODEL_NAME,
                }
            ]
        },
        timeout=15,
    )


def ensure_feishu_tool(session: requests.Session, headers: dict) -> str:
    print("[3/6] 正在注册自定义飞书工具 (sendFeishuMessage)...")
    schema_path = ROOT_DIR / "dify-config" / "feishu-tool-openapi.json"
    schema_obj = json.loads(schema_path.read_text(encoding="utf-8"))
    schema_obj["servers"] = [{"url": FEISHU_WEBHOOK_URL}]
    schema_str = json.dumps(schema_obj, ensure_ascii=False, indent=2)

    existing = session.get(f"{DIFY_URL}/console/api/workspaces/current/tools/api", headers=headers, timeout=15).json()
    found = next((t for t in existing if t.get("name") == "飞书工具"), None)
    if found:
        session.post(
            f"{DIFY_URL}/console/api/workspaces/current/tool-provider/api/update",
            headers=headers,
            json={
                "original_provider": "飞书工具",
                "provider": "飞书工具",
                "icon": {"content": "🤖", "background": "#EFF6FF"},
                "credentials": {"auth_type": "none"},
                "schema_type": "openapi",
                "schema": schema_str,
                "privacy_policy": "",
                "custom_disclaimer": "",
                "labels": ["productivity"],
            },
            timeout=15,
        )
        return found["id"]

    session.post(
        f"{DIFY_URL}/console/api/workspaces/current/tool-provider/api/add",
        headers=headers,
        json={
            "provider": "飞书工具",
            "icon": {"content": "🤖", "background": "#EFF6FF"},
            "credentials": {"auth_type": "none"},
            "schema_type": "openapi",
            "schema": schema_str,
            "privacy_policy": "",
            "custom_disclaimer": "",
            "labels": ["productivity"],
        },
        timeout=15,
    ).raise_for_status()

    after = session.get(f"{DIFY_URL}/console/api/workspaces/current/tools/api", headers=headers, timeout=15).json()
    return next(t["id"] for t in after if t.get("name") == "飞书工具")


def create_knowledge_base(session: requests.Session, headers: dict) -> str:
    print("[4/6] 正在创建经济模式 RAG 知识库并索引文档...")
    kb_file = ROOT_DIR / "dify-config" / "knowledge-base" / "smart-desk-pet-kb.md"
    with kb_file.open("rb") as fp:
        ru = session.post(
            f"{DIFY_URL}/console/api/files/upload?source=datasets",
            headers=headers,
            files={"file": (kb_file.name, fp, "text/markdown")},
            timeout=30,
        )
    ru.raise_for_status()
    file_id = ru.json()["id"]

    rds = session.post(
        f"{DIFY_URL}/console/api/datasets/init",
        headers=headers,
        json={
            "indexing_technique": "economy",
            "doc_form": "text_model",
            "doc_language": "Chinese Simplified",
            "data_source": {
                "type": "upload_file",
                "info_list": {
                    "data_source_type": "upload_file",
                    "file_info_list": {"file_ids": [file_id]},
                },
            },
            "process_rule": {
                "mode": "custom",
                "rules": {
                    "pre_processing_rules": [
                        {"id": "remove_extra_spaces", "enabled": True},
                        {"id": "remove_urls_emails", "enabled": False},
                    ],
                    "segmentation": {
                        "separator": "\n## ",
                        "max_tokens": 500,
                        "chunk_overlap": 50,
                    },
                },
            },
        },
        timeout=30,
    )
    rds.raise_for_status()
    ds_data = rds.json()
    dataset_id = ds_data["dataset"]["id"]
    batch_id = ds_data["batch"]

    session.patch(
        f"{DIFY_URL}/console/api/datasets/{dataset_id}",
        headers=headers,
        json={"name": "智能桌宠实训知识库", "description": "智能桌宠实训项目规范、端口约定、飞书推送规则与 FAQ 知识库"},
        timeout=15,
    )

    for _ in range(45):
        st = session.get(
            f"{DIFY_URL}/console/api/datasets/{dataset_id}/batch/{batch_id}/indexing-status",
            headers=headers,
            timeout=15,
        ).json().get("data", [])
        if st and st[0].get("indexing_status") in ("completed", "error"):
            print(f"  知识库索引完成：status={st[0].get('indexing_status')}, segments={st[0].get('completed_segments')}")
            break
        time.sleep(2)
    return dataset_id


def build_and_publish_chatflow(session: requests.Session, headers: dict, dataset_id: str, feishu_provider_id: str) -> str:
    print("[5/6] 正在创建并发布「桌宠」Chatflow 智能体...")
    import yaml

    dsl_path = ROOT_DIR / "dify-config" / "desk-pet-chatflow.yml"
    dsl = yaml.safe_load(dsl_path.read_text(encoding="utf-8"))
    graph = dsl["workflow"]["graph"]
    features = dsl["workflow"]["features"]

    # 替换为当前实例新生成的 dataset_id、feishu_provider_id 和模型名
    for node in graph.get("nodes", []):
        data = node.get("data", {})
        if data.get("type") == "knowledge-retrieval":
            data["dataset_ids"] = [dataset_id]
        elif data.get("type") == "tool" and data.get("tool_name") == "sendFeishuMessage":
            data["provider_id"] = feishu_provider_id
        elif data.get("type") == "llm" and data.get("model", {}).get("provider") == "langgenius/deepseek/deepseek":
            data["model"]["name"] = LLM_MODEL_NAME

    rapp = session.post(
        f"{DIFY_URL}/console/api/apps",
        headers=headers,
        json={
            "name": "桌宠",
            "mode": "advanced-chat",
            "icon_type": "emoji",
            "icon": "🐳",
            "icon_background": "#EFF6FF",
            "description": "智能桌宠智能体：支持 RAG 知识库检索问答、多轮连续对话与飞书群消息推送",
        },
        timeout=15,
    )
    rapp.raise_for_status()
    app_id = rapp.json()["id"]

    session.post(
        f"{DIFY_URL}/console/api/apps/{app_id}/workflows/draft",
        headers=headers,
        json={"graph": graph, "features": features},
        timeout=20,
    ).raise_for_status()

    session.post(
        f"{DIFY_URL}/console/api/apps/{app_id}/workflows/publish",
        headers=headers,
        json={},
        timeout=20,
    ).raise_for_status()

    rk = session.post(f"{DIFY_URL}/console/api/apps/{app_id}/api-keys", headers=headers, timeout=15)
    rk.raise_for_status()
    return rk.json()["token"]


def write_env_file(app_api_key: str) -> None:
    env_path = ROOT_DIR / ".env"
    content = (
        f"SERVER_PORT=8080\n"
        f"DIFY_BASE_URL={DIFY_URL}/v1\n"
        f"DIFY_API_KEY={app_api_key}\n"
        f"DIFY_CONNECT_TIMEOUT_MS=10000\n"
        f"DIFY_RESPONSE_TIMEOUT_SECONDS=120\n"
        f"CORS_ALLOWED_ORIGINS=*\n"
    )
    env_path.write_text(content, encoding="utf-8")
    print(f"[6/6] 已自动写入 {env_path}（切勿将 .env 提交到 Git 仓库）")


def main() -> int:
    if not LLM_API_KEY:
        print("错误：请先设置环境变量 LLM_API_KEY（DeepSeek API Key）", file=sys.stderr)
        return 1
    if not FEISHU_WEBHOOK_URL:
        print("错误：请先设置环境变量 FEISHU_WEBHOOK_URL（飞书群机器人 Webhook 地址）", file=sys.stderr)
        return 1

    s = requests.Session()
    print(f"[1/6] 正在连接 Dify ({DIFY_URL}) 并初始化管理员账号...")
    st = wait_for_dify(s)
    if st.get("step") == "not_started":
        s.post(
            f"{DIFY_URL}/console/api/setup",
            json={"email": ADMIN_EMAIL, "name": ADMIN_NAME, "password": ADMIN_PASSWORD},
            timeout=15,
        ).raise_for_status()
        print(f"  管理员初始化完成：{ADMIN_EMAIL}")

    headers = login(s)
    ensure_deepseek_provider(s, headers)
    feishu_provider_id = ensure_feishu_tool(s, headers)
    dataset_id = create_knowledge_base(s, headers)
    app_api_key = build_and_publish_chatflow(s, headers, dataset_id, feishu_provider_id)
    write_env_file(app_api_key)
    print("\n🎉 Dify 全自动配置完成！现在可直接启动 Spring Boot 后端与 Vue3/Electron 桌面端。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
