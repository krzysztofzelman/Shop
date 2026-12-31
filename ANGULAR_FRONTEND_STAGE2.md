# Etap 2 migracji Shopa na Angular — frontend

Data: 2026-12-31  
Gałąź: `feature/angular-frontend`  
Punkt kontrolny: `b1c2e23`  
Zakres: nowy frontend w `src/Shop.Web.Angular` (Angular 21 + PrimeNG 21), bez zmian w Blazorze, logice biznesowej backendu, lokalnej bazie, Dockerze na VPS, Nginx i Cloudflare. Nie wykonano commitów ani push.

## Wersje zależności

| Pakiet | Wersja |
|---|---:|
| Node.js / npm | 26.13.1 / 11.20.0 |
| `@angular/core`, `@angular/common`, `@angular/compiler`, `@angular/forms`, `@angular/platform-browser`, `@angular/router` | 21.2.28 |
| `@angular/cli`, `@angular/build` | 21.2.34 |
| `@angular/compiler-cli` | 21.2.28 |
| TypeScript | 5.9.3 |
| PrimeNG | 21.1.10 |
| `@primeuix/themes` (Aura + custom preset) | 2.0.3 |
| PrimeIcons | 7.0.0 |
| RxJS | 7.8.2 |
| Vitest / jsdom | 4.1.12 / 28.1.0 |
| Prettier | 3.10.3 |

**Dlaczego Angular 21 / PrimeNG 21, a nie 22:** PrimeNG 22.1.7 (oraz PrimeIcons 8 i PrimeUIX themes 3) są objęte licencją PrimeUI wymagającą klucza licencyjnego. Bez klucza PrimeNG 22 wypisuje ostrzeżenie w konsoli i pokazuje w aplikacji baner „Invalid PrimeUI License”. PrimeNG 21.1.10, `@primeuix/themes` 2.0.3 i PrimeIcons 7.0.0 są na licencji MIT — to najnowsza stabilna para bez banera licencyjnego, kompatybilna z Angular 21.

Konfiguracja: standalone components, change detection zoneless (bez `zone.js`), Angular Signals, `HttpClient`, Reactive Forms, SPA bez SSR, TypeScript `strict` + `strictTemplates`.

## Struktura projektu

```
src/Shop.Web.Angular/
├── angular.json, proxy.conf.json, package.json, package-lock.json, tsconfig*.json
├── scripts/start-dev.mjs          # wrapper ng serve (obejście ścieżki z '#')
├── public/favicon.svg, favicon.ico
└── src/
    ├── index.html, main.ts, styles.scss
    └── app/
        ├── app.ts/.html/.scss, app.config.ts, app.routes.ts, app.spec.ts
        ├── core/
        │   ├── auth/       # auth.service, auth.guard, auth.interceptor, csrf.interceptor, session.model
        │   ├── config/     # app-config.ts (endpointy, klucze localStorage)
        │   ├── http/       # api-error.service, api-error.model, observable-helpers, http-context.tokens
        │   ├── i18n/       # translation.service, słowniki PL/EN, tłumaczenia PrimeNG
        │   └── theme/      # theme.service (jasny/ciemny)
        ├── shared/
        │   ├── components/ # page-header, feature-placeholder
        │   ├── models/     # product, order, order-item, user (pod kolejne etapy)
        │   └── utils/      # date-format.ts
        ├── layout/
        │   ├── shell/      # sidebar + topbar + drawer mobilny + toast
        │   ├── sidebar/, topbar/, not-found/
        │   └── (nawigacja: Strona główna, Produkty, Zamówienia)
        ├── features/
        │   ├── home/home-page/
        │   ├── auth/login-page/
        │   ├── products/products-page + products.routes.ts (lazy)
        │   └── orders/orders-page + orders.routes.ts (lazy)
        └── testing/test-storage.ts
```

## Wykonane zmiany

1. **Szablon i konfiguracja**
   - Utworzono projekt Angular CLI w `src/Shop.Web.Angular` (SCSS, routing, strict, zoneless, Vitest, bez SSR).
   - `proxy.conf.json`: `/api` → `http://localhost:5143`, `changeOrigin: false`; podpięty w `angular.json` w konfiguracji `serve`.
   - W `angular.json` dodano `primeicons.css` przed `styles.scss`, budżety produkcyjne (initial 1 MB / 1.5 MB, style komponentów 6 kB / 10 kB).
   - `tsconfig.json`: `strict: true`, `strictTemplates: true`.
   - `index.html` / `styles.scss`: `lang="pl"`, favicon SVG, systemowa typografia, zmienne CSS jasnego/ciemnego motywu.

2. **Layout i wygląd**
   - Shell biznesowy: stały sidebar na desktopie (brand „S”, nawigacja, aktywna pozycja z akcentem), topbar (tytuł strony, przełącznik języka PL/EN, przełącznik motywu słonce/księżyc, menu użytkownika lub przycisk logowania), responsywny drawer PrimeNG na wąskich ekranach, stopka, skip-link, `<p-toast>`.
   - Paleta: slate/niebieski akcent, powierzchnie i obramowania przez zmienne CSS; brak gradientów i emoji; ikony PrimeIcons.
   - Motyw jasny/ciemny: `ThemeService` przełącza klasę `.app-dark` na `<html>`, zapisuje wybór w `localStorage` (`shop.theme`) i współpracuje z `darkModeSelector: '.app-dark'` w PrimeNG.

3. **Strony (bez fikcyjnych danych biznesowych)**
   - Strona główna: hero z opisem, przyciski akcji zależne od sesji, kafelki Produkty/Zamówienia, karta „Bieżąca sesja” pokazująca prawdziwy stan (`auth.status()`, login, czas wygaśnięcia) i nota o ciasteczku HttpOnly.
   - Logowanie: Reactive Forms (login + hasło wymagane), `p-password` z `toggleMask`, `p-button`, komunikaty walidacji i błędów inline (`p-message`), obsługa błędów 400/401/403/429/0, bezpieczny `returnUrl` (tylko ścieżki zaczynające się od `/`, odrzucane `//…`), przekierowanie po zalogowaniu na `returnUrl` lub `/products`.
   - Produkty i Zamówienia: osobne routy lazy z `canActivate: [authGuard]`, na razie ekrany „Moduł w przygotowaniu” (żadnych przykładowych rekordów).
   - 404 wewnątrz shella z tłumaczonym komunikatem i powrotem na stronę główną.

4. **Sesja, logowanie, wylogowanie (`/api/Session`)**
   - `AuthService`: sygnały `status` (`unknown`/`authenticated`/`anonymous`), `loginName`, `expiresAt`, `isAuthenticated`.
   - Start aplikacji: `provideAppInitializer` wywołuje `GET /api/Session` (sprawdzenie sesji przed aktywacją tras); 401/niepowodzenie → stan `anonymous`.
   - `login()`: `POST /api/Session` z `{ login, password }`, następnie `GET /api/Session` po dane sesji; sukces → toast, stan authenticated, harmonogram wygaśnięcia.
   - `logout()`: `DELETE /api/Session`; lokalny stan jest czyszczony nawet przy błędzie serwera, toast, przejście na `/login`.
   - Lokalny timer wygaśnięcia (`expiresAt` minus 5 s) czyści sesję, pokazuje toast i przekierowuje na `/login?returnUrl=…`.
   - Żadne tokeny ani hasła nie są zapisywane w `localStorage`/`sessionStorage`; przechowywane są wyłącznie preferencje `shop.lang` i `shop.theme`. Nagłówek `X-Token` nie jest nigdzie wysyłany.

5. **Interceptor CSRF i obsługa błędów HTTP**
   - `csrfInterceptor`: dla `POST`, `PUT`, `PATCH`, `DELETE` dodaje `X-Requested-With: XMLHttpRequest` (o ile już nie istnieje); `GET` bez tego nagłówka.
   - `authInterceptor`: dla żądań nie-cichych:
     - `401` → `AuthService.handleUnauthorized()` (czyści sesję, toast „Sesja wygasła…”, przekierowanie na `/login` z `returnUrl`, ochrona przed wielokrotnym przekierowaniem),
     - `403` → toast błędu z tłumaczonym komunikatem (uprawnienia/odrzucenie CSRF),
     - `429` → toast ostrzegawczy z liczbą sekund z nagłówka `Retry-After`.
   - Żądania sesji (`POST/GET/DELETE /api/Session`) mają kontekst `SKIP_ERROR_HANDLING`, więc błędy logowania obsługuje formularz inline (401 → „Nieprawidłowy login lub hasło.”, 400 → wymagane dane, 429 → komunikat z sekundami, 403/0/5xx przez `ApiErrorService`).
   - `authGuard` (produkty, zamówienia) → `UrlTree /login?returnUrl=…`; `guestGuard` (logowanie) → `UrlTree /products` dla zalogowanego.

6. **Języki PL/EN**
   - `TranslationService` z sygnałem języka, słownikami `translations.pl.ts` / `translations.en.ts` (spójny zestaw kluczy sprawdzany testem), interpolacją `{param}`, zapisem `shop.lang`, aktualizacją `document.documentElement.lang` i `document.title`.
   - Tłumaczenia PrimeNG (`datepicker`, `select`, `aria`, `emptyMessage` itd.) ustawiane przez `PrimeNG.setTranslation()`.
   - Przełącznik PL/EN w topbarze.

7. **Testy i narzędzia**
   - 9 plików specyfikacji, 36 testów Vitest (szczegóły niżej).
   - `src/app/testing/test-storage.ts`: pamięciowy `Storage` dla testów (Node 26 wystawia eksperymentalne globalne `localStorage`/`sessionStorage`, które w jsdom przesłaniają implementację jsdom).
   - `scripts/start-dev.mjs`: wrapper `npm start` — gdy ścieżka projektu zawiera `#` (tu: `Nauka C#`), na Windows tworzy tymczasowe mapowanie `subst` na wolną literę dysku, uruchamia `ng serve` z czystej ścieżki i usuwa mapowanie po zakończeniu.

8. **Pliki w katalogu głównym**
   - `.gitignore`: dodano `**/node_modules/`, `src/Shop.Web.Angular/.angular/`, `dist/`, `out-tsc/`, `coverage/`.
   - `.dockerignore`: dodano `**/node_modules`, `**/.angular`, `**/dist`, `**/out-tsc`, `**/coverage`.
   - `package-lock.json` pozostaje w repozytorium (nie jest ignorowany).
   - `src/Shop.Web.Angular/README.md`: zaktualizowana instrukcja uruchomienia.

## Wyniki testów i weryfikacji

### 1. Testy jednostkowe (`npm test -- --watch=false`)

Wynik: **9 plików, 36 testów — wszystkie zaliczone** (czas ~2,6 s).

| Plik | Zakres |
|---|---|
| `app.spec.ts` | tworzenie aplikacji i `<router-outlet>` |
| `core/auth/auth.service.spec.ts` (8) | restore GET 200/401, login POST + CSRF + brak `X-Token`/danych w storage, błąd logowania, logout DELETE + czyszczenie stanu także przy błędzie serwera, `handleUnauthorized`, wygaśnięcie sesji po timerze |
| `core/auth/csrf.interceptor.spec.ts` (3) | nagłówek dla POST/PUT/PATCH/DELETE, brak dla GET, zachowanie istniejącego nagłówka |
| `core/auth/auth.interceptor.spec.ts` (4) | 401 → `handleUnauthorized`, cisza dla kontekstu pomijanego, toast 403, toast 429 z `Retry-After` |
| `core/auth/auth.guard.spec.ts` (4) | `authGuard` i `guestGuard` dla zalogowanego/anonymusa + `returnUrl` |
| `core/i18n/translation.service.spec.ts` (4) | domyślny PL, zmiana na EN + interpolacja, odczyt zapisanego języka, kompletność słowników |
| `core/theme/theme.service.spec.ts` (3) | domyślny jasny, przełączanie + zapis, odczyt ciemnego |
| `core/http/api-error.service.spec.ts` (3) | mapowanie 0/401/403/404/500, 400 z treścią serwera, 429 z/bez `Retry-After` |
| `features/auth/login-page/login-page.spec.ts` (6) | render formularza, walidacja bez żądania, logowanie + `returnUrl`, błąd 401, 429 z sekundami, odrzucenie zewnętrznego `returnUrl` |

### 2. Build produkcyjny (`npm run build`)

Wynik: **sukces**, katalog wyjściowy `src/Shop.Web.Angular/dist/shop-web/browser`.

- Initial: `main` 535,08 kB (96,88 kB transfer), wspólny chunk 259,93 kB (71,86 kB), style 15,22 kB (3,02 kB), łącznie 810,86 kB (172,38 kB transfer).
- Lazy: `products-page` / `orders-page` ~0,8 kB oraz osobne chunki ich tras.
- Brak ostrzeżeń budżetowych. Pojawia się tylko ostrzeżenie Angular o braku natywnego cache JS dla Node 26 (nie wpływa na wynik) oraz ostrzeżenie Vite o znaku `#` w ścieżce.

### 3. Test dymny API na tymczasowej bazie (kontrakt HTTP)

Wykonano na izolowanej, zweryfikowanej przed startem bazie tymczasowej `%TEMP%\shop-angular-stage2-<guid>\shop-test.db` (katalog nowo utworzony, ścieżka sprawdzona jako podkatalog `%TEMP%`, nie `database/shop.db`), z kontem administracyjnym utworzonym tylko w tej bazie. Po teście katalog usunięty, proces API zatrzymany.

| Sprawdzenie | Wynik |
|---|---|
| `POST /api/Session` z obcym `Origin` | 403 |
| `POST /api/Session` bez `X-Requested-With` | 403 |
| `POST /api/Session` z `Origin: http://localhost:4200` i `X-Requested-With` | 204, puste ciało, `Set-Cookie: shop_session=…; HttpOnly; SameSite=Strict; Path=/` bez `Domain` |
| `GET /api/Session` z ciasteczkiem | 200, `{"login":"stage2admin","expiresAt":"…Z"}` |
| `GET /api/Product` z ciasteczkiem (świeża baza) | 200, `[]` |
| `POST /api/Product` z ciasteczkiem + CSRF | 200 |
| `POST /api/Product` bez `X-Requested-With` | 403 |
| `DELETE /api/Session` z CSRF | 204 |
| `GET /api/Session` po wylogowaniu | 401 |

Lokalna baza `database/shop.db` pozostała nietknięta — SHA-256 przed i po: `a9accddff84cb33c5d109fc39af2ec8eddcdde820e34ed82e3483983afbb42a8`.

### 4. Test E2E w headless Edge (dev server + proxy + API na bazie tymczasowej)

- API tymczasowe na `127.0.0.1:5143`, dev server na `localhost:4200` (uruchomiony z mapowaniem `subst` bez `#`), proxy `/api` → 401 z prawdziwego API (proxy działa).
- Headless Edge (`--headless=new --dump-dom`) załadował stronę główną: w DOM obecne „Sklep w nowoczesnym panelu”, „Produkty”, „Zamówienia”, „Zaloguj się”; brak banera „Invalid PrimeUI License” i brak błędów `NG0xxx`.
- Procesy zostały zatrzymane, a baza tymczasowa usunięta; lokalna baza nie była używana.

### 5. `npm audit`

- Zależności produkcyjne (`npm audit --omit=dev`): **0 podatności**.
- Cały zbiór (głównie dev-tooling Angular CLI/build, npm CLI, `glob`, `tar` itd.): 24 podatności (19 moderate, 5 high). Nie wykonywano `npm audit fix --force`, aby nie wymuszać skoków wersji w toolchangu.

## Instrukcja lokalnego uruchomienia

Wymagania: Node.js/npm (testowane na Node 26.13.1, npm 11.20.0), uruchomiony `Shop.Api` na porcie `5143`.

1. **Backend** — w Visual Studio otwórz rozwiązanie i uruchom `Ctrl+F5` (profil Development, `http://localhost:5143`, lokalna baza `database/shop.db`) albo w terminalu:

   ```powershell
   dotnet run --project src\Shop.Api
   ```

   Jeśli w lokalnej bazie nie ma konta do logowania, utwórz je jednorazowo (hasło przekazywane zmienną środowiskową, nie zapisuj go w repo):

   ```powershell
   $env:SHOP_ADMIN_PASSWORD = 'wybrane-haslo'
   dotnet run --project src\Shop.Api -- --create-admin --login admin
   Remove-Item Env:\SHOP_ADMIN_PASSWORD
   ```

2. **Frontend**:

   ```powershell
   cd src\Shop.Web.Angular
   npm install
   npm start
   ```

   Otwórz `http://localhost:4200/`. `npm start` uruchamia wrapper `scripts/start-dev.mjs`; przy ścieżce ze znakiem `#` automatycznie mapuje tymczasowy dysk `subst` na czas pracy serwera i sprząta po zakończeniu (`Ctrl+C`). Ręczne `ng serve` w katalogu `Nauka C#` nie zadziała poprawnie z powodu ograniczenia Vite — wtedy trzeba użyć `npm start`.

   Proxy `/api` → `http://localhost:5143` jest w `proxy.conf.json`; backend w Development musi dopuszczać `Origin: http://localhost:4200` (domyślna konfiguracja `appsettings.Development.json`).

3. **Build produkcyjny**:

   ```powershell
   npm run build
   ```

   Wynik: `src\Shop.Web.Angular\dist\shop-web\browser`.

4. **Testy**:

   ```powershell
   npm test -- --watch=false
   ```

   Testy działają bezpośrednio z katalogu repozytorium (nawet ze znakiem `#` w ścieżce) dzięki helperom opisanym niżej. W trybie watch: `npm test`.

5. **Logowanie** — wejdź na `/login` (lub kliknij „Zaloguj się” w topbarze), podaj login i hasło istniejące w lokalnej bazie. Po zalogowaniu dostępne są `/products` i `/orders` (ekrany „w przygotowaniu” do kolejnego etapu); wylogowanie z menu użytkownika w topbarze woła `DELETE /api/Session`.

## Uwagi techniczne i obejścia

- **Ścieżka z `#` (`Nauka C#`) a Vite:** Vite traktuje `#` w URL jako fragment i nie potrafi poprawnie rozwiązywać modułów z takiej ścieżki. Skutki i obejścia:
  - `ng serve` uruchamiane bezpośrednio w tej ścieżce zwraca błędy Vite (`optimized info should be defined`); `npm start` używa `scripts/start-dev.mjs` z `subst` i działa (zweryfikowane).
  - W kodzie aplikacji nie ma bezpośrednich importów runtime z `rxjs` (tylko `import type`); pierwsza wartość i opakowanie błędów interceptorów są w `core/http/observable-helpers.ts`. Dzięki temu testy Vitest działają w ścieżce z `#`. Przy kolejnych etapach albo korzystać z tych helperów, albo przenieść repozytorium do ścieżki bez `#` (zalecane długoterminowo — wtedy też `ng serve` i typowe importy RxJS działają bez obejść).
  - `ng test` wypisuje ostrzeżenie Vite o znaku `#` w ścieżce, ale testy przechodzą.
- **PrimeNG 22:** nieużywane z powodu wymaganego klucza licencyjnego i banera „Invalid PrimeUI License”; wybrano MIT-owe PrimeNG 21.1.10 + PrimeIcons 7.
- **Testy a localStorage:** Node 26 wystawia eksperymentalne globalne `localStorage`/`sessionStorage` (puste bez flagi `--localstorage-file`), które w środowisku Vitest/jsdom przesłaniają implementację jsdom. Produkcyjny kod używa `window.localStorage` (tylko `shop.lang`, `shop.theme`), a testy instalują deterministyczny pamięciowy `Storage` (`src/app/testing/test-storage.ts`).
- **Bezpieczeństwo sesji:** ciasteczko jest ustawiane wyłącznie przez backend (`HttpOnly`, `SameSite=Strict`, `Path=/`); frontend nie ma do niego dostępu z JS i nie przechowuje tokenów/haseł. `X-Requested-With` jest dodawany dla metod modyfikujących stan; backend odrzuca brak tego nagłówka (`403`). `returnUrl` jest walidowany po stronie klienta.
- **Zakres etapu:** produkty i zamówienia celowo nie mają jeszcze list/formularzy ani danych; ich endpointy nie były zmieniane. Nie tworzono Dockerfile/nginx dla frontendu (poza zakresem etapu 2).
