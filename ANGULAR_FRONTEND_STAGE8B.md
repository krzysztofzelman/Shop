# Etap 8B migracji Shop na Angular — pierwsze produkcyjne wdrożenie na MatHost

**Data:** 2026-12-31
**Gałąź:** `feature/angular-frontend`, commit `6da58d3`
**VPS:** MatHost `89.144.32.157` (`vps-56995`), Ubuntu 26.04.1 LTS, 2 vCPU / 8 GB RAM / 48 GB NVMe
**Domena:** `https://shop.kzelman.pl`
**Zakres:** wdrożenie produkcyjne ASP.NET Core + Angular/Nginx na MatHost, certyfikat Let's Encrypt, przełączenie DNS, testy publiczne, pomiary zasobów. Bez commitów i push, bez zmian w Blazorze w repozytorium, bez ingerencji w Smart Mysłowice, bez etapu 9.

---

## 1. Podsumowanie

- Shop jest wdrożony na MatHost w `/opt/shop` (gałąź `feature/angular-frontend`, commit `6da58d3`) jako stos Docker Compose: `shop-shop-api-1` (ASP.NET Core 10, obraz 395 MB, bez publicznego portu) i `shop-shop-web-1` (Angular/Nginx, obraz 84,3 MB, port wyłącznie `127.0.0.1:5107->8080`).
- Utworzono sieć `shop_shop-net` (`172.30.0.0/24`, gateway `172.30.0.1`) i wolumen SQLite `shop_shop-data`. Baza to **snapshot produkcyjny z 18.12.2026**: 10 produktów, 0 zamówień, 0 pozycji, użytkownik `admin` (nowe konto administratora), 0 tokenów, 0 sesji; `PRAGMA integrity_check = ok`.
- **Korekta źródła bazy w trakcie etapu:** początkowo przez pomyłkę zaimportowano lokalną bazę deweloperską `database/shop.db` (7 produktów, 1 zamówienie, 4 użytkowników, 4 tokeny, 1 sesja). Jej kopię zabezpieczono, a wolumen zastąpiono uzgodnionym snapshotem z 18.12.2026 (szczegóły w sekcji 3).
- DNS `shop.kzelman.pl` (A) zmieniono w Cloudflare z `31.3.218.196` na `89.144.32.157`, TTL Auto, Proxy **DNS only**; pozostałe rekordy bez zmian.
- Wystawiono certyfikat Let's Encrypt (ECDSA, ważny do 2027-03-31, `certbot renew --dry-run` OK) i aktywowano dedykowany vhost HTTPS z przekierowaniem 80→443. Vhost i certyfikat Smart Mysłowice pozostały nietknięte.
- **Testy publiczne `https://shop.kzelman.pl`: 37/37 PASS**; logowanie nowym kontem `admin`: 11/11 PASS; render Angulara w Edge headless bez błędów CSP.
- API nie ma publicznego portu, porty 5107/5143/8080 są z internetu zablokowane (timeout). Smart Mysłowice działa (`/health` 200).
- Nie wykonano commitów ani push; zmiany w repozytorium ograniczają się do tego raportu (pliki robocze w `.qwen/tmp` usunięto).

---

## 2. Środowisko i pliki wdrożeniowe

| Element | Wartość |
|---|---|
| Katalog wdrożeniowy | `/opt/shop` (klon `https://github.com/krzysztofzelman/Shop.git`, branch `feature/angular-frontend`, commit `6da58d3`) |
| Obrazy | `shop-shop-api:latest` (395 MB), `shop-shop-web:latest` (84,3 MB); obok istniejący `hello-world:latest` |
| Kontenery | `shop-shop-api-1` (`shop-api`, `ASPNETCORE_ENVIRONMENT=Production`, `/app/data/shop.db`, `expose 8080`, brak `ports`), `shop-shop-web-1` (`127.0.0.1:5107->8080`) |
| Sieć | `shop_shop-net`, `172.30.0.0/24`, gateway `172.30.0.1` |
| Wolumen | `shop_shop-data` → `/app/data`; plik `shop.db` właściciel `1654:1654`, uprawnienia `640` |
| Restart | `unless-stopped` (z `docker-compose.yml`) |
| Konfiguracja hosta | `/etc/nginx/sites-available/shop.kzelman.pl` + symlink w `sites-enabled` |
| Certyfikat | `/etc/letsencrypt/live/shop.kzelman.pl/` (ECDSA, `shop.kzelman.pl`, ważny do 2027-03-31 21:30 UTC, renewal `webroot` `/var/www/letsencrypt`) |
| Konto admina | login `admin`; hasło poza repozytorium w `C:\Users\krzys\shop-mathost-admin.txt` (nie zapisane w tym raporcie) |

Przepływ żądania:

```
przeglądarka → Cloudflare DNS (DNS only) → 89.144.32.157:443 (host Nginx, vhost shop.kzelman.pl)
  → 127.0.0.1:5107 (kontener shop-web, Nginx UID 101)
     ├── /api/* → http://shop-api:8080 (sieć shop_shop-net, brak portu na hoście)
     └── /*      → pliki Angulara / index.html (SPA fallback)
```

---

## 3. Baza danych — stan, korekta źródła i kopie

### 3.1. Wykryta rozbieżność i jej usunięcie

- W pierwszej wersji wdrożenia (na podstawie pola „Lokalna baza: `database/shop.db`” w opisie etapu) zaimportowano kopię lokalnej bazy deweloperskiej. Na VPS potwierdzono: 7 produktów, 1 zamówienie, 9 pozycji, 4 użytkowników (`krzys`, `krzys`, `anna`, `localadmin`), 4 tokeny, 1 sesja; SHA pliku po testach `6d4f77ef05c0bc2b0b5d626a307703872121860c1d84371b237fb9b74fab90fc`.
- To był błąd interpretacji opisu — obowiązującym ustaleniem był snapshot produkcyjny z 18.12.2026 (10 produktów, 0 zamówień, bez użytkowników i tokenów).
- **Kopia bazy deweloperskiej zabezpieczona:**
  - na VPS: `/home/krzys/shop-backups/shop-dev-db-imported-20261231/shop.db` (katalog `700`, plik `600`, root) — SHA-256 `7689730a9c176ac29d78bf5aa4dce91e1407db28e2d55b7608b6354f3c4ee965`, suma w `SHA256SUMS`;
  - lokalnie: `D:\Dane\Kopie VPS\Shop-8B\20261231-local-db\shop.db` — SHA-256 `44b60f549668dc984297fdcff802927123b277ce8e5c66c885ae912c85e6ea2d` (oryginalna kopia lokalna sprzed testów).
- Wolumen `shop_shop-data` zatrzymano (tylko API), podmieniono plik bazy na zweryfikowany snapshot, a następnie API odtworzyło brakujące tabele (`Users`, `Tokens`, `AuthTokens`) przez `CREATE TABLE IF NOT EXISTS`.

### 3.2. Źródło i weryfikacja snapshotu

Plik źródłowy: `D:\Dane\Kopie VPS\vps16211\20261218T212829Z\sqlite\var\lib\docker\volumes\shop_shop-data\_data\shop.db`

| Sprawdzenie | Wynik |
|---|---|
| SHA-256 źródła | `a773b8250f80b289111d202515efa0d70f0403abc922c52d8e961b689d4a1aa1` |
| `PRAGMA integrity_check` | `ok` |
| Produkty | 10 (Id 1–4, 6–11; m.in. Klawiatura 149, Monitor 899,99, Laptop Dell XPS 5499, Mysz przewodowa 39,90) |
| Zamówienia / pozycje | 0 / 0 |

### 3.3. Stan końcowy po wdrożeniu i testach

| Sprawdzenie | Wynik |
|---|---|
| `PRAGMA integrity_check` | `ok` |
| SHA-256 pliku w wolumenie | `a149c01ff0e802d1c43c32af22ee6c1d823f1764ac1a01b572e0cf33e1fd8eff` (plik zmienił się po utworzeniu tabel i koncie admina oraz po sprzątnięciu testów) |
| `Products` / `Orders` / `OrderItems` | 10 / 0 / 0 |
| `Users` | 1 (`admin`, Id 1, hasło w formacie ASP.NET Identity PasswordHasher) |
| `Tokens` / `AuthTokens` | 0 / 0 — brak tokenów i aktywnych sesji deweloperskich, brak kont testowych |
| Właściciel / uprawnienia | `1654:1654`, `640` |
| Test dawnych kont (`stage8btest`, `anna`) | `401` |

Nowe konto administratora utworzono przez `docker compose run --rm -e SHOP_ADMIN_PASSWORD shop-api --create-admin --login admin`; hasło losowe (32 znaki) nie jest zapisane w repozytorium ani w tym raporcie.

---

## 4. Nginx, HTTPS i DNS

### 4.1. Kopia konfiguracji przed zmianami

`/home/krzys/shop-backups/20261231T221304Z/` zawiera kopie `/etc/nginx`, `/etc/docker/daemon.json`, `/etc/letsencrypt/renewal` oraz `SHA256SUMS`. Sumy istniejących plików przed i po wdrożeniu są identyczne:

| Plik | SHA-256 |
|---|---|
| `/etc/nginx/sites-available/smart-myslowice` | `fbacf7185eb51c236b284173b75f635d494ba32909430e5cd06689abf0adfdbd` |
| `/etc/nginx/sites-available/default` | `b0465df5605806bac695d2996885316f7e71404aa9aa76829b68983e0812adf1` |
| `/etc/nginx/nginx.conf` | `c66fbe205bf46b5d125502e35605938ed37feef6e2b24325b1c088665caaf477` |
| `/etc/docker/daemon.json` | `1cc1846acf4a66596501427a1553fba574ea55f4bca2264a52a1f21658e7510f` |

### 4.2. Dedykowany vhost `shop.kzelman.pl`

Plik `/etc/nginx/sites-available/shop.kzelman.pl` (SHA-256 `d0c402852cd407e25ca05a1a49af57fe54074dea3a46afcd3eda9d5736b8fa7e`), symlink w `sites-enabled`:

- port 80: `location ^~ /.well-known/acme-challenge/` → `/var/www/letsencrypt` (potrzebne do odnawiania certyfikatu), pozostałe żądania → `301 https://shop.kzelman.pl$request_uri`;
- port 443 (`ssl`, `http2 on`): certyfikat `/etc/letsencrypt/live/shop.kzelman.pl/fullchain.pem` i klucz `privkey.pem`, TLS 1.2/1.3, osoba strefa `ShopSSL`, proxy na `127.0.0.1:5107` z `Host`, `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto $scheme`;
- nagłówki bezpieczeństwa i HSTS pochodzą z kontenera Angular/Nginx (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, CSP, HSTS przy HTTPS).

`nginx -t` — OK; `systemctl reload nginx` — OK. Smart Mysłowice: konfiguracja nietknięta, `https://smart-myslowice.pl/health` → `200 Healthy`, `https://smart-myslowice.pl/` → `200`.

### 4.3. Certyfikat

- Token Cloudflare w `/etc/letsencrypt/cloudflare.ini` ma dostęp tylko do strefy `smart-myslowice.pl`, więc dla `shop.kzelman.pl` nie dało się użyć DNS-01. Zastosowano HTTP-01 z webroot `/var/www/letsencrypt` (vhost HTTP z ACME aktywowany przed przełączeniem DNS).
- `certbot certonly --webroot -w /var/www/letsencrypt -d shop.kzelman.pl --non-interactive --agree-tos --key-type ecdsa` — sukces.
- Certyfikat: `shop.kzelman.pl`, ECDSA, wystawca Let's Encrypt, ważny do **2027-03-31 21:30 UTC** (89 dni).
- `certbot renew --dry-run --cert-name shop.kzelman.pl` — sukces; wpis renewal: `authenticator = webroot`, `webroot_path = /var/www/letsencrypt`.
- Strona publiczna na 443 przedstawia prawidłowy certyfikat (`CN=shop.kzelman.pl`, SAN `DNS:shop.kzelman.pl`).

### 4.4. DNS (Cloudflare)

| Pole | Przed | Po |
|---|---|---|
| Typ / nazwa | A `shop.kzelman.pl` | A `shop.kzelman.pl` |
| Wartość | `31.3.218.196` | **`89.144.32.157`** |
| TTL | Auto (300) | Auto (300) |
| Proxy | DNS only (OFF) | DNS only (OFF) |

Rekord zmieniony przez użytkownika w panelu Cloudflare; publiczny resolver Cloudflare zwraca `89.144.32.157`. Pozostałe rekordy bez zmian (`api.kzelman.pl` nadal `31.3.218.196`; API Shopa nie ma publicznego portu, więc ten rekord nie jest używany).

---

## 5. Testy

### 5.1. Testy publicznej domeny (lokalny PC → `https://shop.kzelman.pl`)

**Wynik: 37/37 PASS.**

| Obszar | Sprawdzenia |
|---|---|
| Połączenie i nagłówki | `http://shop.kzelman.pl/` → 301 na HTTPS; HTTPS `/` → 200 `text/html`; `HSTS max-age=31536000`, CSP, `nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store` dla `index.html`; `Server: nginx` bez wersji |
| CSRF | `POST /api/Session` bez `X-Requested-With` → 403; z `Origin: https://evil.example` → 403; `POST /api/Product` z sesją bez `X-Requested-With` → 403; bez sesji → 401 |
| Logowanie i sesja | `admin` + hasło → 204; ciasteczko `shop_session` z `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`; `GET /api/Session` → 200 `login=admin`; `Cache-Control: no-store` |
| Produkty | `GET /api/Product` → 200, `X-Total-Count: 10`, 10 rekordów |
| Zamówienia | `POST /api/Product` (testowy) → 200; `POST /api/Order` → 200; `POST /api/OrderItem` z ceną klienta `0,01` i ilością 2 → zapisana cena katalogowa `12,34`; `GET /api/OrderItem/1` potwierdza pozycję |
| Trasy Angulara | Odświeżenie `/login`, `/products`, `/orders/1`, `/unknown-route` → 200 `index.html` z `<app-root>`; brakujący `/main-DOESNOTEXIST.js` → 404 |
| Wylogowanie | `DELETE /api/Session` → 204 i czyszczenie ciasteczka; po wylogowaniu sesja i `/api/Product` → 401 |
| Sprzątnięcie testów | Usunięte: produkt testowy (Id 12), zamówienie (Id 1), pozycja i sesja; baza wróciła do 10 produktów / 0 zamówień / 0 tokenów / 1 użytkownik `admin` |

### 5.2. Pozostałe testy

- **Logowanie na nowym koncie `admin` (przed DNS, przez hostowy Nginx):** 11/11 PASS — w tym 10 produktów, odrzucenie usuniętego `stage8btest` (401) i konta `anna` (401), wylogowanie.
- **Edge headless (publiczny HTTPS):**
  - `/` — Angular wyrenderowany, obecne „Produkty”, „Zamówienia”, „Gość”, „Zaloguj”; brak błędów CSP/„Refused to” w stderr;
  - `/products` — formularz logowania (`type="password"`, „Zaloguj”), brak błędów CSP.
- **TLS/porty:** certyfikat na 443 zweryfikowany; porty `5107`, `5143`, `8080` z internetu — timeout (API nie publikuje portu, Web tylko na `127.0.0.1`).
- **Smart Mysłowice:** `https://smart-myslowice.pl/health` → 200 `Healthy`, `https://smart-myslowice.pl/` → 200; sumy kontrolne konfiguracji bez zmian.
- **Logi kontenerów:** start API i Web bez błędów (tylko standardowe komunikaty startu Nginx; w Web widoczne normalne żądania, w tym skanery internetowe otrzymujące SPA 200).

---

## 6. Wykorzystanie zasobów VPS

**Pomiar 2026-12-31 22:29 UTC** (bezpośrednio po testach, kontenery w stanie spoczynku):

| Zasób | Wartość |
|---|---|
| CPU | 2 vCPU; load average `0.12, 0.19, 0.31`; uptime `7h 40m` |
| RAM | total 7936 MB, used 818 MB, available 7118 MB, buff/cache 3048 MB |
| Swap | 2047 MB, użyte 0 MB |
| Dysk `/` | 48 GB, użyte 7,8 GB (17%), dostępne 40 GB |
| Kontener `shop-web-1` | CPU 0,00%, RAM 3,5 MiB, PID 3 |
| Kontener `shop-api-1` | CPU 0,03%, RAM 23,5 MiB, PID 19 |
| Obrazy Shopa | `shop-shop-web:latest` 84,3 MB, `shop-shop-api:latest` 395 MB |
| Porty nasłuchujące | `0.0.0.0:80/443` (Nginx), `0.0.0.0:22` (SSH), `127.0.0.1:5107` (Docker Web), `127.0.0.1:5274` (Smart), `127.0.0.1:9090` (Cockpit), `127.0.0.53/54` (resolved) |
| UFW | aktywny; allow 22/80/443 (v4+v6), domyślnie deny incoming |

Wzrost zajętości dysku względem audytu 8A (5,7 GB → 7,8 GB) wynika z obrazów i warstw buildów Dockera (build cache nie był czyszczony).

---

## 7. Konta i bezpieczeństwo

- Konto administratora: `admin`; hasło losowe zapisane wyłącznie poza repozytorium w `C:\Users\krzys\shop-mathost-admin.txt` (plik do usunięcia po przepisaniu do menedżera haseł).
- Brak kont testowych i deweloperskich: w bazie tylko `admin`; próby logowania `stage8btest` i `anna` zwracają 401.
- Brak aktywnych tokenów deweloperskich: `Tokens 0`, `AuthTokens 0`.
- Tymczasowe pliki z hasłem testowym i skrypty zostały usunięte z VPS i lokalnie; katalog staging na VPS usunięty.
- Nie zmieniano konfiguracji SSH, nie otwierano nowych publicznych portów, nie osłabiano zabezpieczeń ani polityki CSP/CSRF/originów.
- Nie wysyłano haseł do repozytorium; w repozytorium nie ma pliku bazy ani `.env`.

---

## 8. Instrukcja wycofania wdrożenia

Wszystkie polecenia na VPS wykonuj z uprawnieniami root (`sudo`). **Nie używaj `docker compose down -v`**, jeśli chcesz zachować dane.

### 8.1. Zatrzymanie stosu (bez utraty danych)

```bash
cd /opt/shop
sudo docker compose down          # zatrzymuje i usuwa kontenery oraz sieć shop_shop-net, zostawia wolumen shop_shop-data i obrazy
```

### 8.2. Wycofanie Nginx i certyfikatu (bez wpływu na inne domeny)

```bash
sudo rm -f /etc/nginx/sites-enabled/shop.kzelman.pl
sudo rm -f /etc/nginx/sites-available/shop.kzelman.pl
sudo nginx -t && sudo systemctl reload nginx
# opcjonalnie usunięcie certyfikatu:
sudo certbot delete --cert-name shop.kzelman.pl
```

Nie modyfikuj `smart-myslowice` ani `default`. W razie potrzeby oryginalne konfiguracje Nginx z 2026-12-31 22:13 UTC są w `/home/krzys/shop-backups/20261231T221304Z/nginx/` (można przywrócić np. `sudo cp -a /home/krzys/shop-backups/20261231T221304Z/nginx/sites-available/. /etc/nginx/sites-available/ && sudo nginx -t && sudo systemctl reload nginx`). Certyfikat Smart Mysłowice pozostaje ważny i nie wymaga zmian.

### 8.3. Wycofanie DNS w Cloudflare

W panelu Cloudflare (DNS → Records) zmień rekord A `shop.kzelman.pl` z powrotem z `89.144.32.157` na poprzedni adres `31.3.218.196` (lub usuń rekord / wskaż inny serwer — uwaga: stary awHost `31.3.218.196` był nieosiągalny w audycie 8A). TTL i Proxy pozostaw bez zmian (Auto, DNS only). Nie ruszaj innych rekordów.

### 8.4. Przywrócenie bazy danych

Źródła kopii:

| Kopia | Lokalizacja | SHA-256 |
|---|---|---|
| Snapshot produkcyjny 18.12.2026 (stan przed wdrożeniem) | `D:\Dane\Kopie VPS\vps16211\20261218T212829Z\sqlite\var\lib\docker\volumes\shop_shop-data\_data\shop.db` (na VPS: `/home/krzys/shop-backups/` nie jest przechowywany — odtwórz z lokalnej kopii) | `a773b8250f80b289111d202515efa0d70f0403abc922c52d8e961b689d4a1aa1` |
| Baza deweloperska sprzed podmiany (kopia wdrożonej błędnie wersji po sprzątnięciu testów) | `/home/krzys/shop-backups/shop-dev-db-imported-20261231/shop.db` | `7689730a9c176ac29d78bf5aa4dce91e1407db28e2d55b7608b6354f3c4ee965` |
| Lokalna kopia deweloperska sprzed testów | `D:\Dane\Kopie VPS\Shop-8B\20261231-local-db\shop.db` | `44b60f549668dc984297fdcff802927123b277ce8e5c66c885ae912c85e6ea2d` |

Przywrócenie snapshotu na wolumen:

```bash
cd /opt/shop
sudo docker compose stop shop-api
# skopiuj wybrany shop.db na VPS np. do /var/lib/shop-restore/shop.db (katalog czytelny dla UID 1654)
sudo docker run --rm -v shop_shop-data:/app/data -v /var/lib/shop-restore:/restore:ro --entrypoint sh shop-shop-api:latest \
  -c 'cp /restore/shop.db /app/data/shop.db && chown 1654:1654 /app/data/shop.db && chmod 640 /app/data/shop.db'
sudo docker compose start shop-api
sudo python3 -c "import sqlite3; c=sqlite3.connect('file:/var/lib/docker/volumes/shop_shop-data/_data/shop.db?mode=ro',uri=True); print(c.execute('PRAGMA integrity_check').fetchone()[0], c.execute('SELECT COUNT(*) FROM Products').fetchone()[0])"
```

Po przywróceniu snapshotu API ponownie utworzy puste tabele `Users`/`AuthTokens`; konto `admin` z obecnej bazy zniknie (nie było go w snapshocie).

### 8.5. Opcjonalne czyszczenie obrazów i katalogu

Po zakończeniu okresu obserwacji:

```bash
sudo docker image rm shop-shop-web:latest shop-shop-api:latest
sudo rm -rf /opt/shop                 # zawiera tylko klon repo i pliki compose; nie zawiera bazy
```

Wolumen `shop_shop-data` (`sudo docker volume rm shop_shop-data`) usuwaj **tylko** po wykonaniu i zweryfikowaniu kopii bazy — to jedyne miejsce z danymi produkcyjnymi.

### 8.6. Weryfikacja po wycofaniu

- `sudo docker ps -a` — brak kontenerów `shop-*`;
- `sudo ss -tlnp` — brak nasłuchu na `127.0.0.1:5107`;
- `https://smart-myslowice.pl/health` → 200;
- po zmianie DNS: `https://shop.kzelman.pl` nie wskazuje już na MatHost.

---

## 9. Ryzyka i uwagi

1. **Konto `admin`:** hasło jest tylko w pliku `C:\Users\krzys\shop-mathost-admin.txt` — przenieś je do menedżera haseł i usuń plik. Nie ma mechanizmu zmiany hasła w API; w razie potrzeby można utworzyć nowe konto przez `--create-admin` (na pustej tabeli `Users` lub po usunięciu konta).
2. **Snapshot 18.12.2026** ma 0 zamówień i nie zawiera kont użytkowników; ewentualne zmiany po 18.12 na niedostępnym awHoście nie zostały przeniesione.
3. **Certyfikat** odnawia się przez HTTP-01 (webroot `/var/www/letsencrypt`) — nie usuwaj tego katalogu ani lokalizacji ACME w vhostcie; `certbot.timer` działa.
4. **Brak healthchecków w Compose** — w pierwszych sekundach po starcie API możliwy chwilowy 502; Nginx kontenera odświeża adres API przez `resolve`.
5. **Build cache Dockera** zajął ~2 GB dysku (17% z 48 GB); można go bezpiecznie czyścić poza godzinami szczytu (`docker builder prune`).
6. **Skanery internetowe** trafiają w SPA i otrzymują 200 na nieistniejące ścieżki (to normalne zachowanie `try_files ... /index.html`); brakujące pliki z rozszerzeniami statycznymi zwracają 404.
7. **Etap 9** nie został rozpoczęty. Brak commitów i push w tym etapie.
