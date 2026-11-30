# The stdio bridge in a container, for directories that build and inspect MCP servers (Glama).
#   docker build -t paperpeel-mcp .
#   docker run -i --rm paperpeel-mcp
# It speaks MCP over stdin/stdout and forwards to https://www.paperpeel.com/mcp.
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json tsup.config.ts ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
ENTRYPOINT ["node", "dist/index.js"]
