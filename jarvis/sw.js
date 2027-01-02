// Keeps the whole app on the device, so that it opens without a connection. Only the files of the app go through here;
// Claude and ElevenLabs are called by the page itself and are never kept.
//
// The version comes from the files: tests/app_files.py writes it here, together with their names. A change to any of them
// therefore changes this file, which is what a browser looks at to find out that there is something new.

const VERSION = "2.10.1-51fbb68a";
const FILES = [
  "./",
  "app.css",
  "fonts/rajdhani-bold.woff2",
  "fonts/rajdhani-medium.woff2",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "js/actions.js",
  "js/alarm.js",
  "js/aside.js",
  "js/bar.js",
  "js/brain.js",
  "js/brief.js",
  "js/builder.js",
  "js/calendar.js",
  "js/check.js",
  "js/claude.js",
  "js/contacts.js",
  "js/core.js",
  "js/device.js",
  "js/dom.js",
  "js/ear.js",
  "js/eleven.js",
  "js/engine.js",
  "js/everyday.js",
  "js/going.js",
  "js/hearing.js",
  "js/history.js",
  "js/jsqr.js",
  "js/language.js",
  "js/lines.js",
  "js/listener.js",
  "js/local.js",
  "js/looks.js",
  "js/main.js",
  "js/markdown.js",
  "js/memory.js",
  "js/mic.js",
  "js/numbers.js",
  "js/old.js",
  "js/open.js",
  "js/panel.js",
  "js/pay.js",
  "js/phone.js",
  "js/photo.js",
  "js/press.js",
  "js/prices.js",
  "js/problems.js",
  "js/prompts.js",
  "js/reader.js",
  "js/record.js",
  "js/reminders.js",
  "js/secrets.js",
  "js/sites.js",
  "js/sound.js",
  "js/sources.js",
  "js/speech.js",
  "js/spotter.js",
  "js/store.js",
  "js/studio.js",
  "js/titles.js",
  "js/tools.js",
  "js/trial.js",
  "js/updates.js",
  "js/view.js",
  "js/voice.js",
  "js/voices.js",
  "js/wake.js",
  "js/wish.js",
  "manifest.webmanifest",
  "stage.html",
];

// Two copies in different folders of the same site mustn't throw each other's files away.
const MINE = `jarvis ${new URL(self.registration.scope).pathname} `;
const STORE = MINE + VERSION;
// "Hey Jarvis" needs some large files that never change. They are kept when they are first used, and stay with every new
// version. Another name for the store when one of them changes.
const LARGE = new URL("wake/", self.registration.scope).href;
const LARGE_STORE = `jarvis-wake 2 ${new URL(self.registration.scope).pathname}`;

self.addEventListener("install", event => {
  event.waitUntil(caches.open(STORE).then(store => Promise.all(FILES.map(file => keep(store, file)))));
});

async function keep(store, file) {
  const answer = await fetch(new Request(file, {cache: "reload"}));
  if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
  // Some web spaces lead from one name of a file to another. A browser doesn't take such an answer for a page.
  await store.put(file, answer.redirected ? new Response(answer.body, {headers: answer.headers}) : answer);
}

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith(MINE) && name !== STORE) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  if (event.data === "take over") self.skipWaiting();
  if (event.data === "which version") event.ports[0]?.postMessage(VERSION);
});

self.addEventListener("fetch", event => {
  const {request} = event;
  const address = new URL(request.url);
  if (request.method !== "GET" || !address.href.startsWith(self.registration.scope)) return;
  if (address.href.startsWith(LARGE)) return event.respondWith(large(request));
  event.respondWith((async () => {
    const store = await caches.open(STORE);
    const kept = await store.match(request, {ignoreSearch: true});
    return kept ?? fetch(request);
  })());
});

async function large(request) {
  const store = await caches.open(LARGE_STORE);
  const kept = await store.match(request);
  if (kept) return kept;
  const answer = await fetch(request);
  if (answer.ok) store.put(request, answer.clone()).catch(() => {});
  return answer;
}
