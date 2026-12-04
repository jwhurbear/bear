'use strict';
const MANIFEST = 'flutter-app-manifest';
const TEMP = 'flutter-temp-cache';
const CACHE_NAME = 'flutter-app-cache';

const RESOURCES = {"flutter_bootstrap.js": "bd4a75ccb9fd382e029764695bb0ff62",
"version.json": "c8b659d743505e5f9c16f2821ca199e8",
"index.html": "be59a0263a90a4e38ae45cc63105cc27",
"/": "be59a0263a90a4e38ae45cc63105cc27",
"main.dart.js": "96a1fa5a0e1cecbc7f7caaf8712185b9",
"flutter.js": "888483df48293866f9f41d3d9274a779",
"favicon.png": "b13fbc5fc538282527662410ce3abb9f",
"icons/Icon-192.png": "6c3c15ddbc1e44708a875f6b7b661f46",
"icons/Icon-maskable-192.png": "6c3c15ddbc1e44708a875f6b7b661f46",
"icons/Icon-maskable-512.png": "d8e55f790c32714fc60dc8dc5bdd7de3",
"icons/Icon-512.png": "d8e55f790c32714fc60dc8dc5bdd7de3",
"manifest.json": "81d6507763254ce4c7a04e3fa3f92314",
"assets/AssetManifest.json": "38ac969784d0b4e6116a5816cb4e4ce6",
"assets/NOTICES": "ed19daf84f3401375ec7407c57f8c53d",
"assets/FontManifest.json": "2c63fcae215d3c484a69669818d3fef7",
"assets/AssetManifest.bin.json": "37236c1f744f3a224e89d24de21b832c",
"assets/shaders/ink_sparkle.frag": "ecc85a2e95f5e9f53123dcaf8cb9b6ce",
"assets/AssetManifest.bin": "281fd0029d083f33fa3d6fd0527274c0",
"assets/fonts/MaterialIcons-Regular.otf": "93076ce94bf4247a3132ac968d005859",
"assets/assets/cards/the_star.jpg": "6eae38866a67d347fc5aa559e4e317a6",
"assets/assets/cards/six_of_swords.jpg": "99af7412d1b84958c131e97b66ae303f",
"assets/assets/cards/knight_of_swords.jpg": "665b72e743e0a478112d48a063159a88",
"assets/assets/cards/four_of_pentacles.jpg": "7d6e36be7a07301c5093942c4ec090b6",
"assets/assets/cards/the_lovers.jpg": "b2236c2ada3a8fe7e18bcdfef352a82c",
"assets/assets/cards/three_of_wands.jpg": "f97e7b463533a62904db17bf486a55c9",
"assets/assets/cards/seven_of_swords.jpg": "f6603b50b8f2b6f9f5c3365e2a3cebec",
"assets/assets/cards/page_of_wands.jpg": "62ac634ec713cedb04ad740022059b3c",
"assets/assets/cards/seven_of_wands.jpg": "8d28414b46a6c588abf081c0f8cc64ab",
"assets/assets/cards/eight_of_wands.jpg": "5a5df8b3115f4df836a696f748212cdc",
"assets/assets/cards/page_of_pentacles.jpg": "6ae1e2223a320f6f3e054234914e97ad",
"assets/assets/cards/the_hierophant.jpg": "69fa16b659d10ce379d67133370daff0",
"assets/assets/cards/four_of_wands.jpg": "219d78c247e0fdd6f553f8dbc0a39cdc",
"assets/assets/cards/nine_of_swords.jpg": "8e75c9f44a577f1c26136f57dc4ab543",
"assets/assets/cards/queen_of_swords.jpg": "e7d2ab78080e66006acf3483c0f69fc0",
"assets/assets/cards/knight_of_pentacles.jpg": "af64230eb306e96e13e902fa394bd73c",
"assets/assets/cards/knight_of_wands.jpg": "fe3ba123b9aa74651bb4b715c515490f",
"assets/assets/cards/eight_of_swords.jpg": "6417f35b197f8b3bffd30906a57f6728",
"assets/assets/cards/ten_of_swords.jpg": "060a9c9b84a9700abdcc46c3d407abb2",
"assets/assets/cards/the_hanged_man.jpg": "634bb3c9373c48c5aa0f263a88d01001",
"assets/assets/cards/ten_of_pentacles.jpg": "40e9abe3a1d14b066020fda1c3059521",
"assets/assets/cards/five_of_swords.jpg": "2105baf2fe38bfff07081f4d8550820d",
"assets/assets/cards/the_moon.jpg": "853896807142b10366dba927c58cb88c",
"assets/assets/cards/king_of_pentacles.jpg": "9ad10d57b3c3cb810ca07f3e2fd3a642",
"assets/assets/cards/king_of_cups.jpg": "e48a17a7a514dee067412b7d72ed2049",
"assets/assets/cards/ace_of_cups.jpg": "8d1b3f5a563cfa76ef798ca3cb88539a",
"assets/assets/cards/four_of_cups.jpg": "00feac3342c8bae3aff59703966e80ed",
"assets/assets/cards/the_emperor.jpg": "e79d45967de9ed911d5356030ba17d69",
"assets/assets/cards/seven_of_cups.jpg": "12f69a31992620e25f675504ae014043",
"assets/assets/cards/two_of_cups.jpg": "40f235ccec52c88c1c70ef9190f9d07f",
"assets/assets/cards/page_of_cups.jpg": "65757d64b0e9ff817a35f26f8f661a33",
"assets/assets/cards/the_world.jpg": "d6182191894d8214361e45728d645f76",
"assets/assets/cards/two_of_swords.jpg": "d6989a60b93fa9c8aeb1de626f71f4de",
"assets/assets/cards/page_of_swords.jpg": "8789df09e27490fd54ae0f62369d381e",
"assets/assets/cards/the_high_priestess.jpg": "37ed487a01d81df74a7b8d525b076a90",
"assets/assets/cards/wheel_of_fortune.jpg": "b6ad6b3173634f6fa01c80d8245055b5",
"assets/assets/cards/four_of_swords.jpg": "8b81aece02bcaa8fe38a7add222930e3",
"assets/assets/cards/the_fool.jpg": "623ae671602c76b751486ecaf40b9a8e",
"assets/assets/cards/eight_of_pentacles.jpg": "93fddece4f630a804a80ddcfe7fd3a8c",
"assets/assets/cards/ace_of_wands.jpg": "4b6b3286b7dc30b8d9d552740571944d",
"assets/assets/cards/king_of_swords.jpg": "83ed89d7063c471961cea7a51e9c1f75",
"assets/assets/cards/queen_of_pentacles.jpg": "2346ec4477a9e5456124ecb19f1b7fb4",
"assets/assets/cards/five_of_wands.jpg": "b0604e014a4fb1899f07b7efba0b0d50",
"assets/assets/cards/the_magician.jpg": "1fb8f80e47be16e9041fd35b3fcdd2dd",
"assets/assets/cards/queen_of_wands.jpg": "78d69bae6a008c3f9baa6dec0ae1ff5b",
"assets/assets/cards/seven_of_pentacles.jpg": "87b0d9725c2cebe2b73cb47724a1a357",
"assets/assets/cards/six_of_pentacles.jpg": "3bbe97392216ca82d6f5a8c04930b0ea",
"assets/assets/cards/knight_of_cups.jpg": "d404ca39f508b39910b22524757d966e",
"assets/assets/cards/ten_of_cups.jpg": "f3a7d670f8ff9b42f6abd03b2e0e905f",
"assets/assets/cards/the_empress.jpg": "2a1b87ea6e133a7da4dea016c778ef57",
"assets/assets/cards/three_of_pentacles.jpg": "40cd1f8bbfc9dbc9c94ed827e5f1f5d9",
"assets/assets/cards/ten_of_wands.jpg": "b908bf0b498409459703d85fb298bd9c",
"assets/assets/cards/six_of_cups.jpg": "d2be56b7b1c292dbaf67608d006c8a03",
"assets/assets/cards/eight_of_cups.jpg": "a7acf2b0894a778be5e259062f9c5852",
"assets/assets/cards/the_sun.jpg": "3fd6a74241973d714d113562837c26d5",
"assets/assets/cards/queen_of_cups.jpg": "1b457603b061de113768311437c727aa",
"assets/assets/cards/two_of_wands.jpg": "47b754b963d80cea6b4daeb5651e4dca",
"assets/assets/cards/five_of_pentacles.jpg": "391c3df1d954c4c24d90e3c1ce40d65a",
"assets/assets/cards/king_of_wands.jpg": "710865a6bda86a2be353a5f41047afea",
"assets/assets/cards/the_devil.jpg": "360e0c8434a1fc9ad324f528bbebab99",
"assets/assets/cards/strength.jpg": "27ee7cd37e69a645c804cbe6cab4204a",
"assets/assets/cards/the_hermit.jpg": "3451d809b723477f7fcb327721b4746c",
"assets/assets/cards/judgement.jpg": "bedfb533bc351dbe0004d4ad6fb4fadd",
"assets/assets/cards/nine_of_wands.jpg": "6e3bc1e22aff9cb36067909920719d4d",
"assets/assets/cards/six_of_wands.jpg": "58c39f7ae6f0d8e56caf652722c248ef",
"assets/assets/cards/temperance.jpg": "4260106cc24a2fa26cd9dabb1e0f3635",
"assets/assets/cards/justice.jpg": "9a2e168615482cb2b421dda712fafd0d",
"assets/assets/cards/death.jpg": "404ee7c8094d856ce0f4107ce7edb6fd",
"assets/assets/cards/three_of_cups.jpg": "c94e7131eaba7a5bbcfbb115d737ae42",
"assets/assets/cards/the_tower.jpg": "8fc55d3a5c20eb607d6086925aeaf040",
"assets/assets/cards/two_of_pentacles.jpg": "f7fec8c46eae66f90fd0eb7590728ffa",
"assets/assets/cards/five_of_cups.jpg": "f0079e541a99e31a3290c227490a1219",
"assets/assets/cards/the_chariot.jpg": "0e17039dff084ebf59d873b5c03d8b12",
"assets/assets/cards/nine_of_pentacles.jpg": "598dca1fb13ba9ece2c9f17f6efff427",
"assets/assets/cards/three_of_swords.jpg": "96dec7a4e068356ea14d68562f0dc984",
"assets/assets/cards/ace_of_swords.jpg": "a44d30195515896ca5cf1393846057bd",
"assets/assets/cards/nine_of_cups.jpg": "1a119cb8fc76f4e91f075d215833926a",
"assets/assets/cards/ace_of_pentacles.jpg": "ccdd2c2db0dd5cbbf84bed5394ba80fd",
"assets/assets/fonts/NanumGothic-Bold.ttf": "439955cf7d0d082018989fdee1568035",
"assets/assets/fonts/NanumGothic-Regular.ttf": "001bd1cac56ab4f9f6367c65da090b07",
"canvaskit/skwasm.js": "1ef3ea3a0fec4569e5d531da25f34095",
"canvaskit/skwasm_heavy.js": "413f5b2b2d9345f37de148e2544f584f",
"canvaskit/skwasm.js.symbols": "0088242d10d7e7d6d2649d1fe1bda7c1",
"canvaskit/canvaskit.js.symbols": "58832fbed59e00d2190aa295c4d70360",
"canvaskit/skwasm_heavy.js.symbols": "3c01ec03b5de6d62c34e17014d1decd3",
"canvaskit/skwasm.wasm": "264db41426307cfc7fa44b95a7772109",
"canvaskit/chromium/canvaskit.js.symbols": "193deaca1a1424049326d4a91ad1d88d",
"canvaskit/chromium/canvaskit.js": "5e27aae346eee469027c80af0751d53d",
"canvaskit/chromium/canvaskit.wasm": "24c77e750a7fa6d474198905249ff506",
"canvaskit/canvaskit.js": "140ccb7d34d0a55065fbd422b843add6",
"canvaskit/canvaskit.wasm": "07b9f5853202304d3b0749d9306573cc",
"canvaskit/skwasm_heavy.wasm": "8034ad26ba2485dab2fd49bdd786837b"};
// The application shell files that are downloaded before a service worker can
// start.
const CORE = ["main.dart.js",
"index.html",
"flutter_bootstrap.js",
"assets/AssetManifest.bin.json",
"assets/FontManifest.json"];

// During install, the TEMP cache is populated with the application shell files.
self.addEventListener("install", (event) => {
  self.skipWaiting();
  return event.waitUntil(
    caches.open(TEMP).then((cache) => {
      return cache.addAll(
        CORE.map((value) => new Request(value, {'cache': 'reload'})));
    })
  );
});
// During activate, the cache is populated with the temp files downloaded in
// install. If this service worker is upgrading from one with a saved
// MANIFEST, then use this to retain unchanged resource files.
self.addEventListener("activate", function(event) {
  return event.waitUntil(async function() {
    try {
      var contentCache = await caches.open(CACHE_NAME);
      var tempCache = await caches.open(TEMP);
      var manifestCache = await caches.open(MANIFEST);
      var manifest = await manifestCache.match('manifest');
      // When there is no prior manifest, clear the entire cache.
      if (!manifest) {
        await caches.delete(CACHE_NAME);
        contentCache = await caches.open(CACHE_NAME);
        for (var request of await tempCache.keys()) {
          var response = await tempCache.match(request);
          await contentCache.put(request, response);
        }
        await caches.delete(TEMP);
        // Save the manifest to make future upgrades efficient.
        await manifestCache.put('manifest', new Response(JSON.stringify(RESOURCES)));
        // Claim client to enable caching on first launch
        self.clients.claim();
        return;
      }
      var oldManifest = await manifest.json();
      var origin = self.location.origin;
      for (var request of await contentCache.keys()) {
        var key = request.url.substring(origin.length + 1);
        if (key == "") {
          key = "/";
        }
        // If a resource from the old manifest is not in the new cache, or if
        // the MD5 sum has changed, delete it. Otherwise the resource is left
        // in the cache and can be reused by the new service worker.
        if (!RESOURCES[key] || RESOURCES[key] != oldManifest[key]) {
          await contentCache.delete(request);
        }
      }
      // Populate the cache with the app shell TEMP files, potentially overwriting
      // cache files preserved above.
      for (var request of await tempCache.keys()) {
        var response = await tempCache.match(request);
        await contentCache.put(request, response);
      }
      await caches.delete(TEMP);
      // Save the manifest to make future upgrades efficient.
      await manifestCache.put('manifest', new Response(JSON.stringify(RESOURCES)));
      // Claim client to enable caching on first launch
      self.clients.claim();
      return;
    } catch (err) {
      // On an unhandled exception the state of the cache cannot be guaranteed.
      console.error('Failed to upgrade service worker: ' + err);
      await caches.delete(CACHE_NAME);
      await caches.delete(TEMP);
      await caches.delete(MANIFEST);
    }
  }());
});
// The fetch handler redirects requests for RESOURCE files to the service
// worker cache.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== 'GET') {
    return;
  }
  var origin = self.location.origin;
  var key = event.request.url.substring(origin.length + 1);
  // Redirect URLs to the index.html
  if (key.indexOf('?v=') != -1) {
    key = key.split('?v=')[0];
  }
  if (event.request.url == origin || event.request.url.startsWith(origin + '/#') || key == '') {
    key = '/';
  }
  // If the URL is not the RESOURCE list then return to signal that the
  // browser should take over.
  if (!RESOURCES[key]) {
    return;
  }
  // If the URL is the index.html, perform an online-first request.
  if (key == '/') {
    return onlineFirst(event);
  }
  event.respondWith(caches.open(CACHE_NAME)
    .then((cache) =>  {
      return cache.match(event.request).then((response) => {
        // Either respond with the cached resource, or perform a fetch and
        // lazily populate the cache only if the resource was successfully fetched.
        return response || fetch(event.request).then((response) => {
          if (response && Boolean(response.ok)) {
            cache.put(event.request, response.clone());
          }
          return response;
        });
      })
    })
  );
});
self.addEventListener('message', (event) => {
  // SkipWaiting can be used to immediately activate a waiting service worker.
  // This will also require a page refresh triggered by the main worker.
  if (event.data === 'skipWaiting') {
    self.skipWaiting();
    return;
  }
  if (event.data === 'downloadOffline') {
    downloadOffline();
    return;
  }
});
// Download offline will check the RESOURCES for all files not in the cache
// and populate them.
async function downloadOffline() {
  var resources = [];
  var contentCache = await caches.open(CACHE_NAME);
  var currentContent = {};
  for (var request of await contentCache.keys()) {
    var key = request.url.substring(origin.length + 1);
    if (key == "") {
      key = "/";
    }
    currentContent[key] = true;
  }
  for (var resourceKey of Object.keys(RESOURCES)) {
    if (!currentContent[resourceKey]) {
      resources.push(resourceKey);
    }
  }
  return contentCache.addAll(resources);
}
// Attempt to download the resource online before falling back to
// the offline cache.
function onlineFirst(event) {
  return event.respondWith(
    fetch(event.request).then((response) => {
      return caches.open(CACHE_NAME).then((cache) => {
        cache.put(event.request, response.clone());
        return response;
      });
    }).catch((error) => {
      return caches.open(CACHE_NAME).then((cache) => {
        return cache.match(event.request).then((response) => {
          if (response != null) {
            return response;
          }
          throw error;
        });
      });
    })
  );
}
