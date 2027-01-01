// Tells whether somebody speaks while Jarvis does. Its own voice comes back through the microphone, so only words that it isn't
// saying itself count.

import {steps} from "./contacts.js";
import {hasDevanagari, wordsOf} from "./language.js";

// With these, one is enough.
const CALLS_OUT = /^(?:jarvis|jarvi|jervis|stop|listen|wait|hold|hey|hello|excuse|enough|cancel|ruko|ruk|rukiye|suno|suniye|sunna|arre|arey|bas|nahi|nahin|जार्विस|जारविस|रुको|रुक|रुकिए|सुनो|सुनिए|अरे|बस|नहीं|स्टॉप|हेलो|हैलो)$/iu;
const LATELY = 9;

const tidy = text => wordsOf(text.toLowerCase());

const isNear = (one, other) => one === other || (one.length > 3 && other.length > 3 && Math.abs(other.length - one.length) < 3 && steps(other, one) <= (one.length > 6 ? 2 : 1));
const ORDER = /^(?:call|phone|open|play|send|make|show|search|tell|write|change|copy|set|find|message|whatsapp|no|don't)$/i;

export function speaksUp(heard, saying) {
  // heard: what the microphone gives. saying: what Jarvis says at the time. The words of somebody else, or "" if there are none
  const rest = withoutEcho(heard, saying);
  const own = tidy(saying);
  const late = tidy(rest).slice(-LATELY);
  const foreign = late.filter(word => !own.some(other => isNear(word, other)));
  if (foreign.some(word => CALLS_OUT.test(word))) return rest;
  // In other letters nothing can be compared, so more of it is needed.
  if (foreign.some(hasDevanagari) !== own.some(hasDevanagari)) return foreign.length > 4 ? rest : "";
  const isOrder = late.length > 2 && ORDER.test(tidy(rest)[0]);
  return (foreign.length > 2 && foreign.length >= late.length / 2) || (foreign.length === 2 && late.length < 5) || isOrder ? rest : "";
}

export function withoutEcho(heard, saying) {
  // Cuts off in front what Jarvis has just said itself: its words in their order, some of them heard a little wrongly
  const own = tidy(saying);
  let parts = heard.trim().split(/\s+/).filter(Boolean);
  while (parts.length) {
    const words = parts.map(part => tidy(part).join(""));
    let cut = 0;
    for (let from = 0; from < own.length; from++) {
      let [misses, at] = [0, 0];
      for (; at < words.length && from + at < own.length; at++) {
        if (isNear(words[at], own[from + at])) {
          // A word or two that fit by chance are no echo, unless nothing else was heard.
          if (at + 1 > cut && (at > 1 || at + 1 === words.length) && misses <= at / 4) cut = at + 1;
        } else if (++misses > 2) break;
      }
    }
    if (!cut) break;
    parts = parts.slice(cut);
  }
  return parts.join(" ");
}

export class Louder {
  // For ears that can't tell words while Jarvis speaks: somebody in front of the phone is louder than what is left of its own voice.
  #own = [];
  #loud = 0;

  forget() {
    [this.#own, this.#loud] = [[], 0];
  }

  hears(loud, now) {
    // loud: decibels. Returns whether somebody has been speaking for a while. The first second only shows how loud its own voice is.
    this.#own = this.#own.filter(({at}) => now - at < 4000);
    const isKnown = this.#own.length && now - this.#own[0].at > 1000;
    const most = Math.max(-60, ...this.#own.map(one => one.loud));
    if (isKnown && loud > Math.max(most + 9, -38)) {
      this.#loud ||= now;
      this.#last = now;
      if (now - this.#loud > 320) return true;
      return false;
    }
    if (this.#loud && now - this.#last < 160) return false;
    this.#loud = 0;
    this.#own.push({at: now, loud});
    return false;
  }

  #last = 0;
}

// "Listen", "wait" and its name ask for its ear and nothing else.
export const onlyCalls = text => /^\W*(?:(?:hey|hi|hello|ok|okay|no|please|arre|arey|jarvis|listen|listen to me|wait|hold on|one (?:second|minute|moment)|excuse me|ruko|ruk jao|suno|suniye|जार्विस|सुनो|रुको|अरे)[\s,.!?।]*)+$/iu.test(text);

export const onlyNoise = text => /^\W*(?:(?:h+m+|u+h+|u+h+m+|u+m+|m+h*m*|a+h+|o+h+|ya ves|हम्+म*|हं+|हूँ+|अं+|उम्+|आ+)[\s.!?।,-]*)+$/iu.test(text);

export function clear(text) {
  // An order as it is meant, without what people put around it when they speak: "Yes, can you, uh, open my WhatsApp?"
  const said = text.replace(/[,\s]*(?<![\p{L}\p{M}])(?:uh+m?|um+|you know|i mean|basically|actually|matlab)(?![\p{L}\p{M}])[,\s]*/giu, " ").replace(/\s+/g, " ").trim();
  return said.replace(/^(?:(?:yes|yeah|yep|no|okay|ok|so|well|listen|arre|haan|hey|hi|jarvis|right|and|now|sir)[\s,.!-]+)+/i, "")
    .replace(/^(?:is it possible (?:for you )?to|are you able to|can'?t you|can you do one thing[.?!]*\s*(?:can you)?|i(?:'m| am) (?:saying|asking|telling)(?: you)?(?: to| that)?|i said|i asked you to|i told you to|what i want is(?: to)?|i want you to|i want to|you should|do one thing[,\s]*)[\s,:]+/i, "").trim() || said || text;
}

export function overWhatsApp(text) {
  // {who, isVideo} of "call Kaushal over WhatsApp", "WhatsApp call to Myra", "Myra ko WhatsApp pe call karo", or null
  const said = clear(text).replace(/[.!?।]+$/, "").replace(/\bwhat'?s\s?app\b|वॉट्सऐप|व्हाट्सएप|व्हाट्सऐप/gi, "WhatsApp").replace(/\s+(?:please|now|right now|for me|abhi)$/i, "").replace(/^(?:please|can you|could you|will you|just)\s+/i, "");
  if (!/WhatsApp/.test(said)) return null;
  const isVideo = /\bvideo\b/i.test(said);
  const CALL = "(?:(?:make|give|do|place|start)\\s+(?:a\\s+)?)?(?:voice\\s+|video\\s+|audio\\s+)?(?:call|ring|phone)";
  const [, one] = new RegExp(`^${CALL}\\s+(?:to\\s+|up\\s+)?(.{2,40}?)\\s+(?:on|in|over|through|via|using|from|with|by)\\s+(?:my\\s+|the\\s+)?WhatsApp$`, "i").exec(said)
    ?? new RegExp(`^(?:make\\s+|give\\s+|do\\s+|start\\s+)?(?:a\\s+)?WhatsApp\\s+(?:voice\\s+|video\\s+|audio\\s+)?call\\s+(?:to\\s+|with\\s+)?(.{2,40})$`, "i").exec(said)
    ?? /^(?:open\s+)?(?:on\s+|from\s+)?WhatsApp\s*,?\s*(?:and\s+)?(?:video\s+|voice\s+)?call\s+(?:to\s+)?(.{2,40})$/i.exec(said)
    ?? /^(.{2,40}?)\s+(?:ko|को)\s+WhatsApp\s+(?:(?:pe|par|se|पे|पर|से)\s+)?(?:video\s+|voice\s+)?(?:call|phone|कॉल)\b.*$/iu.exec(said) ?? [];
  const who = one?.replace(/^(?:my|to)\s+/i, "").trim();
  return who && !/^(?:me|it|you|him|her|them|someone|somebody|directly)$/i.test(who) ? {who, isVideo} : null;
}
