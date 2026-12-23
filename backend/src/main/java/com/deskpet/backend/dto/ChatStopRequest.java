package com.deskpet.backend.dto;

import jakarta.validation.constraints.NotBlank;

public record ChatStopRequest(
        @NotBlank(message = "taskId 不能为空") String taskId,
        String user
) {
    public String resolvedUser() {
        return (user == null || user.isBlank()) ? "desk-pet-user" : user.trim();
    }
}
