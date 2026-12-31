# Etap 9 — zakończenie migracji Shop z Blazora na Angular

**Data:** 2027-01-01
**Gałąź:** `feature/angular-frontend` (HEAD `142807c`; `master` jest przodkiem — brak rozjazdu, 11 commitów różnicy)
**Projekt:** `D:\Dane\Projekty\Shop`
**Zakres:** usunięcie frontendu Blazor (`src/Shop.Web`), porządki w konfiguracji i dokumentacji, weryfikacja buildów/testów/F5. Bez commitów, push, merge, połączeń z VPS i zmian bazy/DNS/Cloudflare/konfiguracji produkcyjnej.

---

## 1. Podsumowanie

Migracja zakończona po stronie repozytorium: projekt `Shop.Web` (Blazor) oraz konfiguracja wykorzystywana wyłącznie przez Blazora zostały usunięte; rozwiązanie zawiera tylko `Shop.Api`, `Shop.Shared` i `tests/Shop.Api.Tests`, a frontendem jest `src/Shop.Web.Angular` budowany do Nginx. Mechanizm F5 oparty na `Microsoft.AspNetCore.SpaProxy` pozostał nietknięty i został zweryfikowany wraz z zatrzymaniem przez `Shift+F5`.

Wszystkie wymagane sprawdzenia przeszły:

| Sprawdzenie | Wynik |
|---|---|
| `dotnet build Shop.slnx -c Debug` | sukces, 0 błędów |
| `dotnet build Shop.slnx -c Release` | sukces, 0 błędów |
| `dotnet test Shop.slnx` | 58/58 testów zaliczonych |
| `npm test -- --watch=false` | 80/80 testów zaliczonych (17 plików) |
| `npm run build -- --configuration production` | sukces, output `src/Shop.Web.Angular/dist/shop-web/browser` |
| `docker compose config` (produkcja i test) | sukces dla obu plików Compose |
| F5 / `Shift+F5` w Visual Studio Community 2026 | start obu procesów i czyste zatrzymanie potwierdzone |

---

## 2. Wykonane zmiany

### 2.1. Usunięcie projektu Blazor

- Usunięto cały katalog `src/Shop.Web/` (75 plików śledzonych przez Git): `Shop.Web.csproj`, `Program.cs`, `AuthState.cs`, `TokenHandler.cs`, `Lang.cs`, `Components/`, `wwwroot/` (w tym lokalny Bootstrap), `Dockerfile`, `appsettings*.json`, `Properties/launchSettings.json`.
- Usunięto wpis `<Project Path="src/Shop.Web/Shop.Web.csproj" />` z `Shop.slnx`. Solution zawiera teraz:
  - `src/Shop.Api/Shop.Api.csproj`,
  - `src/Shop.Shared/Shop.Shared.csproj`,
  - `tests/Shop.Api.Tests/Shop.Api.Tests.csproj`.

### 2.2. Usunięcie konfiguracji Blazor-only

Po sprawdzeniu powiązań usunięto:

- `deploy/systemd/shop-web.service` — `ExecStart=/usr/bin/dotnet /opt/shop/web/Shop.Web.dll` (usługa starego frontendu Blazor w wariancie bez Dockera),
- `deploy/shop-web.env.example` — konfiguracja `ApiUrl`/`ASPNETCORE_URLS=5107` dla starego `Shop.Web`.

Nie usunięto i nie zmieniono:

- `src/Shop.Api/Shop.Api.csproj` — nadal ma `SpaRoot=..\Shop.Web.Angular`, `SpaProxyServerUrl=http://localhost:4200`, `SpaProxyLaunchCommand=npm start` i pakiet `Microsoft.AspNetCore.SpaProxy` (mechanizm F5).
- `src/Shop.Api/Properties/launchSettings.json` — profile `http`/`https` z `ASPNETCORE_HOSTINGSTARTUPASSEMBLIES=Microsoft.AspNetCore.SpaProxy`.
- `Shop.slnLaunch.user` (lokalny, ignorowany przez Git) — wskazuje `Shop.Api`, profil `http`; nie modyfikowany.
- `docker-compose.yml` / `docker-compose.angular-test.yml` — już wcześniej budowały `shop-web` z `src/Shop.Web.Angular/Dockerfile`.
- `deploy/nginx/shop.kzelman.pl.conf` — konfiguracja hosta produkcyjnego; zgodnie z ograniczeniem nie zmieniana (zawiera jeszcze nagłówki WebSocket z ery Blazora — nieszkodliwe, do opcjonalnego uporządkowania poza etapem 9).
- `deploy/systemd/shop-api.service`, `deploy/shop-api.env.example` — pozostałość wariantu bez Dockera dotycząca wyłącznie API, niezwiązana z Blazorem.
- Mechanizmy uwierzytelniania w `src/Shop.Api` — bez zmian (zgodnie z ograniczeniem).

### 2.3. Dokumentacja

- `src/Shop.Web.Angular/README.md` — zaktualizowany README: opis aktualnej architektury (API + Shared + Angular, informacja o usunięciu Blazora w etapie 9), F5/SpaProxy, komendy buildów i testów backendu oraz frontendu, Docker i strukturę.
- `SHOP_DOCKER_DEPLOYMENT.md` — zaktualizowana instrukcja wdrożenia Docker dla aktualnej architektury: kontenery `shop-api` i `shop-web` (Angular/Nginx unprivileged), sieć/wolumen, budowa i tworzenie admina, uprawnienia wolumenu, host Nginx/HTTPS/Cloudflare, kontrola po starcie, testy lokalne i izolowane testy kontenerowe, uwagi bezpieczeństwa i rollback.
- Zachowano historyczne raporty migracji i diagnostyki bez zmian treści:
  - `ANGULAR_MIGRATION_PLAN.md`,
  - `ANGULAR_BACKEND_CHANGES.md`,
  - `ANGULAR_FRONTEND_STAGE2.md` … `ANGULAR_FRONTEND_STAGE8B.md`,
  - `ANGULAR_STARTUP_FIX.md`,
  - `SHOP_F5_DIAGNOSTICS.md`,
  - `SHOP_DEPLOYMENT_AUDIT.md`, `SHOP_DEPLOYMENT_CHANGES.md` (historyczne audyty sprzed migracji).
- Dodano niniejszy raport `ANGULAR_FRONTEND_STAGE9.md`.

---

## 3. Wyniki testów i buildów

### 3.1. Backend

```text
dotnet build Shop.slnx -c Debug
  Shop.Shared, Shop.Api, Shop.Api.Tests — powodzenie, 0 błędów

dotnet build Shop.slnx -c Release
  Shop.Shared, Shop.Api, Shop.Api.Tests — powodzenie, 0 błędów

dotnet test Shop.slnx --no-build -c Debug
  Podsumowanie testu: łącznie: 58; niepowodzenie: 0; zakończone powodzeniem: 58; pominięto: 0
```

### 3.2. Frontend

```text
npm test -- --watch=false
  Test Files  17 passed (17)
  Tests       80 passed (80)

npm run build -- --configuration production
  Initial total: 838.77 kB raw / 179.57 kB transfer
  Output location: D:\Dane\Projekty\Shop\src\Shop.Web.Angular\dist\shop-web
```

### 3.3. Docker Compose

- `docker compose config --quiet` — sukces (projekt `shop`).
- `docker compose -f docker-compose.angular-test.yml config --quiet` — sukces (projekt `shop-angular-test`).
- Nie uruchamiano kontenerów ani demona Docker w tym etapie (weryfikacja konfiguracji statyczna); produkcyjne wdrożenie na MatHost zostało potwierdzone wcześniej w etapie 8B.

---

## 4. Weryfikacja F5 i Shift+F5

Test wykonano automatycznie przez `VisualStudio.DTE.18.0` na `Shop.slnx`, z izolowaną kopią bazy w `%TEMP%` (`ConnectionStrings__ShopDb` wskazywał kopię; `database/shop.db` nie była używana).

Wyniki:

- solution otwarte poprawnie, 3 projekty (`PROJECTS=3`),
- `Debug.Start` (odpowiednik F5):
  - `http://localhost:5143/` → `302` (przekierowanie SpaProxy na frontend),
  - `http://localhost:4200/` → `200` (Angular dev server),
  - `http://localhost:4200/api/Session` → `401` (proxy Vite → API działa; brak sesji jest oczekiwany),
  - nasłuch: `127.0.0.1:5143` i `[::1]:5143` (`Shop.Api.exe`), `[::1]:4200` (`node ... ng.js serve`),
  - procesy: `Shop.Api.exe`, `cmd /c ng serve`, `node ... @angular/cli/bin/ng.js serve`,
- `Debug.StopDebugging` (odpowiednik `Shift+F5`):
  - 0 nasłuchujących gniazd na 4200/5143, 0 procesów `Shop.Api`/`ng serve`/`npm start`,
  - pozostały wyłącznie gniazda `TIME_WAIT` po zakończonych połączeniach HTTP,
- instancja Visual Studio użyta do testu została zamknięta, kopia bazy i skrypt tymczasowy usunięte.

Potwierdza to, że SpaProxy nadal uruchamia backend + Angular jednym F5 i że `Shift+F5` zatrzymuje oba procesy.

---

## 5. Spójność repozytorium i pozostałe odwołania do Blazora

Przeszukano repozytorium pod kątem `Shop.Web`, `Blazor`, `SpaProxy`, `SpaRoot`, `slnLaunch`. Brak odwołań do starego projektu w solution, Compose, Dockerfile'ach, konfiguracji F5 i kodzie aplikacji. Pozostałe wystąpienia:

1. **Historyczne raporty i audyty** (`ANGULAR_*.md`, `SHOP_DEPLOYMENT_AUDIT.md`, `SHOP_DEPLOYMENT_CHANGES.md`, `SHOP_F5_DIAGNOSTICS.md`) — celowo zachowane jako dokumentacja historyczna; opisują stan sprzed usunięcia Blazora.
2. **Testy backendu** — nazwy i dane testów `LegacyBlazorLoginAndXToken_StillWork_WithoutCsrfHeaders`, `ProductCrud_WithLegacyXToken_StaysCompatibleWithBlazor`, `AddOrderItem_WithLegacyXToken_StaysCompatibleWithBlazor`, użytkownik `blazor-user`. Testują zachowaną zgodność `X-Token`; nie są odwołaniami do projektu `Shop.Web`. Zgodnie z ograniczeniem nie zmieniano mechanizmów uwierzytelniania — wszystkie 58 testów przechodzi.
3. **Dokumentacja** (`README.md`, `SHOP_DOCKER_DEPLOYMENT.md`) — wzmianki o Blazorze wyłącznie jako kontekst historyczny („usunięty w etapie 9”).
4. **`SpaRoot`/`Shop.Web.Angular`** — ścieżki do aktualnego frontendu Angular w `Shop.Api.csproj`, `Dockerfile`, Compose i dokumentacji; nie są to odwołania do Blazora.
5. **`deploy/nginx/shop.kzelman.pl.conf`** — nagłówki WebSocket (`map $http_upgrade`, `Upgrade`, `Connection`) pozostały z Blazora; plik nie był zmieniany zgodnie z ograniczeniem „nie zmieniaj konfiguracji produkcyjnej”. Dla Angulara są nieszkodliwe; ewentualne usunięcie to osobna zmiana host Nginx.
6. **`deploy/systemd/shop-api.service`, `deploy/shop-api.env.example`** — stary wariant systemd bez Dockera, wyłącznie API; poza zakresem usuwania konfiguracji Blazor-only.

---

## 6. Zgodność z ograniczeniami

- **Uwierzytelnianie:** bez zmian w `src/Shop.Api` (Program.cs, kontrolery, `ShopAuth`, `SessionCookie`, `OriginPolicy`, `appsettings*`).
- **Bazy danych:** `database/shop.db` niezmieniona — SHA-256 przed i po: `97f01d746f2d25bf7b6d1c0362d7f2f3a7739327260aefa92bb0a5b9c7104f26`. Testy backendu i F5 używały wyłącznie kopii tymczasowych.
- **VPS / DNS / Cloudflare / konfiguracja produkcyjna:** brak połączeń i zmian.
- **Kopie zapasowe i obrazy rollbacku:** nienaruszone.
- **Git:** brak commitów, push i merge; zmiany pozostają w drzewie roboczym (usunięcia plików + modyfikacje `Shop.slnx`, `README.md`, `SHOP_DOCKER_DEPLOYMENT.md` + nowy raport).

---

## 7. Ocena gotowości do scalenia gałęzi z `master`

**Gotowe do scalenia** z punktu widzenia kodu, buildów i testów:

- gałąź `feature/angular-frontend` jest 11 commitów przed `master`, bez rozjazdu (`master` jest przodkiem),
- solution bez Blazora buduje się w Debug i Release, wszystkie testy backendu (58) i frontendu (80) przechodzą, produkcyjny build Angulara przechodzi,
- F5 i `Shift+F5` działają na SpaProxy,
- frontend Angular działa produkcyjnie na `shop.kzelman.pl` (potwierdzone w etapie 8B), a etap 9 usuwa jedynie nieużywany już kod Blazora i porządkuje dokumentację,
- brak zmian w mechanizmach uwierzytelniania ogranicza ryzyko regresji.

Do decyzji przed scaleniem (nie blokują kodu):

1. Przejrzeć i zatwierdzić zmiany w drzewie roboczym oraz dodać raport do commita; następnie wykonać commit i merge zgodnie z decyzją użytkownika (w tym etapie nie wykonywano).
2. Po scaleniu i ewentualnym wdrożeniu na MatHost nadal utrzymywać kopie zapasowe i obrazy rollbacku zgodnie z `ANGULAR_FRONTEND_STAGE8B.md`; nie usuwać ich w ramach sprzątania.
3. Opcjonalne porządki poza zakresem etapu 9: usunięcie z host Nginx nagłówków WebSocket po ustaleniu, że nic ich nie używa, oraz decyzja co do legacy `deploy/systemd/shop-api.service`/`deploy/shop-api.env.example`.
