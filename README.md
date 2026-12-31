# Shop

An educational e-commerce application built while learning C# and .NET. It is not a production-ready online store — it exists to practise backend, frontend and deployment work.

**Live demo:** https://shop.kzelman.pl

## Technology stack

- ASP.NET Core Web API on .NET 10 (C#)
- Angular 21 with TypeScript (standalone components, signals, zoneless, no SSR)
- PrimeNG 21 and PrimeIcons
- SQLite via `Microsoft.Data.Sqlite` (raw SQL)
- Docker and Docker Compose
- Nginx (serves the built Angular app and proxies `/api` to the API container)

## Project structure

- `Shop.slnx` — solution file (API, shared models and tests).
- `src/Shop.Api` — ASP.NET Core Web API and controllers: `ProductController`, `OrderController`, `OrderItemController`, `UserController`, `SessionController`. Contains SQLite data access, session authentication, CSRF protection, login rate limiting, Dockerfile and `Properties/launchSettings.json`.
- `src/Shop.Shared` — shared models (`Product`, `Order`, `OrderItem`, `User`) used by the API and tests.
- `src/Shop.Web.Angular` — Angular frontend:
  - `src/app/core` — configuration, session and route guards, HTTP interceptors, PL/EN translations, theme.
  - `src/app/shared` — DTO models and reusable components.
  - `src/app/layout` — app shell, sidebar, topbar, 404 page.
  - `src/app/features` — home page, login, products and orders modules.
  - `nginx/` and `Dockerfile` — production image (Angular build served by Nginx) and proxy/security headers.
- `tests/Shop.Api.Tests` — xUnit integration and unit tests for the API.
- `database/` — local SQLite database (`shop.db`).
- `deploy/` — Nginx virtual host and systemd files used for VPS deployment.
- `docker-compose.yml` — production-style API and web services behind Nginx.
- `docker-compose.angular-test.yml` — isolated container setup for testing the Angular build.

## Running locally

Prerequisites: .NET 10 SDK, Node.js and npm, plus `npm install` in `src/Shop.Web.Angular`.

### Visual Studio (F5)

1. Open `Shop.slnx`.
2. Set `Shop.Api` as the single startup project: right-click the solution → **Set Startup Projects...** → **Single startup project** → `Shop.Api`.
3. Press `F5` (or `Ctrl+F5`).

The `http` profile in `src/Shop.Api/Properties/launchSettings.json` enables `Microsoft.AspNetCore.SpaProxy`: starting the API automatically runs `npm start` in `src/Shop.Web.Angular`, waits for `http://localhost:4200`, and Visual Studio opens `http://localhost:5143`, which redirects to the Angular app. Stopping debugging also stops the Angular server. Without a launch profile (for example in tests) SpaProxy is not active.

### Manual (without Visual Studio)

1. `dotnet run --project src/Shop.Api` — the `http` profile starts the API on port `5143` and Angular on `http://localhost:4200/`.
2. To start the frontend separately, run `npm start` in `src/Shop.Web.Angular` and open `http://localhost:4200/`.

The app runs at `http://localhost:4200/` and requests to `/api` are proxied to `http://localhost:5143` (`proxy.conf.json`). `npm start` runs `ng serve`. Keep the repository path free of `#` characters — Vite resolves modules under an encoded `%23` path and prebundles duplicate Angular packages, causing `NG0912`/`NG0203` errors.

## Tests

Backend (xUnit):

```bash
dotnet test Shop.slnx
```

Frontend (Vitest via Angular CLI):

```bash
cd src/Shop.Web.Angular
npm test -- --watch=false
```

Builds:

```bash
dotnet build Shop.slnx -c Release
cd src/Shop.Web.Angular && npm run build
```

The Angular production build is emitted to `src/Shop.Web.Angular/dist/shop-web/browser`.

## Docker and deployment

- `src/Shop.Api/Dockerfile` — builds the .NET 10 API image.
- `src/Shop.Web.Angular/Dockerfile` — multi-stage build: `node:22-alpine` (`npm ci`, `ng build --configuration production`) → `nginxinc/nginx-unprivileged:1.29-alpine`, listening on port `8080`.
- `src/Shop.Web.Angular/nginx/default.conf` — SPA routing (`try_files $uri $uri/ /index.html`), `/api/` proxying to `http://shop-api:8080`, caching and security headers.
- `docker-compose.yml` — `shop-web` (published on `127.0.0.1:5107:8080`) and `shop-api` (internal network only, SQLite data in the `shop-data` volume).
- `deploy/nginx/shop.kzelman.pl.conf` — public Nginx reverse proxy in front of `127.0.0.1:5107`.

```bash
docker compose up -d --build
docker compose -f docker-compose.angular-test.yml up -d --build
```

Deployment notes are kept in `SHOP_DOCKER_DEPLOYMENT.md`. Do not use real customer data in a test environment.
