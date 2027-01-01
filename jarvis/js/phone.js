// The Android app shows this same page and gives it a bridge to the phone, "JarvisPhone". In a browser there is none, and
// phone is null. What a page in an Android app lacks, the browser's recognition and voices, is made here from the phone's.

export const phone = window.JarvisPhone ?? null;

// The app for the Mac has the same bridge, and does what a Mac can.
export const isMacApp = phone?.kind?.() === "mac";

// What else the recogniser has thought of for the last words
export let otherHearings = [];

const listeners = new Map();
export const onPhone = (what, act) => { listeners.set(what, [...listeners.get(what) ?? [], act]); };

let next = 1;
const LONGEST_LOOK = 60_000;

if (phone) {
  window.fromPhone = (what, value) => { for (const act of listeners.get(what) ?? []) act(value); };

  // Listening

  const ears = new Map();
  onPhone("ear", line => {
    const {id, kind, text} = JSON.parse(line);
    ears.get(id)?.take(kind, text);
  });

  class Recognition {
    lang = "en-IN";
    #id = "";

    start() {
      this.#id = `e${next++}`;
      ears.set(this.#id, this);
      otherHearings = [];
      phone.listen(this.#id, this.lang);
    }

    stop() {
      phone.stopListening();
    }

    abort() {
      if (!ears.has(this.#id)) return;
      phone.abortListening();
      this.#end();
    }

    take(kind, text) {
      if (kind === "others") otherHearings = JSON.parse(text);
      else if (kind === "open") this.onaudiostart?.();
      else if (kind === "speech") this.onspeechstart?.();
      else if (kind === "error") this.onerror?.({error: text});
      else if (kind === "end") this.#end();
      else this.onresult?.({resultIndex: 0, results: [Object.assign([{transcript: text, confidence: 1}], {isFinal: kind === "final"})]});
    }

    #end() {
      if (ears.delete(this.#id)) this.onend?.();
    }
  }
  for (const name of ["SpeechRecognition", "webkitSpeechRecognition"]) Object.defineProperty(window, name, {value: Recognition, configurable: true});

  // Speaking, one after the other

  const queue = [];
  let voices = [];
  let running = null;
  const speech = {
    pending: false, paused: false, onvoiceschanged: null,
    get speaking() { return Boolean(running); },
    getVoices: () => voices,
    speak(one) { queue.push(one); go(); },
    cancel() {
      const stopped = [...running ? [running.one] : [], ...queue.splice(0)];
      running = null;
      phone.hush();
      for (const one of stopped) one.onerror?.({error: "canceled"});
    },
    pause() {}, resume() {},
  };
  function go() {
    if (running || !queue.length) return;
    const one = queue.shift();
    const id = `s${next++}`;
    running = {one, id};
    if (!one.text || !phone.speak(id, one.text, one.voice?.name ?? "", one.lang || "en-IN")) done(id);
  }
  function done(id) {
    if (running?.id !== id) return;
    const {one} = running;
    running = null;
    one.onend?.();
    go();
  }
  onPhone("spoken", done);
  const readVoices = () => {
    voices = JSON.parse(phone.voices()).map(({name, lang, local}) => ({name, lang, voiceURI: name, localService: local, default: false}));
    speech.onvoiceschanged?.();
  };
  onPhone("voices", readVoices);
  readVoices();
  Object.defineProperty(window, "speechSynthesis", {value: speech, configurable: true});
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.voice = null; this.lang = ""; } };
}

// Runs inside the page that is looked at, and tells what a picture doesn't: the exact colours, sizes, fonts and addresses
const FACTS = `(() => {
  const out = [], shade = c => { const m = c.match(/[\\d.]+/g)?.map(Number); return !m || m[3] === 0 ? "" : "#" + m.slice(0, 3).map(n => Math.round(n).toString(16).padStart(2, "0")).join("") + (m[3] < 1 ? "/" + m[3] : ""); };
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim();
  const body = getComputedStyle(document.body);
  out.push("Title: " + document.title, "Page: " + innerWidth + " wide, " + document.documentElement.scrollHeight + " high, background " + (shade(body.backgroundColor) || shade(getComputedStyle(document.documentElement).backgroundColor) || "none") + ", text " + shade(body.color) + ", font " + body.fontFamily.slice(0, 80));
  const fonts = [...document.querySelectorAll('link[href*="fonts.g"]')].map(l => l.href); if (fonts.length) out.push("Fonts: " + fonts.join(" "));
  let left = 22000;
  for (const e of document.body.querySelectorAll("*")) {
    if (left < 0) { out.push("(more was left out)"); break; }
    const r = e.getBoundingClientRect(), s = getComputedStyle(e), tag = e.tagName.toLowerCase();
    if (r.width < 4 || r.height < 4 || s.visibility === "hidden" || s.display === "none" || ["script", "style", "path", "g"].includes(tag)) continue;
    const at = Math.round(r.left) + "," + Math.round(r.top + scrollY) + " " + Math.round(r.width) + "x" + Math.round(r.height), says = own(e).slice(0, 220);
    let line = "";
    if (tag === "img" || tag === "video") line = tag + " " + at + " " + String(e.currentSrc || e.src).slice(0, 220) + (e.alt ? " alt: " + e.alt.slice(0, 60) : "");
    else if (says) line = tag + " " + at + " " + s.fontSize + "/" + s.lineHeight + " " + s.fontWeight + " " + shade(s.color) + (s.fontFamily !== body.fontFamily ? " " + s.fontFamily.slice(0, 40) : "") + (e.href ? " -> " + String(e.href).slice(0, 120) : "") + ": " + says;
    const back = [shade(s.backgroundColor), s.backgroundImage !== "none" ? s.backgroundImage.slice(0, 200) : "", parseFloat(s.borderRadius) ? "round " + s.borderRadius : "", parseFloat(s.borderTopWidth) ? "border " + s.borderTopWidth + " " + shade(s.borderTopColor) : ""].filter(Boolean).join(", ");
    if (back && (r.height > 24)) line = (line || tag + " " + at) + " [" + back + "]";
    if (line) { out.push(line); left -= line.length; }
  }
  return out.join("\\n");
})()`;

const looks = new Map();

export function lookAt(what) {
  // Shows a page unseen and gives back {picture, facts, error}. what: {address} or {html}. null if this app can't.
  if (!phone?.look) return Promise.resolve(null);
  return new Promise(resolve => {
    const id = `l${next++}`;
    const timer = setTimeout(() => heard({error: "The page took too long."}), LONGEST_LOOK);
    const heard = found => { clearTimeout(timer); looks.delete(id); resolve(found); };
    looks.set(id, heard);
    phone.look(id, what.address ?? "", what.html ?? "", what.script ?? FACTS);
  });
}
if (phone) onPhone("look", line => { const {id, ...found} = JSON.parse(line); looks.get(id)?.(found); });

export function fetchedByPhone(address, until = "") {
  // The source of a public page, straight from its own server, as an app may read it and a web page may not. until: with these words
  // in it, enough has come. "" if that didn't work or this app can't.
  if (!phone?.source) return Promise.resolve("");
  return new Promise(resolve => {
    const id = `g${next++}`;
    const heard = text => { clearTimeout(timer); sources.delete(id); resolve(text); };
    const timer = setTimeout(heard, 15_000, "");
    sources.set(id, heard);
    phone.source(id, address, until);
  });
}
const sources = new Map();
if (phone) onPhone("source", line => { const {id, text} = JSON.parse(line); sources.get(id)?.(text); });

export function sentByPhone(number, text) {
  // Opens the chat, where the phone presses send. "sent", "open" if the owner has to press it, or "" if nothing happened
  return new Promise(resolve => {
    let timer = 0;
    const heard = value => { clearTimeout(timer); listeners.delete("sent"); resolve(value === "yes" ? "sent" : "open"); };
    listeners.set("sent", [heard]);
    if (!phone.sendWhatsApp(number, text)) {
      listeners.delete("sent");
      return resolve("");
    }
    timer = setTimeout(heard, 14_000, "no");
  });
}
