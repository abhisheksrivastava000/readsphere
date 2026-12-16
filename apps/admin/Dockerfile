FROM node:20-alpine
WORKDIR /app
RUN npm install --global pnpm@9

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
RUN pnpm install --frozen-lockfile
RUN pnpm --filter admin build

EXPOSE 5174
CMD ["pnpm", "--filter", "admin", "preview", "--", "--host", "0.0.0.0"]
