import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ProductService } from './product.service';

function setup() {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting()],
  });

  return {
    service: TestBed.inject(ProductService),
    http: TestBed.inject(HttpTestingController),
  };
}

describe('ProductService', () => {
  it('requests a server page and maps the total count header', async () => {
    const { service, http } = setup();

    const promise = service.getPaged(2, 'widget');
    const request = http.expectOne(
      (req) => req.url === '/api/Product' && req.params.get('page') === '2' && req.params.get('search') === 'widget',
    );
    expect(request.request.method).toBe('GET');
    request.flush(
      [{ id: 11, name: 'Widget', quantity: 2, price: 9.99 }],
      { headers: { 'X-Total-Count': '12' } },
    );

    await expect(promise).resolves.toEqual({
      items: [{ id: 11, name: 'Widget', quantity: 2, price: 9.99 }],
      total: 12,
    });
    http.verify();
  });

  it('falls back to the returned item count when the total header is missing or invalid', async () => {
    const { service, http } = setup();

    const matchesProductRequest = (req: { url: string }) => req.url === '/api/Product';

    const missing = service.getPaged(1, '');
    http.expectOne(matchesProductRequest).flush([{ id: 1, name: 'A', quantity: 1, price: 1 }]);
    await expect(missing).resolves.toMatchObject({ total: 1 });

    const invalid = service.getPaged(1, '');
    http.expectOne(matchesProductRequest).flush([], { headers: { 'X-Total-Count': 'not-a-number' } });
    await expect(invalid).resolves.toMatchObject({ total: 0 });
    http.verify();
  });

  it('loads the full product options list for order item selection', async () => {
    const { service, http } = setup();

    const promise = service.getOptions();
    const request = http.expectOne('/api/Product/options');
    expect(request.request.method).toBe('GET');
    request.flush([{ id: 12, name: 'Product 12', quantity: 5, price: 18 }]);

    await expect(promise).resolves.toEqual([
      { id: 12, name: 'Product 12', quantity: 5, price: 18 },
    ]);
    http.verify();
  });

  it('sends create, update and delete requests to the product endpoints', async () => {
    const { service, http } = setup();
    const payload = { name: 'Widget', quantity: 3, price: 12.5 };

    const create = service.create(payload);
    const post = http.expectOne('/api/Product');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual(payload);
    post.flush(null);

    const update = service.update(7, payload);
    const put = http.expectOne('/api/Product/7');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual(payload);
    put.flush(null);

    const remove = service.delete(7);
    const del = http.expectOne('/api/Product/7');
    expect(del.request.method).toBe('DELETE');
    del.flush(null);

    await Promise.all([create, update, remove]);
    http.verify();
  });
});
