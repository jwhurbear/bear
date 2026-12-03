import { iosProfileResponse } from '../lib/ios-profile.js';

export function GET(request) {
  return iosProfileResponse(request);
}
