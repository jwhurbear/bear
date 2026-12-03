import { nearby } from '../lib/api.js';

export function GET(request) {
  return nearby(request);
}
