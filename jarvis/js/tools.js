// What Claude can do on this device. Each tool says what it is for, what stands in the list of steps, and what it does.
// One with a card puts a button on the screen instead of doing something itself.
//
// The app hands in what the tools work with: memory, reminders, addCard(card, {name, input}), takePhoto(from),
// chooseContact(), setVoice(when).

import {
  calendarCard, callCard, contactCard, emailCard, mapCard, messageCard, NotPossible, openCard, photoCard, SEARCH_PLACES,
  searchCard, textCard, tidyNumber,
} from "./actions.js";
import {battery, canPickContacts, deviceName, isComputer, isIPhoneApp, thisDevice, zone} from "./device.js";
import {goesAhead} from "./going.js";
import {NotRemembered} from "./memory.js";
import {isMacApp, phone, sentByPhone} from "./phone.js";
import {untrusted} from "./prompts.js";
import {timeLeft, whenDue} from "./reminders.js";

const LONGEST_TIMER = 24 * 3600;
const PLACE_SECONDS = 12;

class Refused extends Error {}

const text = description => ({type: "string", description});

const TOOLS = [
  {
    name: "open_address",
    description: "Opens a web page whose address you know, such as a shop, a timetable or a page you found. For looking "
      + "something up in Google, YouTube and the like use search_in, for places open_map.",
    input: {address: text("The whole address, beginning with https://"), name: text("What the page is, in two or three words")},
    needs: ["address", "name"],
    label: input => ["Preparing a page", input.name],
    card: input => openCard(input),
  },
  {
    name: "search_in",
    description: "Shows the results for some words in Google, YouTube or another site or its app. Use it when the owner "
      + "wants to see or choose something there, such as a video, a song or a picture. To find something out yourself, use "
      + "web_search.",
    input: {where: {type: "string", enum: SEARCH_PLACES}, words: text("What to search for")},
    needs: ["where", "words"],
    label: input => ["Preparing a search", input.words],
    card: input => searchCard(input),
  },
  {
    name: "open_map",
    description: "Shows a place on the map of this device, or the way there.",
    input: {
      place: text("An address, the name of a place, or what to look for, such as \"pharmacy\""),
      directions: {type: "boolean", description: "true for the way there, false for the place alone"},
      from: text("Where the way begins, if not where the owner is"),
      by: {type: "string", enum: ["driving", "walking", "transit", "cycling"]},
    },
    needs: ["place", "directions"],
    label: input => ["Preparing the map", input.place],
    card: input => mapCard(input),
  },
  {
    name: "call",
    description: "Puts a button on the screen that calls a number.",
    input: {number: text("The number, best with + and the country code"), name: text("Whose number it is")},
    needs: ["number"],
    label: input => ["Preparing a call", input.name ?? input.number],
    card: input => callCard(input),
  },
  {
    name: "message",
    description: "Puts a button on the screen that opens WhatsApp or the app for text messages with the words filled in. "
      + "The owner presses send there. Without a number the owner chooses the person there.",
    input: {
      app: {type: "string", enum: ["whatsapp", "sms"], description: "whatsapp unless the owner asks for a text message"},
      number: text("With + and the country code, such as +919876543210. Leave it out if you don't know it."),
      name: text("Who it is for"),
      text: text("The whole message, as the owner would write it"),
    },
    needs: ["app", "text"],
    label: input => ["Preparing a message", input.name ?? input.number ?? ""],
    card: input => messageCard(input),
  },
  {
    name: "email",
    description: "Puts a button on the screen that opens a filled-in draft in the mail app. The owner presses send there.",
    input: {
      to: text("One or more addresses with commas between them. Leave it out if you don't know it."),
      cc: text("Who gets a copy"),
      subject: text("The subject line"),
      text: text("The whole email"),
    },
    needs: ["subject", "text"],
    label: input => ["Preparing an email", input.subject],
    card: input => emailCard(input),
  },
  {
    name: "add_to_calendar",
    description: "Puts a button on the screen that hands an entry over to the calendar. The owner saves it there. Unlike a "
      + "reminder here, it also rings when this app is closed.",
    input: {
      title: text("What it is"),
      start: text("Local time, such as 2027-01-15T17:30, or only the day for all day: 2027-01-15"),
      end: text("In the same form. Without it: one hour, or that one day."),
      place: text("Where it is"),
      notes: text("Anything else worth having there"),
      alarm: {type: "integer", description: "How many minutes before the beginning it rings. 0: when it begins."},
    },
    needs: ["title", "start"],
    label: input => ["Preparing a calendar entry", input.title],
    card: input => calendarCard(entryFrom(input)),
  },
  {
    name: "hand_over",
    description: "Hands a text over to another app, or to the clipboard, with a button on the screen. For notes, lists, "
      + "translations and the like that the owner wants to use elsewhere.",
    input: {text: text("The text itself"), how: {type: "string", enum: ["share", "copy"]}, title: text("What it is, in a few words")},
    needs: ["text", "how"],
    label: input => ["Preparing your text", input.title ?? ""],
    card: input => textCard(input),
  },
  {
    name: "ask_for_photo",
    description: "Puts a button on the screen with which the owner takes or picks a photo for you. It comes as their next "
      + "message. Use it when you need to see something: a letter, a sign, a plant, an error on another screen.",
    input: {why: text("What to show, in a few words, such as \"the letter\"")},
    needs: ["why"],
    label: input => ["Asking for a photo", input.why],
    card: ({why}, app) => photoCard(why, app.takePhoto),
    isForNow: true,
  },
  {
    name: "set_timer",
    description: "Starts a timer. It counts down on the screen and rings, but only while this app stays open.",
    input: {seconds: {type: "integer", description: "How long, in seconds"}, label: text("What it is for, in the owner's language")},
    needs: ["seconds"],
    label: input => ["Setting a timer", input.label ?? ""],
    run: ({seconds, label = ""}, app) => {
      if (seconds < 1 || seconds > LONGEST_TIMER) throw new Refused("A timer runs from 1 second to 24 hours. For later, use set_reminder.");
      const item = app.reminders.add("timer", label.trim(), Date.now() + seconds * 1000);
      return `Timer ${item.id} runs and rings at ${whenDue(item.at)}, if this app stays open on the screen.`;
    },
  },
  {
    name: "set_reminder",
    description: "Reminds the owner at a time. It rings only while this app is open on the screen; what was missed is "
      + "shown the next time it is opened. For anything important or more than about an hour away, use add_to_calendar as "
      + "well, with alarm.",
    input: {at: text("Local time, such as 2027-01-15T17:30"), text: text("What to remind of, in the owner's language and full spelling")},
    needs: ["at", "text"],
    label: input => ["Setting a reminder", input.text],
    run: (input, app) => {
      const {time, isDay} = timeFrom(input.at, "at");
      if (isDay) throw new Refused("A reminder needs a time, too, such as 2027-01-15T09:00.");
      if (time <= Date.now()) throw new Refused(`${input.at} is over already. Look at the time in the context block.`);
      const item = app.reminders.add("reminder", input.text.trim(), time);
      return `Reminder ${item.id} is set for ${whenDue(item.at)}. It rings only if this app is open on the screen then.`;
    },
  },
  {
    name: "list_reminders",
    description: "Lists the timers and reminders that are still to come, with their ids.",
    input: {},
    needs: [],
    label: () => ["Looking at the reminders", ""],
    run: (_, app) => app.reminders.all.map(({id, kind, text: words, at}) =>
      `${id}: ${kind}${words ? ` "${words}"` : ""}, ${kind === "timer" ? `${timeLeft(at)} left` : whenDue(at)}`).join("\n")
      || "There are none.",
  },
  {
    name: "cancel_reminder",
    description: "Takes a timer or a reminder away.",
    input: {id: text("Its id, such as r3")},
    needs: ["id"],
    label: () => ["Taking a reminder away", ""],
    run: ({id}, app) => {
      const item = app.reminders.remove(id);
      if (!item) throw new Refused(`There is no reminder ${id}. list_reminders shows the ids.`);
      return `Gone: ${item.text || "the timer"}.`;
    },
  },
  {
    name: "remember",
    description: "Remembers one short, lasting fact for all later conversations, such as a name, a phone number, an "
      + "address or a preference. Never passwords, keys or card numbers.",
    input: {fact: text("One sentence in English")},
    needs: ["fact"],
    label: input => ["Remembering", input.fact],
    run: ({fact}, app) => `Remembered as ${app.memory.add(fact).id}.`,
  },
  {
    name: "forget",
    description: "Forgets a remembered fact.",
    input: {id: text("Its id, such as m3")},
    needs: ["id"],
    label: () => ["Forgetting", ""],
    run: ({id}, app) => {
      const fact = app.memory.remove(id);
      if (!fact) throw new Refused(`There is no fact ${id}.`);
      return `Forgotten: ${fact.text}`;
    },
  },
  {
    name: "device_status",
    description: "Tells the battery, if the browser knows it, and whether there is a connection.",
    input: {},
    needs: [],
    label: () => [`Looking at this ${thisDevice}`, ""],
    run: async () => {
      const power = await battery();
      return [
        power ? `Battery: ${power.percent}%, ${power.charging ? "charging" : "not charging"}.`
          : `The browser of this ${deviceName} doesn't tell a web page about the battery.`,
        `Connection: ${navigator.onLine ? "there is one" : "none"}.`, `Time zone: ${zone()}.`,
      ].join("\n");
    },
  },
  {
    name: "where_am_i",
    description: "Tells where the device is, as latitude and longitude. The device asks the owner the first time.",
    input: {},
    needs: [],
    label: () => ["Finding out where you are", ""],
    run: whereItIs,
  },
  {
    name: "find_contact",
    description: "Looks a person up in the contacts the owner has given you, and returns the names and whole numbers that fit. "
      + "Use it before every call or message to somebody by name.",
    input: {name: text("The name as the owner said it, such as \"Vivek\" or \"Mum\"")},
    needs: ["name"],
    label: input => ["Looking up", input.name],
    run: ({name}, app) => {
      if (!app.contacts.count) {
        return "The owner hasn't given you the contacts yet. Say once that it takes a minute: the settings at the top right, then "
          + `${phone ? `This ${thisDevice}` : "Contacts"}. Until then use a remembered number, or a message without a number.`;
      }
      const found = app.contacts.find(name);
      return found.length ? contactWords(found.map(person => ({name: [person.name], tel: person.numbers})))
        : `Nobody in the contacts is called something like "${name}".`;
    },
  },
  ...(canPickContacts ? [{
    name: "pick_contact",
    description: "Puts a button on the screen with which the owner chooses a person from the contacts. The name and the "
      + "numbers come as the next message.",
    input: {why: text("Whom to choose, such as \"Mum\"")},
    needs: ["why"],
    label: input => ["Asking for a contact", input.why],
    card: ({why}, app) => contactCard(why, app.chooseContact),
    isForNow: true,
  }] : []),
  {
    name: "set_voice",
    description: "Decides whether your answers are read aloud: \"always\", \"when_spoken_to\", which means only when the "
      + "owner has spoken, or \"never\".",
    input: {when: {type: "string", enum: ["always", "when_spoken_to", "never"]}},
    needs: ["when"],
    label: () => ["Changing the voice", ""],
    run: ({when}, app) => {
      app.setVoice(when);
      return `Set to ${when}. It counts from the next answer on.`;
    },
  },
];

// What only the Android app can do

const PHONE_TOOLS = [
  {
    name: "open_app",
    description: "Opens an app on the phone by its name, such as WhatsApp, Instagram, Camera or YouTube. It opens at once.",
    input: {name: text("The name as it stands below its icon")},
    needs: ["name"],
    label: input => ["Opening an app", input.name],
    run: ({name}) => {
      const found = phone.openApp(name);
      if (!found.startsWith("?")) return `${found} is open now.`;
      throw new Refused(found === "?" ? `There is no app called something like "${name}".` : `Not opened. These come close: ${found.slice(1)}. Use the whole name.`);
    },
  },
  {
    name: "set_clock",
    description: "Sets an alarm or a timer in the clock app of the phone. It rings also when this app is closed, so prefer it to "
      + "set_timer and, for times within the next 24 hours, to set_reminder.",
    input: {
      kind: {type: "string", enum: ["alarm", "timer"]}, time: text("For an alarm: local time as 24 hours, such as 06:30"),
      seconds: {type: "integer", description: "For a timer: how long"}, label: text("What it is for, in a few words"),
    },
    needs: ["kind"],
    label: input => [input.kind === "alarm" ? "Setting an alarm" : "Setting a timer", input.time ?? input.label ?? ""],
    run: ({kind, time = "", seconds = 0, label = ""}) => {
      const [, hour, minute] = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time) ?? [];
      if (kind === "alarm" && !hour) throw new Refused("time must be like 06:30.");
      if (kind === "timer" && (seconds < 1 || seconds > LONGEST_TIMER)) throw new Refused("seconds must be from 1 to 86400.");
      if (!(kind === "alarm" ? phone.alarm(Number(hour), Number(minute), label) : phone.timer(seconds, label))) throw new Refused("The clock app didn't take it.");
      return kind === "alarm" ? `The clock app has the alarm for the next ${time}.` : "The timer runs in the clock app.";
    },
  },
  {
    name: "play_music",
    description: "Plays a song, an artist or a kind of music in the music app of the phone. For a video use search_in with youtube.",
    input: {words: text("What to play")},
    needs: ["words"],
    label: input => ["Playing", input.words],
    run: ({words}) => {
      if (!phone.play(words)) throw new Refused("No music app on this phone takes that. Use search_in with youtube.");
      return "Handed to the music app. Some apps play it at once, others show it first.";
    },
  },
  {
    name: "phone_switch",
    description: "Switches the torch, sets how loud music and voices are, or opens a page of the phone's settings. Wi-Fi and "
      + "Bluetooth can only be switched by the owner on their page.",
    input: {
      what: {type: "string", enum: ["torch_on", "torch_off", "volume", "wifi", "bluetooth", "sound", "display", "battery", "settings"]},
      percent: {type: "integer", description: "For volume: from 0 to 100"},
    },
    needs: ["what"],
    label: input => ["Changing the phone", input.what.replace("_", " ")],
    run: ({what, percent}) => {
      if (what === "volume" && percent === undefined) throw new Refused("percent is missing.");
      const isDone = what.startsWith("torch") ? phone.torch(what === "torch_on") : what === "volume" ? phone.volume(percent) : phone.settingsPage(what);
      if (!isDone) throw new Refused("The phone didn't do it.");
      return what.startsWith("torch") || what === "volume" ? "Done." : "The page is open. The owner touches the switch there.";
    },
  },
];
PHONE_TOOLS.push(
  {
    name: "read_notifications",
    description: "Reads the notifications that are on the phone now: new messages in WhatsApp, Instagram and SMS, mails, missed calls. "
      + "Older messages and chats can't be read.",
    input: {}, needs: [], label: () => ["Reading the notifications", ""],
    run: () => {
      const given = phone.notifications();
      if (!given) throw new Refused("The owner hasn't allowed that yet: the settings at the top right, This phone, Read notifications.");
      const notes = JSON.parse(given);
      return notes.length ? untrusted("notifications on the phone", notes.map(({id, app, title, text: words, at, canReply}) =>
        `id ${id}\n${app}, ${whenDue(at)}${canReply ? ", can be answered" : ""}\n${title}: ${words}`).join("\n\n")) : "There are none.";
    },
  },
  {
    name: "answer_notification",
    description: "Answers a message that read_notifications has shown as one that can be answered, such as in WhatsApp. It is really "
      + "sent, after the owner has seen it for four seconds. Only when the owner has said what to answer.",
    input: {id: text("Its id, exactly"), to: text("Who gets it"), text: text("The whole answer")},
    needs: ["id", "to", "text"], label: input => ["Answering", input.to],
    run: async (input, app) => {
      const note = JSON.parse(phone.notifications() || "[]").find(one => one.id === input.id);
      if (!note?.canReply) throw new Refused("That one can't be answered any more. Use message instead.");
      if (!await goesAhead({title: `Answering in ${note.app}`, facts: [note.title], text: input.text}) || app.isStopped()) throw new Refused("The owner stopped it. Nothing was sent.");
      if (!phone.answer(input.id, input.text)) throw new Refused("It couldn't be answered. Nothing was sent.");
      return `Sent to ${note.title} in ${note.app}.`;
    },
  },
  {
    name: "read_calendar",
    description: "Reads the owner's calendar on this phone from one day to another.",
    input: {from: text("The first day, such as 2027-01-15"), to: text("The last day, in the same form")},
    needs: ["from", "to"], label: input => ["Looking at the calendar", input.from],
    run: ({from, to}) => {
      const given = phone.calendar(timeFrom(from.slice(0, 10), "from").time, nextDay(timeFrom(to.slice(0, 10), "to").time) - 1);
      if (!given) throw new Refused("The owner has not allowed the calendar yet: the settings at the top right, first entry for this device.");
      const when = time => new Date(time).toLocaleString("en-GB", {weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"});
      return untrusted("the calendar", JSON.parse(given).map(({title, begin, end, allDay, place}) =>
        `${allDay ? `${when(begin).split(",")[0]}, all day` : `${when(begin)} to ${when(end)}`}: ${title ?? "Without a title"}${place ? `, ${place}` : ""}`).join("\n") || "Nothing is in it for these days.");
    },
  },
);
const NOT_WITH_APPLE = ["set_clock", "play_music", "read_notifications", "answer_notification"];
if (phone) TOOLS.push(...PHONE_TOOLS.filter(({name}) => !(isMacApp || isIPhoneApp) || !NOT_WITH_APPLE.includes(name)));

export function atOnce(words, contacts) {
  // "Call Myra" and "open YouTube" need no thinking, so in the Android app they are done straight away. Gives back {name, input,
  // says}, or null for everything that isn't as plain as that.
  if (!phone) return null;
  const said = words.trim().replace(/[.!?।]+$/, "").replace(/^(?:(?:hey|hi|ok|okay|हे|ओके)[\s,]+)?(?:jarvis|जार्विस|जारविस)[\s,]+/i, "")
    .replace(/[\s,]+(?:jarvis|जार्विस|जारविस|please|plz|प्लीज)$/i, "").replace(/^(?:please|can you|could you)\s+/i, "");
  const [, called] = /^(?:call|phone|ring|dial|कॉल|फोन|फ़ोन)(?:\s+(?:to|up|करो))?\s+(.{2,40})$/i.exec(said)
    ?? /^(.{2,40}?)\s+(?:ko|को)\s+(?:call|phone|fon|कॉल|फोन|फ़ोन)(?:\s+(?:karo|kar do|kardo|karna|lagao|laga do|kijiye|करो|कर दो|करना|लगाओ|लगा दो|कीजिए))?$/i.exec(said) ?? [];
  if (called) {
    const person = contacts.only(called.replace(/^my\s+/i, ""));
    if (!person || !JSON.parse(phone.permissions()).calls || !phone.isKnown(person.numbers[0])) return null;
    return {name: "call", input: {name: person.name, number: person.numbers[0]}, says: `Calling ${person.name}.`};
  }
  const [, app] = /^(?:open|launch|start|खोलो|ओपन)\s+(?:the\s+|my\s+)?([\p{L}\p{N} ]{2,25}?)(?:\s+app)?$/iu.exec(said) ?? /^([\p{L}\p{N} ]{2,25}?)\s+(?:kholo|khol do|open karo|खोलो|खोल दो|ओपन करो)$/iu.exec(said) ?? [];
  return app ? {name: "open_app", input: {name: app}, says: `Opening ${app}.`} : null;
}

async function doneByPhone(name, input, app) {
  // Does what a card would only offer. Gives back what Claude is told, or null if a card is needed after all.
  if (name === "call" || (name === "message" && input.number)) {
    const isSms = name === "message" && input.app === "sms";
    const number = tidyNumber(input.number);
    const allowed = JSON.parse(phone.permissions());
    const who = input.name ? `${input.name}, ${number}` : number;
    if (name === "call" ? !allowed.calls : isSms ? !allowed.sms : !allowed.send) return doneByPhone("open_it", input, app);
    // Only somebody from the contacts, so that nothing that was read somewhere can send words to a stranger
    if (!phone.isKnown(number)) return name === "call" ? null : doneByPhone("open_it", input, app);
    const isCall = name === "call";
    if (!isCall) messageCard(input);
    const goes = await goesAhead({title: isCall ? "Calling" : isSms ? "Sending as SMS" : "Sending on WhatsApp", facts: [who], text: isCall ? "" : input.text});
    if (!goes || app.isStopped()) throw new Refused(`The owner stopped it. Nothing was ${isCall ? "called" : "sent"}.`);
    if (isCall && isMacApp) return phone.call(number) ? `The Mac shows the call to ${who}. The owner confirms it there.` : null;
    if (isCall && isIPhoneApp) return phone.call(number) ? `The iPhone asks whether to call ${who}. The owner touches Call.` : null;
    if (isCall) return phone.call(number) ? `The phone is calling ${who} now.` : null;
    if (isSms) return phone.sendSms(number, input.text) ? `Handed to the phone as an SMS to ${who}.` : null;
    const outcome = await sentByPhone(number, input.text);
    if (!outcome) return null;
    return outcome === "sent" ? `Sent to ${who} on WhatsApp.`
      : "WhatsApp is open with the words, but send wasn't pressed. The owner has to press it. It has not been sent.";
  }
  const card = {search_in: searchCard, open_map: mapCard, email: emailCard, message: messageCard, open_it: input.text ? messageCard : null, open_address: openCard}[name]?.(input);
  if (!card) return null;
  if (name === "open_it") name = "message";
  // An address could carry something private to a stranger's site, so a long one is shown before.
  if (name === "open_address" && !/^https:\/\/[^/?#]+(?:\/[^?#]{0,60})?$/.test(card.button.href)) return null;
  if (!phone.open(card.button.href)) return null;
  return ["email", "message", "open_it"].includes(name) ? "It is open in the other app with everything filled in. The owner presses send there. It has not been sent."
    : "It is open on the screen now.";
}

export const schemas = TOOLS.map(({name, description, input, needs}) => ({
  name, description, input_schema: {type: "object", properties: input, required: needs, additionalProperties: false},
}));

const SERVER_LABELS = {
  web_search: input => ["Searching the web", input.query ?? ""],
  web_fetch: input => ["Reading a page", hostOf(input.url)],
};

export function labelFor(name, input) {
  // Two texts for the list of steps: what is being done, and with what
  try {
    const label = TOOLS.find(tool => tool.name === name)?.label ?? SERVER_LABELS[name];
    const [doing, what] = label ? label(input) : ["Working with the results", ""];
    return [doing, String(what ?? "")];
  } catch {
    return ["Working", ""];
  }
}

export async function run({name, input}, app) {
  // Returns {text, isError, summary}. summary: what has been changed, if anything has, for the history.
  const tool = TOOLS.find(one => one.name === name);
  if (!tool) return {text: `There is no tool ${name}.`, isError: true};
  try {
    check(tool, input);
    const answer = tool.card ? (phone && await doneByPhone(tool.name, input, app)) || putOnScreen(tool, input, app) : await tool.run(input, app);
    return {text: answer, summary: tool.label(input).filter(Boolean).join(" ")};
  } catch (error) {
    const isExpected = [Refused, NotPossible, NotRemembered].some(kind => error instanceof kind);
    return {text: isExpected ? error.message : "That failed inside the app. Nothing was done.", isError: true};
  }
}

function putOnScreen(tool, input, app) {
  const card = tool.card(input, app);
  app.addCard(card, {name: tool.name, input});
  return `On the screen now: the button "${card.button.label}". Below it the owner reads: "${card.note}" Nothing has been opened, `
    + "sent or saved yet.";
}

export function cardAgain({name, input}) {
  // The card of a conversation that was kept, or null if it was only good at that moment
  const tool = TOOLS.find(one => one.name === name);
  try {
    return tool?.card && !tool.isForNow ? tool.card(input) : null;
  } catch {
    return null;
  }
}

function check(tool, input) {
  const kinds = {string: value => typeof value === "string", boolean: value => typeof value === "boolean",
    integer: value => Number.isInteger(value)};
  for (const name of tool.needs) {
    if (input?.[name] == null || input[name] === "") throw new Refused(`${name} is missing.`);
  }
  for (const [name, value] of Object.entries(input ?? {})) {
    const wanted = tool.input[name];
    if (!wanted) throw new Refused(`${tool.name} takes no ${name}.`);
    if (!kinds[wanted.type](value)) throw new Refused(`${name} must be of the type ${wanted.type}.`);
    if (wanted.enum && !wanted.enum.includes(value)) throw new Refused(`${name} must be one of: ${wanted.enum.join(", ")}.`);
  }
}

function timeFrom(given, name) {
  // Without a time zone, a date with a time is local, but a date alone would be taken for Greenwich.
  const found = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::\d\d)?)?$/.exec(given.trim());
  const [, year, month, day, hour, minute] = found?.map(Number) ?? [];
  const time = found && new Date(year, month - 1, day, hour || 0, minute || 0);
  if (!found || time.getMonth() !== month - 1 || time.getDate() !== day || hour > 23 || minute > 59) {
    throw new Refused(`${name} must be a local time such as 2027-01-15T17:30.`);
  }
  return {time: time.getTime(), isDay: found[4] === undefined};
}

function entryFrom({title, start, end, place = "", notes = "", alarm = null}) {
  const from = timeFrom(start, "start");
  const isAllDay = from.isDay;
  let until;
  if (end) {
    const to = timeFrom(end, "end");
    if (to.isDay !== isAllDay) throw new Refused("start and end must have the same form.");
    until = isAllDay ? nextDay(to.time) : to.time;
    if (until <= from.time) throw new Refused("end must be later than start.");
  } else {
    until = isAllDay ? nextDay(from.time) : from.time + 3600_000;
  }
  if (alarm !== null && (alarm < 0 || alarm > 40_320)) throw new Refused("alarm must be from 0 to 40320 minutes.");
  return {title, start: from.time, end: until, isAllDay, place, notes, alarm};
}

function nextDay(time) {
  const day = new Date(time);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
}

function whereItIs() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Refused("This browser doesn't tell where the device is. Ask the owner for the town."));
    navigator.geolocation.getCurrentPosition(
      ({coords}) => resolve(`Latitude ${coords.latitude.toFixed(3)}, longitude ${coords.longitude.toFixed(3)}, exact to about `
        + `${Math.max(100, Math.round(coords.accuracy))} metres. Say the name of the place, not the numbers.`),
      ({code}) => reject(new Refused(code === 1 ? "The owner or the device doesn't allow this. Ask for the town instead."
        : "The device couldn't find out where it is. Ask the owner for the town.")),
      {timeout: PLACE_SECONDS * 1000, maximumAge: 600_000, enableHighAccuracy: !isComputer},
    );
  });
}

function hostOf(address) {
  try {
    return new URL(address).host;
  } catch {
    return "";
  }
}

export function contactWords(contacts) {
  // What comes with the owner's next message after a contact was chosen
  const lines = contacts.map(({name = [], tel = []}) => `${name[0] ?? "Without a name"}: ${tel.join(", ") || "no number"}`);
  return untrusted("the contact the owner chose", lines.join("\n"));
}
