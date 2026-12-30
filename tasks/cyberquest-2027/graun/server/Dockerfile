FROM node:24-alpine
WORKDIR /app
COPY --chown=node:node server.mjs relay.mjs views.mjs objects.mjs ./
COPY --chown=node:node public ./public
ENV HOST=0.0.0.0 PORT=8787
USER node
EXPOSE 8787
CMD ["node", "server.mjs"]
