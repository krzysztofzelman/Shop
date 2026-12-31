# Diagnostyka lokalnego uruchamiania Shop przez F5 w Visual Studio Community 2026

Data diagnostyki: 2026-12-31 (raport sporządzony 2027-01-01)
Gałąź: `feature/angular-frontend`
Zakres: wyłącznie diagnostyka lokalna. Bez zmian w kodzie, bez commitów i push, bez zmian VPS, bazy produkcyjnej, Dockera, Nginx i Cloudflare, bez usuwania Blazora, bez rozpoczynania etapu 9.

## 1. Podsumowanie wyniku

**Nie udało się odtworzyć zawieszenia („zacinania się”) interfejsu Angulara** na obecnej konfiguracji repozytorium i tej maszynie.

Wszystkie sprawdzone elementy działają zgodnie z oczekiwanym rezultatem:

- jedno F5 uruchamia `Shop.Api` na `http://localhost:5143` oraz Angulara (`ng serve`) na `http://localhost:4200`,
- przeglądarka otwierana przez Visual Studio trafia na `http://localhost:5143/`, otrzymuje `302` na `http://localhost:4200/` i renderuje aplikację,
- interfejs reaguje poprawnie (brak pętli HTTP, brak wyjątków runtime, brak długich zadań blokujących),
- Shift+F5 / Stop Debugging zatrzymuje oba procesy i zwalnia porty 4200 i 5143.

Nie wprowadzono żadnych poprawek, ponieważ nie została potwierdzona przyczyna problemu. Poniżej oddzielono **potwierdzone ustalenia** od **hipotez** wymagających dalszej weryfikacji.

## 2. Aktualna konfiguracja Visual Studio i SpaProxy

### 2.1. Solution i projekty startowe

- `Shop.slnx` zawiera projekty: `Shop.Api`, `Shop.Shared`, `Shop.Web` (Blazor), `tests/Shop.Api.Tests`. Projekt Angulara nie jest wpisany do solution.
- Lokalny, ignorowany przez git plik `Shop.slnLaunch.user` (wzorzec `*.user` w `.gitignore`) definiuje:
  - jedno stanowisko startowe o nazwie `Shop`,
  - jeden projekt: `src\Shop.Api\Shop.Api.csproj`, akcja `Start`, `DebugTarget: "http"`.
- `src/Shop.Api/Shop.Api.csproj.user` ma `ActiveDebugProfile` = `http`.
- `src/Shop.Web/Properties/launchSettings.json` nadal ma profile `http` (5107) i `https` (7008/5107), ale `Shop.Web` nie jest uruchamiany przez F5 przy powyższej konfiguracji.

### 2.2. `Shop.Api` i SpaProxy

`src/Shop.Api/Shop.Api.csproj`:

- `TargetFramework` = `net10.0`,
- `SpaRoot` = `..\Shop.Web.Angular`,
- `SpaProxyServerUrl` = `http://localhost:4200`,
- `SpaProxyLaunchCommand` = `npm start`,
- pakiet `Microsoft.AspNetCore.SpaProxy` 10.0.11.

`src/Shop.Api/Properties/launchSettings.json`:

- profil `http`: `applicationUrl = http://localhost:5143`, `launchBrowser = true`, `launchUrl = ""`,
- profil `https`: `applicationUrl = https://localhost:7104;http://localhost:5143`, `launchBrowser = true`, `launchUrl = ""`,
- oba profile ustawiają `ASPNETCORE_ENVIRONMENT=Development` oraz `ASPNETCORE_HOSTINGSTARTUPASSEMBLIES=Microsoft.AspNetCore.SpaProxy`.

Wygenerowany `spa.proxy.json` (katalogi `obj/` i `bin/`, ignorowane przez git) zawiera poprawną ścieżkę roboczą:

- `ServerUrl`: `http://localhost:4200`,
- `LaunchCommand`: `npm start`,
- `WorkingDirectory`: `D:\Dane\Projekty\Shop\src\Shop.Api\..\Shop.Web.Angular`,
- `MaxTimeoutInSeconds`: `120`,
- `KeepRunning`: `false`.

### 2.3. Frontend Angular

`src/Shop.Web.Angular/angular.json`:

- `serve` używa `@angular/build:dev-server`, `proxyConfig: proxy.conf.json`, domyślnej konfiguracji `development`,
- konfiguracja `development`: `optimization: false`, `extractLicenses: false`, `sourceMap: true`,
- brak jawnego `host`/`port` (przyjmuje `localhost:4200`).

`src/Shop.Web.Angular/proxy.conf.json`:

```json
{
  "/api": {
    "target": "http://localhost:5143",
    "secure": false,
    "changeOrigin": false
  }
}
```

`package.json`: `"start": "ng serve"`; Angular 21.2.x, PrimeNG 21.1.10, PrimeIcons 7.

W kodzie aplikacji jedyne wywołanie startowe to jednorazowe `GET /api/Session` w `provideAppInitializer` (`AuthService.restore()`). Nie ma pollowania ani pętli żądań; jedyny timer to pojedynczy `setTimeout` wygaszania sesji w `AuthService`.

### 2.4. Środowisko diagnostyczne

- Visual Studio Community 2026 18.13.2 (`C:\Program Files\Microsoft Visual Studio\18\Community`),
- .NET SDK 11.0.101 (projekt targetuje `net10.0`),
- Node.js 26.13.1, npm 11.20.0,
- Microsoft Edge 159 i Google Chrome 159 (domyślna przeglądarka systemu: Chrome),
- konto testowe `f5admin` tworzone wyłącznie w kopiach bazy w `%TEMP%` (`--create-admin`),

## 3. Porównanie mechanizmu F5 z projektem Warehouse

| Element | Shop | Warehouse |
|---|---|---|
| Projekt Angular w solution | brak; uruchamiany przez SpaProxy z `Shop.Api` | `Warehouse.Angular.esproj` (`Microsoft.VisualStudio.JavaScript.Sdk/1.0.7204101`) w `Warehouse.slnx` |
| Konfiguracja startowa | `Shop.slnLaunch.user` (lokalny, ignorowany) — tylko `Shop.Api`, `http` | `Warehouse.slnLaunch` — dwa projekty: `Warehouse.Api` (`http`) + `Warehouse.Angular.esproj` (`Angular + Browser`) |
| Sposób startu frontendu | `Shop.Api` (SpaProxy) uruchamia `npm start` → `ng serve` na porcie 4200 | esproj uruchamia `node scripts/visual-studio.mjs`; skrypt serwuje **zbudowany** `dist/warehouse-angular/browser` przez własny serwer HTTP na `127.0.0.1:4201` |
| Otwieranie przeglądarki | `launchBrowser: true` po stronie `Shop.Api`; VS otwiera `http://localhost:5143/` → `302` na `http://localhost:4200/` | `Warehouse.Api` ma `launchBrowser: false`; skrypt `visual-studio.mjs` sam otwiera `http://127.0.0.1:4201/dashboard` przez `rundll32 url.dll,FileProtocolHandler` po sprawdzeniu API |
| Proxy `/api` | Vite dev server: `/api` → `http://localhost:5143` | własny serwer Node w `serve-dist.mjs`: `/api/` → `http://127.0.0.1:5109` |
| Build Angulara przy F5 | dev server kompiluje na bieżąco (HMR/Vite) | `ShouldRunBuildScript=true`, `BuildCommand=npm run build`, `DisableFastUpToDateCheck=true`; build przed startem |
| Port API | 5143 | 5109 |

Wnioski z porównania:

- Oba mechanizmy są poprawne, ale różnią się rolą VS: w Shopie Angular jest dzieckiem procesu backendu (SpaProxy), w Warehouse jest osobnym projektem startowym VS, a backend nie otwiera przeglądarki.
- W Shopie konfiguracja startowa zależy od lokalnego `Shop.slnLaunch.user` (poza git); w Warehouse jest wersjonowany `Warehouse.slnLaunch`.
- Nie zmieniano niczego w kierunku przenoszenia Shopa na `.esproj`; to ewentualna decyzja na osobny etap.

## 4. Wykonane testy i wyniki (potwierdzone ustalenia)

### 4.1. Build

- `dotnet build src\Shop.Api\Shop.Api.csproj -c Debug` — sukces, 0 błędów, czas ~2,3 s.

### 4.2. Start przez `dotnet run --launch-profile http` (izolowana baza)

Baza: `%TEMP%\shop-f5-test\shop-test.db`.

- `Shop.Api` nasłuchiwał na `127.0.0.1:5143` oraz `[::1]:5143`.
- Angular dev server nasłuchiwał na `[::1]:4200`.
- Drzewo procesów: `cmd → npm start → cmd → ng serve → node`.
- `GET http://localhost:5143/` → `302 Found`, `Location: http://localhost:4200`.
- `GET http://localhost:4200/` → `200` (~1,9 ms).
- `GET http://localhost:4200/api/Session` → `401` (~57 ms, oczekiwane bez sesji).
- `GET http://localhost:4200/api/Product` → `401` (~4 ms).

### 4.3. Test w Edge headless (CDP) — strona główna

Wejście od `http://localhost:5143/`:

- przekierowanie na `http://localhost:4200/`,
- tytuł `Shop — panel sklepu`, `app-root` ~9,4 tys. znaków HTML,
- `DOMContentLoaded`/`load` ~130 ms (ciepły cache),
- 59 żądań zasobów, wszystkie `200`, brak `loadingFailed`,
- konsola: tylko `[vite] connecting...`, `[vite] connected.`, `Angular is running in development mode.`,
- brak wyjątków runtime,
- 1 żądanie `GET /api/Session` → `401` (oczekiwane),
- **0 żądań HTTP w 4 s bezczynności**,
- pętla zdarzeń: 60 próbek, średnio ~62 ms, maks. ~63 ms przy sondzie `setTimeout(50)` — brak blokad >200 ms.

### 4.4. Przepływ logowania i widoków

Konta testowe wyłącznie w kopiach bazy. Wyniki:

- logowanie: `POST /api/Session` → `204`, `GET /api/Session` → `200`,
- lista produktów, zamówienia, szczegóły zamówienia (3 pozycje, suma `789,84 zł`),
- na kopii lokalnej bazy (`realcopy.db`): 7 produktów, 1 zamówienie, 7 wierszy w tabeli produktów,
- w Edge headless i Chrome headless: brak wyjątków, brak błędów konsoli,
- 0 żądań w 4 s bezczynności na `/products` i `/orders`,
- czasy odpowiedzi API przez proxy: 4–50 ms,
- interakcje (z celowymi pauzami skryptu 300–900 ms): motyw, wyszukiwanie „Laptop” (2 wyniki), czyszczenie, otwarcie i anulowanie potwierdzenia usunięcia, menu użytkownika, nawigacja do zamówień i szczegółów — bez zawieszeń/błędów,
- mierzone opóźnienie pętli zdarzeń podczas widoków: maks. 64–66 ms, 0 próbek >200 ms.

Uwaga: w teście interakcji dwa elementy nie zostały potwierdzone z powodu błędnego selektora skryptu: rozwinięcie listy `p-select` w szczegółach zamówienia (0 znalezionych opcji) oraz kliknięcie „Wyloguj” (strona pozostała na `/orders/1`). Nie są to błędy aplikacji, tylko nieudana automatyzacja; do ponownego sprawdzenia.

### 4.5. Wydajność renderowania (Chrome headful z GPU)

Świeży profil Chrome, okno headful, serwer uruchomiony na kopii bazy:

- załadowanie i wyrenderowanie strony: ~334 ms,
- 120 klatek `requestAnimationFrame`: średnio 6,2 ms, maks. 52,3 ms, 1 klatka >50 ms,
- konsola bez błędów.

### 4.6. Chrome z rozszerzeniami użytkownika

Świeży profil Chrome z załadowanymi rozszerzeniami z profilu użytkownika (Adblock Plus, Claude, ChatGPT) — tylko do odczytu:

- gotowość aplikacji ~272 ms,
- tytuł `Shop — panel sklepu`,
- konsola bez błędów.

### 4.7. Zimny cache Angulara/Vite

- Katalog `.angular` przemianowany czasowo na `.angular_bak` (pierwsza próba `move` zakończyła się „Odmowa dostępu”, zadziałało `ren`).
- Start od zera przez SpaProxy (bezpośrednie uruchomienie `Shop.Api.exe` z env profilu `http`):
  - pierwsze wejście na `5143` — po ~4,1 s,
  - przekierowanie na `4200` — po ~7,2 s,
  - pełna gotowość aplikacji — ~7,4 s,
  - 63 żądania, 2 nawigacje głównej ramki, brak pętli przeładowań,
  - konsola bez błędów.
- `.angular_bak` usunięto po teście; `.angular` został odtworzony przez `ng serve` (katalog ignorowany przez git).

### 4.8. Rzeczywiste F5/Stop w Visual Studio Community 2026 (DTE)

Automatyzacja `VisualStudio.DTE.18.0` z otwarciem `Shop.slnx` i `ExecuteCommand('Debug.Start')` (odpowiednik F5), z izolowaną bazą przez zmienną środowiskową:

- tryb debuggera po starcie: `3` (uruchomiony),
- porty `127.0.0.1:5143` i `[::1]:4200` nasłuchują,
- procesy: `Shop.Api.exe → cmd "npm.cmd" start → ... → node ng serve`,
- przeglądarka otwierana przez VS łączyła się z `[::1]:4200`,
- w trakcie sesji debuggera testy CDP: `GET /api/Session` → `401` w ~4,3 ms, widoki produktów/zamówień/szczegółów działają, opóźnienia pętli zdarzeń maks. 64–65 ms, brak wyjątków,
- `Debug.StopDebugging` (odpowiednik Shift+F5): tryb `1` (zatrzymany), brak procesów `Shop.Api` i `ng serve`, brak gniazd `LISTENING` na 4200/5143 (pozostały tylko `TIME_WAIT`/`FIN_WAIT_2`).
- W pliku sesji Chrome (`Session_*`) znaleziono karty otwarte przez VS o tytule `Shop — panel sklepu` z historią `http://localhost:5143/` → `http://localhost:4200/` — potwierdza to poprawne załadowanie aplikacji w prawdziwej przeglądarce otwartej przez F5.

Dodatkowo:

- Bezpośrednie zabicie `Shop.Api.exe` (`taskkill /F /PID`, bez `/T`) również nie pozostawiło procesów potomnych ani nasłuchu na 4200/5143 (sprawdzone po 3 s).
- Instancja `devenv.exe` uruchomiona na potrzeby diagnostyki została zamknięta; przed testami VS nie był uruchomiony.

### 4.9. Stan bazy i repozytorium

- `database/shop.db` — SHA-256 przed i po diagnostyce identyczny: `44b60f549668dc984297fdcff802927123b277ce8e5c66c885ae912c85e6ea2d`.
- W testach używano wyłącznie kopii baz w `%TEMP%\shop-f5-test` (usunięte po zakończeniu).
- `git status --short` przed utworzeniem tego raportu: brak zmian w plikach śledzonych.

## 5. Zaobserwowane błędy i nieudane próby

Brak zaobserwowanych błędów aplikacji, które mogłyby tłumaczyć zacinanie. Wystąpiły wyłącznie problemy narzędziowe/błędy samych prób diagnostycznych:

1. **Bezpośrednie uruchomienie `Shop.Api.exe` z katalogu repozytorium** (zamiast `src\Shop.Api`) zakończyło się wyjątkiem `InvalidOperationException: Auth:AllowedOrigins must contain at least one allowed origin` — aplikacja nie znalazła `appsettings.json` w niewłaściwym content root. Po uruchomieniu z `src\Shop.Api` start był poprawny. Nie jest to błąd ścieżki F5 (VS ustawia właściwy content root).
2. **Pierwsza kopia bazy do testów** powstała jako pusty schemat (błąd polecenia kopiowania/skopiowania przed utworzeniem stanu), co dało 0 produktów; poprawiono przez ponowne skopiowanie `database/shop.db` do `realcopy.db`.
3. **Pierwszy skrypt CDP do logowania** próbował wypełnić pola formularza na stronie głównej (brak inputów) i zwrócił `Illegal invocation`; poprawiono nawigację na `/login`.
4. **Próba `move .angular`** zakończyła się „Odmowa dostępu” (prawdopodobnie otwarty uchwyt); użyto `ren` w katalogu projektu.
5. **Odczyt paneli Output Window przez COM** zwrócił `PANE_COUNT: 0` — ograniczenie automatyzacji DTE, nie komunikat VS; logi wyjściowe Visual Studio nie zostały przechwycone.
6. **Polecenia pomocnicze PowerShell** z zagnieżdżonymi cudzysłowami miały błędy składni — poprawiane na bieżąco, bez wpływu na aplikację.
7. **`timeout` w powłokach działających w tle** wypisywał `ERROR: Input redirection is not supported...` — artefakt przekierowanego stdin powłoki narzędzia, nie aplikacji.
8. **Kontrola `p-select` i wylogowania w skrypcie interakcji** nie potwierdziła tych dwóch akcji (błędny selektor/kliknięcie) — do zweryfikowania ręcznie lub poprawionym skryptem.
9. **Wcześniejsze ślady w Chrome**: w pliku sesji z 22:20 widoczne były karty Shopa z tytułem „Shop”; w późniejszych sesjach (po testach F5) tytuły były pełne: „Shop — panel sklepu”. Nie ustalono, czy karty z 22:20 były efektem wcześniejszego, innego stanu konfiguracji.

## 6. Stan procesów, portów i komunikacji Angular–API (stan końcowy)

Po zakończeniu diagnostyki:

- porty 4200 i 5143 — wolne (brak `LISTENING`),
- brak procesów `Shop.Api.exe`, `ng serve`, `npm start` oraz `devenv.exe` uruchomionych na potrzeby testów,
- brak zmian w plikach źródłowych i konfiguracyjnych śledzonych przez git,
- baza `database/shop.db` niezmieniona,
- pliki tymczasowe `%TEMP%\shop-f5-test` oraz skrypty diagnostyczne w `.qwen/tmp/...` usunięte.

Potwierdzona komunikacja:

- przeglądarka → `http://localhost:5143/` → `302` → `http://localhost:4200/`,
- Angular → `/api/...` na `4200` → Vite proxy → `http://localhost:5143` → `Shop.Api`,
- odpowiedzi: `401` dla braku sesji (oczekiwane), `204` logowanie, `200` dane,
- brak `ECONNREFUSED` i brak błędów proxy w testach z uruchomionym backendem.

## 7. Potencjalne przyczyny zacinania interfejsu — HIPOTEZY (niepotwierdzone)

Poniższe punkty są **hipotezami**, których nie udało się potwierdzić w tej diagnostyce. Nie należy ich traktować jako ustalonej przyczyny.

1. **Osierocony/stary proces `ng serve` na porcie 4200 przed F5.** SpaProxy traktuje odpowiadający serwer na 4200 jako gotowy i nie uruchamia nowego Angulara. Stary serwer (np. z poprzedniej sesji, innej ścieżki lub nieaktualnego bundla) mógłby powodować dziwne zachowanie UI. W obecnych testach nie stwierdzono zalegających procesów; Shift+F5 i zabicie `Shop.Api.exe` nie zostawiały dzieci.
2. **Stare karty Shopa w Chrome.** W sesji Chrome znajdowały się karty `localhost:4200/5143` z wcześniejszych prób; każde F5 otwiera kolejną kartę. Stara karta z martwym serwerem/HMR mogła sprawiać wrażenie „zamarzniętej”. Nie potwierdzono wpływu na nową kartę; bieżące karty F5 ładowały się poprawnie, CPU Chrome bezczynne.
3. **Pozostałości wielu projektów startowych (Shop.Api + Shop.Web / Blazor).** Do etapu 6 lokalny `Shop.slnLaunch.user` mógł wskazywać wiele projektów; obecnie wskazuje tylko `Shop.Api`. Jeśli Visual Studio miało otwarte stare ustawienia w pamięci (przed zmianą pliku), F5 mogło uruchamiać też Blazora. Nie odtworzono z tym stanem samego zacinania Angulara; obecna konfiguracja uruchamia tylko `Shop.Api`.
4. **Wrażenie zawieszenia przez zimny start.** Zimny cache Vite/Angulara daje ~7,4 s do gotowości (pierwsze wejście na 5143 ~4,1 s, przekierowanie ~7,2 s). Po załadowaniu UI jest responsywne; nie jest to trwałe zacinanie, ale może być odbierane jako „długie zawieszenie” przy pierwszym F5.
5. **Problem po stronie konkretnego profilu/przeglądarki użytkownika.** Przebadano świeże profile Edge/Chrome, Chrome headful z GPU oraz świeży profil z rozszerzeniami ABP/Claude/ChatGPT — wszystkie działały. Nie zbadano bezpośrednio pełnego, działającego profilu Chrome użytkownika (m.in. ustawienia DevTools, „Pause on exceptions”, cache, ewentualne nietypowe rozszerzenia).
6. **Chwilowa niedostępność API w momencie startu.** `provideAppInitializer` czeka na `GET /api/Session` przed bootstrapem; gdyby żądanie do API nie odpowiadało (np. zawieszone proxy/backend pod debuggerem), aplikacja nie wyrenderowałaby się. W testach (także pod debuggerem) żądanie odpowiadało w ~4–57 ms, a `loadSession()` obsługuje błąd HTTP i przechodzi do stanu anonimowego.
7. **Czynnik zewnętrzny: antywirus, obciążenie dysku/CPU, ustawienia VS.** Nie zaobserwowano spowolnień w testach; nie wykluczono wpływu konfiguracji VS/rozszerzeń na innej sesji.
8. **IPv6 vs IPv4 dla `localhost`.** Angular dev server nasłuchuje tylko na `[::1]:4200`, Kestrel na obu stosach. Na tej maszynie Node, Edge i Chrome poprawnie łączyły się z `::1`; nie wykluczono problemu na innym środowisku, ale nie jest to przyczyna zaobserwowana tutaj.
9. **Błąd aplikacji (pętla żądań, pętla change detection, zablokowany render).** Nie znaleziono takiego błędu: brak pollowania w kodzie, 0 żądań bezczynności, brak długich zadań, niskie czasy klatek i reakcji na interakcje.

## 8. Kwestie wymagające dodatkowej weryfikacji

1. **Dokładny opis objawu użytkownika**: czy strona w ogóle nie reaguje na kliknięcia, pokazuje pusty ekran/loader, czy tylko klatkuje/przewijanie jest wolne; czy dzieje się to przed czy po zalogowaniu; czy zawsze, czy losowo.
2. **Czy objaw dotyczy karty otwartej automatycznie przez F5**, czy również po ręcznym otwarciu `http://localhost:4200/` i odświeżeniu; czy ustępuje po zamknięciu wszystkich starych kart Shopa i restarcie VS.
3. **Zawartość konsoli i zakładki Network w karcie z problemem**: błędy, żądania `pending`, powtarzające się `/api/Session`, czas odpowiedzi, ewentualne błędy HMR/Vite.
4. **Sprawdzenie portu 4200 przed F5** (czy nie działa stary `ng serve`) oraz po Shift+F5 (czy oba procesy zniknęły).
5. **Test na świeżym profilu przeglądarki / w trybie incognito** oraz z wyłączonymi rozszerzeniami, a potem na profilu używanym na co dzień.
6. **Test profilu `https` w VS** (`https://localhost:7104` → przekierowanie na 4200) i `Ctrl+F5` — nie były testowane osobno w tej diagnostyce.
7. **Dokończenie testów interakcji**: rozwinięcie `p-select` i wybór produktu w szczegółach zamówienia, pełne wylogowanie, dodanie/edycja/usunięcie produktu przez UI (operacje zapisu) — w tej sesji testy zapisu przez UI nie zostały wykonane (tylko wcześniejsze etapy/testy backendu).
8. **Ewentualne przeniesienie konfiguracji F5 do wersjonowanego pliku** (np. `Shop.slnLaunch` lub model `.esproj` jak w Warehouse) — do decyzji w osobnym zadaniu; obecnie `Shop.slnLaunch.user` jest lokalny i ignorowany przez git.
9. **Porównanie z Warehouse w praktyce** (jego F5 na tej maszynie) — na podstawie plików konfiguracyjnych; nie uruchamiano Warehouse w tej diagnostyce.

## 9. Lista zmienionych plików

### Pliki śledzone przez git

- **Brak zmian** w istniejących plikach źródłowych i konfiguracyjnych.
- Dodany wyłącznie ten raport: `SHOP_F5_DIAGNOSTICS.md` (nowy plik, niezacommitowany).

### Pliki lokalne / generowane (ignorowane przez git, nie są zmianami w kodzie)

- `src/Shop.Web.Angular/.angular/` — cache odtworzony podczas testu zimnego startu (katalog ignorowany); tymczasowy `.angular_bak/` usunięty,
- `src/Shop.Api/bin/Debug/net10.0/` i `obj/Debug/net10.0/` — artefakty budowania, w tym wygenerowany `spa.proxy.json` (ignorowane),
- `.vs/` — pliki stanu Visual Studio zaktualizowane przez otwarcie solution w automatyzacji (ignorowane),
- `%TEMP%\shop-f5-test\` — kopie baz, logi i skrypty tymczasowe, usunięte,
- `.qwen/tmp/...` — skrypty diagnostyczne CDP/PowerShell, usunięte,
- `Shop.slnLaunch.user` — istniał przed diagnostyką, nie był modyfikowany w tej sesji (lokalny, ignorowany przez git).

Nie wykonano commitów ani push.

## 10. Zalecenia dotyczące dalszej diagnostyki

1. **Najpierw zebrać precyzyjny opis reprodukcji** (odpowiedzi na punkty z sekcji 8.1–8.3). Bez tego każda zmiana konfiguracji byłaby zgadywaniem.
2. Przy pierwszym wystąpieniu problemu:
   - sprawdzić `netstat -ano | findstr ":4200 :5143"` i listę procesów `node`/`Shop.Api` (czy nie ma starego `ng serve`),
   - otworzyć DevTools w karcie z problemem: Console (błędy), Network (żądania `pending`, powtarzające się `/api/Session`, czasy), Performance (długie zadania),
   - zanotować, czy problem dotyczy karty otwartej przez F5, czy każdej nowej karty.
3. Przed kolejnym testem zamknąć wszystkie stare karty `localhost:4200/5143`, zrestartować Visual Studio (żeby wczytało aktualny `Shop.slnLaunch.user`), upewnić się, że w Solution Explorerze jako startowy jest tylko `Shop.Api` z profilem `http`.
4. Porównać zachowanie na czystym profilu Chrome/Edge (incognito) — wykluczy to rozszerzenia i stan profilu.
5. Jeśli problem się powtórzy, spróbować tymczasowo uruchomić frontend ręcznie (`cd src\Shop.Web.Angular` → `npm start`) przy działającym API (`dotnet run --project src\Shop.Api --launch-profile http`), żeby rozdzielić problem SpaProxy/VS od problemu samego Angulara/przeglądarki.
6. Dopiero po potwierdzeniu przyczyny rozważyć zmianę konfiguracji — np. wersjonowany `Shop.slnLaunch` lub podejście `.esproj`/serwer statyczny jak w Warehouse. Nie wprowadzać takich zmian bez ustalonej przyczyny.
7. Nie używać globalnego zabijania procesów; w razie pozostałego procesu na 4200/5143 zatrzymać konkretny PID `node`/`Shop.Api`.

## 11. Status końcowy

- Problem zacinania: **nie odtworzony** na obecnej konfiguracji; nie potwierdzono przyczyny; nie wprowadzono poprawek.
- Oczekiwany rezultat (jedno F5 → backend + Angular + przeglądarka, aplikacja użyteczna, Shift+F5 zatrzymuje oba procesy) **działa w przeprowadzonych testach**.
- Baza `database/shop.db`: niezmieniona (`44b60f549668dc984297fdcff802927123b277ce8e5c66c885ae912c85e6ea2d`).
- Brak commitów i push; etap 9 nierozpoczęty.
