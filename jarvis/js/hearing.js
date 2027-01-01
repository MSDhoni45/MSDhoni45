// Puts right what a recogniser is known to write wrongly: names of people and words it has never seen, such as Higgsfield.

import {bones, plain, steps} from "./contacts.js";

export const FIRST_WORDS = "Higgsfield = hicks field, higgs field\nInflunexus = info nexus";
// What recognisers have really made of the two. It counts whatever stands in the settings.
const ALWAYS = "Higgsfield = hicksfield, higgsfield, hicks field, higges field, xfill, x fill, x field, ex fill, exfield, hicks fill, higgs fill, higgs feel, hicks feel, hexfield, hex field, hexfill, hex fill, eggs field, higg field, hig field, hicks filled, higgs filled\n"
  + "Influnexus = influ nexus, info nexus, in flu nexus, influence nexus, influenza nexus, influ next us, info next us, in four nexus, influx nexus, info lexus";
const MOST_WORDS = 60;
const LONGEST_RUN = 3;
const LEAST_BONES = 5;

export function readWords(written) {
  // One in a line: the word itself and, if the owner likes, behind "=" how it is heard. Gives back [{word, heard}].
  return `${written ?? ""}\n${ALWAYS}`.split("\n").map(line => {
    const [word, heard = ""] = line.split("=");
    return {word: word.trim().slice(0, 40), heard: heard.split(",").map(close).filter(Boolean)};
  }).filter(({word}) => word).slice(0, MOST_WORDS);
}

const close = text => plain(text).replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

function apart(run, {word, heard}) {
  // How many letters lie between what was heard and the word, or Infinity if something else was meant
  const said = close(run.replace(/['’]s(?=[^\p{L}]*$)/iu, ""));
  const meant = close(word);
  if (!said) return Infinity;
  if (said === meant || heard.includes(said)) return 0;
  // By its sound only a long word, because short ones sound like too much else. "His field" lacks a sound and is no Higgsfield.
  const [one, other] = [bones(said), bones(meant)];
  const sounds = other.length >= LEAST_BONES && one[0] === other[0] && one.length === other.length && steps(one, other) <= 1;
  const letters = steps(said, meant);
  return sounds && letters <= meant.length / 2.5 ? letters : Infinity;
}

export function putRight(text, words) {
  if (!words.length) return text;
  const parts = text.split(/(\s+)/);
  const said = parts.filter((_, n) => n % 2 === 0);
  const gaps = parts.filter((_, n) => n % 2 === 1);
  let done = "";
  for (let at = 0; at < said.length;) {
    let best = {far: Infinity, length: 1, right: ""};
    for (let length = 1; length <= Math.min(LONGEST_RUN, said.length - at); length++) {
      const heard = said.slice(at, at + length).join(" ");
      for (const one of words) {
        const far = apart(heard, one);
        if (far >= best.far) continue;
        const [, before, after] = /^([^\p{L}\p{N}]*).*?([^\p{L}\p{M}\p{N}]*)$/su.exec(heard);
        best = {far, length, right: before + one.word + (/['’]s[^\p{L}]*$/iu.test(heard) ? "'s" : "") + after};
      }
    }
    done += (best.right || said[at]) + (gaps[at + best.length - 1] ?? "");
    at += best.length;
  }
  return done;
}

// Where a name stands: "call Vivek", "WhatsApp Vivek that ...", "send a message to Vivek", "Vivek ko message karo"
const BEFORE_A_NAME = /\b(?:call|phone|ring|dial|whatsapp|whats app|text|message|tell|email|mail|ask|to)\s+((?:\p{L}+\s*){1,2})/giu;
const BEHIND_A_NAME = /((?:\p{L}+\s+){1,2})(?:ko|se)\b/giu;

export function bestOf(text, others, contacts) {
  // The recogniser has several ideas. If the first names nobody the owner knows and another one does, that one is right.
  if (!contacts.count || !others.length || namesOf(text, contacts)) return text;
  return others.find(other => namesOf(other, contacts)) ?? text;
}

function namesOf(text, contacts) {
  return [...text.matchAll(BEFORE_A_NAME), ...text.matchAll(BEHIND_A_NAME)].some(([, name]) => {
    const all = name.trim().split(/\s+/);
    return all.some(one => one.length > 2 && contacts.hasWord(one));
  });
}

export function withoutClaude(text, phone) {
  // The few things Jarvis can say while it has no Claude key: the time, the date and the battery. "" for everything else
  const now = new Date();
  if (/\b(?:what(?:'s| is)? (?:the )?time|time (?:is it|now)|kitne baje|time kya)\b|कितने बजे|समय क्या/i.test(text)) {
    return `It is ${now.toLocaleTimeString("en-IN", {hour: "numeric", minute: "2-digit"})}.`;
  }
  if (/\b(?:what(?:'s| is)? (?:the |today's )?(?:date|day)|which day|today's date|aaj kya (?:din|tareekh|date))\b|आज क्या (?:दिन|तारीख)/i.test(text)) {
    return `It is ${now.toLocaleDateString("en-GB", {weekday: "long", day: "numeric", month: "long"})}.`;
  }
  if (phone && /\bbattery\b|बैटरी/i.test(text)) return `The battery is at ${phone.battery().split(",")[0]} percent.`;
  return /^\W*(?:hello|hi|hey|namaste|are you there|can you hear me|नमस्ते)\W*$/i.test(text) ? "Yes sir, I can hear you." : "";
}

// "Hey James", "Hey Java" and "Hello Travis" are what recognisers make of its name behind a greeting.
const LIKE_ITS_NAME = /^\W*(?:hey|hi|hello|hallo|okay|ok)\W+(?:jarvis|jarvi|jarves|jervis|javis|java|javas|jarvie|james|jams|jamis|travis|darvis|tarvis|charvis|chavis|jobs|jaws|jars|job is|jar vis|service)\b/i;

export const asItsName = words => words.replace(LIKE_ITS_NAME, "Hey Jarvis");

// English words that a recogniser wrote in Hindi letters. Only if the whole sentence is made of them, and the owner speaks English.
const IN_LATIN = {"व्हाट": "what", "वॉट": "what", "यस": "yes", "नो": "no", "ओके": "okay", "स्टॉप": "stop", "ओपन": "open", "प्ले": "play", "कॉल": "call", "यूट्यूब": "YouTube", "व्हाट्सएप": "WhatsApp", "व्हाट्सऐप": "WhatsApp", "वॉट्सऐप": "WhatsApp", "इंस्टाग्राम": "Instagram", "जीमेल": "Gmail", "हेलो": "hello", "हैलो": "hello", "हाय": "hi", "हे": "hey", "जार्विस": "Jarvis", "प्लीज": "please", "लिसन": "listen", "सॉरी": "sorry", "थैंक": "thank", "यू": "you", "सेंड": "send", "इट": "it", "द": "the", "माय": "my"};

export function inEnglish(text) {
  const parts = text.split(/([\s।,.?!]+)/);
  const words = parts.filter((_, n) => n % 2 === 0).filter(Boolean);
  return words.length && words.every(word => word in IN_LATIN) ? parts.map(part => IN_LATIN[part] ?? part.replaceAll("।", ".")).join("") : text;
}

const BEFORE_WHATSAPP = "(\\b(?:open|over|on|in|through|via|my|start|hoping)\\s+(?:my\\s+|the\\s+)?)";
const MISHEARD = [
  // What the small recogniser makes of orders, above all of those with an Indian accent
  [new RegExp(`${BEFORE_WHATSAPP}(?:(?:what|wat|wot|watt|wad|vat|hot)['’]?s?[\\s-]*(?:up|app|ab|apps|at)|wat+[ae]r?(?:\\s+up)?|wh?atsap+|whatsup)\\b`, "gi"), "$1WhatsApp"],
  [/^(?:such|sarch|church|surge|searched|sourch|sage)\s+(?=(?:on\s+|in\s+)?(?:google|youtube|amazon|flipkart)\b|for\b)/i, "Search "],
  [/^(?:goal|gold|gall|col|cole|coal|cold|caul|kol|call to|all|car|core|called|go)\s+(?=.{2,40}\s(?:over|on|through|via)\s+WhatsApp\b)/i, "Call "],
  [/^\W*(?:scarp\w{0,2}|scop\w{0,2}|cop(?:p|i|ie|ee|ey|ed|py)?|coppy|kop\w{0,2}|gopi|carp[ey]|cappy)\s+(?=.*(?:\bweb ?-?sites?\b|\bsite\b|\bpages?\b|\.com\b|\bdot com\b))/i, "Copy "],
  [/^(?:goal|call|col|cole|coal|gall)\s+(.{2,25}?)\s+(?:over|on)\s+(?:the\s+|a\s+)?(?:tab|top|app|what|what'?s|web)\W*$/i, "Call $1 over WhatsApp."],
  [/^(?:hoping|opened|opening|upon|often|oh pen)\s+(?=(?:my\s+)?(?:WhatsApp|Google|YouTube|Gmail|Instagram|Facebook)\b)/i, "Open "],
  [/\b(gold|silver|petrol|diesel|share|stock)\s+prize\b/i, "$1 price"],
  [/\b(?:night|knight|nikey|naiki|nikee)(?=\s+dot\s+com|\.com)/i, "nike"],
];

export const repaired = text => MISHEARD.reduce((words, [wrong, right]) => words.replace(wrong, right), text);
