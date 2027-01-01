// Listening. An ear opens when the owner presses, and gives back what was said.
//
// LiveEar sends the sound to ElevenLabs while it is being spoken, which answers with words and knows when a sentence is
// over. If that connection fails, the whole recording is sent at the end. DeviceEar uses the recognition of the browser.
//
// Both tell the page: onOpen() when they hear, onLevel(0 to 20), onWords(text so far), and once onDone({text, heardAs,
// problem, isCancelled}). isHeld: the owner keeps the finger on the rings, so a pause doesn't end it; release() does.

import {canSpeak, isComputer, isFragile, Recognition} from "./device.js";
import {wait} from "./dom.js";
import {withoutEcho} from "./aside.js";
import {ElevenFailed, HEARD_RATE, hear, openLive, readyToken, reasonFor} from "./eleven.js";
import {earProblem, elevenProblem} from "./problems.js";
import {phone} from "./phone.js";
import {base64, joined, levelOf, loudness, Resampler, toPcm, useSound} from "./sound.js";
import {scriptAddress} from "./updates.js";

// How long Jarvis waits for the first word: after a press or its name, and after it has asked something itself
const NOBODY_SPEAKS = 20_000;
const NOBODY_ANSWERS = 8000;
const LONGEST = 180_000;
const PAUSE_AT_THE_END = 1100;
// ElevenLabs notices the end of a sentence itself. This is for when it doesn't.
const PAUSE_WITHOUT_ANSWER = 2600;
const WAIT_FOR_LAST_WORDS = 2200;
const LOUDER_THAN_THE_ROOM = 9;
const QUIETEST_SPEECH = -50;
// The recognition of a browser likes to stop at the first pause. A sentence is over only after this long without a word.
const PAUSE_ON_DEVICE = 1400;
// After a whole order such as "call Vivek" there is nothing to wait for.
const PAUSE_AFTER_ORDER = 600;
// Somebody is speaking, but the words aren't there yet.
const WORDS_ARE_COMING = 5000;
const BEFORE_ANOTHER_START = 150;
const LONGEST_WAKING = 1500;
const LEAST_SPEECH = 200;
const FINAL = new Set(["bad_key", "no_permission", "no_credit"]);

// What helps the recognition of an iPhone, as others have found out: a few spoken words before it, a short rest, and never to
// cut it short. Without them it looks as if it listened, and hears nothing.
const REST_BEFORE_LISTENING = 400;
const LONGEST_GREETING = 3000;
const LONGEST_STILL_RUNNING = 6000;

// What happened while listening, without any of the words, for the report in the settings
export const earLog = [];
const note = what => { earLog.push(`${new Date().toLocaleTimeString("en-GB")} ${what}`); earLog.splice(0, earLog.length - 30); };

let stillRunning = Promise.resolve();

async function greet(words) {
  useSound("auto");
  await Promise.race([stillRunning, wait(LONGEST_STILL_RUNNING)]);
  if (!canSpeak) return;
  await Promise.race([wait(LONGEST_GREETING), new Promise(resolve => {
    const said = new SpeechSynthesisUtterance(words);
    said.lang = "en-GB";
    said.onend = said.onerror = resolve;
    window.speechSynthesis.speak(said);
  })]);
  await wait(REST_BEFORE_LISTENING);
}

const SOUND_WANTED = {audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true}};
const REFUSALS = {
  NotAllowedError: "not_allowed", SecurityError: "not_allowed", NotFoundError: "no_microphone",
  OverconstrainedError: "no_microphone", NotReadableError: "busy_microphone", AbortError: "busy_microphone",
};

// Nobody ends a sentence like this. ElevenLabs thinks so after a short pause, and then half an order would be carried out.
const GOES_ON = /(?:[-–—…,]|\.\.\.)\s*$|(?:^|[\s,])(?:to|and|or|the|a|an|my|your|for|with|of|in|on|at|from|that|this|is|are|can|could|will|would|want|i|you|please|because|but|so|if|then|like|uh+|um+|you know|aur|ki|ka|ke|toh|ya|mujhe|और|कि|का|के|की|तो|या|मुझे)[.?!]?\s*$/iu;
const PAUSE_IN_A_SENTENCE = 2300;
const withoutDash = text => text.replace(/\s*(?:[-–—…]|\.\.\.)+\s*$/, "");

export class LiveEar {
  isHeld = true;
  wasAsked = false;
  // While Jarvis speaks: it hears along, and nothing ends it until somebody else's words are in it.
  isOverhearing = false;
  language = "hi";

  #key;
  // What Jarvis said while it heard along. In what is heard it is only an echo.
  #echo = "";
  #isSkipping = false;
  #calls;
  #isOver = false;
  #isReleased = false;
  #isBroken = false;
  #context = null;
  #stream = null;
  #socket = null;
  #recording = [];
  #sent = 0;
  #said = [];
  #partial = "";
  #room = -60;
  #openedAt = 0;
  #spokeAt = 0;
  #spokenFor = 0;
  #clock = 0;
  #stopper = new AbortController();

  constructor(key, calls) {
    this.#key = key;
    this.#calls = calls;
  }

  async start() {
    this.#connect();
    useSound("play-and-record");
    try {
      // Made while the owner is pressing, because some browsers let it start only then
      this.#context = new AudioContext();
      this.#stream = await navigator.mediaDevices.getUserMedia(SOUND_WANTED);
      if (this.#isOver) return this.#close();
      await Promise.race([this.#context.resume(), wait(LONGEST_WAKING)]);
      await this.#context.audioWorklet.addModule(scriptAddress("js/mic.js"));
      if (this.#isOver) return this.#close();
      const microphone = new AudioWorkletNode(this.#context, "microphone", {numberOfOutputs: 0});
      const resampler = new Resampler(this.#context.sampleRate, HEARD_RATE);
      microphone.port.onmessage = ({data}) => this.#take(resampler.push(data));
      this.#context.createMediaStreamSource(this.#stream).connect(microphone);
    } catch (error) {
      return this.#end({problem: earProblem(REFUSALS[error.name] ?? "no_microphone")});
    }
    this.#clock = setInterval(() => this.#lookAtTheTime(), 100);
  }

  release() {
    // The owner has finished, by letting go or by pressing once more.
    const wasHeld = this.isHeld;
    this.isHeld = false;
    if (this.#isReleased || this.#isOver) return;
    // The browser may still be asking whether the microphone is allowed, and the finger was needed for the answer.
    if (!this.#openedAt) return wasHeld ? this.wake() : this.cancel();
    this.#isReleased = true;
    this.#closeMicrophone();
    if (this.#isLive) {
      this.#send(new Uint8Array(HEARD_RATE / 5), true);
      setTimeout(() => this.#endWithWhatIsThere(), WAIT_FOR_LAST_WORDS);
    } else {
      this.#endWithWhatIsThere();
    }
  }

  wake() {
    // Some browsers let the sound come in only after the finger has left the screen for the first time.
    this.#context?.resume().catch(() => {});
  }

  cancel() {
    this.#end({isCancelled: true});
  }

  get #isLive() {
    return this.#socket?.readyState === WebSocket.OPEN;
  }

  get #hasHeard() {
    return Boolean(this.#words) || this.#spokenFor >= LEAST_SPEECH;
  }

  get #words() {
    const all = [...this.#said.map(withoutDash), this.#partial].map(part => part.trim()).filter(Boolean).join(" ");
    return this.#echo ? withoutEcho(all, this.#echo) : all;
  }

  takeOver(echo, hasBegun) {
    // From now on it listens as if the rings had been touched. hasBegun: the owner is already speaking, and their words stay.
    // Otherwise Jarvis has come to its end, and whatever was heard until now was its own voice.
    this.isOverhearing = false;
    this.#echo = echo;
    if (!hasBegun) {
      this.#said = [];
      if (this.#partial && this.#isLive) {
        this.#isSkipping = true;
        setTimeout(() => { this.#isSkipping = false; }, 1200);
        this.#send(new Uint8Array(HEARD_RATE / 50), true);
      }
      this.#partial = "";
    }
    // What was sent needs no keeping. Before the connection stands, the recording is all there is.
    this.#recording.splice(0, this.#isLive ? this.#sent : hasBegun ? 0 : this.#recording.length);
    this.#sent = 0;
    this.#spokenFor = 0;
    if (this.#openedAt) this.#openedAt = this.#spokeAt = performance.now();
  }

  async #connect() {
    let socket;
    try {
      socket = await openLive(this.#key, this.language);
    } catch {
      // The recording is sent as a whole at the end, and says what is wrong if that doesn't work either.
      if (this.isOverhearing) this.#end({problem: "no_connection"});
      return;
    }
    if (this.#isOver) return socket.close();
    this.#socket = socket;
    socket.onopen = () => this.#sendWhatIsThere();
    socket.onmessage = ({data}) => { if (!this.#isOver) this.#hearFrom(JSON.parse(data)); };
    socket.onclose = () => {
      this.#isBroken = true;
      if (this.isOverhearing) this.#end({problem: "no_connection"});
    };
  }

  #hearFrom({message_type: kind, text = ""}) {
    if (this.#isSkipping && /transcript$/.test(kind)) {
      if (kind === "committed_transcript") this.#isSkipping = false;
      return;
    }
    if (kind === "partial_transcript") {
      this.#partial = text;
      if (text.trim()) this.#spokeAt = performance.now();
      this.#calls.onWords(this.#words);
    } else if (kind === "committed_transcript") {
      this.#said.push(text);
      this.#partial = "";
      this.#calls.onWords(this.#words);
      if (this.isOverhearing) this.#said.splice(0, Math.max(0, this.#said.length - 2));
      else if (this.#words && (this.#isReleased || (!this.isHeld && !GOES_ON.test(text)))) this.#end({text: this.#words});
    } else if (FINAL.has(reasonFor(kind))) {
      this.#end({problem: notHeard(reasonFor(kind))});
    }
  }

  #take(samples) {
    if (this.#isOver || this.#isReleased) return;
    const now = performance.now();
    if (!this.#openedAt) {
      this.#openedAt = this.#spokeAt = now;
      this.#calls.onOpen();
    }
    const loud = loudness(samples);
    // The room is as loud as its quietest moments. It may get louder, but slowly.
    this.#room = Math.min(this.#room + .06, Math.max(loud, -90));
    if (loud > Math.max(this.#room + LOUDER_THAN_THE_ROOM, QUIETEST_SPEECH)) {
      this.#spokeAt = now;
      this.#spokenFor += 1000 * samples.length / HEARD_RATE;
    }
    this.#calls.onLevel(levelOf(samples));
    this.#recording.push(toPcm(samples));
    this.#sendWhatIsThere();
    // It may hear along for long. What was sent needs no keeping.
    if (this.isOverhearing && this.#sent) this.#recording.splice(0, this.#sent), this.#sent = 0;
  }

  #sendWhatIsThere() {
    if (!this.#isLive) return;
    // Pieces of at least a tenth of a second
    while (this.#recording.length - this.#sent >= 2) {
      this.#send(joined(this.#recording.slice(this.#sent, this.#sent + 2), Uint8Array), false);
      this.#sent += 2;
    }
  }

  #send(pcm, commit) {
    const rest = commit ? joined([...this.#recording.slice(this.#sent), pcm], Uint8Array) : pcm;
    this.#socket.send(JSON.stringify({
      message_type: "input_audio_chunk", audio_base_64: base64(rest), commit, sample_rate: HEARD_RATE,
    }));
  }

  #lookAtTheTime() {
    if (!this.#openedAt || this.#isReleased || this.isOverhearing) return;
    const now = performance.now();
    const quiet = now - this.#spokeAt;
    if (now - this.#openedAt > LONGEST) this.release();
    else if (this.isHeld) return;
    // It paused in the middle of a sentence and said no more.
    else if (this.#said.length && !this.#partial && quiet > PAUSE_IN_A_SENTENCE) this.#end({text: this.#words});
    else if (!this.#hasHeard) quiet > (this.wasAsked ? NOBODY_ANSWERS : NOBODY_SPEAKS) && this.#end({text: ""});
    else if (quiet > (this.#isLive ? PAUSE_WITHOUT_ANSWER : PAUSE_AT_THE_END)) this.release();
  }

  async #endWithWhatIsThere() {
    if (this.#isOver) return;
    // Of a connection that broke, the last words are missing.
    if (!this.#hasHeard || (this.#words && !this.#isBroken)) return this.#end({text: this.#words});
    try {
      this.#end({text: await hear(this.#key, joined(this.#recording, Uint8Array), this.#stopper.signal, this.language)});
    } catch (error) {
      if (this.#words) return this.#end({text: this.#words});
      this.#end({problem: notHeard(error instanceof ElevenFailed ? error.code : "refused")});
    }
  }

  #end(result) {
    if (this.#isOver) return;
    this.#isOver = true;
    this.#close();
    if (!result.problem) readyToken(this.#key).catch(() => {});
    this.#calls.onDone({text: "", heardAs: "", ...result});
  }

  #close() {
    this.#stopper.abort();
    this.#closeMicrophone();
    this.#socket?.close();
  }

  #closeMicrophone() {
    clearInterval(this.#clock);
    this.#stream?.getTracks().forEach(track => track.stop());
    if (this.#context && this.#context.state !== "closed") this.#context.close().catch(() => {});
    [this.#stream, this.#context] = [null, null];
    useSound("auto");
  }
}

export class DeviceEar {
  isHeld = true;
  wasAsked = false;

  #language;
  #calls;
  #recognition = null;
  #said = "";
  #now = "";
  #isReleased = false;
  #isOver = false;
  #isOpen = false;
  #timer = 0;
  #openedAt = 0;
  #wordAt = 0;
  #isLate = false;
  #starts = 0;

  constructor(language, calls) {
    // language: "en" or "hi"
    this.#language = language;
    this.#calls = calls;
  }

  async start() {
    if (isFragile) {
      await greet(this.#starts++ ? "I'm listening." : "Yes sir, I'm listening.");
      if (this.#isOver) return;
    }
    const recognition = this.#recognition = new Recognition();
    note(`start ${this.#starts}`);
    let hasEnded = () => {};
    if (isFragile) stillRunning = new Promise(resolve => { hasEnded = resolve; });
    recognition.lang = this.#language === "hi" ? "hi-IN" : englishHere();
    recognition.interimResults = true;
    // On an iPhone it has to end by itself, or the next one hears nothing.
    recognition.continuous = !isFragile;
    recognition.onaudiostart = () => { note("open"); this.#open(); };
    recognition.onspeechstart = () => { if (this.#words && !this.isHeld && !this.#isReleased) this.#watch(WORDS_ARE_COMING, () => this.release()); };
    recognition.onresult = event => this.#take(event.results);
    recognition.onerror = event => { note(`error ${event.error}`); this.#stumble(event.error); };
    recognition.onend = () => { note("end"); hasEnded(); this.#pause(); };
    try {
      recognition.start();
    } catch (error) {
      note(`refused ${error.name}`);
      hasEnded();
      this.#end({problem: earProblem("not_allowed")});
    }
  }

  release() {
    const wasHeld = this.isHeld;
    this.isHeld = false;
    if (this.#isReleased || this.#isOver) return;
    if (!this.#isOpen) return void (wasHeld || this.cancel());
    this.#isReleased = true;
    // On an iPhone a recognition that is cut short makes the next ones deaf, so it may end by itself.
    if (!isFragile) this.#recognition.stop();
    this.#watch(WAIT_FOR_LAST_WORDS, () => this.#end({text: this.#words}));
  }

  wake() {}

  cancel() {
    this.#end({isCancelled: true});
  }

  get #words() {
    return [this.#said, this.#now].filter(Boolean).join(" ").trim();
  }

  get #pauseNow() {
    return this.#calls.isOrder?.(this.#words) ? PAUSE_AFTER_ORDER : GOES_ON.test(this.#words) ? PAUSE_IN_A_SENTENCE : PAUSE_ON_DEVICE;
  }

  #open() {
    if (this.#isOver) return;
    if (this.#isOpen) return;
    this.#isOpen = true;
    this.#openedAt = performance.now();
    this.#calls.onOpen();
    this.#watch(this.#patience, () => this.#giveUp());
  }

  get #patience() {
    return this.wasAsked ? NOBODY_ANSWERS : NOBODY_SPEAKS;
  }

  #giveUp() {
    // Nobody has said anything, or the recognition is stuck and has never even ended.
    if (this.#words) this.#sentenceIsOver();
    else this.#end(this.#isLate ? {text: ""} : {problem: earProblem("deaf")});
  }

  #watch(milliseconds, act) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(act, milliseconds);
  }

  #sentenceIsOver() {
    // An iPhone can't be asked for the last words. And if nothing was said since the last start, none are on their way.
    if (isFragile || !this.#now) this.#end({text: this.#words});
    else this.release();
  }

  #take(results) {
    if (!this.#words) note("words");
    clearTimeout(this.#timer);
    // Android tells what was said again and again, each time with a little more. Only the last of such a row counts.
    const parts = [];
    for (const result of results) {
      const text = result[0].transcript.trim();
      if (parts.length && text.startsWith(parts.at(-1))) parts[parts.length - 1] = text;
      else if (text) parts.push(text);
    }
    const before = letters(this.#now);
    this.#now = parts.join(" ");
    // At the end the same words come once more, and that is no new word.
    if (letters(this.#now) !== before) this.#wordAt = performance.now();
    this.#calls.onWords(this.#words);
    if (this.#isReleased) this.#watch(WAIT_FOR_LAST_WORDS, () => this.#end({text: this.#words}));
    else if (performance.now() - this.#openedAt > LONGEST) this.release();
    else if (!this.isHeld) this.#watch(this.#pauseNow, () => this.#sentenceIsOver());
  }

  #stumble(error) {
    if (error === "no-speech" || error === "aborted") return;
    // Apple's recognition belongs to its dictation, and is off together with it.
    const code = {
      "audio-capture": "no_microphone",
      // Chromium and Brave have the button for it, but nobody behind it who listens.
      network: isComputer && navigator.onLine ? "no_service" : "offline", "language-not-supported": "no_language",
      "service-not-allowed": phone ? "no_phone_ears" : "service_off", "service-busy": "deaf",
    }[error] ?? "not_allowed";
    this.#end({problem: earProblem(code)});
  }

  #pause() {
    // It ends by itself after a pause, or when it has heard nothing for a few seconds. The owner may only be thinking, so
    // it goes on until the sentence is really over.
    if (this.#isOver) return;
    this.#said = this.#words;
    this.#now = "";
    this.#isLate = true;
    const now = performance.now();
    const left = this.#words ? this.#pauseNow - (now - this.#wordAt) : this.#patience - (now - this.#openedAt);
    // The recognition of the Android app is asked to wait long enough itself, and each new start beeps.
    const isWhole = this.#words && (phone ? left < 900 : left < 2 * BEFORE_ANOTHER_START);
    // Each new start is a risk on an iPhone, so what was heard counts, and without a word there is one more try.
    if (isFragile && (this.#words || this.#starts > 1)) return this.#end({text: this.#words});
    if (this.#isReleased || (!this.isHeld && (isWhole || left < 2 * BEFORE_ANOTHER_START))) return this.#end({text: this.#words});
    if (!this.isHeld) this.#watch(left, () => this.#giveUp());
    setTimeout(() => { if (!this.#isOver && !this.#isReleased) this.start(); }, BEFORE_ANOTHER_START);
  }

  #end(result) {
    if (this.#isOver) return;
    this.#isOver = true;
    clearTimeout(this.#timer);
    if (!isFragile) this.#recognition?.abort();
    this.#calls.onDone({text: "", heardAs: this.#language === "hi" ? "Hindi" : "English", ...result});
  }
}

const letters = text => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

const notHeard = code => ({
  ...elevenProblem(code, "hear", FINAL.has(code) && Recognition ? "listens with this browser's own recognition" : "can't hear you"),
  isFinal: FINAL.has(code),
});

function englishHere() {
  // The English of the owner's country. Many phones in India are set to American English, which mishears Indian names.
  return /Kolkata|Calcutta/.test(Intl.DateTimeFormat().resolvedOptions().timeZone) ? "en-IN"
    : navigator.languages?.find(language => /^en-/i.test(language)) ?? "en-US";
}
