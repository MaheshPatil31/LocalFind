import { MongoMemoryServer } from 'mongodb-memory-server';

let mongo;

// Starts ONE in-memory MongoDB for the whole run; every test file gets its own database on it.
export async function setup() {
  mongo = await MongoMemoryServer.create();
  process.env.TEST_MONGO_URI = mongo.getUri();
  process.env.JWT_SECRET = 'test-secret';
  process.env.CLIENT_URL = 'http://localhost:5173';
}

export async function teardown() {
  await mongo?.stop();
}
