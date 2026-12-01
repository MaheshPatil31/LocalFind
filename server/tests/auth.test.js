import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import { bearer, createUser } from './helpers.js';

const valid = { name: 'Asha Rao', email: 'asha@example.com', password: 'Password123' };

describe('POST /api/auth/register', () => {
  it('creates a customer by default and returns a token without leaking the password hash', async () => {
    const res = await request(app).post('/api/auth/register').send(valid);
    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ name: 'Asha Rao', email: 'asha@example.com', role: 'customer' });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/i);
    const stored = await User.findOne({ email: 'asha@example.com' }).select('+passwordHash');
    expect(stored.passwordHash).not.toBe(valid.password);
  });

  it('lets a user register as businessOwner', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...valid, role: 'businessOwner' });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('businessOwner');
  });

  it('refuses to create an admin through public registration', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...valid, role: 'admin' });
    expect(res.status).toBe(400);
    expect(await User.countDocuments()).toBe(0);
  });

  it('normalizes email to lowercase and trims the name', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...valid, name: '  Asha  ', email: ' ASHA@Example.COM ' });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ name: 'Asha', email: 'asha@example.com' });
  });

  it('rejects a duplicate email, even with different casing', async () => {
    await request(app).post('/api/auth/register').send(valid);
    const res = await request(app).post('/api/auth/register').send({ ...valid, email: 'ASHA@example.com' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already exists/i);
  });

  it.each([
    ['missing name', { ...valid, name: '' }],
    ['missing email', { ...valid, email: undefined }],
    ['malformed email', { ...valid, email: 'not-an-email' }],
    ['missing password', { ...valid, password: undefined }],
    ['short password', { ...valid, password: 'short' }],
    ['unknown role', { ...valid, role: 'superuser' }],
  ])('rejects %s with 400', async (_label, body) => {
    const res = await request(app).post('/api/auth/register').send(body);
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('message');
  });
});

// Robustness: wrong-typed JSON should be a 400, never a 500. These probe input validation.
describe('POST /api/auth/register - wrong-typed input', () => {
  it.each([
    ['name as number', { ...valid, name: 123 }],
    ['name as object', { ...valid, name: { a: 1 } }],
    ['password as number', { ...valid, password: 12345678 }],
    ['email as array', { ...valid, email: ['a@b.co'] }],
  ])('returns 400 (not 500) for %s', async (_label, body) => {
    const res = await request(app).post('/api/auth/register').send(body);
    expect(res.status).toBe(400);
  });
});

describe('POST /api/auth/login', () => {
  it('returns a token for correct credentials', async () => {
    await request(app).post('/api/auth/register').send(valid);
    const res = await request(app).post('/api/auth/login').send({ email: valid.email, password: valid.password });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.email).toBe(valid.email);
  });

  it('is case-insensitive on email', async () => {
    await request(app).post('/api/auth/register').send(valid);
    const res = await request(app).post('/api/auth/login').send({ email: 'ASHA@EXAMPLE.COM', password: valid.password });
    expect(res.status).toBe(200);
  });

  it('gives the same 401 message for a wrong password and an unknown email', async () => {
    await request(app).post('/api/auth/register').send(valid);
    const wrongPassword = await request(app).post('/api/auth/login').send({ email: valid.email, password: 'WrongPass1' });
    const unknownEmail = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'Password123' });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.message).toBe(unknownEmail.body.message);
  });

  it('returns 400 when email or password is missing', async () => {
    expect((await request(app).post('/api/auth/login').send({ email: valid.email })).status).toBe(400);
    expect((await request(app).post('/api/auth/login').send({ password: 'x' })).status).toBe(400);
  });
  it('returns 400 (not 500) when email is not a string', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 123, password: 'Password123' });
    expect(res.status).toBe(400);
  });
});

describe('GET /api/auth/me and the authenticate middleware', () => {
  it('returns the current user for a valid token', async () => {
    const { user, token } = await createUser('customer');
    const res = await request(app).get('/api/auth/me').set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: user.id, email: user.email, role: 'customer' });
  });

  it('rejects a request with no Authorization header', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });

  it('rejects a non-Bearer scheme', async () => {
    const { token } = await createUser();
    const res = await request(app).get('/api/auth/me').set('Authorization', `Basic ${token}`);
    expect(res.status).toBe(401);
  });

  it('rejects a garbage token', async () => {
    const res = await request(app).get('/api/auth/me').set(bearer('not.a.jwt'));
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/invalid or expired/i);
  });

  it('rejects a token signed with the wrong secret', async () => {
    const { user } = await createUser();
    const forged = jwt.sign({ sub: user.id, role: 'admin' }, 'some-other-secret');
    expect((await request(app).get('/api/auth/me').set(bearer(forged))).status).toBe(401);
  });

  it('rejects an expired token', async () => {
    const { user } = await createUser();
    const expired = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: -10 });
    expect((await request(app).get('/api/auth/me').set(bearer(expired))).status).toBe(401);
  });

  it('rejects a valid token whose user no longer exists', async () => {
    const { user, token } = await createUser();
    await User.deleteOne({ _id: user._id });
    expect((await request(app).get('/api/auth/me').set(bearer(token))).status).toBe(401);
  });

  it('uses the role stored in the database, not the role claimed in the token', async () => {
    const { user } = await createUser('customer');
    const forgedRole = jwt.sign({ sub: user.id, role: 'admin' }, process.env.JWT_SECRET);
    const res = await request(app).get('/api/businesses/admin/all').set(bearer(forgedRole));
    expect(res.status).toBe(403);
  });
});
