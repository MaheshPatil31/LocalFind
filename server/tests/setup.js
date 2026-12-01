import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll } from 'vitest';
import Business from '../src/models/Business.js';
import Review from '../src/models/Review.js';
import User from '../src/models/User.js';

beforeAll(async () => {
  const dbName = `test_${Math.random().toString(36).slice(2, 10)}`;
  await mongoose.connect(process.env.TEST_MONGO_URI, { dbName });
  // Make sure unique + 2dsphere indexes exist before tests rely on them.
  await Promise.all([User.init(), Business.init(), Review.init()]);
});

afterEach(async () => {
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
