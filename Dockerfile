FROM node:24-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

RUN mkdir -p /app/var

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV DB_PATH=/app/var/twiggy.sqlite
ENV COOKIE_SECURE=true

EXPOSE 3000

CMD ["node", "server/index.ts"]
