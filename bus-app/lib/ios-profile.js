import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PROFILE_UUID = '8F3C2A1E-6B47-4D2A-9C15-0E7B4A6D1F23';
const CLIP_UUID = 'C1A9E4B2-5D38-4F70-A6E1-2B8C9D0E4F17';

function xmlEscape(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function wrap64(value) {
  return value.replace(/.{1,64}/g, (line) => `${line}\n`).trimEnd();
}

export function appleTouchIcon() {
  return readFileSync(fileURLToPath(new URL('../public/apple-touch-icon.png', import.meta.url)));
}

export function iosWebClipProfile({ url, label = '동네버스', icon }) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('ios profile url must be http or https');
  }
  const home = `${parsed.origin}/`;
  const image = icon ?? appleTouchIcon();
  const b64 = wrap64(Buffer.from(image).toString('base64'));
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>FullScreen</key>
      <true/>
      <key>Icon</key>
      <data>${b64}</data>
      <key>IsRemovable</key>
      <true/>
      <key>Label</key>
      <string>${xmlEscape(label)}</string>
      <key>PayloadDescription</key>
      <string>동네버스 홈 화면 아이콘</string>
      <key>PayloadDisplayName</key>
      <string>${xmlEscape(label)}</string>
      <key>PayloadIdentifier</key>
      <string>com.neighborhood.bus.webclip</string>
      <key>PayloadType</key>
      <string>com.apple.webClip.managed</string>
      <key>PayloadUUID</key>
      <string>${CLIP_UUID}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>Precomposed</key>
      <true/>
      <key>URL</key>
      <string>${xmlEscape(home)}</string>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>홈 화면에 동네버스를 설치합니다.</string>
  <key>PayloadDisplayName</key>
  <string>${xmlEscape(label)}</string>
  <key>PayloadIdentifier</key>
  <string>com.neighborhood.bus.profile</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${PROFILE_UUID}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;
}

export function iosProfileResponse(request) {
  const body = iosWebClipProfile({ url: request.url });
  const filename = encodeURIComponent('동네버스.mobileconfig');
  return new Response(body, {
    headers: {
      'content-type': 'application/x-apple-aspen-config; charset=utf-8',
      'content-disposition': `attachment; filename="dongnebus.mobileconfig"; filename*=UTF-8''${filename}`,
      'cache-control': 'no-store',
    },
  });
}
