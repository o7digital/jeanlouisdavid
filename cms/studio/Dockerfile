FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY cms/studio/package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --chown=node:node cms/content.mjs ./cms/content.mjs
COPY --chown=node:node cms/.snapshot/pages.json ./cms/.snapshot/pages.json
COPY --chown=node:node cms/studio/server.mjs ./cms/studio/server.mjs
COPY --chown=node:node cms/studio/marketing.mjs cms/studio/editorial.mjs ./cms/studio/
COPY --chown=node:node cms/studio/public ./cms/studio/public
COPY --chown=node:node cms/studio/assets ./cms/studio/assets
USER node
CMD ["node", "cms/studio/server.mjs"]
