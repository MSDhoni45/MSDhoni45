// What Claude can do on this device. Each tool says what it is for, what stands in the list of steps, and what it does.
// One with a card puts a button on the screen instead of doing something itself.
//
// The app hands in what the tools work with: memory, reminders, addCard(card, {name, input}), takePhoto(from),
// chooseContact(), setVoice(when).

import {clear, overWhatsApp} from "./aside.js";
import {
  calendarCard, callCard, chatCard, contactCard, emailCard, mapCard, messageCard, MIND_NAMES, mindCard, NotPossible, PAY_NAMES, payCard, playCard, openCard, photoCard, SEARCH_PLACES,
  searchCard, textCard, tidyNumber, wellKnown,
} from "./actions.js";
import {battery, canPickContacts, deviceName, isApple, isComputer, isIPhoneApp, thisDevice, zone} from "./device.js";
import {aVideo, everyday, tidied} from "./everyday.js";
import {goesAhead} from "./going.js";
import {NotRemembered} from "./memory.js";
import {isMacApp, lookAt, phone, sentByPhone} from "./phone.js";
import {factsOf, findPhotos, findVideo, readSite, songFor} from "./reader.js";
import {untrusted} from "./prompts.js";
import {isRecording, record, stopRecording} from "./record.js";
import {timeLeft, whenDue} from "./reminders.js";
import {see, siteCard} from "./sites.js";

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
      + "wants to see or choose something there, such as a video, a song or a picture, and for ordering and booking: food (swiggy, zomato), "
      + "groceries (blinkit), shopping (amazon, flipkart), hotels (hotels, booking) and flights. The owner chooses and pays there. To find "
      + "something out yourself, use web_search.",
    input: {where: {type: "string", enum: SEARCH_PLACES}, words: text("What to search for")},
    needs: ["where", "words"],
    label: input => ["Preparing a search", input.words],
    card: input => searchCard(input),
  },
  {
    name: "play_video",
    description: "Plays a song or a video on YouTube: the first one that fits the words opens and plays. Use it whenever the owner wants to hear or watch something.",
    input: {words: text("The song and the singer, or what the video is about")},
    needs: ["words"],
    label: input => ["Playing on YouTube", input.words],
    card: input => playCard(input),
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
    description: "Calls a number, over the phone or over WhatsApp.",
    input: {number: text("The number, best with + and the country code"), name: text("Whose number it is"),
      over: {type: "string", enum: ["phone", "whatsapp"], description: "whatsapp if the owner asks for a WhatsApp call, otherwise phone"}},
    needs: ["number"],
    label: input => [input.over === "whatsapp" ? "WhatsApp call" : "Calling", input.name ?? input.number],
    card: input => input.over === "whatsapp" ? whatsAppCallCard(input) : callCard(input),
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
    name: "open_chat",
    description: "Opens the WhatsApp chat with somebody, without writing anything. You can't see what is in it. Look the number up with find_contact first.",
    input: {number: text("With + and the country code"), name: text("Whose chat it is")},
    needs: ["number"],
    label: input => ["Opening a chat", input.name ?? input.number],
    card: input => chatCard(input),
  },
  {
    name: "pay",
    description: "Prepares a UPI payment: puts a button on the screen that opens PhonePe, Google Pay, Paytm or another UPI app with the "
      + "receiver and the amount filled in. The owner checks it and enters the PIN there. Only when the owner has asked in their own words "
      + "to pay and has said the amount. The UPI ID comes from the owner, a remembered fact, or a payment QR code in a photo they have "
      + "given you. If you have none, ask for a photo or screenshot of the QR code with ask_for_photo.",
    input: {upi_id: text("Such as name@okaxis. In a QR code it stands behind pa="), name: text("Who gets it, as the QR code or the owner names them"),
      amount: text("In rupees, as the owner said it, such as 5000"), note: text("What for, in a few words"), app: {type: "string", enum: PAY_NAMES, description: "any unless the owner names one"}},
    needs: ["upi_id", "amount"],
    label: input => ["Preparing a payment", input.name ?? input.upi_id],
    card: input => payCard(input),
    isForNow: true,
  },
  {
    name: "give_to",
    description: "Hands a task over to ChatGPT, Claude, Claude Code or Perplexity, when the owner asks for that one by name. Write the whole task as a "
      + "good, complete prompt. The owner presses send there. You don't see the answer.",
    input: {where: {type: "string", enum: MIND_NAMES}, task: text("The whole prompt")},
    needs: ["where", "task"],
    label: input => ["Handing a task over", input.where],
    card: input => mindCard(input),
  },
  {
    name: "record_video",
    description: "Opens the camera and starts recording a video at once, or stops the one that runs. The owner sees it and can stop it, too. Afterwards they save or share it.",
    input: {what: {type: "string", enum: ["start", "stop"]}, front: {type: "boolean", description: "true for the camera that looks at the owner"}, seconds: {type: "integer", description: "Stop by itself after so long. Leave it out if the owner didn't say."}},
    needs: ["what"],
    label: input => [input.what === "stop" ? "Stopping the video" : "Recording a video", ""],
    run: async ({what, front = false, seconds = 0}, app) => {
      if (what === "stop") return stopRecording() ? "Stopped. The owner can save it now." : "Nothing is being recorded.";
      if (isRecording()) return "It is recording already.";
      if (seconds < 0 || seconds > 600) throw new Refused("At most 600 seconds.");
      phone?.wake?.(false);
      try {
        await record({front, seconds, onChange: () => app.recordingChanged?.()});
      } catch (error) {
        app.recordingChanged?.();
        throw new Refused(error.name === "NotAllowedError" ? "The camera isn't allowed. The owner allows it for Jarvis in the settings of the device." : "The camera couldn't be opened.");
      }
      return "It is recording now. The owner touches Stop when it is enough.";
    },
  },
  {
    name: "email",
    description: "Opens a filled-in draft in Gmail or the mail app the owner uses. Gmail keeps it among the drafts, and the owner "
      + "presses send there. Use it whenever the owner wants an email written, drafted or answered: write the whole email yourself. "
      + "Without an address it opens too, so don't ask for one first. find_contact knows the addresses in the contacts.",
    input: {
      to: text("One or more addresses with commas between them. Leave it out if you don't know it."),
      cc: text("Who gets a copy"),
      subject: text("The subject line"),
      text: text("The whole email"),
    },
    needs: ["subject", "text"],
    label: input => ["Preparing an email", input.subject],
    card: (input, app) => emailCard(input, app?.mailApp),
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
      const some = isOnlySome() ? " The iPhone shows Jarvis only some of the contacts. The owner can allow all of them: the settings at the top right, then This iPhone." : "";
      if (!found.length) return `Nobody in the contacts is called or sounds like "${name}".${some} If the words were spoken, try once more with another spelling of the name that sounds alike.`;
      const isSure = found.some(person => app.contacts.isCalled(person, name));
      return (isSure ? "" : `Nobody is called exactly "${name}", but the name was probably misheard. These sound alike, the closest first. If one clearly fits, use it and say the name; else ask which one.${some}\n`)
        + contactWords(found.map(person => ({name: [person.name], tel: person.numbers, email: person.emails})));
    },
  },
  {
    name: "look_through_contacts",
    description: "Tells how many contacts there are and lists names from them, without numbers. For questions about the contacts as a "
      + "whole, such as \"how many Vivek do I have\" or \"who in my contacts works at ADCB\", because many save the company with the name.",
    input: {part: text("Only names that contain this. Leave it out for the first ones of all."), from: {type: "integer", description: "To go on: how many to skip"}},
    needs: [],
    label: input => ["Looking through the contacts", input.part ?? ""],
    run: ({part = "", from = 0}, app) => {
      const all = app.contacts.namesLike(part);
      if (!all.length) return app.contacts.count ? `None of the ${app.contacts.count} names contains that.` : "The owner hasn't given you the contacts yet.";
      const shown = all.slice(from, from + 150);
      return `${all.length} of ${app.contacts.count} contacts${part ? " fit" : ""}. ${shown.length < all.length ? `Numbers ${from + 1} to ${from + shown.length}:` : ""}\n${untrusted("the contacts", shown.join("\n"))}`;
    },
  },
  {
    name: "look_at_website",
    description: (phone?.look ? "Loads a web page and shows you how it looks on a phone: a picture of it from top to bottom, and its colours, fonts, "
      + "sizes, texts, links and picture addresses." : "Loads a web page and gives you its structure with all classes, its colours, fonts, texts, products, links and the "
      + "addresses of its pictures.") + " Use it before you build a page that should look like an existing one, and whenever "
      + "the owner asks what a site looks like. web_fetch gives only the text.",
    input: {address: text("The whole address, beginning with https://")},
    needs: ["address"],
    label: input => ["Looking at a website", hostOf(input.address)],
    run: async ({address}) => {
      const {button} = openCard({address, name: ""});
      if (!phone?.look) {
        const site = await readSite(button.href).catch(error => { throw new Refused(`The page couldn't be read: ${error.message} Try web_fetch.`); });
        return untrusted(button.href, factsOf(site));
      }
      const found = await lookAt({address: button.href});
      if (!found || found.error) throw new Refused(`The page couldn't be shown: ${found?.error ?? "unknown"}. Try web_fetch.`);
      return {text: untrusted(button.href, found.facts), picture: found.picture, more: found.more};
    },
  },
  {
    name: "find_photos",
    description: "Finds real photos that may be used freely in a website, also in a shop, with their addresses for an img. Use it whenever a page needs photos and the owner "
      + "has given none. Search for things in two or three plain English words, such as \"leather handbag\", one search for each kind of thing.",
    input: {words: text("What the photo shows")},
    needs: ["words"],
    label: input => ["Looking for photos of", input.words ?? ""],
    run: async ({words}) => {
      const all = await findPhotos(words);
      if (!all.length) throw new Refused("No free photos were found for that. Try other words, or design the place without a photo.");
      return untrusted("the photo search", all.map(({address, title, by}) => `${address} | ${title}${by ? ` | credit: ${by}` : ""}`).join("\n"));
    },
  },
  {
    name: "make_website",
    description: "Makes a finished web page and puts a button on the screen that opens it. Give the whole page as one HTML file with its "
      + "own CSS and script inside. " + (phone?.look ? "You get a picture of the result: compare it with what was asked and put "
      + "differences right with change_website." : ""),
    input: {name: text("A short name for it"), html: text("The whole file, from <!DOCTYPE html> to </html>")},
    needs: ["name", "html"],
    label: input => ["Building the website", input.name ?? ""],
    run: async ({name, html}, app) => {
      if (!/<\/html>\s*$/i.test(html)) throw new Refused("The file isn't whole: it must end with </html>. Make it a little shorter.");
      const site = app.sites.add(name, html);
      app.addCard(siteCard(site), {name: "show_website", input: {id: site.id}});
      app.showSite?.(site);
      return pictured(`Made as ${site.id}. The owner sees it on the screen now, and has watched it grow. It is not online.`, site);
    },
  },
  {
    name: "continue_website",
    description: "Goes on with a page that was cut off in the middle, for example because the owner wanted a change. Give only what comes "
      + "after the last character that is there, up to </html>. Never write again what is there already.",
    input: {id: text("Its id, such as w1"), html: text("The rest of the file")},
    needs: ["id", "html"],
    label: input => ["Going on with the website", input.id ?? ""],
    run: async ({id, html}, app) => {
      const site = app.sites.find(id);
      if (!site) throw new Refused(`There is no website ${id}.`);
      if (/<\/html>\s*$/i.test(site.html)) throw new Refused("That page is whole. Use change_website.");
      if (!/<\/html>\s*$/i.test(html)) throw new Refused("It must end with </html>.");
      app.sites.rewrite(site, site.html + html);
      app.addCard(siteCard(site), {name: "show_website", input: {id}});
      app.showSite?.(site);
      return pictured("The page is whole now, and the owner sees it.", site);
    },
  },
  {
    name: "change_website",
    description: "Changes one place in a page made with make_website. For several changes, call it several times. For a new design, use make_website again.",
    input: {id: text("Its id, such as w1"), find: text("A part of the file, exactly as it stands there and only once"), replace: text("What comes in its place")},
    needs: ["id", "find"],
    label: input => ["Improving the website", input.id ?? ""],
    run: async ({id, find, replace = ""}, app) => {
      const site = app.sites.find(id);
      if (!site) throw new Refused(`There is no website ${id}. There are: ${app.sites.all.map(one => `${one.id} ${one.name}`).join(", ") || "none"}.`);
      const count = app.sites.change(site, find, replace);
      if (count !== 1) throw new Refused(count ? `That stands there ${count} times. Give a longer part.` : "That doesn't stand there. read_website shows the file.");
      app.showSite?.(site);
      const isWhole = /<\/html>\s*$/i.test(site.html);
      return isWhole ? pictured("Changed. The owner sees it.", site) : "Changed. The page isn't whole yet: go on with continue_website.";
    },
  },
  {
    name: "read_website",
    description: "Gives back the file of a page made with make_website, and without an id the list of them. Use it before changing an older one.",
    input: {id: text("Its id, such as w1")},
    needs: [],
    label: () => ["Looking at the website", ""],
    run: ({id = ""}, app) => cutTo(app.sites.find(id)?.html) ?? (app.sites.all.map(one => `${one.id}: ${one.name}`).join("\n") || "There are none yet."),
  },
  {
    name: "show_website",
    description: "Puts the button on the screen again that opens a page made with make_website, or lets the owner share its file.",
    input: {id: text("Its id, such as w1")},
    needs: ["id"],
    label: () => ["Showing the website", ""],
    run: ({id}, app) => {
      const site = app.sites.find(id);
      if (!site) throw new Refused(`There is no website ${id}.`);
      app.addCard(siteCard(site), {name: "show_website", input: {id}});
      return "The button is on the screen.";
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
    description: "Plays a song, an artist or a kind of music in the music app of the phone. For YouTube, or if no music app is named, use play_video.",
    input: {words: text("What to play")},
    needs: ["words"],
    label: input => ["Playing", input.words],
    run: ({words}) => {
      if (!phone.play(words)) throw new Refused("No music app on this phone takes that. Use play_video.");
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
// The Android app from the internet has no right to read notifications or to press send, or Google's protection would block it.
const canNotify = Boolean(phone && JSON.parse(phone.permissions()).canNotify);
const NOT_WITH_APPLE = ["set_clock", "play_music", "read_notifications", "answer_notification"];
if (phone) TOOLS.push(...PHONE_TOOLS.filter(({name}) => !(isMacApp || isIPhoneApp) || !NOT_WITH_APPLE.includes(name)).filter(({name}) => canNotify || !/notification/.test(name)));

// What people put in front of an order: "I want you to call Myra" is "Call Myra".
const POLITE = /^(?:(?:please|kindly|can you|could you|will you|would you|just|now|so|and|okay|i want to|i want you to|i need to|i need you to|i have to|i(?:'d| would) like (?:you )?to|go ahead and|let's|try to|you have to|you need to|help me(?: to)?)[\s,]+)+/i;

const CARDS = {message: messageCard, open_chat: chatCard, search_in: searchCard, open_address: openCard, email: input => emailCard(input)};

const whatsAppCallCard = ({name, number}) => ({...chatCard({name, number}), title: `WhatsApp call to ${name || number}`, facts: [["Then", "Touch the phone sign at the top of the chat."]], note: "Opens the chat. Touch the phone sign at the top there.",
  button: {...chatCard({name, number}).button, label: `Open ${name || "the chat"} in WhatsApp`}});

export function atOnce(said, contacts) {
  const words = clear(said);
  const over = overWhatsApp(said);
  if (over) {
    const person = contacts.only(over.who);
    if (!person?.numbers[0]?.startsWith("+")) return null;
    const input = {name: person.name, number: person.numbers[0], over: "whatsapp"};
    return {name: "call", input, isVideo: over.isVideo, isLoose: true, card: () => whatsAppCallCard(input),
      says: phone ? `Calling ${person.name} on WhatsApp.` : `Opening ${person.name} in WhatsApp. Touch the phone sign at the top.`};
  }
  // First as it stands, then as people say it: "open YouTube and play Kesariya".
  const plain = words.trim().replace(/[.!?।]+$/, "").replace(/^(?:(?:hey|hi|ok|okay|हे|ओके)[\s,]+)?(?:jarvis|jarvi|javis|जार्विस|जारविस)[\s,.!?]+/i, "").replace(POLITE, "").replace(/^(?:me|us)\s+(?=open|play|send)/i, "");
  const film = aVideo(tidied(plain));
  const act = atOncePlainly(film?.again ?? words, contacts);
  if (act) return act;
  const meant = everyday(plain, contacts);
  if (!meant) return null;
  if (meant.again) return meant.again === plain ? null : atOncePlainly(meant.again, contacts);
  if (meant.tell) return phone ? null : {name: "tell", tell: meant.tell, input: {}, says: meant.tell, isLoose: true};
  if (meant.face) {
    const person = contacts.only(meant.face);
    return person?.numbers.length && !phone ? {name: "video", input: {name: person.name, number: person.numbers[0]}, says: `Video call to ${person.name}.`,
      card: () => ({title: `Video call to ${person.name}`, facts: [], button: {label: `Video call ${person.name}`, href: isApple ? `facetime:${person.numbers[0]}` : `https://wa.me/${person.numbers[0].slice(1)}`}})} : null;
  }
  const card = CARDS[meant.name];
  return {...meant, isLoose: true, ...(card ? {card: () => card(meant.input)} : {})};
}

function atOncePlainly(words, contacts) {
  // "Call Myra" and "open YouTube" need no thinking, so in the Android app they are done straight away. Gives back {name, input,
  // says}, or null for everything that isn't as plain as that.
  const said = words.trim().replace(/[.!?।]+$/, "").replace(/^(?:(?:hey|hi|ok|okay|हे|ओके)[\s,]+)?(?:jarvis|jarvi|javis|जार्विस|जारविस)[\s,.!?]+/i, "")
    .replace(/[\s,]+(?:jarvis|जार्विस|जारविस|please|plz|प्लीज)$/i, "").replace(POLITE, "");
  const [, isFront] = /^(?:open|start|turn on|switch on)?\s*(?:the\s+|my\s+)?(front|selfie)?\s*(?:camera|video)?\s*(?:and\s+)?(?:then\s+)?(?:start|begin)?\s*(?:recording|to record|record)(?:\s+(?:it|a video|the video|video|me|now))*$/i.exec(said)
    ?? /^record\s+(?:a\s+|me\s*|the\s+)?(front|selfie)?\s*(?:video)?(?:\s+(?:of me|now))*$/i.exec(said) ?? [null, null];
  if (isFront !== null) return {name: "record_video", input: {what: "start", front: Boolean(isFront)}, says: "Recording."};
  if (/^(?:stop|end|finish)\s+(?:the\s+)?(?:recording|video)$/i.test(said)) return {name: "record_video", input: {what: "stop"}, says: "Stopped."};
  const [, light] = /^(?:turn|switch)\s+(on|off)\s+(?:the\s+)?(?:torch|flashlight|flash light)$/i.exec(said) ?? /^(?:torch|flashlight)\s+(on|off)$/i.exec(said) ?? [];
  if (light && phone && !isMacApp) return {name: "phone_switch", input: {what: `torch_${light.toLowerCase()}`}, says: `Torch ${light.toLowerCase()}.`};
  const [, chat] = /^(?:open|show)\s+(?:the\s+|my\s+)?(?:whatsapp\s+)?chat\s+(?:of|with)\s+(.{2,40})$/i.exec(said) ?? /^(?:open|show)\s+(.{2,40}?)(?:'s)?\s+(?:whatsapp\s+)?chat(?:\s+(?:on|in)\s+whatsapp)?$/i.exec(said) ?? [];
  if (chat) {
    const person = contacts.only(chat);
    return person?.numbers[0]?.startsWith("+") ? {name: "open_chat", card: () => chatCard({name: person.name, number: person.numbers[0]}), input: {name: person.name, number: person.numbers[0]}, says: `Opening the chat with ${person.name}.`} : null;
  }
  // "WhatsApp Vivek that I will call later" is plain, too. Anything longer or less clear is for Claude.
  const [, who, words2] = /^(?:whatsapp|message|text|send\s+(?:a\s+)?(?:whatsapp\s+)?message\s+to|send\s+(?:a\s+)?whatsapp\s+to)\s+(?:to\s+)?(.{2,40}?)\s+(?:that|saying)\s+((?:i|i'm|i'll|i've|we|we'll|we're)\b.{2,200})$/i.exec(said) ?? [];
  if (who) {
    const person = contacts.only(who);
    if (!person?.numbers[0]?.startsWith("+")) return null;
    const input = {app: "whatsapp", name: person.name, number: person.numbers[0], text: words2[0].toUpperCase() + words2.slice(1)};
    return {name: "message", card: () => messageCard(input), input, says: `Your message to ${person.name} is ready.`};
  }
  const called = wantsCall(said);
  if (called) {
    const person = contacts.only(called);
    // A name that only comes near is asked about first, in helpCall.
    if (!person?.numbers.length || !contacts.isSurely(person, called) || (phone && (!JSON.parse(phone.permissions()).calls || !phone.isKnown(person.numbers[0])))) return null;
    return {name: "call", card: () => callCard({name: person.name, number: person.numbers[0]}), input: {name: person.name, number: person.numbers[0]}, says: `Calling ${person.name}.`};
  }
  const more = opensSomething(said);
  if (more) return more;
  const [, app] = /^(?:open|launch|start|खोलो|ओपन)\s+(?:the\s+|my\s+)?([\p{L}\p{N} ]{2,25}?)(?:\s+app)?$/iu.exec(said) ?? /^([\p{L}\p{N} ]{2,25}?)\s+(?:kholo|khol do|open karo|खोलो|खोल दो|ओपन करो)$/iu.exec(said) ?? [];
  if (!app) return null;
  if (phone) return {name: "open_app", input: {name: app}, says: `Opening ${app}.`};
  const known = wellKnown(app);
  return known ? {name: "open_address", isLoose: true, card: () => known.card, input: {address: known.card.button.href}, says: `Opening ${app}.`} : null;
}

const SITES = {google: "google", youtube: "youtube", "you tube": "youtube", amazon: "amazon", flipkart: "flipkart", spotify: "spotify", instagram: "instagram", linkedin: "linkedin", swiggy: "swiggy", zomato: "zomato", blinkit: "blinkit", wikipedia: "wikipedia"};
const SITE_NAMES = Object.keys(SITES).join("|");

function opensSomething(said) {
  // A song, a search, the way somewhere, or a question for another assistant. They are only for Jarvis if it was spoken to: isLoose.
  const at = (name, input, card, says) => ({name, input, card: () => card(input), says, isLoose: true});
  // "On YouTube" is often heard as "in the audio tube".
  said = said.replace(/\s+(?:on|in|and)\s+(?:the\s+|a\s+)?(?:you|your|audio|u|new)[\s-]*tube?s?$/i, " on YouTube");
  const [, song, where = "youtube"] = new RegExp(`^(?:play|put on|bajao|chalao|sunao|बजाओ|चलाओ|सुनाओ)\\s+(?:me\\s+)?(?:(?:a|the|some)\\s+)?(.{2,90}?)(?:\\s+(?:on|in|from|par|pe|पर)\\s+(youtube|you tube|yt|y t|spotify))?$`, "i").exec(said)
    ?? new RegExp(`^(?:(?:youtube|you tube|yt)\\s+(?:par|pe|पर)\\s+)?(.{2,90}?)(?:\\s+(youtube|you tube|yt)\\s+(?:par|pe|पर))?\\s+(?:bajao|baja do|chalao|chala do|sunao|suna do|laga do|lagao|बजाओ|बजा दो|चलाओ|चला दो|सुनाओ|लगाओ|लगा दो)$`, "i").exec(said) ?? [];
  if (song && !/^(?:it|that|this|with|around|safe|the role)$/i.test(song)) {
    const words = song.replace(/^(?:song|gaana|gana|video)\s+(?:of\s+)?/i, "").replace(/\s+(?:gaana|gana)$/i, " song");
    return where.toLowerCase() === "spotify" ? at("search_in", {where: "spotify", words}, searchCard, `Looking for ${words} on Spotify.`) : at("play_video", {words}, playCard, `Playing ${words}.`);
  }
  const [, task1] = /^(?:ask|as|asked|tell)\s+(?:chat|chad|jack)[\s-]*g(?:[\s.-]*[pbtd]\b\.?|[pbtd]+){1,3}[\s,-]+(?:to\s+|about\s+|that\s+)?(.{3,900})$/i.exec(said) ?? /^(?:open|use)\s+(?:chat|chad)[\s-]*g[\s.-]*[pbt][\s.-]*[tpd]\.?\s+(?:and\s+(?:ask|write|say|search|make|tell)|to)\s+(.{3,900})$/i.exec(said) ?? [];
  if (task1) return at("give_to", {where: "chatgpt", task: task1}, mindCard, "Giving it to ChatGPT.");
  const [, there, thing] = new RegExp(`^(?:search|look up|find)\\s+(?:(?:on|in)\\s+)?(${SITE_NAMES})\\s+(?:for\\s+)?(.{2,120})$`, "i").exec(said) ?? /^(google)\s+(.{2,120})$/i.exec(said) ?? [];
  const [, thing2, there2] = new RegExp(`^(?:search|look up|look for|find|show)\\s+(?:for\\s+)?(.{2,120}?)\\s+(?:on|in)\\s+(${SITE_NAMES})$`, "i").exec(said) ?? [];
  const [site, words] = [there ?? there2, thing ?? thing2];
  if (site && !/^(?:maps|drive|meet|calendar)\b/i.test(words)) return at("search_in", {where: SITES[site.toLowerCase()], words}, searchCard, `Searching for ${words}.`);
  const [, place] = /^(?:navigate|directions|take me|drive|show (?:me )?the way|the way)\s+to\s+(.{2,100})$/i.exec(said) ?? /^(?:get|give me|show me)\s+directions\s+to\s+(.{2,100})$/i.exec(said) ?? [];
  if (place) return at("open_map", {place, directions: true}, mapCard, `The way to ${place}.`);
  return null;
}

export function wantsCall(words) {
  // Whom the owner wants to call, as they said it, or ""
  const said = clear(words).replace(/[.!?।]+$/, "").replace(/^(?:(?:hey|hi|ok|okay|हे|ओके)[\s,]+)?(?:jarvis|jarvi|javis|जार्विस|जारविस)[\s,.!?]+/i, "")
    .replace(/[\s,]+(?:jarvis|जार्विस|जारविस|please|plz|प्लीज|for me|right now|now|abhi|अभी)$/i, "")
    .replace(POLITE, "")
    .replace(/\s+on\s+(?:(?:her|his|the|their|my)\s+)?(?:phone|mobile|number|cell)$/i, "");
  if (/whats\s?app|वॉट्सऐप|व्हाट्सएप/i.test(said)) return "";
  const [, who] = /^(?:call|calling|phone|ring|dial|कॉल|फोन|फ़ोन)(?:\s+(?:to|up|करो|karo))?\s+(.{2,40})$/i.exec(said)
    ?? /^(?:make|give|place|start)\s+(?:a\s+)?(?:phone\s+)?call\s+to\s+(.{2,40})$/i.exec(said) ?? /^give\s+(.{2,40}?)\s+a\s+(?:phone\s+)?(?:call|ring)$/i.exec(said)
    ?? /^(.{2,40}?)\s+(?:ko|को)\s+(?:call|phone|fon|कॉल|फोन|फ़ोन)(?:\s+(?:karo|kar do|kardo|karna|kar|lagao|laga do|kijiye|करो|कर दो|करना|लगाओ|लगा दो|कीजिए))?$/i.exec(said) ?? [];
  // "Call me later", "call of duty", "call it a day"
  if (/^(?:me|it|you|us|him|her|them|back|of|off|for|that|this|later|now|again|a |an )\b/i.test(who ?? "")) return "";
  return who ? who.replace(/^my\s+/i, "").replace(/\s+(?:ko|को)$/i, "") : "";
}

const isOnlySome = () => Boolean(phone && JSON.parse(phone.permissions()).onlySome);

async function pictured(words, site) {
  const found = await see(site);
  if (!found) return words;
  return {text: found.error ? `${words} (No picture of it: ${found.error})` : `${words}\n${found.trouble ? `Errors in its script: ${found.trouble}\n` : ""}This is how it looks on a phone:`, picture: found.picture, more: found.more};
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
    const isOverWhatsApp = isCall && input.over === "whatsapp";
    if (isOverWhatsApp && !phone.callOnWhatsApp) return doneByPhone("open_chat", input, app);
    if (!isCall) messageCard(input);
    const goes = await goesAhead({title: isOverWhatsApp ? "Calling on WhatsApp" : isCall ? "Calling" : isSms ? "Sending as SMS" : "Sending on WhatsApp", facts: [who], text: isCall ? "" : input.text});
    if (!goes || app.isStopped()) throw new Refused(`The owner stopped it. Nothing was ${isCall ? "called" : "sent"}.`);
    app.contacts?.use(input.name ?? "");
    if (isOverWhatsApp) {
      if (phone.callOnWhatsApp(number, Boolean(input.isVideo))) return `WhatsApp is calling ${who} now.`;
      const opened = doneByPhone("open_chat", {name: input.name, number}, app);
      return opened && "WhatsApp didn't take the call by itself, so the chat is open. The owner touches the phone sign at the top.";
    }
    if (isCall && isMacApp) return phone.call(number) ? `The Mac shows the call to ${who}. The owner confirms it there.` : null;
    if (isCall && isIPhoneApp) return phone.call(number) ? `The iPhone asks whether to call ${who}. The owner touches Call.` : null;
    if (isCall) return phone.call(number) ? `The phone is calling ${who} now.` : null;
    if (isSms) return phone.sendSms(number, input.text) ? `Handed to the phone as an SMS to ${who}.` : null;
    const outcome = await sentByPhone(number, input.text);
    if (!outcome) return null;
    return outcome === "sent" ? `Sent to ${who} on WhatsApp.`
      : "WhatsApp is open with the words, but send wasn't pressed. The owner has to press it. It has not been sent.";
  }
  const card = {open_chat: chatCard, give_to: input.where === "claude_code" ? null : mindCard, search_in: searchCard, play_video: playCard, open_map: mapCard, email: given => emailCard(given, app.mailApp), message: messageCard, open_it: input.text ? messageCard : null, open_address: openCard}[name]?.(input);
  if (!card) return null;
  if (name === "open_it") name = "message";
  // An address could carry something private to a stranger's site, so a long one is shown before.
  if (name === "open_address" && !/^https:\/\/[^/?#]+(?:\/[^?#]{0,60})?$/.test(card.button.href)) return null;
  // The very video instead of a list to choose from
  const video = name === "play_video" && /results\?/.test(card.button.href) ? await findVideo(songFor(input.words)) : "";
  if (app.isStopped()) throw new Refused("The owner stopped it. Nothing was opened.");
  if (!phone.open(video || card.button.href)) return null;
  if (name === "email") return "The draft is open with everything filled in. Gmail keeps it among the drafts when it is closed. It has not been sent.";
  return ["message", "open_it"].includes(name) ? "It is open in the other app with everything filled in. The owner presses send there. It has not been sent."
    : "It is open on the screen now.";
}

// Claude sends the whole page in one long word. Without this, that word is held back until it is finished, and nobody sees the page grow.
const GROWS = ["make_website", "continue_website"];

export const schemas = TOOLS.map(({name, description, input, needs}) => ({
  ...(GROWS.includes(name) ? {eager_input_streaming: true} : {}),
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
    const {text: said, picture, more} = typeof answer === "string" ? {text: answer} : answer;
    return {text: said, picture, more, summary: tool.label(input).filter(Boolean).join(" ")};
  } catch (error) {
    const isExpected = [Refused, NotPossible, NotRemembered].some(kind => error instanceof kind);
    return {text: isExpected ? error.message : "That failed inside the app. Nothing was done.", isError: true};
  }
}

function putOnScreen(tool, input, app) {
  const card = tool.card(input, app);
  app.addCard(card, {name: tool.name, input});
  if (app.opensItself?.(card, {name: tool.name, input})) {
    return `"${card.title}" opens by itself as soon as you have finished this reply, without a touch. So only say in a few words what you are doing, and don't tell the owner to touch a button. `
      + (tool.name === "call" ? input.over === "whatsapp" ? "In WhatsApp the owner touches the phone sign." : "The phone shows the number, and the owner touches the green button."
        : ["message", "email"].includes(tool.name) ? "Everything is filled in there, and the owner only presses send. It has not been sent." : "");
  }
  return `On the screen now: the button "${card.button.label}". Below it the owner reads: "${card.note}" Nothing has been opened, `
    + "sent or saved yet.";
}

const cutTo = html => html && html.length > 90_000 ? `${html.slice(0, 90_000)}\n(The file goes on, ${html.length} signs in all.)` : html;

let sites = null;
export const useSites = given => { sites = given; };

export function cardAgain({name, input}) {
  // The card of a conversation that was kept, or null if it was only good at that moment
  const tool = TOOLS.find(one => one.name === name);
  try {
    if (name === "show_website") return sites?.find(input.id) ? siteCard(sites.find(input.id)) : null;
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
  const lines = contacts.map(({name = [], tel = [], email = []}) => `${name[0] ?? "Without a name"}: ${[...tel, ...email ?? []].join(", ") || "no number"}`);
  return untrusted("the contact the owner chose", lines.join("\n"));
}
