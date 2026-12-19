FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
# Workers emulators are unnecessary for the standalone server.
RUN npm pkg delete devDependencies.wrangler devDependencies.miniflare \
    && npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build && npm run build:server

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8787 DATA_DIR=/data
COPY --from=build /app/.local/server.mjs .local/server.mjs
COPY --from=build /app/.local/site .local/site
COPY --from=build /app/migrations migrations
COPY --from=build /app/scripts/backup.mjs scripts/backup.mjs
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node",".local/server.mjs"]
