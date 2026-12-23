# syntax=docker/dockerfile:1

FROM node:24-alpine AS builder
WORKDIR /workspace

RUN npm install -g pnpm@12.23.0

# Copy workspace manifests first for layer caching
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY backend-app/package.json ./backend-app/

RUN pnpm --filter backend-app install --frozen-lockfile

# Copy backend source and build
COPY backend-app ./backend-app
RUN pnpm --filter backend-app build \
 && pnpm --filter backend-app deploy --prod --legacy /app/deploy

FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY --from=builder --chown=node:node /app/deploy ./
COPY --from=builder --chown=node:node /workspace/backend-app/dist ./dist

USER node
EXPOSE 8080

CMD ["node", "dist/main.js"]
