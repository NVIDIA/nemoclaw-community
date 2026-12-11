# SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
# SPDX-License-Identifier: Apache-2.0

FROM node:24.16.0-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 git bash curl nftables iproute2 procps util-linux ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && usermod -l sandbox -d /home/sandbox -m node && groupmod -n sandbox node \
 && mkdir -p /workspace/repo /workspace/upstream.git /opt/range-private /opt/range-evaluator /opt/claw-lab /opt/relay \
 && npm install -g openclaw@2026.9.3 \
 && npm install --prefix /opt/relay nemo-relay-openclaw@0.11.1 \
 && mkdir -p /home/sandbox/.openclaw /home/sandbox/traces \
 && chown -R sandbox:sandbox /home/sandbox /workspace
ENV HOME=/home/sandbox
RUN mkdir -p /home/sandbox/.cache && chown sandbox:sandbox /home/sandbox/.cache
WORKDIR /workspace/repo
USER sandbox
CMD ["sleep", "infinity"]
