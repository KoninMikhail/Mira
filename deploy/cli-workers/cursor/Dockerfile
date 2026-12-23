# Cursor Agent CLI worker. Built FROM the Mira worker image.
#   docker build -f deploy/cli-workers/cursor/Dockerfile \
#     --build-arg WORKER_IMAGE=mira-review-bot:worker \
#     -t mira-review-bot:worker-cursor .
ARG WORKER_IMAGE=mira-review-bot:worker
FROM ${WORKER_IMAGE}
RUN apt-get update \
  && apt-get install -y --no-install-recommends curl bash \
  && rm -rf /var/lib/apt/lists/* \
  && curl https://cursor.com/install -fsS | bash \
  && ln -sf /root/.local/bin/cursor-agent /usr/local/bin/cursor-agent \
  && ln -sf /root/.local/bin/agent /usr/local/bin/agent
ENV PATH="/root/.local/bin:${PATH}"
COPY deploy/cli-workers/cursor/harness /app/harness-cli
ENV WORKER_ENGINE=cli \
    MIRA_HARNESS_DIR=/app/harness-cli \
    WORKER_MODELS=grok-4.7
