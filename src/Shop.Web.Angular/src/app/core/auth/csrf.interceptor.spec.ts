import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { csrfInterceptor } from './csrf.interceptor';

describe('csrfInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([csrfInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
  });

  afterEach(() => controller.verify());

  it('adds X-Requested-With to state-changing requests', () => {
    http.post('/api/Product', {}).subscribe();
    const post = controller.expectOne('/api/Product');
    expect(post.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
    expect(post.request.headers.has('X-Token')).toBe(false);
    post.flush(null);

    http.put('/api/Product/1', {}).subscribe();
    const put = controller.expectOne('/api/Product/1');
    expect(put.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
    put.flush(null);

    http.patch('/api/Product/1', {}).subscribe();
    const patch = controller.expectOne('/api/Product/1');
    expect(patch.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
    patch.flush(null);

    http.delete('/api/Product/1').subscribe();
    const remove = controller.expectOne('/api/Product/1');
    expect(remove.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
    remove.flush(null);
  });

  it('does not add X-Requested-With to GET requests', () => {
    http.get('/api/Product').subscribe();
    const get = controller.expectOne('/api/Product');
    expect(get.request.headers.has('X-Requested-With')).toBe(false);
    expect(get.request.headers.has('X-Token')).toBe(false);
    get.flush([]);
  });

  it('keeps an already provided X-Requested-With value', () => {
    http
      .post('/api/Session', {}, { headers: { 'X-Requested-With': 'CustomValue' } })
      .subscribe();
    const request = controller.expectOne('/api/Session');
    expect(request.request.headers.get('X-Requested-With')).toBe('CustomValue');
    request.flush(null);
  });
});
