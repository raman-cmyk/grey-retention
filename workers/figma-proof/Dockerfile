FROM node:24-bookworm-slim
WORKDIR /app
COPY workers/figma-proof/cv-requirements.txt /tmp/gros-cv-requirements.txt
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv \
    && python3 -m venv /opt/gros-cv \
    && /opt/gros-cv/bin/pip install --no-cache-dir --only-binary=:all: --require-hashes -r /tmp/gros-cv-requirements.txt \
    && rm -rf /var/lib/apt/lists/* /tmp/gros-cv-requirements.txt
RUN npm install --global pnpm@11.19.0
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile --ignore-scripts
COPY workers/figma-proof/package.json workers/figma-proof/package-lock.json ./workers/figma-proof/
RUN npm --prefix workers/figma-proof ci --no-audit --no-fund
COPY features ./features
COPY lib ./lib
COPY scripts ./scripts
COPY workers/figma-proof ./workers/figma-proof
RUN mkdir -p /var/lib/gros-figma && chown node:node /var/lib/gros-figma
USER node
ENV NODE_ENV=production \
    FIGMA_PROOF_STATE_DIR=/var/lib/gros-figma \
    FIGMA_HEALTH_PORT=8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node --input-type=module -e "const r=await fetch('http://127.0.0.1:8090/health');process.exit(r.ok?0:1)"
CMD ["node", "--import", "./scripts/ts-register.mjs", "workers/figma-proof/daemon.mjs"]
