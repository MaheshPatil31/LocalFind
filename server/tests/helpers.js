import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import Business from '../src/models/Business.js';
import User from '../src/models/User.js';
import { createToken } from '../src/utils/auth.js';

let counter = 0;

export async function createUser(role = 'customer', overrides = {}) {
  counter += 1;
  const user = await User.create({
    name: `Test ${role} ${counter}`,
    email: `${role}${counter}@example.com`,
    passwordHash: await bcrypt.hash('Password123', 4),
    role,
    ...overrides,
  });
  return { user, token: createToken(user) };
}

export const bearer = (token) => ({ Authorization: `Bearer ${token}` });

export const validBusiness = (overrides = {}) => ({
  name: 'Sri Sai Tiffins',
  category: 'Restaurant',
  description: 'Authentic South Indian breakfast.',
  phone: '9876543210',
  address: '12 Main Road',
  city: 'Hyderabad',
  area: 'Madhapur',
  pincode: '500081',
  latitude: 17.4399,
  longitude: 78.3489,
  services: ['Dine-in', 'Takeaway'],
  ...overrides,
});

export async function createBusiness(owner, overrides = {}, status = 'approved') {
  const input = validBusiness(overrides);
  return Business.create({
    ...input,
    status,
    owner: owner._id,
    location: { type: 'Point', coordinates: [input.longitude, input.latitude] },
  });
}

export const missingId = () => new mongoose.Types.ObjectId().toString();
