# Use official Node LTS image
FROM node:20-alpine AS builder
WORKDIR /app

# Install pnpm
RUN npm i -g pnpm@9

# Copy workspace files needed for building web
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY tsconfig.base.json ./
COPY tsconfig.json ./
COPY apps/web ./apps/web
COPY packages ./packages

# Install only the web app dependencies in the workspace.
RUN pnpm install --filter web... --frozen-lockfile

# Build the Vite app
WORKDIR /app/apps/web
RUN pnpm run build

# Production image
FROM nginx:alpine AS runner
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
