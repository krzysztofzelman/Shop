# Etap 3 migracji Shop na Angular — moduł produktów

Data: 2026-12-31
Gałąź: `feature/angular-frontend`
Punkt kontrolny: `d5f802d`
Zakres: wyłącznie moduł produktów (frontend Angular + minimalne rozszerzenie API) oraz zmiana motywu wizualnego. Bez zmian mechanizmów uwierzytelniania i CSRF, bez usuwania Blazora, bez implementacji zamówień, bez zmian Dockera, VPS i Cloudflare. Bez commitów i push.

## 1. Podsumowanie

Moduł produktów jest w pełni podłączony do ASP.NET Core API i działa na Table/PrimeNG z serwerową paginacją i wyszukiwaniem. Zachowano logikę cen netto, wartości (`quantity * price`), ceny brutto (`round(price * 1.23, 2)`) oraz sumy bieżącej strony. Wprowadzono nowy motyw: szmaragdowy akcent `#059669`, grafitowy sidebar `#101820`, jasne tło `#F4F6F5` oraz ciemny motyw z akcentem `#34D399`. Wszystkie teksty interfejsu są dostępne w PL i EN, w tym komunikaty walidacji, błędów, potwierdzenia usunięcia, paginatora i formatowanie walut.

API zostało rozszerzone wyłącznie o nagłówek `X-Total-Count` w `GET /api/Product` (oraz zabezpieczenie `page < 1` i pustego `search`), bez zmiany kształtu odpowiedzi — Blazor działa bez zmian.

## 2. Zmiany w backendzie (`Shop.Api`)

### 2.1. `src/Shop.Api/Controllers/ProductController.cs`

- `GET /api/Product`:
  - dodano zapytanie `SELECT COUNT(*) FROM Products WHERE Name LIKE @Search` i nagłówek odpowiedzi `X-Total-Count` (liczba wszystkich wyników dla danego wyszukiwania, niezależnie od strony),
  - `page < 1` jest normalizowane do `1` (zapobiega ujemnemu offsetowi),
  - `search` zabezpieczone przed `null` (`(search ?? "").Trim()`),
  - treść odpowiedzi pozostała tablicą `Product[]` (`id`, `name`, `quantity`, `price`) — pełna kompatybilność z Blazorem,
  - walidacja `POST`/`PUT` bez zmian (nadal zwraca `Name is required`, `Quantity must be greater than zero.`, `Price must be greater then zero`, zachowany istniejący zapis komunikatu).
- `POST /api/Product`, `PUT /api/Product/{id}`, `DELETE /api/Product/{id}` — bez zmian kontraktu.

### 2.2. Testy backendu

- `tests/Shop.Api.Tests/ProductTests.cs` — 10 nowych testów:
  - paginacja 12 produktów (strona 1: 10 pozycji, strona 2: 2 pozycje, `X-Total-Count = 12`),
  - filtrowanie `search` z poprawnym `X-Total-Count` (3 z 4 wyników),
  - `page=0` normalizowane do pierwszej strony,
  - brak tokenu → `401`,
  - walidacja `POST` dla pustej nazwy, samej białej spacji, ilości `0` i ceny `0` — komunikaty bez zmian,
  - pełny CRUD sesją ciasteczkową z CSRF (`POST`/`GET`/`PUT`/`DELETE`, `404` przy ponownym usunięciu),
  - kompatybilność legacy `X-Token` (odczyt z `X-Total-Count`, `PUT`, `POST`, `DELETE` bez nagłówków CSRF — jak Blazor).
- `tests/Shop.Api.Tests/ShopApiFactory.cs` — dodane pomocnicze `SeedProduct` i `CountProducts` (na izolowanej bazie tymczasowej).

## 3. Zmiany we frontendzie (`src/Shop.Web.Angular`)

### 3.1. Nowe i zmienione pliki

| Plik | Rola |
|---|---|
| `src/app/features/products/product.service.ts` | `getPaged(page, search)` (odczyt `X-Total-Count` z fallbackiem na długość listy), `create`, `update`, `delete` |
| `src/app/features/products/product-form.validators.ts` | walidatory: nazwa niepusta po trim, ilość całkowita, cena dodatnia z przecinkiem lub kropką |
| `src/app/features/products/product-form-dialog/*` | dialog PrimeNG dodawania/edycji, Reactive Forms, walidacja inline, stan zapisu, błąd serwera, responsywny (`460px`, na małych ekranach `92vw`) |
| `src/app/features/products/products-page/products-page.ts/.html/.scss` | tabela `p-table`, wyszukiwanie, paginacja serwerowa, podsumowanie strony, stany ładowania/empty/error, akcje edycji i usuwania z `p-confirmdialog` |
| `src/app/shared/utils/pricing.ts` | `PRODUCT_PAGE_SIZE = 10`, `GROSS_TAX_RATE = 1.23`, `lineTotal`, `grossPrice`, `pageTotal`, `roundMoney`, `formatMoney`, `parsePriceInput` |
| `src/app/shared/models/product.model.ts` | dodany `ProductPage { items, total }` |
| `src/app/core/config/app-config.ts` | dodany endpoint `products: '/api/Product'` |
| `src/app/app.config.ts` | nowa paleta główna (szmaragd `500: #059669`, `400: #34D399`), rejestracja `ConfirmationService` |
| `src/app/core/i18n/translations.pl.ts` / `.en.ts` | pełny zestaw kluczy modułu produktów PL/EN (usunięte klucze „coming soon”) |
| `src/styles.scss` | nowa paleta jasna/ciemna (`#F4F6F5`, `#101820`, `#059669`, `#34D399`), utility `.sr-only` |
| `src/app/layout/sidebar/sidebar.scss` | akcent sidebaru na zielony (`--app-sidebar-accent`), kontrast napisu logo (`--app-on-accent`) |

### 3.2. Funkcjonalność modułu

- **Lista produktów**: `p-table` (`TableModule` — w PrimeNG 21 `Table` nie jest standalone) z ładowaniem serwerowym (`[lazy]="true"`, `[totalRecords]`, `[loading]`).
- **Kolumny**: ID, Nazwa, Ilość, Cena netto, Wartość netto, Cena brutto, Akcje.
- **Logika kwot**: wartości liczone przez `pricing.ts`; cena brutto to cena jednostkowa brutto `round(price * 1.23, 2)` (jak w Blazorze), wartość wiersza `quantity * price`, suma strony z bieżących pozycji. Formatowanie kwot zależne od języka: `12,50 zł` (PL) / `12.50 PLN` (EN).
- **Wyszukiwanie**: formularz z `FormsModule` (`ngSubmit`) — przycisk „Szukaj”, Enter, przycisk „Wyczyść”; wyszukiwanie po stronie serwera i powrót na stronę 1. W trakcie testu E2E wykryto i naprawiono brak podpięcia `NgForm` (kliknięcie powodowało przeładowanie strony zamiast zapytania).
- **Paginacja**: serwerowa (API zwraca po 10 pozycji); licznik stron z `X-Total-Count`, raport „Strona X z Y” / „Page X of Y”; po usunięciu ostatniej pozycji na stronie następuje powrót na poprzednią stronę, a przy nieaktualnej stronie lista koryguje numer strony.
- **Dodawanie / edycja**: dialog z formularzem; walidacja klienta (nazwa wymagana po trim, ilość całkowita ≥ 1, cena dodatnia akceptująca `12,50` i `12.50`); błędy `400` z backendu mapowane na tłumaczone komunikaty PL/EN, błąd `404` przy edycji zamyka dialog i pokazuje toast; przyciski blokowane w trakcie zapisu.
- **Usuwanie**: potwierdzenie PrimeNG `ConfirmDialog` z nazwą produktu; anulowanie nic nie zmienia; po akceptacji `DELETE`, toast i odświeżenie listy.
- **Stany**: `loading` (overlay tabeli + tekst dla czytników ekranu), pusty stan z przyciskiem dodawania (osobny komunikat przy aktywnym wyszukiwaniu), błąd ładowania z komunikatem i przyciskiem „Spróbuj ponownie”.
- **PL/EN**: przełącznik języka natychmiast aktualizuje nagłówki, przyciski, komunikaty walidacji, paginator, potwierdzenia, toasty i formatowanie walut (bez przeładowania strony).
- **Bezpieczeństwo**: bez zmian — brak tokenu w JS/`localStorage`, sesja w ciasteczku HttpOnly, `csrfInterceptor` dodaje `X-Requested-With` do `POST`/`PUT`/`DELETE`, `authInterceptor` obsługuje `401/403/429`, `authGuard` chroni trasę `/products`.

### 3.3. Wygląd

- Akcent główny zmieniony z niebieskiego na szmaragdowy `#059669` (PrimeNG preset: skala primary z `500 = #059669`; w ciemnym motywie PrimeNG używa `primary.400 = #34D399`).
- Sidebar grafitowy `#101820` z aktywną pozycją i wskaźnikiem w zieleni.
- Jasne tło `#F4F6F5`, powierzchnie białe, stonowane obramowania i cień.
- Ciemny motyw `.app-dark` z akcentem `#34D399` (zweryfikowane tokeny PrimeNG `--p-button-primary-background` i tło `rgb(11, 18, 22)`).
- Typografia systemowa, PrimeIcons, czytelna tabela z wyrównaniem liczb do prawej, formularz w dialogu, brak gradientów, emoji i fikcyjnych statystyk.
- Responsywność: zawijany toolbar, tabela z poziomym przewijaniem, hamburger w topbarze na wąskich ekranach, dialog dopasowujący się do szerokości ekranu.

## 4. Testy i weryfikacja

### 4.1. Backend — build i testy

```
dotnet build Shop.slnx -c Release
```
Wynik: **sukces** (Shop.Shared, Shop.Api, Shop.Web, Shop.Api.Tests; 0 błędów, 0 ostrzeżeń).

```
dotnet test tests\Shop.Api.Tests\Shop.Api.Tests.csproj -c Release --logger "console;verbosity=minimal"
```
Wynik: **40/40 testów zaliczonych** (0 niepowodzeń, 0 pominiętych, ~4,6 s). Wszystkie testy działają na bazach tymczasowych `%TEMP%\shop-api-tests\<guid>\shop-test.db`.

### 4.2. Frontend — testy jednostkowe

```
npm test -- --watch=false
```
Wynik: **13 plików, 59/59 testów zaliczonych** (0 niepowodzeń, ~4 s). Nowe testy:

| Plik | Liczba | Zakres |
|---|---:|---|
| `features/products/product.service.spec.ts` | 3 | parametry żądania, `X-Total-Count`, fallback licznika, `POST`/`PUT`/`DELETE` |
| `features/products/product-form-dialog/product-form-dialog.spec.ts` | 5 | walidacja, przecinek w cenie, trim nazwy, ilość całkowita, cena > 0, wypełnianie przy edycji, blokada podczas zapisu |
| `features/products/products-page/products-page.spec.ts` | 12 | ładowanie i render wartości/brutto/sumy, wyszukiwanie (także submit z DOM), paginacja, empty state, błąd + retry, dodawanie, edycja, błąd walidacji backendu, potwierdzenie usuwania, PL/EN, przekazanie produktu do dialogu |
| `shared/utils/pricing.spec.ts` | 3 | formuły netto/brutto/sumy, formatowanie PL/EN, parsowanie cen |

### 4.3. Frontend — build produkcyjny

```
npm run build
```
Wynik: **sukces**, katalog `src\Shop.Web.Angular\dist\shop-web\browser`:

- initial total: **835,31 kB** (182,28 kB transfer), bez ostrzeżeń budżetowych,
- lazy `products-page`: 482,67 kB (84,07 kB transfer) — moduł ładowany dopiero po wejściu na `/products`,
- lazy `orders-page`: 2,28 kB.

### 4.4. Rzeczywisty test przeglądarkowy (headless Edge + CDP)

Środowisko: API na izolowanej bazie tymczasowej `%TEMP%\shop-angular-stage3-test\shop-test.db` (konto `stage3admin` utworzone tylko w tej bazie), dev server Angular na `http://localhost:4200`, test przez CDP z prawdziwymi interakcjami DOM. Katalog tymczasowy i profile przeglądarki usunięte po teście.

Wynik: **wszystkie sprawdzenia przeszły**:

- wejście na `/products` bez sesji → przekierowanie na `/login?returnUrl=%2Fproducts` z komunikatem o konieczności logowania,
- logowanie przez formularz → strona produktów z pustym stanem,
- kolory jasnego motywu: tło `#f4f6f5`, akcent `#059669`, sidebar `rgb(16, 24, 32)`, przycisk główny `rgb(5, 150, 105)`,
- otwarcie dialogu „Dodaj produkt”, walidacja pustej nazwy („Nazwa jest wymagana.”, dialog pozostaje otwarty),
- dodanie produktu `Produkt testowy A`, ilość 2, cena `12,50`: wiersz pokazuje `25,00 zł` (netto) i `15,38 zł` (brutto), toast „Produkt został dodany.”,
- dołożenie 11 produktów przez sesję przeglądarki → 12 pozycji, strona 1 pokazuje 10 wierszy i „Strona 1 z 2”,
- przejście na stronę 2 (2 wiersze: Pozycja 11 i 12) i powrót na stronę 1,
- wyszukiwanie serwerowe po `testowy` → 1 wiersz i licznik 1; wyczyszczenie → powrót do 12,
- edycja przez dialog (prefill `Produkt testowy A`, 2, `12.5`), zmiana na `Produkt testowy B`, 3, `19,99` → `59,97 zł` netto, `24,59 zł` brutto, toast aktualizacji,
- usuwanie: potwierdzenie z nazwą produktu, anulowanie nie usuwa, akceptacja usuwa produkt, licznik spada do 11, toast usunięcia,
- przełączenie na EN: `Add product`, `Net price`, `Gross price`, `Products: 11`, `Page 1 of 2`, kwoty w `PLN`; powrót do PL,
- przełączenie na ciemny motyw: `.app-dark`, akcent `#34D399`, przycisk główny `rgb(52, 211, 153)`, tło `rgb(11, 18, 22)`, powrót do jasnego,
- widok mobilny 390×844: widoczny hamburger, tabela przewijalna poziomo,
- konsola: **0 błędów Angulara/runtime** (tylko informacyjne komunikaty Vite i trybu developerskiego).

Zrzuty ekranu z testu (jasny widok listy, dialog formularza, ciemny motyw) zostały obejrzane i potwierdziły poprawny układ, kontrast oraz brak gradientów i artefaktów; pliki tymczasowe usunięto po weryfikacji.

### 4.5. Lokalna baza `database/shop.db`

- **Hash SHA-256 przed rozpoczęciem prac/testów:** `a9accddff84cb33c5d109fc39af2ec8eddcdde820e34ed82e3483983afbb42a8` (28 672 B).
- **Hash SHA-256 po testach backendu, testach frontendu, buildzie i teście przeglądarkowym:** `a9accddff84cb33c5d109fc39af2ec8eddcdde820e34ed82e3483983afbb42a8` — **identyczny**.
- W katalogu `database/` nadal tylko `body.json` i `shop.db` (bez plików `-wal`/`-shm`/`-journal`).

## 5. Napotkane problemy

1. **Formularz wyszukiwania przeładowywał stronę** — pierwsza wersja `<form (ngSubmit)>` nie miała zaimportowanego `FormsModule`, więc `ngSubmit` nie był obsługiwany i kliknięcie „Szukaj” wywoływało domyślne wysłanie formularza. Wykryte przez test E2E; naprawione przez dodanie `FormsModule` do importów `ProductsPage` i pokryte testem jednostkowym `submits the search form from the DOM without reloading the page`.
2. **Testy strony z `ConfirmDialog`** — podmiana `ConfirmationService` na obiekt mock bez observables powodowała błąd inicjalizacji `ConfirmDialog`; w testach użyto prawdziwego serwisu z `vi.spyOn(confirm)` (bez zmian w kodzie produkcyjnym).
3. **Asercje koloru w ciemnym motywie** — `getComputedStyle` tuż po dodaniu klasy `.app-dark` zwracał jeszcze kolor sprzed animacji przejścia (0,2 s); test poczekał na zakończenie przejścia. Tokeny PrimeNG (`--p-primary-color`, `--p-button-primary-background`) faktycznie zmieniają się na `#34D399`.
4. **Wielkie litery w nagłówkach tabeli** — CSS `text-transform: uppercase` sprawia, że `innerText` zwraca `NET PRICE`; była to kwestia asercji testu, nie UI.

## 6. Uwagi i ograniczenia

- Rozmiar strony jest stały i wynosi 10 (kontrakt istniejącego API); nie dodawano parametru `pageSize` ani `GET /api/Product/{id}` — to nie było niezbędne w tym etapie, a API rozszerzono tylko o `X-Total-Count` i normalizację `page`.
- `p-inputnumber` w PrimeNG 21 nie ma wejść `min`/`max` — ograniczenia ilości (`≥ 1`, liczba całkowita) i ceny (`> 0`, format z przecinkiem/kropką) egzekwują walidatory Angulara oraz backend.
- Nazwa produktu jest przycinana (`trim`) po stronie formularza przed wysłaniem; backend nadal waliduje `IsNullOrWhiteSpace`.
- Wyszukiwanie jest uruchamiane po zatwierdzeniu (przycisk/Enter) i czyszczeniu; nie dodano debounce, aby zachować przewidywalne zapytania serwerowe.
- Moduł zamówień pozostał bez zmian (ekran „w przygotowaniu”); klucze `orders.comingSoon*` zachowane.
- `npm audit` nie był ponownie uruchamiany (brak zmian w zależnościach); wcześniejszy wynik z etapu 2 bez zmian.

## 7. Status repozytorium

Brak commitów, push, zmian w VPS/Docker/Cloudflare, brak zmian w `Shop.Web` (Blazor) i mechanizmach uwierzytelniania/CSRF. Zmiany robocze:

- `src/Shop.Api/Controllers/ProductController.cs`,
- `tests/Shop.Api.Tests/ShopApiFactory.cs`, `tests/Shop.Api.Tests/ProductTests.cs`,
- `src/Shop.Web.Angular/src/app/app.config.ts`, `core/config/app-config.ts`, `core/i18n/translations.pl.ts`, `core/i18n/translations.en.ts`, `styles.scss`, `layout/sidebar/sidebar.scss`,
- `src/Shop.Web.Angular/src/app/shared/models/product.model.ts`, `shared/utils/pricing.ts`, `shared/utils/pricing.spec.ts`,
- `src/Shop.Web.Angular/src/app/features/products/` (serwis, walidatory, dialog, strona, testy),
- `ANGULAR_FRONTEND_STAGE3.md` (ten raport).
