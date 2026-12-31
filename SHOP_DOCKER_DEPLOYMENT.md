# Konfiguracja produkcyjna Shop przez Docker Compose

**Data:** 2026-12-31
**Decyzja:** Shop działa przez Docker Compose (projekt `shop`), Smart Mysłowice pozostaje bez Dockera.
**Zakres:** konfiguracja Compose, Dockerfile'e, obsługa zaufanego proxy i dokumentacja wdrożenia. Bez commitów, push i bez połączeń z VPS. Lokalna baza `database/shop.db` pozostała nietknięta.

---

## 1. Wprowadzone zmiany

### 1. Nazwa projektu Compose: `shop`

- `docker-compose.yml` ma na górze `name: shop`.
- Wszystkie zasoby Compose są prefiksowane nazwą projektu: kontenery `shop-shop-api-1` / `shop-shop-web-1`, sieć `shop_shop-net`, wolumen `shop_shop-data`.
- `docker compose config` potwierdza `name: shop`.

### 2. `restart: unless-stopped`

- Dodane dla obu serwisów: `shop-api` i `shop-web`.
- Kontenery wznawiają się po restarcie hosta/Dockera i po awarii procesu.

### 3. Kontenery jako użytkownik nieuprzywilejowany

- `src/Shop.Api/Dockerfile` i `src/Shop.Web/Dockerfile`:
  - etap runtime kończy się `USER $APP_UID` — standardowy użytkownik nieuprzywilejowany obrazu `mcr.microsoft.com/dotnet/aspnet:10.0` (UID 1654),
  - procesy `dotnet Shop.Api.dll` / `dotnet Shop.Web.dll` nie działają już jako root.
- Katalog `/app/data` w obrazie API jest tworzony i przekazywany użytkownikowi aplikacji:
  ```dockerfile
  RUN mkdir -p /app/data && chown $APP_UID:$APP_UID /app/data
  ```
  dzięki czemu świeży wolumen nazwany dziedziczy właściciela 1654:1654.

### 4. Uprawnienia trwałego wolumenu SQLite

- Wolumen `shop-data` montowany jest w `/app/data` serwisu `shop-api`.
- Baza produkcyjna: `/app/data/shop.db` (`ConnectionStrings__ShopDb=Data Source=/app/data/shop.db`), tworzona od zera przez `ShopDatabase.EnsureSchema` przy starcie lub przy `--create-admin`.
- Dla nowego wolumenu Docker inicjalizuje katalog `/app/data` z obrazu wraz z właścicielem `1654:1654`, więc użytkownik nieuprzywilejowany może tworzyć i zapisywać plik SQLite (+ pliki `-wal`/`-shm`, jeśli powstaną).
- Jeśli wolumen został wcześniej utworzony przez kontener działający jako root, należy jednorazowo naprawić właściciela (patrz sekcja 4).

### 5. API wyłącznie w wewnętrznej sieci Docker

- Usunięto mapowanie portu `127.0.0.1:5143:8080` z serwisu `shop-api`.
- API ma tylko `expose: ["8080"]` (informacyjnie dla sieci wewnętrznej) i jest dostępne wyłącznie dla kontenerów w sieci `shop-net` pod adresem `http://shop-api:8080`.
- Web nadal łączy się z API przez `ApiUrl=http://shop-api:8080`.
- `AllowedHosts` API w produkcji nadal zawiera `shop-api` (obok `localhost;127.0.0.1`), więc połączenie wewnątrz Docker Compose działa.

### 6. Web wystawione wyłącznie na `127.0.0.1:5107`

- `shop-web` ma `ports: ["127.0.0.1:5107:8080"]`.
- Port jest dostępny tylko z hosta (dla lokalnego Nginx), nie ze świata.
- Nginx na hoście kieruje `https://shop.kzelman.pl` na `http://127.0.0.1:5107` (`deploy/nginx/shop.kzelman.pl.conf`).

### 7. Zaufane proxy dla Nginx na hoście i w sieci Docker

- `src/Shop.Web/Program.cs` obsługuje konfigurowalną listę zaufanych proxy (`TrustedProxies`, rozdzielana przecinkami/średnikami), obok zawsze zaufanych adresów loopback (`127.0.0.1`, `::1`):
  - niepoprawny wpis w `TrustedProxies` zatrzymuje start aplikacji z błędem (brak cichego przejścia na „ufaj wszystkim”),
  - `ForwardedHeadersOptions.KnownProxies` jest czyszczone i wypełniane wyłącznie loopbackiem + wpisami z konfiguracji,
  - nadal obsługiwane są tylko `X-Forwarded-For` i `X-Forwarded-Proto`; brak `KnownNetworks` obejmujących całe prywatne zakresy.
- W `docker-compose.yml` dla `shop-web` ustawiono `TrustedProxies=172.30.0.1`.
- Sieć `shop-net` ma jawnie zdefiniowaną podsieć i bramę:
  ```yaml
  networks:
    shop-net:
      driver: bridge
      ipam:
        config:
          - subnet: 172.30.0.0/24
            gateway: 172.30.0.1
  ```
  Dzięki temu kontener Web widzi połączenie od Nginx z hosta jako `172.30.0.1` i ufa tylko temu adresowi (oraz loopbackowi). Nie ufamy adresom `0.0.0.0/0` ani całym zakresom RFC1918.
- Uwaga wdrożeniowa: jeśli na VPS podsieć `172.30.0.0/24` koliduje z istniejącą siecią Docker, trzeba zmienić `subnet`/`gateway` w `docker-compose.yml` **oraz** odpowiadająco wartość `TrustedProxies`. Zawsze utrzymywać zgodność tych dwóch miejsc.

### 8. Instrukcja utworzenia pierwszego admina w kontenerze

Patrz sekcja 4 — komendy korzystają z `--create-admin` dodanego w poprzednim etapie, bez hasła w repozytorium.

---

## 2. Pliki zmienione

- `docker-compose.yml` — `name: shop`, `restart: unless-stopped`, API bez portów (tylko `expose: 8080`), Web na `127.0.0.1:5107:8080`, sieć `shop-net` z bramą `172.30.0.1`, `TrustedProxies=172.30.0.1`.
- `src/Shop.Api/Dockerfile` — katalog `/app/data` z właścicielem `$APP_UID`, `USER $APP_UID`.
- `src/Shop.Web/Dockerfile` — `USER $APP_UID`.
- `src/Shop.Web/Program.cs` — konfigurowalna lista zaufanych proxy (`TrustedProxies`) z walidacją adresów IP, obok loopbacka.

Bez zmian pozostały m.in.: wygląd aplikacji, `Shop.Shared`, kontrolery, `AllowedHosts` w produkcji, `PasswordHasher`, tokeny z TTL/rewokacją, limit prób logowania, ochrona rejestracji i CLI `--create-admin`.

`deploy/nginx/shop.kzelman.pl.conf` pozostaje aktualny (proxy na `127.0.0.1:5107`, WebSocket, nagłówki forwarded). Pliki `deploy/systemd/*` i `deploy/*.env.example` pochodzą z wcześniejszego wariantu bez Dockera i nie są używane w tym wariancie.

---

## 3. Weryfikacja

- **Kompilacja:** `dotnet build Shop.slnx -c Release` — sukces dla `Shop.Shared`, `Shop.Api`, `Shop.Web`, 0 błędów i ostrzeżeń.
- **Konfiguracja Compose:** `docker compose -f docker-compose.yml config` — sukces, wygenerowana konfiguracja zawiera:
  - `name: shop`,
  - `shop-api`: brak sekcji `ports`, `expose: ["8080"]`, `restart: unless-stopped`, wolumen `shop-data` → `/app/data`,
  - `shop-web`: `ports: 127.0.0.1:5107 → 8080`, `restart: unless-stopped`, `TrustedProxies: 172.30.0.1`,
  - sieć `shop_shop-net` (`172.30.0.0/24`, gateway `172.30.0.1`), wolumen `shop_shop-data`.
- **Test runtime `Shop.Web` bez Dockera** (tryb Production, `TrustedProxies=172.30.0.1`, loopback):
  - `Host: shop.kzelman.pl` → `200`,
  - `Host: shop.kzelman.pl` + `X-Forwarded-Proto: https` → `200`, bez przekierowania i z nagłówkiem `Strict-Transport-Security`,
  - konfiguracja `TrustedProxies` została wczytana bez błędu.
- **Lokalna baza:** `database/shop.db` nadal istnieje, hash SHA-256 bez zmian; Git nadal ma ją tylko usuniętą z indeksu (bez commita).
- **Test kontenerowy na Dockerze:** **nie wykonano** — lokalny CLI Docker jest zainstalowany (Docker 29.4.1, Compose v5.1.3), ale demon nie jest uruchomiony:
  ```
  failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine
  ```
  Po uruchomieniu Docker Desktop można wykonać izolowany test (projekt `shop-test`, inne zasoby niż produkcyjne), np.:
  ```bash
  docker compose -p shop-test build
  docker compose -p shop-test run --rm shop-api --create-admin --login admin
  docker compose -p shop-test up -d
  docker compose -p shop-test ps
  # sprawdzić: 127.0.0.1:5107 odpowiada z Host: shop.kzelman.pl, API nie ma opublikowanego portu
  docker compose -p shop-test down -v
  ```
  Przy teście trzeba pamiętać, że port `127.0.0.1:5107` musi być wolny, a podsieć `172.30.0.0/24` nie może kolidować z inną siecią lokalną.

---

## 4. Instrukcja wdrożenia i utworzenia pierwszego admina

### Świeża baza i pierwszy administrator

Zakładamy, że na VPS w katalogu projektu znajduje się `docker-compose.yml` i źródła (albo obraz jest budowany na miejscu). Baza jest tworzona od zera w wolumenie `shop_shop-data` jako `/app/data/shop.db`.

1. Zbuduj obrazy:
   ```bash
   docker compose build
   ```
2. Utwórz konto administratora (interaktywnie — hasło jest wpisywane ukryte i potwierdzane dwukrotnie, nie pojawia się w historii komend ani w repozytorium):
   ```bash
   docker compose run --rm shop-api --create-admin --login admin
   ```
   `docker compose run` uruchamia kontener z tym samym wolumenem `/app/data`, użytkownikiem `$APP_UID` i zmienną `ConnectionStrings__ShopDb=Data Source=/app/data/shop.db`; CLI tworzy schemat (`EnsureSchema`) i konto z hashem `PasswordHasher`.
3. Wariant nieinteraktywny (np. z menedżera sekretów) — hasło przekazane wyłącznie jako zmienna środowiskowa procesu, bez zapisu w repo/Compose:
   ```bash
   read -rsp "Admin password: " SHOP_ADMIN_PASSWORD; echo
   export SHOP_ADMIN_PASSWORD
   docker compose run --rm -e SHOP_ADMIN_PASSWORD shop-api --create-admin --login admin
   unset SHOP_ADMIN_PASSWORD
   ```
   Hasło musi mieć 8–128 znaków; login 3–64 znaki (litery/cyfry oraz `. _ - @`).
4. Uruchom usługi:
   ```bash
   docker compose up -d
   docker compose ps
   ```

### Uprawnienia wolumenu

- Nowy wolumen `shop_shop-data` dziedziczy właściciela `/app/data` z obrazu (`1654:1654`), co wystarcza do zapisu bazy przez nieuprzywilejowany proces API.
- Sprawdzenie:
  ```bash
  docker compose run --rm --entrypoint stat shop-api -c '%u:%g %a' /app/data
  ```
  Oczekiwane: `1654:1654` i uprawnienia pozwalające właścicielowi na zapis (np. `755`).
- Jeśli wolumen był wcześniej używany przez kontener roota (np. stara instalacja) i API nie może zapisać bazy, jednorazowo popraw właściciela:
  ```bash
  docker compose run --rm --user 0 --entrypoint chown shop-api -R 1654:1654 /app/data
  ```
- Nie należy kopiować starej lokalnej bazy deweloperskiej do wolumenu produkcyjnego — nowe środowisko ma działać na świeżej bazie.

### Nginx, HTTPS i Cloudflare

- `deploy/nginx/shop.kzelman.pl.conf` kieruje ruch tylko na `127.0.0.1:5107` z obsługą WebSocket (`Upgrade`/`Connection`, `proxy_http_version 1.1`), nagłówkami `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`.
- `AllowedHosts` w produkcji dla Web to `shop.kzelman.pl`; żądania z innym `Host` dostają `400`.
- Certyfikat: `certbot --nginx -d shop.kzelman.pl`; Cloudflare: SSL/TLS **Full (strict)** i włączone WebSockets.
- API nie jest publikowane na hoście — jedyny publiczny punkt wejścia to Nginx → `127.0.0.1:5107` → Web → `shop-api:8080` w sieci Docker.

### Kontrola po starcie

- `docker compose ps` — oba kontenery działają, porty: Web tylko `127.0.0.1:5107->8080`, API bez publikacji.
- `docker compose logs shop-api` / `shop-web` — brak błędów startu i brak komunikatów o braku uprawnień do bazy.
- `curl -I -H "Host: shop.kzelman.pl" http://127.0.0.1:5107/` — odpowiedź `200`.
- Logowanie przez `https://shop.kzelman.pl/login` kontem utworzonym przez `--create-admin`.

---

## 5. Uwagi końcowe

- Zachowano wszystkie wcześniejsze poprawki bezpieczeństwa: `PasswordHasher`, tokeny przechowywane jako hashe z wygasaniem i rewokacją, limit prób logowania, rejestrację wymagającą tokenu, brak `SecretKey` w konfiguracji, wykluczenie SQLite z Git i kontekstu Dockera, `AllowedHosts` w produkcji.
- Możliwość pracy lokalnej w Visual Studio pozostaje bez zmian (względna ścieżka bazy rozwiązywana do `database/shop.db`, loopback zawsze zaufany dla proxy).
- Nie wykonywano commitów, push, połączeń z VPS ani testów na działającym demonie Docker (niedostępny lokalnie).
