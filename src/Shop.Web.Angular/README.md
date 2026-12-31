# Shop.Web.Angular

Frontend Shopa w Angular 21 (standalone components, signals, zoneless, bez SSR) z PrimeNG 21 i PrimeIcons 7.

## Uruchomienie lokalne

Wymagane: zainstalowane zależności frontendu (`npm install` w `src/Shop.Web.Angular`).

### Visual Studio (F5)

1. Otwórz `Shop.slnx` i ustaw jako pojedynczy projekt startowy `Shop.Api` (Solution Explorer → prawy przycisk na rozwiązaniu → `Ustaw projekty startowe...` → `Pojedynczy projekt startowy`).
2. Naciśnij `F5` (lub `Ctrl+F5`).

Profil `http` w `src/Shop.Api/Properties/launchSettings.json` ma włączony `Microsoft.AspNetCore.SpaProxy`: przy starcie backendu automatycznie uruchamia `npm start` w `src/Shop.Web.Angular`, czeka na `http://localhost:4200`, a Visual Studio otwiera przeglądarkę na `http://localhost:5143`, skąd następuje przekierowanie na frontend. Zatrzymanie debugowania zamyka też serwer Angulara. Bez profilu startowego (np. testy) SpaProxy nie jest aktywne.

### Ręcznie (bez Visual Studio)

1. `dotnet run --project src/Shop.Api` — profil `http` uruchomi API na porcie `5143` i Angulara na `http://localhost:4200/`.
2. Jeśli backend już działa, frontend można uruchomić osobno w katalogu `src/Shop.Web.Angular`: `npm start` i otworzyć `http://localhost:4200/`.

Aplikacja działa pod `http://localhost:4200/`, a żądania `/api` są proxowane na `http://localhost:5143` (`proxy.conf.json`).

`npm start` uruchamia `ng serve`. Repozytorium nie może znajdować się w ścieżce ze znakiem `#` — Vite rozwiązuje wtedy część modułów pod zakodowaną ścieżką `%23`, co dubluje paczki Angulara w prebundlingu i powoduje błędy NG0912/NG0203. Projekt przeniesiono do `D:\Dane\Projekty\Shop`.

## Build i testy

```bash
npm run build
npm test -- --watch=false
```

Build produkcyjny trafia do `dist/shop-web/browser`.

## Struktura

- `src/app/core` — konfiguracja, sesja i guardy, interceptory HTTP, tłumaczenia PL/EN, motyw.
- `src/app/shared` — modele DTO i komponenty wielokrotnego użytku.
- `src/app/layout` — shell, sidebar, topbar, strona 404.
- `src/app/features` — strona główna, logowanie, moduły produktów i zamówień (na razie placeholdery).

Sesja jest utrzymywana wyłącznie w ciasteczku HttpOnly ustawianym przez API; frontend nie zapisuje tokenów ani haseł w `localStorage`/`sessionStorage`.
