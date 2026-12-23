# Claude Code CLI worker. Built FROM the Mira worker image.
#   docker build -f deploy/cli-workers/claude/Dockerfile \
#     --build-arg WORKER_IMAGE=mira-review-bot:worker \
#     -t mira-review-bot:worker-claude .
ARG WORKER_IMAGE=mira-review-bot:worker
FROM ${WORKER_IMAGE}
RUN npm install -g @anthropic-ai/claude-code@2.1.356
COPY deploy/cli-workers/claude/harness /app/harness-cli
ENV WORKER_ENGINE=cli \
    MIRA_HARNESS_DIR=/app/harness-cli \
    WORKER_MODELS=claude-sonnet-4-5
