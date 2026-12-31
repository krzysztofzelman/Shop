FROM node:22-alpine AS build
WORKDIR /src
ENV NG_CLI_ANALYTICS=false
COPY src/Shop.Web.Angular/package.json src/Shop.Web.Angular/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src/Shop.Web.Angular/ ./
RUN npm run build -- --configuration production

FROM nginxinc/nginx-unprivileged:1.29-alpine AS runtime
COPY src/Shop.Web.Angular/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY src/Shop.Web.Angular/nginx/shop-security-headers.conf /etc/nginx/snippets/shop-security-headers.conf
COPY --from=build /src/dist/shop-web/browser /usr/share/nginx/html
EXPOSE 8080
