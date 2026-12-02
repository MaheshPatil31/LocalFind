import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApi, authApi, businessApi, enquiryApi, reviewApi } from '../src/services/api.js';

const BASE = 'http://localhost:5000/api';

function mockFetch(body = {}, { ok = true } = {}) {
  const fetchMock = vi.fn().mockResolvedValue({ ok, json: async () => body });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => vi.unstubAllGlobals());

describe('request helper (through authApi)', () => {
  it('POSTs JSON to the right URL and returns the parsed body', async () => {
    const fetchMock = mockFetch({ token: 'abc' });
    const result = await authApi.login({ email: 'a@b.co', password: 'Password123' });
    expect(result).toEqual({ token: 'abc' });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/auth/login`);
    expect(options.method).toBe('POST');
    expect(options.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(options.body)).toEqual({ email: 'a@b.co', password: 'Password123' });
  });

  it('throws an Error carrying the server message on a failed response', async () => {
    mockFetch({ message: 'Invalid email or password.' }, { ok: false });
    await expect(authApi.login({})).rejects.toThrow('Invalid email or password.');
  });

  it('falls back to "Request failed." when the server sends no message', async () => {
    mockFetch({}, { ok: false });
    await expect(authApi.login({})).rejects.toThrow('Request failed.');
  });

  it('sends the Bearer token for /auth/me', async () => {
    const fetchMock = mockFetch({ user: {} });
    await authApi.me('my-token');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer my-token');
  });
});

describe('businessApi', () => {
  it('builds a query string and skips empty filters', async () => {
    const fetchMock = mockFetch({ businesses: [] });
    await businessApi.approved({ search: 'plumber', category: '', area: 'Madhapur', page: undefined });
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/businesses?search=plumber&area=Madhapur`);
  });

  it('calls /businesses with no query string when there are no filters', async () => {
    const fetchMock = mockFetch({ businesses: [] });
    await businessApi.approved();
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/businesses`);
  });

  it('nearby defaults the radius to 5000', async () => {
    const fetchMock = mockFetch({});
    await businessApi.nearby({ latitude: 17.4, longitude: 78.3 });
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/businesses/nearby?latitude=17.4&longitude=78.3&radius=5000`);
  });

  it('uploadImages sends FormData without forcing a JSON Content-Type', async () => {
    const fetchMock = mockFetch({ images: [] });
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    await businessApi.uploadImages('tok', 'biz1', [file, file]);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/businesses/mine/biz1/images`);
    expect(options.body).toBeInstanceOf(FormData);
    expect(options.body.getAll('images')).toHaveLength(2);
    expect(options.headers['Content-Type']).toBeUndefined();
    expect(options.headers.Authorization).toBe('Bearer tok');
  });

  it('uses the right method and path for update, remove and deleteImage', async () => {
    const fetchMock = mockFetch({});
    await businessApi.update('tok', 'b1', { name: 'X' });
    await businessApi.remove('tok', 'b1');
    await businessApi.deleteImage('tok', 'b1', 'pid');
    expect(fetchMock.mock.calls.map(([url, o]) => [o.method, url.replace(BASE, '')])).toEqual([
      ['PATCH', '/businesses/mine/b1'],
      ['DELETE', '/businesses/mine/b1'],
      ['DELETE', '/businesses/mine/b1/images'],
    ]);
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ publicId: 'pid' });
  });
});

describe('review, enquiry and admin APIs', () => {
  it('map to the right method, path and body', async () => {
    const fetchMock = mockFetch({});
    await reviewApi.create('tok', 'b1', { rating: 5, comment: 'Great place indeed' });
    await reviewApi.update('tok', 'r1', { rating: 4 });
    await reviewApi.remove('tok', 'r1');
    await enquiryApi.create('tok', 'b1', { message: 'Open Sundays?' });
    await enquiryApi.updateStatus('tok', 'e1', 'read');
    await enquiryApi.reply('tok', 'e1', 'Yes');
    await adminApi.updateBusinessStatus('tok', 'b1', 'approved');
    const calls = fetchMock.mock.calls.map(([url, o]) => [o.method ?? 'GET', url.replace(BASE, ''), o.body && JSON.parse(o.body)]);
    expect(calls).toEqual([
      ['POST', '/businesses/b1/reviews', { rating: 5, comment: 'Great place indeed' }],
      ['PATCH', '/reviews/r1', { rating: 4 }],
      ['DELETE', '/reviews/r1', undefined],
      ['POST', '/businesses/b1/enquiries', { message: 'Open Sundays?' }],
      ['PATCH', '/enquiries/e1/status', { status: 'read' }],
      ['PATCH', '/enquiries/e1/reply', { reply: 'Yes' }],
      ['PATCH', '/businesses/admin/b1/status', { status: 'approved' }],
    ]);
  });
});
