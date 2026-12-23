package com.deskpet.backend.controller;

import com.deskpet.backend.dto.ChatStopRequest;
import com.deskpet.backend.dto.ChatStreamRequest;
import com.deskpet.backend.service.DifyStreamService;
import jakarta.validation.Valid;
import org.springframework.http.MediaType;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.util.Map;

@RestController
@RequestMapping("/api")
public class ChatController {

    private final DifyStreamService difyStreamService;

    public ChatController(DifyStreamService difyStreamService) {
        this.difyStreamService = difyStreamService;
    }

    @PostMapping(value = "/chat/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public Flux<ServerSentEvent<String>> streamChat(@Valid @RequestBody ChatStreamRequest request) {
        return difyStreamService.streamChat(request);
    }

    @PostMapping("/chat/stop")
    public Mono<Map<String, Object>> stopChat(@Valid @RequestBody ChatStopRequest request) {
        return difyStreamService.stopChat(request);
    }

    @GetMapping("/app/info")
    public Mono<Map<String, Object>> getAppInfo() {
        return difyStreamService.fetchAppInfo();
    }

    @GetMapping("/health")
    public Mono<Map<String, Object>> health() {
        return difyStreamService.checkHealth();
    }
}
