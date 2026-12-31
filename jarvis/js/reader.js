// Reads public pages for the owner. A browser may not look into other sites by itself, so the address goes to Jina Reader
// (r.jina.ai), which gives back the page. Only the address is sent, never anything of the conversation.

import {inert} from "./updates.js";
import {isTrial} from "./trial.js";

const READER = isTrial ? `${location.origin}/trial/reader/` : "https://r.jina.ai/";
const LONGEST_FACTS = 38_000;

async function read(address, headers, seconds) {
  const answer = await fetch(READER + address, {headers, signal: AbortSignal.timeout(seconds * 1000), credentials: "omit", referrerPolicy: "no-referrer"});
  if (!answer.ok) throw new Error(answer.status === 429 ? "The reader is busy. Try again in a minute." : `The page answered ${answer.status}.`);
  return answer.text();
}

export async function readSite(address) {
  // {doc, html, address} with everything in it pointing to its real place, or throws
  let html = await read(address, {"x-return-format": "html"}, 40);
  if (/^\s*\{/.test(html)) html = JSON.parse(html).data?.html ?? "";
  if (!/<(?:body|div|main|section)\b/i.test(html)) throw new Error("There was no page at that address.");
  const doc = new DOMParser().parseFromString(inert(html), "text/html");
  tidy(doc, address);
  return {doc, address, title: doc.title.trim() || new URL(address).host};
}

const TAKES_SECRETS = 'input[type="password"], input[autocomplete^="cc-"], input[name*="card" i], input[name*="cvv" i], input[name*="otp" i]';

function tidy(doc, address) {
  // Without scripts, and whole: what a script would have faded in is there at once.
  doc.querySelectorAll('script, noscript, template, base, iframe, object, embed, meta[http-equiv], link[rel~="preload"], link[rel~="modulepreload"], link[rel~="prefetch"], link[rel~="manifest"], link[as="script"]').forEach(one => one.remove());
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

export async function findPhotos(words) {
  // Photos that anybody may use, also in a shop: [{address, title, by}]. Openverse first, then Wikimedia Commons.
  const ask = async address => {
    const answer = await fetch(address, {signal: AbortSignal.timeout(9000), credentials: "omit", referrerPolicy: "no-referrer"});
    if (!answer.ok) throw new Error(String(answer.status));
    return answer.json();
  };
  const base = isTrial ? `${location.origin}/trial/photos/` : "https://";
  const found = await Promise.allSettled([
    ask(`${base}api.openverse.org/v1/images/?${new URLSearchParams({q: words, license: "cc0,pdm,by", category: "photograph", page_size: 12})}`).then(({results = []}) => results.map(one =>
      ({address: one.url, title: plain(one.title), by: one.license === "by" ? `${plain(one.creator)}, CC BY ${one.license_version}` : ""}))),
    ask(`${base}commons.wikimedia.org/w/api.php?${new URLSearchParams({action: "query", generator: "search", gsrnamespace: 6, gsrlimit: 12, gsrsearch: `filetype:bitmap ${words}`, prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: 1000, format: "json", origin: "*"})}`).then(({query}) =>
      Object.values(query?.pages ?? {}).map(({title, imageinfo: [one] = []}) => ({address: one?.thumburl, title: plain(title).replace(/^File:|\.\w+$/g, ""), license: plain(one?.extmetadata?.LicenseShortName?.value), artist: plain(one?.extmetadata?.Artist?.value)}))
        .filter(({license}) => /^(?:cc0|public domain|cc by \d)/i.test(license)).map(({license, artist, ...one}) => ({...one, by: /^cc by/i.test(license) ? `${artist}, ${license}` : ""}))),
  ]);
  return found.flatMap(({value = []}) => value).filter(({address}) => address?.startsWith("https://")).slice(0, 20);
}

export async function findVideo(words) {
  // The first video YouTube shows for these words, as its address, or "" if that takes too long
  try {
    const page = await read(`https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`, {}, 7);
    const [, id] = /youtube\.com\/watch\?v=([\w-]{11})/.exec(page) ?? [];
    return id ? `https://www.youtube.com/watch?v=${id}` : "";
  } catch {
    return "";
  }
}
