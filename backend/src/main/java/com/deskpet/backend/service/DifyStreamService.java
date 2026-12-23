package com.deskpet.backend.service;

import com.deskpet.backend.config.DifyProperties;
import com.deskpet.backend.dto.ChatStopRequest;
import com.deskpet.backend.dto.ChatStreamRequest;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.netty.handler.timeout.ReadTimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientRequestException;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.net.ConnectException;
import java.time.Duration;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

@Service
public class DifyStreamService {

    private static final Logger log = LoggerFactory.getLogger(DifyStreamService.class);
    private static final ParameterizedTypeReference<ServerSentEvent<String>> SSE_TYPE =
            new ParameterizedTypeReference<>() {};

    private final WebClient difyWebClient;
    private final DifyProperties difyProperties;
    private final ObjectMapper objectMapper;

    public DifyStreamService(WebClient difyWebClient, DifyProperties difyProperties, ObjectMapper objectMapper) {
        this.difyWebClient = difyWebClient;
        this.difyProperties = difyProperties;
        this.objectMapper = objectMapper;
    }

    public Flux<ServerSentEvent<String>> streamChat(ChatStreamRequest request) {
        if (!difyProperties.isApiKeyConfigured()) {
            return Flux.just(buildErrorEvent(
                    "CONFIG_ERROR",
                    "后端尚未配置有效的 DIFY_API_KEY，请在 application.yml 或环境变量中配置后重启服务。"
            ));
        }

        Map<String, Object> payload = new HashMap<>();
        payload.put("inputs", Map.of());
        payload.put("query", request.query());
        payload.put("response_mode", "streaming");
        payload.put("conversation_id", request.resolvedConversationId());
        payload.put("user", request.resolvedUser());

        AtomicBoolean doneEmitted = new AtomicBoolean(false);
        AtomicReference<String> lastConversationId = new AtomicReference<>(request.resolvedConversationId());
        AtomicReference<String> lastMessageId = new AtomicReference<>("");
        AtomicReference<String> lastTaskId = new AtomicReference<>("");
        AtomicReference<JsonNode> lastResources = new AtomicReference<>(null);

        return difyWebClient.post()
                .uri("/chat-messages")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + difyProperties.getApiKey())
                .contentType(MediaType.APPLICATION_JSON)
                .accept(MediaType.TEXT_EVENT_STREAM)
                .bodyValue(payload)
                .exchangeToFlux(response -> {
                    HttpStatusCode status = response.statusCode();
                    if (status.isError()) {
                        return response.bodyToMono(String.class)
                                .defaultIfEmpty("")
                                .flatMapMany(body -> Flux.just(mapHttpErrorEvent(status.value(), body)));
                    }
                    return response.bodyToFlux(SSE_TYPE)
                            .concatMap(sse -> handleDifySseFrame(
                                    sse,
                                    doneEmitted,
                                    lastConversationId,
                                    lastMessageId,
                                    lastTaskId,
                                    lastResources
                            ))
                            .concatWith(Flux.defer(() -> {
                                if (doneEmitted.compareAndSet(false, true)) {
                                    return Flux.just(buildDoneEvent(
                                            lastConversationId.get(),
                                            lastMessageId.get(),
                                            lastTaskId.get(),
                                            lastResources.get()
                                    ));
                                }
                                return Flux.empty();
                            }));
                })
                .timeout(Duration.ofSeconds(difyProperties.getResponseTimeoutSeconds()))
                .onErrorResume(ex -> {
                    log.warn("Error while streaming from Dify: {}", ex.getMessage());
                    return Flux.just(mapThrowableErrorEvent(ex));
                });
    }

    public Mono<Map<String, Object>> stopChat(ChatStopRequest request) {
        if (!difyProperties.isApiKeyConfigured()) {
            return Mono.just(Map.of("result", "error", "message", "DIFY_API_KEY 未配置"));
        }
        return difyWebClient.post()
                .uri("/chat-messages/{taskId}/stop", request.taskId())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + difyProperties.getApiKey())
                .contentType(MediaType.APPLICATION_JSON)
                .bodyValue(Map.of("user", request.resolvedUser()))
                .retrieve()
                .bodyToMono(String.class)
                .timeout(Duration.ofSeconds(10))
                .map(body -> Map.<String, Object>of("result", "success", "detail", body))
                .onErrorResume(ex -> {
                    log.debug("Stop Dify task {} finished with warning: {}", request.taskId(), ex.getMessage());
                    return Mono.just(Map.of("result", "ignored", "message", ex.getMessage() == null ? "stop failed" : ex.getMessage()));
                });
    }

    public Mono<Map<String, Object>> fetchAppInfo() {
        Map<String, Object> fallback = new LinkedHashMap<>();
        fallback.put("openingStatement", "你好！我是你的智能桌宠助手，支持知识库检索问答、多轮连续对话以及飞书群消息推送。");
        fallback.put("suggestedQuestions", java.util.List.of(
                "智能桌宠实训项目的实训代号是什么？默认本地端口约定有哪些？",
                "请用表格总结一下四天实训安排",
                "发送消息到飞书：桌宠桌面端与后端 SSE 联调成功！"
        ));
        fallback.put("difyConfigured", difyProperties.isApiKeyConfigured());

        if (!difyProperties.isApiKeyConfigured()) {
            return Mono.just(fallback);
        }

        return difyWebClient.get()
                .uri("/parameters")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + difyProperties.getApiKey())
                .retrieve()
                .bodyToMono(String.class)
                .timeout(Duration.ofSeconds(8))
                .map(body -> {
                    try {
                        JsonNode root = objectMapper.readTree(body);
                        Map<String, Object> info = new LinkedHashMap<>();
                        String opening = root.path("opening_statement").asText("");
                        info.put("openingStatement", opening.isBlank() ? fallback.get("openingStatement") : opening);
                        JsonNode suggested = root.path("suggested_questions");
                        if (suggested.isArray() && !suggested.isEmpty()) {
                            java.util.List<String> list = new java.util.ArrayList<>();
                            suggested.forEach(n -> {
                                String q = n.asText("").trim();
                                if (!q.isEmpty()) list.add(q);
                            });
                            info.put("suggestedQuestions", list.isEmpty() ? fallback.get("suggestedQuestions") : list);
                        } else {
                            info.put("suggestedQuestions", fallback.get("suggestedQuestions"));
                        }
                        info.put("difyConfigured", true);
                        return info;
                    } catch (Exception e) {
                        return fallback;
                    }
                })
                .onErrorReturn(fallback);
    }

    public Mono<Map<String, Object>> checkHealth() {
        Map<String, Object> base = new LinkedHashMap<>();
        base.put("status", "UP");
        base.put("difyBaseUrl", difyProperties.getNormalizedBaseUrl());
        base.put("difyConfigured", difyProperties.isApiKeyConfigured());

        if (!difyProperties.isApiKeyConfigured()) {
            base.put("difyReachable", false);
            base.put("message", "后端已启动，但尚未配置 DIFY_API_KEY");
            return Mono.just(base);
        }

        return difyWebClient.get()
                .uri("/parameters")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + difyProperties.getApiKey())
                .exchangeToMono(resp -> {
                    int code = resp.statusCode().value();
                    return resp.releaseBody().then(Mono.fromSupplier(() -> {
                        Map<String, Object> res = new LinkedHashMap<>(base);
                        if (code >= 200 && code < 300) {
                            res.put("difyReachable", true);
                            res.put("message", "后端与 Dify 连接正常");
                        } else if (code == 401 || code == 403) {
                            res.put("difyReachable", false);
                            res.put("message", "Dify 鉴权失败（HTTP " + code + "），请检查 DIFY_API_KEY");
                        } else {
                            res.put("difyReachable", false);
                            res.put("message", "Dify 返回异常状态码：HTTP " + code);
                        }
                        return res;
                    }));
                })
                .timeout(Duration.ofSeconds(6))
                .onErrorResume(ex -> {
                    Map<String, Object> res = new LinkedHashMap<>(base);
                    res.put("difyReachable", false);
                    res.put("message", "无法连接到 Dify 服务：" + ex.getMessage());
                    return Mono.just(res);
                });
    }

    private Flux<ServerSentEvent<String>> handleDifySseFrame(
            ServerSentEvent<String> sse,
            AtomicBoolean doneEmitted,
            AtomicReference<String> lastConversationId,
            AtomicReference<String> lastMessageId,
            AtomicReference<String> lastTaskId,
            AtomicReference<JsonNode> lastResources
    ) {
        String rawData = sse.data();
        if (rawData == null || rawData.isBlank()) {
            return Flux.empty();
        }
        String trimmed = rawData.trim();
        if ("[DONE]".equals(trimmed)) {
            return Flux.empty();
        }

        try {
            JsonNode root = objectMapper.readTree(trimmed);
            String event = root.path("event").asText(sse.event() != null ? sse.event() : "");

            String convId = root.path("conversation_id").asText("");
            if (!convId.isBlank()) lastConversationId.set(convId);

            String msgId = root.path("message_id").asText("");
            if (!msgId.isBlank()) lastMessageId.set(msgId);

            String taskId = root.path("task_id").asText("");
            if (!taskId.isBlank()) lastTaskId.set(taskId);

            return switch (event) {
                case "message", "agent_message" -> {
                    String answer = root.path("answer").asText("");
                    if (answer.isEmpty()) {
                        yield Flux.empty();
                    }
                    ObjectNode out = objectMapper.createObjectNode();
                    out.put("type", "delta");
                    out.put("answer", answer);
                    out.put("conversationId", lastConversationId.get());
                    out.put("messageId", lastMessageId.get());
                    out.put("taskId", lastTaskId.get());
                    yield Flux.just(ServerSentEvent.<String>builder()
                            .event("message")
                            .data(objectMapper.writeValueAsString(out))
                            .build());
                }
                case "node_started", "node_finished" -> {
                    JsonNode dataNode = root.path("data");
                    String nodeTitle = dataNode.path("title").asText("");
                    String nodeType = dataNode.path("node_type").asText("");
                    if (nodeTitle.isBlank()) {
                        yield Flux.empty();
                    }
                    ObjectNode out = objectMapper.createObjectNode();
                    out.put("type", "status");
                    out.put("status", "node_started".equals(event) ? "started" : "finished");
                    out.put("nodeTitle", nodeTitle);
                    out.put("nodeType", nodeType);
                    out.put("conversationId", lastConversationId.get());
                    out.put("taskId", lastTaskId.get());
                    yield Flux.just(ServerSentEvent.<String>builder()
                            .event("status")
                            .data(objectMapper.writeValueAsString(out))
                            .build());
                }
                case "message_end" -> {
                    JsonNode resources = root.path("metadata").path("retriever_resources");
                    if (resources.isArray() && !resources.isEmpty()) {
                        lastResources.set(resources);
                    }
                    if (doneEmitted.compareAndSet(false, true)) {
                        yield Flux.just(buildDoneEvent(
                                lastConversationId.get(),
                                lastMessageId.get(),
                                lastTaskId.get(),
                                lastResources.get()
                        ));
                    }
                    yield Flux.empty();
                }
                case "workflow_finished" -> {
                    // Wait for message_end which carries retriever_resources, or emit done via concatWith fallback.
                    yield Flux.empty();
                }
                case "error" -> {
                    doneEmitted.set(true);
                    String code = root.path("code").asText("DIFY_STREAM_ERROR");
                    String message = root.path("message").asText("Dify 流式生成过程中发生错误");
                    yield Flux.just(buildErrorEvent(code, message));
                }
                default -> Flux.empty();
            };
        } catch (Exception e) {
            log.debug("Skipping non-JSON SSE payload from Dify: {}", trimmed);
            return Flux.empty();
        }
    }

    private ServerSentEvent<String> buildDoneEvent(
            String conversationId,
            String messageId,
            String taskId,
            JsonNode retrieverResources
    ) {
        try {
            ObjectNode out = objectMapper.createObjectNode();
            out.put("type", "done");
            out.put("conversationId", conversationId == null ? "" : conversationId);
            out.put("messageId", messageId == null ? "" : messageId);
            out.put("taskId", taskId == null ? "" : taskId);
            if (retrieverResources != null && retrieverResources.isArray()) {
                ArrayNode slimResources = objectMapper.createArrayNode();
                for (JsonNode r : retrieverResources) {
                    ObjectNode item = objectMapper.createObjectNode();
                    item.put("datasetName", r.path("dataset_name").asText(""));
                    item.put("documentName", r.path("document_name").asText(""));
                    item.put("content", r.path("content").asText(""));
                    item.put("score", r.path("score").asDouble(0.0));
                    slimResources.add(item);
                }
                out.set("retrieverResources", slimResources);
            }
            return ServerSentEvent.<String>builder()
                    .event("done")
                    .data(objectMapper.writeValueAsString(out))
                    .build();
        } catch (Exception e) {
            return ServerSentEvent.<String>builder()
                    .event("done")
                    .data("{\"type\":\"done\"}")
                    .build();
        }
    }

    private ServerSentEvent<String> mapHttpErrorEvent(int statusCode, String body) {
        String upstreamMessage = extractDifyMessage(body);
        if (statusCode == 401 || statusCode == 403) {
            return buildErrorEvent("AUTH_FAILED",
                    "Dify 鉴权失败（HTTP " + statusCode + "）：请检查 DIFY_API_KEY 是否正确且应用已发布。"
                            + (upstreamMessage.isBlank() ? "" : " 详情：" + upstreamMessage));
        }
        if (statusCode == 404) {
            return buildErrorEvent("NOT_FOUND",
                    "Dify 会话或接口不存在（HTTP 404）：请检查 DIFY_BASE_URL，或新建会话后重试。"
                            + (upstreamMessage.isBlank() ? "" : " 详情：" + upstreamMessage));
        }
        if (statusCode == 400) {
            return buildErrorEvent("BAD_REQUEST",
                    "请求参数异常（HTTP 400）：" + (upstreamMessage.isBlank() ? body : upstreamMessage));
        }
        return buildErrorEvent("UPSTREAM_ERROR",
                "Dify 服务返回异常（HTTP " + statusCode + "）：" + (upstreamMessage.isBlank() ? body : upstreamMessage));
    }

    private ServerSentEvent<String> mapThrowableErrorEvent(Throwable ex) {
        Throwable cause = ex;
        while (cause != null) {
            if (cause instanceof TimeoutException || cause instanceof ReadTimeoutException) {
                return buildErrorEvent("TIMEOUT", "调用 Dify 服务超时，请检查模型接口响应速度或稍后重试。");
            }
            if (cause instanceof ConnectException) {
                return buildErrorEvent("CONNECTION_FAILED",
                        "无法连接到 Dify 服务（" + difyProperties.getNormalizedBaseUrl() + "），请确认 Dify 已启动。");
            }
            cause = cause.getCause();
        }
        if (ex instanceof WebClientRequestException) {
            return buildErrorEvent("CONNECTION_FAILED", "连接 Dify 服务失败：" + ex.getMessage());
        }
        return buildErrorEvent("INTERNAL_ERROR", "后端处理流式对话失败：" + (ex.getMessage() == null ? "未知错误" : ex.getMessage()));
    }

    private String extractDifyMessage(String body) {
        if (body == null || body.isBlank()) return "";
        try {
            JsonNode node = objectMapper.readTree(body);
            String msg = node.path("message").asText("");
            if (!msg.isBlank()) return msg;
            return node.path("code").asText("");
        } catch (Exception ignored) {
            return body.length() > 200 ? body.substring(0, 200) : body;
        }
    }

    private ServerSentEvent<String> buildErrorEvent(String code, String message) {
        try {
            ObjectNode out = objectMapper.createObjectNode();
            out.put("type", "error");
            out.put("code", code);
            out.put("message", message);
            return ServerSentEvent.<String>builder()
                    .event("error")
                    .data(objectMapper.writeValueAsString(out))
                    .build();
        } catch (Exception e) {
            return ServerSentEvent.<String>builder()
                    .event("error")
                    .data("{\"type\":\"error\",\"code\":\"INTERNAL_ERROR\",\"message\":\"服务异常\"}")
                    .build();
        }
    }
}
