# Cadence SPA — Vite production build served by nginx.
# nginx proxies /api/ to the consolidated backend (see nginx.conf).
FROM node:20-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY . .

# Build-time API base. Default "/api" keeps the app same-origin behind nginx;
# set VITE_API_URL to an absolute URL if the API lives elsewhere.
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/build /usr/share/nginx/html
COPY nginx.conf /etc/nginx/nginx.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
