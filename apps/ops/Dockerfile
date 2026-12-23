FROM node:22-bookworm-slim
WORKDIR /app/apps/ops
COPY apps/ops/package.json package.json
COPY apps/ops/src src
EXPOSE 4100
CMD ["node", "src/index.mjs"]
