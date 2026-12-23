package com.deskpet.backend.dto;

import jakarta.validation.constraints.NotBlank;

public record ChatStreamRequest(
        @NotBlank(message = "问题内容不能为空") String query,
        String conversationId,
        String user
) {
    public String resolvedUser() {
        return (user == null || user.isBlank()) ? "desk-pet-user" : user.trim();
    }

    public String resolvedConversationId() {
        return conversationId == null ? "" : conversationId.trim();
    }
}
