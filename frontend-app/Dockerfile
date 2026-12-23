# syntax=docker/dockerfile:1

FROM node:24-alpine AS builder
WORKDIR /workspace

RUN npm install -g pnpm@12.23.0

# Copy workspace manifests first for layer caching
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY frontend-app/package.json ./frontend-app/

RUN pnpm --filter frontend-app install --frozen-lockfile

# Copy frontend source
COPY frontend-app ./frontend-app

# Vite build-time environment variables
ARG VITE_API_BASE_URL=""
ARG VITE_FIREBASE_API_KEY=""
ARG VITE_FIREBASE_PROJECT_ID=""
ARG VITE_FIREBASE_MESSAGING_SENDER_ID=""
ARG VITE_FIREBASE_APP_ID=""
ARG VITE_FIREBASE_VAPID_KEY=""

ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
ENV VITE_FIREBASE_API_KEY=${VITE_FIREBASE_API_KEY}
ENV VITE_FIREBASE_PROJECT_ID=${VITE_FIREBASE_PROJECT_ID}
ENV VITE_FIREBASE_MESSAGING_SENDER_ID=${VITE_FIREBASE_MESSAGING_SENDER_ID}
ENV VITE_FIREBASE_APP_ID=${VITE_FIREBASE_APP_ID}
ENV VITE_FIREBASE_VAPID_KEY=${VITE_FIREBASE_VAPID_KEY}

RUN pnpm --filter frontend-app build

FROM nginx:1.27-alpine AS runner

COPY frontend-app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /workspace/frontend-app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
