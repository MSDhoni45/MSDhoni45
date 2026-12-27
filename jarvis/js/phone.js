// The Android app shows this same page and gives it a bridge to the phone, "JarvisPhone". In a browser there is none, and
// phone is null. What a page in an Android app lacks, the browser's recognition and voices, is made here from the phone's.

export const phone = window.JarvisPhone ?? null;

// The app for the Mac has the same bridge, and does what a Mac can.
export const isMacApp = phone?.kind?.() === "mac";

const listeners = new Map();
export const onPhone = (what, act) => { listeners.set(what, [...listeners.get(what) ?? [], act]); };

let next = 1;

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
      if (kind === "open") this.onaudiostart?.();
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
