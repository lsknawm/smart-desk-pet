package com.deskpet.backend;

import com.deskpet.backend.config.DifyProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;

@SpringBootApplication
@EnableConfigurationProperties(DifyProperties.class)
public class DeskPetBackendApplication {

    public static void main(String[] args) {
        SpringApplication.run(DeskPetBackendApplication.class, args);
    }
}
