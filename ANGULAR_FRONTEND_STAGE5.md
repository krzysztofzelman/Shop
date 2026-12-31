# Etap 5 migracji Shop na Angular — uruchamianie deweloperskie w Visual Studio

Data: 2026-12-31
Gałąź: `feature/angular-frontend`
Punkt kontrolny: `f40f4d9`
Zakres: automatyczne uruchamianie backendu `Shop.Api` i frontendu Angular z jednego profilu uruchamiania, automatyczne otwieranie frontendu w przeglądarce oraz prawidłowe zatrzymywanie obu procesów. Bez zmian w logice biznesowej, uwierzytelnianiu, CSRF, Blazorze, Dockerze, Nginx, VPS i Cloudflare. Bez commitów i push.

## 1. Zastosowane rozwiązanie

Wykorzystano oficjalny mechanizm ASP.NET Core SPA proxy (`Microsoft.AspNetCore.SpaProxy` 10.0.11 — wersja zgodna z pozostałymi pakietami `Microsoft.*` w projekcie: OpenApi i Data.Sqlite 10.0.11).

1. W `src/Shop.Api/Shop.Api.csproj` dodano właściwości:
   - `SpaRoot` = `..\Shop.Web.Angular`,
   - `SpaProxyServerUrl` = `http://localhost:4200`,
   - `SpaProxyLaunchCommand` = `npm start`,
   oraz `PackageReference` do `Microsoft.AspNetCore.SpaProxy` 10.0.11.
2. W `src/Shop.Api/Properties/launchSettings.json` w profilach `http` i `https`:
   - dodano zmienną środowiskową `ASPNETCORE_HOSTINGSTARTUPASSEMBLIES=Microsoft.AspNetCore.SpaProxy`,
   - włączono `launchBrowser: true` i ustawiono `launchUrl: ""`.
3. Efekt: przy starcie `Shop.Api` w środowisku Development z aktywnym profilem startowym pakiet czyta wygenerowany `spa.proxy.json`, uruchamia `npm start` w katalogu `src/Shop.Web.Angular`, czeka na odpowiedź `http://localhost:4200` i przekierowuje żądanie z `http://localhost:5143/` (302 Found) na frontend. Visual Studio otwiera przeglądarkę na adresie backendu, która trafia na Angulara. Po zatrzymaniu aplikacji (graceful shutdown, np. Ctrl+C lub Stop Debugging) SpaProxy kończy proces potomny wraz z drzewem `npm` → `cmd` → `node` → `ng serve`.

Bez zmian pozostały: `proxy.conf.json` (`/api` → `http://localhost:5143`), `appsettings.json` (`Auth:AllowedOrigins` zawiera `http://localhost:4200`), ciasteczko sesji HttpOnly/SameSite=Strict, nagłówek CSRF `X-Requested-With` dodawany przez `csrfInterceptor` oraz cała konfiguracja Dockera/Nginx/VPS.

Wygenerowany plik `spa.proxy.json` trafia wyłącznie do `obj/` i `bin/` (ignorowanych przez git). Bez ustawionej zmiennej `ASPNETCORE_HOSTINGSTARTUPASSEMBLIES` (np. w testach i buildzie) SpaProxy nie jest aktywne i nie uruchamia Angulara.

## 2. Zmienione pliki

| Plik | Zmiana |
|---|---|
| `src/Shop.Api/Shop.Api.csproj` | właściwości `SpaRoot`, `SpaProxyServerUrl`, `SpaProxyLaunchCommand`; pakiet `Microsoft.AspNetCore.SpaProxy` 10.0.11 |
| `src/Shop.Api/Properties/launchSettings.json` | w profilach `http` i `https`: `ASPNETCORE_HOSTINGSTARTUPASSEMBLIES=Microsoft.AspNetCore.SpaProxy`, `launchBrowser: true`, `launchUrl: ""` |
| `src/Shop.Web.Angular/README.md` | zaktualizowana instrukcja uruchamiania (F5 w Visual Studio + uruchomienie ręczne) |
| `ANGULAR_FRONTEND_STAGE5.md` | ten raport (nowy plik) |

Nie zmieniano: kodu C# aplikacji i testów, kodu Angulara, `package.json`/`package-lock.json`, `proxy.conf.json`, `appsettings*.json`, `Shop.slnx`, plików Dockera, Nginx, konfiguracji VPS i Cloudflare.

## 3. Instrukcja uruchamiania w Visual Studio 2022

1. Otwórz `D:\Dane\Projekty\Shop\Shop.slnx` w Visual Studio 2022 (wersja obsługująca `.slnx`, tj. 17.13+; projekt wymaga .NET 10 SDK).
2. Jednorazowo zainstaluj zależności frontendu (jeśli nie były instalowane): w terminalu `cd D:\Dane\Projekty\Shop\src\Shop.Web.Angular` i `npm install`.
3. W Solution Explorerze kliknij prawym przyciskiem na rozwiązanie → **Ustaw projekty startowe...** → wybierz **Pojedynczy projekt startowy** → `Shop.Api`. (Jeśli wcześniej były ustawione wielokrotne projekty startowe `Shop.Api` + `Shop.Web` z etapu Blazora, trzeba to zmienić, bo ustawienie projektów startowych jest zapisywane lokalnie w `.vs`/`.suo` i nie jest częścią repozytorium.)
4. Sprawdź na pasku narzędzi, że aktywny jest profil `http` (domyślny, `src\Shop.Api\Properties\launchSettings.json`).
5. Naciśnij `F5` lub `Ctrl+F5`.
   - `Shop.Api` nasłuchuje na `http://localhost:5143`,
   - SpaProxy uruchamia `npm start` (`ng serve`) na `http://localhost:4200`,
   - przeglądarka otwiera `http://localhost:5143/` i zostaje przekierowana na `http://localhost:4200/`.
6. Zatrzymanie debugowania (`Shift+F5`) lub Ctrl+C w konsoli kończy backend i serwer Angulara; porty 5143 i 4200 są zwalniane.

Uruchomienie bez Visual Studio: `dotnet run --project src/Shop.Api` (profil `http` uruchamia API i Angulara). Frontend można też uruchomić osobno: `cd src\Shop.Web.Angular` → `npm start` przy już działającym API.

## 4. Wyniki budów i testów

| Sprawdzenie | Wynik |
|---|---|
| `dotnet build Shop.slnx -c Release` | sukces — 4 projekty (Shop.Shared, Shop.Api, Shop.Web, Shop.Api.Tests), 0 błędów, 0 ostrzeżeń |
| `dotnet build Shop.slnx -c Debug` | sukces — 4 projekty, 0 błędów |
| `dotnet test tests\Shop.Api.Tests\Shop.Api.Tests.csproj -c Release --no-build` | **58/58 zaliczonych** (0 niepowodzeń, 0 pominiętych) |
| `npm test -- --watch=false` | **17 plików, 80/80 zaliczonych** |
| `npm run build` | sukces, initial total **837,68 kB** (179,42 kB transferu), bez ostrzeżeń budżetowych |
| Hash lokalnej bazy `database/shop.db` przed i po pracach | `44b60f549668dc984297fdcff802927123b277ce8e5c66c885ae912c85e6ea2d` — identyczny; w katalogu `database/` nadal tylko `body.json` i `shop.db` |

### 4.1. Weryfikacja uruchamiania przez profil startowy (`dotnet run --launch-profile http`)

Uruchomiono backend z izolowaną bazą tymczasową `%TEMP%\shop-stage5-test\shop-test.db` (konto `stage5admin` tylko w tej bazie), z tymi samymi zmiennymi profilu `http`, które czyta Visual Studio.

- `Shop.Api` nasłuchiwał na `http://localhost:5143`.
- SpaProxy automatycznie uruchomił `npm start` → drzewo procesów `cmd (npm.cmd) → node (npm) → cmd (ng serve) → node (ng serve)` i nasłuch na `http://localhost:4200` (IPv6 `[::1]:4200`, osiągalny przez `localhost`).
- `GET http://localhost:5143/` zwrócił `302 Found` z `Location: http://localhost:4200` — to jest adres, na który trafia przeglądarka otwarta przez Visual Studio.
- Zatrzymanie przez zdarzenie konsoli (Ctrl+C → `ApplicationStopping`): w logu „Application is shutting down...”, oba porty 5143 i 4200 zamknięte, wszystkie procesy potomne (`npm`, `ng serve`, `cmd`) zakończone.

### 4.2. Weryfikacja komunikacji i bezpieczeństwa przez proxy Angulara

Wszystkie żądania kierowane na `http://localhost:4200/api/...` (proxy → `http://localhost:5143`), z izolowaną bazą:

- `POST /api/Session` z `Origin: http://localhost:4200` i `X-Requested-With: XMLHttpRequest` → `204 No Content` + `Set-Cookie: shop_session=...; path=/; samesite=strict; httponly` (bez flagi `Secure`, bo Development).
- `GET /api/Session` → `200` z `{"login":"stage5admin",...}`.
- `GET /api/Product`, `GET /api/Order`, `GET /api/OrderItem/1` z ciasteczkiem → `200`.
- `POST /api/Product` bez nagłówków CSRF → `403 Forbidden: CSRF check failed` (ochrona CSRF nadal działa).
- `POST /api/Product` z `Origin` i `X-Requested-With` → `200` (produkt zapisany tylko w bazie tymczasowej).
- `POST /api/Order` i `POST /api/OrderItem` z ciasteczkiem i nagłówkami CSRF → `200`.

### 4.3. Weryfikacja w prawdziwej przeglądarce (Edge headless + CDP)

- Wejście na `http://localhost:5143/` w przeglądarce → przekierowanie na `http://localhost:4200/`, strona główna wyrenderowana.
- Formularz logowania (`/login`) → logowanie `stage5admin` → przekierowanie na `/products`, lista produktów z pozycją `Test` (1,00 zł netto, 1,23 zł brutto).
- `/orders` → lista zamówień z datą `31.12.2026` i linkiem „Szczegóły”.
- `/orders/1` → pozycja `Test`, ilość `2`, cena `1,00 zł`, wartość `2,00 zł`, suma `2,00 zł`.
- Konsola: 0 błędów runtime Angulara; jedyne wpisy to oczekiwane `401` przy sprawdzaniu sesji przed zalogowaniem.

## 5. Napotkane problemy i ograniczenia

1. **Brak Visual Studio 2022 na tej maszynie** — `vswhere` wykazał Visual Studio Build Tools 2022 (17.14) oraz Visual Studio Community 2026 (18.13); nie ma zainstalowanego IDE Visual Studio 2022 Community. Nie było więc możliwości kliknięcia F5 w interfejsie Visual Studio 2022. Zweryfikowano natomiast cały mechanizm, którego F5 używa: profil `launchSettings.json` + `ASPNETCORE_HOSTINGSTARTUPASSEMBLIES=Microsoft.AspNetCore.SpaProxy` + uruchomienie `dotnet run --launch-profile http`, przekierowanie w przeglądarce i sprzątanie procesów. **Rzeczywiste F5 w Visual Studio 2022 (otwarcie przeglądarki przez IDE i Stop Debugging) wymaga ręcznego potwierdzenia przez użytkownika.**
2. **Ustawienie projektu startowego w Visual Studio jest lokalne** — informacja o wielu projektach startowych (`Shop.Api` + `Shop.Web`) z poprzednich etapów jest w `.vs`/`.suo` i nie jest wersjonowana. Przed F5 należy jednorazowo ustawić pojedynczy projekt startowy `Shop.Api` (instrukcja w sekcji 3). Repozytorium nie zmienia tej lokalnej konfiguracji.
3. **Nowa zależność NuGet** — dodano `Microsoft.AspNetCore.SpaProxy` 10.0.11 (oficjalny pakiet pomocniczy ASP.NET Core do uruchamiania SPA w dev). Nie aktualizowano żadnych istniejących pakietów. Pakiet jest pobierany przy pierwszym restore i nie jest używany w produkcji (hosting startup aktywuje się tylko przez zmienną z profilu startowego).
4. **Niegracefulne zakończenie procesu** — pakiet SpaProxy sam ostrzega, że przy wymuszonym zabiciu procesu .NET (crash, `kill -9`/`taskkill /F`) proces `node` może pozostać otwarty. W testach po zabiciu `Shop.Api.exe` procesy potomne zniknęły (zamknięcie konsoli), ale w razie pozostałego procesu na porcie 4200 trzeba go zakończyć ręcznie. Przy normalnym zatrzymaniu (Ctrl+C / Stop Debugging) drzewo procesów jest zamykane.
5. **Angular dev server nasłuchuje na `[::1]:4200`** — `localhost` w przeglądarce i sondzie SpaProxy rozwiązuje się poprawnie na IPv6; nie wymagało to zmian w konfiguracji.
6. **Profil `https`** — również ma włączone SpaProxy i otwieranie przeglądarki; frontend developerski i tak działa po `http://localhost:4200`, a proxy Angulara kieruje `/api` na `http://localhost:5143`. Profil `https` nie był testowany oddzielnie (domyślny i używany jest `http`).

## 6. Status repozytorium i porządki

Brak commitów i push. Zmiany robocze:

- `src/Shop.Api/Shop.Api.csproj`,
- `src/Shop.Api/Properties/launchSettings.json`,
- `src/Shop.Web.Angular/README.md`,
- `ANGULAR_FRONTEND_STAGE5.md` (nowy).

Wszystkie procesy testowe (`Shop.Api`, `dotnet run`, `npm`, `ng serve`, Edge headless) zostały zatrzymane; porty 4200, 5143 i 9233 są wolne. Katalog tymczasowy `%TEMP%\shop-stage5-test` (baza testowa, ciasteczka, skrypty próbne, logi) oraz pliki robocze inspekcji pakietu zostały usunięte. Lokalna baza `database/shop.db` nie została zmieniona (identyczny SHA-256).
