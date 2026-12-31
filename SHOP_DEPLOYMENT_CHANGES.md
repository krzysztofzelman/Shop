# Zmiany przygotowujące projekt Shop do wdrożenia produkcyjnego (bez Dockera)

**Data:** 2026-12-31
**Podstawa:** `SHOP_DEPLOYMENT_AUDIT.md`
**Zakres:** kod, konfiguracja, pliki wdrożeniowe i dokumentacja; bez commitów, bez push, bez połączeń z VPS.
**Środowisko docelowe:** Ubuntu, ASP.NET Core Runtime 10, systemd, Nginx, produkcyjna baza SQLite tworzona od zera.

---

## 1. Podsumowanie zmian według punktów zlecenia

### 1. Usunięcie nieużywanego `SecretKey`

- Usunięto `SecretKey` z:
  - `src/Shop.Api/appsettings.json`
  - `src/Shop.Web/appsettings.json`
  - `docker-compose.yml` (oba wpisy `${SecretKey:?...}`)
- Kod aplikacji nie odwoływał się do tej wartości, więc jej usunięcie nie zmienia działania.
- Lokalny ignorowany plik `.env` nie był modyfikowany ani usuwany; pozostaje poza Git. Ponieważ compose nie wymaga już `SecretKey`, można go lokalnie usunąć ręcznie.

### 2. Wykluczenie plików SQLite z Git i kontekstu Dockera

- `.gitignore` rozszerzono o: `database/`, `*.db`, `*.db-wal`, `*.db-shm`, `*.db-journal`.
- `.dockerignore` rozszerzono o: `database/`, `**/*.db`, `**/*.db-wal`, `**/*.db-shm`, `**/*.db-journal`.
- Wykonano `git rm --cached database/shop.db` — plik zniknął z indeksu Git (zmiana etapowana, bez commita), ale pozostał na dysku.
- Hash lokalnej bazy przed i po operacji był identyczny (`SHA-256` zgodny), danych nie zmieniano.
- Historia Git nie była przepisywana.

### 3. Usunięcie zależności od absolutnej ścieżki Windows

- `src/Shop.Api/appsettings.json` ma teraz względny wpis `ConnectionStrings:ShopDb = Data Source=database/shop.db`.
- Nowy `ShopDatabase.ResolveConnectionString` (`src/Shop.Api/ShopDatabase.cs`):
  - pozostawia bez zmian ścieżki absolutne i `:memory:` (np. z konfiguracji produkcyjnej lub Dockera),
  - ścieżki względne rozwiązuje względem katalogu rozwiązania (szuka `Shop.slnx` w górę od `ContentRootPath`), a gdy go nie znajdzie — względem `ContentRootPath`.
- Dzięki temu Visual Studio i `dotnet run` nadal korzystają z lokalnej bazy `database/shop.db` w katalogu repozytorium, bez ścieżki `D:\...` w konfiguracji.
- Produkcyjnie ścieżka jest nadal przekazywana zmienną środowiskową `ConnectionStrings__ShopDb` (np. `Data Source=/var/lib/shop/shop.db`).
- Znormalizowany connection string jest zapisywany z powrotem w konfiguracji, więc wszyscy kontrolerzy i middleware używają tej samej ścieżki.

### 4. Forwarded headers dla Nginx (tylko lokalne proxy)

- W `src/Shop.Web/Program.cs` skonfigurowano `ForwardedHeadersOptions`:
  - obsługiwane nagłówki: `X-Forwarded-For` i `X-Forwarded-Proto`,
  - `KnownProxies` wyczyszczone i ustawione wyłącznie na `127.0.0.1` oraz `::1`.
- Middleware `app.UseForwardedHeaders()` jest dodane przed `UseHttpsRedirection()` i `UseHsts()`, więc aplikacja za lokalnym Nginx widzi poprawne `https` i nie wpadnie w pętlę przekierowań.
- Nagłówki od innych adresów niż loopback nie są ufane.

### 5. Ograniczenie `AllowedHosts` w produkcji

- Dodano `src/Shop.Web/appsettings.Production.json` z `AllowedHosts = shop.kzelman.pl`.
- Dodano `src/Shop.Api/appsettings.Production.json` z `AllowedHosts = localhost;127.0.0.1;shop-api`:
  - `localhost` / `127.0.0.1` dla wywołań Web → API przez loopback (systemd),
  - `shop-api` dla wywołań w sieci Docker Compose (zachowana obsługa Dockera).
- Bazowe `appsettings.json` zachowują `AllowedHosts: "*"` dla wygody środowiska deweloperskiego.

### 6. `PasswordHasher` zamiast SHA-256 bez soli

- W `src/Shop.Api/Controllers/UserController.cs` hashowanie i weryfikacja haseł korzystają z `Microsoft.AspNetCore.Identity.PasswordHasher<User>` (PBKDF2 z losową solą na hasło), dostępnego w frameworku ASP.NET Core — bez dodawania pakietów i bez uruchamiania pełnego ASP.NET Core Identity.
- Nowe hasła są zapisywane w formacie `PasswordHasher` (Base64, 84 znaki).
- Zachowano kompatybilność logowania ze starym formatem SHA-256:
  - jeśli w bazie jest 64-znakowy hex SHA-256, hasło jest weryfikowane stałoczasowo (`CryptographicOperations.FixedTimeEquals`),
  - po udanym logowaniu hash jest automatycznie aktualizowany do `PasswordHasher`.
- Nie uruchamiano aplikacji na lokalnej bazie `database/shop.db`, więc jej dane pozostały nietknięte.

### 7. Wygasanie i unieważnianie tokenów, hashe zamiast jawnych tokenów

- Nowa tabela `AuthTokens` (tworzona przez `CREATE TABLE IF NOT EXISTS`):
  - `Id`, `UserId`, `TokenHash` (UNIQUE), `CreatedAt`, `ExpiresAt`, `RevokedAt`.
- Token to 256-bitowa wartość losowa (`RandomNumberGenerator`), zwracana klientowi tylko raz przy logowaniu.
- W bazie przechowywany jest wyłącznie skrót SHA-256 tokenu (`AuthTokens.Hash`), nigdy jawna wartość.
- Domyślny czas życia tokenu: 8 godzin, konfigurowany przez `Auth:TokenLifetimeHours`.
- Bramka `X-Token` w `src/Shop.Api/Program.cs` sprawdza wyłącznie `AuthTokens`: hash musi istnieć, nie być unieważniony i mieć `ExpiresAt > teraz`.
- Dodano endpoint `POST /api/User/Logout`, który ustawia `RevokedAt` dla bieżącego tokenu.
- `Shop.Web/Components/Layout/AuthNav.razor` przed wyczyszczeniem stanu klienta wywołuje `POST api/User/Logout`; błąd wywołania nie blokuje wylogowania lokalnego.
- Przy logowaniu usuwane są wygasłe i unieważnione wpisy `AuthTokens`.
- Stara tabela `Tokens` pozostaje w schemacie dla zgodności, ale nie jest już używana; stare tokeny przestają być akceptowane (przy świeżej bazie produkcyjnej nie ma to znaczenia).

### 8. Zabezpieczenie rejestracji i logowania

- **Rejestracja (`POST /api/User`)**:
  - wymaga poprawnego tokenu `X-Token` — wyjątkiem w bramce jest wyłącznie `POST /api/User/Login`. Wcześniej cały prefiks `/api/User` był publiczny.
  - walidacja loginu: 3–64 znaków, dozwolone litery/cyfry oraz `. _ - @`,
  - walidacja hasła: 8–128 znaków, nie może być puste/białe,
  - sprawdzanie duplikatu loginu bez rozróżniania wielkości liter (`COLLATE NOCASE`) → `409 Conflict`.
- **Logowanie (`POST /api/User/Login`)**:
  - walidacja obecności loginu i hasła,
  - brak ujawniania, czy login istnieje (odpowiedź `401`),
  - limit nieudanych prób po stronie aplikacji (`LoginAttemptLimiter`): domyślnie 5 nieudanych prób w oknie 15 minut → blokada na 15 minut i odpowiedź `429 Too Many Requests` z nagłówkiem `Retry-After`,
  - udane logowanie resetuje licznik dla danego loginu,
  - konfiguracja w `src/Shop.Api/appsettings.json`: `Auth:MaxFailedLoginAttempts`, `Auth:LoginAttemptWindowMinutes`, `Auth:LoginLockoutMinutes`.
- Limit jest przechowywany w pamięci procesu (wystarczający dla jednej instancji API; restart procesu zeruje liczniki).
- Limity działają niezależnie od ewentualnego rate limitingu w Nginx.

### 9. Bezpieczne utworzenie pierwszego konta administratora

- W `Shop.Api` dodano tryb CLI `--create-admin` (`src/Shop.Api/AdminCli.cs`), uruchamiany z tym samym mechanizmem konfiguracji i bazy co aplikacja:
  - login z `--login <wartość>` lub zmiennej `SHOP_ADMIN_LOGIN`, albo wpisywany interaktywnie,
  - hasło z ukrytego promptu (dwukrotne potwierdzenie) lub — opcjonalnie — ze zmiennej `SHOP_ADMIN_PASSWORD` (przydatne w automatyzacji; nie zapisuje się w repozytorium),
  - hasło spełnia te same reguły walidacji co rejestracja i jest hashowane przez `PasswordHasher`,
  - konto jest tworzone tylko, gdy nie istnieje (duplikat bez względu na wielkość liter kończy się błędem),
  - brak haseł, sekretów i danych konta w repozytorium.
- Przykład użycia na serwerze (bez podawania hasła w komendzie — zostanie ono wpisane interaktywnie lub przekazane zmienną środowiskową poza repozytorium):

```bash
cd /opt/shop/api
ASPNETCORE_ENVIRONMENT=Production \
ConnectionStrings__ShopDb="Data Source=/var/lib/shop/shop.db" \
dotnet Shop.Api.dll --create-admin --login admin
```

- Utworzone konto od razu może się zalogować przez `/login` i tworzyć kolejne konta przez chronione `POST /api/User`.

---

## 2. Pliki zmienione i dodane

**Zmodyfikowane:**

- `.gitignore`
- `.dockerignore`
- `docker-compose.yml` — usunięty `SecretKey`, jawnie ustawione `ASPNETCORE_ENVIRONMENT=Production`; obsługa Dockera zachowana.
- `src/Shop.Api/appsettings.json` — usunięty `SecretKey`, względna ścieżka bazy, konfiguracja `Auth`.
- `src/Shop.Api/Program.cs` — rozwiązywanie connection stringa, `EnsureSchema`, bramka `X-Token` na `AuthTokens`, zawężony wyjątek publiczny do `POST /api/User/Login`, rejestracja `PasswordHasher` i limitera.
- `src/Shop.Api/Controllers/UserController.cs` — `PasswordHasher`, walidacja, duplikaty, limit prób, tokeny z TTL, hash tokenu, endpoint `Logout`, migracja starego hasha przy logowaniu.
- `src/Shop.Web/appsettings.json` — usunięty `SecretKey`.
- `src/Shop.Web/Program.cs` — forwarded headers dla loopback.
- `src/Shop.Web/Components/Layout/AuthNav.razor` — wywołanie `POST api/User/Logout` przy wylogowaniu.

**Dodane:**

- `src/Shop.Api/appsettings.Production.json`
- `src/Shop.Web/appsettings.Production.json`
- `src/Shop.Api/AuthTokens.cs`
- `src/Shop.Api/ShopDatabase.cs`
- `src/Shop.Api/UserValidation.cs`
- `src/Shop.Api/LoginAttemptLimiter.cs`
- `src/Shop.Api/AdminCli.cs`
- `deploy/systemd/shop-api.service`
- `deploy/systemd/shop-web.service`
- `deploy/shop-api.env.example`
- `deploy/shop-web.env.example`
- `deploy/nginx/shop.kzelman.pl.conf`
- `SHOP_DEPLOYMENT_CHANGES.md` (ten raport)

**Indeks Git:** `database/shop.db` usunięty z indeksu (`git rm --cached`), plik lokalny zachowany.

**Nie zmieniano:** architektury aplikacji, wyglądu stron, modeli `Shop.Shared`, pozostałych kontrolerów, Dockerfile'ów, historii Git. Nie utworzono commitów ani nie wykonano push.

---

## 3. Szablony wdrożenia bez Dockera

Dodane pliki w `deploy/` są szablonami do skopiowania na serwer; nie były wykonywane na żadnym VPS.

- **Systemd:** `deploy/systemd/shop-api.service`, `deploy/systemd/shop-web.service`:
  - osobne serwisy dla API i Web, uruchamiane jako konto systemowe `shop`,
  - katalogi aplikacji: `/opt/shop/api` i `/opt/shop/web`,
  - baza w `/var/lib/shop` (zapis dozwolony tylko dla API przez `ReadWritePaths=/var/lib/shop`),
  - konfiguracja w `/etc/shop/shop-api.env` i `/etc/shop/shop-web.env` (`600`, root),
  - `Restart=on-failure`, podstawowe ograniczenia systemd (`NoNewPrivileges`, `PrivateTmp`, `ProtectSystem=strict`, `ProtectHome`).
- **Zmienne środowiskowe:** `deploy/shop-api.env.example` i `deploy/shop-web.env.example` (bez sekretów):
  - API: `ASPNETCORE_ENVIRONMENT=Production`, `ASPNETCORE_URLS=http://127.0.0.1:5143`, `ConnectionStrings__ShopDb=Data Source=/var/lib/shop/shop.db`,
  - Web: `ASPNETCORE_ENVIRONMENT=Production`, `ASPNETCORE_URLS=http://127.0.0.1:5107`, `ApiUrl=http://127.0.0.1:5143`.
- **Nginx:** `deploy/nginx/shop.kzelman.pl.conf`:
  - osobny plik `server` tylko dla `shop.kzelman.pl`, bez ingerencji w konfigurację Smart Mysłowice,
  - `proxy_pass http://127.0.0.1:5107` (API nie jest wystawiane przez Nginx),
  - wsparcie WebSocket dla Blazor Server (`proxy_http_version 1.1`, `Upgrade`, unikalny `map $http_upgrade $shop_connection_upgrade`),
  - `proxy_read_timeout 100s`, `X-Forwarded-For`, `X-Forwarded-Proto`, `Host`.
  - Certyfikat TLS dokłada się przez Certbot (`certbot --nginx -d shop.kzelman.pl`); Cloudflare powinien działać w trybie **Full (strict)** z włączonymi WebSockets.

Przykładowe kroki wdrożenia (do wykonania przez użytkownika na VPS):

1. Sprawdzić na VPS wolne porty 5143/5107 i brak kolizji z konfiguracją Smart Mysłowice (`ss -ltnp`, `nginx -T`, `docker ps`).
2. Utworzyć konto `shop`, katalogi `/opt/shop/api`, `/opt/shop/web`, `/var/lib/shop`, `/etc/shop` i ustawić właścicieli/uprawnienia (`/var/lib/shop` tylko `shop`, env `600`).
3. Opublikować lokalnie: `dotnet publish src/Shop.Api/Shop.Api.csproj -c Release -o publish/api` oraz `dotnet publish src/Shop.Web/Shop.Web.csproj -c Release -o publish/web` i skopiować zawartość na VPS.
4. Skopiować `deploy/shop-api.env.example` → `/etc/shop/shop-api.env` i `deploy/shop-web.env.example` → `/etc/shop/shop-web.env`.
5. Utworzyć pierwsze konto przez `--create-admin` (hasło wpisane interaktywnie lub z bezpiecznej zmiennej środowiskowej poza repozytorium).
6. Zainstalować i włączyć `shop-api.service` oraz `shop-web.service`.
7. Dodać `deploy/nginx/shop.kzelman.pl.conf` do `sites-available`, `nginx -t`, `systemctl reload nginx`, następnie Certbot.

---

## 4. Weryfikacja

**Kompilacja:** `dotnet build Shop.slnx -c Release` — sukces dla `Shop.Shared`, `Shop.Api`, `Shop.Web` (0 błędów, 0 ostrzeżeń).

**Testy funkcjonalne na osobnej, tymczasowej bazie SQLite** (w katalogu `%TEMP%`, usuniętej po testach; aplikacja nie była uruchamiana na `database/shop.db`):

- API uruchomione w `ASPNETCORE_ENVIRONMENT=Production` na temp. porcie z `ConnectionStrings__ShopDb` wskazującym tymczasowy plik:
  - dostęp do `/api/Product` bez tokenu → `401`,
  - rejestracja bez tokenu → `401`,
  - konto admina utworzone przez `--create-admin`, logowanie → `200`, token 64-znakowy,
  - rejestracja użytkownika z tokenem → `200`,
  - rejestracja duplikatu (inna wielkość liter) → `409`,
  - zbyt krótkie hasło → `400`; nieprawidłowy login → `400`,
  - logowanie poprawnym hasłem → `200`, dostęp do `/api/Product` z tokenem → `200`,
  - wylogowanie → `204`, ponowne użycie tego samego tokenu → `401`,
  - błędne hasło → `401`,
  - 5 nieudanych prób logowania → `401`, kolejna → `429` z nagłówkiem `Retry-After`,
  - wymuszone wygaszenie tokenu (zmiana `ExpiresAt` w temp. bazie) → `401`,
  - logowanie konta ze starym hashem SHA-256 → `200` i automatyczna aktualizacja hasha,
  - inspekcja temp. bazy: hasła użytkowników w formacie `PasswordHasher` (84 znaki, brak formatu SHA-256), tokeny zapisane wyłącznie jako skróty 64-hex (`matches_provided_hash=True`, `plaintext_stored=False`), `ExpiresAt > CreatedAt`, unieważnione/wygasłe wpisy usuwane przy kolejnym logowaniu.
- Web uruchomiony w `ASPNETCORE_ENVIRONMENT=Production`:
  - żądanie z `Host: shop.kzelman.pl` → `200`,
  - żądanie z `Host: evil.example` → `400`,
  - żądanie z loopback i `X-Forwarded-Proto: https` → `200`, brak przekierowania HTTPS i obecny nagłówek `Strict-Transport-Security`,
  - strona `/login` → `200`.

Po testach tymczasowe pliki i baza zostały usunięte. Hash lokalnego `database/shop.db` pozostał niezmieniony.

---

## 5. Uwagi i ograniczenia

- **Rejestracja wymaga teraz tokenu** — to świadoma zmiana bezpieczeństwa: publiczny pozostał wyłącznie endpoint logowania. Pierwsze konto tworzy się przez `--create-admin`, kolejne może dodać zalogowany użytkownik przez `POST /api/User`.
- **Brak ról:** każdy ważny token ma dotychczasowy pełny dostęp; nie zmieniano architektury ani uprawnień.
- **Limit prób logowania** działa w pamięci jednej instancji API; nie jest współdzielony między instancjami i zeruje się po restarcie. Przy aktualnym wdrożeniu (jeden proces API) jest wystarczający; dodatkowo warto rozważyć limit w Nginx.
- **Stara tabela `Tokens`** nie jest już używana i nie jest czyszczona; na świeżej bazie pozostanie pusta. Nie modyfikowano schematu istniejących tabel (zgodnie z wymaganiem nietknięcia istniejących danych).
- **Baza produkcyjna:** świeża baza jest tworzona przez `CREATE TABLE IF NOT EXISTS` przy starcie API; `AuthTokens` wymaga nowego schematu i nie wymaga migracji danych ze starej bazy testowej.
- **Porty 5143/5107** w szablonach są przykładowe — przed wdrożeniem trzeba potwierdzić na VPS, że nie kolidują z usługami Smart Mysłowice (zgodnie z audytem).
- **Lokalny `.env`** nie był czytany ani modyfikowany; jest ignorowany przez Git i nie jest już potrzebny przez compose.
- Nie wykonywano commitów, push, połączeń z VPS ani żadnych zmian w historii Git.
