import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../src/app.js';
import Review from '../src/models/Review.js';
import { bearer, createBusiness, createUser, missingId } from './helpers.js';

const goodReview = { rating: 5, comment: 'Excellent service and friendly staff.' };

async function setup() {
  const owner = await createUser('businessOwner');
  const customer = await createUser('customer');
  const business = await createBusiness(owner.user);
  return { owner, customer, business };
}

describe('POST /api/businesses/:businessId/reviews', () => {
  it('lets a customer review an approved business and returns the updated summary', async () => {
    const { customer, business } = await setup();
    const res = await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(customer.token)).send(goodReview);
    expect(res.status).toBe(201);
    expect(res.body.review).toMatchObject({ rating: 5, comment: goodReview.comment });
    expect(res.body.review.user).toMatchObject({ name: customer.user.name });
    expect(res.body.summary).toEqual({ averageRating: 5, reviewCount: 1 });
  });

  it('only allows customers (not owners, admins or anonymous users)', async () => {
    const { owner, business } = await setup();
    const admin = await createUser('admin');
    expect((await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(owner.token)).send(goodReview)).status).toBe(403);
    expect((await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(admin.token)).send(goodReview)).status).toBe(403);
    expect((await request(app).post(`/api/businesses/${business.id}/reviews`).send(goodReview)).status).toBe(401);
  });

  it('blocks a second review from the same customer', async () => {
    const { customer, business } = await setup();
    await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(customer.token)).send(goodReview);
    const res = await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(customer.token)).send(goodReview);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already reviewed/i);
    expect(await Review.countDocuments()).toBe(1);
  });

  it.each([
    ['rating 0', { rating: 0 }],
    ['rating 6', { rating: 6 }],
    ['fractional rating', { rating: 3.5 }],
    ['string rating', { rating: '5' }],
    ['missing rating', { rating: undefined }],
    ['comment shorter than 10 chars', { comment: 'too short' }],
    ['comment longer than 1000 chars', { comment: 'x'.repeat(1001) }],
    ['non-string comment', { comment: 12345678901 }],
    ['missing comment', { comment: undefined }],
  ])('rejects %s with 400', async (_label, override) => {
    const { customer, business } = await setup();
    const res = await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(customer.token)).send({ ...goodReview, ...override });
    expect(res.status).toBe(400);
    expect(await Review.countDocuments()).toBe(0);
  });

  it('returns 404 for unknown, malformed or unapproved businesses', async () => {
    const { customer, owner } = await setup();
    const pending = await createBusiness(owner.user, {}, 'pending');
    expect((await request(app).post(`/api/businesses/${missingId()}/reviews`).set(bearer(customer.token)).send(goodReview)).status).toBe(404);
    expect((await request(app).post('/api/businesses/not-an-id/reviews').set(bearer(customer.token)).send(goodReview)).status).toBe(404);
    expect((await request(app).post(`/api/businesses/${pending.id}/reviews`).set(bearer(customer.token)).send(goodReview)).status).toBe(404);
  });
});

describe('GET /api/businesses/:businessId/reviews', () => {
  it('lists reviews newest first with an accurate average (rounded to 1 decimal)', async () => {
    const { business } = await setup();
    const [a, b, c] = await Promise.all([createUser('customer'), createUser('customer'), createUser('customer')]);
    await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(a.token)).send({ rating: 5, comment: 'First review, great place' });
    await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(b.token)).send({ rating: 4, comment: 'Second review, pretty good' });
    await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(c.token)).send({ rating: 4, comment: 'Third review, pretty good' });

    const res = await request(app).get(`/api/businesses/${business.id}/reviews`);
    expect(res.status).toBe(200);
    expect(res.body.reviews).toHaveLength(3);
    expect(res.body.reviews[0].comment).toBe('Third review, pretty good');
    expect(res.body.summary).toEqual({ averageRating: 4.3, reviewCount: 3 });
  });

  it('shows an empty summary when there are no reviews', async () => {
    const { business } = await setup();
    const res = await request(app).get(`/api/businesses/${business.id}/reviews`);
    expect(res.body).toMatchObject({ reviews: [], summary: { averageRating: null, reviewCount: 0 } });
  });

  it('returns 404 for an unapproved or unknown business', async () => {
    const { owner } = await setup();
    const pending = await createBusiness(owner.user, {}, 'pending');
    expect((await request(app).get(`/api/businesses/${pending.id}/reviews`)).status).toBe(404);
    expect((await request(app).get(`/api/businesses/${missingId()}/reviews`)).status).toBe(404);
  });

  it('feeds the average rating into the public business listing', async () => {
    const { customer, business } = await setup();
    await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(customer.token)).send({ rating: 3, comment: 'Average experience overall' });
    const res = await request(app).get('/api/businesses');
    expect(res.body.businesses[0]).toMatchObject({ averageRating: 3, reviewCount: 1 });
  });
});

describe('PATCH /api/reviews/:reviewId', () => {
  async function withReview() {
    const ctx = await setup();
    const created = await request(app).post(`/api/businesses/${ctx.business.id}/reviews`).set(bearer(ctx.customer.token)).send(goodReview);
    return { ...ctx, reviewId: created.body.review._id };
  }

  it('lets the author update rating and comment, and the summary follows', async () => {
    const { customer, reviewId } = await withReview();
    const res = await request(app).patch(`/api/reviews/${reviewId}`).set(bearer(customer.token)).send({ rating: 2, comment: 'Changed my mind about it.' });
    expect(res.status).toBe(200);
    expect(res.body.review).toMatchObject({ rating: 2, comment: 'Changed my mind about it.' });
    expect(res.body.summary).toEqual({ averageRating: 2, reviewCount: 1 });
  });

  it('allows updating just one field', async () => {
    const { customer, reviewId } = await withReview();
    const res = await request(app).patch(`/api/reviews/${reviewId}`).set(bearer(customer.token)).send({ rating: 4 });
    expect(res.status).toBe(200);
    expect(res.body.review.comment).toBe(goodReview.comment);
  });

  it('rejects an empty update and invalid values', async () => {
    const { customer, reviewId } = await withReview();
    expect((await request(app).patch(`/api/reviews/${reviewId}`).set(bearer(customer.token)).send({})).status).toBe(400);
    expect((await request(app).patch(`/api/reviews/${reviewId}`).set(bearer(customer.token)).send({ rating: 9 })).status).toBe(400);
    expect((await request(app).patch(`/api/reviews/${reviewId}`).set(bearer(customer.token)).send({ comment: 'short' })).status).toBe(400);
  });

  it('does not let another customer edit someone else\'s review', async () => {
    const { reviewId } = await withReview();
    const other = await createUser('customer');
    const res = await request(app).patch(`/api/reviews/${reviewId}`).set(bearer(other.token)).send({ rating: 1 });
    expect(res.status).toBe(404);
    expect((await Review.findById(reviewId)).rating).toBe(5);
  });

  it('returns 404 for malformed and unknown ids', async () => {
    const { customer } = await setup();
    expect((await request(app).patch('/api/reviews/not-an-id').set(bearer(customer.token)).send({ rating: 3 })).status).toBe(404);
    expect((await request(app).patch(`/api/reviews/${missingId()}`).set(bearer(customer.token)).send({ rating: 3 })).status).toBe(404);
  });
});

describe('DELETE /api/reviews/:reviewId', () => {
  it('lets the author delete their review and returns an empty summary', async () => {
    const { customer, business } = await setup();
    const created = await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(customer.token)).send(goodReview);
    const res = await request(app).delete(`/api/reviews/${created.body.review._id}`).set(bearer(customer.token));
    expect(res.status).toBe(200);
    expect(res.body.summary).toEqual({ averageRating: null, reviewCount: 0 });
    expect(await Review.countDocuments()).toBe(0);
  });

  it('does not let another customer delete it', async () => {
    const { customer, business } = await setup();
    const created = await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(customer.token)).send(goodReview);
    const other = await createUser('customer');
    expect((await request(app).delete(`/api/reviews/${created.body.review._id}`).set(bearer(other.token))).status).toBe(404);
    expect(await Review.countDocuments()).toBe(1);
  });

  it('lets the customer review again after deleting', async () => {
    const { customer, business } = await setup();
    const created = await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(customer.token)).send(goodReview);
    await request(app).delete(`/api/reviews/${created.body.review._id}`).set(bearer(customer.token));
    const again = await request(app).post(`/api/businesses/${business.id}/reviews`).set(bearer(customer.token)).send(goodReview);
    expect(again.status).toBe(201);
  });
});
