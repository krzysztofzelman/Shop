# Etap 8A migracji Shop na Angular — audyt MatHost i przygotowanie do bezpiecznego wdrożenia

**Data:** 2026-12-31
**Gałąź:** `feature/angular-frontend`, commit `daf77d2`
**Domena:** `https://shop.kzelman.pl`
**Zakres:** wyłącznie odczyt i przygotowanie. Nie wdrożono Angulara, nie zmieniano DNS ani Cloudflare, nie zmieniano konfiguracji Nginx, nie modyfikowano żadnej bazy, nie usuwano kontenerów/obrazów/wolumenów, nie ruszano Smart Mysłowice, nie wykonywano commitów ani push.

---

## 1. Podsumowanie

- **Shop nie jest obecny na MatHost** — to będzie pierwsze wdrożenie Shopa na nowym VPS. Na MatHost nie ma żadnych plików Shopa (`/opt/shop`, `/var/lib/shop`, `/etc/shop`, `shop.db`), kontenerów, obrazów, wolumenów, sieci Compose, jednostek systemd ani wpisu Nginx.
- Stary VPS **awHost `31.3.218.196` jest nieosiągalny** (ICMP, TCP 22/2022/80/443/9090, zewnętrzny fetch `https://shop.kzelman.pl` — wszystko timeout; `tracert` kończy się `Destination host unreachable` z 185.40.196.182). DNS `shop.kzelman.pl` i `api.kzelman.pl` nadal wskazuje na ten adres (TTL 300), więc produkcja Shopa jest w tej chwili niedostępna.
- MatHost (`89.144.32.157`) działa poprawnie i hostuje wyłącznie **Smart Mysłowice** (systemd + Nginx, port `127.0.0.1:5274`); `https://smart-myslowice.pl` → 200, `/health` → 200 `Healthy`.
- **Brak kolizji portów i podsieci:** porty `5107` i `5143` są wolne; Docker ma tylko domyślne sieci (`bridge` `172.17.0.0/16`, `host`, `none`), podsieć `172.30.0.0/24` z `docker-compose.yml` jest wolna; UFW wpuszcza tylko 22/80/443.
- **Świeżej kopii produkcyjnej bazy nie da się teraz wykonać** (awHost offline). Dostępna jest lokalna kopia ze snapshotu starego VPS z **2026-12-18 21:28 UTC** — sumy 10/10 OK, `PRAGMA integrity_check = ok` dla obu plików `shop.db`.
- **Nie otagowano obrazu Blazora z produkcji** — żaden produkcyjny obraz Shopa nie działa na MatHost, a stary VPS jest nieosiągalny. Dostępne są jednak obrazy Blazora do rollbacku w lokalnym archiwum snapshotu (`shop-shop-web:latest`, `shop-shop-api:latest`) i lokalnie w Docker Desktop.
- Raport zawiera procedurę migracji danych wobec niedostępnego awHost, plan 8B (nie wykonany) i procedurę rollbacku. Zatrzymuję się przed 8B.

---

## 2. Stan serwerów

### 2.1. MatHost `89.144.32.157` (`vps-56995`) — aktywny

Dostęp: SSH jako `krzys` kluczem `~/.ssh/mathost_vps` (w trakcie audytu klucz działa; wcześniejszy `root@` był odrzucany — poprawny użytkownik to `krzys`).

| Zasób | Stan |
|---|---|
| System | Ubuntu 26.04.1 LTS, kernel `7.0.0-56-generic` |
| CPU | 2 vCPU, Intel Xeon Platinum 8260 @ 2.40 GHz |
| RAM | 7936 MB (zajęte 625 MB, dostępne 7311 MB) |
| Swap | 2047 MB (0 użyte) |
| Dysk | 48 GB, użyte 5,7 GB, wolne 42 GB (12%) |
| Czas pracy | 7 h 12 min |
| Strefa czasu | `Etc/UTC` (uwaga: `timedatectl` zgłasza `System clock synchronized: no`) |
| Usługi | nginx, docker, containerd, smart-myslowice, cron, certbot.timer |
| git | 2.53.0 |
| Docker | 29.10.2, Compose v5.8.1, daemon aktywny |
| Obrazy Docker | tylko `hello-world:latest` (8c1bdbe92e92) |
| Kontenery | brak (0) |
| Sieci Docker | `bridge`, `host`, `none` (brak sieci użytkownika) |
| Wolumeny Docker | brak |
| `docker0` | `172.17.0.1/16` |
| `/etc/docker/daemon.json` | `log-driver: local`, `max-size: 10m`, `max-file: 3`, domyślne bindowanie bridge `127.0.0.1` |
| UFW | aktywny, domyślnie deny incoming / allow outgoing / deny routed; ALLOW 22, 80, 443 (v4+v6) |
| Nasłuchujące porty | `22`, `80`, `443` (nginx), `127.0.0.1:5274` (Smart API), `127.0.0.1:9090` (Cockpit), `127.0.0.53/54` (systemd-resolved) |
| Restic | nie znaleziono binarki `restic`, `/etc/restic` ani jednostki systemd (brak potwierdzenia wcześniejszych założeń o Restic na MatHost) |

**Shop na MatHost: brak.** Sprawdzono: `docker ps -a`, `docker images`, `docker network ls`, `docker volume ls` (puste / tylko hello-world), brak `/opt/shop`, `/var/lib/shop`, `/etc/shop`, brak `shop.db`, `shop-api*`, `shop.kzelman.pl*` w `find / -xdev`, brak jednostek `shop*` w systemd, brak wpisu Nginx i certyfikatu dla `shop.kzelman.pl`.

### 2.2. Stary VPS awHost `31.3.218.196` (`vps16211`, port SSH 2022) — nieosiągalny

Weryfikacja 2026-12-31 21:50–22:10 UTC:
- `ping` — brak odpowiedzi; TCP `22`, `2022`, `80`, `443`, `9090` — timeout; `tracert` → ostatni przeskok `185.40.196.182 reports: Destination host unreachable`;
- `https://shop.kzelman.pl` i `https://api.kzelman.pl` — timeout również z zewnętrznego `web_fetch` (nie jest to blokada lokalnej sieci);
- DNS na 1.1.1.1 i 8.8.8.8: `shop.kzelman.pl` → `31.3.218.196`, `api.kzelman.pl` → `31.3.218.196` (rekord A, TTL 300; strefa `kzelman.pl` w Cloudflare: `adrian.ns.cloudflare.com`, `mcgrory.ns.cloudflare.com`).

Nie ustalono przyczyny (awaria, wyłączenie, wygaszenie serwera) — wymaga sprawdzenia w panelu awHost. Dostęp (klucz `vps_magazyn`, root, port 2022) pozostaje niezweryfikowany.

**Stan awHost wg lokalnego snapshotu z 2026-12-18 21:28 UTC** (ostatni znany, niepotwierdzony na żywo):
- kontenery `shop-shop-api-1` (`shop-shop-api`, running, `127.0.0.1:5143`, wolumen `shop_shop-data` → `/app/data`, restart `unless-stopped`) i `shop-shop-web-1` (`shop-shop-web`, running, `127.0.0.1:5107`, restart `unless-stopped`);
- w projektach: `shop-shop-web:latest` (Blazor) i `shop-shop-api:latest`;
- na awHoście istniały `/root/shop` (repozytorium + `.env`), skrypt `/root/backup-shop.py` (backup SQLite do `/backups/shop/shop-RRRR-MM-DD.db`, rotacja 7) i hostowy Nginx `shop.kzelman.pl` → `127.0.0.1:5107`.

---

## 3. Nginx i domena na MatHost

Nginx 1.28.3 (Ubuntu). `sites-enabled`: `default` i `smart-myslowice`; `sites-available`: `default`, `smart-myslowice` oraz kopie `smart-myslowice.bak`, `.new`, `.save`, `default.backup-20261220`.

- `default`: `listen 80 default_server`, `server_name _`, `return 444`.
- `smart-myslowice`: `smart-myslowice.pl` + `www`; 80 → 301 na HTTPS; 443 z certem `/etc/letsencrypt/live/smart-myslowice.pl/`; root `/var/www/smart-myslowice`; SPA fallback; `/assets/` `expires 1y`; `/api/` → `127.0.0.1:5274` z `limit_req` 60r/m burst 30; `/health` → 5274; nagłówki bezpieczeństwa i CSP.
- **Brak** bloku `server` i certyfikatu dla `shop.kzelman.pl` (żądanie HTTPS z SNI `shop.kzelman.pl` trafia na domyślny vhost i cert Smart Mysłowice — `SEC_E_WRONG_PRINCIPAL`).
- Certbot: jedyny cert `smart-myslowice.pl` (renewal z `authenticator = dns-cloudflare`, credentials `/etc/letsencrypt/cloudflare.ini`, strefa propagacji 60 s); `certbot.timer` włączony. Domena `smart-myslowice.pl` działa.
- Smart Mysłowice (systemd `smart-myslowice.service`, użytkownik `smartmyslowice`, env-file `/etc/smart-myslowice/backend.env`, `ASPNETCORE_URLS=http://127.0.0.1:5274`, `AllowedHosts=localhost;127.0.0.1;smart-myslowice.pl;www.smart-myslowice.pl`): aktywny, `/health` → 200.

**Sumy kontrolne obecnych plików MatHost (stan 2026-12-31, bez modyfikacji):**

| Plik | SHA-256 |
|---|---|
| `/etc/nginx/sites-available/smart-myslowice` | `fbacf7185eb51c236b284173b75f635d494ba32909430e5cd06689abf0adfdbd` |
| `/etc/nginx/sites-available/default` | `b0465df5605806bac695d2996885316f7e71404aa9aa76829b68983e0812adf1` |
| `/etc/nginx/nginx.conf` | `c66fbe205bf46b5d125502e35605938ed37feef6e2b24325b1c088665caaf477` |
| `/etc/nginx/conf.d/gzip-settings.conf` | `2d334920aae1a6fc09b94a4ff87c27ab5f40314a42dfc6bd78c162e962f9a18c` |
| `/etc/docker/daemon.json` | `1cc1846acf4a66596501427a1553fba574ea55f4bca2264a52a1f21658e7510f` |
| `/etc/systemd/system/smart-myslowice.service` | `be394a5f8ba0071efca543ed87f3f0ba7b30d41a91f4587a64cd261bd4c064e6` |

**Brak kolizji portów i podsieci (sprawdzone):**
- wolne porty pod `docker-compose.yml` ze stage 7: `127.0.0.1:5107` (Web) i wewnętrzny `8080` API (API nie publikuje portu);
- sieć `shop-net` `172.30.0.0/24` (gateway `172.30.0.1`) nie koliduje z `docker0` `172.17.0.0/16`, brakiem sieci użytkownika Dockera ani z siecią hosta `89.144.32.0/24`;
- UFW: brak reguł dla 5107/5143 (nie są potrzebne — ruch tylko z hostowego Nginx i sieci Compose);
- `127.0.0.1:9090` Cockpit pozostaje tylko na loopbacku.

**Sumy kontrolne lokalnych plików wdrożeniowych (repo, bez zmian):**

| Plik | SHA-256 |
|---|---|
| `docker-compose.yml` | `66464f4a25f896ab81e3747845a717130eebe995dba60ba741de7245a893b150` |
| `docker-compose.angular-test.yml` | `9b22febb71560b80ba4846208a61f2f0de1ec97a5d7d4cc4aadeb222586cc3ba` |
| `src/Shop.Web.Angular/nginx/default.conf` | `20ce75f13fa7a60d1d53e06a8535914dfa093e7f4396aa0ac3e1417d358c8311` |
| `src/Shop.Web.Angular/nginx/shop-security-headers.conf` | `a9c5c220af8cb12a4080c8b78bdd9a103082856753b695e0a60c1d48fc8e2131` |
| `src/Shop.Web.Angular/Dockerfile` | `e8203ef27f272c4b0b023fedec879636557a48dc8c8d5925cd546ce9110dd3e9` |
| `deploy/nginx/shop.kzelman.pl.conf` | `a4f29c6daa5f32536ad2be7ad2d0202a12f7f2e87f2274faf28ca3b4a179167b` |

---

## 4. Kopie zapasowe bazy Shop — weryfikacja

### 4.1. Świeża kopia produkcyjna — niemożliwa w tym momencie

Jedyna produkcyjna baza Shopa leży w wolumenie `shop_shop-data` na awHoście (`31.3.218.196`), który jest nieosiągalny. Nie wykonano żadnej kopii z produkcji (nie ma dostępu) i nie modyfikowano żadnej bazy.

### 4.2. Dostępny snapshot z 2026-12-18 21:28 UTC — zweryfikowany

Lokalizacja: `D:\Dane\Kopie VPS\vps16211\20261218T212829Z\`
- `SHA256SUMS` — ponownie sprawdzone: **10/10 OK** (w tym `config-and-app-data.tar.gz`, `shop-images.tar.gz`, `shop-containers.json`, oba pliki `shop.db`);
- `shop-images.tar.gz` (119 490 668 B) — zawiera obrazy `shop-shop-web:latest` i `shop-shop-api:latest` (manifest potwierdzony; to produkcyjny Blazor z 18.12) — materiał do obrazu rollbacku;
- integralność baz sprawdzona `PRAGMA integrity_check` (Node `node:sqlite`, tylko odczyt):

| Plik w snapshotcie | SHA-256 | `integrity_check` | Tabele i liczby wierszy |
|---|---|---|---|
| `sqlite/var/lib/docker/volumes/shop_shop-data/_data/shop.db` (baza produkcyjnego wolumenu) | `a773b8250f80b289111d202515efa0d70f0403abc922c52d8e961b689d4a1aa1` | **ok** | `Products` 10, `Orders` 0, `OrderItems` 0 (brak tabel użytkowników/tokenów — starszy schemat) |
| `sqlite/root/shop/database/shop.db` (kopia z katalogu repo na serwerze) | `7552992450f61d5d35e9ddaaf606deb1926aa7acada86c273d0133057d075d9c` | **ok** | `Products` 2, `Orders` 1, `OrderItems` 9 |
| `D:\Dane\Projekty\Shop\database\shop.db` (lokalna baza deweloperska, NIE produkcyjna) | `44b60f549668dc984297fdcff802927123b277ce8e5c66c885ae912c85e6ea2d` | **ok** | `AuthTokens` 1, `OrderItems` 9, `Orders` 1, `Products` 7, `Tokens` 4, `Users` 4 |

Uwagi:
- produkcyjny wolumen z 18.12 ma **0 zamówień** i **10 produktów** oraz starszy schemat (brak `Users`/`Tokens`/`AuthTokens`); obecny kod API utworzy brakujące tabele przy starcie (`CREATE TABLE IF NOT EXISTS`) i wymaga utworzenia konta przez `--create-admin`;
- lokalnej bazy `database/shop.db` **nie wolno** traktować jako produkcyjnej (to baza deweloperska z hasłami/testowymi tokenami).

### 4.3. Bezpieczna procedura pozyskania i przeniesienia danych (gdy awHost wróci lub przez panel)

1. **Sprawdzić panel awHost** (status serwera, ewentualny snapshot/VNC/rescue, data wygaszenia). Jeśli serwer wróci:
   - zalogować się SSH tylko do odczytu, potwierdzić `docker ps`, że działa `shop-shop-api-1` z wolumenem `shop_shop-data`;
   - zatrzymać chwilowo zapisy: `docker stop shop-shop-api-1` (lub cały stos; najlepiej zrobić to w oknie serwisowym) — dopiero potem kopia;
   - spójna kopia przez SQLite Online Backup API (na awHoście jest `python3` z `sqlite3`, brak CLI `sqlite3`), np. skryptem `/root/backup-shop.py` lub jednorazowym: `python3 -c "import sqlite3; s=sqlite3.connect('file:/var/lib/docker/volumes/shop_shop-data/_data/shop.db?mode=ro', uri=True); d=sqlite3.connect('/root/shop-przed-migracja/shop.db'); s.backup(d)"`;
   - `sha256sum` + `PRAGMA integrity_check` na kopii;
   - skopiować `scp` na MatHost do katalogu staging poza repo (np. `/home/krzys/shop-staging/shop.db`), `chmod 600`, ponownie `sha256sum` i `integrity_check`;
   - nie nadpisywać oryginału na awHoście; zostawić kopię do okresu obserwacji.
2. **Jeśli awHost nie wróci** — użyć zweryfikowanego snapshotu z 2026-12-18 (`shop_shop-data/_data/shop.db`, powyżej) lub poprosić awHost o snapshot/dysk. Świadoma strata: zapisy po 18.12.2026 (wg snapshotu zamówień było 0; ewentualne zmiany produktów po 18.12 przepadają). Przed użyciem potwierdzić z użytkownikiem.
3. **Wgrywanie do Dockera (8B):** wolumen Compose nazywa się `shop_shop-data` (`name: shop` + `shop-data`); plik wstawić przed pierwszym startem API: `docker volume create shop_shop-data` i skopiować przez jednorazowy kontener (`docker run --rm -v shop_shop-data:/app/data -v /home/krzys/shop-staging:/staging:ro alpine sh -c 'cp /staging/shop.db /app/data/shop.db && chown 1654:1654 /app/data/shop.db && chmod 640 /app/data/shop.db'`), potem sprawdzić właściciela (API działa jako UID 1654) i integralność.
4. Nie commitować bazy; trzymać poza repozytorium, uprawnienia `600`/`640`, właściciel zgodny z procesem API.

---

## 5. Zabezpieczenie konfiguracji (stan obecny)

- Na MatHost **nie ma** konfiguracji Shopa do zabezpieczenia (brak Compose i wpisu Nginx). Zmierzono jedynie sumy kontrolne istniejących plików Nginx/Docker/Smart (sekcja 3) — nic nie zmieniano.
- Lokalne pliki wdrożeniowe Shopa są w Git na commicie `daf77d2` (sumy w sekcji 3) — to wystarczające źródło do odtworzenia; brak lokalnych kopii konfiguracji awHost (poza snapshotem z 18.12, w którym jest `config-and-app-data.tar.gz` z `/root/shop` i `/etc/nginx`).
- W 8B **przed** dodaniem czegokolwiek na MatHost należy wykonać kopię: `sudo cp -a /etc/nginx /home/krzys/shop-backups/nginx-<timestamp>` i zapisać `sha256sum` plików `sites-available/*`, `nginx.conf`, `daemon.json`; nie modyfikować istniejącego pliku `smart-myslowice` — dodać wyłącznie osobny plik `shop.kzelman.pl` i osobny cert.

---

## 6. Obraz Blazora do rollbacku

- **Nie otagowano na produkcji** — brak działającego obrazu Blazora na MatHost, a awHost jest nieosiągalny. Lokalne otagowanie nie zastępuje obrazu produkcyjnego, więc go nie wykonano (nie zmieniano lokalnego Dockera).
- Dostępne materiały rollbackowe:
  - `shop-images.tar.gz` ze snapshotu 18.12 zawiera `shop-shop-web:latest` (Blazor) i `shop-shop-api:latest` — po `docker load` na MatHoście nadać natychmiast tagi `shop-shop-web:blazor-rollback` i `shop-shop-api:blazor-rollback` (przed zbudowaniem obrazów Angulara, które nadpiszą `:latest`);
  - lokalnie w Docker Desktop: `shop-shop-web:latest` (`b52a27ca7810`, 2026-10-11, Blazor, 357 MB), `shop-shop-api:latest` (`cb9c2d2d32b0`, 393 MB), `shop-test-shop-web:latest` (`2509fcb2beda`, 359 MB, build z 31.12) oraz obrazy testowe Angulara `shop-angular-test-shop-web` (84,3 MB) i `shop-angular-test-shop-api` (395 MB). Występują też zatrzymane od 2 tygodni kontenery testowe `shop-shop-web-1`/`shop-shop-api-1` (porty `0.0.0.0:5107/5143`) — nie są produkcją.

---

## 7. Plan wdrożenia — etap 8B (nie wykonany)

Warunki wstępne: zgoda użytkownika, dostęp sudo na MatHost (do Dockera i Nginx/certbota) oraz decyzja o źródle danych (świeża kopia z awHost albo snapshot 18.12) i potwierdzenie, że wdrażamy wariant **Docker Compose z Angulara** (stage 7: `docker-compose.yml` + `src/Shop.Web.Angular/Dockerfile`), a nie szablony systemd z `SHOP_DEPLOYMENT_CHANGES.md`.

1. **Backup konfiguracji MatHost** (jak w sekcji 5) — katalog `/home/krzys/shop-backups/<timestamp>/`, suma kontrolna; bez zmian w plikach Smart Mysłowice.
2. **Pobranie kodu:** sklonować repo (branch `feature/angular-frontend`, commit z etapu 7/8) do katalogu np. `/opt/shop` (lub `~/shop` z budową; wymaga sudo dla `/opt`) — bez bazy w repo; `.env` nie jest już potrzebny (usunięty `SecretKey`).
3. **Obrazy rollbacku:** `docker load -i shop-images.tar.gz` → natychmiast `docker tag shop-shop-web:latest shop-shop-web:blazor-rollback` i `docker tag shop-shop-api:latest shop-shop-api:blazor-rollback`; sprawdzić `docker images`.
4. **Build:** `docker compose build shop-web shop-api` (Etap builda Angulara używa `node:22-alpine`, `npm ci`, `ng build --configuration production`; runtime `nginxinc/nginx-unprivileged:1.29-alpine`; w runtime brak Node/npm, UID 101). Build API pozostaje na `src/Shop.Api/Dockerfile`.
5. **Dane:** przygotować wolumen `shop_shop-data` z zweryfikowanej kopii (sekcja 4.3); sprawdzić `PRAGMA integrity_check`, liczbę produktów i właściciela UID 1654. Na MatHost są wolne porty 5107 i podsieć `172.30.0.0/24`.
6. **Start stosu:** `docker compose up -d` → kontenery `shop-shop-api-1` (bez publikowanego portu, sieć `shop-net`) i `shop-shop-web-1` (`127.0.0.1:5107:8080`); `docker compose ps` i logi bez błędów. Konto administratora: `docker compose run --rm shop-api --create-admin --login admin` (hasło interaktywnie, bez zapisu w repo/raporcie).
7. **Nginx + cert:** dodać wyłącznie `/etc/nginx/sites-available/shop.kzelman.pl` z `deploy/nginx/shop.kzelman.pl.conf` (proxy `127.0.0.1:5107`, `Host`, `X-Forwarded-For/Proto`, WebSocket), symlink w `sites-enabled`, `nginx -t && systemctl reload nginx`; cert dla `shop.kzelman.pl` przez istniejący mechanizm `certbot --dns-cloudflare` (credentials już są na MatHoście) albo DNS-01; bez dotykania pliku `smart-myslowice`. Uwaga: `deploy/nginx/shop.kzelman.pl.conf` to wariant z etapu bez Dockera i ma WebSocket pod Blazora — dla Angulara jest nieszkodliwy, można zostawić lub uprościć w osobnym kroku.
8. **Testy przed DNS:** `curl --resolve shop.kzelman.pl:443:89.144.32.157 https://shop.kzelman.pl/` (200, nagłówki bezpieczeństwa, HSTS), `/login`, `/products`, `/orders/...`, zasoby hashowane, brakujące `.js` → 404, `/api/` przez proxy, logowanie (sesja `HttpOnly/Secure/SameSite=Strict`), CSRF, produkty, zamówienie, wylogowanie; test Smart Mysłowice (`https://smart-myslowice.pl`, `/health`, port 5274) bez zmian.
9. **DNS (ręcznie w Cloudflare przez użytkownika; asystent nie ma dostępu):** zmienić rekord A `shop.kzelman.pl` z `31.3.218.196` na `89.144.32.157` (TTL 300 już ustawiony), tryb SSL/TLS **Full (strict)**, WebSockets włączone. Ewentualnie `api.kzelman.pl` wyłączyć/przekierować (Shop nie wystawia publicznego API).
10. **Obserwacja:** logi Nginx, API, kontenerów; zostawić na MatHoście obrazy `*:blazor-rollback`, kopię bazy sprzed cutoveru i katalog `shop-backups`; na awHoście (gdy wróci) nie usuwać wolumenu do zakończenia obserwacji.

---

## 8. Procedura rollbacku

**A. Rollback samego frontendu (najszybszy, dane zachowane):**
1. Na MatHoście: `docker compose stop shop-web`, podmienić obraz/tag na `shop-shop-web:blazor-rollback` (i w razie potrzeby `shop-shop-api:blazor-rollback`), `docker compose up -d shop-web` (lub tymczasowy compose wskazujący tagi rollbacku). Nie używać `down -v`.
2. Sprawdzić `https://shop.kzelman.pl` (logowanie, produkty, zamówienia). Nowe tabele (`AuthTokens`, `Users`) nie przeszkadzają starszemu Blazorowi; dane w `Products/Orders/OrderItems` zostają.
3. Jeśli problem jest w hostowym Nginx/cert: przywrócić kopię z `shop-backups` (`nginx -t && systemctl reload nginx`) i usunąć symlink/wpis `shop.kzelman.pl` tylko jeśli był dodany.

**B. Rollback pełny (gdy zawiodą też zapisy/dane):**
1. Zatrzymać stos Shopa na MatHoście; przywrócić bazę sprzed cutoveru z kopii (traci się zapisy po cutoverze) lub, jeśli awHost wrócił, włączyć z powrotem serwis na awHoście i tam skierować DNS.
2. Nie usuwać wolumenów ani obrazów do końca obserwacji.

**C. Awaryjnie, gdy awHost pozostaje niedostępny:** rollback działa w całości na MatHoście — para obrazów `blazor-rollback` + kopie bazy; DNS nie wymaga zmiany.

---

## 9. Ryzyka, luki audytu i warunki wejścia w 8B

1. **Produkcja Shopa jest teraz niedostępna** (awHost offline, DNS wskazuje na martwy IP). To problem niezależny od Angulara — wymaga sprawdzenia panelu awHost; nie zmieniano DNS.
2. **Brak świeżej kopii produkcyjnej bazy** — jedyne zweryfikowane dane to snapshot z 18.12 (10 produktów, 0 zamówień) i kopia lokalna z katalogu repo na awHoście (2 produkty, 1 zamówienie); wybór źródła i akceptacja ewentualnej straty zapisów po 18.12 to decyzja użytkownika.
3. **Schemat bazy ze snapshotu** nie ma tabel `Users`/`Tokens`/`AuthTokens` — nowe API utworzy je przy starcie; konto trzeba utworzyć przez `--create-admin` (stare konta z `shop.db` deweloperskiej nie są produkcyjne).
4. **Dwa warianty wdrożenia w repo:** `deploy/systemd/*` (bez Dockera, z audytu z 17:47) i `docker-compose.yml` z Angulara (stage 7). Do 8B wybrać jeden; rekomendowany jest Docker Compose zgodny ze stage 7 (spójny z obrazem Angulara i `.env` już nieużywany).
5. **Brak sudo w trakcie audytu** (hasło z pliku `server dane.txt` odrzucone przez `sudo`, 3 próby): `docker info`, `docker network inspect`, `/root`, `nginx -t` nie zostały odczytane bezpośrednio; stan Dockera, obrazów, sieci, wolumenów i UFW pochodzi z wyniku wklejonego przez użytkownika, a podsieć `docker0` z `ip addr` (bez sudo). Przed 8B warto mieć działające sudo (albo NOPASSWD dla komend wdrożeniowych).
6. **Czas niezsynchronizowany** (`System clock synchronized: no`) — przed wdrożeniem i wystawieniem certyfikatu warto sprawdzić NTP (`chrony`), choć nie blokuje to audytu.
7. **Restic** nie został potwierdzony na MatHoście (brak binarki i `/etc/restic`), mimo wcześniejszych założeń — jeśli backupy mają tam być, trzeba to odtworzyć osobno.
8. **`/root` i część zawartości `/etc`** nie były czytane bez sudo; nie wyklucza to dodatkowych plików Shopa w katalogach roota, ale `find / -xdev` i brak kontenerów/systemd/Nginx potwierdzają, że Shop nie jest uruchomiony ani wdrożony.

**Zatrzymuję się przed etapem 8B** — czekam na zgodę na wdrożenie, decyzję o źródle bazy (awHost po wskrzeszeniu vs snapshot 18.12) i dostęp do sudo na MatHost.
