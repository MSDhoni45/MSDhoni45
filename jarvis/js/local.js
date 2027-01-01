// Writes a whole website from the owner's own words, at once and on this device, without Claude: their name, their products,
// their prices and their pictures. Nothing is made up. Another look is another choice of colours, letters and arrangement.

import {COLOURS, colourIn, itemsIn, lookIn} from "./wish.js";

const safe = text => String(text ?? "").replace(/[&<>"']/g, sign => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"})[sign]);
const THEMES = {
  clean: {bg: "#ffffff", ink: "#14171c", soft: "#f2f4f7", accent: "#1f5eff", head: "'Manrope'", body: "'Inter'", font: "Inter:wght@400;600&family=Manrope:wght@600;800", round: "14px"},
  dark: {bg: "#0c0d10", ink: "#f4f4f2", soft: "#181a1f", accent: "#ff5a36", head: "'Archivo'", body: "'Inter'", font: "Archivo:wght@600;800&family=Inter:wght@400;600", round: "4px"},
  warm: {bg: "#fbf6ee", ink: "#33261c", soft: "#f0e5d4", accent: "#b4552d", head: "'Fraunces'", body: "'Karla'", font: "Fraunces:wght@500;700&family=Karla:wght@400;600", round: "22px"},
  fun: {bg: "#fffdf5", ink: "#23153c", soft: "#ffe9f1", accent: "#e0408a", head: "'Fredoka'", body: "'Nunito'", font: "Fredoka:wght@500;700&family=Nunito:wght@400;700", round: "28px"},
  rich: {bg: "#14110f", ink: "#f5eee2", soft: "#211c18", accent: "#c9a14e", head: "'Cormorant Garamond'", body: "'Jost'", font: "Cormorant+Garamond:wght@500;700&family=Jost:wght@400;500", round: "0"},
};
export const NEXT_LOOK = {clean: "warm", warm: "dark", dark: "fun", fun: "rich", rich: "clean"};
const WORDS = {
  shop: {items: "Products", act: "Shop now", line: name => `Welcome to ${name}`, order: "Order on WhatsApp"}, food: {items: "Menu", act: "See the menu", line: name => `Come hungry to ${name}`, order: "Order on WhatsApp"},
  portfolio: {items: "Selected work", act: "See the work", line: name => name, order: "Ask about this"}, service: {items: "What we do", act: "See our services", line: name => name, order: "Ask about this"},
  event: {items: "The programme", act: "See the details", line: name => name, order: "Reply on WhatsApp"},
};

const light = hex => { const [r, g, b] = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)); return .299 * r + .587 * g + .114 * b > 150; };
const price = one => one.price ? `₹${Number(one.price).toLocaleString("en-IN")}` : "";
const digits = text => String(text ?? "").replace(/\D/g, "").replace(/^0?([6-9]\d{9})$/, "91$1");

export function writeSite({name = "", kind = "service", look = "clean", colour = "", items = [], about = "", contact = "", layout = 0, extras = []}) {
  const theme = {...THEMES[look] ?? THEMES.clean};
  if (/^#[0-9a-f]{6}$/i.test(colour)) theme.accent = colour;
  const says = WORDS[kind] ?? WORDS.service;
  const title = name || "Your business";
  const number = digits(contact);
  const isNumber = number.length > 9;
  const mail = /\S+@\S+\.\S+/.exec(contact)?.[0] ?? "";
  const order = one => isNumber ? `https://wa.me/${number}?text=${encodeURIComponent(`Hello ${title}, I would like: ${one.name}${one.price ? ` (${price(one)})` : ""}`)}` : mail ? `mailto:${mail}?subject=${encodeURIComponent(one.name)}` : "#contact";
  const pictured = items.filter(({photo}) => photo);
  const lead = pictured[0];
  const hero = lead ? `<img src="${safe(lead.photo)}" alt="${safe(lead.name)}">` : `<div class="mark" aria-hidden="true">${safe(title.split(/\s+/).map(word => word[0]).join("").slice(0, 2).toUpperCase())}</div>`;
  const card = one => `
      <article>
        ${one.photo ? `<img src="${safe(one.photo)}" alt="${safe(one.name)}" loading="lazy">` : `<div class="blank" aria-hidden="true">${safe(one.name[0])}</div>`}
        <div><h3>${safe(one.name)}</h3>${one.price ? `<p class="price">${price(one)}</p>` : ""}</div>
        ${one.about ? `<p>${safe(one.about)}</p>` : ""}
        <a class="order" href="${safe(order(one))}">${says.order.replace("on WhatsApp", isNumber ? "on WhatsApp" : "now")}</a>
      </article>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safe(title)}</title>
${about ? `<meta name="description" content="${safe(about.slice(0, 160))}">\n` : ""}<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${theme.font}&display=swap">
<style>
:root { --bg: ${theme.bg}; --ink: ${theme.ink}; --soft: ${theme.soft}; --accent: ${theme.accent}; --on: ${light(theme.accent) ? "#111" : "#fff"}; --round: ${theme.round}; }
* { box-sizing: border-box; margin: 0; }
html { scroll-behavior: smooth; }
body { background: var(--bg); color: var(--ink); font: 17px/1.6 ${theme.body}, system-ui, sans-serif; }
h1, h2, h3, .logo { font-family: ${theme.head}, system-ui, sans-serif; line-height: 1.08; text-wrap: balance; overflow-wrap: anywhere; }
a { color: inherit; }
img { display: block; width: 100%; object-fit: cover; }
.top { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 24px; padding: 16px 6vw; background: var(--bg); }
.logo { font-size: 1.35rem; font-weight: 700; text-decoration: none; }
nav { display: flex; gap: 20px; }
nav a { text-decoration: none; padding: 6px 0; }
.button, .order { display: inline-block; padding: 14px 26px; border-radius: var(--round); background: var(--accent); color: var(--on); font-weight: 600; text-decoration: none; }
.hero { display: grid; gap: 32px; align-items: center; padding: 7vh 6vw; }
.hero h1 { font-size: clamp(2.6rem, 9vw, 5.6rem); }
.hero p { max-width: 34em; margin: 20px 0 28px; font-size: 1.15rem; }
.hero img, .mark { height: min(62vh, 560px); border-radius: var(--round); }
.mark { display: grid; place-items: center; background: var(--accent); color: var(--on); font: 700 clamp(6rem, 24vw, 15rem)/1 ${theme.head}, sans-serif; }
${layout % 3 === 1 ? ".hero { background: var(--accent); color: var(--on); text-align: center; justify-items: center; }\n.hero .button { background: var(--on); color: var(--accent); }\n.mark { display: none; }\n.hero img { width: min(100%, 900px); }" : layout % 3 === 2 ? "@media (min-width: 800px) { .hero { grid-template-columns: 1fr 1.2fr; } .hero > :last-child { order: -1; } }" : "@media (min-width: 800px) { .hero { grid-template-columns: 1.2fr 1fr; } }"}
section { padding: 9vh 6vw; }
h2 { font-size: clamp(2rem, 5vw, 3.2rem); margin-bottom: 32px; }
.items { background: var(--soft); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 250px), 1fr)); gap: 28px; }
article { display: flex; flex-direction: column; gap: 14px; }
article img, .blank { aspect-ratio: ${kind === "portfolio" ? "4 / 3" : "1"}; border-radius: var(--round); }
.blank { display: grid; place-items: center; background: var(--bg); color: var(--accent); font: 700 4.5rem/1 ${theme.head}, sans-serif; }
article div:not(.blank) { display: flex; justify-content: space-between; gap: 14px; align-items: baseline; }
.price { font-weight: 600; white-space: nowrap; }
.order { margin-top: auto; padding: 11px 18px; text-align: center; }
.about p { max-width: 38em; font-size: 1.25rem; white-space: pre-line; }
.contact { background: var(--accent); color: var(--on); }
.contact .button { background: var(--on); color: var(--accent); }
footer { padding: 28px 6vw; font-size: .95rem; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
</style>
</head>
<body>
<header class="top">
  <a class="logo" href="#top">${safe(title)}</a>
  <nav>${items.length ? `<a href="#items">${says.items}</a>` : ""}${about ? '<a href="#about">About</a>' : ""}<a href="#contact">Contact</a></nav>
</header>
<main id="top">
  <section class="hero">
    <div>
      <h1>${safe(says.line(title))}</h1>
      ${about ? `<p>${safe(about.split(/(?<=[.!?])\s/)[0])}</p>` : "<p></p>"}
      <a class="button" href="${items.length ? "#items" : "#contact"}">${items.length ? says.act : "Get in touch"}</a>
    </div>
    ${hero}
  </section>
${items.length ? `  <section class="items" id="items">
    <h2>${says.items}</h2>
    <div class="grid">${items.map(card).join("")}
    </div>
  </section>
` : ""}${about ? `  <section class="about" id="about">
    <h2>About ${safe(title)}</h2>
    <p>${safe(about)}</p>
  </section>
` : ""}${extras.map(({title: head, text}) => `  <section class="about">
    <h2>${safe(head)}</h2>
    <p>${safe(text)}</p>
  </section>
`).join("")}  <section class="contact" id="contact">
    <h2>${kind === "event" ? "Will you come?" : "Talk to us"}</h2>
    ${isNumber ? `<a class="button" href="https://wa.me/${number}">WhatsApp +${number}</a>` : mail ? `<a class="button" href="mailto:${safe(mail)}">${safe(mail)}</a>` : `<p>${safe(contact)}</p>`}
  </section>
</main>
<footer>${safe(title)}${items.some(({credit}) => credit) ? `<br><small>Photos: ${[...new Set(items.map(({credit}) => credit).filter(Boolean))].map(safe).join("; ")}</small>` : ""}</footer>
</body>
</html>`;
}

export function changed(brief, words) {
  // A change said in plain words: {brief, says}, or null if it isn't one of these
  const said = words.replace(/^\W*(?:(?:hey|hi|ok|okay)\W+)?jarvis\b\W*/i, "").replace(/[.!?]+$/, "").replace(/^(?:please|can you|could you|now)\s+/i, "").trim();
  const to = (more, says) => ({brief: {...brief, ...more}, says});
  if (/\b(?:another|different|new|other|change the)\s+(?:look|design|style|version|option|layout|one)\b|^(?:show me )?(?:an)?other options?$|^next$/i.test(said)) return to({look: NEXT_LOOK[brief.look] ?? "warm", layout: (brief.layout ?? 0) + 1, colour: ""}, "Here is another look.");
  let [, given] = /^(?:add|include|put in)\s+(?:(?:an?|the|new|one|more|another|these)\s+)*(?:products?|items?|dish(?:es)?|services?|projects?)?\s*(?:called|named|:)?\s*(.{2,400})$/i.exec(said) ?? [];
  if (given && !/\b(?:section|page|picture|photo|image|video|button|animation|form|map)\b/i.test(given)) {
    const items = itemsIn(given);
    if (items.length) return to({items: [...brief.items, ...items]}, `Added ${items.map(({name}) => name).join(" and ")}.`);
  }
  [, given] = /^(?:remove|delete|take out|take away)\s+(?:the\s+)?(?:product\s+|item\s+)?(.{2,60})$/i.exec(said) ?? [];
  if (given) {
    const left = brief.items.filter(({name}) => !name.toLowerCase().includes(given.toLowerCase()) && !given.toLowerCase().includes(name.toLowerCase()));
    if (left.length < brief.items.length) return to({items: left}, `${given} is gone.`);
    if (/about/i.test(given)) return to({about: ""}, "The text about you is gone.");
  }
  const [, which, cost] = /^(?:change|set|make)\s+(?:the\s+)?(?:price of\s+)?(.{2,60}?)(?:\s+price)?\s+(?:to|for|at)?\s*(?:₹|rs\.?)?\s*(\d[\d,]*)\s*(?:rs|rupees|₹)?$/i.exec(said) ?? [];
  if (cost) {
    const one = brief.items.find(({name}) => name.toLowerCase().includes(which.toLowerCase()));
    if (one) return to({items: brief.items.map(item => item === one ? {...one, price: cost.replace(/,/g, "")} : item)}, `${one.name} costs ${cost} now.`);
  }
  [, given] = /^(?:call it|name it|(?:change|set) the (?:name|title)(?: of (?:it|the website))? to|rename it(?: to)?|the name is)\s+(.{2,50})$/i.exec(said) ?? [];
  if (given) return to({name: given[0].toUpperCase() + given.slice(1)}, `It is called ${given} now.`);
  [, given] = /^(?:my |the |our |set (?:the |my )?)?(?:whatsapp |phone |mobile |contact )?(?:number|email|mail)(?: is| to)?\s+(.{5,60})$/i.exec(said) ?? [];
  if (given) return to({contact: given}, "Your contact is in.");
  [, given] = /^(?:(?:write|say|add) )?(?:about(?: us| me)?|the text)(?: is| says)?\s*:?\s+(.{10,600})$/i.exec(said) ?? [];
  if (given) return to({about: given[0].toUpperCase() + given.slice(1)}, "The text is in.");
  if (said.length < 70 && /\b(?:make|change|turn|colou?r|use|want|it|theme|background|darker|lighter)\b/i.test(said)) {
    if (/\bdarker\b/i.test(said)) return to({look: "dark"}, "Darker now.");
    if (/\blighter\b/i.test(said)) return to({look: "clean"}, "Lighter now.");
    const [colour, look] = [colourIn(said), lookIn(said)];
    if (look && !/button|accent/i.test(said) && (!colour || /black|gold/i.test(said))) return to({look, colour: ""}, "How is that?");
    if (colour) return to({colour}, `${Object.keys(COLOURS).find(one => COLOURS[one] === colour)[0].toUpperCase()}${Object.keys(COLOURS).find(one => COLOURS[one] === colour).slice(1)} it is.`);
  }
  return null;
}
