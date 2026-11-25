# Local dev image: llmgw API + proxy (port 3456) and the web UI (port 3457).
FROM oven/bun:1.4.5
WORKDIR /app

COPY package.json bun.lock tsconfig.json ./
COPY packages/core/package.json packages/core/
COPY packages/server/package.json packages/server/
COPY packages/cli/package.json packages/cli/
COPY packages/desktop/package.json packages/desktop/
# Electron is only needed for the desktop shell, not inside the container.
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 NEXT_TELEMETRY_DISABLED=1
RUN bun install --frozen-lockfile

COPY . .
RUN ln -s /app/packages/cli/src/index.ts /usr/local/bin/llmgw && chmod +x packages/cli/src/index.ts

ENV LLMGW_HOST=0.0.0.0
EXPOSE 3456 3457
CMD ["bun", "packages/cli/src/index.ts", "serve"]
