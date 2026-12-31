// How people really say it: "open YouTube and play Kesariya", "send hi to Myra on WhatsApp", "go to YouTube", "set a timer for
// five minutes". Each becomes one of the orders that need no thinking. Gives back {name, input, says}, {again: words} for
// words that say the same more plainly, {tell} for what this device can't do, or null.

import {amountOf} from "./pay.js";
import {anySong} from "./titles.js";

const VERB = "(?:open|launch|start|go to|go on|visit|show me|use|take me to|switch to|khol(?:o| do)?)";
const PLACE = {youtube: "youtube", "you tube": "youtube", google: "google", chrome: "google", safari: "google", browser: "google", amazon: "amazon", flipkart: "flipkart", spotify: "spotify", instagram: "instagram", insta: "instagram", linkedin: "linkedin", swiggy: "swiggy", zomato: "zomato", blinkit: "blinkit", wikipedia: "wikipedia"};
const PLACES = Object.keys(PLACE).join("|");
const FIND = "(?:search(?: for)?|look(?: up| for)?|find(?: me)?|get(?: me)?|show(?: me)?|check(?: out)?|see|watch|browse|type|write|google)";
const SEND = "(?:send|message|text|write|drop|say|type|tell)";
const NUMBER = "(\\d+|[a-z]+(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?|half an|an|a)";

export function tidied(said) {
  return said.replace(/\s+/g, " ").replace(/\b(?:watts?|what'?s|whats)[\s-]*(?:app|up|ap)\b/gi, "WhatsApp").replace(/\byou[\s-]?tube\b/gi, "YouTube")
    // What a small recogniser makes of them
    .replace(/^((?:open|start|launch|go to)\s+)(?:(?:you|your|it|u|new)[\s,.-]*(?:to|two|too|took|tube?|tub|do|2)\b)/i, "$1YouTube").replace(/^((?:open|start|launch)\s+)what'?s\s+(?:on|up|at|a|have|half|her)\b/i, "$1WhatsApp")
    .replace(/^(?:set|sit|said)\s+(?:up\s+|a\s+|the\s+)?tim(?:e|er|or)\s+(?:of|for|or|four)\s+(?:our\s+|a\s+)?/i, "set a timer for ")
    .replace(/\s+(?:for me|right now|please|quickly|real quick|na|yaar|bro|sir)$/i, "").replace(/^(open|start|launch) up\s+/i, "$1 ").trim();
}

const capital = text => text[0].toUpperCase() + text.slice(1);

function message(who, text, contacts) {
  if (/^(?:somebody|someone)$/i.test(who)) return {name: "message", input: {app: "whatsapp", text: capital(text || "Hi")}, says: "I didn't catch the name. Choose it in WhatsApp."};
  const isMe = /^(?:me|myself|my ?self|my (?:own )?(?:number|whatsapp|phone|chat)|mine|khud)$/i.test(who);
  const person = !isMe && who ? contacts.only(who) : null;
  const number = person?.numbers.find(one => one.startsWith("+"));
  if (number && !text) return {name: "open_chat", input: {name: person.name, number}, says: `Opening the chat with ${person.name}.`};
  const input = {app: "whatsapp", text: capital(text || "Hi"), ...(number ? {name: person.name, number} : {})};
  return {name: "message", input, says: number ? `Your message to ${person.name} is ready. Press send.` : isMe ? "Choose yourself at the top, then press send." : `Choose ${who || "the person"} there, then press send.`};
}

function aMessage(said, contacts) {
  const words = said.replace(/\s+(?:on|in|via|through|over|using|from)\s+(?:my\s+|the\s+)?WhatsApp$/i, "").replace(/\bon WhatsApp\s+/i, "");
  const isWhatsApp = /WhatsApp/i.test(said);
  const kind = "(?:(?:a|an|one|the)\\s+)?(?:quick\\s+|short\\s+)?(?:WhatsApp\\s+)?(?:message|msg|text|whatsapp)";
  // "Send a message to Myra saying hello", "send Myra a message that ..."
  let [, who, text] = new RegExp(`^${SEND}\\s+${kind}\\s+(?:to|for)\\s+(.{2,40}?)(?:\\s+(?:saying|that|and say|and tell (?:him|her|them)|to say|with)\\s+(.{1,400}))?$`, "i").exec(words)
    ?? new RegExp(`^send\\s+(.{2,30}?)\\s+${kind}(?:\\s+(?:saying|that|and say|to say|with)\\s+(.{1,400}))?$`, "i").exec(words) ?? [];
  if (who) return message(who, text ?? "", contacts);
  // "Send hi to Myra", "write good morning to papa"
  [, text, who] = /^(?:send|write|say|type|drop)\s+(.{1,300}?)\s+to\s+(.{2,40})$/i.exec(words) ?? [];
  if (who && (isWhatsApp || contacts.only(who) || /^my ?self$|^me$|^somebody$|^someone$/i.test(who)) && !/\b(?:email|mail|rupees|rupaye|rs|money|₹)\b|^\d+$/i.test(text)) return message(who, text, contacts);
  // "WhatsApp Myra hello", "message Myra I am late", "tell Myra that I am late"
  const [, verb, rest] = /^(WhatsApp|message|text|msg|tell)\s+(?:to\s+)?(.{2,340})$/i.exec(said) ?? [];
  if (rest && !/^(?:chat|web|status|app|me (?:about|how|what|a|the|more|why|when|where|who))\b/i.test(rest)) {
    const parts = rest.replace(/\s+on WhatsApp\b/i, "").split(" ");
    for (let n = Math.min(3, parts.length); n; n--) {
      const name = parts.slice(0, n).join(" ");
      if (/^(?:me|myself)$/i.test(name) && verb.toLowerCase() !== "tell" || contacts.only(name)) return message(name, parts.slice(n).join(" ").replace(/^(?:that|saying|to say|and say)\s+/i, ""), contacts);
    }
  }
  // "Myra ko hi bhejo", "Myra ko bolo main late hoon"
  [, who, text] = /^(.{2,30}?)\s+ko\s+(?:WhatsApp (?:pe|par)\s+)?(.{1,300}?)\s+(?:bhejo|bhej do|likho|likh do|send karo|message karo)$/i.exec(words) ?? /^(.{2,30}?)\s+ko\s+(?:bolo|bol do|message karo|batao|bata do)\s+(?:ki\s+)?(.{1,300})$/i.exec(words) ?? [];
  return who && contacts.only(who) ? message(who, /^(?:message|msg|whatsapp)$/i.test(text) ? "" : text, contacts) : null;
}

const seconds = (count, unit) => {
  const n = /^half/i.test(count) ? .5 : /^an?$/i.test(count) ? 1 : Number(count) || amountOf(count);
  return Math.round(n * (/^h/i.test(unit) ? 3600 : /^m/i.test(unit) ? 60 : 1));
};

function aTime(said) {
  let [, count, unit, label = ""] = new RegExp(`^(?:set|start|put|make|create)?\\s*(?:a|an|the|me a)?\\s*timer\\s+(?:for|of|to)\\s+${NUMBER}\\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)(?:\\s+(?:for|to)\\s+(.+))?$`, "i").exec(said) ?? [];
  if (!count) [, count, unit] = new RegExp(`^(?:set|start|put)\\s+(?:a|an|me a)?\\s*${NUMBER}[\\s-]*(seconds?|minutes?|mins?|hours?)\\s+timer$`, "i").exec(said) ?? [];
  if (count && seconds(count, unit)) return {name: "set_timer", input: {seconds: seconds(count, unit), label}, says: `Timer for ${count} ${unit}. Keep this page open.`};
  const remind = /^(?:remind me|set (?:a |an )?reminder|wake me up|set (?:a |an )?alarm)\b\s*(.*)$/i.exec(said)?.[1];
  if (remind === undefined) return null;
  const at = new Date();
  let rest = remind;
  const soon = new RegExp(`\\bin\\s+${NUMBER}\\s*(minutes?|mins?|hours?|hrs?)\\b`, "i").exec(rest);
  const clock = /\b(?:at|for|by)\s+(\d{1,2})(?:[:. ](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?(?:\s*o'?clock)?(?!\s*(?:minutes?|mins?|hours?))\b/i.exec(rest);
  if (soon) at.setTime(at.getTime() + seconds(soon[1], soon[2]) * 1000);
  else if (clock && +clock[1] < 24) {
    const isTomorrow = /\btomorrow\b|\bkal\b/i.test(rest);
    let hour = +clock[1] % (clock[3] ? 12 : 24) + (/^p/i.test(clock[3] ?? "") ? 12 : 0);
    at.setHours(hour, +(clock[2] ?? 0), 0, 0);
    if (isTomorrow) at.setDate(at.getDate() + 1);
    // "At five", said in the afternoon, is the next five there is.
    else while (at <= new Date()) at.setHours(at.getHours() + (clock[3] || hour > 12 ? 24 : 12));
  } else return {tell: "At what time? Say, for example: remind me to call Bibek at 5 pm."};
  rest = rest.replace((soon ?? clock)[0], "").replace(/\b(?:tomorrow|today|tonight|kal)\b/gi, "").replace(/^\W*(?:to|that|about|for)\s+/i, "").replace(/\s+/g, " ").trim() || (/alarm|wake/i.test(said) ? "Wake up" : "Reminder");
  const two = n => String(n).padStart(2, "0");
  return {name: "set_reminder", input: {at: `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`, text: capital(rest)},
    says: `I'll remind you at ${at.toLocaleTimeString("en-IN", {hour: "numeric", minute: "2-digit"})}: ${rest}. Keep this page open.`};
}

const FILM = "(?:movie|film|video|trailer|teaser|clip|song|episode|series)";

export function aVideo(said) {
  // Films, trailers and "how to", as people ask for them. {again} is "play ..." with the words YouTube finds best.
  const plain = said.replace(/^(?:open\s+)?(?:YouTube|netflix)\s*,?\s*(?:and\s+)?(?=play|watch|show|put)/i, "").replace(/\s+on YouTube$/i, "");
  if (/^(?:play|put on|start|sing)\s+(?:(?:me|us)\s+)?(?:(?:a|an|any|some|another|the next|next)\s+)?(?:good\s+|nice\s+|random\s+|hindi\s+)?(?:song|songs|music|something|anything|gaana|gana)$|^(?:next|another|change(?: the)?) song$/i.test(plain)) return {again: `play ${anySong()}`};
  if (/^(?:play|put on|watch|show me|i want to (?:watch|see)|let'?s watch)?\s*(?:a|any|some)\s+(?:good\s+)?(?:movie|film)$/i.test(plain)) return {again: "play full movie"};
  let [, kind, name] = new RegExp(`^(?:play|watch|see|open|start|put on|show(?: me)?)\\s+(?:me\\s+)?(?:the\\s+|a\\s+)?(${FILM})\\s+(?:of|for|called|named)?\\s*(.{2,80})$`, "i").exec(plain) ?? [];
  if (name && !/^(?:on|in)$/i.test(name)) {
    name = name.replace(/^(?:on|about)\s+/i, "");
    return {again: `play ${/^(?:video|clip)$/i.test(kind) || /^song$/i.test(kind) ? name : `${name} ${kind.toLowerCase()}`}`};
  }
  const [, what] = /^(?:watch|see|show me how to|show me)\s+(?:the\s+|a\s+)?(.{2,80})$/i.exec(plain) ?? [];
  if (what && (/^watch/i.test(plain) || new RegExp(`\\b${FILM}s?$`, "i").test(what) || /^show me how to/i.test(plain))) return {again: `play ${/^show me how to/i.test(plain) ? "how to " : ""}${what}`};
  return plain !== said && /^(?:play|put on)\s/i.test(plain) ? {again: plain} : null;
}

export function everyday(words, contacts) {
  const said = tidied(words);
  const [, app, rest] = new RegExp(`^${VERB}\\s+(?:the\\s+|my\\s+)?([\\w ]{2,20}?)(?:\\s+app)?\\s*(?:,|\\band then\\b|\\band\\b|\\bthen\\b|\\bto\\b|\\baur\\b)\\s*(?:then\\s+)?(.{2,400})$`, "i").exec(said) ?? [];
  if (app && !/^(?:chat|a |an )/i.test(app)) {
    const place = PLACE[app.toLowerCase()];
    if (/^WhatsApp$/i.test(app)) return aMessage(`${rest.replace(/^(?:chat with|open (?:the )?chat (?:of|with)|talk to)\s+/i, "send a message to ")} on WhatsApp`, contacts) ?? {again: "open WhatsApp"};
    const song = /^(?:play|put on|listen to|run|start|chalao|bajao)\s+(.+)$/i.exec(rest)?.[1];
    if (song) return {again: `play ${song}${place === "spotify" ? " on Spotify" : ""}`};
    const what = new RegExp(`^${FIND}\\s+(?:for\\s+|about\\s+)?(?:the\\s+|some\\s+|a\\s+)?(.{2,200})$`, "i").exec(rest)?.[1];
    if (place && what && !/^(?:my|get)\b|^(?:things?|it|that|work|job)(?: done)?$/i.test(what)) return {name: "search_in", input: {where: place, words: what}, says: `Searching for ${what}.`};
    if (/^(?:ask|write|say|tell|search|make)\b/i.test(rest) && /^chat ?gpt$/i.test(app)) return {again: `ask ChatGPT to ${rest.replace(/^(?:ask|tell)(?: it)?(?: to)?\s+/i, "")}`};
    return {again: `open ${app}`};
  }
  const sent = aMessage(said, contacts);
  if (sent) return sent;
  const time = aTime(said);
  if (time) return time;
  const [, face] = /^(?:video call|facetime|face time)\s+(?:to\s+|with\s+)?(.{2,40})$/i.exec(said) ?? /^(?:make a |start a )?video call (?:to|with)\s+(.{2,40})$/i.exec(said) ?? [];
  if (face) return {face};
  const [, over] = /^(?:call|phone|ring)\s+(.{2,40}?)\s+(?:on|in|through|via)\s+WhatsApp$/i.exec(said) ?? [];
  if (over && contacts.only(over)) return {...message(over, "", contacts), says: `Opening ${contacts.only(over).name} in WhatsApp. Touch the phone sign at the top; WhatsApp lets nobody call from outside.`};
  const [, mail, about = ""] = /^(?:send|write|open|compose|draft)\s+(?:an?\s+|the\s+)?(?:e-?mail|mail)(?:\s+to\s+(.{2,40}?))?(?:\s+(?:saying|that|about)\s+(.{1,400}))?$/i.exec(said) ?? [];
  if (/^(?:send|write|compose|draft)\s+(?:an?\s+|the\s+)?(?:e-?mail|mail)\b/i.test(said)) {
    const to = mail ? contacts.only(mail)?.emails?.[0] ?? (/@/.test(mail) ? mail.replace(/\s/g, "") : "") : "";
    return {name: "email", input: {to, subject: "", text: about ? capital(about) : " "}, says: to ? "Your email is open." : "Your email is open. Choose who gets it."};
  }
  const [, site] = /^(?:open|go to|visit|show me|take me to)\s+(?:the\s+)?(?:website\s+)?((?:[a-z0-9-]+(?:\.| dot ))+(?:com|in|org|net|io|ai|co|app|dev|uk|ae|edu|gov)(?:(?:\.| dot )in)?)$/i.exec(said) ?? [];
  if (site) return {name: "open_address", input: {address: `https://${site.toLowerCase().replace(/ dot /g, ".").replace(/\s/g, "")}`, label: site}, says: `Opening ${site}.`};
  const [, plain] = /^(?:go to|go on|visit|show me|take me to|switch to|bring up|get me|get)\s+(?:the\s+|my\s+)?([\w ]{2,20}?)(?:\s+(?:app|website|page))?$/i.exec(said) ?? [];
  if (plain && !/^(?:sleep|bed|hell|home|work)$/i.test(plain)) return {again: `open ${plain}`, isSoft: true};
  if (/^(?:open|start)\s+(?:the\s+|my\s+)?camera$|^(?:take|click)\s+(?:a\s+|my\s+)?(?:photo|picture|selfie)$/i.test(said)) return {tell: "A page can't open the camera app. Say \"Hey Siri, open Camera\". I can record a video here: say \"Record a video\"."};
  if (/\b(?:torch|flashlight|bluetooth|wi-?fi|brightness|volume|settings|aeroplane|airplane mode)\b/i.test(said) && /^(?:open|turn|switch|set|increase|decrease|raise|lower)\b/i.test(said)) return {tell: "Only Siri may change that on this device. Say \"Hey Siri\" and the same words."};
  if (said !== words) return {again: said, isSoft: true};
  return null;
}
