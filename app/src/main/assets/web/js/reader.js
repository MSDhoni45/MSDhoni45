// Reads public pages for the owner. A browser may not look into other sites by itself, so the address goes to Jina Reader
// (r.jina.ai), which gives back the page. Only the address is sent, never anything of the conversation.

import {fetchedByPhone, lookAt, phone} from "./phone.js";
import {inert} from "./updates.js";
import {isTrial} from "./trial.js";

const READER = isTrial ? `${location.origin}/trial/reader/` : "https://r.jina.ai/";
const LONGEST_FACTS = 38_000;

async function read(address, headers, seconds, tries = 2) {
  const answer = await fetch(READER + address, {headers, signal: AbortSignal.timeout(seconds * 1000), credentials: "omit", referrerPolicy: "no-referrer"});
  if (answer.ok) return answer.text();
  // It takes only so many pages a minute.
  if (tries > 1 && [429, 502, 503].includes(answer.status)) {
    await new Promise(resolve => { setTimeout(resolve, 3000); });
    return read(address, headers, seconds, tries - 1);
  }
  throw new Error(answer.status === 429 ? "The reader is busy. Try again in a minute." : `The page answered ${answer.status}.`);
}

// What a page that builds itself by script looks like in the end
const WHOLE = "document.documentElement.outerHTML";

export async function readSite(address) {
  // {doc, html, address} with everything in it pointing to its real place, or throws. In the app the phone opens the page itself, so
  // that nobody else is needed; on the web, and for what that doesn't get, there is the reader.
  const ways = [
    ...(phone?.source ? [() => fetchedByPhone(address)] : []),
    () => read(address, {"x-return-format": "html"}, 40),
    ...(phone?.look ? [async () => { const {facts = ""} = await lookAt({address, script: WHOLE}) ?? {}; return facts.slice(Math.max(0, facts.search(/<html/i))); }] : []),
  ];
  let trouble = new Error("There was no page at that address.");
  for (const way of ways) {
    try {
      let html = await way();
      if (/^\s*\{/.test(html)) html = JSON.parse(html).data?.html ?? "";
      if (!/<(?:body|div|main|section)\b/i.test(html)) continue;
      const doc = new DOMParser().parseFromString(inert(html), "text/html");
      tidy(doc, address);
      // Large shops such as Zara turn readers away with an empty page.
      if (doc.body.textContent.trim().length < 120 && doc.images.length < 2) {
        trouble = new Error(`${new URL(address).host.replace(/^www\./, "")} doesn't let anybody read it.`);
        continue;
      }
      return {doc, address, title: doc.title.trim() || new URL(address).host};
    } catch (error) {
      trouble = error;
    }
  }
  throw trouble;
}

const TAKES_SECRETS = 'input[type="password"], input[autocomplete^="cc-"], input[name*="card" i], input[name*="cvv" i], input[name*="otp" i]';

function tidy(doc, address) {
  // Without scripts, and whole: what a script would have faded in is there at once.
  // A film from YouTube runs in a frame of its own. Its picture stands there instead, and leads to it.
  doc.querySelectorAll("iframe").forEach(frame => {
    const [, id] = /(?:youtube(?:-nocookie)?\.com\/embed\/|youtu\.be\/)([\w-]{11})/.exec(frame.getAttribute("src") ?? frame.getAttribute("data-src") ?? "") ?? [];
    if (!id) return;
    const link = doc.createElement("a");
    const picture = doc.createElement("img");
    link.href = `https://www.youtube.com/watch?v=${id}`;
    Object.assign(picture, {src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, alt: frame.title || "Play the video"});
    picture.setAttribute("style", "width:100%;height:100%;object-fit:cover");
    link.append(picture);
    frame.replaceWith(link);
  });
  doc.querySelectorAll('script, noscript, template, base, iframe, object, embed, meta[http-equiv], link[rel~="preload"], link[rel~="modulepreload"], link[rel~="prefetch"], link[rel~="manifest"], link[as="script"]').forEach(one => one.remove());
  // The curtain over a page that is still loading, as far as it shows in its own style. settle() finds the others.
  doc.querySelectorAll('[style*="fixed"]').forEach(one => {
    const css = one.getAttribute("style").replace(/\s/g, "");
    if (/position:fixed/.test(css) && /inset:0|top:0.*(?:height:100|bottom:0)/.test(css) && /z-index:\d{3,}/.test(css) && one.textContent.trim().length < 200 && !one.querySelector("nav, h1, a[href]")) one.remove();
  });
  doc.querySelectorAll(TAKES_SECRETS).forEach(field => (field.closest("form") ?? field).remove());
  const whole = given => { try { return new URL(given, address).href; } catch { return given; } };
  const inStyle = css => css.replace(/url\(\s*(['"]?)(?!data:|#)([^'")]+)\1\s*\)/gi, (_, mark, to) => `url(${mark}${whole(to)}${mark})`);
  const here = address.split("#")[0];
  for (const one of doc.querySelectorAll("*")) {
    for (const {name, value} of [...one.attributes]) {
      if (/^on/i.test(name) || /^\s*javascript:/i.test(value)) one.removeAttribute(name);
      else if (["src", "href", "poster", "action"].includes(name) && !/^(?:#|data:|mailto:|tel:)/i.test(value)) one.setAttribute(name, whole(value));
      else if (name === "srcset" || name === "imagesrcset") one.setAttribute(name, value.split(/,\s+/).map(part => { const [to, ...size] = part.trim().split(/\s+/); return [whole(to), ...size].join(" "); }).join(", "));
    }
    const late = one.getAttribute("data-src") ?? one.getAttribute("data-lazy-src");
    if (late && one.tagName === "IMG" && !/^https/.test(one.getAttribute("src") ?? "")) one.setAttribute("src", whole(late));
    if (one.tagName === "A" && one.href.startsWith(`${here}#`)) one.setAttribute("href", one.href.slice(here.length));
    if (one.hasAttribute("style")) {
      let css = inStyle(one.getAttribute("style"));
      if (/opacity:\s*0(?:\.0+)?\s*(?:;|$)/.test(css)) css = css.replace(/(?:opacity|transform|filter|visibility|clip-path):[^;]*;?/g, "");
      one.setAttribute("style", css);
    }
    if (one.tagName === "VIDEO") for (const name of ["muted", "loop", "autoplay", "playsinline"]) one.setAttribute(name, "");
    if (one.tagName === "STYLE") one.textContent = inStyle(one.textContent);
  }
}

const MOST_PAGES = 8;

// An address without what comes behind the page itself
export const bare = address => address.split(/[?#]/)[0].replace(/\/$/, "");

export function linksOf({doc, address}) {
  // The other pages of the same site that this one leads to
  const {host} = new URL(address);
  const all = [...doc.querySelectorAll("a[href]")].map(link => link.getAttribute("href")).filter(to => {
    try {
      const {protocol, host: there, pathname} = new URL(to);
      return protocol === "https:" && there.replace(/^www\./, "") === host.replace(/^www\./, "") && !/\.(?!html?$)\w{2,5}$/i.test(pathname) && !/\b(?:log-?in|sign-?in|sign-?up|cart|checkout|account|admin)\b/i.test(pathname);
    } catch {
      return false;
    }
  });
  return [...new Set(all.map(bare))].filter(to => to !== bare(address)).slice(0, MOST_PAGES);
}

export function asFile({doc, address}) {
  // The copy itself. The remark says where it came from.
  if (!doc.querySelector('meta[name="viewport"]')) {
    const meta = doc.createElement("meta");
    Object.assign(meta, {name: "viewport", content: "width=device-width, initial-scale=1"});
    doc.head.prepend(meta);
  }
  return `<!DOCTYPE html>\n<!-- Copied from ${address.replace(/-->/g, "")} -->\n${doc.documentElement.outerHTML}`;
}

export function coloursOf(doc) {
  // The colours that are used most, the strongest first
  const css = [...doc.querySelectorAll("style")].map(one => one.textContent).join(" ") + [...doc.querySelectorAll("[style]")].map(one => one.getAttribute("style")).join(" ");
  const count = new Map();
  for (const [hex] of css.matchAll(/#[0-9a-f]{6}\b/gi)) count.set(hex.toLowerCase(), (count.get(hex.toLowerCase()) ?? 0) + 1);
  const theme = doc.querySelector('meta[name="theme-color"]')?.content;
  const all = [...count].sort((one, other) => other[1] - one[1]).map(([hex]) => hex);
  return {theme: /^#[0-9a-f]{6}$/i.test(theme ?? "") ? theme : "", all: all.slice(0, 14)};
}

export function factsOf({doc, address, title}) {
  // For Claude: the structure with its classes, texts and pictures, without what only fills it
  const copy = doc.body.cloneNode(true);
  copy.querySelectorAll("svg").forEach(one => one.replaceChildren());
  copy.querySelectorAll("style").forEach(one => one.remove());
  for (const one of copy.querySelectorAll("*")) {
    for (const {name, value} of [...one.attributes]) {
      if (!["class", "src", "href", "alt", "style", "poster", "id", "type", "placeholder"].includes(name) || value.startsWith("data:")) one.removeAttribute(name);
      else if (value.length > 260) one.setAttribute(name, value.slice(0, 260));
    }
  }
  const {theme, all} = coloursOf(doc);
  const pictures = [...new Set([...doc.querySelectorAll("img[src], video[poster]")].map(one => one.getAttribute("src") ?? one.getAttribute("poster")))].filter(one => one.startsWith("https:")).slice(0, 40);
  const fonts = [...doc.querySelectorAll('link[href*="font"]')].map(one => one.href).slice(0, 4);
  return [`Address: ${address}`, `Title: ${title}`, `Colours, the most used first: ${[theme, ...all].filter(Boolean).join(" ") || "in its style sheets"}`,
    ...(fonts.length ? [`Fonts: ${fonts.join(" ")}`] : []), `Pictures:\n${pictures.join("\n") || "none"}`, `Page:\n${copy.innerHTML.replace(/\s+/g, " ").slice(0, LONGEST_FACTS)}`].join("\n");
}

const plain = html => new DOMParser().parseFromString(inert(String(html ?? "")), "text/html").body.textContent.trim().slice(0, 120);

// A page for a shop wants things. People on a photo haven't agreed to sell anything.
const SHOWS_PEOPLE = /\b(?:people|person|m[ae]n|wom[ae]n|girls?|boys?|child(?:ren)?|portrait|models?|face|actress|actor|group|crowd|danc\w*|flamenco|singer|concert|wedding|bride|festival|runway|lady|ladies|celebrity|personality rights)\b/i;

export async function findPhotos(words) {
  // Photos that anybody may use, also in a shop: [{address, title, by}]. Openverse first, then Wikimedia Commons.
  const ask = async address => {
    const answer = await fetch(address, {signal: AbortSignal.timeout(9000), credentials: "omit", referrerPolicy: "no-referrer"});
    if (!answer.ok) throw new Error(String(answer.status));
    return answer.json();
  };
  const base = isTrial ? `${location.origin}/trial/photos/` : "https://";
  const found = await Promise.allSettled([
    ask(`${base}api.openverse.org/v1/images/?${new URLSearchParams({q: words, license: "cc0,pdm,by", category: "photograph", page_size: 20})}`).then(({results = []}) => results.filter(({title, tags}) => !SHOWS_PEOPLE.test([title, ...(tags ?? []).map(({name}) => name)].join(" "))).map(one =>
      ({address: one.url, title: plain(one.title), by: one.license === "by" ? `${plain(one.creator)}, CC BY ${one.license_version}` : ""}))),
    ask(`${base}commons.wikimedia.org/w/api.php?${new URLSearchParams({action: "query", generator: "search", gsrnamespace: 6, gsrlimit: 12, gsrsearch: `filetype:bitmap ${words}`, prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: 1000, format: "json", origin: "*"})}`).then(({query}) =>
      Object.values(query?.pages ?? {}).map(({title, imageinfo: [one] = []}) => ({address: one?.thumburl, title: plain(title).replace(/^File:|\.\w+$/g, ""), license: plain(one?.extmetadata?.LicenseShortName?.value), artist: plain(one?.extmetadata?.Artist?.value), about: String(one?.extmetadata?.Categories?.value ?? "")}))
        .filter(({title, about}) => !SHOWS_PEOPLE.test(`${title} ${about}`)).filter(({license}) => /^(?:cc0|public domain|cc by \d)/i.test(license)).map(({license, artist, about, ...one}) => ({...one, by: /^cc by/i.test(license) ? `${artist}, ${license}` : ""}))),
  ]);
  // One from each in turn, and no more than two of the same person, who mostly shows the same thing again and again
  const [some, others] = found.map(({value = []}) => value);
  const all = Array.from({length: 12}, (_, n) => [some[n], others[n]]).flat().filter(one => one?.address?.startsWith("https://"));
  const count = {};
  return all.filter(({by}) => !by || (count[by] = (count[by] ?? 0) + 1) < 3).slice(0, 16);
}

export async function findVideo(words) {
  // The first video YouTube shows for these words, as its address, or "" if that takes too long. The page is large, so reading
  // stops at the first one.
  const near = /"videoRenderer":\{"videoId":"([\w-]{11})"/.exec(await fetchedByPhone(`https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`, '"videoRenderer":{"videoId":"'));
  if (near) return `https://www.youtube.com/watch?v=${near[1]}`;
  const stopper = new AbortController();
  const late = setTimeout(() => stopper.abort(), 9000);
  try {
    const answer = await fetch(`${READER}https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`,
      {headers: {"x-engine": "direct", "x-return-format": "html"}, signal: stopper.signal, credentials: "omit", referrerPolicy: "no-referrer"});
    if (!answer.ok) return "";
    const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    while (true) {
      const {done, value = ""} = await reader.read();
      text += value;
      const [, id] = /"videoRenderer":\{"videoId":"([\w-]{11})"/.exec(text) ?? (done ? /watch\?v=([\w-]{11})/.exec(text) : null) ?? [];
      if (id) return `https://www.youtube.com/watch?v=${id}`;
      if (done) return "";
      // Only what could still be the beginning of it
      if (text.length > 400_000) text = text.slice(-200_000);
    }
  } catch {
    return "";
  } finally {
    clearTimeout(late);
    stopper.abort();
  }
}

export function settle(doc) {
  // A copied page runs no scripts. So what only a script would take away, such as a curtain that says "Loading", goes, and what only
  // a script would bring in is there. This needs the page as it is shown, with its style sheets.
  const view = doc.defaultView;
  const [wide, high] = [view.innerWidth, view.innerHeight];
  for (const one of [...doc.body.querySelectorAll("*")]) {
    if (!one.isConnected) continue;
    const look = view.getComputedStyle(one);
    if (look.position !== "fixed") continue;
    const {width, height} = one.getBoundingClientRect();
    const said = one.textContent.trim();
    const isCurtain = width >= wide * .9 && height >= high * .9 && (said.length < 200 || one.tagName === "CANVAS") && !one.querySelector("nav, h1, a[href]");
    const isCursor = look.pointerEvents === "none" && width < 90 && height < 90 && !said;
    const isCookies = /cookie|consent/i.test(said) && said.length < 1500 && one.querySelector("button, a");
    if (isCurtain || isCursor || isCookies) one.remove();
  }
  for (const one of [doc.documentElement, doc.body]) if (/hidden|clip/.test(view.getComputedStyle(one).overflowY)) one.style.setProperty("overflow-y", "auto", "important");
  for (const one of doc.body.querySelectorAll("*")) {
    const look = view.getComputedStyle(one);
    // The other slides of a show lie on top of each other, and stay hidden.
    if (["absolute", "fixed"].includes(look.position) || !(Number(look.opacity) < .1 || (look.visibility === "hidden" && view.getComputedStyle(one.parentElement).visibility !== "hidden"))) continue;
    if (!one.textContent.trim() && !one.matches("img, video, picture, svg") && !one.querySelector("img, video, svg")) continue;
    for (const [name, value] of [["animation", "none"], ["transition", "none"], ["opacity", "1"], ["visibility", "visible"], ["transform", "none"], ["filter", "none"], ["clip-path", "none"]]) one.style.setProperty(name, value, "important");
  }
}

// "Play me a song" names none, so it gets one that many hear now.
export const songFor = words => /^(?:me\s+)?(?:(?:a|an|any|some|one|the|good|nice|new|latest|popular|trending|hindi|bollywood|my|favou?rite)\s+)*(?:songs?|music|gaana|gana)(?:\s+(?:please|now|which is trending|from (?:my )?history))*$/i.test(words.trim())
  ? `latest trending ${/\b(punjabi|english|tamil|telugu|korean)\b/i.exec(words)?.[1] ?? "hindi"} song official video` : words;
