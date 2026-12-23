# OpenCode CLI worker. Built FROM the Mira worker image.
#   docker build -f deploy/cli-workers/opencode/Dockerfile \
#     --build-arg WORKER_IMAGE=mira-review-bot:worker \
#     -t mira-review-bot:worker-opencode .
ARG WORKER_IMAGE=mira-review-bot:worker
FROM ${WORKER_IMAGE}
RUN npm install -g @opencode/cli@2.6.7
COPY deploy/cli-workers/opencode/harness /app/harness-cli
ENV WORKER_ENGINE=cli \
    MIRA_HARNESS_DIR=/app/harness-cli \
    WORKER_MODELS=opencode/deepseek-v4.1-flash-free
