import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Business from '../src/models/Business.js';
import { bearer, createBusiness, createUser, missingId, validBusiness } from './helpers.js';

// Never talk to the real Cloudinary in tests.
vi.mock('../src/config/cloudinary.js', () => {
  const uploader = {
    upload_stream: vi.fn((_options, callback) => ({
      end: () => callback(null, { secure_url: 'https://img.test/a.png', public_id: `pid_${Math.random().toString(36).slice(2)}` }),
    })),
    destroy: vi.fn().mockResolvedValue({ result: 'ok' }),
  };
  return { default: { uploader } };
});

const { default: app } = await import('../src/app.js');
const { default: cloudinary } = await import('../src/config/cloudinary.js');

// Tiny valid-looking PNG payload; the API only checks mimetype and size.
const png = Buffer.from('89504e470d0a1a0a', 'hex');

describe('GET /api/businesses (public listing)', () => {
  it('returns only approved businesses', async () => {
    const { user } = await createUser('businessOwner');
    await createBusiness(user, { name: 'Approved Cafe' });
    await createBusiness(user, { name: 'Pending Cafe' }, 'pending');
    await createBusiness(user, { name: 'Suspended Cafe' }, 'suspended');

    const res = await request(app).get('/api/businesses');
    expect(res.status).toBe(200);
    expect(res.body.businesses.map((b) => b.name)).toEqual(['Approved Cafe']);
  });

  it('includes review summary defaults for a business with no reviews', async () => {
    const { user } = await createUser('businessOwner');
    await createBusiness(user);
    const res = await request(app).get('/api/businesses');
    expect(res.body.businesses[0]).toMatchObject({ averageRating: null, reviewCount: 0 });
  });

  describe('filtering and search', () => {
    beforeEach(async () => {
      const { user } = await createUser('businessOwner');
      await createBusiness(user, { name: 'Sri Sai Tiffins', category: 'Restaurant', area: 'Madhapur', services: ['Takeaway'] });
      await createBusiness(user, { name: 'Quick Fix Plumbing', category: 'Plumber', area: 'Gachibowli', services: ['Pipe repair'] });
      await createBusiness(user, { name: 'Glow Salon', category: 'Salon', area: 'Madhapur', services: ['Haircut'] });
    });

    it('filters by category, case-insensitively and exactly', async () => {
      const res = await request(app).get('/api/businesses').query({ category: 'plumber' });
      expect(res.body.businesses.map((b) => b.name)).toEqual(['Quick Fix Plumbing']);
      const partial = await request(app).get('/api/businesses').query({ category: 'plumb' });
      expect(partial.body.businesses).toHaveLength(0);
    });

    it('filters by area', async () => {
      const res = await request(app).get('/api/businesses').query({ area: 'Madhapur' });
      expect(res.body.pagination.total).toBe(2);
    });

    it('searches across name, category, area and services', async () => {
      const byName = await request(app).get('/api/businesses').query({ search: 'sai' });
      expect(byName.body.businesses.map((b) => b.name)).toEqual(['Sri Sai Tiffins']);
      const byService = await request(app).get('/api/businesses').query({ search: 'haircut' });
      expect(byService.body.businesses.map((b) => b.name)).toEqual(['Glow Salon']);
    });

    it('combines category and area filters', async () => {
      const res = await request(app).get('/api/businesses').query({ category: 'Salon', area: 'Madhapur' });
      expect(res.body.businesses).toHaveLength(1);
    });

    it('treats regex characters in search as plain text instead of crashing', async () => {
      const res = await request(app).get('/api/businesses').query({ search: '(.*+?[' });
      expect(res.status).toBe(200);
      expect(res.body.businesses).toHaveLength(0);
    });

    it('returns an empty list, not an error, when nothing matches', async () => {
      const res = await request(app).get('/api/businesses').query({ search: 'zzzzzz' });
      expect(res.status).toBe(200);
      expect(res.body.pagination).toMatchObject({ total: 0, totalPages: 0, hasNext: false });
    });
  });

  describe('pagination', () => {
    beforeEach(async () => {
      const { user } = await createUser('businessOwner');
      for (let i = 1; i <= 5; i += 1) await createBusiness(user, { name: `Shop ${i}` });
    });

    it('paginates and reports next/previous flags', async () => {
      const first = await request(app).get('/api/businesses').query({ page: 1, limit: 2 });
      expect(first.body.businesses).toHaveLength(2);
      expect(first.body.pagination).toMatchObject({ page: 1, limit: 2, total: 5, totalPages: 3, hasNext: true, hasPrevious: false });
      const last = await request(app).get('/api/businesses').query({ page: 3, limit: 2 });
      expect(last.body.businesses).toHaveLength(1);
      expect(last.body.pagination).toMatchObject({ hasNext: false, hasPrevious: true });
    });

    it('falls back to defaults for invalid page/limit values', async () => {
      const res = await request(app).get('/api/businesses').query({ page: 'abc', limit: '-5' });
      expect(res.status).toBe(200);
      expect(res.body.pagination).toMatchObject({ page: 1, limit: 12 });
    });

    it('caps limit at 50', async () => {
      const res = await request(app).get('/api/businesses').query({ limit: 1000 });
      expect(res.body.pagination.limit).toBe(50);
    });
  });
});

describe('GET /api/businesses/:businessId', () => {
  it('returns an approved business with the owner name only', async () => {
    const { user } = await createUser('businessOwner');
    const business = await createBusiness(user);
    const res = await request(app).get(`/api/businesses/${business.id}`);
    expect(res.status).toBe(200);
    expect(res.body.business.name).toBe(business.name);
    expect(res.body.business.owner).toEqual({ _id: user.id, name: user.name });
  });

  it('returns 404 for a pending business', async () => {
    const { user } = await createUser('businessOwner');
    const pending = await createBusiness(user, {}, 'pending');
    expect((await request(app).get(`/api/businesses/${pending.id}`)).status).toBe(404);
  });

  it('returns 404 for an unknown id and for a malformed id', async () => {
    expect((await request(app).get(`/api/businesses/${missingId()}`)).status).toBe(404);
    expect((await request(app).get('/api/businesses/not-an-id')).status).toBe(404);
  });
});

describe('GET /api/businesses/nearby', () => {
  it('returns approved businesses inside the radius, nearest first, and excludes far or unapproved ones', async () => {
    const { user } = await createUser('businessOwner');
    await createBusiness(user, { name: 'Near', latitude: 17.4401, longitude: 78.3491 });
    await createBusiness(user, { name: 'Nearer', latitude: 17.4399, longitude: 78.3489 });
    await createBusiness(user, { name: 'Far Away', latitude: 12.9716, longitude: 77.5946 }); // Bengaluru
    await Business.create({
      ...validBusiness({ name: 'Pending Nearby' }), owner: user._id, status: 'pending',
      location: { type: 'Point', coordinates: [78.3489, 17.4399] },
    });

    const res = await request(app).get('/api/businesses/nearby').query({ latitude: 17.4399, longitude: 78.3489, radius: 2000 });
    expect(res.status).toBe(200);
    expect(res.body.businesses.map((b) => b.name)).toEqual(['Nearer', 'Near']);
    expect(res.body.location).toMatchObject({ latitude: 17.4399, longitude: 78.3489, radius: 2000 });
  });

  it('clamps the radius between 500 and 20000 metres and defaults to 5000', async () => {
    const q = { latitude: 17.4, longitude: 78.3 };
    expect((await request(app).get('/api/businesses/nearby').query({ ...q, radius: 10 })).body.location.radius).toBe(500);
    expect((await request(app).get('/api/businesses/nearby').query({ ...q, radius: 999999 })).body.location.radius).toBe(20000);
    expect((await request(app).get('/api/businesses/nearby').query(q)).body.location.radius).toBe(5000);
  });

  it.each([
    ['missing coordinates', {}],
    ['non-numeric latitude', { latitude: 'abc', longitude: 78 }],
    ['latitude out of range', { latitude: 91, longitude: 78 }],
    ['longitude out of range', { latitude: 17, longitude: 181 }],
  ])('returns 400 for %s', async (_label, query) => {
    const res = await request(app).get('/api/businesses/nearby').query(query);
    expect(res.status).toBe(400);
  });
});

describe('POST /api/businesses (create)', () => {
  it('lets a business owner create a business that starts as pending', async () => {
    const { user, token } = await createUser('businessOwner');
    const res = await request(app).post('/api/businesses').set(bearer(token)).send(validBusiness());
    expect(res.status).toBe(201);
    expect(res.body.business).toMatchObject({ name: 'Sri Sai Tiffins', status: 'pending', owner: user.id });
    expect(res.body.business.location).toMatchObject({ type: 'Point', coordinates: [78.3489, 17.4399] });
  });

  it('ignores attempts to set status or owner through the request body (mass assignment)', async () => {
    const { user, token } = await createUser('businessOwner');
    const other = await createUser('businessOwner');
    const res = await request(app).post('/api/businesses').set(bearer(token))
      .send({ ...validBusiness(), status: 'approved', owner: other.user.id });
    expect(res.status).toBe(201);
    expect(res.body.business.status).toBe('pending');
    expect(res.body.business.owner).toBe(user.id);
  });

  it('can create a business without coordinates (location is optional)', async () => {
    const { token } = await createUser('businessOwner');
    const res = await request(app).post('/api/businesses').set(bearer(token))
      .send(validBusiness({ latitude: undefined, longitude: undefined }));
    expect(res.status).toBe(201);
  });

  it('is not allowed for customers or anonymous users', async () => {
    const { token } = await createUser('customer');
    expect((await request(app).post('/api/businesses').set(bearer(token)).send(validBusiness())).status).toBe(403);
    expect((await request(app).post('/api/businesses').send(validBusiness())).status).toBe(401);
  });

  it.each([
    ['missing name', { name: undefined }],
    ['missing phone', { phone: undefined }],
    ['invalid pincode', { pincode: '12345' }],
    ['pincode starting with 0', { pincode: '012345' }],
    ['latitude out of range', { latitude: 120 }],
  ])('rejects %s with 400', async (_label, override) => {
    const { token } = await createUser('businessOwner');
    const res = await request(app).post('/api/businesses').set(bearer(token)).send(validBusiness(override));
    expect(res.status).toBe(400);
    expect(await Business.countDocuments()).toBe(0);
  });
});

describe('owner routes: /api/businesses/mine', () => {
  it('lists only the signed-in owner\'s businesses (including unapproved)', async () => {
    const mine = await createUser('businessOwner');
    const theirs = await createUser('businessOwner');
    await createBusiness(mine.user, { name: 'Mine Pending' }, 'pending');
    await createBusiness(theirs.user, { name: 'Theirs' });

    const res = await request(app).get('/api/businesses/mine').set(bearer(mine.token));
    expect(res.status).toBe(200);
    expect(res.body.businesses.map((b) => b.name)).toEqual(['Mine Pending']);
  });

  it('gets one of my businesses by id', async () => {
    const { user, token } = await createUser('businessOwner');
    const business = await createBusiness(user);
    const res = await request(app).get(`/api/businesses/mine/${business.id}`).set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.business._id).toBe(business.id);
  });

  it('returns 404 (not the data) when another owner asks for my business', async () => {
    const owner = await createUser('businessOwner');
    const intruder = await createUser('businessOwner');
    const business = await createBusiness(owner.user);
    expect((await request(app).get(`/api/businesses/mine/${business.id}`).set(bearer(intruder.token))).status).toBe(404);
  });

  it('returns 400 for a malformed id', async () => {
    const { token } = await createUser('businessOwner');
    expect((await request(app).get('/api/businesses/mine/not-an-id').set(bearer(token))).status).toBe(400);
  });
});

describe('PATCH /api/businesses/mine/:businessId', () => {
  it('updates allowed fields and recomputes location when coordinates change', async () => {
    const { user, token } = await createUser('businessOwner');
    const business = await createBusiness(user);
    const res = await request(app).patch(`/api/businesses/mine/${business.id}`).set(bearer(token))
      .send({ name: 'Renamed', latitude: 17.5, longitude: 78.5 });
    expect(res.status).toBe(200);
    expect(res.body.business.name).toBe('Renamed');
    expect(res.body.business.location.coordinates).toEqual([78.5, 17.5]);
  });

  it('cannot change status or owner via PATCH', async () => {
    const { user, token } = await createUser('businessOwner');
    const other = await createUser('businessOwner');
    const business = await createBusiness(user, {}, 'pending');
    await request(app).patch(`/api/businesses/mine/${business.id}`).set(bearer(token))
      .send({ status: 'approved', owner: other.user.id });
    const fresh = await Business.findById(business.id);
    expect(fresh.status).toBe('pending');
    expect(fresh.owner.toString()).toBe(user.id);
  });

  it('rejects invalid values with 400', async () => {
    const { user, token } = await createUser('businessOwner');
    const business = await createBusiness(user);
    const res = await request(app).patch(`/api/businesses/mine/${business.id}`).set(bearer(token)).send({ pincode: 'abc' });
    expect(res.status).toBe(400);
  });

  it('returns 404 when another owner tries to edit it, and leaves the data unchanged', async () => {
    const owner = await createUser('businessOwner');
    const intruder = await createUser('businessOwner');
    const business = await createBusiness(owner.user, { name: 'Original' });
    const res = await request(app).patch(`/api/businesses/mine/${business.id}`).set(bearer(intruder.token)).send({ name: 'Hacked' });
    expect(res.status).toBe(404);
    expect((await Business.findById(business.id)).name).toBe('Original');
  });
});

describe('DELETE /api/businesses/mine/:businessId', () => {
  it('deletes my business and returns 204', async () => {
    const { user, token } = await createUser('businessOwner');
    const business = await createBusiness(user);
    const res = await request(app).delete(`/api/businesses/mine/${business.id}`).set(bearer(token));
    expect(res.status).toBe(204);
    expect(await Business.findById(business.id)).toBeNull();
  });

  it('cannot delete someone else\'s business', async () => {
    const owner = await createUser('businessOwner');
    const intruder = await createUser('businessOwner');
    const business = await createBusiness(owner.user);
    expect((await request(app).delete(`/api/businesses/mine/${business.id}`).set(bearer(intruder.token))).status).toBe(404);
    expect(await Business.findById(business.id)).not.toBeNull();
  });
});

describe('admin routes', () => {
  it('blocks non-admins from listing and moderating', async () => {
    const owner = await createUser('businessOwner');
    const business = await createBusiness(owner.user);
    for (const { token } of [owner, await createUser('customer')]) {
      expect((await request(app).get('/api/businesses/admin/all').set(bearer(token))).status).toBe(403);
      expect((await request(app).patch(`/api/businesses/admin/${business.id}/status`).set(bearer(token)).send({ status: 'suspended' })).status).toBe(403);
    }
    expect((await request(app).get('/api/businesses/admin/all')).status).toBe(401);
  });

  it('lets an admin list every business with owner details', async () => {
    const admin = await createUser('admin');
    const owner = await createUser('businessOwner');
    await createBusiness(owner.user, {}, 'pending');
    await createBusiness(owner.user);
    const res = await request(app).get('/api/businesses/admin/all').set(bearer(admin.token));
    expect(res.status).toBe(200);
    expect(res.body.businesses).toHaveLength(2);
    expect(res.body.businesses[0].owner).toMatchObject({ email: owner.user.email });
  });

  it('approving a pending business makes it publicly visible', async () => {
    const admin = await createUser('admin');
    const owner = await createUser('businessOwner');
    const business = await createBusiness(owner.user, {}, 'pending');
    expect((await request(app).get(`/api/businesses/${business.id}`)).status).toBe(404);

    const res = await request(app).patch(`/api/businesses/admin/${business.id}/status`).set(bearer(admin.token)).send({ status: 'approved' });
    expect(res.status).toBe(200);
    expect(res.body.business.status).toBe('approved');
    expect((await request(app).get(`/api/businesses/${business.id}`)).status).toBe(200);
  });

  it('suspending a business hides it from the public listing', async () => {
    const admin = await createUser('admin');
    const owner = await createUser('businessOwner');
    const business = await createBusiness(owner.user);
    await request(app).patch(`/api/businesses/admin/${business.id}/status`).set(bearer(admin.token)).send({ status: 'suspended' });
    const list = await request(app).get('/api/businesses');
    expect(list.body.businesses).toHaveLength(0);
  });

  it('rejects an invalid status, a malformed id, and an unknown business', async () => {
    const admin = await createUser('admin');
    const owner = await createUser('businessOwner');
    const business = await createBusiness(owner.user);
    expect((await request(app).patch(`/api/businesses/admin/${business.id}/status`).set(bearer(admin.token)).send({ status: 'banana' })).status).toBe(400);
    expect((await request(app).patch('/api/businesses/admin/not-an-id/status').set(bearer(admin.token)).send({ status: 'approved' })).status).toBe(400);
    expect((await request(app).patch(`/api/businesses/admin/${missingId()}/status`).set(bearer(admin.token)).send({ status: 'approved' })).status).toBe(404);
  });
});

describe('business images (Cloudinary mocked)', () => {
  const defaultUpload = (_options, callback) => ({
    end: () => callback(null, { secure_url: 'https://img.test/a.png', public_id: `pid_${Math.random().toString(36).slice(2)}` }),
  });

  beforeEach(() => {
    vi.clearAllMocks();
    cloudinary.uploader.upload_stream.mockImplementation(defaultUpload);
  });

  it('uploads images and stores url + publicId', async () => {
    const { user, token } = await createUser('businessOwner');
    const business = await createBusiness(user);
    const res = await request(app).post(`/api/businesses/mine/${business.id}/images`).set(bearer(token))
      .attach('images', png, { filename: 'a.png', contentType: 'image/png' })
      .attach('images', png, { filename: 'b.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(res.body.images).toHaveLength(2);
    expect(res.body.images[0]).toMatchObject({ url: 'https://img.test/a.png' });
    expect(cloudinary.uploader.upload_stream).toHaveBeenCalledTimes(2);
  });

  it('returns 400 when no file is sent', async () => {
    const { user, token } = await createUser('businessOwner');
    const business = await createBusiness(user);
    const res = await request(app).post(`/api/businesses/mine/${business.id}/images`).set(bearer(token));
    expect(res.status).toBe(400);
  });

  it('enforces the 6-image limit across multiple uploads', async () => {
    const { user, token } = await createUser('businessOwner');
    const business = await createBusiness(user);
    await Business.updateOne({ _id: business._id }, { images: Array.from({ length: 5 }, (_, i) => ({ url: `https://img.test/${i}`, publicId: `p${i}` })) });
    const res = await request(app).post(`/api/businesses/mine/${business.id}/images`).set(bearer(token))
      .attach('images', png, { filename: 'a.png', contentType: 'image/png' })
      .attach('images', png, { filename: 'b.png', contentType: 'image/png' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/maximum of 6/i);
    expect(cloudinary.uploader.upload_stream).not.toHaveBeenCalled();
  });

  it('cleans up already-uploaded images if a later upload fails', async () => {
    const { user, token } = await createUser('businessOwner');
    const business = await createBusiness(user);
    let call = 0;
    cloudinary.uploader.upload_stream.mockImplementation((_o, callback) => ({
      end: () => { call += 1; return call === 1 ? callback(null, { secure_url: 'https://img.test/1', public_id: 'first' }) : callback(new Error('cloudinary down')); },
    }));
    const res = await request(app).post(`/api/businesses/mine/${business.id}/images`).set(bearer(token))
      .attach('images', png, { filename: 'a.png', contentType: 'image/png' })
      .attach('images', png, { filename: 'b.png', contentType: 'image/png' });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith('first');
    expect((await Business.findById(business.id)).images).toHaveLength(0);
  });

  it('does not let another owner upload to my business', async () => {
    const owner = await createUser('businessOwner');
    const intruder = await createUser('businessOwner');
    const business = await createBusiness(owner.user);
    const res = await request(app).post(`/api/businesses/mine/${business.id}/images`).set(bearer(intruder.token))
      .attach('images', png, { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(404);
  });

  // Upload-validation failures come from multer, which does not set statusCode.
  // These document the DESIRED behaviour (client error, not 500).
  it('returns 400 (not 500) for a disallowed file type', async () => {
    const { user, token } = await createUser('businessOwner');
    const business = await createBusiness(user);
    const res = await request(app).post(`/api/businesses/mine/${business.id}/images`).set(bearer(token))
      .attach('images', Buffer.from('hello'), { filename: 'notes.txt', contentType: 'text/plain' });
    expect(res.status).toBe(400);
  });

  it('returns 400 (not 500) when more than 6 files are sent at once', async () => {
    const { user, token } = await createUser('businessOwner');
    const business = await createBusiness(user);
    let req = request(app).post(`/api/businesses/mine/${business.id}/images`).set(bearer(token));
    for (let i = 0; i < 7; i += 1) req = req.attach('images', png, { filename: `${i}.png`, contentType: 'image/png' });
    expect((await req).status).toBe(400);
  });

  it('deletes an image by publicId', async () => {
    const { user, token } = await createUser('businessOwner');
    const business = await createBusiness(user);
    await Business.updateOne({ _id: business._id }, { images: [{ url: 'https://img.test/x', publicId: 'keep' }, { url: 'https://img.test/y', publicId: 'remove' }] });
    const res = await request(app).delete(`/api/businesses/mine/${business.id}/images`).set(bearer(token)).send({ publicId: 'remove' });
    expect(res.status).toBe(200);
    expect(res.body.images.map((i) => i.publicId)).toEqual(['keep']);
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith('remove');
  });

  it('returns 400 for a missing publicId and 404 for an unknown one', async () => {
    const { user, token } = await createUser('businessOwner');
    const business = await createBusiness(user);
    expect((await request(app).delete(`/api/businesses/mine/${business.id}/images`).set(bearer(token)).send({})).status).toBe(400);
    expect((await request(app).delete(`/api/businesses/mine/${business.id}/images`).set(bearer(token)).send({ publicId: 'nope' })).status).toBe(404);
  });
});
