# Etap 6 migracji Shop na Angular — końcowy audyt przed wdrożeniem

Data: 2026-12-31
Gałąź: `feature/angular-frontend`
Zakres: audyt funkcjonalny, wizualny i techniczny frontendu Angular (`src/Shop.Web.Angular`) oraz weryfikacja integracji z backendem ASP.NET Core `.NET 10` i SQLite. Bez zmian w backendzie, Blazorze, Dockerze, Nginx, Cloudflare, konfiguracji VPS i lokalnej bazie `database/shop.db`. Bez commitów i push. Etapu 7 nie rozpoczęto.

## 1. Podsumowanie

- **Testy backendu:** `58/58` zaliczonych (`dotnet test tests/Shop.Api.Tests/Shop.Api.Tests.csproj -c Release --no-build`).
- **Testy frontendu:** `80/80` zaliczonych w 17 plikach (`ng test --watch=false`).
- **Kompilacja Release:** `dotnet build Shop.slnx -c Release` — sukces, 0 błędów i ostrzeżeń; `npm run build` — sukces, `dist/shop-web`, initial total `838,77 kB` (`179,57 kB` transfer), bez przekroczeń budżetów.
- **Test w prawdziwej przeglądarce:** Edge 159 headless + CDP na izolowanej bazie tymczasowej — **63/63 sprawdzeń zaliczonych**, 0 wyjątków runtime, 0 nieoczekiwanych błędów sieci/konsoli.
- **Lokalna baza `database/shop.db`:** nietknięta — SHA-256 przed i po audycie identyczny: `44B60F549668DC984297FDCFF802927123B277CE8E5C66C885AE912C85E6EA2D`.
- **Paritet z Blazorem:** zachowany; brak pominiętych funkcji biznesowych. Angular dodatkowo naprawia wcześniejsze problemy (walidacje, pełna lista produktów w zamówieniu, cena pozycji wyłącznie z backendu, ochrona tras, wygasanie sesji).

## 2. Porównanie funkcjonalności Angular vs Blazor

| Obszar | Blazor | Angular | Status |
| --- | --- | --- | --- |
| Strona główna | hero + kafelki Produkty/Zamówienia | hero + kafelki + panel sesji + akcje logowania | zachowane i rozwinięte |
| Logowanie | formularz `/login`, POST `api/User/Login` (legacy token) | formularz `/login`, `POST /api/Session` (cookie HttpOnly), walidacja, 429, `returnUrl`, obsługa błędów | zachowane, bezpieczniejsze |
| Wylogowanie | `POST api/User/Logout` | menu użytkownika → `DELETE /api/Session`, czyszczenie stanu i przekierowanie na `/login` | zachowane |
| Ochrona stron | warunkowe komunikaty na stronach | `authGuard` / `guestGuard` + przekierowanie `returnUrl` | zachowane, szczelniejsze |
| Produkty — lista | tabela, wyszukiwanie, stronicowanie (Next bez blokady po ostatniej stronie) | tabela, wyszukiwanie, stronicowanie z licznikiem i blokadą skrajnych stron, suma strony | zachowane + poprawki |
| Produkty — dodawanie/edycja | formularz inline, walidacja tylko w API | dialog z walidacją kliencką i błędami API, te same kolumny i wartości netto/brutto | zachowane |
| Produkty — usuwanie | bez potwierdzenia | z potwierdzeniem i nazwą produktu | zachowane, bezpieczniejsze UX |
| Zamówienia — lista | tabela ID/data | tabela ID/data + link „Szczegóły” | zachowane |
| Zamówienia — szczegóły | pozycje grupowane, suma, liczba pozycji, formularz dodawania | to samo + pełna lista produktów (opcje), walidacja ilości, cena z katalogu po stronie API | zachowane + poprawki |
| Brak strony / błąd | `NotFound`, `Error`, `ReconnectModal` | route `**` → `NotFound`, globalne handlery błędów HTTP + stany błędu z „Spróbuj ponownie” | zachowane w modelu SPA |
| Język PL/EN | `Lang` + `LangSwitch` | `TranslationService`, `html.lang`, `title`, `meta description`, tłumaczenia PrimeNG, zapis `shop.lang` | zachowane i kompletne |
| Motyw | jasny (Bootstrap) | jasny/ciemny (`app-dark`), szmaragdowy akcent, zapis `shop.theme` | zachowane |
| Układ | sidebar + topbar (Blazor) | shell + sidebar + topbar + drawer mobilny, skip-link | zachowane i responsywne |

Celowo nie odtwarzano linku zewnętrznego „About” do dokumentacji Microsoft z layoutu Blazora (element niebiznesowy, nie występuje w funkcjach aplikacji).

## 3. Weryfikacja bezpieczeństwa i sesji

Sprawdzone w kodzie, testach backendu i prawdziwej przeglądarce:

- **Logowanie:** `POST /api/Session` zwraca `204` i ustawia ciasteczko `shop_session` (`HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` w Production, `Expires`/`MaxAge` z TTL). Frontend nie zapisuje tokenu ani hasła w `localStorage`/`sessionStorage`.
- **Wylogowanie:** `DELETE /api/Session` unieważnia token w bazie, usuwa ciasteczko (po wylogowaniu liczba ciasteczek `shop_session` = 0), czyści stan lokalny i przenosi na `/login`; błąd żądania wylogowania nadal czyści stan lokalny (test jednostkowy).
- **Przywracanie sesji:** po pełnym przeładowaniu strony `GET /api/Session` przywraca `login` i `expiresAt`; `401` traktowane jako anonim.
- **Wygasanie sesji:** timer lokalny wygasza sesję 5 s przed `expiresAt` (test jednostkowy); unieważnienie tokenu po stronie serwera w trakcie aktywnej sesji skutkuje `401` → wyczyszczenie sesji, toast „Sesja wygasła…”, przekierowanie na `/login?returnUrl=...` (sprawdzone w przeglądarce).
- **Ochrona tras:** gość na `/products` trafia na `/login?returnUrl=%2Fproducts`; po zalogowaniu wraca na `returnUrl`; zewnętrzny `returnUrl` (`//evil.example`) jest odrzucany (test).
- **CSRF:** żądania modyfikujące z ciasteczkiem wymagają dozwolonego `Origin` i nagłówka `X-Requested-With: XMLHttpRequest`. W przeglądarce: `POST /api/Product` bez nagłówka → `403`, z nagłówkiem → `200`. Punkty `/api/Session` zawsze podlegają kontroli CSRF; stare `X-Token` (Blazor) pozostało kompatybilne, a równoczesne ciasteczko + `X-Token` daje `400`.
- **Kompatybilność API:** brak zmian w kontrolerach, DTO i kontraktach; ceny pozycji zamówienia są pobierane z katalogu po stronie API (frontend wysyła tylko `orderId`, `productId`, `quantity` — potwierdzone przechwyceniem żądania w przeglądarce).

## 4. Wykryte problemy i wykonane poprawki

1. **Brak `aria-label` na przycisku „poprzednia strona” paginatora PrimeNG.**
   - Przyczyna: PrimeNG 21 czyta `aria.prevPageLabel` oraz `aria.pageLabel` z tokenem `{page}`; tłumaczenie miało `previousPageLabel` i `pageLabel: 'Strona'` (bez numeru strony).
   - Poprawka: dodano `prevPageLabel`, poprawiono `pageLabel` na `Strona {page}` / `Page {page}`, dodano `jumpToPageDropdownLabel` i `jumpToPageInputLabel` w PL/EN. Zweryfikowano w DOM: „Poprzednia strona”, „Następna strona”, „Strona 1”.

2. **`meta name="description"` nie zmieniało się przy zmianie języka.**
   - Poprawka: klucze `document.description` PL/EN, aktualizacja `meta[name="description"]` w `TranslationService.applyLanguage`, test jednostkowy w `translation.service.spec.ts`.

3. **Twardo wpisany angielski `aria-label="Modules"` na kafelkach strony głównej.**
   - Poprawka: klucz `home.cardsLabel` (`Moduły` / `Modules`) i wiązanie `[attr.aria-label]`.

4. **Skip-link „Przejdź do treści” opuszczał bieżącą stronę.**
   - Przyczyna: `<a href="#main-content">` przy `<base href="/">` nawigował na `/#main-content` (strona główna) i nie przenosił fokusu.
   - Poprawka: obsługa `(click)` w `Shell.skipToContent()` z `preventDefault()`, fokusem na `#main-content` (`tabindex="-1"`) i `scrollIntoView`. Zweryfikowano: kliknięcie na `/products` pozostaje na `/products`, `location.hash` puste, `document.activeElement.id === 'main-content'`.

5. **Tabele nie miały dostępnej nazwy na właściwym elemencie `<table>`.**
   - Przyczyna: `[attr.aria-label]` lądowało na hoście `<p-table>`, a wewnętrzny `<table role="table">` był bez nazwy.
   - Poprawka: przekazanie nazwy przez PrimeNG pass-through `[pt]="{ table: { 'aria-label': ... } }"` dla listy produktów, listy zamówień i pozycji zamówienia. Zweryfikowano w DOM.

6. **Mobilny nagłówek gościa (390 px) ucinał tytuł strony do „Str…”** przez pełny przycisk „Zaloguj się” obok przełącznika języka i motywu.
   - Poprawka: na `max-width: 640px` przycisk logowania jest ikonowy (z zachowanym `aria-label="Zaloguj się"`), zmniejszono odstępy/padding topbara. Tytuł „Strona główna” mieści się w całości; widok zalogowany bez zmian (avatar ikonowy).

7. **Lokalna konfiguracja startowa Visual Studio (`Shop.slnLaunch.user`, plik ignorowany przez git) nadal uruchamiała `Shop.Api` + `Shop.Web` (Blazor).**
   - Poprawka: ustawiono pojedynczy projekt startowy `Shop.Api` z profilem `http`. Plik pozostaje lokalny (poza repozytorium); nie usunięto projektu Blazor.

8. **Nieaktualna dokumentacja frontendu:** `src/Shop.Web.Angular/README.md` opisywał moduły produktów i zamówień jako „(na razie placeholdery)” — usunięto nieaktualny dopisek.

9. **Kolor paska przeglądarki (`meta name="theme-color"`) był pozostałością palety slate `#0f172a`** — ujednolicono do `#101820` (grafitowy kolor sidebara/szmaragdowego motywu).

Poprawki nie zmieniają układu ani szmaragdowej kolorystyki; zmiana wizualna dotyczy wyłącznie kompaktowego przycisku logowania na wąskich ekranach mobilnych.

## 5. Lista zmienionych plików

Śledzone przez git (15 plików, bez commitów):

- `src/Shop.Web.Angular/src/app/core/i18n/prime-translations.ts`
- `src/Shop.Web.Angular/src/app/core/i18n/translation.service.ts`
- `src/Shop.Web.Angular/src/app/core/i18n/translation.service.spec.ts`
- `src/Shop.Web.Angular/src/app/core/i18n/translations.pl.ts`
- `src/Shop.Web.Angular/src/app/core/i18n/translations.en.ts`
- `src/Shop.Web.Angular/src/app/features/home/home-page/home-page.html`
- `src/Shop.Web.Angular/src/app/features/products/products-page/products-page.html`
- `src/Shop.Web.Angular/src/app/features/orders/orders-page/orders-page.html`
- `src/Shop.Web.Angular/src/app/features/orders/order-details-page/order-details-page.html`
- `src/Shop.Web.Angular/src/app/layout/shell/shell.ts`
- `src/Shop.Web.Angular/src/app/layout/shell/shell.html`
- `src/Shop.Web.Angular/src/app/layout/topbar/topbar.html`
- `src/Shop.Web.Angular/src/app/layout/topbar/topbar.scss`
- `src/Shop.Web.Angular/src/index.html`
- `src/Shop.Web.Angular/README.md`

Poza repozytorium (lokalne, ignorowane przez git):

- `Shop.slnLaunch.user` — pojedynczy projekt startowy `Shop.Api` (profil `http`).

Nowy plik raportu:

- `ANGULAR_FRONTEND_STAGE6.md`

Nie zmieniano: backendu (`src/Shop.Api`, `src/Shop.Shared`), Blazora (`src/Shop.Web`), Dockera, Nginx, Cloudflare, `database/shop.db`, zależności (`package.json`/`package-lock.json`, pakiety NuGet).

## 6. Wyniki testów i kompilacji

| Sprawdzenie | Wynik |
| --- | --- |
| `dotnet build Shop.slnx -c Release` | sukces, 0 błędów |
| `dotnet test tests/Shop.Api.Tests/Shop.Api.Tests.csproj -c Release --no-build` | 58/58 zaliczonych |
| `npm test -- --watch=false` (Angular 21 / Vitest) | 17 plików, 80/80 zaliczonych |
| `npm run build` | sukces, `dist/shop-web`, initial `838,77 kB` / `179,57 kB` transfer |
| Hash `database/shop.db` przed/po | identyczny (`44B60F54…5E6EA2D`) |

Wszystkie testy wykonano ponownie po poprawkach.

## 7. Weryfikacja w prawdziwej przeglądarce

Środowisko: Edge 159 (`--headless=new`, CDP), backend uruchomiony z izolowaną bazą `%TEMP%\shop-stage6-test\shop-test.db` (konto tylko w tej bazie, 12 produktów, 2 zamówienia), Angular dev server z proxy `/api` → `http://localhost:5143`. Po testach środowisko tymczasowe usunięto, porty 4200/5143/9233 zamknięte.

Wynik: **63/63 sprawdzeń PASS**, m.in.:

- **Funkcjonalność:** strona główna, logowanie z `returnUrl`, lista produktów (12 pozycji, strona 1/2, wyszukiwanie „12”, czyszczenie, stronicowanie), dodawanie/edycja/usuwanie produktu z potwierdzeniem, walidacja pustej nazwy, przeliczanie netto/brutto (np. 3 × 19,99 = 59,97 / 24,59), lista zamówień z datami `dd.MM.yyyy`, szczegóły zamówienia (grupowanie, suma), dodanie pozycji (12 produktów w wyborze, `3 × 23,75 = 71,25`, suma `93,25`, payload bez `price`), puste zamówienie, `/orders/999` i `/orders/abc` → stan „Nie znaleziono zamówienia”, nieznana trasa → 404.
- **Sesja i bezpieczeństwo:** ciasteczko `HttpOnly`, wylogowanie i ochrona tras, przywrócenie sesji po reloadzie, unieważnienie tokenu po stronie serwera → 401, toast i powrót na login z `returnUrl`, CSRF `403`/`200`, brak tokenu w storage.
- **Widok:** jasny i ciemny motyw (akcent `#059669` / `#34d399`, tła `rgb(244,246,245)` / `rgb(11,18,22)`), persystencja motywu, PL/EN (tytuł, `html lang`, `meta description`, `aria-label`, kwoty `zł` / `PLN`), brak poziomego przewijania na 1440×900 i 390×844, mobilny drawer, kompaktowy przycisk logowania bez uciętego tytułu.
- **Dostępność:** brak kontrolek bez nazwy, pól bez etykiety i duplikatów ID; paginator z polskimi `aria-label`; `aria-label` na `<table>`; skip-link działa bez opuszczania strony.
- **Konsola i sieć:** 0 wyjątków runtime, 0 błędów konsoli aplikacji; jedyne odpowiedzi ≥400 to oczekiwane `401` (sonda sesji / celowe unieważnienie), `404` (celowe `/orders/999`) i `403` (celowy test CSRF). Brak błędów proxy.
- **Obsługa błędu sieci:** po zablokowaniu `/api/Order*` strona zamówień pokazała komunikat „Brak połączenia z serwerem. Sprawdź sieć i spróbuj ponownie.” i przycisk „Spróbuj ponownie”; po odblokowaniu ponowienie załadowało dane.
- **Wygląd:** sprawdzono zrzuty ekranu (jasny/ciemny desktop, gość mobile, produkty mobile) — układ i szmaragdowa kolorystyka zachowane.

## 8. Weryfikacja uruchamiania Angular + ASP.NET Core przez Visual Studio

- Zweryfikowano profil `http` w `src/Shop.Api/Properties/launchSettings.json` (`Microsoft.AspNetCore.SpaProxy`) oraz `Shop.Api.csproj` (`SpaRoot`, `SpaProxyServerUrl=http://localhost:4200`, `SpaProxyLaunchCommand=npm start`).
- Uruchomienie `dotnet run --project src\Shop.Api -c Release --no-build --launch-profile http` (z izolowaną bazą) automatycznie uruchomiło `ng serve`: nasłuch na `4200` i `5143`, `GET http://localhost:5143/` → `302` z `Location: http://localhost:4200`, a strona Angulara zwracała `200`. Po zatrzymaniu procesu porty zostały zwolnione.
- Lokalny `Shop.slnLaunch.user` poprawiono na pojedynczy projekt startowy `Shop.Api`, więc F5/Ctrl+F5 nie uruchamia już równolegle Blazora.
- Nie kliknięto fizycznie F5 w IDE Visual Studio 2022 (na maszynie jest Visual Studio Community 2026 i Build Tools 2022 — jak w etapie 5); zweryfikowano dokładnie ten mechanizm, którego używa IDE.

## 9. Pozostałe ograniczenia

1. **Ikona podglądu hasła PrimeNG** (`p-password` z `toggleMask`) jest renderowana jako klikalny `<svg>` bez atrybutu `aria-label` i bez obsługi klawiatury (ograniczenie biblioteki PrimeNG 21). Nie zmieniano komponentu, żeby nie ingerować w wygląd logowania; klucze `auth.showPassword`/`auth.hidePassword` są przygotowane pod ewentualną poprawkę w przyszłości.
2. **Test przeglądarkowy w środowisku deweloperskim** (`ng serve` + proxy). Build produkcyjny został zbudowany, ale serwowanie `dist/shop-web` przez Nginx/Docker nie było częścią tego etapu — to zakres etapu 7.
3. **Profil `https`** nie był testowany osobno (aktywny i używany jest `http` z SpaProxy), bez zmian względem etapu 5.
4. **Komponent `feature-placeholder`** pozostał w kodzie (nieużywany od etapu 3/4); nie usuwano go, aby uniknąć zbędnego refaktoringu.
5. **`Shop.slnLaunch.user`** jest plikiem lokalnym poza git — na innym stanowisku trzeba jednorazowo ustawić pojedynczy projekt startowy `Shop.Api`.
6. **Legacy endpointy Blazora** (`api/User/Login`, `api/User/Logout`, `X-Token`) nadal działają i nie były usuwane — zgodnie z ograniczeniem „nie usuwaj Blazora”.

## 10. Ocena gotowości do etapu 7 (Docker i Nginx)

**Ocena: gotowe do rozpoczęcia etapu 7.** Frontend Angular jest kompletny funkcjonalnie wobec Blazora, przeszedł 80/80 testów jednostkowych, Release build całego rozwiązania i 58/58 testów backendu, a pełny przepływ użytkownika (w tym sesja, CSRF, błędy sieci, responsywność, motywy i PL/EN) przeszedł w prawdziwej przeglądarce bez błędów konsoli.

Do rozstrzygnięcia w etapie 7 (poza zakresem tego audytu):

- obecny `docker-compose.yml` buduje i uruchamia `src/Shop.Web/Dockerfile` (Blazor) na porcie `5107`, a Nginx (`deploy/nginx/shop.kzelman.pl.conf`) proxuje cały ruch na `127.0.0.1:5107` — potrzebny jest nowy obraz frontendu Angular (multi-stage: `node` build → `nginx` z `dist/shop-web/browser`), konfiguracja SPA fallback (`try_files ... /index.html`), proxy `/api` do `shop-api:8080` oraz decyzja o dalszym utrzymaniu Blazora;
- w środowisku produkcyjnym API wymaga `ASPNETCORE_ENVIRONMENT=Production` (ciasteczko `Secure`, `Auth:AllowedOrigins=https://shop.kzelman.pl`, `AllowedHosts` zawiera `shop-api` i `shop.kzelman.pl`) — bez zmian w tym etapie;
- statyczne zasoby Angulara mają hash w nazwach (`outputHashing: all`), należy zadbać o brak agresywnego cache dla `index.html` w Nginx;
- ewentualne usunięcie nieużywanych elementów (`feature-placeholder`) można rozważyć osobno, poza etapem 7.
