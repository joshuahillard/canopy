# Team server and egress proxy image. Build context is the repo root.
FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY server/ ./server/
COPY shared/ ./shared/
RUN useradd --uid 10001 --user-group --no-create-home --shell /usr/sbin/nologin canopy
USER 10001
EXPOSE 8080
CMD ["node","server/team/main.mjs"]
