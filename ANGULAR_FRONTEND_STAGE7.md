# Etap 7 migracji Shop na Angular — produkcyjne środowisko Docker dla Angulara i ASP.NET Core

**Data:** 2026-12-31
**Gałąź:** `feature/angular-frontend`
**Zakres:** Dockerfile Angulara, konfiguracja Nginx w kontenerze, aktualizacja `docker-compose.yml`, izolowane środowisko testowe, testy kontenerowe i testy jednostkowe. Bez commitów, push, połączeń z VPS, zmian Cloudflare, produkcyjnego Nginx na VPS, bez usuwania Blazora i bez modyfikacji lokalnej bazy `database/shop.db` ani produkcyjnych wolumenów.

---

## 1. Podsumowanie

- Przygotowano wieloetapowy `src/Shop.Web.Angular/Dockerfile`: etap budowania `node:22-alpine` (`npm ci` + `ng build --configuration production`), etap runtime `nginxinc/nginx-unprivileged:1.29-alpine` (UID 101, bez Node.js i npm w obrazie).
- Dodano konfigurację Nginx kontenera (`src/Shop.Web.Angular/nginx/default.conf` + `shop-security-headers.conf`): SPA fallback, proxy `/api/` do `shop-api:8080`, nagłówki reverse proxy, cache dla zasobów hashowanych, `no-store` dla `index.html`, nagłówki bezpieczeństwa, HSTS warunkowy.
- `docker-compose.yml` używa teraz obrazu Angulara dla serwisu `shop-web` (nazwa serwisu, port `127.0.0.1:5107:8080`, sieć `shop-net` i wolumen SQLite `shop-data` bez zmian; API bez publikowanego portu).
- Utworzono `docker-compose.angular-test.yml` do izolowanych testów: projekt `shop-angular-test`, port `127.0.0.1:5108`, sieć `172.31.0.0/24`, własny wolumen `shop-angular-test_shop-data`.
- **Testy kontenerowe:** zbudowano obrazy i uruchomiono pełny test HTTP przez Nginx w środowisku `Production` — **68/68 sprawdzeń PASS**; dodatkowo render w Edge headless potwierdził poprawne działanie SPA i brak błędów CSP.
- **Testy projektu:** backend **58/58**, frontend **80/80** (17 plików), `dotnet build Shop.slnx -c Release` i `npm run build` bez błędów.
- **Ograniczenia zakresu:** nie łączono się z VPS, nie zmieniano Cloudflare ani hostowego Nginx, nie usuwano Blazora, nie zmieniano bazy `database/shop.db` (SHA-256 przed/po identyczny), nie wykonywano commitów, push ani wdrożenia produkcyjnego.

---

## 2. Wprowadzone zmiany

### 2.1. `src/Shop.Web.Angular/Dockerfile` (nowy)

```dockerfile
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
```

- Etap build korzysta z `npm ci` na podstawie `package-lock.json` (powtarzalna instalacja) i buduje konfigurację `production` (hash w nazwach plików, budżety).
- Kontekst budowania to katalog główny repozytorium, więc działa istniejący `.dockerignore` wykluczający `node_modules`, `.angular`, `dist`, `database`, `*.db` i `.env`.
- Obraz runtime nie zawiera Node.js ani npm (potwierdzone `command -v node` / `command -v npm`: brak), uruchamia się jako nieuprzywilejowany użytkownik `nginx` (UID 101) i nasłuchuje na porcie 8080.
- W obrazie runtime zachowano tylko artefakt `dist/shop-web/browser`; rozmiar obrazu web to ~84 MB (API ~395 MB).

### 2.2. `src/Shop.Web.Angular/nginx/default.conf` (nowy)

- **Port i serwer:** `listen 8080` + IPv6, `server_name _`, `server_tokens off`, `client_max_body_size 1m`, gzip dla tekstów/JS/CSS/JSON/SVG.
- **Routing SPA:** `location / { try_files $uri $uri/ /index.html; }` — bezpośrednie wejście i odświeżenie tras Angulara (`/login`, `/products`, `/orders/123`, `/orders/abc`, nieznana trasa) zwraca `index.html` z kodem 200.
- **Ochrona przed maskowaniem błędów:** żądania plików z rozszerzeniami statycznymi, których nie ma na dysku (np. `/main-DOESNOTEXIST.js`), zwracają **404**, a nie `index.html` (inaczej niż w starym SPA Smart Mysłowic).
- **Proxy API:** `location /api/` → `http://shop_api` (`upstream` na `shop-api:8080` z `resolve` przez Docker DNS `127.0.0.11`, strefa `64k`) — Nginx odświeża adres IP API po restarcie kontenera, bez restartu Web.
- **Nagłówki reverse proxy:** `Host $host` (API w `Production` ma `AllowedHosts` zawierające `shop.kzelman.pl`, `shop-api`, `localhost`, `127.0.0.1`), `X-Real-IP`, `X-Forwarded-For $proxy_add_x_forwarded_for`, `X-Forwarded-Proto` (mapa zachowująca wartość od hostowego Nginx, a przy braku nagłówka `$scheme`), `X-Forwarded-Host`, `Connection ""`; timeouty 5 s/60 s.
- **Cache:**
  - `index.html` — `Cache-Control: no-cache, no-store, must-revalidate`;
  - pliki hashowane (`main-*.js`, `styles-*.css`, `chunk-*.js`, `media/*-hash.*`) — `Cache-Control: public, max-age=31536000, immutable`;
  - pozostałe pliki statyczne (np. `favicon.svg`, `favicon.ico`) — `public, max-age=3600`;
  - odpowiedzi `/api/` bez narzucania cache (API ustawia własne, np. `no-store` dla sesji).
- **HSTS:** generowany tylko, gdy efektywny protokół to `https` (na podstawie zachowanego `X-Forwarded-Proto`); przy czystym HTTP nagłówek nie jest wysyłany.

### 2.3. `src/Shop.Web.Angular/nginx/shop-security-headers.conf` (nowy)

Wspólny zestaw nagłówków (dołączany w `server` i w lokalizacjach z własnym `Cache-Control`, ponieważ `add_header` w lokalizacji wyłącza dziedziczenie z `server`):

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Strict-Transport-Security` (warunkowy, jak wyżej)
- `Content-Security-Policy`: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`

`style-src` dopuszcza `'unsafe-inline'`, ponieważ Angular/PrimeNG wstrzykują style komponentów w runtime; skrypty pochodzą wyłącznie z `'self'`. Politykę zweryfikowano w prawdziwej przeglądarce (brak naruszeń CSP).

### 2.4. `docker-compose.yml` (zmieniony)

Zmiana dotyczy wyłącznie serwisu `shop-web`:

```diff
   shop-web:
     build:
       context: .
-      dockerfile: src/Shop.Web/Dockerfile
+      dockerfile: src/Shop.Web.Angular/Dockerfile
     restart: unless-stopped
-    environment:
-      - ASPNETCORE_ENVIRONMENT=Production
-      - ApiUrl=http://shop-api:8080
-      - TrustedProxies=172.30.0.1
     ports:
       - "127.0.0.1:5107:8080"
     depends_on:
       - shop-api
     networks:
       - shop-net
```

- Zachowano: `name: shop`, serwis `shop-api` bez zmian (produkcyjny `ASPNETCORE_ENVIRONMENT=Production`, `ConnectionStrings__ShopDb=Data Source=/app/data/shop.db`, wolumen `shop-data:/app/data`, tylko `expose: 8080`), port hosta `127.0.0.1:5107:8080`, sieć `shop-net` (`172.30.0.0/24`, gateway `172.30.0.1`), wolumen `shop-data`, `restart: unless-stopped`, `depends_on`.
- Usunięto zmienne `ApiUrl` i `TrustedProxies` — dotyczyły wyłącznie ASP.NET `Shop.Web` (Blazor); kontener Angulara to Nginx i sam konfiguruje upstream w `nginx/default.conf`. `ASPNETCORE_ENVIRONMENT=Production` dla frontendu nie ma zastosowania.
- `deploy/nginx/shop.kzelman.pl.conf` (hostowy Nginx) **nie był zmieniany** — nadal kieruje cały ruch na `127.0.0.1:5107` z `Host`, `X-Forwarded-For`, `X-Forwarded-Proto $scheme` i obsługą WebSocket (nagłówki WebSocket są dla Angulara nieszkodliwe).

### 2.5. `docker-compose.angular-test.yml` (nowy, wyłącznie testowy)

- Projekt `shop-angular-test`, kontenery `shop-angular-test-shop-api-1` / `shop-angular-test-shop-web-1`.
- Port testowy `127.0.0.1:5108:8080` (nie koliduje z produkcyjnym 5107), sieć `shop-angular-test_shop-net` z podsiecią `172.31.0.0/24`, wolumen `shop-angular-test_shop-data`.
- `restart: "no"`, te same Dockerfile co produkcja, `ASPNETCORE_ENVIRONMENT=Production` i ta sama ścieżka bazy `/app/data/shop.db` w osobnym wolumenie.
- Plik nie jest przeznaczony do wdrożenia produkcyjnego — służy do powtarzalnych testów izolowanych; po testach zasoby usunięto (`docker compose -f docker-compose.angular-test.yml down -v`).

### 2.6. `src/Shop.Web.Angular/README.md` (uzupełniony)

Dodano sekcję „Docker” opisującą Dockerfile, Nginx, produkcyjny Compose i izolowany Compose testowy.

### 2.7. Pliki nietknięte

- `src/Shop.Web/` (Blazor) i `src/Shop.Web/Dockerfile` — bez zmian; Blazor pozostał w rozwiązaniu.
- `src/Shop.Api/`, `src/Shop.Shared/`, kontrolery, CSRF, sesje, konfiguracja `appsettings.Production.json` — bez zmian.
- `deploy/nginx/shop.kzelman.pl.conf`, `deploy/cloudflare` (brak plików), `database/shop.db` — bez zmian.
- `SHOP_DOCKER_DEPLOYMENT.md` opisuje historyczny wariant Blazora; aktualizacja dokumentacji wdrożenia należy do etapu 8.

---

## 3. Konfiguracja kontenerów

| Element | Produkcja (`docker-compose.yml`) | Test (`docker-compose.angular-test.yml`) |
|---|---|---|
| Projekt Compose | `shop` | `shop-angular-test` |
| `shop-api` | `src/Shop.Api/Dockerfile`, UID 1654, `Production`, `/app/data/shop.db`, brak publikowanego portu (`expose: 8080`) | to samo, wolumen testowy |
| `shop-web` | `src/Shop.Web.Angular/Dockerfile`, UID 101, port `127.0.0.1:5107:8080` | to samo, port `127.0.0.1:5108:8080` |
| Wolumen SQLite | `shop_shop-data` → `/app/data` | `shop-angular-test_shop-data` → `/app/data` |
| Sieć | `shop_shop-net` `172.30.0.0/24`, gateway `172.30.0.1` | `shop-angular-test_shop-net` `172.31.0.0/24`, gateway `172.31.0.1` |
| `restart` | `unless-stopped` | `"no"` |

Przepływ żądania produkcyjnie:

```
przeglądarka → Cloudflare → host Nginx :443/:80
  → 127.0.0.1:5107 (kontener shop-web, Nginx UID 101)
     ├── /api/*  → http://shop-api:8080 (sieć shop-net, brak publikacji portu)
     └── /*      → pliki statyczne Angulara / index.html (SPA fallback)
```

Weryfikacja obrazów i uruchomienia w teście:

- `docker image inspect`: `shop-angular-test-shop-web` — `User=101`, rozmiar ~84,3 MB; `shop-angular-test-shop-api` — `User=1654`, ~395 MB.
- `docker compose exec shop-web id` → `uid=101(nginx)`; `docker compose exec shop-api id` → `uid=1654(app)`.
- `command -v node` / `command -v npm` w obrazie web → brak.
- `nginx -t` w obrazie → `syntax is ok`, `test is successful`.
- `docker compose -f docker-compose.yml config` oraz `... -f docker-compose.angular-test.yml config` → poprawne, z oczekiwanymi nazwami sieci/wolumenów, portami i obrazami.
- W logach startu Nginx pojawia się nieszkodliwa informacja skryptu `10-listen-on-ipv6-by-default.sh` o braku możliwości modyfikacji `default.conf` (plik jest tylko do odczytu dla UID 101); konfiguracja sama zawiera `listen [::]:8080;`, a Nginx wstaje poprawnie.

---

## 4. Zaufane proxy, dozwolone originy i HTTPS

### 4.1. Zaufane proxy

- Hostowy Nginx jest jedynym punktem wejścia z zewnątrz i łączy się z kontenerem przez `127.0.0.1:5107` (mapowanie portu ograniczone do loopback hosta).
- W kontenerze Nginx nie ma listy „zaufanych proxy” — nie jest to ASP.NET; przekazuje `X-Forwarded-Proto` od hostowego Nginx (mapa `$http_x_forwarded_proto`, domyślnie `$scheme`), a `X-Forwarded-For` buduje przez `$proxy_add_x_forwarded_for`.
- API (`Shop.Api`) nie ma middleware `ForwardedHeaders` i nie ufa nagłówkom proxy — nie ma więc konfiguracji `KnownProxies` do zawężania. Flaga `Secure` ciasteczka sesji zależy wyłącznie od `ASPNETCORE_ENVIRONMENT=Production` (`SessionCookie.CreateOptions(_environment.IsProduction())`), nie od nagłówka klienta.
- Usunięcie `TrustedProxies=172.30.0.1` z Compose jest celowe: dotyczyło ono `Shop.Web` (Blazor). `X-Forwarded-Proto` jest nadal przekazywane do API (przyszłościowo i dla poprawności łańcucha proxy), a jego zachowanie potwierdzono pośrednio: przy `X-Forwarded-Proto: https` Nginx wystawia HSTS, bez nagłówka HSTS nie występuje.
- `Proxy` w kontenerze akceptuje nagłówek od dowolnego klienta sieci wewnętrznej, ale port hosta jest związany z `127.0.0.1`, a API nie interpretuje tego nagłówka; nie występuje więc ryzyko podszycia z internetu.

### 4.2. Dozwolone originy i CSRF (Production)

- `src/Shop.Api/appsettings.Production.json`: `Auth:AllowedOrigins = https://shop.kzelman.pl`, `AllowedHosts = localhost;127.0.0.1;shop-api;shop.kzelman.pl`.
- Nginx przekazuje `Origin` bez zmian (domyślne zachowanie proxy), więc API porównuje origin przeglądarki z `https://shop.kzelman.pl`.
- Przetestowano w kontenerze z `ASPNETCORE_ENVIRONMENT=Production`, żądając przez Nginx z `Host: shop.kzelman.pl` i `X-Forwarded-Proto: https`:
  - `POST /api/Session` z `Origin: https://shop.kzelman.pl` + `X-Requested-With: XMLHttpRequest` → **204** i ciasteczko `shop_session` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, `Expires`/`Max-Age`),
  - brak `X-Requested-With` → **403**,
  - `Origin: https://evil.example` → **403**,
  - brak `Origin` → **403**,
  - `Origin: http://shop.kzelman.pl` → **403**,
  - zmiana produktu z ciasteczkiem bez `X-Requested-With` → **403**; bez sesji → **401**; z sesją i nagłówkami → **200**.
- Żadne zabezpieczenie nie zostało osłabione na czas testów.

### 4.3. HTTPS przez reverse proxy

- Hostowy `deploy/nginx/shop.kzelman.pl.conf` ustawia `X-Forwarded-Proto $scheme` (przy certbocie `$scheme = https` na porcie 443) i `Host $host`.
- Kontener Nginx zachowuje ten nagłówek (mapa `$shop_forwarded_proto`) i przekazuje go do API; na podstawie tej samej zmiennej dokłada HSTS tylko dla HTTPS.
- W teście HTTP pod `https` (symulowanym nagłówkiem) logowanie, sesja, CSRF, produkty, zamówienia i wylogowanie działały; bez nagłówka HSTS nie był wysyłany. Sam TLS zakończy się na hostowym Nginx/Cloudflare — kontener pozostaje HTTP na loopbacku, więc nie ma potrzeby certyfikatów w obrazie ani wystawiania 443 z kontenera.

---

## 5. Testy kontenerowe (środowisko izolowane)

**Środowisko:** Docker Desktop 29.10.2, Docker Compose v5.8.1, silnik Linux; obrazy bazowe `node:22-alpine`, `nginxinc/nginx-unprivileged:1.29-alpine` (Nginx 1.29.8), `mcr.microsoft.com/dotnet/sdk:10.0` / `aspnet:10.0`. Testy wykonano na projekcie `shop-angular-test` (port 5108, sieć 172.31.0.0/24, wolumen `shop-angular-test_shop-data`). Konto admina utworzono tylko w tym tymczasowym wolumenie (`--create-admin`), hasło nie jest zapisane w repozytorium ani w tym raporcie.

**Build:** oba obrazy zbudowane bez błędów (pierwszy build ~37 s, przebudowa samego web po zmianie Nginx ~8 s z cache warstw npm/Angular).

**Wynik testów HTTP przez Nginx kontenera: 68/68 PASS.**

Grupy sprawdzeń:

| Obszar | Sprawdzenia |
|---|---|
| Strona i nagłówki | `GET /` → 200 `index.html`, `Cache-Control: no-cache, no-store, must-revalidate`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, CSP, HSTS przy `X-Forwarded-Proto: https` i brak HSTS bez niego, `Server: nginx` bez wersji |
| Zasoby | hashowane JS/CSS → 200, właściwe typy MIME, `Cache-Control: public, max-age=31536000, immutable`; `favicon.svg` → 200, `max-age=3600`; brakujący `/main-DOESNOTEXIST.js` → 404 (nie HTML SPA) |
| Trasy SPA | `/login`, `/products`, `/orders`, `/orders/1`, `/orders/abc`, `/unknown-route` → 200 `index.html` z `no-cache` (bezpośrednie wejście i odświeżenie) |
| Proxy API i CSRF | `/api/Product` bez sesji → 401 przez proxy; macierz 403/204 dla `POST /api/Session` (brak nagłówka, obcy origin, brak origin, origin http); `POST /api/Product` bez CSRF → 403, bez sesji → 401 |
| Sesja | logowanie → 204 + `shop_session` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, termin ważności), `Cache-Control: no-store`; `GET /api/Session` → 200 z `login` i `expiresAt`; wylogowanie `DELETE /api/Session` → 204 i czyszczenie ciasteczka; po wylogowaniu sesja i API → 401 |
| Produkty | `POST /api/Product` → 200; lista z wyszukiwaniem → produkt widoczny, `X-Total-Count: 1`; `PUT /api/Product/{id}` → 200 i zaktualizowane dane |
| Zamówienia | `POST /api/Order` → 200; `GET /api/Order` i `/api/Order/{id}`; `POST /api/OrderItem` z ceną klienta `0.01` → pozycja zapisana z ceną katalogową `19.99` (cena pochodzi z API); `GET /api/OrderItem/{orderId}` |
| Odporność | `docker compose restart shop-api` i ponowne żądanie przez Nginx → 401 z API (proxy rozwiązało nowy adres IP kontenera dzięki `resolve`/`resolver`) |

**Test w przeglądarce (Edge 159 headless, `--dump-dom`):**

- `http://127.0.0.1:5108/` — Angular wystartował, wyrenderował stronę główną (PL, karty Produkty/Zamówienia, panel gościa); brak błędów CSP/„Refused to”/wyjątków w stderr.
- `http://127.0.0.1:5108/products` — bezpośrednie wejście/odświeżenie trasy: Nginx zwrócił SPA, Angular wykonał `GET /api/Session` → 401, guard przekierował na ekran logowania (formularz z polami login/hasło i przyciskiem „Zaloguj się”).
- Świadomie nie logowano się w przeglądarce pod `http://127.0.0.1:5108`, ponieważ w `Production` dozwolony origin to wyłącznie `https://shop.kzelman.pl` (origin `http://127.0.0.1:5108` jest poprawnie odrzucany przez CSRF). Logowanie i cały przepływ sesji/CSRF zweryfikowano na poziomie HTTP z originem `https://shop.kzelman.pl`; docelowo w etapie 8 będzie to naturalny origin pod HTTPS.

**Porządki po testach:** `docker compose -f docker-compose.angular-test.yml down -v` usunęło kontenery, sieć i wolumen testowy; pliki tymczasowe (skrypty testowe, profile Edge) usunięte; port 5108 zwolniony. Nie ruszano istniejących wolumenów (`shop_shop-data`, `shop-data`, `shop-test_shop-data`) ani starych obrazów `shop-shop-web` (Blazor).

---

## 6. Testy backendu i frontendu

| Sprawdzenie | Wynik |
|---|---|
| `dotnet build Shop.slnx -c Release` | sukces (Shop.Shared, Shop.Api, Shop.Web, Shop.Api.Tests), 0 błędów |
| `dotnet test tests\Shop.Api.Tests\Shop.Api.Tests.csproj -c Release --no-build` | **58/58** zaliczonych |
| `npm test -- --watch=false` (Angular 21 / Vitest) | 17 plików, **80/80** zaliczonych |
| `npm run build` | sukces, `dist/shop-web`, initial `838,77 kB` (`179,57 kB` transfer) |
| `docker compose -f docker-compose.yml config` | poprawny (name `shop`, web `127.0.0.1:5107->8080`, API bez portów, sieć `172.30.0.0/24`, wolumen `shop_shop-data`) |
| `docker compose -f docker-compose.angular-test.yml config` | poprawny (name `shop-angular-test`, web `127.0.0.1:5108->8080`, sieć `172.31.0.0/24`, wolumen `shop-angular-test_shop-data`) |
| Hash `database/shop.db` przed/po | identyczny: `44B60F549668DC984297FDCFF802927123B277CE8E5C66C885AE912C85E6EA2D` |

Nie budowano produkcyjnych tagów `shop-shop-api`/`shop-shop-web`, żeby nie nadpisać lokalnego obrazu Blazora; te same Dockerfile zbudowano i sprawdzono w projekcie testowym.

---

## 7. Potencjalne zagrożenia i uwagi

1. **Brak healthchecków w Compose.** `depends_on` zapewnia kolejność startu, ale w pierwszych sekundach po starcie API może wystąpić chwilowe 502; `resolver`/`resolve` w Nginx obsługuje późniejsze restarty API bez restartu Web. Healthcheck można dodać w osobnym etapie.
2. **Podsieć `172.30.0.0/24` na VPS.** Jeśli koliduje z istniejącą siecią Docker, należy zmienić `subnet`/`gateway` w `docker-compose.yml`. Po usunięciu `TrustedProxies` nie ma już powiązanej zmiennej w aplikacji — zmiana jest prostsza niż wcześniej, ale nadal wymaga zachowania spójności z ewentualnymi regułami firewall.
3. **Resolver `127.0.0.11`** jest wbudowanym DNS Dockera dla sieci użytkownika — działa w Docker Compose; przy niestandardowej konfiguracji sieci/hostów trzeba go zweryfikować.
4. **CSP z `style-src 'unsafe-inline'`.** Konieczne dla stylów runtime Angulara/PrimeNG; skrypty tylko z `'self'`. Przyszłe dodanie zewnętrznych domen (fonty, API, obrazy) wymaga świadomej aktualizacji CSP.
5. **HSTS zależny od `X-Forwarded-Proto`.** Jeśli hostowy Nginx przestanie go ustawiać, HSTS zniknie (samo ciasteczko nadal będzie `Secure` w `Production`). Obecna konfiguracja hostowego Nginx ustawia `$scheme` prawidłowo.
6. **`favicon` cache 1h** — po wdrożeniu ewentualna zmiana favicony może być widoczna z opóźnieniem do godziny; pliki hashowane są `immutable`, `index.html` jest `no-store`, więc nowe wersje JS/CSS są pobierane natychmiast.
7. **Informacja w logu Nginx** o niemożności modyfikacji `default.conf` przez skrypt IPv6 entrypointu jest nieszkodliwa (konfiguracja ma już `listen [::]:8080;`).
8. **Brak loginu w teście przeglądarkowym pod HTTP** wynika z celowej polityki originów w `Production` (nie osłabiano zabezpieczeń); pełny przepływ uwierzytelniania sprawdzono żądaniami HTTP z originem `https://shop.kzelman.pl`. Na VPS pod HTTPS warto potwierdzić logowanie także w przeglądarce (smoke test po przełączeniu).
9. **`SHOP_DOCKER_DEPLOYMENT.md`** nadal opisuje wariant Blazora i `TrustedProxies`; wymaga aktualizacji w etapie 8.
10. **Duplikacja configu w teście.** `docker-compose.angular-test.yml` jest kopią produkcyjnych definicji z innymi portami/siecią; przy zmianach w `docker-compose.yml` trzeba pamiętać o jej aktualizacji (albo przejść na override w przyszłości).
11. **`npm ci` i Node 22** — obraz przypina linię `22-alpine`; ewentualne podniesienie wersji Node/Angular wymaga przebudowy i testów. `package-lock.json` jest wymagany i obecny w repozytorium.
12. **Nginx `client_max_body_size 1m`** — wystarcza dla obecnego API JSON; ewentualne uploady plików wymagają podniesienia limitu.

---

## 8. Procedura przyszłego wdrożenia (etap 8 — nie wykonana w tym etapie)

1. **Kopia bezpieczeństwa przed cutoverem:**
   - zatrzymać chwilowo zapisy do API (lub użyć `sqlite3 .backup`) i wykonać kopię wolumenu/bazy `shop.db` z `shop_shop-data`; sprawdzić `PRAGMA integrity_check`;
   - zapisać kopię produkcyjnego `docker-compose.yml`;
   - przed nadpisaniem obrazu oznaczyć obecny obraz Blazora do rollbacku, np. `docker tag shop-shop-web:latest shop-shop-web:blazor-rollback` (lub analogicznie dla nazwy obrazu na VPS).
2. **Przygotowanie plików na VPS:** wgrać/zaktualizować gałąź z `src/Shop.Web.Angular/Dockerfile`, `src/Shop.Web.Angular/nginx/*` i `docker-compose.yml` (bez `docker-compose.angular-test.yml` jako środowiska produkcyjnego). Upewnić się, że podsieć `172.30.0.0/24` nie koliduje z istniejącymi sieciami VPS.
3. **Budowa i start:** `docker compose build shop-web` (API bez zmian można pominąć), następnie `docker compose up -d` — odtworzony zostanie tylko kontener `shop-web`; API i wolumen `shop_shop-data` pozostają nietknięte. Nie używać `down -v`.
4. **Weryfikacja po starcie:**
   - `docker compose ps` — API bez publikowanego portu, Web tylko `127.0.0.1:5107->8080`;
   - `docker compose logs shop-web shop-api` — brak błędów;
   - `curl -I -H "Host: shop.kzelman.pl" -H "X-Forwarded-Proto: https" http://127.0.0.1:5107/` → 200 + nagłówki bezpieczeństwa i HSTS;
   - `https://shop.kzelman.pl` — strona główna, logowanie (`POST /api/Session`), odświeżenie `/products`, `/orders/...`, CRUD produktu, dodanie pozycji zamówienia, wylogowanie, PL/EN, motyw, brak błędów konsoli;
   - sprawdzić brak publicznego dostępu do API (tylko sieć Docker) oraz logi hostowego Nginx/Cloudflare.
5. **Cloudflare / host Nginx:** bez zmian w tym etapie; docelowo potwierdzić Full (strict), cache bypass dla HTML i `/api/`, brak cache dla `index.html`. Hostowy Nginx pozostaje na `127.0.0.1:5107`; ewentualne uproszczenie nagłówków WebSocket można zrobić osobno w etapie 8.
6. **Okres obserwacji:** pozostawić obraz Blazora i kopię bazy do wycofania; monitorować logi Nginx, API i błędy frontendu.

---

## 9. Plan wycofania zmian w razie awarii

- **Szybki rollback samego frontendu (bez utraty danych):**
  1. Przywrócić poprzedni `docker-compose.yml` (wersja z `dockerfile: src/Shop.Web/Dockerfile` i `environment: ASPNETCORE_ENVIRONMENT/ApiUrl/TrustedProxies` — pełny blok znajduje się w historii Git, `git show HEAD:docker-compose.yml` z momentu przed zmianą).
  2. Uruchomić `docker compose up -d --build shop-web` (albo wskazać wcześniej otagowany obraz Blazora `shop-shop-web:blazor-rollback`).
  3. Zweryfikować `https://shop.kzelman.pl`, logowanie i odświeżenie stron.
- **Dane:** zmiana nie modyfikuje schematu SQLite ani wolumenu `shop_shop-data`; oba frontendy korzystają z tego samego API i tabel (`Products`, `Orders`, `OrderItems`, `AuthTokens`, `Users`). Ewentualne dane utworzone przez nowy frontend pozostają dostępne po powrocie do Blazora; nie wykonuje się `docker compose down -v`.
- **Host Nginx/Cloudflare:** w tym etapie niezmienione, więc nie wymagają wycofania. Gdyby w etapie 8 zmieniano konfigurację hostowego Nginx, przed zmianą należy zapisać kopię `shop.kzelman.pl.conf` i przywrócić ją (`nginx -t && systemctl reload nginx`).
- **Blazor w repozytorium:** projekt `src/Shop.Web`, jego Dockerfile i zależności pozostały nietknięte (nie usunięto ich zgodnie z ograniczeniem), więc rollback nie wymaga odtwarzania kodu.
- **Awaria kontenera Angulara:** hostowy Nginx zwróci 502; API działa dalej, baza jest nietknięta; rollback polega na podmianie `shop-web` z powrotem na obraz Blazora.

---

## 10. Ocena gotowości do etapu 8 (wdrożenie na VPS)

**Ocena: gotowe do rozpoczęcia etapu 8 po spełnieniu warunków brzegowych wdrożenia.**

Dowody:

- obraz Angulara buduje się w izolowanym środowisku produkcyjnym bez Node.js w runtime, jako nieuprzywilejowany UID 101, z poprawną konfiguracją Nginx (`nginx -t`);
- pełny łańcuch przez kontener Nginx w trybie `Production` (SPA, zasoby z cache, proxy `/api/`, sesja w ciasteczku `HttpOnly/Secure/SameSite=Strict`, CSRF z `Origin https://shop.kzelman.pl`, produkty, zamówienia z ceną katalogową, wylogowanie, restart API) przeszedł **68/68**;
- render w Edge headless potwierdził działanie Angulara za kontenerowym Nginx bez naruszeń CSP;
- testy projektu: backend **58/58**, frontend **80/80**, buildy Release bez błędów;
- lokalna baza `database/shop.db` i istniejące wolumeny pozostały nietknięte; brak commitów i push.

Warunki do domknięcia na początku etapu 8:

1. kopia bazy/wolumenu + `PRAGMA integrity_check` przed cutoverem,
2. otagowanie obecnego obrazu Blazora do rollbacku,
3. potwierdzenie braku kolizji podsieci `172.30.0.0/24` na VPS,
4. smoke test logowania w prawdziwej przeglądarce pod `https://shop.kzelman.pl` (w lokalnym teście HTTPS był symulowany nagłówkiem),
5. aktualizacja `SHOP_DOCKER_DEPLOYMENT.md` po wdrożeniu (wariant Angulara zamiast Blazora).

Brak zidentyfikowanych blokerów technicznych dla etapu 8; sam etap 8 nie został rozpoczęty.
