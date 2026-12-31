# Etap 4 migracji Shop na Angular — moduł zamówień

Data: 2026-12-31
Gałąź: `feature/angular-frontend`
Punkt kontrolny: `8c4cb47`
Zakres: wyłącznie migracja modułu zamówień (frontend Angular + niezbędne, addytywne rozszerzenia API). Bez zmian mechanizmów uwierzytelniania i CSRF, bez usuwania Blazora, bez zmian Dockera, VPS i Cloudflare, bez commitów i push.

## 1. Podsumowanie

Moduł zamówień jest podłączony do istniejącego ASP.NET Core API i działa na PrimeNG z zachowaniem szmaragdowej kolorystyki modułu produktów. Zachowano dotychczasowe operacje Blazora: listę zamówień, szczegóły zamówienia z pozycjami, grupowanie pozycji o tym samym produkcie i cenie, sumę zamówienia, liczbę pozycji oraz dodawanie pozycji do zamówienia. Dodano walidację ilości oraz identyfikatorów zamówień i produktów, obsługę produktów spoza pierwszej strony katalogu, wyliczanie wartości z zaokrąglaniem oraz pełną obsługę PL/EN.

Ceny nowych pozycji są ustalane wyłącznie przez backend na podstawie aktualnej ceny produktu w bazie — dane przesłane przez klienta nie mogą naruszyć ceny. Ceny historyczne istniejących pozycji pozostają niezmienione mimo późniejszej zmiany ceny produktu. Usunięcie produktu nie usuwa pozycji zamówienia; szczegóły pokazują wtedy przetłumaczony komunikat zastępczy zamiast „?”.

Lokalna baza `database/shop.db` nie była modyfikowana — hash SHA-256 przed i po pracach jest identyczny.

## 2. Zmiany w backendzie (`Shop.Api`)

### 2.1. `src/Shop.Api/Controllers/OrderController.cs`

- `GET /api/Order` — dodano deterministyczne `ORDER BY Id` (kontrakt i kształt odpowiedzi bez zmian, kompatybilne z Blazorem).
- `GET /api/Order/{id:int}` — nowy endpoint szczegółów zamówienia:
  - `id <= 0` → `400 BadRequest("Order id must be greater than zero.")`,
  - brak zamówienia → `404 NotFound`,
  - sukces → `200 OK` z `Order` (`id`, `date`).
- `POST /api/Order` — bez zmian (Blazor nadal może tworzyć zamówienia przez API).

### 2.2. `src/Shop.Api/Controllers/OrderItemController.cs` i `src/Shop.Api/OrderItemDetails.cs`

- `GET /api/OrderItem/{orderId}`:
  - walidacja `orderId <= 0` → `400 BadRequest("Order id must be greater than zero.")`,
  - zapytanie z `LEFT JOIN Products` zwraca dodatkowo `productName` (DTP `OrderItemDetails`: `id`, `orderId`, `productId`, `productName`, `quantity`, `price`),
  - cena pochodzi z zapisanej pozycji `OrderItems.Price` (cena historyczna), nie z aktualnej ceny produktu,
  - produkty spoza pierwszej strony katalogu są poprawnie powiązane, bo nazwa pochodzi z bazy, a nie z listy `GET /api/Product`,
  - przy usuniętym produkcie `productName` ma wartość `null` (frontend wyświetla komunikat zastępczy),
  - dla nieistniejącego zamówienia nadal zwracana jest pusta lista — zachowanie zgodne z Blazorem; Angular sprawdza istnienie zamówienia przez `GET /api/Order/{id}`.
  - dodatkowe pole `productName` jest ignorowane przez deserializację Blazora, więc kompatybilność została zachowana.
- `POST /api/OrderItem`:
  - walidacja: brak treści → `400 "Order item is required."`, `OrderId <= 0`, `ProductId <= 0`, `Quantity <= 0`, brak zamówienia → `400 "Order does not exist."`, brak produktu → `400 "Product does not exist."`,
  - **cena jest pobierana z tabeli `Products`** i zapisywana jako snapshot w `OrderItems.Price`; pole `price` z żądania klienta jest całkowicie ignorowane,
  - sprawdzenie zamówienia, odczyt ceny produktu i `INSERT` są wykonywane w jednej transakcji SQLite,
  - sukces nadal zwraca `200 OK` z pustą treścią — bez zmian dla Blazora.

### 2.3. `src/Shop.Api/Controllers/ProductController.cs`

- `GET /api/Product/options` — nowy endpoint zwracający pełną listę produktów (`id`, `name`, `quantity`, `price`, `ORDER BY Id`) bez paginacji. Umożliwia wybór produktu spoza pierwszej strony katalogu w formularzu dodawania pozycji. Endpoint podlega istniejącej bramie uwierzytelniania; `GET /api/Product` z paginacją i `X-Total-Count` pozostał bez zmian.

### 2.4. Testy backendu

`tests/Shop.Api.Tests/ShopApiFactory.cs` — dodane pomocnicze metody `SeedOrder`, `SeedOrderItem`, `CountOrderItems` (każdy test nadal korzysta z izolowanej bazy w `%TEMP%\shop-api-tests\...`).

`tests/Shop.Api.Tests/OrderTests.cs` — 18 nowych przypadków:

- lista zamówień i kolejność po `Id`,
- szczegóły zamówienia: znalezienie, `404`, `400` dla `id <= 0`,
- pozycje zamówienia z nazwą produktu spoza pierwszej strony (12 produktów) i zapisaną ceną historyczną,
- walidacja `orderId <= 0` w `GET /api/OrderItem/{orderId}`,
- `POST /api/OrderItem` ignoruje cenę klienta i używa ceny z bazy,
- zachowanie cen historycznych po zmianie ceny produktu (stara pozycja 8,00 zł, nowa 25,00 zł),
- `[Theory]` 8 przypadków walidacji złych identyfikatorów, ilości, nieistniejącego zamówienia i produktu (bez zapisu pozycji),
- wymóg uwierzytelnienia `POST /api/OrderItem`,
- kompatybilność legacy Blazora (`X-Token`, brak CSRF, cena z bazy),
- usunięcie produktu pozostawia pozycję zamówienia z ceną historyczną i `productName = null`,
- `GET /api/Product/options` zwraca wszystkie 12 produktów spoza pierwszej strony.

## 3. Zmiany we frontendzie (`src/Shop.Web.Angular`)

### 3.1. Nowe i zmienione pliki

| Plik | Rola |
|---|---|
| `src/app/core/config/app-config.ts` | endpointy `orders`, `orderItems`, `productOptions` |
| `src/app/shared/models/order-item.model.ts` | `productName: string \| null`; `OrderItemPayload` zawiera wyłącznie `orderId`, `productId`, `quantity` (bez `price`) |
| `src/app/features/products/product.service.ts` | `getOptions()` → `GET /api/Product/options` |
| `src/app/features/orders/order.service.ts` | `getAll`, `getById`, `getItems`, `addItem` |
| `src/app/features/orders/order-calculations.ts` | grupowanie pozycji (`productId` + cena), suma zamówienia z zaokrągleniem, liczba pozycji, format daty `dd.MM.yyyy` |
| `src/app/features/orders/order-item.validators.ts` | walidator liczby całkowitej dla ilości |
| `src/app/features/orders/orders.routes.ts` | trasa `''` (lista) i `:id` (szczegóły) |
| `src/app/features/orders/orders-page/orders-page.*` | lista zamówień: `p-table`, linki do szczegółów, stany ładowania/błędu/pustej listy, licznik, PL/EN |
| `src/app/features/orders/order-details-page/order-details-page.*` | szczegóły zamówienia, pozycje, sumy, dodawanie pozycji, walidacje, błędy, stan „nie znaleziono”, PL/EN |
| `src/app/core/i18n/translations.pl.ts`, `translations.en.ts` | pełne klucze modułu zamówień PL/EN (usunięte `orders.comingSoon*`) |
| `src/app/features/orders/*.spec.ts`, `orders-page/*.spec.ts`, `order-details-page/*.spec.ts` | nowe testy jednostkowe modułu |
| `src/app/features/products/product.service.spec.ts` | test `getOptions()` |

### 3.2. Funkcjonalność modułu

- **Lista zamówień**: realne dane z `GET /api/Order`; kolumny ID (link), Data (`dd.MM.yyyy`), Akcje (link/„Szczegóły”); licznik „Liczba zamówień”; stany ładowania, błędu z ponowieniem i pustej listy.
- **Szczegóły zamówienia**: `GET /api/Order/{id}` + `GET /api/OrderItem/{id}` + `GET /api/Product/options`; nagłówek z numerem i datą, tabela pozycji, podsumowanie „Pozycje” i „Suma”.
- **Grupowanie pozycji**: zgodnie z Blazorem pozycje o tym samym `ProductId` i tej samej cenie są łączone przez sumowanie ilości; pozycje o różnej cenie historycznej pozostają osobnymi wierszami.
- **Dodawanie pozycji**: formularz PrimeNG `p-select` (pełna lista produktów, z filtrowaniem) + `p-inputnumber` ilości (domyślnie 1) + `p-button`; wysyłane są wyłącznie `orderId`, `productId`, `quantity`; po sukcesie toast, ponowne wczytanie pozycji, ilość wraca do 1.
- **Walidacja klienta**: wymagany produkt, ilość całkowita ≥ 1; błędy serwera `400` mapowane na tłumaczone komunikaty PL/EN.
- **Wartości**: pozycje liczone przez `roundMoney(quantity * price)` i `formatMoney` (PL: `zł`, EN: `PLN`); suma zamówienia z zaokrągleniem do dwóch miejsc.
- **Ceny historyczne**: UI wyświetla `price` pozycji z API, nigdy nie przelicza jej z aktualnej ceny produktu; nowa pozycja dostaje cenę ustawioną przez backend.
- **Produkty usunięte / spoza pierwszej strony**: nazwa pochodzi z `productName` zwracanego przez backend; dla usuniętego produktu wyświetlany jest komunikat „Usunięty produkt (#id)” / „Deleted product (#id)”.
- **Identyfikatory**: niepoprawny `:id` w trasie i `404` z API dają zlokalizowany stan „Nie znaleziono zamówienia” bez wysyłania żądania dla niepoprawnego identyfikatora.
- **Bezpieczeństwo**: bez zmian — brak tokenu w JS, sesja w ciasteczku HttpOnly, `csrfInterceptor` dodaje `X-Requested-With` do metod zmieniających stan, `authGuard` chroni `/orders` i `/orders/:id`.

### 3.3. Wygląd

- Zachowano szmaragdowy akcent `#059669` (jasny motyw) i `#34D399` (ciemny), tło `#F4F6F5` / `rgb(11, 18, 22)`, sidebar grafitowy `#101820` oraz komponenty PrimeNG (`p-table`, `p-button`, `p-select`, `p-inputnumber`, `p-message`, `p-toast`).
- Układ spójny z modułem produktów: karty powierzchni, stonowane obramowania, tabela z przewijaniem poziomym, czytelne liczby z wyrównaniem do prawej, odpowiednie stany puste.
- Responsywność: formularz dodawania zawija się na wąskich ekranach, tabela przewijalna poziomo, hamburger w topbarze widoczny przy 390×844.

## 4. Testy i weryfikacja

### 4.1. Backend — build i testy

```
dotnet build Shop.slnx -c Release
```

Wynik: **sukces** (Shop.Shared, Shop.Api, Shop.Web, Shop.Api.Tests; 0 błędów, 0 ostrzeżeń).

```
dotnet test tests\Shop.Api.Tests\Shop.Api.Tests.csproj -c Release --no-build --logger "console;verbosity=minimal"
```

Wynik: **58/58 testów zaliczonych** (0 niepowodzeń, 0 pominiętych). Wszystkie testy działają na izolowanych bazach tymczasowych w `%TEMP%\shop-api-tests\...`.

### 4.2. Frontend — testy jednostkowe

```
npm test -- --watch=false
```

Wynik: **17 plików, 80/80 testów zaliczonych** (0 niepowodzeń). Nowe/rozszerzone testy:

| Plik | Liczba | Zakres |
|---|---:|---|
| `features/orders/order.service.spec.ts` | 3 | `GET` listy/szczegółów/pozycji, `POST` bez pola `price` |
| `features/orders/order-calculations.spec.ts` | 3 | grupowanie pozycji, ceny historyczne, suma, licznik, format daty |
| `features/orders/orders-page/orders-page.spec.ts` | 5 | ładowanie, daty, linki, loading, empty, błąd + retry, PL/EN |
| `features/orders/order-details-page/order-details-page.spec.ts` | 9 | pełna lista produktów, grupowanie, sumy, cena historyczna, usunięty produkt, 404/niepoprawny id, błąd + retry, dodawanie bez ceny, walidacje, błędy backendu, PL/EN |
| `features/products/product.service.spec.ts` | +1 | `GET /api/Product/options` |

Istniejące testy produktów, sesji, CSRF, guardów i tłumaczeń pozostały zielone.

### 4.3. Frontend — build produkcyjny

```
npm run build
```

Wynik: **sukces** bez ostrzeżeń budżetowych, katalog `src\Shop.Web.Angular\dist\shop-web\browser`:

- initial total: **837,68 kB** (179,42 kB transferu),
- lazy: `products-page` 68,47 kB, `order-details-page` 15,57 kB, `orders-page` 6,89 kB, `orders-routes` 233 B (moduły ładowane po wejściu na trasę).

### 4.4. Rzeczywisty test przeglądarkowy (headless Edge + CDP)

Środowisko: API na izolowanej bazie tymczasowej `%TEMP%\shop-angular-stage4-test\shop-test.db` (konto `stage4admin` tylko w tej bazie; 12 produktów, 2 zamówienia), Angular dev server na `http://localhost:4200`, prawdziwe interakcje DOM przez CDP. Katalog tymczasowy, profile przeglądarki i skrypty testowe usunięto po zakończeniu.

Wynik: **21/21 sprawdzeń zaliczonych**:

- wejście na `/orders` bez sesji → przekierowanie na `/login` z komunikatem o konieczności logowania,
- logowanie przez formularz → powrót na `/orders`, lista 2 zamówień z datami `30.12.2026` / `31.12.2026` i linkami `/orders/1`, `/orders/2`,
- jasny motyw: akcent `#059669`, tło `rgb(244, 246, 245)`, ikona nagłówka `rgb(5, 150, 105)`,
- szczegóły zamówienia 1: `Produkt 01`, cena historyczna `10,00 zł` (produkt zmieniony wcześniej na `15,00 zł`), wartość `20,00 zł`, `Pozycje: 1`, `Suma: 20,00 zł`,
- select produktu zawiera wszystkie 12 produktów z katalogu, w tym `Produkt 12 — 23,75 zł` (spoza pierwszej strony),
- walidacja ilości `0` blokuje żądanie i pokazuje „Ilość musi być większa od zera.”,
- dodanie pozycji: żądanie `POST /api/OrderItem` zawiera tylko `orderId`, `productId`, `quantity` (bez `price`), z nagłówkiem CSRF `X-Requested-With: XMLHttpRequest`, odpowiedź `200`; backend ustawia cenę `23,75 zł`, wiersz pokazuje wartość `71,25 zł`, `Pozycje: 2`, `Suma: 91,25 zł`, ilość wraca do `1`,
- przycisk główny w jasnym motywie: `rgb(5, 150, 105)`,
- przełączenie PL/EN: `Order #1`, `Items: 2`, `91.25 PLN`, `Add item`; powrót do PL: `91,25 zł`,
- ciemny motyw: `.app-dark`, akcent `#34D399`, tło `rgb(11, 18, 22)`, przycisk główny `rgb(52, 211, 153)`; powrót do jasnego bez przeładowania,
- zamówienie 2 bez pozycji: `Pozycje: 0`, `Suma: 0,00 zł`, „To zamówienie nie ma jeszcze pozycji.”,
- `/orders/abc` oraz `/orders/999` → zlokalizowany stan „Nie znaleziono zamówienia.”,
- widok mobilny 390×844: hamburger widoczny, brak poziomego przewinięcia całej strony (tabela przewija się wewnątrz karty),
- regresje produktów: lista 12 produktów (strona 1 — 10 wierszy), strona 2 — 2 wiersze z `Produkt 12`, wyszukiwanie `12` → 1 wynik, wyczyszczenie → 12, dodanie produktu przez dialog → liczba 13, usunięcie z potwierdzeniem → liczba 12 i zniknięcie wiersza,
- konsola: **0 błędów Angulara/runtime**; jedyne wpisy przeglądarki to oczekiwany `401` przy sprawdzaniu sesji przed logowaniem i `404` dla celowo nieistniejącego zamówienia `/orders/999`.

Zrzuty ekranu z testu (lista zamówień w jasnym motywie, szczegóły zamówienia w jasnym i ciemnym motywie, lista zamówień na 390×844) zostały obejrzane i potwierdziły poprawny układ, kontrast, szmaragdowy akcent, brak gradientów oraz czytelną tabelę; pliki tymczasowe usunięto po weryfikacji.

### 4.5. Lokalna baza `database/shop.db`

- **Hash SHA-256 przed rozpoczęciem prac:** `44b60f549668dc984297fdcff802927123b277ce8e5c66c885ae912c85e6ea2d` (36 864 B — stan po utworzeniu przez użytkownika lokalnego konta `localadmin` po etapie 3).
- **Hash SHA-256 po buildach, testach backendu, testach frontendu i teście przeglądarkowym:** `44b60f549668dc984297fdcff802927123b277ce8e5c66c885ae912c85e6ea2d` (36 864 B) — **identyczny**.
- W katalogu `database/` nadal tylko `body.json` i `shop.db` (bez plików `-wal`/`-shm`/`-journal`).

## 5. Napotkane problemy

1. **Odczyt hasha lokalnej bazy przez `certutil` był chwilowo blokowany** (`ERROR_SHARING_VIOLATION`) przez inny proces korzystający z pliku. Hash policzono przez `System.IO.File` z trybem współdzielonym `ReadWrite,Delete` — zarówno przed, jak i po pracach wynik był identyczny (`44b60f…`).
2. **Wybór produktu w teście CDP** — kliknięcie zewnętrznego hosta `<p-select>` nie otwierało panelu (obsługa kliknięcia jest na wewnętrznym elemencie). Test klikał etykietę `.p-select-label` i czekał na widoczne opcje; nie wymagało to zmian w kodzie aplikacji.
3. **Krótkie okna asynchroniczne w teście E2E** — test początkowo odczytywał DOM zanim przyszła odpowiedź API (tytuł szczegółów renderuje się od razu, a pozycje po zakończeniu ładowania) oraz liczył wiersze tabeli przed odświeżeniem. Dodano oczekiwanie na właściwe stany (np. `Pozycje: 0`, liczba wierszy tabeli) — bez zmian w kodzie produkcyjnym.
4. **Oczekiwane wpisy konsoli przeglądarki** — `401` przy starcie SPA przed logowaniem (sprawdzenie sesji / chronionej trasy) i `404` dla celowo testowanego nieistniejącego zamówienia są normalnymi odpowiedziami HTTP, nie błędami runtime Angulara. Test rozdziela błędy runtime od logów sieciowych.

## 6. Uwagi i ograniczenia

- Nie dodano nowych procesów biznesowych: nadal nie ma tworzenia zamówienia w UI ani usuwania pozycji/zamówienia — UI obsługuje operations dostępne w Blazorze (lista, szczegóły, dodawanie pozycji).
- Grupowanie pozycji robi frontend tak jak Blazor; pozycje o różnej cenie historycznej tego samego produktu pozostają osobnymi wierszami, a cena wyświetlana pochodzi z zapisu pozycji.
- `GET /api/OrderItem/{orderId}` nadal dla nieistniejącego zamówienia zwraca pustą listę (kompatybilność Blazora); Angular używa `GET /api/Order/{id}` do rozpoznania `404`.
- Usunięcie produktu nie zmienia dotychczasowej semantyki modułu produktów (brak nowego ograniczenia FK); integralność pozycji zamówień jest zachowana, a UI pokazuje przetłumaczony fallback dla brakującego produktu.
- Ceny w bazie pozostały w dotychczasowym formacie `REAL` (bez migracji schematu); obliczenia UI zaokrąglają kwoty do dwóch miejsc jak w module produktów.
- Bez zmian w uwierzytelnianiu, CSRF, Blazorze, Dockerze, VPS i Cloudflare. `npm audit` nie był ponownie uruchamiany (brak zmian w zależnościach).

## 7. Status repozytorium

Brak commitów i push. Zmiany robocze:

- Backend: `src/Shop.Api/Controllers/OrderController.cs`, `OrderItemController.cs`, `ProductController.cs`, nowy `src/Shop.Api/OrderItemDetails.cs`,
- Testy backendu: `tests/Shop.Api.Tests/ShopApiFactory.cs`, nowy `tests/Shop.Api.Tests/OrderTests.cs`,
- Frontend: `src/app/core/config/app-config.ts`, `core/i18n/translations.pl.ts`, `translations.en.ts`, `shared/models/order-item.model.ts`, `features/products/product.service.ts` + test, `features/orders/` (serwis, wyliczenia, walidator, lista, szczegóły, style, testy),
- Raport: `ANGULAR_FRONTEND_STAGE4.md` (ten plik).

Pliki tymczasowe testu przeglądarkowego i skrypty pomocnicze zostały usunięte; porty testowe zwolnione.
