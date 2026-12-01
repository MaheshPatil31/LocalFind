import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../src/app.js';
import Enquiry from '../src/models/Enquiry.js';
import { bearer, createBusiness, createUser, missingId } from './helpers.js';

const goodEnquiry = { name: 'Ravi Kumar', email: 'Ravi@Example.com', phone: ' 9000000000 ', message: 'Are you open on Sundays?' };

async function setup() {
  const owner = await createUser('businessOwner');
  const customer = await createUser('customer');
  const business = await createBusiness(owner.user);
  return { owner, customer, business };
}

async function withEnquiry() {
  const ctx = await setup();
  const res = await request(app).post(`/api/businesses/${ctx.business.id}/enquiries`).set(bearer(ctx.customer.token)).send(goodEnquiry);
  return { ...ctx, enquiryId: res.body.enquiry._id };
}

describe('POST /api/businesses/:businessId/enquiries', () => {
  it('lets a customer send an enquiry; fields are normalized and status starts as new', async () => {
    const { customer, business } = await setup();
    const res = await request(app).post(`/api/businesses/${business.id}/enquiries`).set(bearer(customer.token)).send(goodEnquiry);
    expect(res.status).toBe(201);
    expect(res.body.enquiry).toMatchObject({
      customer: customer.user.id, business: business.id,
      name: 'Ravi Kumar', email: 'ravi@example.com', phone: '9000000000', status: 'new', reply: '',
    });
  });

  it('is limited to customers', async () => {
    const { owner, business } = await setup();
    expect((await request(app).post(`/api/businesses/${business.id}/enquiries`).set(bearer(owner.token)).send(goodEnquiry)).status).toBe(403);
    expect((await request(app).post(`/api/businesses/${business.id}/enquiries`).send(goodEnquiry)).status).toBe(401);
  });

  it.each([
    ['short name', { name: 'R' }],
    ['missing email', { email: '' }],
    ['short message', { message: 'Hi' }],
    ['message over 1000 chars', { message: 'x'.repeat(1001) }],
  ])('rejects %s with 400', async (_label, override) => {
    const { customer, business } = await setup();
    const res = await request(app).post(`/api/businesses/${business.id}/enquiries`).set(bearer(customer.token)).send({ ...goodEnquiry, ...override });
    expect(res.status).toBe(400);
    expect(await Enquiry.countDocuments()).toBe(0);
  });

  it('returns 404 for unknown, malformed or unapproved businesses', async () => {
    const { customer, owner } = await setup();
    const pending = await createBusiness(owner.user, {}, 'pending');
    expect((await request(app).post(`/api/businesses/${missingId()}/enquiries`).set(bearer(customer.token)).send(goodEnquiry)).status).toBe(404);
    expect((await request(app).post('/api/businesses/not-an-id/enquiries').set(bearer(customer.token)).send(goodEnquiry)).status).toBe(404);
    expect((await request(app).post(`/api/businesses/${pending.id}/enquiries`).set(bearer(customer.token)).send(goodEnquiry)).status).toBe(404);
  });
});

describe('GET /api/enquiries/mine (customer)', () => {
  it('returns only my enquiries with business details', async () => {
    const { customer, business } = await setup();
    const other = await createUser('customer');
    await request(app).post(`/api/businesses/${business.id}/enquiries`).set(bearer(customer.token)).send(goodEnquiry);
    await request(app).post(`/api/businesses/${business.id}/enquiries`).set(bearer(other.token)).send({ ...goodEnquiry, message: 'A different customer asks something' });

    const res = await request(app).get('/api/enquiries/mine').set(bearer(customer.token));
    expect(res.status).toBe(200);
    expect(res.body.enquiries).toHaveLength(1);
    expect(res.body.enquiries[0].business).toMatchObject({ name: business.name, category: business.category });
  });

  it('is not available to business owners', async () => {
    const { owner } = await setup();
    expect((await request(app).get('/api/enquiries/mine').set(bearer(owner.token))).status).toBe(403);
  });
});

describe('GET /api/businesses/:businessId/enquiries (owner)', () => {
  it('shows the owner the enquiries for their business, with customer name/email', async () => {
    const { owner, customer, business } = await setup();
    await request(app).post(`/api/businesses/${business.id}/enquiries`).set(bearer(customer.token)).send(goodEnquiry);
    const res = await request(app).get(`/api/businesses/${business.id}/enquiries`).set(bearer(owner.token));
    expect(res.status).toBe(200);
    expect(res.body.enquiries).toHaveLength(1);
    expect(res.body.enquiries[0].customer).toMatchObject({ email: customer.user.email });
  });

  it('hides another owner\'s business enquiries (404) and blocks customers (403)', async () => {
    const { customer, business } = await setup();
    const intruder = await createUser('businessOwner');
    expect((await request(app).get(`/api/businesses/${business.id}/enquiries`).set(bearer(intruder.token))).status).toBe(404);
    expect((await request(app).get(`/api/businesses/${business.id}/enquiries`).set(bearer(customer.token))).status).toBe(403);
  });
});

describe('PATCH /api/enquiries/:enquiryId/status', () => {
  it('lets the owner move an enquiry through read and resolved', async () => {
    const { owner, enquiryId } = await withEnquiry();
    for (const status of ['read', 'resolved', 'new']) {
      const res = await request(app).patch(`/api/enquiries/${enquiryId}/status`).set(bearer(owner.token)).send({ status });
      expect(res.status).toBe(200);
      expect(res.body.enquiry.status).toBe(status);
    }
  });

  it('rejects an invalid status', async () => {
    const { owner, enquiryId } = await withEnquiry();
    expect((await request(app).patch(`/api/enquiries/${enquiryId}/status`).set(bearer(owner.token)).send({ status: 'archived' })).status).toBe(400);
  });

  it('does not let a different owner or a customer change it', async () => {
    const { customer, enquiryId } = await withEnquiry();
    const intruder = await createUser('businessOwner');
    expect((await request(app).patch(`/api/enquiries/${enquiryId}/status`).set(bearer(intruder.token)).send({ status: 'resolved' })).status).toBe(404);
    expect((await request(app).patch(`/api/enquiries/${enquiryId}/status`).set(bearer(customer.token)).send({ status: 'resolved' })).status).toBe(403);
    expect((await Enquiry.findById(enquiryId)).status).toBe('new');
  });

  it('returns 404 for malformed and unknown ids', async () => {
    const { owner } = await setup();
    expect((await request(app).patch('/api/enquiries/not-an-id/status').set(bearer(owner.token)).send({ status: 'read' })).status).toBe(404);
    expect((await request(app).patch(`/api/enquiries/${missingId()}/status`).set(bearer(owner.token)).send({ status: 'read' })).status).toBe(404);
  });
});

describe('PATCH /api/enquiries/:enquiryId/reply', () => {
  it('saves a trimmed reply and moves a new enquiry to read', async () => {
    const { owner, enquiryId } = await withEnquiry();
    const res = await request(app).patch(`/api/enquiries/${enquiryId}/reply`).set(bearer(owner.token)).send({ reply: '  Yes, open 10am-6pm.  ' });
    expect(res.status).toBe(200);
    expect(res.body.enquiry).toMatchObject({ reply: 'Yes, open 10am-6pm.', status: 'read' });
  });

  it('does not downgrade a resolved enquiry when replying', async () => {
    const { owner, enquiryId } = await withEnquiry();
    await request(app).patch(`/api/enquiries/${enquiryId}/status`).set(bearer(owner.token)).send({ status: 'resolved' });
    const res = await request(app).patch(`/api/enquiries/${enquiryId}/reply`).set(bearer(owner.token)).send({ reply: 'Thanks for asking!' });
    expect(res.body.enquiry.status).toBe('resolved');
  });

  it('rejects empty and over-long replies', async () => {
    const { owner, enquiryId } = await withEnquiry();
    expect((await request(app).patch(`/api/enquiries/${enquiryId}/reply`).set(bearer(owner.token)).send({ reply: '   ' })).status).toBe(400);
    expect((await request(app).patch(`/api/enquiries/${enquiryId}/reply`).set(bearer(owner.token)).send({ reply: 'x'.repeat(1001) })).status).toBe(400);
  });

  it('does not let another owner or a customer reply', async () => {
    const { customer, enquiryId } = await withEnquiry();
    const intruder = await createUser('businessOwner');
    expect((await request(app).patch(`/api/enquiries/${enquiryId}/reply`).set(bearer(intruder.token)).send({ reply: 'hello there' })).status).toBe(404);
    expect((await request(app).patch(`/api/enquiries/${enquiryId}/reply`).set(bearer(customer.token)).send({ reply: 'hello there' })).status).toBe(403);
    expect((await Enquiry.findById(enquiryId)).reply).toBe('');
  });
});
