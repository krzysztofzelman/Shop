# Shop.Web.Angular

Frontend Shopa w Angular 21 (standalone components, signals, zoneless, bez SSR) z PrimeNG 21 i PrimeIcons 7.

## Uruchomienie lokalne

1. Uruchom backend `Shop.Api` na porcie `5143` (w Visual Studio: `Ctrl+F5` lub `dotnet run --project src/Shop.Api`).
2. W katalogu `src/Shop.Web.Angular`:

```bash
npm install
npm start
```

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
