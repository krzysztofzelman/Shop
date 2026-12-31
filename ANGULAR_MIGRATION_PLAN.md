# Plan migracji frontendu Shop z Blazor Interactive Server na Angular + TypeScript + PrimeNG

**Data:** 2026-12-31
**Projekt:** `D:\Dane\Projekty\Nauka C#\Shop` (branch `master`, HEAD `c69b332`)
**Podstawa:** analiza statyczna kodu `src/Shop.Api`, `src/Shop.Web`, `src/Shop.Shared`, `docker-compose.yml`, `src/Shop.Api/Dockerfile`, `src/Shop.Web/Dockerfile`, `deploy/nginx/shop.kzelman.pl.conf` oraz raportów `SHOP_DEPLOYMENT_AUDIT.md`, `SHOP_DEPLOYMENT_CHANGES.md` i `SHOP_DOCKER_DEPLOYMENT.md`.
**Zakres tej pracy:** wyłącznie audyt i plan. Nie zmieniano kodu źródłowego, bazy danych, konfiguracji, nie wykonywano builda, testów, commitów, push ani połączeń z VPS. Nie modyfikowano też lokalnej bazy `database/shop.db`.

---

## 1. Streszczenie wykonawcze

Obecny Shop to rozwiązanie trójprojektowe:

- `Shop.Api` — ASP.NET Core Web API na `net10.0`, surowy SQL do SQLite przez `Microsoft.Data.Sqlite`, uwierzytelnianie własnym nagłówkiem `X-Token` z tokenami w tabeli `AuthTokens`.
- `Shop.Web` — Blazor Web App z interaktywnością `InteractiveServer` (SignalR/WebSocket), Bootstrap 5, prosty statyczny słownik PL/EN i cały stan zalogowania w pamięci obwodu Blazora.
- `Shop.Shared` — cztery proste klasy modeli (`Product`, `Order`, `OrderItem`, `User`).

Migracja na Angular jest technicznie wykonalna bez zmiany technologii backendu i bazy. API jest małe (4 kontrolery, 10 akcji) i nie zależy od Blazora. Najważniejsze wyzwania to nie sam Angular, lecz:

1. **Uwierzytelnianie w przeglądarce** — dzisiejszy token jest trzymany w pamięci obwodu Blazora i wysyłany nagłówkiem `X-Token`. Po przejściu na SPA trzeba świadomie wybrać model sesji (rekomendacja: **ciasteczko sesyjne HttpOnly + Secure + SameSite + ochrona CSRF**, z zachowaniem serwerowej rewokacji i wygasania w `AuthTokens`).
2. **Zmiana topologii wdrożenia** — zamiast kontenera `Shop.Web` z .NET/Blazor pojawia się statyczny Angular budowany w etapie build obrazu i serwowany przez Nginx; bez stałego procesu Node.js na VPS.
3. **Drobne luki i niespójności API**, które Blazor obchodził lub maskował (brak licznika stron, `GET /api/Product` ograniczony do 10 pozycji przy szczegółach zamówienia, `429` pokazywane jako „Złe hasło”, brak zabezpieczenia strony szczegółów zamówienia po stronie UI, globalny język PL/EN w statycznym polu na serwerze).
4. **Utrzymanie pełnej zgodności funkcjonalnej i wszystkich poprawek bezpieczeństwa** przed usunięciem Blazora — plan przewiduje okres równoległego działania i jawną listę kryteriów odcięcia.

Rekomendowany kierunek docelowy:

```
Przeglądarka (Angular SPA + PrimeNG)
        │  HTTPS, ta sama domena https://shop.kzelman.pl
        ▼
Cloudflare (Full strict, proxy)
        │
        ▼
Nginx na hoście (TLS/Certbot, nagłówki bezpieczeństwa) ──► 127.0.0.1:5107
                                                              │
                                                              ▼
                                              Kontener shop-web (Nginx, statyczne pliki SPA
                                              + proxy /api/ → http://shop-api:8080)
                                                              │  sieć shop-net
                                                              ▼
                                              Kontener shop-api (ASP.NET Core, tylko expose 8080)
                                                              │
                                                              ▼
                                              Wolumen shop-data (/app/data/shop.db, SQLite)
```

Brak CORS w produkcji (jedna domena), brak Node.js w runtime, brak Blazor Server i WebSocketów w produkcji.

---

## 2. Stan obecny — inwentaryzacja frontendu Blazor

### 2.1. Ogólna struktura

| Element | Plik | Rola |
|---|---|---|
| Dokument HTML | `src/Shop.Web/Components/App.razor` | Bootstrap CSS lokalnie, `app.css`, `Shop.Web.styles.css`, `blazor.web.js` |
| Routing | `src/Shop.Web/Components/Routes.razor` | `NotFoundPage`, layout `MainLayout`, focus po nawigacji |
| Layout | `src/Shop.Web/Components/Layout/MainLayout.razor` + `.css` | Sidebar, górny pasek z linkiem „About” do dokumentacji Microsoft, `blazor-error-ui` |
| Menu | `src/Shop.Web/Components/Layout/NavMenu.razor` | Home, Products, Orders, `LangSwitch`, `AuthNav` |
| Logowanie/wylogowanie | `Pages/Login.razor`, `Layout/AuthNav.razor`, `AuthState.cs`, `TokenHandler.cs` | Token w pamięci obwodu, nagłówek `X-Token` |
| Języki | `Lang.cs`, `Layout/LangSwitch.razor` | Dwa słowniki w pamięci, przełącznik PL/EN wymuszający pełne przeładowanie strony |
| Strony | `Pages/Home.razor`, `Login.razor`, `Products.razor`, `Orders.razor`, `OrderDetails.razor`, `Error.razor`, `NotFound.razor` | Funkcje biznesowe |
| Styl | `wwwroot/app.css`, lokalny Bootstrap 5 w `wwwroot/lib/bootstrap/` | Prosty motyw (hero, karty produktów) |

Renderowanie: `Home.razor`, `Error.razor`, `NotFound.razor` są renderowane statycznie; `Login`, `Products`, `Orders`, `OrderDetails`, `AuthNav`, `LangSwitch` mają `@rendermode InteractiveServer`. Oznacza to, że interaktywne strony wymagają działającego obwodu SignalR (`/_blazor`), a `AuthState` żyje tylko w obrębie jednego obwodu (jednej karty/połączenia) i ginie po odświeżeniu strony lub restarcie `Shop.Web`.

### 2.2. Funkcje obecnego frontendu — lista szczegółowa

#### Układ i nawigacja

| ID | Funkcja | Szczegóły | Pliki |
|---|---|---|---|
| F-01 | Layout z sidebar i górnym paskiem | Linki Home, Produkty, Zamówienia; link zewnętrzny „About” do `learn.microsoft.com`; pasek błędu Blazor z przyciskiem odświeżenia | `MainLayout.razor`, `NavMenu.razor` |
| F-02 | Przełącznik języka PL/EN | Przyciski PL/EN; zapisuje język w statycznym polu `Lang.current` po stronie serwera i wymusza `forceLoad` nawigację; **język jest globalny dla wszystkich użytkowników procesu**, nie jest zapisywany w przeglądarce | `Lang.cs`, `LangSwitch.razor` |
| F-03 | Stan zalogowania w nawigacji | Jeśli zalogowany — przycisk „Wyloguj”; w przeciwnym razie link „Zaloguj”; odświeżanie po zmianie trasy | `AuthNav.razor` |
| F-04 | Strona główna | Sekcja hero z opisem „Prosty sklep zbudowany w Blazor i .NET API.” oraz dwie karty prowadzące do Produktów i Zamówień | `Home.razor` |
| F-05 | Strona 404 | Prosta informacja „Not Found” po angielsku, layout główny | `NotFound.razor` |
| F-06 | Strona błędu | Standardowa strona Error po angielsku, pokazuje Request ID; linkowana z `UseExceptionHandler("/Error")` | `Error.razor` |

#### Uwierzytelnianie w UI

| ID | Funkcja | Szczegóły | Pliki |
|---|---|---|---|
| F-07 | Logowanie | Formularz login + hasło; `POST /api/User/Login`; przy sukcesie zapisuje token w `AuthState` i przechodzi do `/products`; przy dowolnym błędzie pokazuje „Złe hasło” (także dla `429` i błędów `400`) | `Login.razor` |
| F-08 | Ochrona stron | `Products` i `Orders` pokazują komunikat „Zaloguj się, żeby zobaczyć tę stronę.” + link, gdy `Auth.IsLoggedIn == false`; **`OrderDetails` nie ma takiej ochrony** — przy braku tokenu żądanie API zwraca `401`, a `GetFromJsonAsync` rzuca wyjątek | `Products.razor`, `Orders.razor`, `OrderDetails.razor` |
| F-09 | Wylogowanie | `POST /api/User/Logout` z nagłówkiem `X-Token`; błąd wywołania jest ignorowany; czyści `AuthState` i przechodzi na `/login` | `AuthNav.razor` |
| F-10 | Automatyczne dodawanie nagłówka `X-Token` | `DelegatingHandler` dokłada `X-Token` do każdego wywołania API (także pusty, gdy użytkownik niezalogowany) | `TokenHandler.cs`, `Program.cs` |
| F-11 | Brak rejestracji w UI | Endpoint `POST /api/User` istnieje, ale frontend nie ma formularza rejestracji; konta tworzy się przez API lub `--create-admin` | `Login.razor`, API |

#### Produkty

| ID | Funkcja | Szczegóły | Pliki |
|---|---|---|---|
| F-12 | Lista produktów z paginacją | `GET /api/Product?page={strona}&search={fraza}`; rozmiar strony zaszyty w API na 10; przyciski Poprzednia/Następna; **Następna jest zawsze aktywna** (brak łącznej liczby stron i sprawdzania końca listy); numer strony wyświetlany jako „Strona: N” | `Products.razor`, `ProductController.cs` |
| F-13 | Wyszukiwanie | Pole tekstowe + przycisk Szukaj; wyszukiwanie po `Name LIKE %fraza%`; po szukaniu powrót na stronę 1 | `Products.razor` |
| F-14 | Dodawanie produktu | Formularz: nazwa, ilość, cena (tekst z przecinkiem lub kropką zamienianym na kropkę i parsowaniem `decimal` w kulturze invariant); `POST /api/Product`; obsługa błędu tekstem z API lub `API Error: status` | `Products.razor` |
| F-15 | Edycja produktu | Przycisk „Zmień” wypełnia formularz danymi produktu, przycisk zmienia się na „Zapisz”; `PUT /api/Product/{id}`; „Anuluj” czyści formularz | `Products.razor` |
| F-16 | Usuwanie produktu | Przycisk „Usuń”; `DELETE /api/Product/{id}`; brak potwierdzenia; po operacji ponowne wczytanie listy | `Products.razor` |
| F-17 | Kolumny tabeli produktów | `Id`, `Nazwa`, `Ilość`, `Cena` z dopiskiem „zł”, `Total` = `Quantity * Price` z „zł”, `Brutto` = `round(Price * 1.23, 2)` z „zł” (cena jednostkowa brutto — nie iloczyn ilości), `Akcje` | `Products.razor` |
| F-18 | Suma na stronie | Suma `Quantity * Price` dla produktów z bieżącej strony, z dopiskiem „zł” | `Products.razor` |
| F-19 | Stan ładowania i błędu | Napis „Ładowanie...” przed pierwszym wczytaniem; alert błędu pod formularzem | `Products.razor` |
| F-20 | Brak walidacji po stronie klienta | Puste/invalidne wartości ilości/ceny mogą rzucić wyjątek parsowania (`decimal.Parse`, `@bind` na `int`); błędy walidacji zwraca API (`Name is required`, `Quantity must be greater than zero.`, `Price must be greater then zero`) | `Products.razor`, `ProductController.cs` |

#### Zamówienia

| ID | Funkcja | Szczegóły | Pliki |
|---|---|---|---|
| F-21 | Lista zamówień | `GET /api/Order`; tabela `Id` (link do szczegółów) i `Data` w formacie `dd.MM.yyyy`; stan ładowania; wymaga zalogowania po stronie UI | `Orders.razor`, `OrderController.cs` |
| F-22 | Szczegóły zamówienia | `GET /api/OrderItem/{orderId}` oraz `GET /api/Product`; tabela pozycji z nazwą produktu, ilością, ceną i sumą (`Quantity * Price`) w zł; suma całego zamówienia; liczba pozycji | `OrderDetails.razor`, `OrderItemController.cs` |
| F-23 | Grupowanie pozycji | Pozycje o tym samym `ProductId` i tej samej `Price` są łączone przez sumowanie `Quantity`; wyświetlana liczba „Pozycje” to liczba wierszy po grupowaniu, nie suma ilości | `OrderDetails.razor` |
| F-24 | Dodawanie pozycji do zamówienia | Formularz wyboru produktu (`<select>` z produktów zwróconych przez `GET /api/Product`) + ilość (domyślnie 1); `POST /api/OrderItem` z ceną pobraną z listy produktów; po dodaniu ponowne wczytanie pozycji; brak obsługi błędów i walidacji ilości | `OrderDetails.razor` |
| F-25 | Brak tworzenia zamówienia w UI | `POST /api/Order` istnieje w API, ale UI nie ma formularza ani przycisku dodania zamówienia | `OrderController.cs` |
| F-26 | Znane ograniczenia szczegółów zamówienia | Lista produktów pochodzi z `GET /api/Product` bez parametru strony, więc zawiera **tylko pierwsze 10 produktów**; produkt spoza tej listy ma nazwę „?” i cenę 0; domyślnie zaznaczony `selectedProductId = 3` (na sztywno); brak ochrony logowaniem opisany w F-08 | `OrderDetails.razor`, `ProductController.cs` |

### 2.3. Słownik tłumaczeń (do przeniesienia)

`Lang.cs` zawiera 34 klucze w dwóch językach: `Home`, `Products`, `ShopLead`, `ProductsCardText`, `Open`, `Orders`, `OrdersCardText`, `Name`, `Quantity`, `Price`, `Date`, `Actions`, `Add`, `Save`, `Cancel`, `Delete`, `Edit`, `Loading`, `OrderDetails`, `Product`, `Total`, `Sum`, `Items`, `Login`, `SignIn`, `Password`, `WrongPassword`, `LoginRequired`, `Logout`, `Gross`, `Previous`, `Next`, `Page`, `Search`.

Uwagi do treści:

- `ShopLead` wspomina „Blazor i .NET API” — w Angular trzeba zaktualizować treść (np. „Angular i .NET API”).
- Strony `NotFound` i `Error` są po angielsku i nie korzystają ze słownika — w Angular warto je zlokalizować (PL/EN) w ramach zachowania obsługi języków.
- Brak tłumaczeń dla komunikatów błędów API (są zwracane z backendu po angielsku) i dla `429` („Too many failed login attempts...”).

---

## 3. Analogia i analiza API, modeli i zależności

### 3.1. Endpointy API

Wszystkie ścieżki poza publicznym `POST /api/User/Login` przechodzą przez middleware bramy `X-Token` w `src/Shop.Api/Program.cs`. Brak tokenu, nieistniejący token, token unieważniony lub wygasły → `401` z treścią tekstową `Unauthorized`. Brak CORS (`AddCors` nie występuje). JSON jest serializowany domyślnie w camelCase przez ASP.NET Core (modele C# mają nazwy PascalCase; warto potwierdzić kontrakt testem, ale Angular powinien używać camelCase: `id`, `name`, `quantity`, `price`, `date`, `orderId`, `productId`, `login`, `password`).

| Metoda i ścieżka | Handler | Wejście | Sukces | Błędy | Uwagi |
|---|---|---|---|---|---|
| `POST /api/User` | `UserController.RegisterUser` | `User` (`login`, `password`) | `200` pusty | `400` tekst (walidacja loginu 3–64 znaki, hasła 8–128 znaków), `409` `Login already exists` (duplikat bez względu na wielkość liter), `401` bez tokenu (brama) | Wymaga ważnego tokenu — to efekt poprawki bezpieczeństwa; każdy zalogowany może dodać konto |
| `POST /api/User/Login` | `UserController.Login` | `User` (`login`, `password`) | `200` z tokenem w treści (tekst/plain) | `400` tekst (brak loginu/hasła), `401` pusty (złe dane — bez ujawniania, czy login istnieje), `429` + nagłówek `Retry-After` (limit prób) | Jedyny publiczny endpoint; token to 64 znaki hex (256 bitów losowe), w bazie zapisany tylko hash SHA-256; TTL z `Auth:TokenLifetimeHours` (domyślnie 8 h) |
| `POST /api/User/Logout` | `UserController.Logout` | nagłówek `X-Token` | `204` | `401` przy braku nagłówka (brama) | Ustawia `RevokedAt`; nie usuwa wiersza; ponowne użycie tokenu daje `401` |
| `GET /api/Product` | `ProductController.GetProducts` | query `page` (domyślnie 1), `search` (domyślnie pusty) | `200` tablica `Product` | `401` | Stały rozmiar strony 10; `ORDER BY Id`; `Name LIKE %search%`; brak walidacji `page <= 0`, brak łącznej liczby wyników |
| `POST /api/Product` | `ProductController.AddProduct` | `Product` | `200` pusty | `400` tekst (`Name is required`, `Quantity must be greater than zero.`, `Price must be greater then zero`), `401` | Brak limitów długości nazwy |
| `PUT /api/Product/{id}` | `ProductController.UpdateProduct` | id z trasy + `Product` | `200` pusty | `400`, `404` (0 zmienionych wierszy), `401` | Walidacja jak przy dodawaniu |
| `DELETE /api/Product/{id}` | `ProductController.DeleteProduct` | id | `200` pusty | `404`, `401` | Brak kaskadowego usuwania pozycji zamówień |
| `GET /api/Order` | `OrderController.GetOrders` | — | `200` tablica `Order` (`id`, `date`) | `401` | Bez sortowania i paginacji; `Date` z kolumny TEXT przez `Convert.ToDateTime` (zależne od kultury procesu) |
| `POST /api/Order` | `OrderController.AddOrder` | `Order` (`date`) | `200` pusty | `401` | Zwraca `void`; brak walidacji; brak zwracanego `id` |
| `GET /api/OrderItem/{orderId}` | `OrderItemController.GetOrdersItems` | `orderId` | `200` tablica `OrderItem` (`id`, `orderId`, `productId`, `quantity`, `price`) | `401` | Brak sprawdzenia istnienia zamówienia; pusta lista dla nieistniejącego |
| `POST /api/OrderItem` | `OrderItemController.AddOrderItem` | `OrderItem` | `200` pusty | `401` | Brak walidacji ilości/ceny/zgodności produktu; cena przekazywana z klienta |
| `GET /openapi/v1.json` | `MapOpenApi` | — | `200` (tylko Development) | `401` w Development przez bramę, bo nie jest wyjątkiem publicznym | W produkcji OpenAPI nie jest mapowane |

Dodatkowo:

- `--create-admin` (`AdminCli.cs`) uruchamia się przed zbudowaniem aplikacji i **nie uruchamia bramy HTTP** — to tryb CLI, więc nie dotyczy go uwierzytelnianie HTTP.
- `ShopDatabase.EnsureSchema` tworzy tabele przy starcie API: `Products`, `Orders`, `OrderItems`, `Users`, `Tokens` (nieużywana), `AuthTokens` (`Id`, `UserId`, `TokenHash` UNIQUE, `CreatedAt`, `ExpiresAt`, `RevokedAt`).
- `ShopDatabase.ResolveConnectionString` obsługuje ścieżki absolutne, `:memory:` oraz ścieżki względne rozwiązywane od katalogu z `Shop.slnx` (lokalny VS) lub `ContentRootPath`.

### 3.2. Modele danych i ich kontrakt JSON

| Model C# | Plik | Pola | Typ JSON | Uwagi dla TypeScript |
|---|---|---|---|---|
| `Product` | `src/Shop.Shared/Product.cs` | `Id int`, `Name string`, `Quantity int`, `Price decimal` | `id: number`, `name: string`, `quantity: number`, `price: number` | `decimal` jest serializerem jako liczba JSON; ryzyko precyzji dla kwot w `number` (IEEE 754) — przy obecnej skali (2 miejsca) akceptowalne; formatowanie/parsowanie po stronie UI |
| `Order` | `src/Shop.Shared/Order.cs` | `Id int`, `Date DateTime` | `id: number`, `date: string` (ISO) | `Date` w SQLite jako TEXT; serializer zwróci ISO bez/ze strefą zależnie od `Kind` — w Angular traktować jako string i formatować ostrożnie (patrz ryzyka) |
| `OrderItem` | `src/Shop.Shared/OrderItem.cs` | `Id int`, `OrderId int`, `ProductId int`, `Quantity int`, `Price decimal` | `id`, `orderId`, `productId`, `quantity`, `price` | Cena pozycji to snapshot z chwili dodania |
| `User` | `src/Shop.Shared/User.cs` | `Id int`, `Login string`, `Password string` | `id`, `login`, `password` | Model wejściowy i wyjściowy; w odpowiedziach API nigdy nie zwraca użytkownika (poza przyszłym `/api/User/Me`) |

Dla Angular należy utworzyć osobne interfejsy TypeScript w `src/app/shared/models/` (ewentualnie z typami żądań: `LoginRequest`, `RegisterRequest`, `ProductPayload`, `OrderItemPayload`). `Shop.Shared` pozostaje w backendzie (można rozważyć wydzielenie DTO od modeli domenowych w osobnym etapie, ale nie jest to warunek migracji).

### 3.3. Zależności i konfiguracja obecnego frontendu

- `Shop.Web.csproj`: wyłącznie `ProjectReference` do `Shop.Shared`; brak pakietów NuGet; `net10.0`, `Nullable`, `ImplicitUsings`, `BlazorDisableThrowNavigationException`.
- `Program.cs`:
  - kultura `pl-PL` ustawiona globalnie dla procesu,
  - `ForwardedHeadersOptions` z `KnownProxies` = loopback + wpisy z konfiguracji `TrustedProxies` (walidacja IP, błąd przy złym wpisie), nagłówki `X-Forwarded-For` i `X-Forwarded-Proto`,
  - `AddRazorComponents().AddInteractiveServerComponents()`,
  - `AuthState` jako `Scoped`, `HttpClient` jako `Scoped` z `BaseAddress = ApiUrl` i `TokenHandler`,
  - w produkcji: `UseExceptionHandler("/Error")`, `UseHsts()`, `UseStatusCodePagesWithReExecute("/not-found")`, `UseHttpsRedirection()`, `UseAntiforgery()`, `MapStaticAssets()`, `MapRazorComponents<App>().AddInteractiveServerRenderMode()`.
- `appsettings.json`: `ApiUrl = http://localhost:5143`, `AllowedHosts = *`; `appsettings.Production.json`: `AllowedHosts = shop.kzelman.pl`.
- `Dockerfile`: build SDK 10 → runtime `aspnet:10.0`, `USER $APP_UID`, `EXPOSE 8080`, `ENTRYPOINT dotnet Shop.Web.dll`.
- `docker-compose.yml`: `shop-web` na `127.0.0.1:5107:8080`, `ApiUrl=http://shop-api:8080`, `TrustedProxies=172.30.0.1`, zależność od `shop-api`.
- `deploy/nginx/shop.kzelman.pl.conf`: proxy na `127.0.0.1:5107`, WebSocket (`Upgrade`/`Connection`), `proxy_read_timeout 100s`, `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`.

Wniosek: cała warstwa frontendowa jest cienka i nie ma zależności biznesowych od Blazora — poza dwiema rzeczami: (1) sposobem przesyłania tokenu (`X-Token` w pamięci obwodu), (2) sufitem `.NET` obsługującym nagłówki HSTS/przekierowania i serwowaniem statyków.

---

## 4. Proponowana struktura projektu Angular

### 4.1. Umiejscowienie i nazewnictwo

Rekomendacja: nowy katalog **`src/Shop.Web.Angular/`** obok `src/Shop.Web/` (łatwe porównanie i późniejsze usunięcie starego projektu; nie dodawać go do `Shop.slnx`, bo to nie projekt .NET). Alternatywnie `frontend/shop-web/` — jeśli wolisz całkowite rozdzielenie drzew .NET i web; struktura wewnętrzna bez zmian.

Wymagania techniczne:

- Angular w aktualnej stabilnej wersji wspieranej w momencie startu (zweryfikować wersję Angular CLI i zgodnego PrimeNG przed rozpoczęciem; nie używać wersji niespójnych ze sobą),
- TypeScript w trybie `strict`, `strictTemplates`,
- **bez SSR/prerender** (`ng new` z `--no-ssr`; w konfiguracji `ssr: false`, `prerender: false`),
- komponenty **standalone** (bez NgModules), nowa składnia szablonów (`@if`, `@for`, `@switch`),
- sygnały (`signal`, `computed`, `inject`) do stanu lokalnego i sesji; RxJS tylko tam, gdzie naturalnie pasuje (`HttpClient`, ewentualnie `debounceTime` dla wyszukiwania),
- `provideHttpClient(withInterceptors([...]))`, funkcyjne guardy i interceptory,
- PrimeNG + PrimeIcons + motyw biznesowy (np. Aura / Lara w wariantach jasny/ciemny lub jasny jako domyślny) oraz konfiguracja tłumaczeń PrimeNG dla PL/EN,
- budżety produkcyjne, brak source map w produkcji (lub prywatne), hashowane nazwy plików.

### 4.2. Drzewo katalogów

```
src/Shop.Web.Angular/
├── angular.json
├── package.json
├── package-lock.json
├── tsconfig.json
├── tsconfig.app.json
├── proxy.conf.json                # dev: /api → http://localhost:5143
├── Dockerfile                     # multi-stage: node build → nginx-unprivileged runtime
├── nginx/
│   └── default.conf               # SPA fallback + /api proxy do shop-api:8080
├── public/
│   └── favicon.png
└── src/
    ├── main.ts
    ├── index.html
    ├── styles.scss
    └── app/
        ├── app.config.ts
        ├── app.routes.ts
        ├── app.component.ts/.html/.scss
        ├── core/
        │   ├── auth/
        │   │   ├── auth.service.ts          # sygnały sesji, login, logout, restore
        │   │   ├── auth.guard.ts            # authGuard, guestGuard
        │   │   ├── auth.interceptor.ts      # CSRF nagłówek dla metod zmieniających stan, obsługa 401/429
        │   │   └── session.model.ts         # CurrentUser { login, expiresAt }
        │   ├── http/
        │   │   ├── api-error.model.ts
        │   │   └── api-error.service.ts     # mapowanie błędów HTTP na komunikaty PL/EN
        │   ├── i18n/
        │   │   ├── translation.service.ts   # sygnał języka, localStorage, document.lang
        │   │   ├── translations.pl.ts
        │   │   └── translations.en.ts
        │   └── config/
        │       └── app-config.ts            # konfiguracja publiczna (tylko niesekretne dane)
        ├── shared/
        │   ├── models/
        │   │   ├── product.model.ts
        │   │   ├── order.model.ts
        │   │   ├── order-item.model.ts
        │   │   ├── user.model.ts
        │   │   └── paged-result.model.ts
        │   ├── components/
        │   │   ├── page-header/
        │   │   ├── empty-state/
        │   │   └── confirm-dialog/          # wrapper na PrimeNG ConfirmationService
        │   ├── pipes/                       # np. formatCena, formatData (jeśli potrzebne)
        │   └── utils/
        │       └── date-format.ts
        ├── layout/
        │   ├── shell/                       # sidebar + topbar + router-outlet
        │   ├── sidebar/
        │   ├── topbar/                      # przełącznik języka, menu użytkownika, hamburger
        │   └── not-found/
        └── features/
            ├── home/
            │   └── home-page/
            ├── auth/
            │   └── login-page/
            ├── products/
            │   ├── products.routes.ts
            │   ├── products-page/           # p-table, search, paginator, suma
            │   ├── product-form-dialog/     # dodawanie/edycja
            │   └── product.service.ts
            └── orders/
                ├── orders.routes.ts
                ├── orders-page/
                ├── order-details-page/
                └── order.service.ts
```

### 4.3. Routing

```ts
// propozycja app.routes.ts (szkic)
export const routes: Routes = [
  {
    path: '',
    component: ShellComponent,
    canActivate: [authReadyGuard],
    children: [
      { path: '', component: HomePageComponent },
      { path: 'login', component: LoginPageComponent, canActivate: [guestGuard] },
      { path: 'products', loadChildren: () => import('./features/products/products.routes').then(m => m.PRODUCTS_ROUTES), canActivate: [authGuard] },
      { path: 'orders', loadChildren: () => import('./features/orders/orders.routes').then(m => m.ORDERS_ROUTES), canActivate: [authGuard] },
      { path: '**', component: NotFoundComponent },
    ],
  },
];

// products.routes.ts
export const PRODUCTS_ROUTES: Routes = [
  { path: '', component: ProductsPageComponent },
];

// orders.routes.ts
export const ORDERS_ROUTES: Routes = [
  { path: '', component: OrdersPageComponent },
  { path: ':id', component: OrderDetailsPageComponent },
];
```

Zasady:

- `authReadyGuard` (lub `provideAppInitializer`) czeka na jednokrotne wywołanie `GET /api/User/Me`, żeby po odświeżeniu strony SPA wiedziała, czy użytkownik jest zalogowany, zanim router aktywuje chronioną trasę.
- `authGuard` przekierowuje na `/login` z `returnUrl` w `queryParams`; `guestGuard` przekierowuje zalogowanego z `/login` na `/products`.
- Trasa `orders/:id` jest chroniona tak jak pozostałe (naprawia F-08/F-26).
- `**` → zlokalizowana strona 404.

### 4.4. Serwisy i modele (szkic)

```ts
// shared/models/product.model.ts
export interface Product {
  id: number;
  name: string;
  quantity: number;
  price: number;
}

export interface ProductPayload {
  name: string;
  quantity: number;
  price: number;
}

// products/product.service.ts
@Injectable({ providedIn: 'root' })
export class ProductService {
  private readonly http = inject(HttpClient);

  getPaged(page: number, search: string): Observable<PagedResult<Product>> {
    const params = new HttpParams().set('page', page).set('search', search);
    return this.http.get<Product[]>('/api/Product', { params, observe: 'response' }).pipe(
      map(r => ({ items: r.body ?? [], total: Number(r.headers.get('X-Total-Count') ?? -1) })),
    );
  }
  getById(id: number): Observable<Product> { return this.http.get<Product>(`/api/Product/${id}`); }
  create(payload: ProductPayload): Observable<void> { return this.http.post<void>('/api/Product', payload); }
  update(id: number, payload: ProductPayload): Observable<void> { return this.http.put<void>(`/api/Product/${id}`, payload); }
  delete(id: number): Observable<void> { return this.http.delete<void>(`/api/Product/${id}`); }
}
```

(Pełny kontrakt zależy od decyzji o dodaniu `X-Total-Count` i `GET /api/Product/{id}` — patrz sekcja 8. Zmiany są addytywne i nie łamią obecnego API.)

`AuthService`:

```ts
export interface SessionState {
  status: 'unknown' | 'authenticated' | 'anonymous';
  login: string | null;
  expiresAt: string | null;
}
```

- `login(credentials)` → `POST /api/User/Login` (ciastko ustawia API; Angular nie przechowuje tokenu w JS/`localStorage`/`sessionStorage`),
- `logout()` → `POST /api/User/Logout` + wyczyszczenie sygnału,
- `restore()` → `GET /api/User/Me`,
- harmonogram wygasania sesji: timer na podstawie `expiresAt` (z zapasem, np. 60 s) + reakcja na `401` w interceptorze; po wygaśnięciu komunikat „Sesja wygasła” i przejście na `/login`.

### 4.5. Mapowanie funkcji Blazor → Angular + PrimeNG

| Obszar | Blazor | Angular + PrimeNG |
|---|---|---|
| Layout | `MainLayout` + `NavMenu` (sidebar) | `ShellComponent` z `p-drawer`/`p-panelMenu`/własnym sidebar, `p-toolbar` w topbarze; responsywny hamburger na mobile |
| Strona główna | hero + 2 karty | `HomePageComponent` z `p-card` / kafelkami nawigacyjnymi w stylu biznesowym |
| Logowanie | `Login.razor` inline | `LoginPageComponent`, `p-password` (toggle mask), `p-button` z loading, `p-message`/`p-toast` dla błędów; obsługa `429` z komunikatem o blokadzie |
| Produkty | tabela HTML + formularz inline | `p-table` (sortowanie, paginator, filtrowanie/globalny search, `p-skeleton` ładowanie), `p-dialog` z `p-inputtext`/`p-inputnumber`/`p-button`, `p-confirmDialog` przy usuwaniu, `p-toast` na sukces/błąd |
| Zamówienia | tabela HTML | `p-table` z `p-tag`/linkiem do szczegółów |
| Szczegóły zamówienia | tabela + formularz select/input | `p-table`, `p-select` produktu, `p-inputnumber` ilości, `p-button` z loading, `p-card` z podsumowaniem |
| Język | statyczne `Lang` + force reload | `TranslationService` z sygnałem, `localStorage` (`shop.lang`), aktualizacja `document.documentElement.lang`, tłumaczenia PrimeNG (`p-config`/`providePrimeNG` z `translation`), brak przeładowania strony |
| Powiadomienia | alerty Bootstrap | `MessageService`/`ConfirmationService` (PrimeNG) |
| 404/Error | statyczne strony | zlokalizowany `NotFoundComponent`; globalny `ErrorHandler` + przyjazny ekran błędu |

### 4.6. Wygląd „nowoczesnej aplikacji biznesowej”

- Ciemny/akcentowany sidebar z logo „Shop”, pozycjami menu z ikonami PrimeIcons i aktywnym stanem; zwijany na mobile przez `p-drawer`.
- Topbar: tytuł strony/breadcrumb, przełącznik PL/EN (np. `p-selectButton` lub menu), menu użytkownika (login, wylogowanie), status sesji.
- Jasny motyw PrimeNG (np. Aura) z jednolitym paletą, zaokrągleniami i cieniami; tabele z hover, zebra, sortowaniem, pustym stanem i skeleton loaderem.
- Formularze w dialogach z walidacją inline (wymagana nazwa, ilość > 0, cena > 0, komunikaty PL/EN), przyciski z ikonami, potwierdzenie usunięcia.
- Dostępność: etykiety `aria`, focus management, nawigacja klawiaturą, kontrast; `<html lang>` zgodny z wybranym językiem.
- Wartości pieniężne: spójne formatowanie `PLN`/`zł` z dwoma miejscami po przecinku; na liście produktów zachować kolumny Cena, Total, Brutto oraz Sumę z obecnego UI (lub uzgodnić zmianę semantyki „Brutto” — obecnie to cena jednostkowa brutto).

---

## 5. Bezpieczne uwierzytelnianie w przeglądarce

### 5.1. Ocena obecnego modelu

- Token losowy 256-bitowy, w bazie tylko SHA-256 (`AuthTokens.Hash`), z `ExpiresAt` i `RevokedAt`; domyślny TTL 8 h; czyszczenie wygasłych/unieważnionych przy logowaniu; logout rewokuje token. To **dobre fundamenty** (utrzymać).
- Słabe punkty przeniesienia do SPA:
  - **Brak mechanizmu utrzymania sesji po odświeżeniu**: w Blazorze token żyje w obwodzie; w SPA musiałby trafić do JS (`localStorage`/`sessionStorage`/pamięć). `localStorage` jest czytelny dla każdego XSS i przetrwa zamknięcie karty; `sessionStorage` również czytelny dla XSS; pamięć tylko JS gubi sesję po odświeżeniu.
  - **Nagłówek `X-Token`** jest bezpieczny od CSRF (przeglądarka nie dodaje go automatycznie w żądaniach cross-site), ale nie chroni przed XSS, jeśli token jest dostępny w JS.
  - **Brak ról** — każdy ważny token ma pełny dostęp (stan obecny; nie pogarszać, ewentualne role to osobny temat).
  - **Limit prób logowania** (`LoginAttemptLimiter`) jest w pamięci jednej instancji i kluczowany loginem, nie IP; przy obecnej jednej instancji API działa, ale warto go zachować i rozważyć dodatkowy limit w Nginx/Cloudflare.
  - **Rejestracja** wymaga tokenu (poprawka bezpieczeństwa) — zachować.
  - **Ciasteczka w API obecnie nie występują** — trzeba je dodać ostrożnie wraz z ochroną CSRF.

### 5.2. Rekomendowany model: sesja w ciasteczku HttpOnly (same-origin)

Ponieważ Angular i API będą na **tej samej domenie** `https://shop.kzelman.pl` (Nginx kieruje `/api/` do API), najlepszym kompromisem jest przeniesienie tokenu sesyjnego do ciasteczka ustawianego przez API:

- **Nazwa i atrybuty:** `shop_session` (lub `__Host-shop_session` w produkcji, jeśli `Path=/` i brak `Domain`; `__Host-` wymaga `Secure`, więc w dev HTTP używać zwykłej nazwy lub HTTPS w dev). Atrybuty: `HttpOnly`, `Secure` (w Production zawsze), `SameSite=Strict` (albo `Lax` — patrz niżej), `Path=/` (lub `/api`, jeśli chcemy ograniczyć wysyłanie do API; wtedy nie można użyć prefiksu `__Host-`), `Max-Age` równy `Auth:TokenLifetimeHours` (domyślnie 28800 s), bez `Domain` (host-only).
- **Wartość:** nadal losowy token 64-hex; w bazie wyłącznie hash w `AuthTokens`. Ciasteczko nie zawiera danych użytkownika ani podpisanych twierdzeń — to nie jest JWT.
- **Logowanie (`POST /api/User/Login`):** po sukcesie API ustawia ciasteczko `Set-Cookie`. W okresie równoległego działania z Blazorem endpoint może **dodatkowo** zwracać token w treści (dla starego `Shop.Web`), a Angular go ignoruje. Po usunięciu Blazora usunąć zwracanie tokenu w treści i zwracać np. `204`/`200` z informacją o użytkowniku (bez tokenu).
- **Brama w API:** sprawdza token z ciasteczka `shop_session`, a w okresie przejściowym także z `X-Token` (dla Blazora i ewentualnych klientów nieprzeglądarkowych). Ważność: `TokenHash = hash(token) AND RevokedAt IS NULL AND ExpiresAt > UtcNow` (bez zmian).
- **Wylogowanie (`POST /api/User/Logout`):** odczytuje token z ciasteczka lub `X-Token`, ustawia `RevokedAt`, **zawsze czyści ciasteczko** (nawet jeśli token był już nieważny/wygasły — endpoint powinien być idempotentny i zwracać `204`; wariant z `401` przy braku sesji utrudnia wyczyszczenie stanu w SPA). Angular po wywołaniu czyści stan lokalny niezależnie od wyniku.
- **Sprawdzenie sesji (`GET /api/User/Me`, nowy endpoint):** zwraca `{ login, expiresAt }` dla bieżącego ciasteczka (albo `401`). Angular wywołuje go przy starcie aplikacji, żeby odtworzyć stan po odświeżeniu strony i zaplanować wygaszenie.
- **Wygasanie:** serwerowe `ExpiresAt` (8 h) + `Max-Age` ciasteczka; Angular dodatkowo timer i reakcja na `401`. Po wygaśnięciu: komunikat „Sesja wygasła, zaloguj się ponownie” + przekierowanie na `/login?returnUrl=...`. Opcjonalnie w przyszłości można dodać odświeżanie (sliding) przez nowy token i ponowne ustawienie ciasteczka, ale nie jest wymagane do migracji.
- **Czyszczenie:** obecne usuwanie wygasłych/unieważnionych wpisów przy logowaniu zachować; można dodać okresowe czyszczenie w tle (osobny temat).

**SameSite=Strict vs Lax:** `Strict` nie wyśle ciasteczka przy wejściu na stronę z zewnętrznego linku (pierwsze żądanie nawigacji), ale po załadowaniu SPA żądania XHR do `/api/User/Me` są same-site i ciasteczko zostanie wysłane — sesja działa. `Lax` jest wygodniejszy przy linkach zewnętrznych, ale wciąż blokuje cross-site POST. Rekomendacja: `SameSite=Strict` dla maksymalnej ochrony CSRF; jeśli pojawi się wymóg linków zewnętrznych, przejść na `Lax` i polegać na Origin + custom header.

### 5.3. Ochrona CSRF przy ciasteczku

Ciasteczka są wysyłane automatycznie, więc dla żądań zmieniających stan (`POST`, `PUT`, `PATCH`, `DELETE`) należy zastosować obronę warstwową:

1. **`SameSite=Strict/Lax`** — blokuje większość ataków CSRF (formularz cross-site, fetch bez CORS).
2. **Weryfikacja `Origin` (i/lub `Referer`) po stronie API** dla żądań uwierzytelnionych ciasteczkiem: dozwolone `https://shop.kzelman.pl` (w dev np. `http://localhost:5107`/`4200` przez proxy), brak zgodności → `403`. Dla klientów z `X-Token` (nieprzeglądarkowych) można pominąć sprawdzanie Origin, bo nagłówek nie jest wysyłany automatycznie.
3. **Wymagany nagłówek niestandardowy** na żądaniach mutujących z ciasteczkiem, np. `X-Requested-With: XMLHttpRequest` lub `X-CSRF: 1` (dodawany przez `auth.interceptor.ts`). Żądanie z niestandardowym nagłówkiem jest „non-simple” i bez CORS (którego nie włączamy w produkcji) przeglądarka nie wykona go cross-origin. To proste, bezstanowe uzupełnienie.
4. **Brak CORS w produkcji** — same-origin przez Nginx; nie dodawać `Access-Control-Allow-Origin: *` ani `AllowCredentials` bez potrzeby.
5. Opcjonalnie double-submit cookie/token CSRF, jeśli polityka bezpieczeństwa tego wymaga; przy SameSite + Origin + custom header zwykle wystarcza.

Ważne: czyszczenie `401`/obsługa sesji w Angularze nie może polegać na odczycie tokenu z JS — Angular nie ma dostępu do `HttpOnly`, co jest zaletą.

### 5.4. XSS i nagłówki bezpieczeństwa

- **Nie przechowywać tokenu w `localStorage`/`sessionStorage`** — to główna rekomendacja. `document.cookie` nie zobaczy `HttpOnly`.
- Angular domyślnie escapuje interpolacje i blokuje niebezpieczne wiązania; **nie używać** `innerHTML`, `bypassSecurityTrustHtml` ani `eval` dla danych z API; unikać `DomSanitizer.bypassSecurityTrust*`.
- **CSP** ustawić w Nginx (najlepiej na hoście, żeby obejmował cały ruch): co najmniej
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`.
  Uwaga: Angular/PrimeNG wstawiają style inline (atrybuty `style`), więc `style-src 'unsafe-inline'` może być konieczne; nie osłabiać `script-src`. Jeśli w przyszłości pojawią się zewnętrzne fonty/ikony, dodać tylko konkretne źródła lub hostować lokalnie (PrimeIcons z npm).
- Pozostałe nagłówki: `Strict-Transport-Security` (ustawiane obecnie przez `UseHsts` w starym Web — po usunięciu Blazora przenieść do Nginx na hoście, np. `max-age=31536000; includeSubDomains` po potwierdzeniu polityki), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (kamera/mikrofon/geolokalizacja wyłączone), `X-Frame-Options: DENY` (lub `frame-ancestors 'none'`).
- `Cache-Control: no-store` dla odpowiedzi API zawierających dane sesji/użytkownika (szczególnie `/api/User/Me`, `/api/User/Login`, `/api/User/Logout`) — w Nginx lub w API.
- Nie umieszczać sekretów w kodzie Angulara (wszystko w bundlu jest publiczne); konfiguracja publiczna to tylko ścieżki/flagi.
- `AllowedHosts` API: dodać `shop.kzelman.pl` (obecnie `localhost;127.0.0.1;shop-api`), jeśli Nginx przekazuje `Host: shop.kzelman.pl`. Chroni przed Host header injection.
- Zależności: `npm audit`/Dependabot, pinowanie wersji, lockfile, przegląd PrimeNG/Angular pod kątem podatności; unikać zbędnych bibliotek.

### 5.5. Alternatywy i dlaczego nie są rekomendowane

| Wariant | Zalety | Wady | Ocena |
|---|---|---|---|
| **A. Ciasteczko HttpOnly + SameSite + CSRF (rekomendacja)** | Token niewidoczny dla JS (XSS nie kradnie sesji trwale), sesja przeżywa odświeżenie, rewokacja i TTL bez zmian, spójne z same-origin Nginx | Trzeba dodać CSRF (SameSite + Origin + custom header), zmiana API (cookie + `/Me`), wsparcie w okresie przejściowym | **Wybór** |
| B. `X-Token` w pamięci JS | Prosty, bez CSRF, bez zmian backendu | Sesja ginie po odświeżeniu; uciążliwe UX; przy `sessionStorage`/`localStorage` XSS kradnie token | Odrzucone |
| C. JWT w `localStorage` | Bezstanowo, popularne | Nie można unieważnić natychmiast (obecny logout/rewokacja traci sens), token czytelny dla XSS, brak korzyści przy jednym API | Odrzucone — pogorszyłoby obecne bezpieczeństwo |
| D. BFF (backend trzyma sesję i proxy do API) | Najbezpieczniejsze wzorce | To de facto powrót do serwerowego pośrednika (choć nie Blazor), więcej kodu; niepotrzebne przy same-origin API | Niepotrzebne |

### 5.6. Wygasanie sesji i zachowanie UX

- TTL 8 h bez zmian (konfiguracja `Auth:TokenLifetimeHours`); ciasteczko z tym samym `Max-Age`.
- Przy starcie SPA: `GET /api/User/Me`; jeśli `401` → stan anonimowy, brak pętli przekierowań.
- `auth.interceptor.ts`:
  - na `401` (poza `/api/User/Login` i `/api/User/Me`) → wyczyść sesję, pokaż toast „Sesja wygasła”, przekieruj na `/login?returnUrl=...` (z zabezpieczeniem przed wielokrotnym przekierowaniem przy równoległych żądaniach),
  - na `429` z `Retry-After` → komunikat o blokadzie logowania i czasie oczekiwania,
  - na `403` (CSRF/Origin) → czytelny komunikat błędu bezpieczeństwa,
  - na błędy sieci/5xx → toast z możliwością ponowienia.
- Wylogowanie w jednej karcie: opcjonalnie `BroadcastChannel`/`storage` event, żeby inne karty wyczyściły stan (ciasteczko jest wspólne, więc kolejne żądanie i tak zwróci `401`).
- Po stronie serwera nadal działa rewokacja i limit prób logowania; nie usuwać tych zabezpieczeń.

---

## 6. Komunikacja Angular ↔ API przez wspólną domenę i Nginx

### 6.1. Zasada: jedna domena, dwa prefiksy

- `https://shop.kzelman.pl/` → statyczne pliki SPA (Angular), fallback na `index.html` dla tras klienta.
- `https://shop.kzelman.pl/api/...` → proxy do `shop-api` w sieci Docker (`http://shop-api:8080`).
- Dzięki temu: brak CORS, ciasteczka same-origin (bez `SameSite=None`), prosty CSP (`connect-src 'self'`), brak ujawniania portu API (tylko wewnętrzna sieć Docker), jedno miejsce TLS.

### 6.2. Łańcuch proxy i nagłówki

```
Klient → Cloudflare (Full strict) → Nginx na hoście (TLS, port 443) → 127.0.0.1:5107
       → kontener shop-web (Nginx unprivileged, port 8080):
            /         → pliki statyczne SPA (try_files ... /index.html)
            /api/     → http://shop-api:8080
       → kontener shop-api (port 8080, tylko expose)
```

1. **Host Nginx** (`deploy/nginx/shop.kzelman.pl.conf`):
   - pozostaje wejściem TLS (Certbot); przekierowuje cały ruch na `http://127.0.0.1:5107`,
   - **WebSocket nie jest już potrzebny** — można usunąć `map $http_upgrade ...` i nagłówki `Upgrade`/`Connection` oraz skrócić `proxy_read_timeout` (np. 60 s); pozostawienie ich nie psuje SPA, ale to zbędny zapas i utrudnia zrozumienie konfiguracji,
   - przekazywać `Host $host`, `X-Forwarded-Proto $scheme`, `X-Forwarded-For` (uwaga na spoofing — patrz niżej),
   - dodać HSTS i ewentualnie nagłówki bezpieczeństwa/CSP na tym poziomie (obejmą statyki i API),
   - Cloudflare: SSL/TLS **Full (strict)**, brak cache dla `/` HTML i `/api/` (Cache Rules/Bypass), statyczne `/assets/*` mogą być cache'owane; nie jest wymagane włączanie WebSockets, ale nie szkodzi,
   - opcjonalnie rate limiting dla `/api/User/Login` (np. `limit_req_zone`) jako dodatkowa warstwa obok `LoginAttemptLimiter`; pamiętać, że bez skonfigurowania real IP od Cloudflare (`set_real_ip_from` + `real_ip_header CF-Connecting-IP`) wszystkie żądania widziane są z adresów Cloudflare.
2. **Kontener `shop-web` (Nginx unprivileged)**:
   - serwuje `/usr/share/nginx/html` (wynik `ng build`),
   - `location /api/ { proxy_pass http://shop-api:8080; ... }` — bez ucinania `/api` (brak końcowego `/` w `proxy_pass`), z `Host $host`, `X-Forwarded-*`, `Cache-Control: no-store` dla API,
   - `location / { try_files $uri $uri/ /index.html; }` — SPA fallback; **ważne**: nie może przechwytywać nieistniejących `/api/...` (dlatego osobny `location ^~ /api/` lub `location /api/` z wyższym priorytetem; nieznane `/api/...` mają zwrócić JSON/404 z API, nie `index.html`),
   - cache statyków: `index.html` `no-cache`, pliki z hashem w nazwie (`/assets/` lub główny katalog z hashem) `Cache-Control: public, max-age=31536000, immutable`; gzip dla JS/CSS/JSON; `server_tokens off`,
   - `client_max_body_size` np. `1m`; `proxy_read_timeout` ~30 s.
3. **API (`shop-api`)**:
   - pozostaje bez publikowanych portów (`expose: 8080`),
   - `AllowedHosts` w produkcji: dodać `shop.kzelman.pl` (np. `shop.kzelman.pl;shop-api;localhost;127.0.0.1`),
   - forwarded headers: obecnie API nie ma konfiguracji `ForwardedHeaders` (miał ją tylko stary `Shop.Web`). Jeśli API ma poprawnie widzieć schemat/IP (logi, przyszły rate limiting po IP, `Secure` ciasteczka jeśli uzależniane od schematu), dodać w `Shop.Api/Program.cs` obsługę `X-Forwarded-For`/`X-Forwarded-Proto` z `KnownProxies` = adres kontenera `shop-web` (np. statyczne IP `172.30.0.10`) + loopback, na wzór obecnego `Shop.Web/Program.cs` (walidacja wpisów `TrustedProxies`). **Nie ufać całej podsieci** — zgodnie z wcześniejszą decyzją o wąskim zaufaniu do proxy.
   - Jeśli kontener `shop-web` ma stałe IP w Compose, proxy DNS nie będzie się starzeć; alternatywnie w Nginx użyć `resolver 127.0.0.11 valid=10s` z `set $api ...` i `proxy_pass http://$api` (uwaga na zachowanie URI). Rekomendacja: statyczne IP w `shop-net` dla `shop-web` i `shop-api`, co też upraszcza `TrustedProxies`.

### 6.3. Szkic konfiguracji kontenera Nginx

```nginx
# src/Shop.Web.Angular/nginx/default.conf
server {
    listen 8080;
    server_name _;
    root /usr/share/nginx/html;
    index index.html;
    server_tokens off;

    gzip on;
    gzip_types text/plain text/css application/json application/javascript application/xml image/svg+xml;
    gzip_min_length 1024;

    # API — oddzielny prefiks, bez SPA fallback
    location /api/ {
        proxy_pass http://shop-api:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $http_x_forwarded_proto;
        proxy_set_header X-Forwarded-Host $host;
        proxy_read_timeout 30s;
        proxy_buffering on;
        add_header Cache-Control "no-store" always;
    }

    # Pliki z hashem — długi cache
    location ~* \.(?:js|css|woff2?|ttf|eot|svg|png|jpg|jpeg|gif|ico)$ {
        try_files $uri =404;
        expires 1y;
        add_header Cache-Control "public, max-age=31536000, immutable";
        access_log off;
    }

    # SPA fallback
    location / {
        try_files $uri $uri/ /index.html;
        add_header Cache-Control "no-cache";
    }
}
```

Uwagi:

- `X-Forwarded-Proto $http_x_forwarded_proto`: kontener Nginx jest za host Nginx (który ustawia `X-Forwarded-Proto $scheme`); jeśli host Nginx tego nie ustawi, lepiej `map`/`$scheme` z fallbackiem. Przy obecnym łańcuchu host Nginx → HTTP → kontener, `$scheme` w kontenerze to `http`, więc trzeba przekazać oryginalny nagłówek od hosta. Alternatywnie API może ustawiać `Secure` zawsze w Production i nie polegać na schemacie.
- `X-Forwarded-For`: na hoście (edge) lepiej ustawiać `$remote_addr` (po ewentualnym `real_ip` z Cloudflare), niż ślepo doklejać nagłówek od klienta (`$proxy_add_x_forwarded_for` na edge pozwala na spoofing pierwszego wpisu). W kontenerze `$proxy_add_x_forwarded_for` dokleja adres hosta i zachowuje łańcuch.
- Nie dodawać `location = /api` (bez slasha) do SPA fallback — jeśli API ma taką ścieżkę, obsłuży ją prefiks.

### 6.4. Development lokalny

- `ng serve` z `proxy.conf.json`: `/api` → `http://localhost:5143` (API w Visual Studio / `dotnet run`), dzięki czemu w dev również jest same-origin i ciasteczka działają bez CORS (`localhost:4200` → proxy → `localhost:5143`; cookie ustawione na `localhost` będzie wysyłane do proxy).
- Alternatywnie uruchomić cały stack w Compose (`shop-web` na `127.0.0.1:5107`), co odpowiada produkcji; do testów lokalnych można użyć `npm run build` + `docker compose build shop-web`.
- Jeśli w dev potrzebne jest bezpośrednie wołanie `http://localhost:5143` bez proxy, dodać **tylko w Development** politykę CORS z `AllowCredentials` i konkretnym originem `http://localhost:4200`; w produkcji CORS wyłączony.

---

## 7. Docelowa konfiguracja Docker Compose

### 7.1. Docelowy `docker-compose.yml` (szkic)

```yaml
name: shop

services:
  shop-api:
    build:
      context: .
      dockerfile: src/Shop.Api/Dockerfile
    restart: unless-stopped
    environment:
      - ASPNETCORE_ENVIRONMENT=Production
      - ConnectionStrings__ShopDb=Data Source=/app/data/shop.db
      - TrustedProxies=172.30.0.10          # statyczny adres kontenera shop-web (jeśli API czyta forwarded headers)
    volumes:
      - shop-data:/app/data
    expose:
      - "8080"
    networks:
      shop-net:
        ipv4_address: 172.30.0.11
    # opcjonalnie healthcheck po dodaniu endpointu /health i klienta HTTP w obrazie

  shop-web:
    build:
      context: .
      dockerfile: src/Shop.Web.Angular/Dockerfile
    restart: unless-stopped
    ports:
      - "127.0.0.1:5107:8080"              # host Nginx → kontener Nginx (SPA + /api)
    depends_on:
      - shop-api
    networks:
      shop-net:
        ipv4_address: 172.30.0.10
    read_only: true
    tmpfs:
      - /tmp
      - /var/cache/nginx
    security_opt:
      - no-new-privileges:true

volumes:
  shop-data:

networks:
  shop-net:
    driver: bridge
    ipam:
      config:
        - subnet: 172.30.0.0/24
          gateway: 172.30.0.1
```

Uwagi i decyzje:

- **Nazwa projektu `shop`**, `restart: unless-stopped`, kontenery nieuprzywilejowane, API tylko `expose`, Web na `127.0.0.1:5107`, podsieć `172.30.0.0/24` z bramą `172.30.0.1` — wszystkie wcześniejsze ustalenia zachowane.
- **Brak `shop-web` z .NET/Blazor** — nowy `shop-web` to Nginx z obrazu `nginxinc/nginx-unprivileged` (lub własnego obrazu na bazie Nginx) serwujący zbudowany Angular i proxy `/api/`. Kontener Nginx unprivileged słucha na 8080 i nie wymaga roota; pliki statyczne są w obrazie (read-only), cache/tmp w `tmpfs`.
- **Brak Node.js w runtime** — Node występuje wyłącznie w etapie `build` Dockerfile'a (obraz budowany w CI lub jednorazowo przy `docker compose build` na VPS; po zbudowaniu nie ma procesu Node).
- **`TrustedProxies` / `AllowedHosts`:** jeśli host Nginx przekazuje `Host: shop.kzelman.pl`, API musi mieć ten host w `AllowedHosts`; jeśli wolimy nie zmieniać `AllowedHosts` API, kontener Nginx mógłby ustawiać `Host shop-api:8080`, ale wtedy tracimy zgodność hosta w logach i trzeba pilnować Origin (Origin przechodzi niezależnie od Host). Rekomendacja: dodać `shop.kzelman.pl` do `AllowedHosts` API w `appsettings.Production.json`.
- **Statyczne IP:** przydatne dla `TrustedProxies` w API i stabilnego DNS w Nginx; trzeba pamiętać, że zmiana podsieci wymaga zmiany IP i `TrustedProxies` w obu miejscach.
- **Wolumen i uprawnienia:** bez zmian — `/app/data` w obrazie API ma właściciela `$APP_UID` (1654), nowy wolumen dziedziczy właściciela. Nie kopiować lokalnej bazy deweloperskiej do produkcji.
- **`deploy/systemd/*` i `deploy/*.env.example`:** to pozostałości wariantu bez Dockera (nieaktualne); nie są używane przez Compose. Po pełnym przejściu można je usunąć lub oznaczyć jako archiwalne (osobna decyzja porządkowa).
- **Host Nginx:** plik `deploy/nginx/shop.kzelman.pl.conf` pozostaje wiązany z `127.0.0.1:5107`; usunąć z niego obsługę WebSocket i `map`, dodać ewentualne nagłówki bezpieczeństwa/HSTS; TLS przez Certbot, Cloudflare Full (strict).

### 7.2. Dockerfile Angular (multi-stage, bez Node w runtime)

```dockerfile
# src/Shop.Web.Angular/Dockerfile
FROM node:22-alpine AS build
WORKDIR /app
COPY src/Shop.Web.Angular/package*.json ./
RUN npm ci
COPY src/Shop.Web.Angular/ ./
RUN npm run build -- --configuration production

FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY --from=build /app/dist/shop-web/browser /usr/share/nginx/html
COPY src/Shop.Web.Angular/nginx/default.conf /etc/nginx/conf.d/default.conf
EXPOSE 8080
# obraz nginx-unprivileged domyślnie działa jako użytkownik nieuprzywilejowany (UID 101)
```

- Nazwa katalogu wyjściowego `dist/<project-name>/browser` zależy od nazwy projektu w `angular.json` — dopasować przy tworzeniu.
- Wersje obrazów (`node:22-alpine`, `nginxinc/nginx-unprivileged:...`) należy przypiąć do konkretnej wersji/digestu w docelowej konfiguracji (unikamy pływających tagów, zgodnie z audytem wdrożeniowym).
- Dodać `node_modules/` i `dist/` do `.dockerignore` (i `.gitignore`), a `src/Shop.Web.Angular/package-lock.json` commitować.
- **Przyszłe GitHub Actions:** budowa i testy (`ni`, `npm ci`, `npm run test`, `npm run build`, testy E2E), budowa obrazów `shop-api` i `shop-web`, publikacja do rejestru (np. GHCR) i na VPS tylko `docker compose pull && docker compose up -d`; wtedy na VPS nie jest potrzebny nawet etap build z Node (Node zostaje w CI). Do czasu CI można budować przez `docker compose build` (Node tylko w tymczasowym etapie build).
- Ewentualny healthcheck: dodać w API endpoint `GET /health` (publiczny, bez danych) i albo klienta HTTP w obrazie API, albo healthcheck w warstwie Nginx/Compose; nie jest to warunek migracji frontendu, ale usprawnia `depends_on` i monitoring.

### 7.3. Wersjonowanie obrazów i wycofanie

- Oznaczać obrazy tagiem np. `shop-api:2026-12-31` / `shop-web:...` lub SHA commita; w Compose można używać `image:` + `build:`.
- W okresie migracji można uruchomić nowy frontend na osobnym porcie loopback (np. `127.0.0.1:5108`) obok starego Blazora na `5107`, z osobnym plikiem Nginx testowym/hostem testowym; **nie używać tej samej nazwy wolumenu** do testów (test na izolowanym projekcie `shop-test` i `-p`).
- Rollback: stary obraz `shop-web` (Blazor) i stary kontener/front pozostają dostępne do momentu zakończenia obserwacji; baza przed cutoverem zabezpieczona kopią.

---

## 8. Niezbędne zmiany backendu

Zmiany należy wprowadzać **etapami i addytywnie**, tak aby w okresie równoległego działania nadal działał stary Blazor (dopóki nie zostanie wyłączony). Wszystkie dotychczasowe poprawki bezpieczeństwa (hasła `PasswordHasher` + migracja starego SHA-256, tokeny jako hash, TTL, rewokacja, limit prób, rejestracja za tokenem, brak `SecretKey`, `AllowedHosts`, izolacja bazy) zostają.

### 8.1. Etap 1 — uwierzytelnianie przez ciasteczko (konieczne przed uruchomieniem Angulara)

| Zmiana | Plik / obszar | Szczegóły |
|---|---|---|
| Odczyt tokenu z ciasteczka lub `X-Token` | `Shop.Api/Program.cs` | Helper `GetRequestToken(context)`: najpierw `X-Token` (dla Blazora/klientów), potem ciasteczko `shop_session`. Brama i `Logout` korzystają z tego samego helpera. |
| Ustawianie ciasteczka przy logowaniu | `UserController.Login` | Po utworzeniu tokenu: `Response.Cookies.Append("shop_session", token, new CookieOptions { HttpOnly = true, Secure = true (w Production; w Development można zależnie od konfiguracji/HTTPS), SameSite = SameSiteMode.Strict, Path = "/", MaxAge = TimeSpan.FromHours(lifetimeHours) })`. W okresie przejściowym nadal zwracać token w treści dla Blazora; Angular go nie używa. |
| Logout czyści ciasteczko i jest idempotentny | `UserController.Logout` | Odczyt tokenu z nagłówka lub ciasteczka; jeśli jest — rewokacja; zawsze `Response.Cookies.Delete("shop_session", ...)` (z tymi samymi `Path`/`Secure`/`SameSite`); zwrócić `204` również przy braku/złym tokenie. Uwaga: obecna brama zwraca `401` zanim akcja się wykona — trzeba albo wyjąć logout z bramy (osobna obsługa w akcji), albo pozostawić 401 i mieć w Angularze czyszczenie stanu mimo błędu. Rekomendacja: uczynić logout publicznym (bezpieczne, bo tylko unieważnia własny token i czyści ciasteczko). |
| `GET /api/User/Me` | `UserController` (nowa akcja) | Odczyt tokenu z ciasteczka/nagłówka, sprawdzenie `AuthTokens` + `Users`, zwrot `{ login, expiresAt }` lub `401`. Może być chroniony bramą, ale przy wygasłym tokenie powinien zwrócić `401` bez wyjątku. |
| Ochrona CSRF | `Program.cs` (middleware) | Dla metod `POST/PUT/PATCH/DELETE` uwierzytelnionych **ciasteczkiem**: wymagać nagłówka `X-Requested-With: XMLHttpRequest` (lub `X-CSRF: 1`) i zgodnego `Origin` z listy dozwolonych (`https://shop.kzelman.pl`, ewentualnie lokalne originy w Development); w razie braku → `403`. Dla `X-Token` pominąć (nagłówek nie jest automatyczny). Nie dotyczy `POST /api/User/Login` (brak sesji). |
| CORS | — | **Nie dodawać** w produkcji (same-origin). W Development ewentualnie restrykcyjna polityka dla `http://localhost:4200` z credentials, jeśli rezygnujemy z dev proxy. |
| Forwarded headers w API | `Program.cs` | Na wzór `Shop.Web`: `ForwardedHeadersOptions` (`XForwardedFor | XForwardedProto`), `KnownProxies` = loopback + adres kontenera `shop-web` (z konfiguracji `TrustedProxies`, walidacja IP). Opcjonalne, ale zalecane dla poprawnych logów/IP i przyszłego rate limitingu. |
| `AllowedHosts` API | `appsettings.Production.json` | Dodać `shop.kzelman.pl` obok `localhost;127.0.0.1;shop-api`, jeśli Nginx przekazuje Host `shop.kzelman.pl`. |
| Nagłówki odpowiedzi | API/Nginx | `Cache-Control: no-store` dla ścieżek `/api/User` (szczególnie Login/Logout/Me), globalnie dla `/api/` w Nginx. |

### 8.2. Etap 2 — luki funkcjonalne potrzebne do pełnej zgodności i lepszego UX

| Zmiana | Powód | Propozycja | Zgodność wsteczna |
|---|---|---|---|
| `GET /api/Product` — łączna liczba wyników | Obecny Blazor nie ma końca paginacji; Angular business UI powinien wiedzieć, czy „Następna” jest dostępna, i pokazać licznik | Dodać nagłówek `X-Total-Count` (i ewentualnie `Access-Control-Expose-Headers` niepotrzebne przy same-origin) oraz walidację `page >= 1` i `search` długości; existing odpowiedź nadal tablica `Product[]` | W pełni addytywne |
| `GET /api/Product/{id}` | Szczegóły zamówienia potrzebują nazwy/ceny produktu, a obecny `GET /api/Product` zwraca tylko pierwsze 10; Naprawia F-26 | Nowa akcja zwracająca `Product` lub `404`; alternatywnie `GET /api/Product?pageSize=...` z limitem | Addytywne |
| `GET /api/Order/{id}` (opcjonalnie) | Nagłówek/istnienie zamówienia, walidacja `orderId` | Nowa akcja lub na razie wystarczy lista `GET /api/Order` | Addytywne |
| `POST /api/Order` zwraca `id` | Brak UI tworzenia zamówienia; przyszłe funkcje | Zwrócić `201`/`200` z `{ id }` i `Location` zamiast `void`; sprawdzić, że stare wywołania nie polegają na pustym ciele (Blazor nie używa) | Bezpieczne |
| Walidacja `OrderItem` | Obecnie dowolna ilość/cena/produkt; cena z klienta | Walidacja `Quantity > 0`, `Price >= 0`, istnienie `Order` i `Product`; rozważyć pobieranie ceny z `Products` serwerowo zamiast ufania klientowi (snapshot ceny nadal wart rozważenia) | Zmiana zachowania dla błędnych danych — uzgodnić z biznesem; w testach Parity uwzględnić |
| `DELETE /api/Product/{id}` — spójność zamówień | Produkt usunięty, pozycje zostają | Zdecydować: blokada usuwania produktu użytego w zamówieniu (409) lub kaskada/soft delete; nie zmieniać bez decyzji | Wymaga decyzji |
| Ustandaryzowanie błędów | Angular potrzebuje rozróżniać błędy i tłumaczyć je | Opcja A: zostać przy tekstach (Angular mapuje statusy i waliduje lokalnie); Opcja B (po usunięciu Blazora): `ProblemDetails` z kodami błędów. W okresie przejściowym nie zmieniać formatu odpowiedzi, żeby nie psuć Blazora | Opcja B po cutoverze |
| `GET /health` | Healthcheck Compose/monitoring | Publiczny `GET /health` zwracający `200` bez danych wrażliwych; dodać do wyjątków bramy | Addytywne |
| Indeksy/SQLite | Wydajność/przyszłość | `AuthTokens.TokenHash` ma UNIQUE (indeks istnieje); rozważyć `PRAGMA busy_timeout`, `journal_mode=WAL` i indeksy przy wzroście ruchu — nie blokuje migracji frontu | Osobny temat |
| Walidacja długości pól | Bezpieczeństwo/UX | Limity długości `Name` (np. 200) itp. w API i formularzach | Uzgodnić |

### 8.3. Etap 3 — po usunięciu Blazora (opcjonalne porządki)

- Usunąć zwracanie tokenu w treści `POST /api/User/Login` (zostaje tylko ciasteczko), jeśli wcześniej utrzymywano kompatybilność z Blazorem.
- Ewentualnie ujednolicić odpowiedzi błędów do `ProblemDetails` i dodać kody błędów do tłumaczeń PL/EN.
- Ewentualnie `GET /api/User/Me` rozszerzyć o role, jeśli w przyszłości dodane zostaną uprawnienia.
- `Shop.Shared` może pozostać dla API; rozważyć wydzielenie DTO żądań/odpowiedzi (nie jest konieczne dla Angulara).

### 8.4. Czego nie zmieniać

- Nie usuwać `PasswordHasher` ani migracji starego SHA-256.
- Nie zmieniać modelu `AuthTokens` (hash tokenu, TTL, rewokacja) na JWT.
- Nie osłabiać walidacji rejestracji/logowania ani limitu prób (`LoginAttemptLimiter`); nie otwierać `POST /api/User` publicznie.
- Nie publikować portu API na hoście w produkcji.
- Nie dodawać szerokiego CORS ani `TrustedProxies` dla całej podsieci.

---

## 9. Testy i kryteria jakości

### 9.1. Poziomy testów

| Poziom | Narzędzia | Zakres |
|---|---|---|
| Testy jednostkowe backendu | xUnit (lub NUnit) + `Microsoft.AspNetCore.Mvc.Testing` (`WebApplicationFactory`), tymczasowa baza SQLite w `%TEMP%`/katalogu testowym | Brama (publiczny tylko `POST /api/User/Login`; `GET /health`); logowanie: sukces + ciasteczko z atrybutami, złe dane `401`, limit `429` z `Retry-After`; logout: rewokacja, czyszczenie ciasteczka, ponowne użycie tokenu `401`, idempotencja; wygaśnięcie tokenu (modyfikacja `ExpiresAt`) → `401`; `GET /api/User/Me`; CSRF: żądanie mutujące z ciasteczkiem bez `Origin`/custom header → `403`, z `X-Token` → dozwolone, poprawny Origin → dozwolone; produkty: walidacja, CRUD, paginacja, search, `X-Total-Count`, `GET /{id}`, `404`, niepoprawne `page`; zamówienia/pozycje: pobieranie, dodawanie, walidacja; `AllowedHosts` (zły Host → `400`); `--create-admin` na temp. bazie |
| Testy jednostkowe Angulara | Test runner zgodny z wersją Angular CLI (Jest/Vitest/Karma — wybrać wspierany w wersji projektu), `HttpTestingController` | `AuthService` (login, logout, restore, wygasanie, obsługa 401), `authGuard`/`guestGuard` (z `returnUrl`), interceptory (CSRF header dla POST/PUT/DELETE, brak dla GET; 401 → przekierowanie; 429 → komunikat), `ProductService`/`OrderService` (mapowanie odpowiedzi, `X-Total-Count`), `TranslationService` (PL/EN, zapis `localStorage`, `<html lang>`), walidatory formularzy (nazwa, ilość > 0, cena > 0, format ceny z przecinkiem/kropką), komponenty: lista produktów (paginacja, suma, brutto, edycja/anulowanie, usuwanie z potwierdzeniem), szczegóły zamówienia (grupowanie pozycji, suma, liczba pozycji, dodawanie), strona logowania (błąd/429) |
| Testy kontraktowe | Testy na prawdziwym API w trybie Development/testowym lub skrypt porównujący przykładowe JSON-y z interfejsami TS | Zgodność camelCase, typów pól, formatu daty, kodów statusów i nagłówka `X-Total-Count`; ewentualnie generowanie typów z OpenAPI (tylko w buildzie/dev, nie wystawiać OpenAPI w produkcji) |
| Testy E2E | Playwright (lub Cypress) przeciwko uruchomionemu stackowi (lokalnie/CI, izolowana baza) | Pełne scenariusze użytkownika (patrz niżej) |
| Testy bezpieczeństwa | Testy automatyczne + ręczny przegląd + opcjonalnie OWASP ZAP baseline | Ciasteczko: `HttpOnly`, `Secure`, `SameSite`, `Path`, brak tokenu w `localStorage`/`sessionStorage`/`document.cookie`; CSRF: cross-site POST odrzucony; `401` po wylogowaniu i wygaśnięciu; CSP i nagłówki bezpieczeństwa obecne; `npm audit`/`dotnet list package --vulnerable`; skan obrazów; test XSS przez wprowadzenie znaczników w nazwie produktu (powinny być escapowane); brak OpenAPI w produkcji |
| Testy wdrożeniowe (na izolowanym środowisku) | `docker compose -p shop-test ...` | Build obrazów, start, `docker compose config`, brak publikacji portu API, `127.0.0.1:5107` odpowiada, `/api/` działa przez kontener Nginx, `/products` deep link działa po odświeżeniu (SPA fallback), zły Host → `400`/odrzucenie, uprawnienia wolumenu `1654:1654`, health/ready |

### 9.2. Scenariusze E2E (minimalny zestaw)

1. Wejście na `/` — strona główna w PL; zmiana na EN zmienia teksty, po odświeżeniu język pozostaje EN (i nie zmienia języka innym użytkownikom — test w dwóch kontekstach przeglądarki).
2. Wejście na `/products` bez sesji → przekierowanie na `/login?returnUrl=/products`; po zalogowaniu powrót na `/products`.
3. Logowanie błędne → komunikat; 5 nieudanych prób → komunikat o blokadzie (`429` z czasem oczekiwania); konto zablokowane czasowo odrzuca logowanie.
4. Logowanie poprawne → lista produktów; odświeżenie strony (F5) → nadal zalogowany (sesja z ciasteczka); nowa karta → także zalogowana.
5. Produkty: dodanie (walidacja pustych pól, ilość/cena ≤ 0, cena z przecinkiem), edycja, anulowanie, usuwanie z potwierdzeniem; wyszukiwanie; paginacja (gdy istnieje > 10 produktów — test z 12 produktami: Następna aktywna na stronie 1, nieaktywna na ostatniej, licznik stron); suma i brutto na stronie zgodne z formułami.
6. Zamówienia: lista z datą `dd.MM.yyyy`; klik w zamówienie → szczegóły; szczegóły bez sesji → przekierowanie na login (nie błąd); grupowanie pozycji o tym samym produkcie i cenie; suma i liczba pozycji; dodanie pozycji produktem spoza pierwszych 10 (test z 12 produktami — produkt z drugiej strony dostępny).
7. Wylogowanie → token unieważniony (bezpośrednie żądanie `/api/Product` z tym samym ciasteczkiem → `401`); odświeżenie → brak dostępu; ponowne logowanie działa.
8. Wygaszenie sesji (test na krótkim TTL w środowisku testowym) → komunikat i przekierowanie na login; brak pętli przekierowań.
9. Bezpieczeństwo w przeglądarce: brak tokenu w `localStorage`/`sessionStorage`; `document.cookie` nie zawiera `shop_session`; nagłówki CSP/HSTS/nosniff obecne; wpisanie `<script>` w nazwę produktu wyświetla się jako tekst.
10. Responsywność: menu na wąskim ekranie, tabela/przewijanie, dialog na mobile.

### 9.3. Kryteria wyjścia dla migracji (definition of done)

- Wszystkie pozycje macierzy zgodności funkcjonalnej (sekcja 11) zaimplementowane i potwierdzone testem lub ręcznym scenariuszem z dowodem.
- Testy backendu, Angulara, E2E i security przechodzą w CI (lub lokalnie w pierwszym etapie, jeśli CI jeszcze nie ma) na izolowanej bazie.
- `dotnet build Shop.slnx -c Release` bez błędów/ostrzeżeń, `docker compose config` poprawny, build obrazów przechodzi.
- Weryfikacja na izolowanym środowisku Docker (nie tylko lokalny `ng serve`): Nginx SPA fallback, `/api/` proxy, ciasteczka, brak portu API na hoście, zły Host odrzucony.
- Brak regresji bezpieczeństwa względem listy z `SHOP_DEPLOYMENT_CHANGES.md` i `SHOP_DOCKER_DEPLOYMENT.md`.
- Próba wycofania (rollback) opisana i sprawdzona co najmniej na środowisku testowym (powrót do starego obrazu Blazor z kompatybilnym logowaniem `X-Token` — dlatego faza przejściowa utrzymuje oba mechanizmy).

---

## 10. Kolejność migracji (etapy)

Poniżej etapy zależne od siebie; nie przechodzić dalej bez spełnienia kryteriów wyjścia etapu. Brak szacunków czasowych — kolejność i zależności.

### Etap 0 — Przygotowanie i zamrożenie stanu

- Inwentaryzacja i macierz zgodności (sekcja 11) jako dokument roboczy; zrzuty ekranów obecnego UI (lokalnie, bez zmian w repo) jako materiał referencyjny.
- Backup lokalnej bazy i utworzenie gałęzi roboczej (decyzja o commicie należy do użytkownika — bez automatycznych commitów).
- Uruchomienie obecnych przepływów na tymczasowej bazie, żeby potwierdzić kontrakt API (kody, nagłówki, format).
- Wybór wersji Angular/PrimeNG i weryfikacja zgodności; przygotowanie szkieletu CI (opcjonalnie na tym etapie lub przed etapem 6).

### Etap 1 — Backend: uwierzytelnianie ciasteczkiem (addytywnie)

- Implementacja z sekcji 8.1: ciasteczko, odczyt z ciasteczka lub `X-Token`, `GET /api/User/Me`, idempotentny logout, CSRF (SameSite + nagłówek + Origin), `AllowedHosts`, forwarded headers API, `no-store`.
- Testy backendu dla nowych i starych ścieżek (w tym kompatybilność `X-Token` dla Blazora).
- Weryfikacja: stary Blazor nadal się loguje, wylogowuje i działa; nowe endpointy działają na tymczasowej bazie.
- **Nie wdrażać na produkcję** w tym etapie bez decyzji; zmiany mają być bezpieczne dla starego frontu.

### Etap 2 — Backend: luki funkcjonalne (addytywnie)

- `X-Total-Count` i walidacja `page`/`search`, `GET /api/Product/{id}`, ewentualnie `GET /api/Order/{id}` i `POST /api/Order` zwracające `id`, walidacja `OrderItem` (po decyzji), `GET /health`.
- Testy i weryfikacja zgodności ze starym Blazorem (stare odpowiedzi niezmienione w kształcie).

### Etap 3 — Szkielet Angular

- Projekt `src/Shop.Web.Angular/` (`ng new` bez SSR), PrimeNG + motyw + PrimeIcons, struktura katalogów z sekcji 4, `proxy.conf.json`, konfiguracja `strict`, budżety, lint/test.
- `ShellComponent` (sidebar/topbar), routing z guardami, `AuthService` + interceptory + `TranslationService`, strony Home/Login/NotFound, integracja logowania przez ciasteczko i `GET /api/User/Me`.
- Kryterium: logowanie/wylogowanie/odświeżenie sesji, ochrona tras, PL/EN, build produkcyjny przechodzi.

### Etap 4 — Produkty (paritet)

- `ProductsPageComponent`: `p-table` z paginacją/sortowaniem/wyszukiwaniem, kolumny Id/Nazwa/Ilość/Cena/Total/Brutto/Akcje, suma strony, `p-dialog` dodawania/edycji z walidacją, `p-confirmDialog` usuwania, toasty.
- Testy jednostkowe/komponentowe i E2E dla produktów.
- Kryterium: wszystkie funkcje F-12…F-20 działają, w tym przypadki brzegowe (pusty wynik, błąd walidacji API, cena z przecinkiem, produkty na kolejnych stronach).

### Etap 5 — Zamówienia i szczegóły

- `OrdersPageComponent` i `OrderDetailsPageComponent`: lista, linki, grupowanie, suma, liczba pozycji, wybór produktu (z endpointu/pełnej listy), dodawanie pozycji, obsługa błędów, ochrona tras.
- Testy E2E (w tym produkt spoza pierwszych 10).
- Kryterium: F-21…F-26 zrealizowane; zdecydowane, które zachowania są celowo poprawione (np. pełna lista produktów, ochrona logowaniem) i opisane w macierzy.

### Etap 6 — Styl biznesowy, dostępność, jakość

- Dopracowanie UI (layout, motyw, responsywność, stany puste/szkielet, komunikaty PL/EN, spójne formatowanie kwot/dat), dostępność (aria, klawiatura, kontrast), optymalizacja bundla (lazy routes, budżety).
- Uzupełnienie testów jednostkowych/E2E/security; przegląd `npm audit`.

### Etap 7 — Docker/Nginx na izolowanym środowisku

- `src/Shop.Web.Angular/Dockerfile` i `nginx/default.conf`; tymczasowy serwis `shop-web-angular` w osobnym pliku Compose (np. `docker-compose.angular.yml`, port `127.0.0.1:5108`) lub w projekcie testowym `shop-test` — **nie zastępować jeszcze produkcyjnego `shop-web`**.
- Konfiguracja host Nginx dla środowiska testowego (np. dodatkowy port/host testowy lub `curl -H "Host: shop.kzelman.pl"` na 5108), testy E2E na izolowanej bazie.
- Kryterium: pełny paritet na środowisku kontenerowym, testy bezpieczeństwa nagłówków i ciasteczek w konfiguracji Nginx, sprawdzony rollback.

### Etap 8 — Cutover produkcyjny (osobna decyzja i okno serwisowe)

- Kopia bezpieczeństwa bazy (`sqlite3 .backup` lub zatrzymanie zapisów + kopia wolumenu) i weryfikacja `PRAGMA integrity_check`.
- Wdrożenie obrazów nowego frontendu i API na VPS (przez Compose/CI); aktualizacja host Nginx (usunięcie WebSocket, ew. nagłówki bezpieczeństwa) i Cloudflare (Full strict, cache bypass dla HTML/API).
- Przełączenie `shop-web` z Blazora na nowy kontener (port 5107); weryfikacja `/`, logowanie, CRUD, szczegóły zamówień, PL/EN, nagłówki, brak publicznego portu API.
- Okres obserwacji: stary obraz/kontener Blazora i kopia bazy pozostają dostępne do wycofania; monitorowanie logów Nginx/API i błędów frontendu.
- Kryterium: brak incydentów w ustalonym okresie obserwacji, wszystkie scenariusze E2E/checklisty potwierdzone na produkcji (bez danych testowych na produkcyjnej bazie!).

### Etap 9 — Usunięcie Blazora (dopiero po pełnej zgodności)

Szczegóły w sekcji 11.2. Kolejność: potwierdzenie kryteriów → usunięcie `Shop.Web` z rozwiązania i plików wdrożeniowych → porządki w API (usunięcie zwracania tokenu w treści, ewentualne `ProblemDetails`) → aktualizacja dokumentacji i `.dockerignore` → weryfikacja builda/Compose → usunięcie starych obrazów po okresie obserwacji.

---

## 11. Zgodność funkcjonalna i plan usunięcia Blazora

### 11.1. Macierz zgodności (do wypełniania dowodami w trakcie migracji)

| ID | Funkcja | Stan docelowy w Angular | Status | Dowód (test/scenariusz) |
|---|---|---|---|---|
| F-01 | Layout/nawigacja | Shell z sidebar/topbar, linki Home/Produkty/Zamówienia | do zrobienia | — |
| F-02 | PL/EN | Przełącznik języka per użytkownik, zapamiętany w `localStorage`, tłumaczenia PrimeNG, bez przeładowania | do zrobienia | — |
| F-03 | Stan logowania w nawigacji | Menu użytkownika + wyloguj / zaloguj | do zrobienia | — |
| F-04 | Strona główna | Hero/karty, zaktualizowany tekst (bez „Blazor”) | do zrobienia | — |
| F-05 | 404 | Zlokalizowana strona 404 | do zrobienia | — |
| F-06 | Błąd aplikacji | Globalny handler + przyjazny ekran błędu (PL/EN) | do zrobienia | — |
| F-07 | Logowanie | Formularz + ciasteczko + obsługa 400/401/429 | do zrobienia | — |
| F-08 | Ochrona stron | Guardy dla Products/Orders/OrderDetails + redirect z returnUrl | do zrobienia | — |
| F-09 | Wylogowanie | POST Logout + rewokacja + czyszczenie ciasteczka/stanu | do zrobienia | — |
| F-10 | Nagłówek/credentials | Ciasteczko same-origin; brak tokenu w JS; CSRF header | do zrobienia | — |
| F-11 | Rejestracja | Brak UI (jak obecnie) — endpoint chroniony pozostaje | zgodne z obecnym | — |
| F-12 | Lista produktów + paginacja | `p-table` + paginator z `X-Total-Count`, walidacja stron | do zrobienia | — |
| F-13 | Wyszukiwanie | Pole wyszukiwania (z ewentualnym debounce) + reset strony | do zrobienia | — |
| F-14 | Dodawanie produktu | Dialog + walidacja + POST + toast | do zrobienia | — |
| F-15 | Edycja produktu | Dialog w trybie edycji + PUT + anulowanie | do zrobienia | — |
| F-16 | Usuwanie produktu | Potwierdzenie + DELETE + odświeżenie | do zrobienia | — |
| F-17 | Kolumny/tabela (w tym Brutto) | Id, Nazwa, Ilość, Cena, Total, Brutto, Akcje z zachowaniem formuł | do zrobienia (potwierdzić formułę Brutto) | — |
| F-18 | Suma strony | Suma `Quantity * Price` bieżącej strony | do zrobienia | — |
| F-19 | Ładowanie/błędy | Skeleton/toasty/alerty PL/EN | do zrobienia | — |
| F-20 | Walidacja formularzy | Walidacja klienta + czytelne błędy API (fallback) | do zrobienia | — |
| F-21 | Lista zamówień | Tabela z datą `dd.MM.yyyy`, linki do szczegółów | do zrobienia | — |
| F-22 | Szczegóły zamówienia | Tabela pozycji + suma + liczba pozycji | do zrobienia | — |
| F-23 | Grupowanie pozycji | Grupowanie po `productId` + `price`, sumowanie ilości | do zrobienia | — |
| F-24 | Dodawanie pozycji | `p-select` + ilość + POST + odświeżenie | do zrobienia | — |
| F-25 | Tworzenie zamówienia w UI | Pozostaje poza zakresem paritetu (brak w Blazorze); ewentualnie później | zgodne z obecnym | — |
| F-26 | Poprawki szczegółów zamówienia | Pełna lista produktów (przez `GET /api/Product/{id}` lub pełną listę), brak sztywnego `selectedProductId = 3`, ochrona logowaniem | do zrobienia (celowe poprawki — uzgodnić) | — |
| — | 8 poprawki bezpieczeństwa | `PasswordHasher`, tokeny hash+TTL+rewokacja, limiter, rejestracja za tokenem, `AllowedHosts`, brak `SecretKey`, izolacja bazy, non-root | zachowane + nowe cookie/CSRF | — |

**Celowe różnice względem Blazora (do zaakceptowania przed cutoverem):**

1. Język PL/EN jest per użytkownik (w przeglądarce), a nie globalny na serwerze.
2. Sesja przeżywa odświeżenie strony i jest współdzielona między kartami (ciasteczko), a wylogowanie wylogowuje wszystkie karty — lepsze UX i bezpieczniejszy model; wymaga świadomej akceptacji.
3. Strona szczegółów zamówienia wymaga logowania i pokazuje produkty spoza pierwszych 10.
4. Logowanie pokazuje osobny komunikat dla `429` (blokada) zamiast „Złe hasło”.
5. Paginacja ma prawdziwy koniec/listę stron (dzięki `X-Total-Count`).
6. Usuwanie produktu ma potwierdzenie; formularze mają walidację i czytelne komunikaty.
7. 404/Error są zlokalizowane.

### 11.2. Warunki i procedura usunięcia Blazora

**Warunki usunięcia (wszystkie muszą być spełnione):**

1. Wszystkie pozycje macierzy 11.1 mają status „zgodne” z dowodem (test automatyczny lub udokumentowany scenariusz ręczny).
2. Nowy frontend działa na produkcji przez pełny okres obserwacji (ustalony przez użytkownika, bez incydentów krytycznych; brak zgłoszeń utraty funkcji).
3. Wszystkie dotychczasowe poprawki bezpieczeństwa potwierdzone testami (w tym nowe: ciasteczko, CSRF, nagłówki, brak tokenu w JS).
4. Próba wycofania z nowego frontendu do starego została opisana i sprawdzona; stare obrazy/kontenery i kopia bazy są dostępne do końca obserwacji.
5. Zaktualizowana dokumentacja (`SHOP_DEPLOYMENT_*`, ewentualnie nowy raport wdrożeniowy) opisuje nową architekturę; `deploy/nginx/shop.kzelman.pl.conf` nie wymaga WebSocketów.
6. Użytkownik wyraźnie zdecydował o usunięciu (osobny etap po cutoverze, nie robione automatycznie w ramach migracji).

**Zakres usunięcia (po spełnieniu warunków):**

- Usunąć projekt `src/Shop.Web/` (cały katalog: `.csproj`, `Program.cs`, `AuthState.cs`, `TokenHandler.cs`, `Lang.cs`, `Components/`, `wwwroot/lib/bootstrap`, `Dockerfile`, `appsettings*.json`, `Properties/`).
- Usunąć `Shop.Web` z `Shop.slnx`.
- Usunąć serwis `shop-web` (obraz Blazor) z `docker-compose.yml` i zastąpić go nowym `shop-web` (Nginx + Angular) — nowy serwis może od początku nosić nazwę `shop-web`, a stary w okresie przejściowym działać pod inną nazwą/portem; ostatecznie zostaje tylko nowy.
- Usunąć z host Nginx (`deploy/nginx/shop.kzelman.pl.conf`) `map $http_upgrade ...` i nagłówki WebSocket, skrócić timeout; dodać docelowe nagłówki bezpieczeństwa, jeśli nie są w innym miejscu.
- Usunąć/usunąć z dokumentacji odniesienia do `deploy/systemd/*` i `deploy/*.env.example` (nieaktualny wariant bez Dockera) — po decyzji porządkowej.
- Zaktualizować `.dockerignore`/`.gitignore`: dodać `**/node_modules`, `**/dist` (jeśli budujemy lokalnie) i upewnić się, że kontekst Dockera nie zawiera zbędnych plików; `database/` i `*.db` już są wykluczone.
- W `Shop.Api`: przejrzeć kod pod kątem pozostałości kompatybilności z Blazorem (np. zwracanie tokenu w treści `Login`, ewentualny wyjątek dla starych ścieżek) i usunąć dopiero po potwierdzeniu, że nic ze starego frontu nie jest używane. Nie usuwać `Shop.Shared`, dopóki API go używa.
- Po okresie obserwacji usunąć stare obrazy/kontenery Blazora i nieużywane pliki; zachować kopię bazy i ewentualną możliwość odtworzenia z repozytorium (tag/commit).
- Weryfikacja końcowa: `dotnet build Shop.slnx -c Release` (tylko `Shop.Api` i `Shop.Shared`), `docker compose config`, build obu obrazów, testy backendu/Angular/E2E na izolowanym środowisku, `docker compose up` i smoke test na testowej bazie.

**Czego nie usuwać przed pełną zgodnością:** starego frontu, starych obrazów, kopii bazy, mechanizmu `X-Token` (dopóki coexistuje Blazor), jakichkolwiek poprawek bezpieczeństwa.

---

## 12. Ryzyka techniczne i bezpieczeństwa

### 12.1. Ryzyka techniczne

| Ryzyko | Skutek | Prawdopodobieństwo / wpływ | Mitygacja |
|---|---|---|---|
| Ciasteczko a różne konfiguracje `Secure`/`SameSite` (dev HTTP vs prod HTTPS, Cloudflare, `/api` path) | Brak wysyłania ciasteczka, pętla logowania | Średnie / wysokie | Konfiguracja zależna od środowiska (Production zawsze `Secure`); testy E2E na izolowanym środowisku; `Path=/` (lub spójny `/api` wszędzie); `__Host-` tylko w HTTPS |
| CSRF po wprowadzeniu ciasteczek | Wykonywanie akcji w imieniu użytkownika | Niskie przy poprawnej konfiguracji / krytyczne | SameSite + Origin + wymagany nagłówek `X-Requested-With`/`X-CSRF`; testy negatywne |
| XSS przez dane z API (nazwy produktów, loginy) lub biblioteki | Kradzież sesji (ograniczona przez HttpOnly), działania w przeglądarce | Niskie / wysokie | Angular escaping, zakaz `innerHTML`/`bypassSecurityTrust`, CSP, aktualizacje zależności, testy z payloadem XSS |
| Stare i nowe API różnią się kontraktem (camelCase, daty, brak `X-Total-Count`) | Błędy typów, puste listy, błędne daty | Średnie / średnie | Testy kontraktowe, etap addytywny, walidacja `X-Total-Count` z fallbackiem |
| Strefa czasowa dat zamówień (`DateTime` bez `Kind`, SQLite TEXT, `Convert.ToDateTime` wg kultury) | Przesunięcie daty o dzień/godziny w Angularze | Średnie / średnie | Ustalić format: API zwraca ISO 8601 z jednoznaczną strefą lub `date` bez czasu; testy z różnymi strefami; formatowanie `dd.MM.yyyy` spójne |
| Różnice parsowania liczb (przecinek/kropka w PL/EN) | Błędne ceny, błędne zapisy | Średnie / wysokie | `p-inputnumber` z polskim locale lub własny parser; zawsze wysyłać do API liczbę JSON z kropką; testy jednostkowe i E2E |
| Brak licznika stron / paginacja po stronie API (10 na stronę) | UI nie wie o końcu listy; szczegóły zamówień bez produktów spoza pierwszej strony | Pewne (obecnie) / średnie | Etap 2: `X-Total-Count`, `GET /api/Product/{id}`; test z > 10 produktami |
| Nginx SPA fallback przechwytuje `/api/...` lub nieznane API zwraca `index.html` | Błędy API maskowane jako HTML, trudne debugowanie | Średnie / średnie | Osobny `location /api/`, testy `curl` nieistniejącego endpointu API (oczekiwany JSON/404, nie HTML) |
| Zła konfiguracja `X-Forwarded-*` (spoofing, brak protokołu) | Błędne IP w logach/limitach, `Secure` cookie problemy | Średnie / średnie | Sanitacja XFF na hoście, `KnownProxies` tylko konkretne IP (statyczne IP kontenera), testy |
| Brak `TrustedProxies`/`AllowedHosts` w API po przejściu na proxy kontenerowe | `400 Bad Request`, błędne logi | Pewne bez zmian / średnie | Etap 1: dodać `shop.kzelman.pl` do `AllowedHosts` i forwarded headers z wąskim `KnownProxies`; testy Host |
| Stale DNS w Nginx do `shop-api` po restarcie kontenera | `502 Bad Gateway` po recreacji API | Średnie / średnie | Statyczne IP w Compose dla `shop-api` (i `shop-web`) lub `resolver` z krótkim TTL; test restartu kontenera API |
| Brak procesu Node na VPS — build obrazu wymaga Node | Niemożność budowania na VPS bez Node (jeśli nie ma Dockera/CI) | Niskie / niskie | Build w etapie Docker (Node tymczasowo w kontenerze build) lub w GitHub Actions z publikacją obrazu do rejestru; decyzja o CI |
| Rozmiar/prędkość startu aplikacji Angular + PrimeNG | Wolniejszy pierwszy render na słabym łączu | Średnie / niskie | Lazy loading tras, budżety, kompresja Nginx, cache statyków, unikanie zbędnych bibliotek |
| Ciche utworzenie pustej bazy przy złej ścieżce | Utrata danych produkcyjnych z oczu | Niskie / krytyczne | Niezmieniona polityka: produkcyjna ścieżka `/app/data/shop.db` w wolumenie; weryfikacja po starcie (liczba produktów/zamówień, logi); kopia przed cutoverem |
| Równoległe działanie Blazor + Angular z różnymi mechanizmami auth | Niespójności, ujawnienie tokenu w treści | Średnie / średnie | Etap przejściowy krótki, oba mechanizmy obsługiwane jawnie; po cutoverze usunięcie zwracania tokenu w treści; testy obu ścieżek |
| Nieaktualne skrypty/deploy (systemd, env example) mylą operatora | Błędne wdrożenie | Średnie / niskie | Oznaczyć jako archiwalne lub usunąć w etapie porządków; dokumentacja wdrożeniowa tylko dla Compose |
| Brak testów/CI na starcie | Regresje wykrywane na produkcji | Wysokie / wysokie | Etap 0/1: wprowadzić testy backendu i Angulara oraz CI (lub przynajmniej lokalne zestawy przed każdym etapem) |
| SQLite przy równoległych żądaniach (brak WAL/busy_timeout) | „database is locked”, błędy zapisu | Niskie/średnie przy małym ruchu / średnie | Nie jest blokadą migracji, ale warto dodać `busy_timeout`/WAL w osobnym zadaniu; testy obciążeniowe |

### 12.2. Ryzyka bezpieczeństwa (po migracji i w trakcie)

- **Utrata ochrony CSRF przez ciasteczka** — główne ryzyko nowego modelu; mitygacja opisana w 5.3, testy negatywne obowiązkowe.
- **Osłabienie CSP przez `unsafe-inline`/`unsafe-eval`** — nie dodawać `unsafe-eval`; `style-src 'unsafe-inline'` ograniczyć do stylów, jeśli możliwe; rozważyć nonce/hash dla stylów w przyszłości.
- **Token w treści logowania w okresie przejściowym** — dostępny dla JS tylko na żądanie logowania (Angular go ignoruje); po cutoverze usunąć; nie logować odpowiedzi logowania.
- **Brak ról** — każdy zalogowany ma pełny dostęp (stan obecny); migracja nie pogarsza, ale warto zaplanować role osobno. Rejestracja jest za tokenem, więc nie ma otwartej rejestracji.
- **Rate limiting** — `LoginAttemptLimiter` w pamięci jednej instancji; zachować; rozważyć limit w Cloudflare/Nginx i ewentualnie kluczowanie po IP + loginie; pamiętać o poprawnym real IP.
- **Nagłówki bezpieczeństwa** — po usunięciu `Shop.Web` nie zostanie `UseHsts`; przenieść HSTS/CSP/nosniff/frame-ancestors do Nginx hosta (i sprawdzić brak duplikatów).
- **Proxy headers** — nie ufać `X-Forwarded-*` od dowolnego adresu; `KnownProxies` tylko loopback + konkretny kontener; na hoście nie ufać nagłówkom od klienta.
- **Docker** — utrzymać non-root, brak publikacji API, `read_only`/`tmpfs` dla Nginx, przypięte wersje obrazów, skanowanie podatności, nie umieszczać sekretów w Compose/obrazie; hasło admina tylko przez CLI/zmienną środowiskową poza repo.
- **Baza** — nadal poza Git i poza kontekstem Dockera; nie kopiować lokalnej bazy na produkcję; kopie zapasowe przed cutoverem; nie logować danych wrażliwych.
- **Zależności frontendu** — łańcuch dostaw npm (lockfile, `npm ci`, audyt, Dependabot, ograniczenie liczby pakietów, przegląd licencji); PrimeNG/Angular aktualizowane.
- **Cloudflare** — Full (strict), brak „Flexible”; WAF/rate limiting opcjonalnie; cache bypass dla `/api/` i `index.html`; nie cache'ować odpowiedzi uwierzytelnionych.
- **OpenAPI** — nie wystawiać w produkcji (obecnie tylko Development); jeśli w przyszłości generować typy z OpenAPI, robić to w buildzie/dev, nie publicznie.

---

## 13. Rekomendacje końcowe i decyzje do podjęcia przed startem

1. **Zatwierdzić model uwierzytelniania:** ciasteczko `HttpOnly` + `Secure` + `SameSite=Strict` (lub `Lax`) + CSRF (Origin + custom header), z okresem przejściowego wsparcia `X-Token` dla Blazora. To najważniejsza decyzja architektoniczna migracji.
2. **Zatwierdzić docelową topologię:** host Nginx (TLS) → kontener Nginx `shop-web` (SPA + `/api/` proxy) → kontener `shop-api` w `shop-net`, API bez publikowanych portów, statyczne IP w podsieci `172.30.0.0/24`.
3. **Zatwierdzić celowe poprawki paritetu:** sesja w ciasteczku (przeżywa odświeżenie, wspólna dla kart), język per użytkownik, ochrona szczegółów zamówienia, pełna lista produktów w szczegółach, `X-Total-Count`, obsługa `429`, potwierdzenie usuwania. Jeśli któraś zmiana ma zostać cofnięta do dokładnego zachowania Blazora, trzeba to ustalić przed implementacją.
4. **Zdecydować o walidacji `OrderItem` i cenie z serwera** (bezpieczeństwo integralności danych) oraz o zachowaniu przy usuwaniu produktu powiązanego z zamówieniami.
5. **Zdecydować o przyszłym CI/CD (GitHub Actions)** już teraz, bo determinuje sposób budowania obrazów (Node tylko w CI vs build na VPS) i testy; docelowo na VPS nie powinno być ani Node, ani Blazora.
6. **Ustalić okres obserwacji i kryteria cutoveru** przed rozpoczęciem Etapu 8; nie usuwać Blazora wcześniej.
7. **Pamiętać o ówczesnych zasadach projektu:** bez commitów/push i bez łączenia z VPS w ramach prac lokalnych, lokalna baza `database/shop.db` nietknięta, możliwość pracy w Visual Studio zachowana (API nadal działa lokalnie na `http://localhost:5143`, a Angular lokalnie przez `ng serve` z proxy lub przez Compose).

---

## 14. Załącznik: pliki istotne dla migracji

**Frontend Blazor (do zastąpienia, potem usunięcia):**

- `src/Shop.Web/Program.cs`, `AuthState.cs`, `TokenHandler.cs`, `Lang.cs`, `Shop.Web.csproj`, `Dockerfile`, `appsettings*.json`
- `src/Shop.Web/Components/App.razor`, `Routes.razor`, `_Imports.razor`
- `src/Shop.Web/Components/Layout/AuthNav.razor`, `LangSwitch.razor`, `MainLayout.razor(.css)`, `NavMenu.razor(.css)`, `ReconnectModal.razor(.css/.js)`
- `src/Shop.Web/Components/Pages/Home.razor`, `Login.razor`, `Products.razor`, `Orders.razor`, `OrderDetails.razor`, `NotFound.razor`, `Error.razor`
- `src/Shop.Web/wwwroot/app.css`, `favicon.png`, `wwwroot/lib/bootstrap/`

**Backend (zmieniany addytywnie):**

- `src/Shop.Api/Program.cs` (brama, cookie, CSRF, forwarded headers, publiczne `Login`/`Logout`/`Me`/`health`)
- `src/Shop.Api/Controllers/UserController.cs` (cookie, `Me`, logout)
- `src/Shop.Api/Controllers/ProductController.cs` (`X-Total-Count`, `GET /{id}`, walidacje)
- `src/Shop.Api/Controllers/OrderController.cs`, `OrderItemController.cs` (opcjonalne uzupełnienia)
- `src/Shop.Api/appsettings.Production.json` (`AllowedHosts`)
- `src/Shop.Api/ShopDatabase.cs`, `AuthTokens.cs`, `LoginAttemptLimiter.cs`, `UserValidation.cs`, `AdminCli.cs` (bez zmian funkcjonalnych poza ewentualnym `/health` i czyszczeniem)

**Wdrożenie:**

- `docker-compose.yml`, `src/Shop.Api/Dockerfile`, nowy `src/Shop.Web.Angular/Dockerfile` i `nginx/default.conf`
- `deploy/nginx/shop.kzelman.pl.conf`
- `SHOP_DEPLOYMENT_AUDIT.md`, `SHOP_DEPLOYMENT_CHANGES.md`, `SHOP_DOCKER_DEPLOYMENT.md` (aktualizacja po etapach)

**Nowe (do utworzenia w kolejnych etapach):**

- `src/Shop.Web.Angular/**`
- testy backendu (nowy projekt testowy), testy Angulara i E2E
- ewentualny `docker-compose.angular.yml` lub profil testowy dla okresu przejściowego
- dokumentacja/testy w repozytorium zgodnie z decyzjami użytkownika

---

*Raport sporządzono na podstawie analizy statycznej repozytorium na dzień 2026-12-31. Nie modyfikowano kodu, bazy ani konfiguracji; nie wykonano commitów, push ani połączeń z VPS.*
