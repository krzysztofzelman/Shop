# Etap 1 migracji Shop na Angular — zmiany w backendzie Shop.Api

**Data:** 2026-12-31
**Gałąź:** `feature/angular-frontend`
**Punkt kontrolny:** commit `7af6ca9` (`Harden authentication and prepare Docker production deployment`)
**Zakres:** wyłącznie backend `Shop.Api` + projekt testów; bez tworzenia projektu Angular, bez usuwania Blazora, bez zmian konfiguracji VPS/Cloudflare, bez commitów i push.

---

## 1. Podsumowanie

W etapie 1 dodano backendowe wsparcie sesji dla przyszłego frontendu Angular:

- osobny login pod `POST /api/Session` ustawiający ciasteczko `shop_session` (`HttpOnly`, `Secure` w Production, `SameSite=Strict`, bez `Domain`) i **niezwracający tokenu w treści odpowiedzi** (odpowiedź `204 No Content`),
- `GET /api/Session` — sprawdzenie aktywnej sesji (`{ login, expiresAt }`) i wyczyszczenie nieaktualnego ciasteczka,
- `DELETE /api/Session` — wylogowanie z unieważnieniem tokenu w `AuthTokens` (`RevokedAt`) i wyczyszczeniem ciasteczka,
- ochronę CSRF opartą o **dokładne dopasowanie `Origin`** z konfigurowalnej listy `Auth:AllowedOrigins` oraz **wymagany nagłówek niestandardowy** `X-Requested-With: XMLHttpRequest` — również dla logowania i wylogowania Angulara,
- zachowanie dotychczasowego logowania i wylogowania Blazora (`POST /api/User/Login` zwracające token w treści oraz `X-Token` na chronionych endpointach),
- blokadę mieszania mechanizmów uwierzytelniania (ciasteczko + `X-Token` w jednym żądaniu → `400`), tak aby nie można było obejść CSRF,
- brak CORS (docelowo wspólna domena `shop.kzelman.pl`),
- projekt testów `Shop.Api.Tests` (xUnit) na izolowanej, tymczasowej bazie SQLite.

Wszystkie wcześniejsze poprawki bezpieczeństwa zostały zachowane bez osłabiania: `PasswordHasher` z migracją starego SHA-256, tokeny losowe przechowywane wyłącznie jako hash SHA-256, TTL 8 godzin, rewokacja, `LoginAttemptLimiter` (wspólny dla starego i nowego logowania), rejestracja wymagająca tokenu, `AllowedHosts`.

---

## 2. Nowe i zmienione endpointy

### 2.1. `POST /api/Session` — logowanie Angulara (nowy)

- **Uwierzytelnianie:** brak (publiczny), ale **wymaga ochrony CSRF**: dokładny `Origin` z `Auth:AllowedOrigins` + nagłówek `X-Requested-With: XMLHttpRequest`.
- **Wejście:** JSON `User` (`login`, `password`) — ten sam model i kontrakt co dotychczas.
- **Sukces:** `204 No Content`, nagłówek `Set-Cookie` z `shop_session=<token>; expires=...; max-age=...; path=/; samesite=strict; httponly` (w Production dodatkowo `secure`; brak `Domain`). **Treść odpowiedzi jest pusta — token nie jest zwracany w body.**
- **Błędy:**
  - `400` — brak loginu/hasła (`Login and password are required`) lub niepoprawny JSON/model,
  - `401` — błędne dane logowania (bez ujawniania, czy login istnieje),
  - `403` — brak/zły `Origin` lub brak/zły nagłówek CSRF (`Forbidden: CSRF check failed`); ciasteczko nie jest wtedy ustawiane,
  - `429` + `Retry-After` — limit nieudanych prób (wspólny `LoginAttemptLimiter`),
  - `400` — żądanie zawiera nagłówek `X-Token` (`X-Token is not accepted on session endpoints`); blokada mieszania mechanizmów.
- **Nagłówki:** `Cache-Control: no-store`.
- **Token:** generowany przez `AuthTokens.Generate()` (64 znaki hex, 256 bitów losowe), w `AuthTokens` zapisywany tylko `AuthTokens.Hash(token)`, TTL z `Auth:TokenLifetimeHours` (domyślnie 8 h), czyszczenie wygasłych/unieważnionych wpisów przy logowaniu — jak dotychczas.

### 2.2. `GET /api/Session` — sprawdzenie sesji (nowy)

- **Uwierzytelnianie:** wyłącznie ciasteczko `shop_session`; obecność nagłówka `X-Token` → `400` (brak mieszania mechanizmów). To metoda bezpieczna (`GET`), więc nie wymaga nagłówka CSRF.
- **Sukces:** `200 OK` z JSON `{ "login": "...", "expiresAt": "..." }` (data w formacie `O`, UTC), `Cache-Control: no-store`.
- **Błąd:** `401 Unauthorized` przy braku ciasteczka, nieznanym, unieważnionym lub wygasłym tokenie; przy nieaktualnym ciasteczku jest ono dodatkowo czyszczone (`Set-Cookie` z datą `1970`).

### 2.3. `DELETE /api/Session` — wylogowanie Angulara (nowy)

- **Uwierzytelnianie:** ciasteczko `shop_session`; wymaga CSRF (`Origin` + `X-Requested-With: XMLHttpRequest`). Obecność `X-Token` → `400`.
- **Działanie:** jeśli w ciasteczku jest token — ustawia `RevokedAt` w `AuthTokens` (unieważnienie); zawsze czyści ciasteczko; zwraca `204 No Content`. Endpoint jest idempotentny: przy braku/wygasłym ciasteczku, po przejściu CSRF, również zwraca `204` i czyści ciasteczko.
- **Nagłówki:** `Cache-Control: no-store`.

### 2.4. Dotychczasowe endpointy (zachowane dla kompatybilności z Blazorem)

| Endpoint | Zmiana | Uwagi |
|---|---|---|
| `POST /api/User/Login` | bez zmiany kontraktu (nadal `200` z tokenem w treści, brak ciasteczka) | Nadal publiczny i **bez wymogu CSRF** — Blazor wywołuje go server-to-server i nie ustawia sesji ciasteczkowej. Współdzieli `ShopAuth` i `LoginAttemptLimiter` z nowym logowaniem. |
| `POST /api/User/Logout` | bez zmiany kontraktu (`X-Token` w nagłówku, `204`) | Nadal wymaga `X-Token`; nie czyta ciasteczka. Bez wymogu CSRF (nagłówek niestandardowy nie jest wysyłany automatycznie przez przeglądarkę, brak mechanizmu ciasteczkowego). |
| `POST /api/User` (rejestracja) | bez zmian | Nadal wymaga ważnego tokenu (brama). |
| `GET/POST/PUT/DELETE /api/Product`, `GET/POST /api/Order`, `GET/POST /api/OrderItem` | bez zmian funkcjonalnych | Brama akceptuje teraz ciasteczko **albo** `X-Token`; szczegóły poniżej. |
| `GET /openapi/v1.json` | bez zmian | Tylko Development. |

### 2.5. Brama dla chronionych endpointów

Middleware w `src/Shop.Api/Program.cs`:

1. Jeśli żądanie jest do `POST /api/Session`, `GET /api/Session` lub `DELETE /api/Session` — brama je przepuszcza, a `SessionController` sam waliduje ciasteczko (i odrzuca `X-Token`).
2. Jeśli żądanie jest `POST /api/User/Login` (publiczny wyjątek) — przepuszcza.
3. W przeciwnym razie:
   - obecne **jednocześnie** niepuste ciasteczko `shop_session` i nagłówek `X-Token` → `400 Bad Request` (`Ambiguous authentication`); nie wykonuje akcji,
   - obecny tylko `X-Token` → tryb legacy Blazora; token walidowany w `AuthTokens` (hash, brak `RevokedAt`, `ExpiresAt > UTC now`),
   - obecne tylko ciasteczko `shop_session` → tryb sesji Angulara; token walidowany tak samo,
   - brak obu → `401 Unauthorized`.
4. Metody zmieniające stan (`POST`, `PUT`, `PATCH`, `DELETE`) uwierzytelnione ciasteczkiem wymagają CSRF; metody `GET` z ciasteczkiem nie wymagają CSRF.

Dzięki temu nie da się „przemycić” żądania z ciasteczkiem i nagłówkiem `X-Token`, żeby ominąć CSRF: takie żądanie jest odrzucane kodem `400` przed wykonaniem akcji. Żądania legacy z samym `X-Token` (Blazor) nie przechodzą przez mechanizm ciasteczkowy i zachowują dotychczasowe działanie.

---

## 3. Ochrona CSRF i weryfikacja Origin

### 3.1. Reguły

| Żądanie | Wymagany `Origin` | Wymagany `X-Requested-With: XMLHttpRequest` | Uwagi |
|---|---|---|---|
| `POST /api/Session` (logowanie Angulara) | tak | tak | Ochrona przed login CSRF; sprawdzane przed utworzeniem tokenu i ustawieniem ciasteczka |
| `DELETE /api/Session` (wylogowanie Angulara) | tak | tak | Sprawdzane przed rewokacją; odrzucone żądanie nie unieważnia tokenu |
| `POST/PUT/PATCH/DELETE` na chronionych endpointach z ciasteczkiem | tak | tak | Np. dodawanie/edycja/usuwanie produktu z sesji Angulara |
| `GET` na chronionych endpointach z ciasteczkiem | nie | nie | Metoda bezpieczna |
| `POST /api/User/Login` (legacy Blazor) | nie | nie | Nie ustawia ciasteczka; wywołanie server-to-server; brak stanu sesji przeglądarki |
| `POST /api/User/Logout` i pozostałe endpointy z samym `X-Token` (legacy Blazor) | nie | nie | Nagłówek `X-Token` nie jest automatycznie wysyłany przez przeglądarkę; brak CORS; brak ciasteczka |

Odrzucenie CSRF: `403 Forbidden` z treścią `Forbidden: CSRF check failed`.

### 3.2. Dokładna weryfikacja Origin (`OriginPolicy`)

- Dozwolone originy konfigurowane w `Auth:AllowedOrigins` (string rozdzielany `;` lub `,`, albo sekcja tablicy); wpisy są walidowane przy starcie — niepoprawny wpis lub pusty zestaw zatrzymuje start aplikacji (`InvalidOperationException`), bez cichego przejścia na „ufaj wszystkim”.
- Wartości:
  - `appsettings.json` (Development): `http://localhost:4200;http://localhost:5107` (Angular dev server z proxy oraz ewentualny lokalny Compose),
  - `appsettings.Production.json`: `https://shop.kzelman.pl`.
- Weryfikacja `Origin` żądania:
  - musi być obecny (brak → `403`), nie może być `null`,
  - musi być absolutnym URI z scheme `http` lub `https`, bez `UserInfo`, ze ścieżką `/`, bez query i fragmentu,
  - porównywany jest dokładnie znormalizowany `scheme://host[:port]` (wielkość liter scheme/host bez znaczenia; port musi się zgadzać); odrzucane są m.in. `https://shop.test.evil.test` (suffix), `http://shop.test` (inny scheme), `https://shop.test/` (trailing slash), `https://shop.test/anything` (ścieżka), `https://user@shop.test` (userinfo), jawne `:443` gdy dozwolony wpis nie zawiera portu (ścisła serializacja origin).
- Nagłówek niestandardowy: nazwa `X-Requested-With`, wartość dokładnie `XMLHttpRequest` (wielkość liter ma znaczenie). Brak, pusty lub inna wartość → `403`.

**Uwaga dla przyszłego klienta Angular:** przeglądarka sama wysyła `Origin` dla żądań same-origin `POST`/`PUT`/`DELETE`, a interceptor HTTP powinien dodawać `X-Requested-With: XMLHttpRequest` do metod zmieniających stan (w tym do `POST /api/Session` i `DELETE /api/Session`). Dla same-origin `GET` Origin może nie być wysyłany, co jest w porządku, bo `GET` nie wymaga CSRF.

### 3.3. Brak CORS

Nie dodano żadnej polityki CORS (`AddCors`/`UseCors` nie występują). Docelowo Angular i API są pod wspólną domeną `https://shop.kzelman.pl` za Nginx. Brak CORS dodatkowo utrudnia wysyłanie nagłówka niestandardowego z obcych originów.

---

## 4. Zachowanie poprawek bezpieczeństwa

| Poprawka | Stan po etapie 1 |
|---|---|
| `PasswordHasher<User>` (PBKDF2 z solą) | Zachowane; przeniesione do `ShopAuth` i używane przez oba loginy. |
| Migracja starego hasha SHA-256 przy logowaniu | Zachowana; dodatkowo pokryta testem `LegacySha256Password_IsMigratedOnSessionLogin`. |
| Tokeny losowe 256-bit, w bazie tylko hash SHA-256 | Zachowane; test sprawdza, że `TokenHash` ≠ token i równa się `AuthTokens.Hash(token)`. |
| TTL 8 godzin (`Auth:TokenLifetimeHours`) | Zachowane; test sprawdza różnicę `ExpiresAt - CreatedAt` ≈ 8 h oraz odrzucenie wygasłego tokenu. |
| Rewokacja przy wylogowaniu | Zachowana: legacy `POST /api/User/Logout` i nowe `DELETE /api/Session`; test potwierdza `RevokedAt` i odrzucenie ponownego użycia. |
| Limit nieudanych prób logowania | Zachowany (`LoginAttemptLimiter`, singleton) i **wspólny** dla `POST /api/Session` oraz `POST /api/User/Login`; test potwierdza blokadę po 5 próbach (`429` + `Retry-After`) w obu endpointach. |
| Rejestracja wymaga tokenu | Bez zmian; brama nadal wymaga ważnego tokenu dla `POST /api/User`. |
| Brak `SecretKey`, lokalna baza poza Git/Dockerem | Bez zmian. |
| `AllowedHosts` w produkcji | Rozszerzone o `shop.kzelman.pl` obok `localhost;127.0.0.1;shop-api` — przygotowanie pod wspólną domenę; bez zmian w VPS/Cloudflare. |

Nowe ciasteczko: nazwa `shop_session`, brak atrybutu `Domain`, `Path=/`, `HttpOnly`, `SameSite=Strict`, `Secure` gdy `IWebHostEnvironment.IsProduction()` (w Development/Testing bez `Secure`, co umożliwia testy po HTTP lokalnie), `Expires` i `MaxAge` odpowiadające ważności tokenu.

---

## 5. Szczegóły plików

**Dodane w `src/Shop.Api/`:**

- `Controllers/SessionController.cs` — `POST/GET/DELETE /api/Session` (logowanie ciasteczkiem, odczyt sesji, wylogowanie), `Cache-Control: no-store`, blokada `X-Token`, ustawianie/czyszczenie ciasteczka.
- `SessionCookie.cs` — nazwa ciasteczka i fabryki `CookieOptions` dla ustawiania i usuwania (bez `Domain`, `HttpOnly`, `SameSite=Strict`, `Secure` zależne od środowiska, `Path=/`, `Expires`/`MaxAge`).
- `OriginPolicy.cs` — parsowanie i walidacja `Auth:AllowedOrigins`, dokładne dopasowanie `Origin`, stałe wymaganego nagłówka `X-Requested-With: XMLHttpRequest`.
- `ShopAuth.cs` — współdzielona logika uwierzytelniania (`Login`, `TokenIsValid`, `GetSession`, `RevokeToken`, weryfikacja hasła i migracja SHA-256, tworzenie/cleanup tokenów), wydzielona z `UserController` bez zmiany zachowania.

**Zmodyfikowane:**

- `Program.cs` — rejestracja `ShopAuth` i `OriginPolicy`; middleware CSRF; brama ciasteczko/`X-Token` z odrzucaniem mieszania (`400`); publiczny wyjątek wyłącznie `POST /api/User/Login`; endpointy `/api/Session` obsługiwane przez kontroler; `public partial class Program` dla testów.
- `Controllers/UserController.cs` — korzysta z `ShopAuth` dla `Login`/`Logout`; kontrakt i kody odpowiedzi legacy bez zmian; `RegisterUser` bez zmian.
- `appsettings.json` — dodane `Auth:AllowedOrigins` dla Development (`http://localhost:4200;http://localhost:5107`).
- `appsettings.Production.json` — dodane `Auth:AllowedOrigins = https://shop.kzelman.pl` oraz `shop.kzelman.pl` w `AllowedHosts`.
- `Shop.slnx` — dodany folder `/tests/` z projektem `tests/Shop.Api.Tests/Shop.Api.Tests.csproj`.

**Dodane testy (`tests/Shop.Api.Tests/`):**

- `Shop.Api.Tests.csproj` — `net10.0`, xUnit 2.9.3, `xunit.runner.visualstudio` 3.0.2, `Microsoft.NET.Test.Sdk` 17.12.0, `Microsoft.AspNetCore.Mvc.Testing` 10.0.16.
- `ShopApiFactory.cs` — host testowy z bazą tymczasową w `%TEMP%\shop-api-tests\<guid>\shop-test.db` (usuwana po teście), konfiguracja przez zmienne środowiskowe ustawiane **przed** startem hosta (z przywróceniem po zakończeniu), dodatkowo `UseSetting`/`ConfigureAppConfiguration`, zabezpieczenie w `CreateHost` — jeśli plik bazy tymczasowej nie powstał, test kończy się wyjątkiem zamiast pracować na bazie repozytorium.
- `AssemblyInfo.cs` — wyłączona równoległość testów (bezpieczne zmienne środowiskowe procesu).
- `TestHttp.cs` — pomocnicze żądania JSON z `Origin`/`X-Requested-With`/`Cookie`/`X-Token` i odczyt `Set-Cookie`.
- `SessionAuthenticationTests.cs` — 13 testów: atrybuty ciasteczka w Development i Production, brak tokenu w body, hash i TTL w bazie, sesja `GET`, błędy `401/400`, wylogowanie + rewokacja + czyszczenie ciasteczka, idempotentny logout, wygaszenie tokenu (ciasteczko i `X-Token`), brak ciasteczka/tokenu przy błędnym logowaniu, wspólny lockout z legacy loginem, migracja SHA-256, kompatybilność legacy Blazora (`POST /api/User/Login`, `X-Token`, `POST /api/User/Logout`), odrzucanie mieszania mechanizmów.
- `CsrfTests.cs` — 17 przypadków (14 w `[Theory]` + 3 `[Fact]`): odrzucanie brakującego/złego Origin i nagłówka przy logowaniu, akceptacja poprawnego zestawu, wymóg CSRF przy wylogowaniu bez unieważniania przy odrzuceniu, wymóg CSRF dla żądań mutujących z ciasteczkiem (POST/DELETE) przy braku wymogu dla `GET`.

---

## 6. Wyniki weryfikacji

### 6.1. Build

```
dotnet build Shop.slnx -c Release
```

Wynik: **sukces** dla `Shop.Shared`, `Shop.Api`, `Shop.Api.Tests` i `Shop.Web` (Blazor nadal się buduje; 0 błędów, 0 ostrzeżeń).

### 6.2. Testy

```
dotnet test tests\Shop.Api.Tests\Shop.Api.Tests.csproj -c Release --logger "console;verbosity=minimal"
```

Wynik: **30/30 testów zaliczonych** (0 niepowodzeń, 0 pominiętych, czas ~3,4 s). Testy działają na osobnej bazie SQLite w katalogu tymczasowym `%TEMP%\shop-api-tests\...`, usuwanej po każdym teście.

Pokrycie wymagań:
- uwierzytelnianie: logowanie ciasteczkiem, atrybuty `HttpOnly`/`Secure` (Production)/`SameSite=Strict`/brak `Domain`, brak tokenu w body, hash tokenu, TTL 8 h, błędne dane, lockout `429` + `Retry-After`, migracja SHA-256;
- wygasanie sesji: token wygaszony odrzucany dla ciasteczka i dla legacy `X-Token`, ciasteczko czyszczone;
- wylogowanie: rewokacja `RevokedAt`, czyszczenie ciasteczka, idempotencja, odrzucenie ponownego użycia;
- CSRF: brak/zły `Origin` (brak, pusty, `null`, obcy host, suffix, zły scheme, ścieżka, userinfo, jawny port), brak/zły/wielkość liter nagłówka `X-Requested-With`, CSRF dla logowania i wylogowania, CSRF dla `POST`/`DELETE` z ciasteczkiem, brak wymogu dla `GET`;
- kompatybilność Blazora: legacy login zwraca token w body bez ciasteczka, `X-Token` działa bez nagłówków CSRF, legacy logout unieważnia token;
- brak obejścia CSRF przez mieszanie: ciasteczko + `X-Token` → `400` (zarówno `GET`, jak i `POST` z/bez nagłówków CSRF), a `/api/Session` odrzuca `X-Token` (`400`).

### 6.3. Lokalna baza `database/shop.db`

- **Hash przed uruchomieniem testów:** `a9accddff84cb33c5d109fc39af2ec8eddcdde820e34ed82e3483983afbb42a8` (rozmiar 28 672 B, 7 stron SQLite, 0 wolnych stron).
- **Hash po zakończeniu wszystkich testów:** `a9accddff84cb33c5d109fc39af2ec8eddcdde820e34ed82e3483983afbb42a8` — **identyczny**.
- W katalogu `database/` znajdują się tylko `body.json` i `shop.db` (bez plików `-wal`/`-shm`/`-journal`).

---

## 7. Problemy napotkane i ich rozwiązanie

### 7.1. Nieoczekiwana modyfikacja lokalnej bazy przy pierwszym uruchomieniu testów (naprawiona)

Przy pierwszym uruchomieniu testów `WebApplicationFactory` nie zastosowało nadpisania `ConnectionStrings:ShopDb` wystarczająco wcześnie: top-level `Program.cs` odczytał ścieżkę z `appsettings.json` (`Data Source=database/shop.db`) przed zastosowaniem konfiguracji testowej i wykonał `ShopDatabase.EnsureSchema` na lokalnej bazie. W efekcie do `database/shop.db` dopisano tabelę `AuthTokens` i indeks `sqlite_autoindex_AuthTokens_1` (2 nowe strony, rozmiar 28 672 → 36 864 B; **0 wierszy danych**, istniejące tabele i dane bez zmian), a hash zmienił się z `a9accd…` na `f0bb6c…`.

Postępowanie:

1. Wykryto zmianę przez porównanie hasha SHA-256 przed/po testach.
2. Przeanalizowano strukturę pliku SQLite (strony 1–7 oryginalne, strony 8–9 to nowe `AuthTokens` i indeks; brak zmian danych wierszy) i odtworzono oryginalny plik bajtowo na kopii tymczasowej: usunięto wpisy `AuthTokens`/indeksu ze strony 1, przywrócono nagłówek SQLite (change counter 66→65, schema cookie 6→5, page count 9→7), obcięto do 7 stron.
3. Hash odtworzonego kandydata był **dokładnie równy** pierwotnemu `a9accddff84cb33c5d109fc39af2ec8eddcdde820e34ed82e3483983afbb42a8`; plik przywrócono na `database/shop.db`.
4. Poprawiono `ShopApiFactory`: konfiguracja testowa jest ustawiana przez zmienne środowiskowe (`ConnectionStrings__ShopDb`, `Auth__AllowedOrigins`, `Auth__TokenLifetimeHours`, progi limitera, `ASPNETCORE_ENVIRONMENT`) **w konstruktorze fabryki, przed startem hosta**, z przywróceniem poprzednich wartości po teście; dodano wyłączoną równoległość testów oraz kontrolę w `CreateHost`, że plik tymczasowej bazy powstał (w przeciwnym razie test kończy się wyjątkiem).
5. Ponownie uruchomiono pojedynczy test i pełny zestaw (30/30) — hash lokalnej bazy pozostał `a9accd…` przed i po testach.

**Wniosek:** zdarzenie nie wpłynęło na dane użytkownika (dodano wyłącznie pustą tabelę techniczną, którą następnie usunięto), a plik został przywrócony do stanu bajtowo identycznego z pierwotnym. Testy od tej pory nie dotykają lokalnej bazy; każdy test tworzy i usuwa własną bazę w `%TEMP%`.

### 7.2. Inne uwagi

- **`Secure` a lokalne testy HTTP:** w Production ciasteczko ma `Secure`, więc w przyszłym lokalnym teście kontenera w trybie Production przez `http://127.0.0.1:5107` przeglądarka nie wyśle ciasteczka po HTTP (to oczekiwane zachowanie; produkcja działa przez HTTPS za Nginx/Cloudflare). W Development ciasteczko nie ma `Secure`, co pozwala na lokalny `ng serve`/HTTP.
- **Blazor a nowe endpointy:** stary `Shop.Web` nie został zmieniony i nadal używa `POST /api/User/Login` + `X-Token` + `POST /api/User/Logout`; testy potwierdzają te przepływy. Nie uruchamiano pełnego UI Blazor w przeglądarce (etap backendowy), ale `Shop.Web` buduje się w Release.
- **Zwracanie tokenu w treści legacy loginu:** `POST /api/User/Login` nadal zwraca token w body, bo tego wymaga obecny Blazor (tymczasowa kompatybilność). Po usunięciu Blazora należy ten endpoint wycofać/zmienić zgodnie z planem migracji.
- **Brak w tym etapie:** projektu Angular, konfiguracji Nginx/Cloudflare/VPS, forwarded headers w API, usuwania Blazora, CORS, nowych funkcji biznesowych. `Auth:AllowedOrigins` i `AllowedHosts` są przygotowane pod docelową domenę `shop.kzelman.pl`.

---

## 8. Status repozytorium

Brak commitów, push, zmian VPS/Cloudflare i zmian w `Shop.Web`. Zmiany robocze dotyczą wyłącznie:

- `src/Shop.Api/` (nowe: `SessionController.cs`, `SessionCookie.cs`, `OriginPolicy.cs`, `ShopAuth.cs`; zmodyfikowane: `Program.cs`, `Controllers/UserController.cs`, `appsettings.json`, `appsettings.Production.json`),
- `tests/Shop.Api.Tests/` (nowy projekt testów),
- `Shop.slnx` (dodany projekt testów),
- raporty `.md` w katalogu głównym (`ANGULAR_MIGRATION_PLAN.md`, `ANGULAR_BACKEND_CHANGES.md` itd. — pliki wcześniej obecne w drzewie roboczym pozostają nietknięte poza tym raportem).

Lokalna baza `database/shop.db` ma pierwotny hash `a9accddff84cb33c5d109fc39af2ec8eddcdde820e34ed82e3483983afbb42a8`.
