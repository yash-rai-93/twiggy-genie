FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS base

FROM base AS build
WORKDIR /app
COPY package*.json ./
COPY apps ./apps
COPY packages ./packages
COPY tsconfig.json ./
RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    npm ci --ignore-scripts --no-audit && npm run build && \
    npm prune --omit=dev --ignore-scripts --no-audit

FROM base
# Only the Node runtime is used after the build.
RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export SSL_CERT_FILE=/run/secrets/proxy_ca; fi; \
    apk --no-cache upgrade && apk info --installed 'busybox>=1.38.0-r13' && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production PORT=8080 STORE=firestore GENIE_MODEL=gemini-3.5-flash-lite
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/apps/server ./apps/server
COPY --from=build /app/packages ./packages
COPY --chown=node:node package.json ./
COPY --chown=node:node .data/dishes.json .data/restaurants.json ./.data/
RUN chmod -R a+rX apps packages node_modules .data
USER node
EXPOSE 8080
CMD ["node","--import","tsx","apps/server/main.ts"]
