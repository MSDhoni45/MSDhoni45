// The settings: one page at a time in a dialog. Each page is a function that fills it.

import {checkKey, CallFailed} from "./claude.js";
import {
  canPickContacts, canRecord, canSpeak, deviceName, isAndroid, isApple, isComputer, isFirefox, isFragile, isInsideApp, isInstalled, isIOS, isIPhoneApp, isLinux, isMac,
  isSafari, isSamsung, isWindows, iosVersion, Recognition, thisDevice,
} from "./device.js";
import {readCards} from "./contacts.js";
import {siteCard} from "./sites.js";
import {apart, get, icon, make, makeButton} from "./dom.js";
import {ElevenFailed, voices} from "./eleven.js";
import {LOOKS} from "./looks.js";
import {isMacApp, phone} from "./phone.js";
import {earLog} from "./ear.js";
import {checkAll} from "./check.js";
import {MODELS, nameOf} from "./prices.js";
import {elevenProblem, problem} from "./problems.js";
import {whenDue} from "./reminders.js";
import {allTalks, askToStay, dropTalk, keepsNothing} from "./store.js";
import {versionOf} from "./updates.js";
import {outside} from "./view.js";
import {canWake} from "./wake.js";
import {canStayOpen} from "./open.js";
import {bestVoices, deviceVoices} from "./voices.js";

const KEY_PAGE = "https://platform.claude.com/keys/api-keys";
const BILLING_PAGE = "https://platform.claude.com/spending/billing";
const ELEVEN_KEY_PAGE = "https://elevenlabs.io/app/developers/api-keys";
const ELEVEN_LIBRARY = "https://elevenlabs.io/app/voice-library";
const TRY_OUT = {en: "Good evening. This is how I sound.", hi: "नमस्ते। मेरी आवाज़ ऐसी है।"};

const text = (words, className = "") => make("p", className, words);
const heading = words => make("h3", "", words);

function row(...children) {
  const box = make("div", "row");
  box.append(...children);
  return box;
}

function list(lines, tag = "ul") {
  const box = make(tag, "plain");
  box.append(...lines.map(line => make("li", "", line)));
  return box;
}

function choices(name, options, chosen, choose) {
  // One of several, as large rows that are easy to touch. options: [{value, label, about, note}]
  const box = make("div", "choices");
  box.setAttribute("role", "radiogroup");
  box.setAttribute("aria-label", name);
  for (const {value, label, about, note} of options) {
    const line = make("label", "choice");
    const input = make("input");
    Object.assign(input, {type: "radio", name, value: String(value), checked: value === chosen});
    input.addEventListener("change", () => choose(value));
    const words = make("span", "words");
    const title = make("b");
    title.append(apart(label));
    words.append(title, ...(about ? [make("span", "about", about)] : []));
    line.append(input, words, ...(note ? [make("small", "", note)] : []));
    box.append(line);
  }
  return box;
}

function toggle(label, about, isOn, change) {
  const line = make("label", "choice");
  const input = make("input");
  Object.assign(input, {type: "checkbox", checked: isOn});
  input.addEventListener("change", () => change(input.checked));
  const words = make("span", "words");
  words.append(make("b", "", label), make("span", "about", about));
  line.append(input, words);
  return line;
}

export class Panel {
  #box = get("panel");
  #body = get("panel-body");
  #app;
  #page = "";

  constructor(app) {
    // app: settings, save(changes), memory, screen, brain, voice, reminders, install, spent(), forgetAll(), openTalk(record),
    // sayTry(text), onChange()
    this.#app = app;
    get("panel-close").addEventListener("click", () => this.close());
    get("panel-back").addEventListener("click", () => this.open("menu"));
    this.#box.addEventListener("click", event => { if (event.target === this.#box) this.close(); });
    this.#box.addEventListener("close", () => { this.#page = ""; app.onChange(); });
  }

  get isOpen() {
    return this.#box.open;
  }

  refresh(page) {
    if (this.isOpen && this.#page === page) this.open(page);
  }

  open(page) {
    const [title, fill] = {
      menu: ["Settings", this.#menu], key: ["Connect Jarvis to Claude", this.#key], model: ["Which Claude thinks", this.#model],
      check: ["Check Jarvis", this.#check], always: ["\"Hey Jarvis\", always", this.#always], voice: ["Voice", this.#voice], memory: ["What Jarvis remembers", this.#memory],
      contacts: ["Contacts", this.#contacts], words: ["Names and words", this.#words], sites: ["Websites", this.#sites], trouble: ["Something doesn't work", this.#trouble], phone: [`This ${thisDevice}`, this.#phone],
      talks: ["Earlier conversations", this.#talks], install: [`Jarvis on this ${thisDevice}`, this.#install],
      colours: ["Colours", this.#colours], about: ["What Jarvis can do here", this.#about], forget: ["Forget everything", this.#forget],
    }[page];
    this.#page = page;
    get("panel-title").textContent = title;
    get("panel-back").hidden = page === "menu";
    this.#body.replaceChildren();
    fill.call(this);
    if (!this.#box.open) this.#box.showModal();
    this.#body.scrollTop = 0;
    get("panel-title").focus();
  }

  close() {
    this.#box.close();
  }

  #add(...children) {
    this.#body.append(...children);
  }

  #status() {
    const line = make("p", "status");
    line.setAttribute("role", "status");
    line.say = (words, kind = "") => {
      line.textContent = words;
      line.dataset.kind = kind;
    };
    return line;
  }

  // The overview

  #menu() {
    const {settings, memory, contacts, sites, spent} = this.#app;
    const lists = make("ul", "menu");
    const entry = (page, label, value) => {
      const button = makeButton("", "", () => this.open(page));
      const words = make("span", "words");
      words.append(make("b", "", label), make("span", "about", value));
      button.append(words, icon("on"));
      const line = make("li");
      line.append(button);
      lists.append(line);
    };
    const facts = memory.facts.length;
    if (phone?.health) entry("check", "Check Jarvis", "Finds what doesn't work, and how to put it right");
    if (isIOS && !phone) entry("always", "\"Hey Jarvis\", always", "Also while you use other apps");
    entry("key", "Claude key", settings.claudeKey ? "Connected" : "Missing. Jarvis can't think without it.");
    entry("model", "Model", nameOf(settings.model));
    entry("voice", "Voice", settings.elevenKey ? `ElevenLabs${settings.elevenVoice ? `, ${settings.elevenVoice.name}` : ""}`
      : canSpeak ? `The voice of this ${thisDevice}` : "None in this browser");
    entry("colours", "Colours", settings.lookStays ? `${LOOKS[settings.look]}, always` : "They change by themselves");
    if (phone) entry("phone", `This ${thisDevice}`, "What Jarvis may do here by itself");
    if (!phone) entry("contacts", "Contacts", contacts.count ? `${contacts.count} people. Say "WhatsApp" or "call" and a name`
      : "Give them to Jarvis once, and it finds everybody by name");
    entry("memory", "What Jarvis remembers", facts ? `${facts} ${facts === 1 ? "fact" : "facts"}` : "Nothing yet");
    entry("words", "Names and words", "How they are spelled, such as Higgsfield, and where emails open");
    if (sites.all.length) entry("sites", "Websites", `${sites.all.length} made by Jarvis`);
    entry("talks", "Earlier conversations", "Read, carry on, delete");
    if (!isInstalled) entry("install", `Install on this ${thisDevice}`, "With its own icon, full screen, also without a connection");
    if (!phone) entry("trouble", "Something doesn't work", "Makes a short report that you can send");
    entry("about", "What Jarvis can do here", "And what it can't, and what goes where");
    entry("forget", "Forget everything", "Keys, settings, facts and conversations");
    this.#add(lists);
    const {dollars, month} = spent();
    this.#add(text(`Claude has cost about $${dollars.toFixed(2)} in ${month}, worked out on this ${thisDevice} from the prices `
      + "Anthropic publishes. The Console shows the exact amount.", "small"));
    const version = text("", "small");
    this.#add(version);
    versionOf().then(number => { if (number) version.textContent = `Version ${number}`; });
  }

  // The key

  #key() {
    const {settings, save} = this.#app;
    // The app on the Home Screen has a store of its own, so a key that is typed in Safari doesn't reach it.
    if (isApple && isSafari && !isInstalled && !settings.claudeKey && !this.#wantsBrowser) return this.#installFirst();
    this.#add(text("Jarvis thinks with Claude, and that needs a key from your own Anthropic account. You do this only once."));
    const steps = make("ol", "steps-to-do");
    for (const step of [
      "Open the key page, sign in or sign up, and create a key.", "Copy it straight away. The page shows it only once.",
      "Paste it here and save.",
    ]) steps.append(make("li", "", step));
    const status = this.#status();
    const input = keyInput("claude-key", "sk-ant-…");
    const button = makeButton("main", "Save key", async () => {
      const key = input.value.replace(/\s+/g, "");
      if (!/^sk-ant-[\w-]{20,}$/.test(key)) return status.say("That isn't a whole Claude key. It begins with sk-ant- and is long.", "bad");
      button.disabled = true;
      status.say("Asking Claude whether the key works…");
      try {
        await checkKey(key, settings.model);
      } catch (error) {
        button.disabled = false;
        const found = problem(error instanceof CallFailed ? error.code : "internal", settings.model);
        return status.say(found.text, "bad");
      }
      input.value = "";
      save({claudeKey: key});
      askToStay();
      this.close();
    });
    input.addEventListener("keydown", event => { if (event.key === "Enter") button.click(); });
    this.#add(steps, row(outside("Open the key page", KEY_PAGE), makeButton("", "What Jarvis can do here", () => this.open("about"))), keyLabel("claude-key", "Your key"), keyRow(input, button), status);
    if (settings.claudeKey) {
      this.#add(text("A key is saved. It isn't shown again. Another one takes its place.", "small"),
        row(makeButton("", "Take the key off this device", () => {
          save({claudeKey: ""});
          this.open("key");
        })));
    }
    this.#add(
      text(`The key stays on this ${thisDevice}, inside this app, and goes only to Anthropic. A key in a browser is only as safe as `
        + `the ${thisDevice} itself: use a screen lock, and don't put your key into a device that others use.`, "small"),
      text("Using Claude costs money, and a new account needs some credit before Jarvis can answer. You add it on the same site, "
        + "under Billing, where you can also set a monthly limit. A Claude subscription doesn't pay for Jarvis by itself, but "
        + "Max, Ultra and Team come with monthly API credit: claim it on claude.ai, in the settings under Billing.", "small"),
      row(outside("Open the billing page", BILLING_PAGE)),
    );
    if (keepsNothing()) {
      status.say("This browser doesn't let Jarvis keep anything, as in a private window. The key would be gone after you close it.", "bad");
    }
  }

  #wantsBrowser = false;

  #installFirst() {
    get("panel-title").textContent = `Put Jarvis on this ${thisDevice} first`;
    this.#add(text(isMac
      ? "The app in the Dock keeps its own things, apart from Safari. So install it first, open it there, and put in your key."
      : "The app on the Home Screen keeps its own things, apart from Safari. So install it first, open it there, and put in your "
        + "key. It takes half a minute."));
    this.#installSteps();
    this.#add(row(makeButton("", "Use it here in Safari instead", () => {
      this.#wantsBrowser = true;
      this.open("key");
    })), text("In Safari, a site you don't visit for a week loses what it has kept, and with it your key.", "small"));
  }

  // The colours

  #colours() {
    const {settings, save, looks} = this.#app;
    this.#add(toggle("Keep this colour", "Otherwise there is another one every minute or two, and each time you open Jarvis.",
      settings.lookStays, lookStays => { save({look: looks.now, lookStays}); looks.wait(); }));
    const list = make("div", "looks");
    list.setAttribute("role", "group");
    list.setAttribute("aria-label", "Colours");
    const mark = () => {
      for (const button of list.children) button.setAttribute("aria-pressed", String(button.dataset.look === looks.now));
    };
    for (const [look, name] of Object.entries(LOOKS)) {
      const button = makeButton("", name, () => { looks.take(look); mark(); });
      button.dataset.look = look;
      list.append(button);
    }
    mark();
    this.#add(list);
  }

  // The model

  #model() {
    const {settings: now, save: keep} = this.#app;
    this.#add(toggle("Stronger Claude for big jobs", "Websites go to Sonnet 5.6 and business plans to Opus 5.6 instead of the quick one. They get much better, and cost more: a website roughly 10 to 50 cents instead of a few cents.", now.isStrongForBig, isStrongForBig => keep({isStrongForBig})));
    const {settings, save} = this.#app;
    this.#add(
      text("It counts from your next message on. The prices are what Anthropic takes for a million tokens, which are pieces of "
        + "words: first for what Claude reads, then for what it writes."),
      choices("Model", MODELS.map(({id, name, about, price}) => (
        {value: id, label: name, about, note: `$${price.input} / $${price.output}`})), settings.model, id => save({model: id})),
    );
  }

  // "Hey Jarvis" on an iPhone without the app: the iPhone itself listens, and hands the words over

  #always() {
    const status = this.#status();
    const address = `${location.origin}${location.pathname}#say=`;
    this.#add(heading("Calls without a touch"),
      text("Apple lets only Siri call without a touch, not a page or another app. So let \"Hey Jarvis\" wake Siri. With iOS 18 or later, once:"),
      list(["Open Settings, Accessibility, Vocal Shortcuts, and touch Set Up or Add Action.", "Choose Siri.", "Type Hey Jarvis, then say it three times."], "ol"),
      text("Then say \"Hey Jarvis\", wait a moment, and say \"Call Myra\". It calls at once, also while other apps are open."),
      heading("Or this Jarvis by its name"), text("This opens the page by voice. Use another name for it, such as \"Open Jarvis\". Songs, apps, searches and websites open at once, and it understands them as well as Siri does. A call needs one touch here."),
      heading("1. Copy this address"), text(address, "small"), row(makeButton("main large", "Copy the address", async () => {
        try {
          await navigator.clipboard.writeText(address);
          status.say("Copied.", "good");
        } catch {
          status.say("It couldn't be copied. Hold your finger on the address above.", "bad");
        }
      })), status,
      heading("2. Make the shortcut"), list(["Open the app Shortcuts, touch +, and name it Jarvis.", "Add the action Dictate Text.",
        "Add the action URL Encode. It takes the dictated text by itself.", "Add the action Open URLs. Paste the address there, and directly behind it put URL Encoded Text, without a space.",
        "Touch the play button once, speak, and allow what the iPhone asks."], "ol"),
      heading("3. Give it its name"), list(["Open Settings, Accessibility, Vocal Shortcuts, and touch Set Up or Add Action.", "Choose the shortcut Jarvis.",
        "Type Open Jarvis, then say it three times."], "ol"),
      text("From then on say \"Open Jarvis\", wait a moment, and say \"Call\" and a name. Touch the button to call."),
      text("The shortcut opens Safari, so give Jarvis your contacts there, too. Without iOS 18, say \"Hey Siri, Jarvis\" instead of step 3.", "small"),
      row(makeButton("", "Contacts", () => this.open("contacts"))));
  }

  // The voice

  #voice() {
    const {settings, save} = this.#app;
    if (canWake) {
      this.#add(heading("Say its name"), toggle("Listen for \"Jarvis\"", (phone ? "Say \"Jarvis\" or \"Hey Jarvis\", wait for the sound, then speak. It works while "
        + `other apps are open, too, and uses some battery. ${isMacApp ? "" : isIPhoneApp ? "An iPhone doesn't let it come to the front, so you may have to touch its notification. If you swipe Jarvis away, it stops. " : "After the phone has been switched off, open Jarvis once. "}`
        : canStayOpen && !settings.elevenKey ? "The microphone goes on by itself when you open Jarvis, and you just speak. After two quiet minutes only calls and other plain orders count, "
          + "or what follows \"Jarvis\". It understands English. The screen stays on, which uses more battery. The first time it loads about 60 MB. "
        : (isFragile && !settings.elevenKey ? `On this ${thisDevice} it needs an ElevenLabs key, see below. ` : "") + "Say it, wait for the two notes, then speak. It works while Jarvis is open on the screen, which then stays on and uses "
        + "more battery. The first time it loads about 18 MB. ")
        + `The sound is checked on this ${thisDevice} only, until it hears the name.`, settings.wakeWord,
      wakeWord => save({wakeWord})));
    }
    this.#add(heading("Reading answers aloud"), choices("Reading answers aloud", [
      {value: "when_spoken_to", label: "When I speak", about: "Typed questions get a silent answer."},
      {value: "always", label: "Always"}, {value: "never", label: "Never"},
    ], settings.readAloud, readAloud => save({readAloud})));
    this.#add(toggle("Listen again when Jarvis asks something", "After the question the microphone goes on by itself, until you "
      + "have answered or said nothing for eight seconds.", settings.listensAgain, listensAgain => save({listensAgain})));

    this.#add(heading("ElevenLabs"), text(settings.elevenKey
      ? "Jarvis listens and speaks with your ElevenLabs account, in English, Hindi and Hinglish."
      : "With a key from your ElevenLabs account, Jarvis gets a far more natural voice and understands English, Hindi and "
        + "Hinglish mixed. It is optional and uses the credit of that account."));
    if (settings.elevenKey) this.#elevenVoices();
    else this.#elevenKey();

    this.#add(heading("Without ElevenLabs"), text(whatWorksHere()));
    if (Recognition) {
      this.#add(choices("Language you speak", [
        {value: "en", label: "I speak English"}, {value: "hi", label: "मैं हिन्दी बोलता / बोलती हूँ", about: "Also right for Hinglish"},
      ], settings.language, language => save({language})));
    }
    if (canSpeak) this.#deviceVoices();
  }

  #elevenKey() {
    const {save} = this.#app;
    const steps = make("ol", "steps-to-do");
    for (const step of [
      "Open the key page, sign in and create a key. If you are asked what it may do, allow text to speech, speech to text and "
        + "reading voices.", "Copy it straight away. The page shows it only once.", "Paste it here and save.",
    ]) steps.append(make("li", "", step));
    const status = this.#status();
    const input = keyInput("eleven-key", "sk_…");
    const button = makeButton("main", "Save key", async () => {
      const key = input.value.replace(/\s+/g, "");
      if (!/^[\w-]{20,}$/.test(key)) return status.say("That isn't a whole ElevenLabs key.", "bad");
      button.disabled = true;
      status.say("Asking ElevenLabs for your voices…");
      try {
        const found = bestVoices(await voices(key));
        input.value = "";
        save({elevenKey: key, elevenVoice: found[0] ?? null, elevenCannotHear: false});
        this.#app.voice.tryElevenAgain();
        askToStay();
        this.open("voice");
      } catch (error) {
        button.disabled = false;
        status.say(elevenProblem(error instanceof ElevenFailed ? error.code : "refused", "voices", "hasn't kept this key").text, "bad");
      }
    });
    input.addEventListener("keydown", event => { if (event.key === "Enter") button.click(); });
    this.#add(steps, row(outside("Open the key page", ELEVEN_KEY_PAGE)), keyLabel("eleven-key", "Your ElevenLabs key"),
      keyRow(input, button), status,
      text(`With this key, what you say while Jarvis listens goes to ElevenLabs as sound, and so does the text it reads aloud. `
        + `ElevenLabs keeps both in the history of your account. The key stays on this ${thisDevice} and goes only there.`, "small"));
  }

  #elevenVoices() {
    const {settings, save, sayTry} = this.#app;
    const place = make("div");
    const status = this.#status();
    status.say("Fetching your voices…");
    this.#add(place, status);
    voices(settings.elevenKey).then(found => {
      const best = bestVoices(found);
      status.say(best.length ? "" : "This account has no voice that Jarvis can use. Add one from the voice library.", "bad");
      place.append(choices("Voice", best.slice(0, 40).map(({id, name, about}) => ({value: id, label: name, about})),
        settings.elevenVoice?.id, id => {
          const {name} = best.find(voice => voice.id === id);
          save({elevenVoice: {id, name}});
          this.#app.voice.tryElevenAgain();
        }));
    }, error => status.say(elevenProblem(error instanceof ElevenFailed ? error.code : "refused", "voices", "keeps the voice it had").text, "bad"));
    this.#add(row(makeButton("", "Listen to it", () => sayTry(TRY_OUT.en)), outside("Open the voice library", ELEVEN_LIBRARY)),
      row(makeButton("", "Take this key off this device", () => {
        save({elevenKey: "", elevenVoice: null, elevenCannotHear: false});
        this.open("voice");
      })));
  }

  #deviceVoices() {
    const {settings, save, sayTry} = this.#app;
    const place = make("div", "voices");
    const draw = () => {
      place.replaceChildren();
      for (const [language, label] of [["en", "English voice"], ["hi", "Hindi voice"]]) {
        const found = deviceVoices(language);
        if (!found.length) {
          place.append(text(language === "hi" ? `This ${thisDevice} has no Hindi voice. Hindi answers stay on the screen, unless you `
            + "add one in its settings." : `This ${thisDevice} has no English voice.`, "small"));
          continue;
        }
        const name = make("label", "label", label);
        const select = make("select");
        select.id = `voice-${language}`;
        name.htmlFor = select.id;
        for (const voice of found) {
          const option = make("option", "", `${voice.name} (${voice.lang})`);
          option.value = voice.voiceURI;
          select.append(option);
        }
        select.value = settings.deviceVoices[language] ?? found[0].voiceURI;
        select.addEventListener("change", () => save({deviceVoices: {...settings.deviceVoices, [language]: select.value}}));
        const line = make("div", "key-row");
        line.append(select, makeButton("", "Listen", () => sayTry(TRY_OUT[language], true)));
        place.append(name, line);
      }
    };
    // Some browsers find their voices only a moment later.
    window.speechSynthesis.onvoiceschanged = () => { if (this.#page === "voice") draw(); };
    draw();
    this.#add(place);
  }

  // Memory and conversations

  #memory() {
    const {memory} = this.#app;
    this.#add(text(memory.facts.length ? "Jarvis knows these in every conversation. One that is running keeps a deleted fact until you "
      + "begin a new one." : "Nothing yet. Say, for example: \"Remember that Mum's number is …\""));
    const box = make("ul", "facts");
    for (const fact of memory.facts) {
      const line = make("li");
      const bin = makeButton("icon", "", () => {
        memory.remove(fact.id);
        this.open("memory");
      });
      bin.append(icon("bin"));
      bin.setAttribute("aria-label", `Forget: ${fact.text}`);
      line.append(apart(fact.text), bin);
      box.append(line);
    }
    this.#add(box);
  }

  #trouble() {
    const {settings, contacts} = this.#app;
    const report = [`Jarvis on the web, ${navigator.userAgent}`, `Installed: ${isInstalled}, listens with: ${settings.elevenKey && canRecord ? "ElevenLabs" : Recognition ? "the browser" : "nothing"}`,
      `Contacts: ${contacts.count}, Claude key: ${settings.claudeKey ? "there" : "missing"}, Hey Jarvis: ${settings.wakeWord}`, ...earLog].join("\n");
    const status = this.#status();
    this.#add(text("Try once what doesn't work, come back here, copy this report and send it. It has no keys, no names and none of your words in it."),
      row(makeButton("main large", "Copy the report", async () => {
        const isCopied = await navigator.clipboard.writeText(report).then(() => true, () => false);
        status.say(isCopied ? "Copied." : "It couldn't be copied. Take a screenshot instead.");
      })), status, make("pre", "report", report));
  }

  #check() {
    // Everything Jarvis needs, one after the other, each with what helps
    const {settings, save} = this.#app;
    const status = this.#status();
    const place = make("div", "checks");
    this.#add(text("Jarvis looks at everything it needs. The question to Claude costs a small part of a cent."), status, place);
    status.say("Looking…");
    let bad = 0;
    checkAll(settings, ({name, isGood, about, fix}) => {
      if (this.#page !== "check") return;
      const box = make("div", "check");
      box.dataset.kind = isGood ? "good" : "bad";
      box.append(heading(`${isGood ? "✓" : "✗"} ${name}`), text(about, "small"));
      if (!isGood) bad++;
      if (!isGood && fix) box.append(row(fix.link ? outside(fix.label, fix.link) : makeButton("main", fix.label, () => {
        if (fix.page) return this.open(fix.page);
        if (fix.allow) return phone.allow(fix.allow);
        save({wakeWord: true});
        phone.wakeWanted(true);
        setTimeout(() => this.refresh("check"), 1500);
      })));
      place.append(box);
    }).then(() => {
      if (this.#page !== "check") return;
      status.say(bad ? `${bad === 1 ? "One thing needs" : `${bad} things need`} your help. Begin at the top.` : "Everything works. Close this and say \"Hey Jarvis\".", bad ? "bad" : "");
      this.#add(row(makeButton("", "Look again", () => this.open("check"))));
      this.#report();
    });
  }

  #report() {
    const status = this.#status();
    this.#add(text(phone.isListening() ? "It is listening for \"Jarvis\" now." : "It isn't listening for its name now.", "small"),
      row(makeButton("", "Something doesn't work: copy a report", async () => {
        await navigator.clipboard.writeText(phone.report()).catch(() => {});
        status.say(phone.report());
      })), status);
  }

  #apple(has) {
    const {contacts, settings} = this.#app;
    const step = (title, about, isOn, label, act) => {
      this.#add(heading(`${isOn ? "✓ " : ""}${title}`), text(about, "small"));
      if (!isOn) this.#add(row(makeButton("main", label, act)));
    };
    this.#add(text("Allow these once, and Jarvis remembers it."));
    step("Microphone, speech, contacts and calendar", has.contacts ? `Jarvis knows ${contacts.count} people from your contacts, and always the newest.`
      : "To hear you, to find numbers by name, and to know what is in your calendar.", has.microphone && has.speech && has.contacts && has.calendar, "Allow", () => phone.allow("basics"));
    if (has.onlySome) step("All contacts", `The iPhone shows Jarvis only the ${contacts.count} contacts you picked, so it can't find the others. Touch the button, then Contacts, then Full Access.`, false, "Open that page", () => phone.allow("app"));
    if (isMacApp) step("Start when you log in", "Then it listens for \"Jarvis\" as soon as the Mac is on. The sign in the menu bar at the top ends it.", has.login, "Switch on", () => phone.allow("login"));
    this.#report();
    this.#add(row(makeButton(settings.claudeKey ? "" : "main large", settings.claudeKey ? "Finished" : "Next: put in the Claude key",
      () => { if (settings.claudeKey) this.close(); else this.open("key"); })));
  }

  #phone() {
    const {contacts, settings} = this.#app;
    const has = JSON.parse(phone.permissions());
    if (isMacApp || isIPhoneApp) return this.#apple(has);
    this.#add(text("Allow these once, and Jarvis remembers it."));
    const step = (title, about, isOn, label, act) => {
      this.#add(heading(`${isOn ? "✓ " : ""}${title}`), text(about, "small"));
      if (!isOn) this.#add(row(makeButton("main", label, act)));
    };
    step("Microphone, camera, contacts, calls and calendar", has.contacts ? `Jarvis knows ${contacts.count} people from your contacts, and always the newest.`
      : "To hear you, to find numbers by name, and to call.", has.microphone && has.contacts && has.calls && has.notes && has.calendar, "Allow", () => phone.allow("basics"));
    step("Open by itself", "When you say \"Jarvis\" in another app, Jarvis comes to the front. Android calls it \"Display over other apps\".",
      has.front, "Open that page", () => phone.allow("front"));
    if (/xiaomi|redmi|poco|oppo|realme|vivo|oneplus|huawei|honor/i.test(has.maker)) {
      this.#add(text("Phones of this maker have more switches. Touch App info below. Allow Autostart, set the battery to No restrictions, and under Other "
        + "permissions allow windows from the background, if you find them. Otherwise the phone ends the listening.", "small"));
    }
    if (/samsung/i.test(has.maker)) {
      this.#add(text("On a Samsung, open Settings, Battery, Background usage limits, and add Jarvis to Never sleeping apps.", "small"));
    }
    step("Stay awake", "Android ends apps to save battery, and with them the listening. Allow Jarvis to go on.", has.unlimited, "Allow", () => phone.allow("battery"));
    if (has.canNotify) {
      step("Read notifications", "So that you can ask \"What's new on WhatsApp?\" and answer. Touch \"Jarvis reads notifications\" in the list. What it reads goes "
        + "to Claude only when you ask. One-time codes are hidden.", has.notifications, "Open that page", () => phone.allow("notifications"));
      step("Press send in WhatsApp", has.send ? "Jarvis shows the message for four seconds, then sends it. To end it, switch it off under Accessibility in Android's settings."
        : "Optional. In the list that opens, touch \"Jarvis sends WhatsApp messages\" and switch it on. If Android says the setting is "
          + "restricted: open App info below, touch the three dots at the top, then Allow restricted settings, and try again. Some bank "
          + "and payment apps don't open while such a switch is on.", has.send, "Open that page", () => phone.allow("send"));
    }
    this.#report();
    this.#add(row(makeButton("", "App info", () => phone.allow("app"))));
    this.#add(row(makeButton(settings.claudeKey ? "" : "main large", settings.claudeKey ? "Finished" : "Next: put in the Claude key",
      () => { if (settings.claudeKey) this.close(); else this.open("key"); })));
  }

  #contacts() {
    const {contacts} = this.#app;
    const status = this.#status();
    const take = people => {
      const count = contacts.add(people);
      askToStay();
      this.open("contacts");
      this.#body.append(text(count ? `${count} people with a number taken over. Jarvis knows them from now on.`
        : "There was nobody with a number in it.", "status"));
    };
    this.#add(text(contacts.count ? `Jarvis knows ${contacts.count} people. Say, for example: "WhatsApp Vivek that I'm on my way."`
      : "Give Jarvis your contacts once. From then on it finds the number when you say a name."));
    if (canPickContacts) {
      this.#add(row(makeButton("main large", contacts.count ? "Add more from this phone" : "Choose from this phone", async () => {
        try {
          const chosen = await navigator.contacts.select(["name", "tel"], {multiple: true});
          if (chosen.length) take(chosen.map(({name = [], tel = []}) => ({name: name[0] ?? "", numbers: tel})));
        } catch {
          status.say("The contacts didn't open. Try once more, or use a file.", "bad");
        }
      })), text("Touch \"Select all\" at the top of the list, then Done.", "small"));
    }
    const input = make("input");
    Object.assign(input, {id: "contacts-file", type: "file", hidden: true});
    input.addEventListener("change", async () => {
      const [file] = input.files;
      if (file) take(readCards(await file.text()));
    });
    this.#add(heading(canPickContacts ? "Or from a file" : "From a file"), list(isIOS ? [
      "Open the Contacts app and touch Lists at the top left.", "Hold your finger on All Contacts, then touch Export.",
      "Touch Export again, then Save to Files.", "Come back here, touch the button and choose that file.",
    ] : ["In your contacts app, choose Export. It saves a file that ends in .vcf.", "Come back here, touch the button and choose that file."], "ol"),
    row(makeButton(canPickContacts ? "" : "main large", "Choose the contacts file", () => input.click())), input, status);
    if (contacts.count) this.#people();
    this.#one(take);
    if (contacts.count) {
      this.#add(row(makeButton("", "Remove all contacts from Jarvis", () => {
        contacts.clear();
        this.open("contacts");
      })));
    }
    this.#add(text(`They stay on this ${thisDevice}. When you name somebody, only the people whose names fit go to Claude. New `
      + "contacts aren't added by themselves: do this again now and then.", "small"));
  }

  #people() {
    // Everybody Jarvis knows, so that the owner sees that it worked
    const {contacts} = this.#app;
    const search = make("input");
    Object.assign(search, {type: "search", placeholder: "Search a name", autocomplete: "off"});
    search.setAttribute("aria-label", "Search a name");
    const place = make("div", "people");
    const show = () => {
      const found = contacts.list(search.value);
      place.replaceChildren(...found.map(({name, numbers}) => {
        const line = make("div", "person");
        const links = make("span", "row");
        for (const [label, href] of [["Call", `tel:${numbers[0]}`], ["WhatsApp", `https://wa.me/${numbers[0].replace("+", "")}`]]) {
          const link = make("a", "", label);
          link.href = href;
          link.setAttribute("aria-label", `${label} ${name}`);
          links.append(link);
        }
        line.append(make("span", "", `${name} ${numbers[0]}`), links);
        return line;
      }), text(found.length ? found.length < contacts.count && !search.value ? `The first ${found.length} of ${contacts.count}. Search for the others.` : ""
        : "Nobody with this name.", "small"));
    };
    search.addEventListener("input", show);
    this.#add(heading("Who Jarvis knows"), search, place);
    show();
  }

  #one(take) {
    const [name, number] = ["Name", "Number"].map(label => {
      const input = make("input");
      Object.assign(input, {type: label === "Name" ? "text" : "tel", placeholder: label, autocomplete: "off"});
      input.setAttribute("aria-label", label);
      return input;
    });
    this.#add(heading("Add one person"), name, number, row(makeButton("", "Add", () => {
      if (name.value.trim() && number.value.trim()) take([{name: name.value, numbers: [number.value]}]);
    })));
  }

  #words() {
    const {settings, save} = this.#app;
    this.#add(text("Write names of brands, people and places the way they are spelled, one in each line. Jarvis then listens for them and puts them right."),
      text("If one is still written wrongly, add how it comes out behind an equals sign: Higgsfield = hicks field, higgs field", "small"));
    const box = make("textarea");
    Object.assign(box, {value: settings.ownWords, rows: 8, autocapitalize: "off", spellcheck: false});
    box.setAttribute("aria-label", "Names and words");
    const status = this.#status();
    this.#add(box, row(makeButton("main", "Save", () => {
      save({ownWords: box.value});
      status.say("Saved. It counts from the next thing you say.");
    })), status);
    this.#add(heading("Emails"), choices("Emails open in", [
      {value: "gmail", label: "Gmail", about: "The draft is kept in Gmail."}, {value: "mail", label: `The mail app of this ${thisDevice}`},
    ], settings.mailApp, mailApp => save({mailApp})));
  }

  #sites() {
    for (const site of this.#app.sites.all) {
      const {button, others} = siteCard(site);
      this.#add(heading(site.name), text(whenDue(site.at), "small"), row(...[button, ...others].map(({label, act}, n) => makeButton(n ? "" : "main", label, act))));
    }
  }

  async #talks() {
    const {brain, openTalk} = this.#app;
    this.#add(text(`They are only on this ${thisDevice}. Jarvis keeps the last hundred.`));
    const talks = await allTalks();
    if (this.#page !== "talks") return;
    if (!talks.length) this.#add(text("There are none yet."));
    const box = make("ul", "facts");
    for (const talk of talks) {
      const line = make("li");
      const button = makeButton("words", "", () => {
        openTalk(talk);
        this.close();
      });
      button.append(apart(make("b", "", talk.title)), make("span", "about", (talk.id === brain.talkId ? "Running, " : "") + whenDue(talk.changed)));
      const bin = makeButton("icon", "", async () => {
        brain.forget(talk.id);
        await dropTalk(talk.id);
        line.remove();
      });
      bin.append(icon("bin"));
      bin.setAttribute("aria-label", `Delete the conversation: ${talk.title}`);
      line.append(button, bin);
      box.append(line);
    }
    this.#add(box);
  }

  // Installing

  #install() {
    this.#add(text("Installed, Jarvis has its own icon, fills the whole screen and opens without a connection."
      + (isApple ? " The installed app keeps its own things, so your key and your facts have to be put in there again." : "")));
    this.#installSteps();
  }

  #installSteps() {
    const {install} = this.#app;
    if (install.prompt) {
      this.#add(row(makeButton("main large", "Install Jarvis", async () => {
        install.prompt.prompt();
        const {outcome} = await install.prompt.userChoice;
        install.prompt = null;
        if (outcome === "accepted") this.close();
        else this.open("install");
      })));
      return;
    }
    this.#add(list(installSteps(), "ol"));
    if (needsOtherBrowser()) {
      const status = this.#status();
      this.#add(row(makeButton("main", "Copy the address", async () => {
        const address = location.href.split("#")[0];
        try {
          await navigator.clipboard.writeText(address);
          status.say("Copied. Paste it into the other browser.");
        } catch {
          status.say(`Type this there: ${address}`);
        }
      })), status);
    }
    if (isWindows) {
      this.#add(text("This is the Jarvis for the browser. The one for Windows can also use the PC for you: open apps, find files and "
        + "listen for its name. It is on the page where you found this one.", "small"));
    }
  }

  // What it can do

  #about() {
    this.#add(
      heading("It can"), list([
        "talk with you in English, Hindi and Hinglish, aloud and in writing", "search the web and read pages, with the sources below the answer",
        "look at photos you take or choose", "prepare a WhatsApp message, a text message, an email or a call",
        "show a place or the way there, and search on Google, YouTube and other sites", "put entries into your calendar",
        "run timers and reminders while it is open", "remember what you ask it to remember", "write, translate, explain and calculate",
      ]),
      heading("It can't"), list(phone ? [
        "read whole chats, mailboxes or files. Only the calendar and, on Android, new notifications", isMacApp ? "press anything inside other apps" : "press anything inside other apps, except send in WhatsApp if you allow it",
        "write to or call strangers by itself. Only people from your contacts", "listen after the phone was switched off, until you open it once",
      ] : [
        `open another app without your touch. That's a rule of every ${isComputer ? "browser" : "phone"}, so Jarvis puts a large button on the screen and says what it does`,
        "send, call or save by itself. The last touch is yours, in the other app",
        "hear its name, ring or work while it is closed, in the background or the screen is locked",
        `read your messages, mail or files, or change the settings of this ${thisDevice}`,
        "control the computer. Only the Windows version of Jarvis does that, and only on Windows",
        ...(isIOS ? ["tell you the battery. The iPhone and iPad keep that from web apps"] : []),
      ]),
      heading("What goes where"), list([
        "What you say or type, your photos, the facts and the time go to Anthropic, with your own key. Anthropic keeps requests for 30 days for safety checks.",
        "With an ElevenLabs key, your voice and the text that is read aloud go to ElevenLabs.",
        `Without one, ${Recognition ? `your voice goes to ${isApple ? "Apple" : "the maker of this browser"}, or stays on the ${thisDevice}, depending on the browser` : "this browser doesn't listen at all"}.`,
        `Keys, settings, facts and conversations are kept on this ${thisDevice} and nowhere else. There is no server of Jarvis, no advertising and no counting of visitors.`,
      ]),
      text("Jarvis can be wrong. Check what matters.", "small"),
      text("The letters are Rajdhani by Indian Type Foundry, under the SIL Open Font License.", "small"),
    );
  }

  #forget() {
    const status = this.#status();
    const button = makeButton("danger large", "Forget everything now", async () => {
      button.disabled = true;
      status.say("Deleting…");
      await this.#app.forgetAll();
    });
    this.#add(text(`This deletes your keys, the settings, all facts, reminders and conversations from this ${thisDevice}. It can't be undone.`),
      text("The key itself stays valid at Anthropic. If somebody may have seen it, delete it on the key page, too.", "small"),
      button, row(makeButton("", "Keep it all", () => this.open("menu"))), status);
  }
}

function keyInput(id, example) {
  const input = make("input");
  Object.assign(input, {id, type: "password", placeholder: example, autocomplete: "off", spellcheck: false});
  for (const [name, value] of [["autocapitalize", "off"], ["autocorrect", "off"], ["data-1p-ignore", ""], ["data-lpignore", "true"]]) {
    input.setAttribute(name, value);
  }
  return input;
}

function keyLabel(id, words) {
  const label = make("label", "label", words);
  label.htmlFor = id;
  return label;
}

function keyRow(...children) {
  const box = make("div", "key-row");
  box.append(...children);
  return box;
}

function whatWorksHere() {
  // What this browser can do by itself, as it is and not as one would like it
  if (!Recognition) {
    return "This browser can't turn speech into words by itself. You can type, use the microphone key on the keyboard, or put in an "
      + `ElevenLabs key${canRecord ? "" : ", but this browser doesn't let a page use the microphone at all"}.`;
  }
  const ios = "Apple's recognition often goes deaf in web apps. Jarvis says a few words before it listens, because that helps, and it "
    + "stops at your first long pause. Its name and good listening need an ElevenLabs key here, and the free plan is enough. The "
    + "microphone key on the keyboard always works.";
  return `Jarvis listens with the recognition of this browser, which understands one language at a time. ${isIOS ? ios
    : isAndroid ? "It needs a connection." : ""}`.trim();
}

// Firefox can't install a web app on a computer.
const needsOtherBrowser = () => isInsideApp || (isIOS && !isSafari) || (isComputer && isFirefox);

function installSteps() {
  if (isInsideApp) {
    return ["Another app is showing you this page, and it can't install anything. Copy the address.",
      `Open ${isIOS ? "Safari" : "Chrome"} and paste it there.`, "Then follow the steps you find there."];
  }
  if (isIOS && !isSafari) return ["Copy the address, open Safari and paste it there.", "Then follow the steps you find there."];
  if (isComputer && isFirefox) {
    return [`Firefox can't install it on this computer. Copy the address and open it in ${isMac ? "Safari or Chrome"
      : isWindows ? "Edge, which every Windows has" : "Chrome, Chromium or Edge"}.`, "Then follow the steps you find there.",
    "Or just use it here, and keep the page as a bookmark."];
  }
  if (isIOS) {
    return [
      iosVersion() >= 18.6 ? "Touch the three dots beside the address, then Share. In older versions, Share is the square with the arrow."
        : "Touch Share, the square with the arrow at the bottom (iPad: at the top).",
      "Scroll down and touch Add to Home Screen.", "Leave \"Open as Web App\" switched on, if you see it, and touch Add.",
      "Open Jarvis from the Home Screen and put in your key there.",
    ];
  }
  if (isMac && isSafari) {
    return ["In the menu at the top, choose File, then Add to Dock. (It needs macOS Sonoma or newer.)", "Click Add.",
      "Open Jarvis from the Dock and put in your key there."];
  }
  if (isAndroid && isSamsung) {
    return ["Touch the install sign in the address bar. If there is none: the menu with the three lines, then Add page to, then Home screen.",
      "Touch Install or Add.", "Open Jarvis from its new icon."];
  }
  if (isAndroid && isFirefox) {
    return ["Touch the three dots.", "Touch Add app to Home screen, or Install.", "Open Jarvis from its new icon."];
  }
  if (isAndroid) {
    return ["Touch the three dots at the top right of Chrome.", "Touch Add to Home screen, then Install.", "Open Jarvis from its new icon."];
  }
  return ["In Chrome or Edge, click the install sign at the right end of the address bar.",
    "If there is none: open the menu with the three dots, then Cast, save and share (Chrome) or More tools, Apps (Edge), and choose Install.",
    isLinux ? "Open Jarvis from your list of applications." : `Open Jarvis like any other program on this ${deviceName}.`];
}
