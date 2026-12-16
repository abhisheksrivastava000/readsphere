# Use official Node LTS image
FROM node:20-alpine AS builder
WORKDIR /app

# Install pnpm
RUN npm i -g pnpm@9

# Copy workspace files needed for building API
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY tsconfig.base.json ./
COPY tsconfig.json ./
COPY apps ./apps
COPY packages ./packages

# Install dependencies (workspace)
RUN pnpm install --frozen-lockfile

# Build NestJS app
RUN pnpm --filter api exec prisma generate
RUN pnpm --filter api build

# Production image
FROM node:20-alpine AS runner
WORKDIR /app

# Install pnpm
RUN npm i -g pnpm@9

# Keep workspace symlinks and their pnpm store available at runtime.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder /app/apps/api/dist ./apps/api/dist

# Set environment variables
ENV NODE_ENV=production

EXPOSE 3000
WORKDIR /app/apps/api
CMD ["node", "dist/main.js"]
