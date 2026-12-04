# Release qualification only. Normal kit use does not require Docker.
FROM node:22.22.2-bookworm-slim@sha256:9f6d5975c7dca860947d3915877f85607946403fc55349f39b4bc3688448bb6e
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl git procps libicu72 libssl3 libfontconfig1 libfreetype6 && rm -rf /var/lib/apt/lists/*
RUN curl -fL --retry 2 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2.tar.gz' -o /tmp/jdk.tar.gz && echo 'bb8a93f9ae6e7a693b2b721e85dbeff26ae1a77447985a8d7afcdd9c7cf6222e  /tmp/jdk.tar.gz' | sha256sum -c - && mkdir -p /opt/java && tar -xzf /tmp/jdk.tar.gz -C /opt/java --strip-components=1 && rm /tmp/jdk.tar.gz
ENV JAVA_HOME=/opt/java
ENV PATH=/opt/java/bin:$PATH
WORKDIR /kit
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev && npm rebuild better-sqlite3
COPY src ./src
COPY assets ./assets
COPY scripts/reference/mendix-write.mjs scripts/reference/mendix-qualification.mjs ./scripts/reference/
COPY test/fixtures/mendix ./test/fixtures/mendix
ENTRYPOINT ["node", "scripts/reference/mendix-qualification.mjs"]
CMD ["--output", "/results"]
