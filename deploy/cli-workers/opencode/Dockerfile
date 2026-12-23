# OpenCode CLI worker. Built FROM the worker-api image.
#   docker build -f deploy/cli-workers/opencode/Dockerfile \
#     --build-arg WORKER_IMAGE=mira-review-bot:worker-api \
#     -t mira-review-bot:worker-cli-opencode .
ARG WORKER_IMAGE=mira-review-bot:worker-api
FROM ${WORKER_IMAGE}
RUN npm install -g @opencode/cli@2.6.7
COPY deploy/cli-workers/opencode/harness /app/harness-cli
ENV WORKER_ENGINE=cli \
    MIRA_HARNESS_DIR=/app/harness-cli \
    WORKER_MODELS=opencode/deepseek-v4.1-flash-free
