# Naprawa uruchamiania Angulara — Shop (etap 2)

Data: 2026-12-31
Gałąź: `feature/angular-frontend`
Zakres: wyłącznie frontend `src/Shop.Web.Angular` i przeniesienie repozytorium. Bez zmian w backendzie, lokalnej bazie `database/shop.db`, VPS, Dockerze, Nginx i Cloudflare. Bez commitów i push.

## Objaw

`npm start` budował aplikację poprawnie, a `npm test` przechodził (36/36), ale w przeglądarce była biała strona.

Konsola w prawdziwym Edge (`--headless=new`, CDP, `http://localhost:4200/`):

- `NG0912` — kolizje ID komponentów: `p-header`, `p-footer`, `p-button`, `ng-component`.
- `NG0203` — `The EnvironmentInjector token injection failed. inject() must be called from an injection context...`
- `app-root` pozostawał pusty (`document.body.innerText === ""`).

## Ustalenie przyczyny

Przyczyna **nie** leżała w duplikatach w `node_modules`, niezgodności PrimeNG ani w cache:

- `npm ls @angular/core @angular/common @angular/cdk primeng --all` — drzewo zdeduplikowane, jedna wersja `@angular/core` 21.2.28, `primeng` 21.1.10, `@angular/cdk` 21.2.14.
- `package-lock.json` — pojedyncze wpisy `@angular/core`, `@angular/router`, `@angular/common`.
- Wyczyszczenie `.angular/cache` i świeża optymalizacja Vite **nie** usuwały błędu.
- Duplikaty nie pochodziły z PrimeNG ani z kodu aplikacji.

Rzeczywista przyczyna: **znak `#` w ścieżce projektu** (`D:\Dane\Projekty\Nauka C#\Shop`) w połączeniu z obejściem `subst` z etapu 2.

Dowód z wygenerowanych plików `.angular/cache/21.2.34/shop-web/vite/deps/*.js.map` (po świeżym cache, gdy serwer działał z dysku `subst`):

- `@angular_core.js.map` zawierał ścieżki względne: `../../../../../../node_modules/@angular/core/fesm2022/core.mjs`,
- `chunk-CASHNANJ.js.map` zawierał tę samą paczkę pod zakodowanym adresem: `file:///D:/Dane/Projekty/Nauka%20C%23/Shop/src/Shop.Web.Angular/node_modules/@angular/core/fesm2022/core.mjs`,
- analogicznie zdublowane były `@angular/router` (`@angular_router.js` vs `primeng_menu.js`), `@angular/forms`, `@angular/common`, `@angular/platform-browser` oraz moduły PrimeNG (`primeng-api`, `primeng-button`, `primeng-inputtext`).

Mechanizm: `subst` tworzy dysk np. `Z:`/`Y:`, ale Node/Vite przy części rozwiązań używa rzeczywistej ścieżki (`realpath`), w której `#` zostaje zakodowany jako `%23`. Ten sam plik dostaje dwa różne identyfikatory modułu (względny z dysku `subst` oraz `file:///D:/...%23...`), więc optimizer Vite wstawia do prebundlingu **dwie kopie** Angulara, routera i PrimeNG. Dwie kopie `@angular/core` mają osobne konteksty wstrzykiwania (stąd `NG0203`), a dwa zestawy deklaracji komponentów generują te same ID (stąd `NG0912`). Kolejne uruchomienia zostawiały też stare mapowania `subst` (`Y:`, `Z:`), co dodatkowo zaciemniało obraz.

## Naprawa

Zgodnie z zaleceniem z etapu 2 usunięto przyczynę zamiast dokładać kolejne obejścia:

1. Przeniesiono repozytorium:
   - z: `D:\Dane\Projekty\Nauka C#\Shop`
   - do: `D:\Dane\Projekty\Shop`
2. Usunięto stare mapowania `subst` (`Y:`, `Z:`) i wyczyszczono `.angular/cache` oraz `dist`.
3. `src/Shop.Web.Angular/package.json`: `"start": "ng serve"` zamiast wrappera `node scripts/start-dev.mjs`.
4. Usunięto zbędny skrypt obejścia `src/Shop.Web.Angular/scripts/start-dev.mjs`.
5. Zaktualizowano `src/Shop.Web.Angular/README.md` (informacja o nowej lokalizacji i zakazie ścieżki z `#`).

Nie zmieniano kodu aplikacji, konfiguracji Angulara, wersji PrimeNG, backendu ani bazy.

## Weryfikacja w prawdziwej przeglądarce

Uruchomienie z nowej ścieżki: `cd D:\Dane\Projekty\Shop\src\Shop.Web.Angular` → `npm start` (`ng serve`).

Test w Edge headless (`msedge.exe --headless=new --remote-debugging-port=9224`) przez CDP:

- `http://localhost:4200/` — strona główna wyrenderowana: tytuł `Shop — panel sklepu`, nagłówek „Sklep w nowoczesnym panelu”, kafelki Produkty/Zamówienia, stan „Nie jesteś zalogowany”, stopka. `app-root` ma 100 434 znaki HTML.
- `http://localhost:4200/login` — formularz logowania wyrenderowany (Login, Hasło, przycisk „Zaloguj się”).
- Konsola: **brak `NG0912` i `NG0203`**, brak ostrzeżeń Angulara. Jedyne wpisy to:
  - `[vite] connecting...` / `connected.` (INFO),
  - `Angular is running in development mode.` (INFO),
  - `500 (Internal Server Error) http://localhost:4200/api/Session` oraz `vite proxy error: ECONNREFUSED` — oczekiwane, bo backend `Shop.Api` nie był uruchamiany podczas tej weryfikacji (proxy wskazuje na `localhost:5143`).

Kontrola grafu Vite po naprawie: w plikach `.js.map` **0 źródeł `file://`** i brak zdublowanych pakietów Angulara/PrimeNG. (Pozostaje jedynie `@primeuix/utils` w dwóch wersjach: top-level i zagnieżdżona w `primeng` — to zwykła zagnieżdżona zależność npm biblioteki pomocniczej, nie komponenty Angulara.)

## Testy i build (nowa lokalizacja)

- `npm test -- --watch=false` — **9 plików, 36 testów, wszystkie zaliczone**.
- `npm run build` — **sukces**, `dist/shop-web`, initial total 810,86 kB (172,38 kB transfer), bez ostrzeżeń budżetowych.
- `git status --short` — ten sam zestaw zmian co przed naprawą; brak commitów i push. Git root to teraz `D:/Dane/Projekty/Shop`.

## Uwagi

- Stara ścieżka `D:\Dane\Projekty\Nauka C#\Shop` już nie istnieje. Rozwiązanie `Shop.slnx` i projekt Angulara trzeba odtąd otwierać z `D:\Dane\Projekty\Shop`.
- W dokumentach historycznych (`ANGULAR_FRONTEND_STAGE2.md`, `ANGULAR_MIGRATION_PLAN.md`, `SHOP_DEPLOYMENT_AUDIT.md`) nadal figuruje stara ścieżka jako zapis stanu z tamtego etapu; nie modyfikowano ich poza bieżącym raportem.
