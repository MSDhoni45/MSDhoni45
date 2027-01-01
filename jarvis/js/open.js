// The ear that needs no touch: it opens with the page and stays open. The microphone is asked for once, its sound goes to
// engine.js, and what comes back are whole sentences. Nothing of it leaves this device.

import {canRecord, isAndroid, isIOS} from "./device.js";
import {phone} from "./phone.js";
import {Louder} from "./aside.js";
import {keepMicrophone, levelOf, loudness, Resampler} from "./sound.js";
import {scriptAddress} from "./updates.js";

const RATE = 16_000;
const FOLDER = new URL("../wake/", import.meta.url).href;
const TRY_AGAIN_AFTER = 3000;
const LONGEST_WAKING = 1500;
// Without the filters for phone calls: they cost sounds that tell one name from another, and they make an iPhone's own voice quiet.
const SOUND_WANTED = {audio: {channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true}};

export const canStayOpen = !phone && canRecord && typeof WebAssembly === "object" && Boolean(window.Worker) && (isIOS || isAndroid);

export class OpenEar {
  // off, starting, loading (the first time, about 60 MB), on, blocked (the owner has to touch the screen once or allow the
  // microphone) or failed
  state = "off";
  isSpeaking = false;

  #calls;
  #isWanted = false;
  #turn = 0;
  #context = null;
  #stream = null;
  #lock = null;
  #engine = null;
  #isReady = false;
  #isDeaf = false;
  #louder = new Louder();
  #isAttended = false;
  // Made in the very moment of a touch: later, behind the question about the microphone, an iPhone no longer counts the touch.
  #touchedContext = null;
  #heardAt = 0;
  #names = [];

  constructor(calls) {
    // calls: onChange(), onLevel(value), onSaid(what), onName()
    this.#calls = calls;
  }

  want(isWanted) {
    if (this.#isWanted === isWanted || this.state === "failed") return;
    this.#isWanted = isWanted;
    if (isWanted) this.#start();
    else this.#stop();
  }

  touched() {
    if (this.#isWanted && this.state === "blocked") {
      this.#touchedContext?.close().catch(() => {});
      this.#touchedContext = new AudioContext();
      this.#touchedContext.resume().catch(() => {});
      this.#start();
    }
    else if (this.#context && this.#context.state !== "running") this.#context.resume().catch(() => {});
  }

  know(names) {
    this.#names = names;
    if (this.#isReady) this.#engine.postMessage({kind: "names", names});
  }

  choose(names) {
    this.#engine?.postMessage({kind: "choices", names});
  }

  attend(is) {
    if (this.#isAttended === is) return;
    this.#isAttended = is;
    this.#engine?.postMessage({kind: "attended", is});
  }

  beDeaf(is, isInterrupted = false) {
    // While Jarvis speaks. It still listens for its name then, so that it can be interrupted, but for nothing else.
    if (this.#isDeaf === is) return;
    this.#isDeaf = is;
    this.#engine?.postMessage({kind: "deaf", is, isInterrupted});
  }

  #think() {
    if (this.#engine) return;
    this.#engine = new Worker(scriptAddress("js/engine.js"), {type: "module"});
    this.#engine.onerror = () => this.#fail();
    this.#engine.onmessage = ({data}) => {
      if (data.kind === "ready") {
        this.#isReady = true;
        this.know(this.#names);
        // What was said to it before it was there
        this.#engine.postMessage({kind: "attended", is: this.#isAttended});
        this.#engine.postMessage({kind: "deaf", is: this.#isDeaf});
        if (this.#context) this.#set("on");
      } else if (data.kind === "failed") {
        this.#fail();
      } else if (data.kind === "name") {
        this.#calls.onName(data.isShort);
      } else if (data.kind === "said") {
        this.#speaks(false);
        this.#calls.onSaid(data);
      } else if (data.kind === "speaking" || data.kind === "nothing") {
        this.#speaks(data.kind === "speaking");
      }
    };
    this.#engine.postMessage({kind: "begin", folder: FOLDER});
  }

  #speaks(is) {
    this.isSpeaking = is;
    this.#calls.onChange();
  }

  #fail() {
    // Then the page listens the old way, with a touch.
    this.#stop();
    this.#engine?.terminate();
    this.#engine = null;
    this.#set("failed");
  }

  async #start() {
    const turn = ++this.#turn;
    const isOld = () => turn !== this.#turn;
    this.#set("starting");
    let [context, stream] = [null, null];
    try {
      this.#think();
      keepMicrophone(true);
      stream = await navigator.mediaDevices.getUserMedia(SOUND_WANTED);
      if (isOld()) return close(null, stream);
      // Made after the microphone is on, because then an iPhone lets it run without a touch.
      context = this.#touchedContext ?? new AudioContext();
      this.#touchedContext = null;
      await Promise.race([context.resume(), new Promise(resolve => { setTimeout(resolve, LONGEST_WAKING); })]);
      if (!isOld() && context.state !== "running") throw new DOMException("Needs a touch", "NotAllowedError");
      await context.audioWorklet.addModule(scriptAddress("js/mic.js"));
      if (isOld()) return close(context, stream);
      const microphone = new AudioWorkletNode(context, "microphone", {numberOfOutputs: 0});
      const resampler = new Resampler(context.sampleRate, RATE);
      microphone.port.onmessage = ({data}) => {
        this.#heardAt = Date.now();
        if (isOld()) return;
        const samples = resampler.push(data);
        if (!this.#isDeaf) {
          this.#calls.onLevel(levelOf(samples));
          this.#louder.forget();
        } else if (this.#louder.hears(loudness(samples), performance.now())) {
          this.#louder.forget();
          this.#calls.onLouder();
        }
        this.#engine?.postMessage({kind: "sound", samples});
      };
      context.createMediaStreamSource(stream).connect(microphone);
      // A phone call or another app has taken the microphone.
      stream.getTracks()[0].onended = () => { if (!isOld()) this.#again(); };
      context.onstatechange = () => { if (!isOld() && context.state === "interrupted") context.resume().catch(() => {}); };
      [this.#context, this.#stream] = [context, stream];
      this.#set(this.#isReady ? "on" : "loading");
      this.#stayAwake(isOld);
      this.#watch(isOld);
    } catch (error) {
      close(context, stream);
      if (isOld()) return;
      this.#set("blocked");
      if (error.name !== "NotAllowedError") setTimeout(() => { if (!isOld() && this.state === "blocked") this.#again(); }, TRY_AGAIN_AFTER);
    }
  }

  #watch(isOld) {
    // After a call, Siri or another app, an iPhone may give no more sound without saying so. Then the microphone is opened anew.
    this.#heardAt = Date.now();
    let silent = 0;
    const clock = setInterval(() => {
      if (isOld()) return clearInterval(clock);
      const [track] = this.#stream?.getTracks() ?? [];
      silent = Date.now() - this.#heardAt > 4000 || track?.muted ? silent + 1 : 0;
      if (silent === 1) this.#context?.resume().catch(() => {});
      if (silent < 3 || document.hidden) return;
      clearInterval(clock);
      this.#again();
    }, 2000);
  }

  #again() {
    this.#stop();
    if (this.#isWanted) this.#start();
  }

  async #stayAwake(isOld) {
    // When the screen goes dark, a phone stops the page and with it the listening.
    try {
      const lock = await navigator.wakeLock?.request("screen");
      if (isOld()) lock?.release();
      else this.#lock = lock;
    } catch {
      // Low battery, for example. Then the screen goes dark as usual.
    }
  }

  #stop() {
    this.#turn++;
    this.#lock?.release().catch(() => {});
    close(this.#context, this.#stream);
    [this.#context, this.#stream, this.#lock] = [null, null, null];
    this.isSpeaking = false;
    keepMicrophone(false);
    this.#set("off");
  }

  #set(state) {
    if (this.state === state) return;
    this.state = state;
    this.#calls.onChange();
  }
}

function close(context, stream) {
  stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
  if (context && context.state !== "closed") context.close().catch(() => {});
}
