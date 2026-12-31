# Wdrożenie Shop przez Docker Compose

**Aktualizacja:** 2027-01-01 (etap 9 — po usunięciu frontendu Blazor)
**Architektura:** `Shop.Api` (ASP.NET Core 10, kontener) + `Shop.Web.Angular` (Angular 21 budowany do Nginx unprivileged, kontener). Projekt Compose: `shop`.

Dokument opisuje aktualny wariant produkcyjny oparty na Docker Compose. Historyczne raporty z etapów migracji (`ANGULAR_*.md`) oraz audyty sprzed migracji (`SHOP_DEPLOYMENT_AUDIT.md`, `SHOP_DEPLOYMENT_CHANGES.md`, `SHOP_F5_DIAGNOSTICS.md`) pozostają w repozytorium jako materiał archiwalny.

## 1. Architektura kontenerów

- **`shop-web`** — obraz z `src/Shop.Web.Angular/Dockerfile`: statyczny build Angulara serwowany przez `nginxinc/nginx-unprivileged:1.29-alpine` (UID 101, port 8080, bez Node.js w runtime). Publikuje wyłącznie `127.0.0.1:5107:8080` na hoście (dla lokalnego Nginx).
  - `nginx/default.conf`: routing SPA (`try_files $uri $uri/ /index.html`), proxy `/api/` do `http://shop-api:8080` (z `resolver 127.0.0.11` i `proxy_pass` po nazwie serwisu), cache statyków, HSTS zależny od `X-Forwarded-Proto`, wspólne nagłówki bezpieczeństwa.
  - `nginx/shop-security-headers.conf`: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS, CSP.
- **`shop-api`** — obraz z `src/Shop.Api/Dockerfile`: `mcr.microsoft.com/dotnet/sdk:10.0` → `mcr.microsoft.com/dotnet/aspnet:10.0`, użytkownik nieuprzywilejowany `$APP_UID` (UID 1654). Brak mapowania portów na host — tylko `expose: ["8080"]` w sieci Compose. Baza: `/app/data/shop.db` na wolumenie `shop-data`; katalog `/app/data` jest tworzony w obrazie z właścicielem `$APP_UID`.
- **Sieć `shop-net`** — jawnie `172.30.0.0/24`, gateway `172.30.0.1`; izoluje API od hosta. Nazwa projektu `shop` daje zasoby: `shop-shop-api-1`, `shop-shop-web-1`, sieć `shop_shop-net`, wolumen `shop_shop-data`.
- **Oba serwisy** mają `restart: unless-stopped`.
- **Host Nginx** — `deploy/nginx/shop.kzelman.pl.conf` kieruje ruch `shop.kzelman.pl` na `http://127.0.0.1:5107` (HTTPS obsługuje host Nginx + certyfikat Let's Encrypt; Cloudflare SSL/TLS **Full (strict)**). Plik hosta nie był zmieniany w etapie 9; obecne w nim nagłówki WebSocket (`Upgrade`/`Connection`) są nieszkodliwe dla Angulara. Docelowe nagłówki bezpieczeństwa są ustawiane w kontenerze `shop-web`.
- **API** ma w Produkcji `AllowedHosts=localhost;127.0.0.1;shop-api;shop.kzelman.pl` oraz `Auth:AllowedOrigins=https://shop.kzelman.pl`; nie jest wystawiane na host.

Przepływ: przeglądarka → HTTPS `shop.kzelman.pl` (host Nginx) → `127.0.0.1:5107` (`shop-web` Nginx) → `/api/` → `http://shop-api:8080` (sieć Compose) → SQLite na wolumenie `shop-data`.

## 2. Pliki

- `docker-compose.yml` — projekt produkcyjny `name: shop`, oba serwisy, sieć i wolumen.
- `docker-compose.angular-test.yml` — izolowany projekt `shop-angular-test` (port `127.0.0.1:5108`, podsieć `172.31.0.0/24`) do testów kontenerowych bez dotykania produkcji.
- `src/Shop.Api/Dockerfile` — build/publish API, `/app/data`, `USER $APP_UID`.
- `src/Shop.Web.Angular/Dockerfile` — build Angulara (`npm ci`, `ng build --configuration production`) i runtime Nginx unprivileged.
- `src/Shop.Web.Angular/nginx/default.conf`, `nginx/shop-security-headers.conf` — serwowanie SPA, proxy API, cache i nagłówki.
- `deploy/nginx/shop.kzelman.pl.conf` — vhost hosta (proxy na `127.0.0.1:5107`).
- `deploy/systemd/shop-api.service`, `deploy/shop-api.env.example` — pozostałość wcześniejszego wariantu bez Dockera (tylko API, nieużywana w tym wariancie; nie zawiera odwołań do Blazora).

## 3. Świeże wdrożenie i pierwszy administrator

Zakładamy, że na hoście w katalogu projektu znajduje się repozytorium z `docker-compose.yml` i źródłami (albo równoważny kontekst builda). Baza jest tworzona od zera w wolumenie `shop_shop-data` jako `/app/data/shop.db`.

1. Zbuduj obrazy:
   ```bash
   docker compose build
   ```
2. Utwórz konto administratora (interaktywnie — hasło wpisywane ukryte i potwierdzane dwukrotnie, bez zapisu w historii komend i repozytorium):
   ```bash
   docker compose run --rm shop-api --create-admin --login admin
   ```
   `docker compose run` używa tego samego wolumenu `/app/data`, użytkownika `$APP_UID` i zmiennej `ConnectionStrings__ShopDb=Data Source=/app/data/shop.db`; CLI tworzy schemat (`EnsureSchema`) i zapisuje hash `PasswordHasher`.
3. Wariant nieinteraktywny (np. z menedżera sekretów) — hasło tylko jako zmienna środowiskowa procesu:
   ```bash
   read -rsp "Admin password: " SHOP_ADMIN_PASSWORD; echo
   export SHOP_ADMIN_PASSWORD
   docker compose run --rm -e SHOP_ADMIN_PASSWORD shop-api --create-admin --login admin
   unset SHOP_ADMIN_PASSWORD
   ```
   Hasło: 8–128 znaków; login: 3–64 znaki (litery/cyfry oraz `. _ - @`).
4. Uruchom usługi:
   ```bash
   docker compose up -d
   docker compose ps
   ```

### Uprawnienia wolumenu

- Nowy wolumen `shop_shop-data` dziedziczy właściciela `/app/data` z obrazu (`1654:1654`), co pozwala nieuprzywilejowanemu API zapisywać SQLite (w tym `-wal`/`-shm`, jeśli powstaną).
- Sprawdzenie:
  ```bash
  docker compose run --rm --entrypoint stat shop-api -c '%u:%g %a' /app/data
  ```
  Oczekiwane: `1654:1654` i uprawnienia pozwalające właścicielowi na zapis.
- Jeśli wolumen pochodzi ze starej instalacji działającej jako root:
  ```bash
  docker compose run --rm --user 0 --entrypoint chown shop-api -R 1654:1654 /app/data
  ```
- Nie kopiować lokalnej bazy deweloperskiej `database/shop.db` do wolumenu produkcyjnego.

## 4. Nginx na hoście, HTTPS i Cloudflare

- `deploy/nginx/shop.kzelman.pl.conf`: `proxy_pass http://127.0.0.1:5107`, `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`.
- Certyfikat: `certbot --nginx -d shop.kzelman.pl` (Let's Encrypt; odnowienie przez webroot lub mechanizm hosta).
- Cloudflare: rekord A `shop.kzelman.pl` → adres VPS (DNS only), SSL/TLS **Full (strict)**.
- API nie jest publikowane na hoście — jedyny publiczny punkt wejścia to host Nginx → `127.0.0.1:5107` → `shop-web` → `shop-api:8080`.

## 5. Kontrola po starcie

```bash
docker compose ps
docker compose logs shop-api
docker compose logs shop-web
curl -I -H "Host: shop.kzelman.pl" http://127.0.0.1:5107/
```

Oczekiwane:

- oba kontenery działają; `shop-web` ma port tylko `127.0.0.1:5107->8080`, `shop-api` nie ma opublikowanego portu,
- logi bez błędów startu i bez błędów uprawnień do bazy,
- `curl -I` zwraca `200` (nagłówki bezpieczeństwa z Nginx kontenera),
- `/api/...` działa przez proxy (`401` bez sesji, logowanie i CRUD po zalogowaniu kontem z `--create-admin`),
- brak dostępu z zewnątrz do portów `5107`, `5143` i `8080` poza hostem.

## 6. Testy i weryfikacja lokalna

```bash
dotnet build Shop.slnx -c Debug
dotnet build Shop.slnx -c Release
dotnet test Shop.slnx                 # 58 testów backendu
cd src/Shop.Web.Angular
npm test -- --watch=false             # 80 testów frontendu
npm run build -- --configuration production
```

Konfiguracja Compose bez uruchamiania demona:

```bash
docker compose config
```

Izolowany test kontenerowy (gdy Docker Desktop działa; port 5108 i podsieć 172.31.0.0/24 muszą być wolne):

```bash
docker compose -f docker-compose.angular-test.yml up -d --build
# smoke test na 127.0.0.1:5108 (Host: shop.kzelman.pl)
docker compose -f docker-compose.angular-test.yml down -v
```

Nie uruchamiać testów zapisujących dane na produkcyjnym wolumenie; nie wykonywać `docker compose down -v` na projekcie `shop`.

## 7. Zmiany bezpieczeństwa i uwagi

- Zachowano wszystkie wcześniejsze poprawki: `PasswordHasher`, tokeny jako hash z wygaśniem i rewokacją, limit prób logowania, rejestracja za tokenem, brak `SecretKey`, `AllowedHosts`, izolacja SQLite od Git i kontekstu Dockera (`.gitignore`/`.dockerignore` mają `database/`, `*.db*`, `node_modules`, `.angular`, `dist`), non-root w obu kontenerach, brak publicznego portu API.
- Mechanizm uwierzytelniania nie był zmieniany w etapie 9; API nadal obsługuje sesję w ciasteczku HttpOnly oraz zgodność `X-Token` (testy backendu).
- **Rollback:** nie usuwać kopii zapasowych ani obrazów rollbacku; opis ewentualnego wycofania znajduje się w `ANGULAR_FRONTEND_STAGE8B.md`.
