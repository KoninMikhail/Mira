# Example: a Mira worker that reviews with the Claude Code CLI.
# Build from the repository root:
#   docker build -f examples/cli-claude-code/Dockerfile \
#     --build-arg WORKER_IMAGE=ghcr.io/<owner>/<repo>/worker-api:<version> \
#     -t mira-worker-claude-code .
ARG WORKER_IMAGE
FROM ${WORKER_IMAGE}
# Pin the CLI version you tested.
RUN npm install -g @anthropic-ai/claude-code
COPY examples/cli-claude-code/harness /app/harness-claude-code
ENV MIRA_HARNESS_DIR=/app/harness-claude-code \
    WORKER_ENGINE=cli
