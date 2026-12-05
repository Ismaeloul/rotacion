# Rotación para Umbrel: un solo proceso de Node que sirve la web y consulta Riot
# con las sesiones guardadas (sin Riot Client, que solo existe en Windows).
FROM node:22-slim
ENV NODE_ENV=production \
    ROTACION_DATA_DIR=/data \
    ROTACION_HOST=0.0.0.0 \
    ROTACION_ALLOWED_HOSTS=* \
    PORT=8787
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-fund --no-audit && npm cache clean --force
COPY server.js ./
COPY src ./src
COPY public ./public
USER node
EXPOSE 8787
CMD ["node", "server.js"]
