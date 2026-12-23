package com.deskpet.backend;

import com.deskpet.backend.config.DifyProperties;
import com.deskpet.backend.dto.ChatStreamRequest;
import com.deskpet.backend.service.DifyStreamService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.ExchangeFunction;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;

import static org.assertj.core.api.Assertions.assertThat;

class DifyStreamServiceTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void returnsConfigErrorWhenApiKeyMissing() {
        DifyProperties props = new DifyProperties();
        props.setApiKey("");
        WebClient client = WebClient.builder().baseUrl("http://localhost/v1").build();
        DifyStreamService service = new DifyStreamService(client, props, objectMapper);

        StepVerifier.create(service.streamChat(new ChatStreamRequest("hello", "", "u1")))
                .assertNext(sse -> {
                    assertThat(sse.event()).isEqualTo("error");
                    assertThat(sse.data()).contains("CONFIG_ERROR");
                })
                .verifyComplete();
    }

    @Test
    void mapsAuthFailureToClearChineseError() {
        DifyProperties props = new DifyProperties();
        props.setApiKey("app-test-key");
        ExchangeFunction exchange = req -> Mono.just(
                ClientResponse.create(HttpStatus.UNAUTHORIZED)
                        .header("Content-Type", "application/json")
                        .body("{\"code\":\"unauthorized\",\"message\":\"Access token is invalid\"}")
                        .build()
        );
        WebClient client = WebClient.builder().baseUrl("http://localhost/v1").exchangeFunction(exchange).build();
        DifyStreamService service = new DifyStreamService(client, props, objectMapper);

        StepVerifier.create(service.streamChat(new ChatStreamRequest("hello", "", "u1")))
                .assertNext((ServerSentEvent<String> sse) -> {
                    assertThat(sse.event()).isEqualTo("error");
                    assertThat(sse.data()).contains("AUTH_FAILED").contains("鉴权失败");
                })
                .verifyComplete();
    }
}
