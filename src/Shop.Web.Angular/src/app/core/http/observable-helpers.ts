import type { Observable, Subscriber, TeardownLogic } from 'rxjs';

type ObservableConstructor = new <T>(
  subscribe: (subscriber: Subscriber<T>) => TeardownLogic,
) => Observable<T>;

export function firstValue<T>(source: Observable<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    source.subscribe({
      next: (value) => {
        if (!settled) {
          settled = true;
          resolve(value);
        }
      },
      error: (error: unknown) => {
        if (!settled) {
          settled = true;
          reject(error);
        }
      },
      complete: () => {
        if (!settled) {
          settled = true;
          resolve(undefined as T);
        }
      },
    });
  });
}

export function withErrorHandler<T>(
  source: Observable<T>,
  onError: (error: unknown) => void,
): Observable<T> {
  // Reuses the Observable constructor from the source to avoid a runtime rxjs import,
  // which keeps Vite/Vitest working in repository paths containing '#'.
  const ObservableType = source.constructor as ObservableConstructor;
  return new ObservableType<T>((subscriber) => {
    const subscription = source.subscribe({
      next: (value) => subscriber.next(value),
      error: (error: unknown) => {
        onError(error);
        subscriber.error(error);
      },
      complete: () => subscriber.complete(),
    });
    return () => subscription.unsubscribe();
  });
}
