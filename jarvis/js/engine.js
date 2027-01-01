// The ear that is always open, in a worker of its own. It takes the sound of the microphone, finds where somebody speaks, and
// writes down what was said, all on this device. A name is chosen from the owner's contacts by how well it fits the sound, not
// by how it was spelt: "Call my vert" is Myra if there is a Myra.
//
// Models: Silero VAD (MIT) and Moonshine tiny for English (MIT), and openWakeWord for "Hey Jarvis".

import {loadSpotter, NameSpotter, SURE, SURE_SHORT} from "./spotter.js";
import {APPS, NAMES_LIKE, SONGS, SOUNDS_LIKE} from "./titles.js";

const RATE = 16_000;
const STEP = 512;
const SPEAKS = .5;
const STILL_SPEAKS = .3;
// How long it has to be quiet until a sentence is over. After a short order there is nothing to wait for.
const PAUSE = .55 * RATE;
const PAUSE_IN_LONG = .9 * RATE;
const LONG = 3 * RATE;
const LEAST = .2 * RATE;
const LEAD = .35 * RATE;
const LONGEST = 24 * RATE;
const [BEGIN, END] = [1, 2];
// Bytes stand for themselves in the first places of the list of words.
const FIRST_WHOLE = 259;
const model = {folder: "", shape: null};
// Names are chosen in rounds, because all of them at once would take seconds.
const [FIRST_ROUND, LAST_ROUND] = [28, 40];
// How much likelier "call" has to be, at most, than what was understood, to be taken for it
const CALL_IS_NEAR = -9.5;
// A name that fits worse than this isn't meant.
const LEAST_LIKELY = -17;

let ort, voice, encoder, decoder, spotter;
let tokens = [];
let numbers = new Map();
let names = [];
let choices = [];
let [apps, songs] = [[], []];
let past = [];

const load = file => ort.InferenceSession.create(`${model.folder}${file}`, {executionProviders: ["wasm"]});

async function begin(folder) {
  model.folder = folder;
  ort = await import(`${folder}ort.wasm.min.mjs`);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = folder;
  const list = await (await fetch(`${folder}hear-words.txt`)).text();
  tokens = [];
  numbers = new Map();
  for (const line of list.split("\n")) {
    const [code, place] = line.split(/\s+/);
    if (!place) continue;
    const bytes = Uint8Array.from(atob(code), sign => sign.charCodeAt(0));
    tokens[Number(place)] = bytes;
    if (Number(place) >= FIRST_WHOLE) numbers.set(new TextDecoder().decode(bytes), Number(place));
  }
  [apps, songs] = [APPS, SONGS].map(all => all.flatMap(label => [label, ...SOUNDS_LIKE[label] ?? []].map(spelt => ({label, owners: [label], ids: numbered(` ${spelt}`)}))).filter(({ids}) => ids));
  // One after another, because an iPhone has little memory to spare.
  voice = await load("voice.onnx");
  encoder = await load("hear-encoder.ort");
  decoder = await load("hear-decoder.ort");
  past = decoder.inputNames.filter(name => name.startsWith("past_key_values"));
  // The first time is slow, so it is over before anybody speaks.
  await write(new Float32Array(RATE));
  isBegun = true;
  self.postMessage({kind: "ready"});
  // The name is only extra, so everything else may be used before.
  try {
    spotter = new NameSpotter(await loadSpotter(ort, folder));
  } catch {
    spotter = null;
  }
}

// Words and numbers

function numbered(text) {
  // Joined as the model was taught: always the pair that stands first in the list
  const parts = [...text.replaceAll(" ", "\u2581")];
  for (;;) {
    let best = Infinity;
    let at = -1;
    for (let n = 0; n + 1 < parts.length; n++) {
      const place = numbers.get(parts[n] + parts[n + 1]) ?? Infinity;
      if (place < best) [best, at] = [place, n];
    }
    if (at < 0) break;
    parts.splice(at, 2, parts[at] + parts[at + 1]);
  }
  return parts.every(part => numbers.has(part)) ? parts.map(part => numbers.get(part)) : null;
}

function written(ids) {
  const all = ids.flatMap(id => [...tokens[id] ?? []]);
  return new TextDecoder().decode(Uint8Array.from(all)).replaceAll("\u2581", " ").trim();
}

const plainName = name => name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z' .-]+/g, " ").replace(/\s+/g, " ").trim();

const shaped = name => name.split(" ").map(word => word[0].toUpperCase() + (word === word.toUpperCase() ? word.slice(1).toLowerCase() : word.slice(1))).join(" ");

const TITLE = /^(?:(?:mr|mrs|ms|miss|dr|er|prof|sir|adv|ca|shri|smt|md)\b[.\s]*)+/i;

function learn(given) {
  // Every contact by the whole name and by the first one. Several people may share a first name.
  const known = new Map();
  for (const name of given) {
    const whole = plainName(name);
    if (whole.length < 2) continue;
    // "Mr Nout" is "Mr Nout" or "Nout", never "Mr".
    const own = whole.replace(TITLE, "") || whole;
    for (const label of new Set([whole, own, own.split(" ")[0]])) {
      if (label.length < 2) continue;
      for (const spelt of [shaped(label), ...NAMES_LIKE[shaped(label)] ?? []]) {
        const ids = numbered(` ${spelt}`)?.slice(0, 10);
        if (!ids) continue;
        const there = known.get(ids.join());
        if (!there) known.set(ids.join(), {ids, label, owners: [name]});
        else if (!there.owners.includes(name)) there.owners.push(name);
      }
    }
  }
  return [...known.values()];
}

// Thinking

const nothing = (count, shape) => new ort.Tensor("float32", new Float32Array(0), [count, shape[0], 0, shape[1]]);

function shapeOf() {
  // Heads and width, which differ between the sizes of the model
  return model.shape ??= (() => {
    const about = decoder.inputMetadata?.find?.(({name}) => name === past[0])?.shape;
    return about ? [about[1], about[3]] : [8, 36];
  })();
}

async function listenTo(sound) {
  const answer = await encoder.run({
    input_values: new ort.Tensor("float32", sound, [1, sound.length]),
    attention_mask: new ort.Tensor("int64", new BigInt64Array(sound.length).fill(1n), [1, sound.length]),
  });
  const {data, dims} = answer[encoder.outputNames[0]];
  return {data, length: dims[1], width: dims[2]};
}

const ones = (count, length) => new ort.Tensor("int64", new BigInt64Array(count * length).fill(1n), [count, length]);

async function write(sound, start = [], given = null) {
  // The likeliest words, one after another. start: the words that are known to come first
  const heard = given ?? await listenTo(sound);
  const hidden = new ort.Tensor("float32", heard.data, [1, heard.length, heard.width]);
  const mask = ones(1, heard.length);
  let kept = Object.fromEntries(past.map(name => [name, nothing(1, shapeOf())]));
  const ids = [];
  let last = BEGIN;
  const most = Math.ceil(sound.length / RATE * 6.5) + 4;
  while (ids.length < most) {
    const answer = await decoder.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.of(BigInt(last)), [1, 1]), encoder_hidden_states: hidden, encoder_attention_mask: mask,
      use_cache_branch: new ort.Tensor("bool", [ids.length > 0], [1]), ...kept,
    });
    const {data} = answer.logits;
    let best = 0;
    if (ids.length < start.length) best = start[ids.length];
    else for (let n = 1; n < data.length; n++) if (data[n] > data[best]) best = n;
    if (best === END) break;
    ids.push(best);
    last = best;
    const isFirst = ids.length === 1;
    kept = Object.fromEntries(past.map(name => [name, isFirst || name.includes(".decoder.") ? answer[name.replace("past_key_values", "present")] : kept[name]]));
  }
  return {text: written(ids), ids, heard};
}

async function weigh(heard, rows) {
  // How likely each word of each row is, after what stands before it. rows: lists of numbers of the words
  const count = rows.length;
  const length = Math.max(...rows.map(row => row.length));
  const ids = new BigInt64Array(count * length).fill(BigInt(END));
  rows.forEach((row, n) => {
    ids[n * length] = BigInt(BEGIN);
    for (let at = 1; at < row.length; at++) ids[n * length + at] = BigInt(row[at - 1]);
  });
  const hidden = new Float32Array(count * heard.data.length);
  for (let n = 0; n < count; n++) hidden.set(heard.data, n * heard.data.length);
  const answer = await decoder.run({
    input_ids: new ort.Tensor("int64", ids, [count, length]), encoder_hidden_states: new ort.Tensor("float32", hidden, [count, heard.length, heard.width]),
    encoder_attention_mask: ones(count, heard.length), use_cache_branch: new ort.Tensor("bool", [false], [1]),
    ...Object.fromEntries(past.map(name => [name, nothing(count, shapeOf())])),
  });
  const {data, dims} = answer.logits;
  const all = dims[2];
  return (row, at) => {
    // The chances of every word at this place, as a function, because most of them are never asked for
    const from = (row * length + at) * all;
    let top = -Infinity;
    for (let n = 0; n < all; n++) if (data[from + n] > top) top = data[from + n];
    let sum = 0;
    for (let n = 0; n < all; n++) sum += Math.exp(data[from + n] - top);
    const rest = top + Math.log(sum);
    return id => data[from + id] - rest;
  };
}

async function whoIsMeant(heard, before, among = names, end = ".", most = LAST_ROUND) {
  // The contacts whose names fit the sound best behind the words before, such as " Call"
  if (!among.length) return [];
  const start = before;
  const first = (await weigh(heard, [[...start, END]]))(0, start.length);
  const rated = among.map(one => ({...one, sum: first(one.ids[0])}));
  // Second round: the likeliest beginnings, with the word that follows
  const beginnings = [...new Map(rated.toSorted((a, b) => b.sum - a.sum).map(one => [one.ids[0], one])).keys()].slice(0, FIRST_ROUND);
  const second = await weigh(heard, beginnings.map(id => [...start, id, END]));
  const chances = new Map(beginnings.map((id, n) => [id, second(n, start.length + 1)]));
  const near = rated.filter(one => chances.has(one.ids[0])).map(one => ({...one, sum: one.sum + (one.ids.length > 1 ? chances.get(one.ids[0])(one.ids[1]) : 0)}))
    .sort((a, b) => b.sum - a.sum).slice(0, most);
  const stop = end ? [numbers.get(end)] : [];
  const last = await weigh(heard, near.map(({ids}) => [...start, ...ids, ...stop, END]));
  return near.map(({owners, label, ids}, row) => {
    let sum = 0;
    [...ids, ...stop].forEach((id, n) => { sum += last(row, start.length + n)(id); });
    return {owners, label, ids, sum};
  }).sort((a, b) => b.sum - a.sum).slice(0, 5);
}

// How much worse than the written words a WhatsApp call may fit
const WHATSAPP_IS_NEAR = 18;
const PLAIN_ENDS = [".", " please.", " now."];
const WHATSAPP_ENDS = [" over WhatsApp.", " on WhatsApp.", " through WhatsApp.", " in WhatsApp."];

async function howByWhatsApp(heard, before, people) {
  // How much likelier it is that "over WhatsApp" follows the name than that nothing does. The small model often writes something
  // else there, or leaves it out, and then it would become a phone call.
  const rows = people.slice(0, 2).flatMap(({ids}) => [...PLAIN_ENDS.map(end => ({ids, end: end === "." ? [numbers.get(".")] : numbered(end), isOver: false})), ...WHATSAPP_ENDS.map(end => ({ids, end: numbered(end), isOver: true}))]);
  const chances = await weigh(heard, rows.map(({ids, end}) => [...before, ...ids, ...end, END]));
  const sums = rows.map(({ids, end}, n) => [...ids, ...end, END].reduce((sum, id, at) => sum + chances(n, before.length + at)(id), 0));
  const best = isOver => Math.max(...sums.filter((_, n) => rows[n].isOver === isOver));
  return {by: best(true) - best(false), sum: best(true) + before.reduce((sum, id, at) => sum + chances(0, at)(id), 0)};
}

const CALLS = /^(?:\W*(?:hey|hi|ok|okay)\W+)?(?:\W*[jtgh]\w{2,6}s\b\W*)?(?:please\s+|can you\s+|could you\s+)?(call|phone|ring|dial)\b/i;
// "Hey Jarvis, I want you to call Myra", and what is often written instead of it
const ASKS_TO_CALL = /\b(?:want|wanted|please|place|pleased|can|could|canoe|need|would|like|hey|he|jarvis)\b.*\b(?:call|called|calls|cold|col|cole)\b(?:\W+[\w']+){0,4}\W*$/i;
const CARRIERS = ["I want you to call", "Hey Jarvis, I want you to call", "Jarvis, I want you to call", "Can you call", "Can you please call", "Hey Jarvis, can you call", "Hey Jarvis, can you please call",
  "Please call", "Hey Jarvis, please call", "I want to call", "Hey Jarvis, I want to call", "Could you call"];
const CARRIER_IS_NEAR = -32;
const WRITES = /^\W*(?:send (?:a )?(?:message|whatsapp) to|message|text|what'?s ?(?:up|app|that))\b/i;

// What is asked most, and is short enough to be misheard
const PHRASES = ["What's the time?", "What time is it?", "What's the date today?", "What's the weather today?", "Open WhatsApp.", "Stop."];
const PHRASE_IS_NEAR = 4.5;

async function plainPhrase(heard, ids, isBehindName) {
  // One of these, if it is nearly as likely as the words that were found. Behind the name it is compared with the name in front:
  // "Hey Jarvis" alone was taken for "Stop" otherwise.
  const rows = [ids, ...PHRASES.map(phrase => numbered(isBehindName ? ` Hey Jarvis, ${phrase[0].toLowerCase()}${phrase.slice(1)}` : ` ${phrase}`))];
  const chances = await weigh(heard, rows.map(row => [...row, END]));
  const [free, ...sums] = rows.map((row, n) => row.reduce((sum, id, at) => sum + chances(n, at)(id), 0));
  const best = sums.indexOf(Math.max(...sums));
  return free - sums[best] < PHRASE_IS_NEAR ? PHRASES[best] : "";
}

function louder(sound) {
  // As loud as the model likes it, because somebody may speak from across the room
  const most = sound.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
  const times = Math.min(12, .6 / Math.max(most, .001));
  return times > 1 ? sound.map(value => value * times) : sound;
}

// "play" and "open" behind the name, and how much likelier than nothing at all they have to be
const VERB_IS_NEAR = -6;
// How much likelier the free words may be than one of the list, for each part of its name
const TITLE_IS_NEAR = 2.2;
const APP_IS_NEAR = -14;
const SONG_IS_NEAR = -17;

async function byTitle(heard, sound, isNamed, {text, ids: before}) {
  // "Hey Jarvis, play Kesariya on YouTube" and "open Instagram". Gives back {text, near} or null.
  const name = isNamed ? numbered(" Hey Jarvis,") : [];
  const [play, open] = (isNamed ? [" play", " open"] : [" Play", " Open"]).map(numbered);
  const chance = (await weigh(heard, [[...name, play[0], END]]))(0, name.length);
  const [forPlay, forOpen] = [chance(play[0]), chance(open[0])];
  const isPlay = forPlay >= forOpen;
  const near = Math.max(forPlay, forOpen);
  if (near < (isNamed ? VERB_IS_NEAR : -1.5) && !/^\W*(?:play|open)\b/i.test(text)) return null;
  const start = [...name, ...isPlay ? play : open];
  // Often the words already stand there as they should.
  const free = start.every((id, n) => before[n] === id) ? {text, ids: before} : await write(sound, start, heard);
  const found = await whoIsMeant(heard, start, isPlay ? songs : apps, "", 14);
  if (!found.length) return {text: free.text, near};
  const row = free.ids.slice(0, start.length + 12);
  const chances = await weigh(heard, [[...row, END]]);
  const [best] = found;
  const {ids} = best;
  // The same number of words of both, because the free ones may go on with "on YouTube"
  const freely = row.slice(start.length, start.length + ids.length).reduce((sum, id, n) => sum + chances(0, start.length + n)(id), 0);
  const isIt = freely - best.sum < TITLE_IS_NEAR * ids.length + 1;
  if (!isPlay) {
    // "Open YouTube and play Kesariya": the app is chosen by its sound, then the rest is written from behind it.
    const isApp = isIt || (best.sum > APP_IS_NEAR && best.sum - (found.find(({label}) => label !== best.label)?.sum ?? -99) > 1);
    if (!isApp) return {near, free: free.text, text: free.text};
    const whole = (await write(sound, [...start, ...ids], heard)).text;
    const [, more = ""] = new RegExp(`${best.label}[\\s,.]*(?:and|then|to)\\s+(.{3,})$`, "i").exec(whole) ?? [];
    let text = `${isNamed ? "Hey Jarvis, " : ""}open ${best.label}${more ? ` and ${more}` : ""}`;
    if (/^(?:play|pl)/i.test(more)) {
      const [song] = await whoIsMeant(heard, numbered(`${isNamed ? " Hey Jarvis, open" : " Open"} ${best.label} and play`), songs, "", 14);
      if (song?.sum > SONG_IS_NEAR) text = text.replace(/ and .*/, ` and play ${song.label}`);
    }
    return {near, free: whole, best: `${best.label} ${best.sum.toFixed(1)}`, text};
  }
  return {near, free: free.text, best: `${best.label} ${best.sum.toFixed(1)} against ${freely.toFixed(1)}`,
    text: isIt ? `${isNamed ? "Hey Jarvis, " : ""}${isPlay ? "play" : "open"} ${best.label}${isPlay && /spotify/i.test(free.text) ? " on Spotify" : ""}` : free.text};
}

// "Hey Jarvis, pay 500 rupees to Ankit" comes out as "play 200 rubies to Antique". What is sure is a number, something like
// rupees, and "to"; the person is found among the contacts by the sound, as for a call.
const COUNT = "(?:\\d[\\d,]*|a|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|lakh|and)";
const PAYS = new RegExp(`\\b(${COUNT}(?:[\\s-]+${COUNT})*)\\s*(?:r[uo]+[pb]\\w*|rs\\.?)\\s+(?:to|two|for|through|do)\\b\\s*(.*)$`, "i");

// "They 500 who beats to Ankit": a number, a few words and "to" may be a payment, if "rupees to" fits the sound there.
const MAY_PAY = new RegExp(`^(?:\\W*hey,? jarvis\\W*)?(?:\\w+\\W+){0,2}?(${COUNT}(?:[\\s-]+${COUNT})*)\\s+(?:[\\w']+\\s+){1,3}(?:to|two|do|the)\\b\\s*(.*)$`, "i");
const RUPEES_ARE_NEAR = -9;

async function whomToPay(heard, sound, text, isNamed) {
  if (!PAYS.test(text)) {
    const [, count] = isNamed && MAY_PAY.exec(text) || [];
    if (!count || !/\d|hundred|thousand/i.test(count)) return null;
    const start = numbered(` Hey Jarvis, pay ${count}`);
    const row = [...start, ...numbered(" rupees to")];
    const chances = await weigh(heard, [[...row, END]]);
    if (row.slice(start.length).reduce((sum, id, n) => sum + chances(0, start.length + n)(id), 0) < RUPEES_ARE_NEAR) return null;
    text = `pay ${count} rupees to `;
  }
  // Once more from behind "pay": otherwise a piece of that word becomes a number, and 500 is 2500.
  const again = await write(sound, numbered(" Hey Jarvis, pay"), heard);
  const [, amount, rest] = PAYS.exec(again.text) ?? PAYS.exec(text);
  const isSure = PAYS.exec(text)[1].replace(/\W/g, "") === amount.replace(/\W/g, "");
  if (!amount || !/\d|hundred|thousand|lakh|t(?:en|wenty|hirty)|f(?:orty|ifty|ifteen)|sixty|seventy|eighty|ninety/i.test(amount)) return null;
  const how = amount.trim().replace(/^(?:a|and)\s+(?=\d|one|two|three|four|five|six|seven|eight|nine)/i, "");
  const people = names.length ? (await whoIsMeant(heard, numbered(` Hey Jarvis, pay ${how} rupees to`))).filter(({sum}) => sum > LEAST_LIKELY - 6) : [];
  return {text: `pay ${how} rupees to ${people[0]?.label ?? (rest.replace(/[.!?,]+$/, "").trim() || "somebody")}`, pays: {amount: how, isSure, people}};
}

// Its name and nothing more. Without these to compare with, "Hello Jarvis" fits "Call James" best of all that is known.
const GREETINGS = ["Hey Jarvis", "Hey, Jarvis", "Hi Jarvis", "Hi, Jarvis", "Hello Jarvis", "Hello, Jarvis", "Jarvis", "Okay Jarvis", "Okay, Jarvis", "Hello, hello, Jarvis", "Hello", "Hello, hello"];
// The ear for the name knows "Hey Jarvis" only. Ordinary talk stays below -18 here, and the name with any greeting is mostly above -13.
const NAME_FITS = -13.5;
const ALONE = {named: -13.5, hello: -8.6};
const LONGEST_NAME = 1.85 * RATE;
const LONGEST_HELLO = 1.3 * RATE;
const ONLY_NAME = /^\W*(?:(?:hey|hi|hello|hallo|ok|okay)\b\W*)*(?:[jtdgc]\w{1,5}(?:s|z|se)\b\W*)?$/i;

async function howMuchAGreeting(heard) {
  // sum: the likeliest greeting up to its very end; if an order follows the name, the end is unlikely there. name: how well its
  // name fits the beginning, whatever comes behind.
  const [stop, comma] = [numbers.get("."), numbers.get(",")];
  const rows = GREETINGS.map(words => numbered(` ${words}`));
  const chances = await weigh(heard, rows.map(row => [...row, stop, END]));
  const begun = rows.map((row, n) => row.reduce((sum, id, at) => sum + chances(n, at)(id), 0));
  const sums = rows.map((row, n) => begun[n] + chances(n, row.length)(stop) + chances(n, row.length + 1)(END));
  const best = sums.indexOf(Math.max(...sums));
  return {sum: sums[best], words: GREETINGS[best], name: Math.max(...rows.map((row, n) => GREETINGS[n].endsWith("Jarvis") ? begun[n] + chances(n, row.length)(comma) : -Infinity))};
}

async function isOnlyItsName(greeting, sound, heard, free, isNamed) {
  if (/\bcall|\bstop|\bplay|\bopen/i.test(free)) return false;
  if (!isNamed) return /^Hello/.test(greeting.words) && greeting.sum > ALONE.hello && sound.length < LONGEST_HELLO;
  if (ONLY_NAME.test(free) && sound.length < 1.4 * LONGEST_NAME) return true;
  if (sound.length > LONGEST_NAME || greeting.sum < ALONE.named) return false;
  // "Hey Jarvis, stop" is as short.
  return !await plainPhrase(heard, numbered(" Hey Jarvis,"), true);
}

async function understand(given, isNamed) {
  const began = performance.now();
  const sound = louder(given);
  let {text, ids, heard} = await write(sound);
  // The name was heard for sure, so the rest is written once more from there. Otherwise a misheard name spoils what follows.
  if (sound.length < 9 * RATE) {
    const greeting = await howMuchAGreeting(heard);
    isNamed ||= greeting.name > NAME_FITS;
    if (await isOnlyItsName(greeting, sound, heard, text, isNamed)) {
      return {kind: "said", isGreeting: true, isNamed, text: isNamed ? "Hey Jarvis" : "Hello", seconds: sound.length / RATE, people: [], choice: [], took: Math.round(performance.now() - began)};
    }
  }
  const isName = isNamed && sound.length > 1.2 * RATE;
  if (isName && !/^\W*hey,? jarvis\b/i.test(text)) ({text, ids} = await write(sound, numbered(" Hey Jarvis,"), heard));
  const paid = payment => ({kind: "said", people: [], choice: [], isNamed, seconds: sound.length / RATE, ...payment, took: Math.round(performance.now() - began)});
  const payment = sound.length < 9 * RATE ? await whomToPay(heard, sound, text, isName) : null;
  if (payment) return paid(payment);
  // What plainly begins with "call" needs no look through songs and apps, which costs half a second.
  const isPlainCall = CALLS.test(text) && !choices.length;
  const title = !isPlainCall && sound.length < 9 * RATE && (isName || /^\W*(?:pl|op|o'p)/i.test(text)) ? await byTitle(heard, sound, isName, {text, ids}) : null;
  // "Play 200 rubies to Deepak" is no song.
  const payment2 = title && PAYS.test(title.free ?? "") ? await whomToPay(heard, sound, title.free, isName) : null;
  if (payment2) return paid(payment2);
  const said = {kind: "said", text, seconds: sound.length / RATE, people: [], choice: [], isNamed};
  const call = numbers.get("\u2581Call");
  if (choices.length && sound.length < 3 * RATE) {
    // Jarvis has just asked who of a few is meant.
    const both = [...await whoIsMeant(heard, [], choices), ...await whoIsMeant(heard, [call], choices)];
    said.choice = both.sort((a, b) => b.sum - a.sum).slice(0, 2);
  }
  // "Play" that fits better than "call" isn't a call.
  const isCall = async () => !title || (isName && (await weigh(heard, [[...numbered(" Hey Jarvis,"), numbers.get("\u2581call"), END]]))(0, numbered(" Hey Jarvis,").length)(numbers.get("\u2581call")) > title.near);
  if (title && !choices.length && !await isCall()) return {...said, ...title, took: Math.round(performance.now() - began)};
  if (names.length && sound.length < 7 * RATE) {
    let before = null;
    const found = CALLS.exec(text);
    if (found) {
      // The verb was written, so only the name is still open: "Hey Jarvis, please call Rahul Verma"
      before = numbered(` ${found[0].trim().replace(/^\W+/, "")}`);
      said.isCallWritten = true;
    } else if (isNamed) {
      // "Hey Jarvis, call Myra" in one breath
      const name = numbered(" Hey Jarvis,");
      const small = numbers.get("\u2581call");
      said.near = (await weigh(heard, [[...name, small, END]]))(0, name.length)(small);
      if (said.near > CALL_IS_NEAR) before = [...name, small];
    } else if (isAttended && sound.length < 2.6 * RATE) {
      // "Oh my" and "Go righty" are often "Call Myra" and "Call Vivek".
      said.near = (await weigh(heard, [[call, END]]))(0, 0)(call);
      if (said.near > CALL_IS_NEAR) before = [call];
    }
    if (!before && ASKS_TO_CALL.test(text)) {
      // The words in front are usual ones, so the likeliest of those is taken, however they were written.
      const rows = CARRIERS.map(words => numbered(` ${words}`));
      const chances = await weigh(heard, rows.map(row => [...row, END]));
      const sums = rows.map((row, n) => row.reduce((sum, id, at) => sum + chances(n, at)(id), 0));
      const best = sums.indexOf(Math.max(...sums));
      said.near = 0;
      said.carrier = sums[best];
      if (sums[best] > CARRIER_IS_NEAR) before = rows[best];
    }
    if (before) said.people = (await whoIsMeant(heard, before)).filter(({sum}) => sum + (said.near ?? 0) > LEAST_LIKELY);
    if (said.people.length) said.byWhatsApp = (await howByWhatsApp(heard, before, said.people)).by;
    else if (!before && (isNamed || isAttended) && sound.length > 1.1 * RATE && sound.length < 4 * RATE) {
      // "Goal my Ramotap" was "Call Myra on WhatsApp". It counts if it fits the sound nearly as well as the words that were written.
      const start = /\byou\b/i.test(text) ? numbered(" Can you call") : isName ? numbered(" Hey Jarvis, call") : [call];
      const people = await whoIsMeant(heard, start, names, "");
      if (people.length) {
        const {by, sum} = await howByWhatsApp(heard, start, people);
        const written = await weigh(heard, [[...ids, END]]);
        said.far = [...ids, END].reduce((all, id, at) => all + written(0, at)(id), 0) - sum;
        said.maybe = by;
        if (by > 0 && said.far < WHATSAPP_IS_NEAR) Object.assign(said, {people, byWhatsApp: by});
      }
    }
  }
  if (!said.people.length && names.length && WRITES.test(text)) {
    const start = /^\W*what/i.test(text) ? " WhatsApp" : ` ${WRITES.exec(text)[0].trim().replace(/^\W+/, "")}`;
    said.writesTo = (await whoIsMeant(heard, numbered(start), names, "")).filter(({sum}) => sum > LEAST_LIKELY);
  }
  // "Send hi to Vivek on WhatsApp": the name again by its sound
  const [, sends] = /^(.*\b(?:send|sent|write|message)\b.{1,60}?\bto)\b/i.exec(text) ?? [];
  if (sends && names.length && !said.people.length) {
    const [best, ...others] = await whoIsMeant(heard, numbered(` ${sends.trim()}`), names, "");
    const next = others.find(({label}) => label !== best.label);
    const isClear = best?.sum > -10 && (!next || best.sum - next.sum > 1.6);
    // Where no name is clear, the owner chooses in WhatsApp. A wrong one would be worse.
    said.text = `${isNamed ? "Hey Jarvis, " : ""}${sends.replace(/^.*\b(?=(?:send|sent|write|message)\b)/i, "").replace(/^sent/i, "send")} ${isClear ? best.owners.length === 1 ? best.owners[0] : best.label : "somebody"}${/\b(?:what'?s|app|up)\b/i.test(text.slice(sends.length)) ? " on WhatsApp" : ""}`;
  }
  if (!said.people.length && !said.writesTo?.length && said.text === text && ids.length && sound.length < 2.6 * RATE) said.text = await plainPhrase(heard, ids, isName) || text;
  said.took = Math.round(performance.now() - began);
  return said;
}

// The stream

let rest = new Float32Array();
let [memory, memory2] = [null, null];
let lead = [];
let spoken = [];
let isSpeaking = false;
let quiet = 0;
let loudFor = 0;
let isDeaf = false;
// The last second or so of what was heard while Jarvis was speaking: whoever talks over it began to speak then.
let justNow = [];
const JUST_NOW = .8 * RATE;
let isBegun = false;
// Whether the owner has just been speaking to Jarvis. Only then may words that merely sound like "call" be a call.
let isAttended = false;
let queue = Promise.resolve();
let waiting = 0;
let heardNameAt = -Infinity;

const lengthOf = pieces => pieces.reduce((sum, piece) => sum + piece.length, 0);

function join(pieces) {
  const all = new Float32Array(lengthOf(pieces));
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
  return all;
}

function forget() {
  [lead, spoken, isSpeaking, quiet, loudFor, rest] = [[], [], false, 0, 0, new Float32Array()];
  [memory, memory2] = [null, null];
}

async function take(samples) {
  if (spotter) {
    const sure = await spotter.push(samples);
    if ((sure >= SURE || spotter.short >= SURE_SHORT) && performance.now() - heardNameAt > 2000) {
      heardNameAt = performance.now();
      self.postMessage({kind: "name", isShort: sure < SURE});
    }
  }
  if (isDeaf) {
    justNow.push(samples);
    while (lengthOf(justNow) > JUST_NOW) justNow.shift();
    return;
  }
  rest = join([rest, samples]);
  let at = 0;
  for (; rest.length - at >= STEP; at += STEP) await look(rest.slice(at, at + STEP));
  rest = rest.slice(at);
}

async function look(piece) {
  memory ??= new ort.Tensor("float32", new Float32Array(128), [2, 1, 64]);
  memory2 ??= new ort.Tensor("float32", new Float32Array(128), [2, 1, 64]);
  const answer = await voice.run({x: new ort.Tensor("float32", piece, [1, STEP]), h: memory, c: memory2});
  [memory, memory2] = [answer.new_h, answer.new_c];
  const chance = answer.prob.data[0];
  if (!isSpeaking) {
    lead.push(piece);
    if (lengthOf(lead) > LEAD + loudFor) lead.shift();
    loudFor = chance > SPEAKS ? loudFor + STEP : 0;
    if (loudFor < 2 * STEP) return;
    [isSpeaking, spoken, lead, quiet] = [true, lead, [], 0];
    self.postMessage({kind: "speaking"});
    return;
  }
  spoken.push(piece);
  quiet = chance > STILL_SPEAKS ? 0 : quiet + STEP;
  const length = lengthOf(spoken);
  if (quiet < (length > LONG ? PAUSE_IN_LONG : PAUSE) && length < LONGEST) return;
  const sound = join(spoken);
  const isWords = length - quiet - LEAD >= LEAST;
  const cut = Math.max(0, quiet - .25 * RATE);
  [isSpeaking, spoken, loudFor, quiet] = [false, [], 0, 0];
  if (!isWords) return void self.postMessage({kind: "nothing"});
  self.postMessage({kind: "thinking"});
  const isNamed = heardNameAt > performance.now() - 1000 * length / RATE - 500;
  self.postMessage(await understand(sound.slice(0, sound.length - cut), isNamed));
}

self.onmessage = ({data}) => {
  if (data.kind === "begin") begin(data.folder).catch(error => self.postMessage({kind: "failed", why: String(error?.message ?? error)}));
  else if (data.kind === "names") queue = queue.then(() => { names = learn(data.names); });
  else if (data.kind === "attended") isAttended = data.is;
  else if (data.kind === "choices") queue = queue.then(() => { choices = learn(data.names); });
  else if (data.kind === "deaf") {
    queue = queue.then(() => {
      const begun = justNow;
      isDeaf = data.is;
      forget();
      justNow = [];
      // The owner has talked over Jarvis and made it silent. Their first words aren't lost, and its own stay out.
      if (!isDeaf && data.isInterrupted) [isSpeaking, spoken] = [true, begun];
    });
  } else if (data.kind === "sound") {
    // A slow phone leaves something out rather than fall behind for good.
    if (!isBegun || waiting > 60) return;
    waiting++;
    queue = queue.then(() => take(data.samples)).catch(error => self.postMessage({kind: "stumbled", why: String(error?.message ?? error)})).finally(() => { waiting--; });
  }
};
