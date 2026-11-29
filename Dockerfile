FROM node:24-bookworm-slim

# better-sqlite3 and isolated-vm have no prebuild for this Node ABI, so the image compiles them.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ curl \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g pnpm@10.34.9

WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/mcp/package.json apps/mcp/package.json
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/shared/package.json packages/shared/package.json

ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN pnpm install --frozen-lockfile

COPY apps/mcp apps/mcp
COPY apps/server apps/server
COPY apps/web apps/web
COPY packages/db packages/db
COPY packages/shared packages/shared

RUN pnpm build && pnpm test

RUN mkdir -p /data && chown node:node /data
USER node

ENV NODE_ENV=production
ENV NODE_OPTIONS=--no-node-snapshot
EXPOSE 8080 8088
CMD ["node", "apps/server/dist/index.js"]
