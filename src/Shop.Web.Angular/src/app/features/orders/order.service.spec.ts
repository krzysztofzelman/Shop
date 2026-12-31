import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { OrderService } from './order.service';

function setup() {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting()],
  });

  return {
    service: TestBed.inject(OrderService),
    http: TestBed.inject(HttpTestingController),
  };
}

describe('OrderService', () => {
  it('loads orders and a single order from the API', async () => {
    const { service, http } = setup();
    const orders = [
      { id: 2, date: '2026-12-31T08:00:00' },
      { id: 1, date: '2026-12-30T10:15:00' },
    ];

    const list = service.getAll();
    const listRequest = http.expectOne('/api/Order');
    expect(listRequest.request.method).toBe('GET');
    listRequest.flush(orders);
    await expect(list).resolves.toEqual(orders);

    const single = service.getById(2);
    const singleRequest = http.expectOne('/api/Order/2');
    expect(singleRequest.request.method).toBe('GET');
    singleRequest.flush(orders[0]);
    await expect(single).resolves.toEqual(orders[0]);
    http.verify();
  });

  it('loads order items including the product name returned by the API', async () => {
    const { service, http } = setup();
    const items = [
      { id: 1, orderId: 7, productId: 12, productName: 'Product 12', quantity: 2, price: 4.5 },
      { id: 2, orderId: 7, productId: 13, productName: null, quantity: 1, price: 3 },
    ];

    const promise = service.getItems(7);
    const request = http.expectOne('/api/OrderItem/7');
    expect(request.request.method).toBe('GET');
    request.flush(items);

    await expect(promise).resolves.toEqual(items);
    http.verify();
  });

  it('posts a new item without any client-supplied price', async () => {
    const { service, http } = setup();
    const payload = { orderId: 7, productId: 12, quantity: 3 };

    const promise = service.addItem(payload);
    const request = http.expectOne('/api/OrderItem');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(payload);
    expect(request.request.body).not.toHaveProperty('price');
    request.flush(null);

    await promise;
    http.verify();
  });
});
