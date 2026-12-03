import { arrivals } from '../lib/api.js';

export function GET(request) {
  return arrivals(request);
}
