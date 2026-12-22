FROM node:24.22.3-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN --mount=type=secret,id=proxy_ca if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; npm ci --ignore-scripts --no-audit
COPY apps ./apps
COPY packages ./packages
COPY tsconfig.json ./
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit

FROM node:24.22.3-bookworm-slim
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
