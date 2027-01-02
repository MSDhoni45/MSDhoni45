// Before a website is built, Jarvis asks what it should be: one question at a time, each with choices to touch or to say. Whoever
// is in a hurry says "just build it" at any moment, and what is missing is chosen for them.

import {make, makeButton} from "./dom.js";
import {pagePhoto} from "./photo.js";
import {addressIn, brandIn, colourIn, itemsIn, KINDS, kindIn, lookIn, LOOKS} from "./wish.js";

const GO = /\b(?:just (?:build|make|do|start)|build it|make it now|start (?:building|now)|go ahead|that'?s (?:all|it)|surprise me|you (?:decide|choose)|shuru karo|bana do)\b/i;
const SKIP = /^\W*(?:skip|no|none|nothing|nahi|next|leave it|not now|later|don'?t know)\b[\s\w]{0,14}\W*$/i;
const STOP = /^\W*(?:cancel|stop|close|never ?mind|forget it|rehne do|band karo)\W*$/i;
const ITEMS = {shop: "What do you sell? Say the products with their prices.", food: "What is on the menu? Say the dishes with their prices.", portfolio: "Which works shall I show?", service: "Which services do you offer?", event: "What happens there? Say the points of the programme."};
const EXAMPLE = {shop: "Silver ring 799, gold chain 2500", food: "Masala dosa 120, filter coffee 40", portfolio: "Wedding film, brand photos", service: "Video production, branding", event: "Dinner at 8, music at 10"};

export class Brief {
  #calls;
  #box = null;
  #wish = null;
  #step = "";
  #asked = new Set();

  constructor(calls) {
    // calls: say(question), onDone(wish), onChange()
    this.#calls = calls;
  }

  get isOpen() {
    return Boolean(this.#box);
  }

  start(wish) {
    this.close();
    this.#wish = {contact: "", about: "", ...wish};
    // The owner's own site
    if (wish.isCopy && /^https:\/\/(?:www\.)?influnexus\.com/.test(wish.address)) this.#wish.isExact = true;
    this.#asked.clear();
    this.#box = make("dialog", "going brief");
    this.#box.addEventListener("cancel", event => { event.preventDefault(); this.close(); });
    document.body.append(this.#box);
    // Not a modal one, so that the rings can still be touched to speak
    this.#box.show();
    this.#next();
  }

  close() {
    this.#box?.remove();
    this.#box = null;
    this.#calls.onChange();
  }

  hear(words) {
    // The owner has said or typed something while a question is open.
    const said = words.replace(/^\W*(?:(?:hey|hi|hello|ok|okay)\W+)?jarvis\b\W*/i, "").trim();
    if (!said) return;
    if (STOP.test(said)) return this.close();
    if (GO.test(said)) return this.#finish();
    const wish = this.#wish;
    const plain = said.replace(/[.!?]+$/, "");
    if (SKIP.test(said) && this.#step !== "right") return this.#next();
    if (this.#step === "address") {
      const brand = brandIn(`copy of ${plain.replace(/^(?:it'?s|copy|the|of)\s+/i, "")}`);
      wish.address = addressIn(said) || (brand ? `https://www.${brand}.com` : "");
      if (!wish.address) return this.#calls.say("I need the whole address, such as example dot com. What is it?");
    } else if (this.#step === "right") {
      if (/\b(?:mine|my|own|yes|haan|allowed|exact|first)\b/i.test(said)) wish.isExact = true;
      else if (/\b(?:style|look|inspired|no|other|second)\b/i.test(said)) this.#onlyItsLook();
      else return this.#calls.say("Is that website yours, or shall I only take its style?");
    } else if (this.#step === "kind") {
      wish.kind = kindIn(said) || "service";
      wish.kindSaid = plain;
    } else if (this.#step === "name") wish.name = plain.replace(/^(?:it'?s|its|it is|call it|the name is|my (?:shop|business|company|name) is(?: called)?|naam(?: hai)?)\s+/i, "").replace(/\s+hai$/i, "").replace(/^\w/, one => one.toUpperCase());
    else if (this.#step === "items") this.#addItems(said);
    else if (this.#step === "look") {
      wish.look = lookIn(said) || wish.look || "clean";
      wish.colour = colourIn(said) || wish.colour;
      wish.lookSaid = plain;
    } else if (this.#step === "contact") wish.contact = plain;
    this.#next();
  }

  #onlyItsLook() {
    Object.assign(this.#wish, {isCopy: false, isLike: true, isExact: false});
  }

  #addItems(words) {
    const all = this.#wish.items;
    // "Dinner at 8" has a time, and no price.
    if (this.#wish.kind === "event") return void all.push(...words.split(/\s*(?:[,;\n]|\band\b)\s*/i).filter(part => part.length > 1).map(part => ({name: part[0].toUpperCase() + part.slice(1).replace(/[.\s]+$/, ""), price: ""})));
    for (const item of itemsIn(words)) {
      const there = all.find(({name}) => name.toLowerCase() === item.name.toLowerCase());
      if (there) there.price = item.price || there.price;
      else all.push(item);
    }
  }

  #next() {
    const wish = this.#wish;
    const missing = wish.isCopy ? [["address", !wish.address], ["right", wish.isExact === undefined]]
      : [["kind", !wish.kind], ["name", !wish.name], ["items", !wish.items.length], ["look", !wish.look && !wish.isLike], ["contact", !wish.contact]];
    const [step] = missing.find(([name, is]) => is && !this.#asked.has(name)) ?? [];
    if (!step) return this.#finish();
    this.#asked.add(step);
    this.#step = step;
    this.#draw(step, missing.filter(([name, is]) => is && !this.#asked.has(name)).length);
  }

  #draw(step, left) {
    const wish = this.#wish;
    const parts = [];
    const answer = words => () => this.hear(words);
    const chips = (all, icons = false) => {
      const row = make("div", icons ? "chips looks-row" : "chips");
      for (const [key, [label]] of Object.entries(all)) {
        const button = makeButton("", label, () => { wish[step] = key; this.#next(); });
        if (icons) button.dataset.site = key;
        row.append(button);
      }
      return row;
    };
    const field = (label, example, type = "text") => {
      const line = make("form", "answer");
      const box = make("input");
      Object.assign(box, {type, placeholder: example, autocomplete: "off", enterKeyHint: "next"});
      box.setAttribute("aria-label", label);
      const send = makeButton("main", "OK", () => {});
      send.type = "submit";
      line.addEventListener("submit", event => { event.preventDefault(); if (box.value.trim()) this.hear(box.value); else this.#next(); });
      line.append(box, send);
      return line;
    };
    let question = "";
    if (step === "address") {
      question = "Which website shall I copy?";
      parts.push(field(question, "example.com", "text"));
    } else if (step === "right") {
      question = `Is ${new URL(wish.address).host.replace(/^www\./, "")} yours, or shall I only take its style?`;
      parts.push(makeButton("main large", "It's mine: copy it exactly", answer("mine")), makeButton("large", "Only its style, with my own name and products", answer("only the style")));
    } else if (step === "kind") {
      question = "What kind of website shall it be?";
      parts.push(chips(KINDS), field(question, "Or say it in your own words"));
    } else if (step === "name") {
      question = "What is the name on it?";
      parts.push(field(question, "Such as Sharma Jewellers"));
    } else if (step === "items") {
      question = ITEMS[wish.kind] ?? ITEMS.service;
      parts.push(...this.#items(wish), field(question, EXAMPLE[wish.kind] ?? EXAMPLE.service));
    } else if (step === "look") {
      question = "Which look do you like?";
      parts.push(chips(LOOKS, true), field(question, "Or a colour, such as green"));
    } else {
      question = "Which WhatsApp number or email shall customers use?";
      parts.push(field(question, "98765 43210"));
    }
    const foot = make("div", "row");
    foot.append(makeButton("", "Skip", () => this.#next()), makeButton("", "Just build it", () => this.#finish()), makeButton("", "Cancel", () => this.close()));
    this.#box.replaceChildren(make("h2", "", question), ...parts, ...(left ? [make("p", "small", left === 1 ? "One more question after this" : `${left} more questions after this`)] : []), foot);
    this.#calls.say(question);
    this.#calls.onChange();
  }

  #items(wish) {
    // The photos of the products. The name of each comes from the owner, or else from the file.
    const input = make("input");
    Object.assign(input, {type: "file", accept: "image/*", multiple: true, hidden: true});
    const list = make("ul", "picked");
    const draw = () => list.replaceChildren(...wish.items.filter(({photo}) => photo).map(item => {
      const line = make("li");
      const picture = make("img");
      picture.src = item.photo;
      picture.alt = "";
      const name = make("input");
      Object.assign(name, {value: item.price ? `${item.name} ${item.price}` : item.name, placeholder: "Name and price"});
      name.setAttribute("aria-label", "Name and price of this product");
      name.addEventListener("input", () => { const [read] = itemsIn(name.value); if (read) Object.assign(item, read); });
      line.append(picture, name);
      return line;
    }));
    input.addEventListener("change", async () => {
      for (const file of [...input.files].slice(0, 12)) {
        try {
          const photo = await pagePhoto(file);
          const [read] = itemsIn(file.name.replace(/\.\w+$/, "").replace(/[_-]+/g, " "));
          const isNamed = read && !/^(?:img|image|photo|dsc|pxl|screenshot|whatsapp)\b/i.test(read.name) && !/\d{4,}/.test(file.name);
          wish.items.push({name: isNamed ? read.name : `Product ${wish.items.length + 1}`, price: isNamed ? read.price : "", photo});
        } catch {
          // Not a picture this browser can open
        }
      }
      draw();
    });
    const add = makeButton("large", "Add product photos", () => input.click());
    draw();
    return [add, input, list];
  }

  #finish() {
    const wish = this.#wish;
    // An address alone doesn't say that the site is the owner's.
    if (wish.isCopy && wish.address && wish.isExact === undefined) this.#onlyItsLook();
    this.close();
    this.#calls.onDone({...wish, kind: wish.kind || "service", look: wish.look || "clean"});
  }
}
