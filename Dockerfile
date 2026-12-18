# Stage 1: build the Angular application (Angular 22 supports Node ^22.22.3, ^24.15.0 or >=26)
FROM node:26.15.1-alpine AS build

# production | dev: selects the Angular build configuration
ARG BUILD_ENV=production
# Human-readable build version, baked into src/version.ts and shown in the footer.
ARG VERSION=0.0.0-dev
ENV APP_VERSION=$VERSION

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Stamp the version into src/version.ts before the Angular build compiles it in.
RUN node scripts/set-version.mjs

RUN if [ "$BUILD_ENV" = "dev" ]; then \
      npm run build-dev; \
    else \
      npm run build -- --configuration production; \
    fi

# Stage 2: serve the static assets with nginx. Keep in step with the gateway nginx tag in
# postyfox-core (deploy/helm/postyfox/values.yaml + docker-compose*.yml).
FROM nginx:1.31.11-alpine

# SPA-aware server config (client-side routing fallback + asset caching).
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Writes deployment-config.json (operator name/contact) from env vars at container startup.
COPY docker-entrypoint.sh /docker-entrypoint.d/40-deployment-config.sh
RUN chmod +x /docker-entrypoint.d/40-deployment-config.sh

# The Angular `application` builder emits the browser bundle under dist/spa/browser.
COPY --from=build /app/dist/spa/browser /usr/share/nginx/html

# Same version as the bundle; the Deploy workflow reads it from the image config.
ARG VERSION=0.0.0-dev
ENV APP_VERSION=$VERSION

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
