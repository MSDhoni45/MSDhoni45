// Puts everything together: what is kept on the device, the ears, the voice, the brain and the page.

import {Alarm} from "./alarm.js";
import {Bar} from "./bar.js";
import {Brain, BUILDING, TOO_LONG_AGO} from "./brain.js";
import {Contacts} from "./contacts.js";
import {drawCore, showLevel, showState} from "./core.js";
import {asItsName, bestOf, FIRST_WORDS, putRight, readWords, withoutClaude, inEnglish, repaired} from "./hearing.js";
import {canPickContacts, isAndroid, isComputer, isFragile, isIOS, isInstalled, isIPhoneApp, thisDevice} from "./device.js";
import {get, make, makeButton} from "./dom.js";
import {hasDevanagari, languageOf} from "./language.js";
import {Listener} from "./listener.js";
import {Looks} from "./looks.js";
import {Memory} from "./memory.js";
import {Panel} from "./panel.js";
import {onPhone, otherHearings, phone} from "./phone.js";
import {watchPresses} from "./press.js";
import {MODELS, STANDARD_MODEL} from "./prices.js";
import {Reminders, whenDue} from "./reminders.js";
import {isRecording} from "./record.js";
import {askForContacts, goTo, offer, placeOf, whomToCall} from "./going.js";
import {askToPay, fromCode, wantsPay} from "./pay.js";
import {canStayOpen, OpenEar} from "./open.js";
import {goToBuilder, goToClaude, isForClaude} from "./builder.js";
import {Brief} from "./brief.js";
import {changed, NEXT_LOOK, writeSite} from "./local.js";
import {asFile, bare, coloursOf, findVideo, linksOf, readSite, songFor} from "./reader.js";
import {clear, onlyCalls, onlyNoise, overWhatsApp, speaksUp} from "./aside.js";
import {isWellKnown, wishIn} from "./wish.js";
import {Studio} from "./studio.js";
import {useStudio} from "./sites.js";
import {chime, unlock} from "./sound.js";
import {SpeechFeed, speakable, splitSentences} from "./speech.js";
import {allTalks, dropTalk, forgetEverything, keepTalk, read, write} from "./store.js";
import {Sites} from "./sites.js";
import {atOnce, contactWords, run, useSites, wantsCall} from "./tools.js";
import {untrusted} from "./prompts.js";
import {Updates, versionOf} from "./updates.js";
import {Screen} from "./view.js";
import {Voice} from "./voice.js";
import {canWake, PhoneWakeEar, WakeEar} from "./wake.js";

const MOST_TALKS = 100;
const NOTHING_HEARD_FOR = 4000;
const EXAMPLES = [
  "Make a website for my shop",
  "Copy the website influnexus.com",
  "WhatsApp Mum that I'm on my way",
  "Play Kesariya",
];

const settings = {
  claudeKey: "", model: STANDARD_MODEL, effort: "low", wakeWord: true, isQuick: false, readAloud: "when_spoken_to", listensAgain: true, elevenKey: "",
  elevenVoice: null, elevenCannotHear: false, isStrongForBig: true, deviceVoices: {}, look: "", lookStays: false, ownWords: FIRST_WORDS, mailApp: "gmail",
  language: navigator.language.startsWith("hi") ? "hi" : "en",
  ...await read("settings", {}),
};
if (!MODELS.some(({id}) => id === settings.model)) settings.model = STANDARD_MODEL;
if (!settings.isQuick) {
  // Who has Jarvis from the time when it was slow gets the quick one, once. A choice of another model stays.
  if (settings.model === "claude-opus-5-6") settings.model = STANDARD_MODEL;
  Object.assign(settings, {effort: "low", isQuick: true});
  write("settings", {...settings, elevenCannotHear: false});
}

function save(changes) {
  Object.assign(settings, changes);
  if ("wakeWord" in changes) phone?.wakeWanted(changes.wakeWord);
  // Whether ElevenLabs can hear is found out afresh each time the app is opened.
  write("settings", {...settings, elevenCannotHear: false});
  refresh();
}

let lastWords = {spoken: false, inHindi: false};
let hintUntil = 0;
let hint = "";
let wasBusy = false;
let installPrompt = null;
// Whether the last conversation and the timers have been read
let isThere = false;

// Speaking and showing

const voice = new Voice({
  settings, onChange: () => { if (wasSpeaking && !voice.isSpeaking && !choosable.length && withoutName < MOST_WITHOUT_NAME) talk(); wasSpeaking = voice.isSpeaking; refresh(); goNow(); listenAgain(); hearAlong(); },
  onProblem: found => screen.addNotice("voice", found),
});
// What Jarvis has said last, to know whether it was a question
let lastSentence = "";
const feed = new SpeechFeed(words => {
  lastSentence = words;
  // While the owner speaks, Jarvis doesn't. If nothing comes of it, it goes on.
  if (listener.isOn) held.push(words);
  else voice.say(words);
});
let held = [];

// What Claude has prepared opens by itself once the reply is over. Only what sends nothing and costs nothing by opening.
const OPENS = new Set(["play_video", "search_in", "open_map", "open_chat", "message", "call", "email", "open_address"]);
let leaving = null;

function opensItself(card, made) {
  // An address could carry something private to a stranger's site, so a long one is shown before.
  if (phone || !(isAndroid || isIOS) || !OPENS.has(made.name) || leaving || (made.name === "open_address" && !/^(?:https:\/\/[^/?#]+(?:\/[^?#]{0,60})?|whatsapp:\/\/send)$/.test(card.button.href))) return false;
  leaving = {card, made};
  return true;
}

function goNow() {
  if (!leaving || isBusy() || listener.isOn || document.hidden) return;
  const mine = leaving;
  if (mine.isGoing) return;
  mine.isGoing = true;
  // Looking for a song takes a second or two. If the owner says something else in the meantime, it is dropped.
  open(mine.card, mine.made, () => leaving === mine).finally(() => { if (leaving === mine) leaving = null; });
}

async function open(card, {name, input}, isWanted = () => true) {
  // The very video instead of a list to choose from
  if (name !== "play_video" || !/results\?/.test(card.button.href)) return leaveFor(card);
  showHint("Finding the song");
  const href = await findVideo(songFor(input.words));
  if (isWanted() && !listener.isOn) leaveFor(href ? {...card, button: {...card.button, href}} : card);
}

let hasListened = false;
let alongFrom = 0;

function hearAlong() {
  // While Jarvis speaks, its ear stays open, and whoever begins to speak is heard from the first word on.
  const isWanted = isBusy() && !listener.isOn && hasListened && settings.wakeWord && !document.hidden && !isRecording() && !get("alarm").open && Date.now() > alongFrom;
  if (!isWanted) return isBusy() && Date.now() > alongFrom && !document.hidden ? undefined : listener.stopOverhearing();
  if (!voice.isSpeaking) return;
  listener.overhear(text => {
    const said = speaksUp(text, voice.words);
    if (!said) return;
    withoutName = 0;
    listener.takeOver({echo: voice.words, hasBegun: true});
    hush();
    showHint(said, true);
  }, () => {
    // No connection for it: the ear for the name takes over for a minute.
    alongFrom = Date.now() + 60_000;
    refresh();
  });
}

const screen = new Screen({
  onAgain: request => brain.ask(request), onPage: page => panel.open(page), onChange: () => refresh(),
  onReadAloud: text => {
    hush();
    const sentences = text.split("\n").flatMap(line => splitSentences(line.replace(/^\s*(?:[-*+•]|\d{1,3}[.)]|#{1,6}|>)\s+/, ""), true)[0]);
    sentences.map(speakable).filter(Boolean).forEach(words => voice.say(words));
  },
});

function hush() {
  lastSentence = "";
  voice.stop();
}

const sayLine = (line, inHindi) => voice.say(inHindi && voice.speaksHindi ? line.hi : line.en);
const isHindi = text => hasDevanagari(text) || languageOf(text) === "hi";

// What Jarvis remembers and reminds of

const memory = new Memory({...await read("memory", {facts: [], next: 1}), keep: kept => write("memory", kept)});

const contacts = new Contacts({people: [], ...await read("contacts", {}), keep: kept => { write("contacts", kept); ears?.know(contacts.everybody); }});

const sites = new Sites({...await read("sites", {}), keep: kept => write("sites", kept)});
useSites(sites);
const studio = new Studio({sites, onChange: () => refresh(), onOther: site => otherLook(site)});
useStudio(site => studio.show(site));
const MAKING = /\b(?:build|make|create|design|redesign|copy|clone|rebuild|code|prepare|want|need|bana|banao|banado|banaiye)\b|बना/i;

const alarm = new Alarm({
  onRing: () => { listener.cancel(); hush(); },
  say: (line, text) => sayLine(line, text ? isHindi(text) : lastWords.inHindi),
  isSpeaking: () => voice.isSpeaking,
});
const reminders = new Reminders({
  ...await read("reminders", {items: [], next: 1}), keep: kept => write("reminders", kept), onChange: () => alarm.draw(),
  onDue: (item, isLate) => {
    if (!isLate) return alarm.ring(item);
    const what = item.kind === "timer" ? `The timer${item.text ? ` "${item.text}"` : ""} was up` : `You wanted to be reminded: "${item.text}"`;
    screen.addNotice(item.id, {text: `While Jarvis was closed or in the background: ${what}, ${whenDue(item.at)}.`});
  },
});

// Thinking

const brain = new Brain({
  settings, memory, screen, feed,
  tools: {
    memory, reminders, contacts, sites, get mailApp() { return settings.mailApp; }, addCard: (card, made) => screen.addCard(card, made), takePhoto: from => bar.pick(from),
    chooseContact: canPickContacts ? chooseContact : null, isStopped: () => brain.isStopped, opensItself, setVoice: readAloud => save({readAloud}), recordingChanged: () => refresh(), showSite: site => studio.show(site),
  },
  calls: {onChange: () => { refresh(); goNow(); hearAlong(); }, sayLine, keep: keepTalk, spent, buttons: () => screen.buttons(),
    onWrites: (tool, json) => studio.write(tool, json), onStep: (doing, what) => studio.step(doing, what), onEnd: endOfBuilding, onText: words => studio.say(words)},
});

// Goes on with the page made last, asks for another one, or is only a question
const GOES_ON = /\b(?:change|make|use|copy|add|remove|replace|put|update|same|lower|raise|increase|decrease|reduce)\b.*\b(?:web ?sites?|pages?|shop|store|photos?|images?|pictures?|design|colou?rs?|rates?|prices?|products?|section|button|header|footer|font|logo)\b/i;
const NEW_ONE = /\b(?:new|another|different|second|next)\s+(?:web ?site|site|page|shop|store|one)\b/i;
const ASKS_SOMETHING = /^\W*(?:what|who|when|where|why|how|which|is|are|does|did)\b/i;
const ABOUT_A_PAGE = /\b(?:prices?|rates?|photos?|images|products?|same|page|site|colou?rs?|section|button|header|footer|menu|font|design|picture|image|change|make|add|remove|logo|text|title|bigger|smaller|darker|lighter|carry on|continue|finish|go on|hero|background|move|replace)\b/i;
const isBuilding = () => brain.isBusy && studio.isRunning;

// Websites

const brief = new Brief({
  onChange: () => refresh(),
  onDone: wish => { buildSite(wish).catch(error => { console.error(error); studio.close(); tellOwner("That didn't work. Please try once more."); }); },
  say(question) {
    // A question aloud, and the ears open for the answer
    attend();
    hush();
    lastWords = {spoken: wasBriefSpoken, inHindi: false};
    lastSentence = question;
    if (wasBriefSpoken && settings.readAloud !== "never" || settings.readAloud === "always") voice.say(question);
  },
});
let wasBriefSpoken = false;
// What Claude is building now, so that it can be built here if Claude can't
let wanted = null;

function tellOwner(words) {
  hush();
  showHint(words);
  if (settings.readAloud !== "never") voice.say(words);
}

function startSite(wish, spoken) {
  wasBriefSpoken = spoken;
  // Whoever has written down everything isn't asked again.
  if (wish.isDetailed && settings.claudeKey && !wish.isCopy) return buildSite({...wish, kind: wish.kind || "service", look: wish.look || "clean"});
  // The website of a company everybody knows is followed in its structure and its feel, under the owner's name. That needs no questions.
  if ((wish.isCopy || wish.isLike) && isWellKnown(wish.address)) {
    const host = new URL(wish.address).host.replace(/^www\./, "");
    if (settings.claudeKey) return buildSite({...wish, isCopy: false, isLike: true, kind: wish.kind || "shop", look: wish.look || "clean", lookSaid: `as close to ${host} as possible, section by section`});
    brief.close();
    tellOwner(`Building it in the style of ${host.split(".")[0]}, sir. You can watch it grow.`);
    return setTimeout(() => goToBuilder(`Make an exact copy of ${host.split(".")[0]} website ${wish.items.length || wish.name ? wish.text.slice(0, 180) : ""}`), 300);
  }
  brief.start(wish);
}

function withPhotos(wish) {
  // The photos apart, and in the products only their short addresses
  const photos = [];
  const items = wish.items.map(item => item.photo?.startsWith("data:") ? {...item, photo: `https://photo.invalid/${photos.push(item.photo)}.jpg`} : item);
  return {plan: {...wish, items}, photos};
}

async function buildSite(wish) {
  if (brain.isBusy) stopEverything();
  studio.close();
  if (wish.isCopy && wish.isExact) return copySite(wish);
  if (!settings.claudeKey) return buildHere(wish);
  const {plan, photos} = withPhotos(wish);
  wanted = wish;
  sites.photosForNext = photos;
  // A fresh conversation is quicker, and has the newest tools.
  brain.startOver();
  const lines = [`Kind: ${plan.kindSaid || plan.kind}`, plan.name && `Name: ${plan.name}`, plan.items.length && `Products or services, all of them, exactly so:\n${plan.items.map(({name, price, photo}) => `- ${name}${price ? `, ₹${price}` : ""}${photo ? `, picture ${photo}` : ""}`).join("\n")}`,
    `Look: ${plan.lookSaid || plan.look}${plan.colour ? `, main colour ${plan.colour}` : ""}`, plan.contact && `Contact: ${plan.contact}. Every product gets a button that writes to it, with the product's name in the message.`,
    plan.isLike && plan.address && `Take the structure and the style of ${plan.address}: call look_at_website first. The name, texts and products are the owner's, not that site's.`].filter(Boolean);
  lastWords = {spoken: wasBriefSpoken, inHindi: false};
  brain.ask({text: plan.text || "Build the website.", photos: [], spoken: wasBriefSpoken, heardAs: "", extra: `The app has asked the owner, and this is settled. Build it now, without asking anything:\n${lines.join("\n")}`, others: [],
    isAloud: settings.readAloud === "always" || (settings.readAloud === "when_spoken_to" && wasBriefSpoken), isBuilding: true, isFirstDraft: true});
  studio.begin();
}

function endOfBuilding(isWhole) {
  const wish = wanted;
  wanted = null;
  studio.end(isWhole);
  if (isWhole) sites.photosForNext = [];
  // Claude couldn't be reached, or there is no credit left: then it is built here, and the message about Claude stays in the conversation.
  else if (wish && !studio.site && !brain.isStopped) setTimeout(() => buildHere(wish, "Claude didn't answer, so I built it myself."), 0);
}

async function buildHere(wish, says = "") {
  let {colour} = wish;
  if (wish.isLike && wish.address && !colour) {
    studio.begin();
    studio.step("Looking at", new URL(wish.address).host);
    const {doc} = await readSite(wish.address).catch(() => ({}));
    if (!studio.isOpen) return;
    const found = doc && coloursOf(doc);
    if (found) colour = [found.theme, ...found.all].find(isStrong) ?? "";
  }
  const {plan, photos} = withPhotos({...wish, colour});
  const site = await studio.play(plan.name || "Your website", writeSite(plan), {photos, brief: plan}, 5);
  if (site) tellOwner(says || `Here is ${plan.name || "your website"}. ${plan.items.some(({photo}) => !photo) && ["shop", "food", "portfolio"].includes(plan.kind) ? "Add a photo of each product with the camera button." : plan.items.length ? "Say what to change, or ask for another look." : `Say "add", a product and its price, or ask for another look.`}`);
}

const isStrong = hex => { const all = [1, 3, 5].map(at => parseInt(hex?.slice(at, at + 2), 16)); return Math.max(...all) - Math.min(...all) > 60; };

async function copySite({address}) {
  const {host} = new URL(address);
  studio.begin();
  studio.step("Reading", host);
  let site;
  try {
    site = await readSite(address);
  } catch (error) {
    studio.close();
    return tellOwner(`I couldn't read ${host}. ${/timed? ?out|abort/i.test(error.message + error.name) ? "It took too long. Please try once more." : error.message}`);
  }
  if (!studio.isOpen) return;
  const made = await studio.play(site.title.slice(0, 60), asFile(site), {doing: `Copying ${host}`, isCopy: true}, 6);
  if (!made) return;
  const count = await copyOtherPages(made, site);
  tellOwner(`That is the copy of ${host.replace(/^www\./, "")}${count ? `, with ${count} more page${count > 1 ? "s" : ""}. The links work` : ""}. ${settings.claudeKey ? "Say what to change." : "Touch Share to keep the file."}`);
}

async function copyOtherPages(made, home) {
  // The other pages of the same site, so that its links lead somewhere. They open in the preview and are in the shared file.
  const all = linksOf(home);
  const pages = [];
  for (let from = 0; from < all.length; from += 2) {
    if (studio.site !== made) break;
    studio.note(`Copying the other pages, ${from + 1} of ${all.length}`);
    await Promise.all(all.slice(from, from + 2).map(async address => {
      try {
        const page = await readSite(address);
        pages.push({address: bare(address), title: page.title, html: await studio.settledApart(asFile(page))});
      } catch {
        // A page that can't be read keeps its link to the real one.
      }
    }));
  }
  if (!pages.length || !sites.find(made.id)) return 0;
  sites.addPages(made, [{address: bare(home.address), title: home.title, html: ""}, ...pages]);
  studio.note("");
  return pages.length;
}

function otherLook(site) {
  if (site.brief) return changeHere(site, {brief: {...site.brief, look: NEXT_LOOK[site.brief.look] ?? "warm", layout: (site.brief.layout ?? 0) + 1, colour: ""}, says: "Here is another look."});
  if (!settings.claudeKey) return tellOwner("Only a website I designed can change its look. This one is a copy.");
  ask("Show me this website in a clearly different design: other colours, letters and arrangement, with the same texts, products and pictures.");
}

function changeHere(site, {brief: plan, says}) {
  studio.show(sites.rewrite(Object.assign(site, {brief: plan, name: plan.name || site.name}), writeSite(plan)));
  tellOwner(says);
}

async function doAtOnce({name, input, says, card, tell, isVideo}, text) {
  hush();
  if (tell) {
    showHint(tell);
    voice.say(tell);
    return true;
  }
  if (!phone && card) {
    if (input.name) contacts.use(input.name);
    // Straight there, without a button. A page may always lead to another page; only WhatsApp and the phone may be refused.
    showHint(says);
    if (name === "call" && input.over === "whatsapp") {
      voice.say(says);
      leaving = {card: card(), made: {name, input}};
    } else if (name === "call") dial(contacts.named(input.name) ?? {name: input.name, numbers: [input.number]});
    else await open(card(), {name, input});
    return true;
  }
  lastWords = {spoken: false, inHindi: false};
  showHint(says);
  if (name === "call") voice.say(says);
  const {text: answer, isError} = await run({name, input: isVideo ? {...input, isVideo} : input}, {isStopped: () => false, addCard() {}, contacts, reminders, mailApp: settings.mailApp, recordingChanged: () => refresh()});
  if (!isError) return true;
  if (/stopped/.test(answer)) showHint("Stopped.");
  return /stopped/.test(answer);
}

// "The second one" is the second, so "one" counts last.
const placeIn = words => words.trim().split(/\s+/).length > 5 ? -1 : /\b(?:third|three|teesra)\b/i.test(words) ? 2 : /\b(?:second|two|other|doosra|dusra)\b/i.test(words) ? 1 : /\b(?:first|one|yes|yeah|yep|sure|ok|okay|haan|han|ji|pehla|right|correct)\b/i.test(words) ? 0 : -1;

// Whom Jarvis has asked about: "Rahul Verma or Rahul Singh?"
let askedAbout = null;

function hearWhom(words) {
  // The answer to that question. Gives back the person, or null.
  const people = askedAbout;
  askedAbout = null;
  if (!people) return null;
  const place = placeIn(words);
  if (people[place]) return people[place];
  const said = wantsCall(words) || words.trim().replace(/[.!?]+$/, "");
  const fits = contacts.find(said).filter(one => people.some(({name}) => name === one.name));
  return fits[0] ?? null;
}

async function allowCalls(called) {
  // The one permission a call needs. As soon as it is there, the call goes on by itself.
  phone.allow("basics");
  for (let n = 0; n < 60; n++) {
    await new Promise(resolve => { setTimeout(resolve, 500); });
    if (JSON.parse(phone.permissions()).calls) return ask(`Call ${called}`, {spoken: true});
  }
}

function callNow(person) {
  const number = person.numbers[0];
  return doAtOnce({name: "call", input: {name: person.name, number}, says: `Calling ${person.name}.`}, "");
}

function helpCall(called, isFromOutside = false) {
  // A call that didn't go by itself: says what is missing, or lets the owner choose. Returns whether that was all.
  if (!called) return false;
  const tell = words => { hush(); showHint(words); voice.say(words); };
  if (!phone && canPickContacts && !isFromOutside && !(contacts.count && contacts.find(called).some(person => person.numbers.length)) && !/\b(?:pizza|taxi|cab|hospital|restaurant|shop|store|hotel|police|ambulance|clinic|doctor|service|bank|nearest|care|support|helpline|office)\b|^[\d\s+-]+$/i.test(called)) {
    return needsContact(called, person => dial(person));
  }
  if (!contacts.count) {
    tell(phone ? "I can't see your contacts yet. Please allow them." : "I don't have your contacts yet. Give them to me once, and I can call anybody by name.");
    panel.open(phone ? "phone" : "contacts");
    phone?.allow("basics");
    return true;
  }
  const sure = contacts.find(called).filter(person => person.numbers.length);
  const found = settings.claudeKey ? sure.filter(person => contacts.isCalled(person, called)) : sure;
  if (!found.length) {
    // A shop or a taxi isn't in the contacts, and Claude can look for its number.
    if (settings.claudeKey) return false;
    tell(`I can't find ${called} in your contacts.`);
    return true;
  }
  const only = contacts.only(called);
  const people = only?.numbers.length ? [only] : found;
  if (phone && !JSON.parse(phone.permissions()).calls) {
    tell(`Please allow phone calls once. Then I call ${called} myself.`);
    allowCalls(called);
    return true;
  }
  if (phone) {
    // Without a touch: whoever is surely meant, or was called last. Otherwise the owner is asked, and just says the name.
    const known = people.filter(({numbers}) => phone.isKnown(numbers[0]));
    const one = known.length === 1 ? known[0] : contacts.lately(known);
    if (one) {
      callNow(one);
      return true;
    }
    if (known.length) {
      askedAbout = known.slice(0, 3);
      lastWords = {spoken: true, inHindi: false};
      const question = `${askedAbout.map(({name}) => name).join(", or ")}?`;
      hush();
      lastSentence = question;
      showHint(question);
      voice.say(question);
      return true;
    }
  }
  if (people.length === 1 && !isFromOutside && !contacts.isSurely(people[0], called)) return askWhom(people);
  if (people.length === 1 && !isFromOutside) {
    dial(people[0]);
    return true;
  }
  tell(people.length > 1 ? `Which ${called} shall I call?` : `Touch the button to call ${people[0].name}.`);
  whomToCall(people, (person, number) => {
    contacts.use(person.name);
    const isAllowed = phone && JSON.parse(phone.permissions()).calls && phone.isKnown(number);
    if (!(isAllowed && phone.call(number))) phone?.open(`tel:${number}`);
  });
  return true;
}

function needsContact(who, act) {
  // Nobody of that name has been given to this page yet. As soon as that is done, it goes on by itself.
  const words = `I don't have ${who} yet. Open your contacts once, mark everybody, and I call them by name from then on.`;
  hush();
  showHint(words);
  voice.say(words);
  askForContacts(who, async () => {
    hush();
    const chosen = await pickContacts();
    const person = contacts.only(who) ?? (chosen.length === 1 ? contacts.named(chosen[0]) : null);
    if (person?.numbers.length) act(person);
    else if (chosen.length) tellOwner(`I have ${chosen.length} contacts now, but no ${who}. Say the name as it stands there.`);
  });
  return true;
}

async function pickContacts() {
  // Gives back the names of whoever was chosen
  try {
    const chosen = (await navigator.contacts.select(["name", "tel"], {multiple: true})).filter(({name, tel}) => name?.[0] && tel?.length);
    contacts.add(chosen.map(({name, tel}) => ({name: name[0], numbers: tel})));
    return chosen.map(({name}) => name[0].replace(/\s+/g, " ").trim().slice(0, 100));
  } catch {
    return [];
  }
}

function helpWhatsAppCall(over) {
  if (!over || contacts.only(over.who)) return false;
  const act = person => doAtOnce(atOnce(`WhatsApp call ${person.name}`, contacts) ?? {tell: `${person.name}'s number has no country code.`}, "");
  const near = contacts.find(over.who).filter(({numbers}) => numbers[0]?.startsWith("+"));
  if (near.length) {
    tellOwner(`Which ${over.who}? ${near.slice(0, 3).map(({name}) => name).join(", or ")}?`);
    return true;
  }
  if (!phone && canPickContacts) return needsContact(over.who, act);
  if (!phone) {
    tellOwner(`I don't have ${over.who} in my contacts. Add them here once, then say it again.`);
    panel.open("contacts");
    return true;
  }
  return false;
}

async function helpPay({who, amount, app, isSure = true}, code) {
  const isId = /^\S+@\S+$/.test(who);
  const name = isId ? "" : contacts.only(who)?.name ?? who.slice(0, 60);
  const isKnown = await askToPay({name, amount, app, id: code?.id ?? (isId ? who : "")});
  const words = `${amount || "How many"} rupees to ${name || who}${isSure ? "." : ". Is that right?"} ${isKnown ? "Choose your payment app, and enter your PIN there." : "I need their UPI ID once."}`;
  showHint(words);
  voice.say(words);
}

async function ask(text, {photos = [], spoken = false, heardAs = "", extra = "", others = []} = {}) {
  held = [];
  leaving = null;
  voice.words = "";
  hintUntil = 0;
  // A new colour with every order, unless the owner keeps one.
  if (!settings.lookStays) looks.next();
  if (brief.isOpen && !extra && !photos.length) {
    wasBriefSpoken = spoken;
    return brief.hear(text);
  }
  if (choosable.length && !extra && answerWhom(text)) return;
  if (brain.isBusy && !isBuilding() && /^\W*(?:(?:hey\W+)?jarvis\W+)?(?:stop|cancel|enough|be quiet|ruk|ruko|bas|chup|रुको|बस)(?:\s+(?:it|please|now|jao))?\W*$/i.test(text)) return stopEverything();
  // Words about the page that was just made belong to it, even if it was closed.
  const lately = !studio.site && !isBuilding() && settings.claudeKey && !ASKS_SOMETHING.test(text) && GOES_ON.test(text) && !NEW_ONE.test(text)
    ? sites.all.find(({at}) => Date.now() - at < TOO_LONG_AGO) : null;
  const wish = !extra && !photos.length && !isBuilding() ? wishIn(text) : null;
  const isAboutThis = (studio.site || lately) && !NEW_ONE.test(text) && /\b(?:same|this|it|its|these|also|and change|rates?|prices?)\b/i.test(text);
  if (wish && !isAboutThis) return startSite(wish, spoken);
  if (lately && (wish || !atOnce(text, contacts))) studio.show(lately);
  if (studio.site?.brief && !extra && photos.length && !settings.claudeKey) {
    // The owner's own photos go to the products: the one that is named, or else one after the other.
    const site = studio.site;
    const addresses = sites.addPhotos(site, photos.map(({data}) => `data:image/jpeg;base64,${data}`));
    const items = site.brief.items.map(item => ({...item}));
    const named = items.find(({name}) => name.toLowerCase().split(/\W+/).some(word => word.length > 3 && text.toLowerCase().includes(word)));
    const open = named ? [named] : items.filter(({photo}) => !photo?.startsWith("https://photo.invalid/"));
    addresses.forEach((photo, n) => {
      if (open[n]) Object.assign(open[n], {photo});
      else items.push({name: `Product ${items.length + 1}`, price: "", photo});
    });
    return changeHere(site, {brief: {...site.brief, items}, says: "Your photos are in."});
  }
  if (studio.site?.brief && !extra && !photos.length && !brain.isBusy) {
    const change = changed(studio.site.brief, text);
    if (change) return changeHere(studio.site, change);
  }
  if (askedAbout) {
    const person = hearWhom(text);
    if (person) return callNow(person);
  }
  // A payment is prepared here, with or without a key. The owner presses the last button.
  const code = fromCode(photos.find(photo => photo.code)?.code ?? "");
  const payment = !extra && !brain.isBusy ? wantsPay(text) : null;
  if (payment || (code && !settings.claudeKey)) return helpPay(payment ?? {who: code.name, amount: code.amount, app: "any"}, code);
  const act = !photos.length && !extra && !isBuilding() ? atOnce(text, contacts) : null;
  if (!act && !photos.length && !extra && helpWhatsAppCall(overWhatsApp(text))) return;
  if (act && await doAtOnce(act, text)) return;
  if (!act && !photos.length && !extra && helpCall(wantsCall(text))) return;
  const codes = photos.map(({code}) => code).filter(Boolean);
  if (codes.length) extra = [extra, untrusted("the QR code in the photo", codes.join("\n"))].filter(Boolean).join("\n");
  if (!settings.claudeKey) {
    const answer = withoutClaude(text, phone);
    if (answer) {
      showHint(answer);
      return voice.say(answer);
    }
    if (studio.site) return tellOwner(`I didn't get that. Try "add silver ring 799", "make it green" or "another look".`);
    if (isForClaude(text)) {
      showHint("Claude is on it.");
      return goToClaude(text);
    }
    if (spoken) voice.say("I heard you, but to answer that I need your Claude key. Please put it in.");
    if (!bar.text) bar.text = text;
    return panel.open("key");
  }
  hush();
  // While a website is being written, the owner's words change it at once: the writing stops, what is there stays, and it goes on.
  const wasBuilding = isBuilding();
  if (wasBuilding && /^\W*(?:stop|cancel|enough|ruk|ruko|bas|रुको|बस)(?:\s+(?:it|please|now|jao))?\W*$/i.test(text)) return stopEverything();
  const draft = wasBuilding ? studio.keepDraft() : null;
  if (wasBuilding) brain.stop();
  const isInterrupted = brain.isBusy && !wasBuilding;
  if (isInterrupted) {
    // The owner doesn't wait for the end of an answer to say more. What was asked isn't lost.
    brain.stop();
    extra = [extra, "The owner spoke while you were still busy with their last message, so that reply was cut off. Take both messages together and do what they want now, unless the new one replaces the old."].filter(Boolean).join("\n");
  }
  const site = draft ?? studio.site;
  if (photos.length && (site || BUILDING.test(text))) {
    const pictures = photos.map(({data}) => `data:image/jpeg;base64,${data}`);
    if (!site) sites.photosForNext = pictures;
    const addresses = site ? sites.addPhotos(site, pictures) : pictures.map((_, n) => `https://photo.invalid/${n + 1}.jpg`);
    extra = [extra, `In a website these photos of the owner's have the addresses ${addresses.join(", ")}, in this order. If they belong on the page, use them there.`].filter(Boolean).join("\n");
  }
  if (site) {
    const isWhole = /<\/html>\s*$/i.test(site.html);
    const note = isWhole ? `The website ${site.id}, "${site.name}", is open on the screen, and the owner sees it. If their words are about it, change it with change_website.`
      : `The website ${site.id}, "${site.name}", is open on the screen, unfinished. The owner watched it grow and has just spoken in the middle. First make the change they ask for in what is there, with change_website, then write only the rest with continue_website. This is what is there so far, to its last character:\n${untrusted(`the unfinished file of ${site.id}`, site.html)}`;
    extra = [extra, note].filter(Boolean).join("\n");
  }
  const isForStudio = Boolean(site) || wasBuilding || (BUILDING.test(text) && MAKING.test(text));
  lastWords = {spoken, inHindi: isHindi(text)};
  const isAloud = settings.readAloud === "always" || (settings.readAloud === "when_spoken_to" && spoken);
  brain.ask({text, photos, spoken, heardAs, extra, others, isAloud, isBuilding: isForStudio && (wasBuilding || !site || BUILDING.test(text) || ABOUT_A_PAGE.test(text))});
  if (wasBuilding || (BUILDING.test(text) && MAKING.test(text)) || (site && ABOUT_A_PAGE.test(text))) studio.begin();
}

async function chooseContact() {
  const chosen = await pickContacts();
  if (!chosen.length) return false;
  const people = chosen.slice(0, 6).map(name => contacts.named(name)).filter(Boolean).map(({name, numbers}) => ({name: [name], tel: numbers}));
  if (chosen.length === 1) contacts.use(chosen[0]);
  ask(chosen.length === 1 ? `I chose ${chosen[0]}.` : `I have given you ${chosen.length} contacts. Find whom I meant with find_contact and go on.`, {extra: contactWords(people)});
  return true;
}

const spending = await read("spending", {month: "", dollars: 0});

function spent(dollars) {
  const month = new Date().toLocaleString("en-GB", {month: "long", year: "numeric"});
  if (dollars !== undefined) {
    Object.assign(spending, {month, dollars: (spending.month === month ? spending.dollars : 0) + dollars});
    write("spending", spending);
  }
  return {month, dollars: spending.month === month ? spending.dollars : 0};
}

// Listening

const listener = new Listener(settings, {
  onChange: refresh, onLevel: showLevel, onWords: words => showHint(words, true),
  // An app's name can still grow, as from "open Google" to "open Google Maps", so only orders with a person or a camera are sure.
  isOrder: words => { const act = atOnce(putRight(words, readWords(settings.ownWords)), contacts); return Boolean(act) && act.name !== "open_app"; },
  onSaid(text, heardAs) {
    hasListened = true;
    const words = readWords(settings.ownWords);
    const all = [text, ...listener.usesPhone ? otherHearings : []].map(one => putRight(one, words));
    const heard = bestOf(all[0], all.slice(1), contacts);
    const best = asItsName(settings.language === "en" ? inEnglish(heard) : heard);
    if (onlyNoise(best)) return nothingCame();
    if (/^\W*(?:(?:hey\W+)?jarvis\W+)?(?:stop|stop it|be quiet|enough|quiet|chup|ruko|ruk jao|bas|रुको|बस)\W*$/i.test(best)) return stopEverything();
    if (onlyCalls(best)) {
      begin(false);
      return showHint("Yes? I'm listening.");
    }
    // What came only from its name being called twice is no request.
    if (/^\W*(?:(?:hey|hi|ok|okay|hello)\W+)?jarvis\W*$/i.test(best)) return begin(false);
    ask(best, {spoken: true, heardAs, others: [...new Set(all)].filter(one => one !== best).slice(0, 3)});
  },
  onProblem: found => screen.addNotice("ear", found),
  onNothing: wasAsked => { if (!wasAsked) showHint("I didn't hear anything."); nothingCame(wasAsked); },
});

function nothingCame(isQuiet = false) {
  // A cough or a "hmm" is no order. What Jarvis still had to say, it says now.
  if (!held.length && !isQuiet) return showHint("I didn't catch that. Say it once more.");
  held.splice(0).forEach(words => voice.say(words));
}

// The ear that needs no touch. For a while after the page was opened, or after the last words, everything that is said is for
// Jarvis. Later only plain orders are, such as "Call Vivek", and whatever follows its name.

const ATTENTIVE_FOR = 600_000;
// By how much the best name has to be better than the next one to be called without asking
const SURELY = .7;
const BARELY = 1.6;
const NOISE = /^\W*(?:(?:oh|ah|um+|uh+|hm+|mm+|yeah|you|so|okay|ok|bye|thank you|thanks|thank you for watching|the|a|i)\W*)*$/i;
let attentiveUntil = 0;
let choosable = [];
let choosableUntil = 0;
// How well a name fitted in trials with real voices: whoever was meant came out at -6.3 or better, everybody else at -6.6 or worse.
const FITS = -6.4;
const AHEAD = 2.5;

// In trials with five voices "over WhatsApp" came out at 5 or better, and a plain call at -19 or worse.
const BY_WHATSAPP = -5;
const isNamedOr = (words, wasNamed) => wasNamed || /\bjarvis\b/i.test(words);

const attend = () => { attentiveUntil = Date.now() + ATTENTIVE_FOR; };

// Orders such as "Call Mum" are heeded for as long as that. Anything else, such as a question, may just as well be talk in the room,
// so it counts only right after "Hey Jarvis" or right after Jarvis has spoken. It never opens another app or costs money otherwise.
const TALKING_FOR = 30_000;
// So many answers may follow each other without the name, or Jarvis would end up in conversation with the room.
const MOST_WITHOUT_NAME = 3;
let withoutName = 0;
let talkingUntil = 0;
let wasSpeaking = false;
let hasBeenOn = false;
const talk = () => { talkingUntil = Date.now() + TALKING_FOR; attend(); };

const ears = new OpenEar({
  onChange: () => {
    // Whoever has just opened Jarvis speaks to it, and not to somebody else.
    if (ears.state === "on" && !hasBeenOn) {
      hasBeenOn = true;
      if (settings.claudeKey) talkingUntil = Date.now() + 15_000;
      withoutName = MOST_WITHOUT_NAME - 1;
      attend();
    }
    refresh();
  },
  onLevel: value => { if (!voice.isSpeaking) showLevel(value); },
  onName(isShort) {
    if (voice.isSpeaking) {
      // "Hey Jarvis" in the middle of an answer: it stops and listens. Its own voice may say "Jarvis" alone.
      if ((isShort && saysItsName()) || panel.isOpen) return;
      hush();
      hailed();
    }
    // No sound here: the owner may be in the middle of "Hey Jarvis, call Myra".
    withoutName = 0;
    talk();
    refresh();
  },
  onLouder() {
    // Somebody is talking over Jarvis. No sound now: their words are being written down already.
    if (panel.isOpen || !voice.isSpeaking) return;
    hushedAt = Date.now();
    hush();
    talk();
    showHint("I'm listening.");
  },
  onSaid: heard => { hearSaid(heard); refresh(); },
});

// Until when words belong to somebody who has just talked over Jarvis
let hushedAt = 0;

function usesOpenEar() {
  return canStayOpen && settings.wakeWord && !settings.elevenKey && settings.language !== "hi" && ears.state !== "failed";
}

function heedAlways() {
  ears.want(usesOpenEar() && !document.hidden && !listener.isOn && !isRecording() && !get("alarm").open);
  ears.beDeaf(voice.isSpeaking || panel.isOpen, Date.now() - hushedAt < 400);
  ears.attend(Date.now() < attentiveUntil);
}

function askWhom(few) {
  // Rather one short question than a call to somebody who wasn't meant
  hush();
  closeGoing();
  choose(few);
  attend();
  const question = few.length === 1 ? `Call ${few[0].name}?` : `${few.map(({name}) => name).join(", or ")}?`;
  lastWords = {spoken: true, inHindi: false};
  lastSentence = question;
  showHint(question);
  voice.say(question);
  whomToCall(few.map(({name, numbers}) => ({name, numbers: numbers.slice(0, 1)})), person => { choose([]); contacts.use(person.name); });
  return true;
}

function answerWhom(words) {
  // The answer to that question. Returns whether it was one. After a while a "yes" in the room is no answer any more.
  const few = choosable;
  const isLate = Date.now() > choosableUntil;
  choose([]);
  closeGoing();
  if (isLate) return false;
  if (/^\W*(?:no|nope|nahi|stop|cancel|nobody|nothing|close|wrong)\b/i.test(words)) {
    showHint("All right. Say the name once more.");
    return true;
  }
  const said = wantsCall(words) || words.trim().replace(/[.!?]+$/, "");
  const named = few.filter(person => contacts.isSurely(person, said));
  const meant = named.length === 1 ? named[0] : few[placeIn(words)];
  if (meant) dial(meant);
  return Boolean(meant);
}

function choose(people) {
  choosable = people;
  choosableUntil = Date.now() + 25_000;
  ears.choose(people.map(({name}) => name));
}

function hailed() {
  withoutName = 0;
  talk();
  chime();
  // The recogniser of an Android phone knows names, songs and Hindi far better than the small one here.
  if (isAndroid && listener.kind === "device" && !listener.isOn) return begin(false);
  showHint("Yes? I'm listening.");
}

function hearSaid({text, people, choice, writesTo = [], pays = null, isNamed: wasNamed = false, isGreeting = false, isCallWritten = false, byWhatsApp = -Infinity}) {
  if (isGreeting) {
    if (!wasNamed && Date.now() >= attentiveUntil) return;
    choose([]);
    closeGoing();
    return hailed();
  }
  let words = repaired(asItsName(putRight(text, readWords(settings.ownWords)).trim()));
  if (Date.now() - hushedAt < 15_000 && onlyCalls(words)) return hailed();
  // "Call Myra over WhatsApp" is no phone call. The name is the one that fits the sound, if there is one.
  const over = overWhatsApp(words);
  if (people.length && byWhatsApp > BY_WHATSAPP && (isNamedOr(words, wasNamed) || Date.now() < attentiveUntil)) {
    // The sound says that "over WhatsApp" came behind the name, whatever was written down. So it never becomes a phone call.
    const owners = people[0].owners.map(name => contacts.named(name)).filter(one => one?.numbers[0]?.startsWith("+"));
    // Myra or Maya? Whoever was called or written to last.
    const near = people.filter(({sum}) => people[0].sum - sum < AHEAD).flatMap(one => one.owners).map(name => contacts.named(name)).filter(one => one?.numbers[0]?.startsWith("+"));
    const person = contacts.lately(near) ?? owners.find(({name}) => name === people[0].label) ?? owners[0];
    if (person) {
      attend();
      closeGoing();
      choose([]);
      return ask(`WhatsApp call ${person.name}`, {spoken: true, heardAs: "English"});
    }
  }
  if (over && (wasNamed || Date.now() < attentiveUntil)) {
    const person = contacts.only(over.who) ?? contacts.named(people[0]?.sum > FITS ? people[0].owners[0] : "");
    attend();
    showHint(words);
    return ask(person ? `WhatsApp ${over.isVideo ? "video " : ""}call ${person.name}` : words, {spoken: true, heardAs: "English"});
  }
  // "Hey char this play Believer" was "Hey Jarvis, play Believer".
  const isHailed = /^\W*(?:hey|hi|h\W{0,2}r)\b.{0,16}?\b(?:play|open|ask|search|navigate)\s/i.test(words);
  const isNamed = wasNamed || isHailed || /\bjarvis\b/i.test(words);
  const isAttentive = isNamed || Date.now() < attentiveUntil;
  const isTalking = isNamed || Date.now() < talkingUntil;
  // An open question doesn't swallow an order: "Hey Jarvis, call Myra" is no answer to "Which website shall I copy?"
  if (brief.isOpen && ((people.length && (isNamed || isCallWritten) && people[0].sum > FITS) || (isNamed && (atOnce(words, contacts) || wantsCall(words))))) brief.close();
  if (brief.isOpen && isAttentive) {
    if (NOISE.test(words) && !/^\W*(?:no|yes|yeah)\b/i.test(words)) return;
    attend();
    showHint(words);
    return brief.hear(words);
  }
  if (choosable.length) {
    const was = choosable;
    if (answerWhom(words)) return;
    const meant = choice[0]?.sum > FITS ? was.find(({name}) => name === choice[0].owners[0]) : null;
    if (meant) return dial(meant);
  }
  // Nobody is called from talk in the room: either Jarvis was spoken to, or the sentence plainly begins with "call".
  if (people.length && (isTalking || (isAttentive && isCallWritten) || (isCallWritten && people[0].sum > FITS))) return callOneOf(people, isNamed || isCallWritten);
  if (writesTo.length && (isTalking || (isAttentive && /^\W*(?:please\s+)?(?:send|message|whatsapp|text|write)\b/i.test(words)))) {
    const [, message] = /\b(?:that|saying|say)\s+(.{2,300})$/is.exec(words) ?? [];
    const person = writesTo[0].owners.map(name => contacts.named(name)).find(one => one?.numbers[0]?.startsWith("+"));
    if (person && message && (!writesTo[1] || writesTo[0].sum - writesTo[1].sum > SURELY)) {
      attend();
      return ask(`WhatsApp ${person.name} saying ${message}`, {spoken: true, heardAs: "English"});
    }
  }
  if (NOISE.test(words)) return;
  closeGoing();
  if (pays && isAttentive) {
    attend();
    const payment = wantsPay(words);
    const [best] = pays.people;
    const next = pays.people.find(({label}) => label !== best.label);
    const isClear = best && (!next || best.sum - next.sum > BARELY);
    if (payment) return helpPay({...payment, who: isClear ? best.owners[0] : payment.who, isSure: isClear && pays.isSure}, null);
  }
  if (isHailed) words = words.replace(/^\W*(?:hey|hi|h\W{0,2}r)\b.{0,16}?\b(?=(?:play|open|ask|search|navigate)\s)/i, "");
  const order = atOnce(words, contacts);
  const isOrder = Boolean(order) || Boolean(wishIn(words)) || Boolean(studio.isOpen && (isTalking || (isAttentive && (ABOUT_A_PAGE.test(words) || (studio.site?.brief && changed(studio.site.brief, words)))))) || Boolean(wantsCall(words)) || Boolean(isAttentive && wantsPay(words.replace(/^\W*(?:h\w*\W+)?[jtgdc]\w*v?[ie]s\b[\s,.!?]*/i, "")));
  // "Play cricket" may be the room. Songs, searches and pages are opened only for somebody who speaks to Jarvis.
  if (!isAttentive && (!isOrder || order?.isLoose || !order)) {
    // It was heard, and the owner sees why nothing happens.
    if (isOrder) showHint(`I heard "${words.slice(0, 60)}". Say "Hey Jarvis" first.`);
    return;
  }
  if (!isTalking && !isOrder) return showHint(`I heard "${words.slice(0, 60)}". To ask me, say "Hey Jarvis" first.`);
  withoutName = isNamed ? 0 : withoutName + 1;
  if (withoutName >= MOST_WITHOUT_NAME) talkingUntil = 0;
  attend();
  // The name is often written wrongly, as "Hey Tarvis". Where the sound said it was the name, it goes.
  const plain = isHailed ? words : words.replace(wasNamed ? /^\W*(?:h\w*\W+)?[jtgdc]\w+\b[\s,.!?]*/i : /^\W*(?:(?:hey|hi|ok|okay|hello)\W+)?jarvis\b[\s,.!?]*/i, "");
  if (!plain) return hailed();
  if (/^\W*(?:stop|be quiet|cancel)\W*$/i.test(plain)) return stopEverything();
  showHint(plain, false);
  if (!settings.claudeKey && !isOrder && !withoutClaude(plain, phone) && !isForClaude(plain)) return showHint(`I heard "${plain}". I don't know that one. Try "Open WhatsApp", "Send hi to Myra" or "Play Kesariya".`);
  ask(plain, {spoken: true, heardAs: "English by a small recogniser that often takes a word for one that sounds like it"});
}

function callOneOf(people, isPlain = true) {
  closeGoing();
  // people: names that fit the sound, the best first. It dials by itself only if one name fits well and no other comes near.
  attend();
  const [best] = people;
  const near = people.filter(({sum}) => best.sum - sum < AHEAD);
  // "Papa" is Papa, even if there is a Papa Singh, too. Only if all have longer names, all of them may be meant.
  const meant = [...new Set(near.flatMap(({owners, label}) => owners.includes(label) ? [label] : owners))]
    .map(name => contacts.named(name)).filter(one => one?.numbers.length);
  if (!meant.length) return showHint("That contact has no number.");
  const isSure = isPlain && best.sum > FITS;
  // Who was called last is only taken where the name itself is clear, such as one of two people called Rahul.
  const lately = isSure && near.every(({label}) => label === best.label) ? contacts.lately(meant) : null;
  if (isSure && (meant.length === 1 || lately)) return dial(lately ?? meant[0]);
  askWhom(meant.slice(0, 3));
}

function leaveFor(card) {
  goTo(card);
  if (/^https?:/.test(placeOf(card.button.href))) return;
  watchLeaving(() => offer(card));
}

function watchLeaving(otherwise) {
  // Some browsers let a page open the phone or WhatsApp only once without a touch. Then one button stands there for a few seconds.
  clearTimeout(backup);
  let hasGone = false;
  const gone = () => { hasGone = true; };
  for (const [where, kind] of [[window, "blur"], [window, "pagehide"], [document, "visibilitychange"]]) where.addEventListener(kind, gone, {once: true});
  backup = setTimeout(() => {
    if (hasGone || document.hidden || !document.hasFocus() || panel.isOpen) return;
    closeGoing();
    otherwise();
    backup = setTimeout(closeGoing, 9000);
  }, 1300);
}

function dial(person) {
  if (!settings.lookStays) looks.next();
  contacts.use(person.name);
  showHint(`Calling ${person.name}`);
  // The iPhone shows only the number, so the name is said, and stays there as long as it asks.
  hintUntil = Date.now() + 20_000;
  if (isIOS) voice.say(`Calling ${person.name}.`);
  goTo({button: {href: `tel:${person.numbers[0]}`}});
  // The iPhone asks "Call ...?" itself. No number is shown beside it.
  watchLeaving(() => offer({title: `Call ${person.name}`, facts: [], button: {label: `Call ${person.name}`, href: `tel:${person.numbers[0]}`}}));
}
let backup = 0;

const closeGoing = () => document.querySelectorAll("dialog.going:not(.brief)").forEach(box => { box.close(); box.remove(); });

const isBusy = () => brain.isBusy || voice.isSpeaking;

const wake = new (phone ? PhoneWakeEar : WakeEar)({onChange: refresh, onName(how) {
  // Jarvis says its own name now and then. Then only the longer "Hey Jarvis" counts.
  if (how === "short" && voice.isSpeaking && saysItsName()) return;
  // The microphone has to be free before the words can be heard.
  if (listener.isOn) return;
  if (panel.isOpen) panel.close();
  if (isBuilding()) hush();
  // What it is working on goes on while the owner speaks. Only their words decide what becomes of it.
  else if (isBusy()) hush();
  wake.want(false);
  if (!phone) chime();
  begin(false);
}});

const saysItsName = () => /jarvis|जार्विस/i.test(voice.words.slice(-300));

function heedTheName() {
  wake.isSpeaking = voice.isSpeaking;
  hasListened ||= listener.state === "open";
  heedAlways();
  if (usesOpenEar()) return wake.want(false);
  // An iPhone makes its voice quiet while a microphone is on, so it doesn't listen for the name while it speaks.
  wake.want(canWake && settings.wakeWord && listener.canHearItsName && (phone || !document.hidden)
    && !listener.isOn && !listener.isOverhearing && !isRecording() && (phone || !panel.isOpen) && !get("alarm").open && (phone || isAndroid || isComputer || !voice.isSpeaking));
}

function stopEverything() {
  held = [];
  leaving = null;
  brain.stop();
  hush();
}

let press = "";

watchPresses({
  canHold: () => listener.canHold && !usesOpenEar(),
  down() {
    if (listener.isOn) press = "finish";
    else {
      // A touch never throws work away: Jarvis falls silent and listens. The square beside the line below stops it.
      press = "talk";
      if (isBusy()) hush();
      begin(true);
    }
  },
  up(wasLong) {
    if (press === "finish" || wasLong) listener.finish();
    else listener.letGoAtOnce();
  },
  tap() {
    // A touch on an iPhone uses Apple's own recogniser, which knows songs and names better than the small one here.
    if (usesOpenEar() && listener.kind !== "device" && ["on", "loading", "starting"].includes(ears.state) && !isBusy()) {
      // It listens anyway. A touch only says that the next words are for Jarvis.
      attend();
      refresh();
    } else if (listener.isOn) listener.finish();
    else if (isBusy() && !isBuilding()) {
      hush();
      if (usesOpenEar() && listener.kind !== "device") hailed();
      else begin(false);
    }
    else {
      hush();
      begin(false);
    }
  },
  escape() {
    listener.cancel();
    stopEverything();
  },
});

function begin(isHeld, wasAsked = false) {
  phone?.hints?.(JSON.stringify([...readWords(settings.ownWords).map(({word}) => word), ...contacts.names(80)].slice(0, 100)));
  screen.removeNotice("ear");
  hintUntil = 0;
  withoutName = wasAsked ? withoutName + 1 : 0;
  listener.start({isHeld, wasAsked});
}

function listenAgain() {
  // Jarvis has just asked something aloud, so the owner can answer without pressing.
  const isOver = !voice.isSpeaking && !brain.isBusy;
  // After a question always, and otherwise a few times, so that a conversation needs no "Jarvis" before every sentence
  const isMyTurn = isOver && lastWords.spoken && lastSentence && (/[?？]["'”’)]*$/.test(lastSentence) || withoutName < MOST_WITHOUT_NAME);
  if (leaving || !isMyTurn || !settings.listensAgain || document.hidden || panel.isOpen || get("alarm").open || !bar.isEmpty) return;
  if (listener.kind === "eleven" || (listener.kind && !isFragile)) {
    lastSentence = "";
    begin(false, true);
  }
}

// The page

const bar = new Bar({
  onSend: (text, photos) => ask(text, {photos}), onStop: stopEverything, onTrouble: text => screen.addNotice("photo", {text}),
});
bar.onChange = refresh;

const looks = new Looks(settings, save);

const panel = new Panel({
  settings, save, looks, memory, contacts, sites, screen, brain, voice, reminders, spent: () => spent(), openTalk: talk => { hush(); brain.open(talk); refresh(); },
  sayTry: words => { hush(); voice.say(words); }, onChange: refresh,
  install: {get prompt() { return installPrompt; }, set prompt(value) { installPrompt = value; }},
  async forgetAll() {
    brain.close();
    listener.cancel();
    hush();
    await forgetEverything();
    location.reload();
  },
});

const TOUCH = isComputer ? "Click" : "Touch";

function wordsFor(state) {
  // The word below the rings, the line below it, and what the button is called
  const press = `${TOUCH} and speak${listener.canHold ? isComputer ? ", or hold the space bar while you speak" : ", or hold while you speak" : ""}`;
  // Safari's own recognition goes deaf beside an ear for the name, so on an iPhone the page never listens for it.
  const isNameless = isFragile && !listener.canHearItsName;
  if (state === "idle" && usesOpenEar()) {
    const isAttentive = Date.now() < attentiveUntil;
    if (ears.state === "on") return [ears.isSpeaking ? "Hearing you" : "Listening", isAttentive ? `Just speak, for example "Call Mum"` : `Say "Call" and a name, or "Jarvis" and anything`, "Talk to Jarvis"];
    if (ears.state === "loading") return ["One moment", "I'm learning to listen. The first time takes about a minute.", "Talk to Jarvis"];
    if (ears.state === "blocked") return ["Ready", "Allow the microphone, or touch the screen once. Then just speak.", "Talk to Jarvis"];
    if (ears.state === "starting") return ["One moment", "The microphone is being switched on", "Talk to Jarvis"];
  }
  return {
    idle: [settings.claudeKey ? "Ready" : "Claude key missing", isNameless ? `Touch the rings and speak. For "Hey Jarvis", see Settings` : !settings.claudeKey ? `Say "${phone ? "Jarvis, call" : "Call"} Mum". For answers, put in your Claude key` : wake.state === "on" ? `Say "Jarvis", or ${TOUCH.toLowerCase()} and speak` : wake.state === "blocked"
      ? `${TOUCH} the screen once, then say "Jarvis"` : listener.kind ? press : "Type below. This browser can't listen by itself.", "Talk to Jarvis"],
    opening: ["One moment", "The microphone is being switched on", "Cancel"],
    listening: ["Listening", listener.isHeld ? "Let go when you have finished" : "I notice when you have finished", "I have finished speaking"],
    thinking: ["Thinking", `${TOUCH} and speak if you want to add something`, "Talk to Jarvis"],
    speaking: ["Speaking", `${listener.isOverhearing ? `Just speak, or ${TOUCH.toLowerCase()},` : (usesOpenEar() && ears.state === "on") || wake.state === "on" ? `Say "Hey Jarvis" or ${TOUCH.toLowerCase()}` : TOUCH} to interrupt me`, "Interrupt Jarvis"],
    offline: ["No connection", "You can read here. I can answer when it is back.", "Talk to Jarvis"],
  }[state];
}

function showHint(words, isHeard = false) {
  // For a few seconds, or, for what has been heard so far, until the next one
  if (!words) return;
  hint = words;
  hintUntil = isHeard ? Infinity : Date.now() + NOTHING_HEARD_FOR;
  if (!isHeard) setTimeout(refresh, NOTHING_HEARD_FOR + 50);
  refresh();
}

function refresh() {
  // Whoever begins to type before the last conversation is there would lose either of them.
  if (!isThere) return;
  heedTheName();
  const state = listener.state === "open" ? "listening" : listener.isOn ? "opening"
    : voice.isSpeaking ? "speaking" : brain.isBusy ? "thinking" : navigator.onLine === false ? "offline" : "idle";
  if (state !== "listening" && hintUntil === Infinity) hintUntil = 0;
  const [word, plainLine, name] = wordsFor(state);
  const line = isBuilding() && !listener.isOn ? `${wake.state === "on" ? "Say \"Jarvis\", or touch" : TOUCH}, and tell me a change` : plainLine;
  showState(state === "idle" && ears.isSpeaking ? "listening" : state);
  arrange();
  if (get("state").textContent !== word) get("state").textContent = word;
  const isHint = Date.now() < hintUntil;
  get("hint").textContent = isHint ? hint : line;
  get("hint").classList.toggle("heard", isHint && hintUntil === Infinity);
  get("ring").setAttribute("aria-label", name);
  document.body.dataset.ear = listener.state === "open" ? "on" : "off";

  const canStop = isBusy() && bar.isEmpty;
  get("stop").hidden = !canStop;
  get("send").hidden = canStop;
  const isQuiet = settings.readAloud === "never";
  get("sound").setAttribute("aria-pressed", String(!isQuiet));
  get("sound").querySelector("use").setAttribute("href", isQuiet ? "#i-quiet" : "#i-speaker");
  const usesDevice = listener.kind === "device";
  get("language").hidden = !usesDevice && !canStayOpen;
  get("language").textContent = settings.language === "hi" ? "मैं हिन्दी सुन रहा हूँ" : "Listening for English";
  get("language").lang = settings.language;

  // The rings follow Jarvis's own voice, too.
  if (voice.isSpeaking && !isFollowingVoice) followVoice();
  if (wasBusy && !isBusy()) updateIfIdle();
  wasBusy = isBusy();
}

let isFollowingVoice = false;

function followVoice() {
  isFollowingVoice = voice.isSpeaking;
  if (!isFollowingVoice || document.hidden) {
    isFollowingVoice = false;
    if (!listener.isOn) showLevel(0);
    return;
  }
  showLevel(voice.level());
  requestAnimationFrame(followVoice);
}

const updates = new Updates(updateIfIdle);

function updateIfIdle() {
  // A new version takes over when nothing is going on that loading the page again could disturb.
  const isIdle = !isBusy() && !listener.isOn && !panel.isOpen && bar.isEmpty && !screen.hasCards && !get("alarm").open;
  if (updates.isWaiting && isIdle) updates.install();
}

function welcome() {
  const hour = new Date().getHours();
  get("greeting").textContent = `Good ${hour < 5 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}.`;
  get("advice").textContent = settings.claudeKey ? "Try one of these, or ask anything." : phone ? "I'm Jarvis. I can call people for you now. To answer questions I need your own Claude key." : "I'm Jarvis. Say \"Call Mum\", \"Play Kesariya\" or \"Make a website for my shop\". Questions open in your own Claude, until you put in a key.";
}

function start() {
  drawCore();
  // So that a picture of the screen tells which version it shows
  versionOf().then(number => { if (number) get("welcome").append(make("p", "small", `Version ${number.split("-")[0]}`)); });
  looks.start();
  welcome();
  for (const example of EXAMPLES) {
    const line = make("li");
    line.append(makeButton("", example, () => ask(example)));
    if (isHindi(example)) line.lang = "hi-Latn";
    get("examples").append(line);
  }
  get("new").addEventListener("click", () => { hush(); brief.close(); brain.startOver(); studio.close(); welcome(); refresh(); bar.refresh(); });
  get("sound").addEventListener("click", () => {
    hush();
    save({readAloud: settings.readAloud === "never" ? "when_spoken_to" : "never"});
    showHint(settings.readAloud === "never" ? "Answers stay on the screen." : "When you speak, I answer aloud.");
  });
  get("settings").addEventListener("click", () => panel.open("menu"));
  get("language").addEventListener("click", () => save({language: settings.language === "hi" ? "en" : "hi"}));

  // Phones let a page make sound only after a touch, and only from inside that touch.
  let isUnlocked = false;
  for (const kind of ["touchend", "click", "keydown"]) {
    document.addEventListener(kind, () => {
      // The app for the iPhone makes all sounds itself, and a second player would take its microphone away.
      if (!isIPhoneApp) unlock();
      if (!isUnlocked && !listener.isOn) voice.unlock();
      isUnlocked = true;
      wake.touched();
      ears.touched();
    }, {capture: true, passive: true});
  }

  for (const kind of ["online", "offline"]) window.addEventListener(kind, refresh);
  get("install").hidden = isInstalled;
  get("install").textContent = `Install on this ${thisDevice}`;
  get("install").addEventListener("click", () => panel.open("install"));
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    // Whoever is reading the steps by hand doesn't need them any more.
    panel.refresh("install");
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    get("install").hidden = true;
  });
  document.addEventListener("visibilitychange", () => {
    // Nobody wants a microphone that stays on in a pocket.
    if (document.hidden) {
      if (!isIPhoneApp) listener.cancel();
      heedTheName();
    }
    else {
      attend();
      welcome();
      fitIn();
      refresh();
      updateIfIdle();
    }
  });
  // The keyboard of an iPhone lies on top of the page, so the page has to end above it.
  window.visualViewport?.addEventListener("resize", fitIn);
  for (const kind of ["focus", "blur"]) get("say").addEventListener(kind, arrange);
  fitIn();
}

const room = {isWide: false, high: 50};               // how high the page is, in letters, as everything on it

const view = document.querySelector("meta[name=viewport]");
const ownView = view.content;
let isPuttingBack = false;

function putBack() {
  if (isPuttingBack || isComputer) return;
  isPuttingBack = true;
  view.content = `${ownView}, maximum-scale=1`;
  setTimeout(() => {
    view.content = ownView;
    window.scrollTo(0, 0);
    isPuttingBack = false;
  }, 400);
}

function fitIn() {
  // On a phone two fingers enlarge the page only by accident, and its edge stays cut off. So it is put back.
  const {height, width, scale} = window.visualViewport ?? {};
  if (!height) return;
  if (scale > 1.01) return putBack();
  const page = document.documentElement;
  page.style.setProperty("--seen", `${Math.round(height)}px`);
  page.style.fontSize = "";
  const chosen = parseFloat(getComputedStyle(page).fontSize);
  const letters = Math.min(chosen, 34, width / 11.5);  // twice the usual size; larger ones leave no room for a whole word
  if (letters < chosen) page.style.fontSize = `${letters}px`;
  room.isWide = width / height >= 4 / 3;
  room.high = height / letters;
  arrange();
  window.scrollTo(0, 0);
}

function arrange() {
  const least = room.isWide ? 15.6 : 20.6;
  document.body.classList.toggle("low", studio.isOpen || room.high < (room.isWide ? least : screen.hasCards ? 58 : 30));
  document.body.classList.toggle("lowest", room.high < least && document.activeElement === get("say"));
}

function saidOutside() {
  // What an iPhone shortcut has written down after "Hey Jarvis": the address ends in #say= and the words.
  const [, words = ""] = /^#say=(.{1,600})$/s.exec(location.hash) ?? [];
  try {
    return decodeURIComponent(words.replace(/\+/g, " ")).trim();
  } catch {
    return "";
  }
}

function takeOrder(said) {
  const words = asItsName(said);
  // Any site could lead to such an address, so only a call goes on by itself, and it still needs a touch on its button.
  // Everything else waits in the line until the owner sends it.
  if (panel.isOpen) panel.close();
  if (!phone && wantsCall(words)) return helpCall(wantsCall(words), true);
  // A song, an app, a search or a new page does no harm, so it goes at once. With a key, words cost money, so they wait.
  const order = atOnce(words, contacts);
  if (order?.isLoose || (!settings.claudeKey && isForClaude(words))) return ask(words, {spoken: true});
  bar.text = words;
  showHint("Touch the arrow to send it.");
}

window.addEventListener("hashchange", () => {
  const words = isThere ? saidOutside() : "";
  if (!words) return;
  history.replaceState(null, "", location.pathname);
  takeOrder(words);
});

async function takeUp() {
  // The conversation goes on where it was, if that isn't long ago. Of the older ones the last hundred stay.
  const talks = await allTalks();
  const [last] = talks;
  if (last && Date.now() - last.changed < TOO_LONG_AGO) brain.open(last);
  for (const talk of talks.slice(MOST_TALKS)) dropTalk(talk.id);
}

if (window !== window.top) {
  // Another site could lay its own buttons over this page.
  document.body.replaceChildren("Jarvis can't be shown inside another page.");
} else {
  start();
  await takeUp();
  alarm.watch(reminders);
  isThere = true;
  attend();
  ears.know(contacts.everybody);
  reminders.look();
  bar.refresh();
  refresh();
  updates.start();
  // Whoever comes from the page for all devices wants to install it.
  const wantsInstall = location.hash === "#install" && !isInstalled;
  const order = saidOutside();
  if (location.hash) history.replaceState(null, "", location.pathname);
  const allowed = phone ? JSON.parse(phone.permissions()) : {};
  const isHeld = Boolean(phone) && !isIPhoneApp && isAndroid && !(allowed.front && allowed.unlimited);
  if (order) takeOrder(order);
  else if (wantsInstall) panel.open("install");
  else if (phone && (!settings.hasSeenPhone || isHeld && !settings.hasSeenAlways)) {
    save({hasSeenPhone: true, hasSeenAlways: true});
    panel.open("phone");
  } else if (!phone && !contacts.count && !settings.hasSeenContacts && (settings.claudeKey || settings.hasSeenKey || isInstalled)) {
    save({hasSeenContacts: true});
    panel.open("contacts");
  } else if (!settings.claudeKey && !settings.hasSeenKey) {
    // Only once: calls and other plain orders go without a key, and a page in front of them every time is in the way.
    save({hasSeenKey: true});
    panel.open("key");
  }
  else if (isFragile && !usesOpenEar() && !listener.canHearItsName && !settings.hasSeenAlways) {
    save({hasSeenAlways: true});
    panel.open("always");
  }
  if (phone) {
    phone.wakeWanted(settings.wakeWord);
    onPhone("photo", data => {
      // A picture that another app has shared to Jarvis, such as a QR code from WhatsApp
      const bytes = Uint8Array.from(atob(data), sign => sign.charCodeAt(0));
      bar.addPhotos([new File([bytes], "shared.jpg", {type: "image/jpeg"})]);
      showHint("Your picture is here. Say or type what to do with it.");
    });
    onPhone("wakeOff", () => save({wakeWord: false}));
    onPhone("level", value => { if (listener.isOn) showLevel(Number(value)); });
    const readContacts = () => {
      const people = JSON.parse(phone.contacts());
      if (people.length) contacts.replace(people);
      panel.refresh("phone");
    };
    onPhone("permissions", readContacts);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) readContacts(); });
    readContacts();
    phone.ready();
  }
}
