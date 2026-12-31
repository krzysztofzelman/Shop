# Audyt projektu Shop przed migracją na VPS MatHost

**Data audytu:** 2026-12-31
**Zakres:** lokalne repozytorium `D:\Dane\Projekty\Nauka C#\Shop` (branch `master`, HEAD `c69b332`)
**Metoda:** analiza statyczna plików, odczyt lokalnego stanu Git i metadanych pliku bazy. Bez builda, bez uruchamiania aplikacji, bez migracji, bez połączeń z VPS i bez połączeń sieciowych. Wartości kluczy, haseł i tokenów nie są ujawniane w tym raporcie.

**Cel migracji:** przeniesienie aplikacji Shop ze starego VPS awHost na nowy VPS MatHost:

- Ubuntu 26.04 LTS, 2 vCPU, 8 GB RAM, 50 GB NVMe
- ASP.NET Core Runtime 10, Nginx, Docker, Certbot, UFW, Cloudflare
- domena docelowa: `shop.kzelman.pl`
- na VPS działa już Smart Mysłowice — nowa aplikacja nie może kolidować z jego konfiguracją, portami ani usługami

---

## 1. Architektura i technologie

Rozwiązanie `Shop.slnx` zawiera trzy projekty:

| Projekt | Ścieżka | Rola | Technologia |
|---|---|---|---|
| `Shop.Api` | `src/Shop.Api/Shop.Api.csproj` | REST API (produkty, zamówienia, pozycje, użytkownicy) | ASP.NET Core Web API, `net10.0`, `Microsoft.Data.Sqlite` (surowe SQL, bez ORM) |
| `Shop.Web` | `src/Shop.Web/Shop.Web.csproj` | Frontend | Blazor Web App, `InteractiveServer` (SignalR/WebSocket), `net10.0` |
| `Shop.Shared` | `src/Shop.Shared/Shop.Shared.csproj` | Wspólne modele | `Product`, `Order`, `OrderItem`, `User`; biblioteka klas `net10.0` |

**Przepływ:**

- przeglądarka ↔ `Shop.Web` (Blazor Server, interaktywność przez WebSocket `/_blazor`)
- `Shop.Web` ↔ `Shop.Api` przez `HttpClient` (serwer do serwera, wewnętrzna sieć Docker lub loopback)
- `Shop.Api` ↔ SQLite przez `Microsoft.Data.Sqlite` (surowe SQL w kontrolerach)

**Warstwy kodu:**

- `src/Shop.Api/Program.cs` — konfiguracja, middleware bramy `X-Token`, tworzenie tabel `CREATE TABLE IF NOT EXISTS` przy starcie, funkcja `TokenExists`
- `src/Shop.Api/Controllers/ProductController.cs` — GET (paginacja, wyszukiwanie), POST, PUT, DELETE
- `src/Shop.Api/Controllers/OrderController.cs` — GET, POST
- `src/Shop.Api/Controllers/OrderItemController.cs` — GET po `orderId`, POST
- `src/Shop.Api/Controllers/UserController.cs` — rejestracja `POST /api/User`, login `POST /api/User/Login`, `HashPassword`, generowanie tokenu GUID
- `src/Shop.Web/Program.cs` — Blazor Server, rejestracja `AuthState` i `HttpClient` z `TokenHandler`
- `src/Shop.Web/AuthState.cs` — `IsLoggedIn` i `Token` w pamięci obwodu Blazora
- `src/Shop.Web/TokenHandler.cs` — `DelegatingHandler` dodający nagłówek `X-Token`
- `src/Shop.Web/Components/Pages/*.razor` — `Login`, `Products`, `Orders`, `OrderDetails`, `Home`, `Error`, `NotFound`
- `src/Shop.Web/Lang.cs` — tłumaczenia UI
- `src/Shop.Web/wwwroot/lib/bootstrap/` — lokalny Bootstrap 5

**Uwagi architektoniczne:**

- brak warstwy serwisów/repozytoriów — połączenia SQLite i SQL są powielane w każdym kontrolerze
- brak testów automatycznych, brak CI/CD, brak `global.json`, brak `packages.lock.json`
- brak ASP.NET Core Identity, JWT, cookie auth; uwierzytelnianie własne przez `X-Token`

---

## 2. Wersja .NET i zależności NuGet

| Plik | TargetFramework | Pakiety NuGet |
|---|---|---|
| `src/Shop.Api/Shop.Api.csproj` | `net10.0` | `Microsoft.AspNetCore.OpenApi` 10.0.11, `Microsoft.Data.Sqlite` 10.0.11 |
| `src/Shop.Web/Shop.Web.csproj` | `net10.0` | brak pakietów (framework references) |
| `src/Shop.Shared/Shop.Shared.csproj` | `net10.0` | brak pakietów |

- Wszystkie projekty: `Nullable=enable`, `ImplicitUsings=enable`.
- `Microsoft.AspNetCore.OpenApi` jest mapowane tylko w `Development` (`app.MapOpenApi()`), więc w produkcji OpenAPI nie jest wystawione.
- Brak EF Core, brak `Microsoft.AspNetCore.Identity`, brak biblioteki do hashowania haseł (używany `System.Security.Cryptography.SHA256`).
- Brak `global.json` i `packages.lock.json` — build używa tego SDK 10.0, który jest dostępny w środowisku/obrazie.
- Obrazy Dockera i środowisko docelowe używają linii `10.0`; na nowym VPS jest ASP.NET Core Runtime 10. Zalecane sprawdzenie konkretnej wersji patch (`dotnet --list-runtimes`).
- Nie weryfikowałem podatności pakietów NuGet (brak połączeń sieciowych).

---

## 3. Struktura projektów

### `src/Shop.Api/`

```
Shop.Api.csproj
Program.cs
Dockerfile
Shop.Api.http
appsettings.json
appsettings.Development.json
Properties/launchSettings.json
Controllers/
  OrderController.cs
  OrderItemController.cs
  ProductController.cs
  UserController.cs
```

- `appsettings.json` zawiera deweloperski connection string z absolutną ścieżką Windows do lokalnej bazy (`D:\Dane\...\database\shop.db`), `SecretKey` oraz `AllowedHosts: *`.
- `appsettings.Development.json` zawiera tylko sekcję `Logging`.
- `launchSettings.json` definiuje porty deweloperskie `http://localhost:5143` (oraz profil HTTPS).
- `Shop.Api.http` zawiera przykładowe żądanie GET do `http://localhost:5143/api/Product` — bez sekretów.

### `src/Shop.Web/`

```
Shop.Web.csproj
Program.cs
AuthState.cs
TokenHandler.cs
Lang.cs
Dockerfile
appsettings.json
appsettings.Development.json
Properties/launchSettings.json
Components/
  App.razor
  Routes.razor
  _Imports.razor
  Layout/AuthNav.razor, LangSwitch.razor, MainLayout.razor, NavMenu.razor, ReconnectModal.razor
  Pages/Error.razor, Home.razor, Login.razor, NotFound.razor, OrderDetails.razor, Orders.razor, Products.razor
wwwroot/
  app.css, favicon.png, lib/bootstrap/...
```

- `appsettings.json` zawiera `ApiUrl: http://localhost:5143`, `SecretKey` (ta sama wartość co w API) oraz `AllowedHosts: *`.
- `launchSettings.json` definiuje port deweloperski `http://localhost:5107` (oraz profil HTTPS `7008`).
- `Program.cs` ustawia kulturę `pl-PL`, rejestruje `AddRazorComponents().AddInteractiveServerComponents()`, `AuthState` i `HttpClient` z `TokenHandler`, a w produkcji: `UseExceptionHandler("/Error")`, `UseHsts()`, `UseStatusCodePagesWithReExecute`, `UseHttpsRedirection()`, `UseAntiforgery()`.
- Brak `AddCors`, brak `UseForwardedHeaders`.

### `src/Shop.Shared/`

- `Product.cs`, `Order.cs`, `OrderItem.cs`, `User.cs` — proste klasy bez adnotacji walidacyjnych (`User` ma pola `Id`, `Login`, `Password`; `Product` ma `decimal Price`, `int Quantity`).

---

## 4. Baza danych SQLite, Entity Framework Core i migracje

- **EF Core nie jest używane.** Brak pakietów EF, brak `DbContext`, brak katalogu `Migrations`.
- Schemat jest tworzony przy każdym starcie API przez `CREATE TABLE IF NOT EXISTS` w `src/Shop.Api/Program.cs`:
  - `Products (Id INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT, Quantity INTEGER, Price REAL)`
  - `Orders (Id INTEGER PRIMARY KEY AUTOINCREMENT, Date TEXT)`
  - `OrderItems (Id INTEGER PRIMARY KEY AUTOINCREMENT, OrderId INTEGER, ProductId INTEGER, Quantity INTEGER, Price REAL)`
  - `Users (Id INTEGER PRIMARY KEY AUTOINCREMENT, Login TEXT, Password TEXT)`
  - `Tokens (Id INTEGER PRIMARY KEY AUTOINCREMENT, UserId INTEGER, Value TEXT)`
- To nie są migracje: brak wersjonowania schematu, brak dodawania nowych kolumn do istniejących tabel, brak kluczy obcych i indeksów.
- **Konsekwencja wdrożeniowa:** jeśli `ConnectionStrings__ShopDb` wskazuje złą/nieistniejącą ścieżkę, aplikacja po cichu utworzy nową pustą bazę zamiast zgłosić błąd. Po starcie trzeba zweryfikować, że API widzi dane produkcyjne.
- Brak `PRAGMA journal_mode=WAL`, `busy_timeout`, indeksu na `Tokens.Value`; połączenie otwierane na nowo przy każdej operacji — możliwe błędy „database is locked” przy równoległych zapisach.
- `Products.Price` i `OrderItems.Price` przechowywane jako `REAL` (zmiennoprzecinkowe) i konwertowane przez `Convert.ToDecimal` — ryzyko niedokładności kwot.
- `Orders.Date` jako tekst; odczyt przez `Convert.ToDateTime(reader["Date"])` zależny od kultury procesu.
- `Users.Login` bez unikalności — można utworzyć wiele kont o tym samym loginie.
- Brak walidacji: `GetProducts` nie sprawdza `page <= 0`; `LIKE @Search` nie escapuje znaków `%` i `_`.
- **Lokalna baza:** `database/shop.db` (28 672 B, mtime 2026-11-17) jest śledzona w Git i ma lokalną modyfikację (`M database/shop.db`). To baza deweloperska — nie używać jej jako źródła danych produkcyjnych.

---

## 5. Dlaczego `database/shop.db` jest śledzona w Git

- `.gitignore` zawiera tylko:

```
bin/
obj/
.vs/
*.user
body.json
.env
```

Brakuje wpisów dla `database/`, `*.db`, `*.db-wal`, `*.db-shm`.

- Baza została dodana do repozytorium na wczesnym etapie nauki (pierwszy commit z bazą: `c49bc77` — „Dzien 3: CREATE TABLE Products w Program.cs (shop.db powstaje)”) i od tego czasu kolejne commity modyfikowały plik, m.in. `199a608` („dane testowe lokalnej bazy po teście pola ceny”) oraz wcześniejsze commity z dniami 5–24.
- Skutki:
  - lokalne dane deweloperskie są w historii repozytorium;
  - jeśli baza była używana po dodaniu tabel `Users`/`Tokens`, w historii mogą znajdować się hashe haseł (SHA-256) i tokeny;
  - repo ma remote `https://github.com/krzysztofzelman/Shop.git` — widoczności repozytorium nie weryfikowałem (brak połączeń sieciowych); jeśli repo jest publiczne, to realny wyciek danych uwierzytelniających.
- Rekomendacja: `git rm --cached database/shop.db`, dopisanie do `.gitignore` wpisów `database/`, `*.db`, `*.db-wal`, `*.db-shm`; trzymać bazę produkcyjną poza repozytorium; rozważyć (osobna decyzja) usunięcie pliku z historii narzędziem git-filter-repo/BFG i potraktowanie ewentualnych ujawnionych haseł/tokenów jako skompromitowanych.

---

## 6. Dockerfile i docker-compose.yml

### Dockerfile

- `src/Shop.Api/Dockerfile` i `src/Shop.Web/Dockerfile`:
  - etap build: `mcr.microsoft.com/dotnet/sdk:10.0`, `WORKDIR /src`, `COPY . .`, `dotnet publish ... -c Release -o /app`;
  - etap runtime: `mcr.microsoft.com/dotnet/aspnet:10.0`, `WORKDIR /app`, `COPY --from=build /app .`, `EXPOSE 8080`, `ENTRYPOINT ["dotnet", "...dll"]`.
- Kontekst builda to katalog główny repo (`context: .`).
- `.dockerignore` wyklucza `**/bin`, `**/obj`, `.vs`, `.git`, `.env` — poprawnie. Nie wyklucza `database/` (baza lokalna trafia do kontekstu builda, choć nie do finalnego obrazu).
- Braki: brak `USER $APP_UID` (kontenery działają jako root), pływające tagi `10.0` zamiast konkretnej wersji/digestu.

### docker-compose.yml

- Serwisy:
  - `shop-api`: build z `src/Shop.Api/Dockerfile`, env `ConnectionStrings__ShopDb=Data Source=/app/data/shop.db`, `SecretKey=${SecretKey:?...}`, wolumen `shop-data:/app/data`, port `127.0.0.1:5143:8080`.
  - `shop-web`: build z `src/Shop.Web/Dockerfile`, env `ApiUrl=http://shop-api:8080`, `SecretKey=${SecretKey:?...}`, port `127.0.0.1:5107:8080`, `depends_on: [shop-api]`.
- Publikacja portów tylko na `127.0.0.1` — dobra praktyka i ważne zabezpieczenie (Docker publikując port tworzy własne reguły iptables poza UFW; `127.0.0.1` w mapowaniu ogranicza dostęp do hosta).
- Braki:
  - brak `name:` projektu — nazwy wolumenów/sieci zależą od nazwy katalogu (ryzyko kolizji z innym stackiem);
  - brak `restart:` i `healthcheck`;
  - `depends_on` bez warunku gotowości;
  - brak limitów zasobów i polityki rotacji logów;
  - `SecretKey` jest wymagany przez interpolację compose, ale **kod nigdzie go nie czyta** (pozostałość po wcześniejszym etapie bramy `X-Secret`);
  - wolumen nazwany `shop-data` utrudnia backup/migrację w porównaniu z bind mountem (wymaga dostępu przez `docker run`/`docker cp` lub wolumen).
- Lokalnie w katalogu głównym istnieje ignorowany `.env` z jedyną zmienną `SecretKey` (wartość nieujawniana).

---

## 7. Konfiguracja produkcyjna, porty, CORS i uwierzytelnianie

### Konfiguracja

- `src/Shop.Api/appsettings.json`: deweloperski `ConnectionStrings:ShopDb` wskazujący na lokalną ścieżkę Windows, `SecretKey` (wartość nieujawniana), `AllowedHosts: *`.
- `src/Shop.Web/appsettings.json`: `ApiUrl = http://localhost:5143`, `SecretKey` (ta sama wartość co w API), `AllowedHosts: *`.
- `ASPNETCORE_ENVIRONMENT` nie jest ustawiane w `docker-compose.yml` → domyślnie `Production`, więc OpenAPI i strona wyjątku deweloperskiego są wyłączone (dobrze). Zalecane ustawienie jawne.
- Lokalny `SecretKey` ma krótką wartość deweloperską (długość nie jest wartością sekretu; samej wartości nie podaję).

### Porty

- W kontenerach aplikacje słuchają domyślnego portu obrazów ASP.NET Core: `8080` (domyślne `ASPNETCORE_HTTP_PORTS`).
- Na hoście: `127.0.0.1:5143` → API, `127.0.0.1:5107` → Web.
- `launchSettings.json` (5143/5107) dotyczy wyłącznie środowiska deweloperskiego.
- Na nowym VPS działa Smart Mysłowice — **bez połączenia z VPS nie można potwierdzić zajętości portów 5143/5107 ani nazw kontenerów, sieci, wolumenów i plików Nginx**. Przed startem trzeba na miejscu sprawdzić m.in.:
  - `ss -ltnp`
  - `docker ps --format '{{.Names}}\t{{.Ports}}'`
  - `docker network ls`, `docker volume ls`
  - `ls /etc/nginx/sites-enabled/`, `nginx -T | grep -E 'server_name|listen|proxy_pass'`
- Zalecane: oddzielny plik `sites-available/shop.kzelman.pl`, unikalna nazwa projektu Compose, unikalna nazwa wolumenu, wolne porty loopback.

### CORS

- Brak jakiejkolwiek konfiguracji CORS (`AddCors` nie występuje w kodzie).
- Dla obecnej architektury to poprawne: przeglądarka rozmawia tylko z Web (same-origin + WebSocket), a Web wywołuje API po stronie serwera.
- API nie powinno być publicznie wystawiane przez Nginx — ruch ma trafiać wyłącznie na Web. Jeśli API miałoby kiedyś być publiczne, trzeba dodać restrykcyjny CORS dla `https://shop.kzelman.pl`.

### Uwierzytelnianie

- `src/Shop.Api/Program.cs`: middleware sprawdza nagłówek `X-Token` dla wszystkich ścieżek poza prefiksem `/api/User`; `TokenExists` wykonuje `SELECT Id FROM Tokens WHERE Value = @Value`. Prefiks `/api/User` wyłącza bramę dla całego kontrolera (również przyszłych akcji).
- `src/Shop.Api/Controllers/UserController.cs`:
  - `POST /api/User` — rejestracja, wymaga niepustego `Login` i `Password`, brak sprawdzania duplikatów;
  - `POST /api/User/Login` — porównuje `Login` i `Password` z hashem SHA-256 (`HashPassword`), zwraca `Unauthorized` przy braku dopasowania;
  - przy powodzeniu wstawia do `Tokens` nowy `Guid.NewGuid().ToString()` i zwraca go jako tekst (bez daty ważności);
  - tokeny są jawne w bazie, bezterminowe, bez unieważniania i bez indeksu.
- `src/Shop.Web/AuthState.cs`: `Token` i `IsLoggedIn` w pamięci obwodu Blazora (ginie po odświeżeniu strony lub restarcie aplikacji).
- `src/Shop.Web/TokenHandler.cs`: dodaje `X-Token` do każdego żądania API (również pusty, gdy użytkownik niezalogowany).
- `src/Shop.Web/Components/Layout/AuthNav.razor`: wylogowanie czyści tylko pamięć klienta — token w bazie pozostaje ważny bezterminowo.
- Brak ról i uprawnień: każdy ważny token ma pełny dostęp do CRUD produktów i zamówień.
- Strona `Login.razor` nie ma rejestracji; rejestracja istnieje tylko w API (nie jest wystawiona przez UI).

### Blazor Server za Nginx/Cloudflare

- Wymagane wsparcie WebSocket (`proxy_http_version 1.1`, nagłówki `Upgrade`/`Connection`) — bez tego strona się wyrenderuje, ale interaktywność nie zadziała.
- `UseHttpsRedirection()` w `src/Shop.Web/Program.cs` działa bez `UseForwardedHeaders` — za odwrotnym proxy kończącym TLS aplikacja widzi HTTP. Należy skonfigurować forwarded headers i uniknąć pętli przekierowań.
- Cloudflare: tryb SSL/TLS **Full (strict)**, a nie Flexible; w przeciwnym razie możliwe pętle lub niespójne przekierowania.
- Brak konfiguracji HSTS/security headers poza domyślnym `UseHsts` w produkcji; warto ustawić w Nginx.

---

## 8. Wymagane zmienne środowiskowe (nazwy, bez wartości)

| Zmienna | Gdzie | Przeznaczenie |
|---|---|---|
| `ConnectionStrings__ShopDb` | `Shop.Api` | Ścieżka bazy: Docker `Data Source=/app/data/shop.db`; bez Dockera np. `Data Source=/var/lib/shop/shop.db` |
| `ApiUrl` | `Shop.Web` | Adres API: Docker `http://shop-api:8080`; bez Dockera `http://127.0.0.1:<port_api>` |
| `SecretKey` | oba serwisy w compose | Wymagana przez interpolację compose, **nieużywana w kodzie** — kandydat do usunięcia |
| `ASPNETCORE_ENVIRONMENT` | oba | Nie ustawiona w compose → `Production`; zalecane ustawienie jawne |
| `ASPNETCORE_URLS` / `ASPNETCORE_HTTP_PORTS` | oba | Bez Dockera trzeba ustawić porty loopback; w obrazach domyślnie 8080 |

- Lokalny `.env` (ignorowany przez Git) zawiera tylko `SecretKey`.
- Na nowym VPS plik `.env` powinien mieć uprawnienia `600` i nie trafiać do repozytorium.
- Nie są wymagane żadne klucze API usług zewnętrznych — aplikacja nie korzysta z zewnętrznych API.

---

## 9. Potencjalne problemy bezpieczeństwa

1. **SHA-256 bez soli** do haseł (`UserController.HashPassword`) — szybki hash, podatny na atak słownikowy po wycieku bazy; brak polityki haseł.
2. **Tokeny bezterminowe, jawne w bazie, bez unieważniania** — brak endpointu logout/revoke, brak TTL; wyciek tokenu oznacza trwały pełny dostęp.
3. **Otwarta rejestracja** `POST /api/User` — obecnie brak strony rejestracji w Web i API nie powinno być publicznie wystawione, ale odsłonięcie portu API lub dodanie UI rejestracji da każdemu pełne uprawnienia.
4. **Brak rate limitingu logowania** — brute force/credential stuffing przy publicznym `/login`.
5. **`SecretKey` w śledzonych `appsettings.json`** w obu projektach (krótka wartość deweloperska, obecnie nieużywana) — usunąć z repo i nie używać ponownie.
6. **Lokalna baza z danymi w Git** — potencjalne hashe/tokeny w historii (patrz sekcja 5).
7. **`AllowedHosts = *`** — brak restrykcji Host header; ustawić `shop.kzelman.pl` w Web.
8. **Brak forwarded headers** przy `UseHttpsRedirection` — możliwe błędne przekierowania lub logowanie ostrzeżeń; poprawnie skonfigurować za Nginx/Cloudflare.
9. **Brak izolacji uprawnień użytkowników** — wszyscy zalogowani są adminami; brak ról.
10. **SQL** jest parametryzowane (dobre), ale `LIKE @Search` nie escapuje `%`/`_` i nie ma limitu długości pól; `Users.Login` bez unikalności.
11. **Kontenery jako root**, pływające tagi obrazów, brak healthchecków/restartów — hardening przed lub po wdrożeniu.
12. **Brak testów bezpieczeństwa i skanowania pakietów** — nie weryfikowałem podatności NuGet (tryb offline).
13. **Docker omija UFW** — publikowane porty kontenerów tworzą reguły iptables poza UFW. Obecne mapowanie `127.0.0.1:...` jest bezpieczne, ale po zmianach należy to utrzymać i sprawdzić z zewnątrz nieosiągalność portu API (np. `curl --max-time 6` → kod `000`).

---

## 10. Możliwość wdrożenia z Dockerem i bez Dockera

### Wariant A — Docker (rekomendowany, spójny ze starym VPS)

- Katalog `/opt/shop` z repozytorium, `docker-compose.yml`, `.env` (`600`).
- Zalecane: bind mount `./data:/app/data` zamiast wolumenu nazwanego (łatwiejszy backup/migracja) albo jawna nazwa wolumenu.
- Ustawić `name: shop`, wolne porty loopback (inne niż zajęte przez Smart Mysłowice), `restart: unless-stopped`, healthchecki, `USER $APP_UID`, konkretne tagi obrazów.
- Nginx tylko na port Web; API pozostaje wyłącznie na loopback.
- Build na VPS wymaga dostępu do MCR/NuGet (obraz SDK jest duży); alternatywnie zbudować lokalnie i przenieść przez `docker save`/`ssh ... docker load`.
- Pamiętać, że Docker publikuje porty poza UFW — polegać na mapowaniu `127.0.0.1`.

### Wariant B — bez Dockera

- Na nowym VPS jest tylko ASP.NET Core Runtime 10 (nie SDK), więc `dotnet publish -c Release` najlepiej wykonać lokalnie lub w obrazie SDK i skopiować dwa katalogi publish.
- Dwa serwisy systemd: `shop-api.service` i `shop-web.service`, osobne konto systemowe, binaria read-only w `/opt/shop`, baza w `/var/lib/shop/shop.db` (właściciel = konto usługi, `chmod 600`).
- Konfiguracja w `/etc/shop/shop.env` (`600`, root) z:
  - `ConnectionStrings__ShopDb=Data Source=/var/lib/shop/shop.db`
  - `ApiUrl=http://127.0.0.1:<port_api>`
  - `ASPNETCORE_URLS=http://127.0.0.1:<port>` dla każdego serwisu
  - `ASPNETCORE_ENVIRONMENT=Production`
- Ten sam Nginx reverse proxy z WebSocket dla `/_blazor`.
- Plusy: mniej pamięci, brak Dockera w ścieżce; minusy: ręczne aktualizacje i brak izolacji kontenera.

### Szkic Nginx (osobny plik `sites-available/shop.kzelman.pl`)

Nie ruszać konfiguracji Smart Mysłowice. Przykładowa konfiguracja dla HTTP (Certbot `--nginx -d shop.kzelman.pl` dołoży 443):

```nginx
server {
    listen 80;
    server_name shop.kzelman.pl;
    location / {
        proxy_pass http://127.0.0.1:5107;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 100s;
    }
}
```

Po utworzeniu: `nginx -t` i dopiero potem `systemctl reload nginx`. Cloudflare: rekord DNS `shop.kzelman.pl` → nowy VPS, tryb SSL/TLS **Full (strict)**, włączone WebSockets.

---

## 11. Bezpieczny sposób przeniesienia produkcyjnej bazy danych

1. **Zamrozić zapisy:** zatrzymać kontener `shop-api` na starym VPS (najlepiej także `shop-web`), aby plik był spójny. Nie kopiować bazy podczas aktywnych zapisów.
2. **Wykonać świeżą kopię** z produkcyjnego wolumenu (na starym VPS był `python3` z modułem `sqlite3` — użyć `sqlite3.connect(...).backup(...)` lub po zatrzymaniu kontenera skopiować plik z wolumenu). Nie zakładać, że stara kopia lokalna jest aktualna.
3. **Zweryfikować kopię:** `PRAGMA integrity_check` = `ok`, `sha256sum`, rozmiar; zachować kopię źródłową na starym VPS bez zmian.
4. **Przenieść** przez `scp` na nowy VPS do katalogu poza repozytorium, np. `/opt/shop/data/shop.db`.
5. **Ustawić uprawnienia:** `chmod 600` na plik, `750` na katalog, właściciel zgodny z użytkownikiem procesu (root w obecnym obrazie lub UID 1654 po zmianie na non-root).
6. **Uruchomić API** z poprawnym `ConnectionStrings__ShopDb`; sprawdzić, że nie powstał nowy pusty plik w innym miejscu, zalogować się istniejącym kontem, sprawdzić listę produktów/zamówień i liczbę wierszy.
7. **Schemat:** `CREATE TABLE IF NOT EXISTS` utworzy brakujące tabele (np. pustą `Tokens`) — istniejących kolumn nie zmieni. Przed startem porównać schemat produkcyjnej bazy z oczekiwanym; użytkownicy prawdopodobnie będą musieli zalogować się ponownie (stare tokeny mogą zniknąć).
8. **Nie commitować** bazy produkcyjnej do repo; trzymać ją poza katalogiem źródeł.
9. **Zachować kopię sprzed cutoveru** na starym VPS do momentu zakończenia obserwacji i ewentualnego wycofania.

---

## 12. Rekomendowany plan wdrożenia i wycofania zmian

### Plan wdrożenia

1. **Pre-check nowego VPS (tylko odczyt):** sprawdzić porty (`ss -ltnp`), kontenery/wolumeny/sieci Dockera (`docker ps`, `docker volume ls`, `docker network ls`), pliki i wpisy `server_name` w Nginx, wolne miejsce na dysku — potwierdzić brak kolizji ze Smart Mysłowice.
2. **Przygotowanie konfiguracji i zabezpieczeń:**
   - usunąć `SecretKey` z repozytorium (lub świadomie zostawić z nowym sekretem wygenerowanym na VPS);
   - przygotować `.env` na VPS (`600`);
   - ustawić `AllowedHosts` na `shop.kzelman.pl` w Web;
   - dodać obsługę forwarded headers / zweryfikować `UseHttpsRedirection` za proxy;
   - dodać WebSocket w Nginx;
   - zdecydować o zabezpieczeniach uwierzytelniania: minimum rate limit logowania w Nginx, docelowo mocniejsze hashowanie i wygasanie/unieważnianie tokenów.
3. **Build i publikacja:** zbudować obrazy lub opublikować aplikację (zależnie od wariantu), przygotować Nginx dla `shop.kzelman.pl`, wystawić certyfikat Certbotem. Przetestować na nowym VPS przez `curl -H "Host: shop.kzelman.pl"` lub wpis w `/etc/hosts` przed zmianą DNS.
4. **Migracja bazy:** zamrozić zapisy na starym VPS, wykonać i zweryfikować kopię bazy, przenieść bazę na nowy VPS, uruchomić API i Web, sprawdzić logi, logowanie, CRUD i WebSocket.
5. **Przełączenie DNS:** wcześniej obniżyć TTL rekordu `shop.kzelman.pl`, przełączyć rekord na nowy VPS (Cloudflare Full strict), obserwować logi Nginx/.NET, potwierdzić brak wpływu na Smart Mysłowice (strony i usługi Smart działają, porty bez zmian).
6. **Okres obserwacji:** stary VPS pozostawić zatrzymany/niezmieniony (z oryginalnym wolumenem) do potwierdzenia stabilności i zakończenia ewentualnego wycofania.

### Plan wycofania zmian

1. Przy problemie: zatrzymać nowy stack (`docker compose down` lub `systemctl stop shop-api shop-web`) i wyłączyć wyłącznie plik Nginx `shop.kzelman.pl` (bez ruszania konfiguracji Smart Mysłowice).
2. Przywrócić DNS na stary VPS (dlatego TTL powinien być niski przed cutoverem).
3. Na starym VPS uruchomić `shop-api`/`shop-web` z nienaruszonym wolumenem.
4. Jeśli nowy VPS przyjął zapisy po migracji: świadomie przenieść aktualną bazę z powrotem lub odtworzyć ją z kopii sprzed cutoveru (utracone zostaną zapisy po kopii).
5. Nie usuwać starej bazy ani wolumenu do zakończenia okresu obserwacji.

---

## Priorytetyzacja problemów

### Krytyczne przed wdrożeniem

- **Kolizja z Smart Mysłowice:** niezweryfikowane porty 5143/5107, nazwy kontenerów, sieci, wolumenów i plików Nginx — sprawdzić na nowym VPS przed startem; użyć osobnego projektu Compose, osobnego pliku Nginx i wolnych portów loopback.
- **WebSocket dla Blazor Server w Nginx** — bez `Upgrade`/`Connection` i `proxy_http_version 1.1` aplikacja nie będzie interaktywna.
- **HTTPS/Cloudflare:** Cloudflare Full (strict), Certbot, forwarded headers przy `UseHttpsRedirection`, `AllowedHosts` ustawione na `shop.kzelman.pl`; sprawdzić brak pętli przekierowań.
- **Baza produkcyjna:** najpierw przenieść i zweryfikować bazę; pamiętać, że błędna ścieżka powoduje ciche utworzenie pustej bazy przez `CREATE TABLE IF NOT EXISTS`.
- **Auth wystawione na publiczny login:** SHA-256 bez soli, tokeny bezterminowe i bez unieważniania, brak rate limitingu logowania — wymaga co najmniej decyzji i mitygacji (rate limit w Nginx + mocniejsze hashowanie / wygasanie tokenów) przed publicznym udostępnieniem.
- **Sekrety i dane w Git:** `SecretKey` w śledzonych `appsettings.json` oraz lokalna baza `database/shop.db` w repo — usunąć z indeksu, dodać do `.gitignore`, nie używać lokalnej bazy na produkcji; jeśli repo publiczne, uznać ewentualne hashe/tokeny za ujawnione.
- **API nie może być publicznie wystawione** — Nginx kieruje ruch wyłącznie na Web; odsłonięcie portu API omija sens bramy i wystawia otwartą rejestrację. Porty kontenerów muszą być mapowane na `127.0.0.1` i zweryfikowane z zewnątrz.

### Zalecane przed wdrożeniem

- Usunąć nieużywany `SecretKey` z kodu/compose albo świadomie go użyć; utworzyć `.env` na VPS z uprawnieniami `600`.
- Hardening Dockera: `USER $APP_UID`, konkretne tagi obrazów, `restart: unless-stopped`, healthchecki, `name:` projektu, bind mount zamiast wolumenu nazwanego (lub jawna nazwa wolumenu), `database/` w `.dockerignore`.
- `git rm --cached database/shop.db`, wpisy `database/`, `*.db`, `*.db-wal`, `*.db-shm` w `.gitignore`; rozważyć czyszczenie historii repo (osobna decyzja, poza tym audytem).
- Rate limiting logowania w Nginx (i docelowo w aplikacji), polityka haseł, walidacja długości pól.
- Sprawdzić schemat produkcyjnej bazy i to, że po starcie istnieją oczekiwane tabele/dane; test logowania istniejącym kontem.
- Konfiguracja logów (rotacja Docker lub journald) oraz regularny backup bazy (np. kopia SQLite przez `sqlite3` backup API + retencja).
- Obsługa `401` w `Shop.Web` (przekierowanie na `/login` zamiast błędu obwodu przy nieważnym tokenie).

### Możliwe do odłożenia na później

- Wprowadzenie EF Core i prawdziwych migracji zamiast `CREATE TABLE IF NOT EXISTS`; wersjonowanie schematu.
- Przejście na ASP.NET Core Identity lub `PasswordHasher` (PBKDF2) z solą; bezpieczne tokeny z czasem życia, revoke/logout po stronie API, ewentualnie cookie auth zamiast `X-Token`.
- `journal_mode=WAL`, `busy_timeout`, indeks na `Tokens.Value`, klucze obce i transakcje przy zapisie zamówień.
- Zamiana `REAL` na przechowywanie kwot jako integer grosze/decimal TEXT; ujednolicenie kultury dat; walidacja `Order`/`OrderItem`.
- Refaktoryzacja powielonego kodu dostępu do SQLite, endpoint `/health`, trwałe klucze Data Protection, monitorowanie i alerty, skanowanie podatności NuGet, testy automatyczne i CI/CD.
- Ograniczenie paginacji (blokada „Next” na ostatniej stronie / walidacja `page <= 0`), escapowanie znaków w `LIKE`.

---

*Raport wygenerowany w trybie odczytu. Jedyną zmianą w projekcie jest utworzenie tego pliku; nie zmieniono kodu, konfiguracji ani bazy danych.*
