import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import app from '../src/app.js';

describe('GET /api/health', () => {
  it('reports ok when the database is connected', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'localfind-api', database: 'connected' });
    expect(new Date(res.body.timestamp).toString()).not.toBe('Invalid Date');
  });

  it('reports degraded with 503 when the database is disconnected', async () => {
    // Pretend the database connection state is 0 (disconnected).
    const spy = vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(0);
    try {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ status: 'degraded', database: 'disconnected' });
    } finally {
      spy.mockRestore(); // always undo the pretend, even if the test fails
    }
  });
});

describe('unknown routes', () => {
  it('returns a JSON 404 for an unknown route', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('message');
  });
});