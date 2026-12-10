FROM node:22-alpine AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages/core/package.json packages/core/package.json
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts

FROM deps AS bundle
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY apps/worker apps/worker
RUN npm run db:generate -w @ujc/core
RUN npm run bundle -w @ujc/worker

FROM bundle AS migrate
ENV NODE_ENV=production
USER node
WORKDIR /repo/packages/core
CMD ["sh", "-c", "node ../../node_modules/prisma/build/index.js migrate deploy && node ../../apps/worker/dist/seed.mjs"]

FROM node:22-alpine AS runner
ENV NODE_ENV=production
WORKDIR /app
COPY --from=bundle /repo/apps/worker/dist/worker.mjs ./worker.mjs
USER node
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=4 \
  CMD node -e "const fs=require('fs');try{process.exit(Date.now()-fs.statSync('/tmp/ujc-worker-heartbeat').mtimeMs<45000?0:1)}catch{process.exit(1)}"
CMD ["node", "worker.mjs"]
