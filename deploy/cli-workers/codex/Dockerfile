# Codex CLI worker. Built FROM the worker-api image.
#   docker build -f deploy/cli-workers/codex/Dockerfile \
#     --build-arg WORKER_IMAGE=mira-review-bot:worker-api \
#     -t mira-review-bot:worker-cli-codex .
ARG WORKER_IMAGE=mira-review-bot:worker-api
FROM ${WORKER_IMAGE}
RUN npm install -g @openai/codex@0.179.0
COPY deploy/cli-workers/codex/harness /app/harness-cli
ENV WORKER_ENGINE=cli \
    MIRA_HARNESS_DIR=/app/harness-cli \
    WORKER_MODELS=gpt-5.5
