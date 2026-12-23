# Codex CLI worker. Built FROM the Mira worker image.
#   docker build -f deploy/cli-workers/codex/Dockerfile \
#     --build-arg WORKER_IMAGE=mira-review-bot:worker \
#     -t mira-review-bot:worker-codex .
ARG WORKER_IMAGE=mira-review-bot:worker
FROM ${WORKER_IMAGE}
RUN npm install -g @openai/codex@0.179.0
COPY deploy/cli-workers/codex/harness /app/harness-cli
ENV WORKER_ENGINE=cli \
    MIRA_HARNESS_DIR=/app/harness-cli \
    WORKER_MODELS=gpt-5.5
