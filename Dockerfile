# Railway / any container host: plain Node server (server.js + lib/api.js).
# No dependencies, so no npm install. PORT is provided by the host.
FROM node:20-alpine
WORKDIR /app
COPY package.json server.js players.json ./
COPY lib ./lib
COPY public ./public
ENV NODE_ENV=production
CMD ["node", "server.js"]
