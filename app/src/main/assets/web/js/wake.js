// "Jarvis" and "Hey Jarvis": listens for the name while the app is open. Everything happens on this device: the sound goes through three
// small models of openWakeWord (CC BY-NC-SA 4.0, for private use only) and is thrown away. Nothing is sent or kept.

import {Louder} from "./aside.js";
import {canRecord} from "./device.js";
import {onPhone, phone} from "./phone.js";
import {loudness, Resampler, useSound} from "./sound.js";
import {loadSpotter, NameSpotter, SURE, SURE_SHORT} from "./spotter.js";
import {scriptAddress} from "./updates.js";

const RATE = 16_000;
const REST_AFTER = 2000;
const TRY_AGAIN_AFTER = 4000;
const FOLDER = new URL("../wake/", import.meta.url).href;

export const canWake = Boolean(phone) || canRecord && typeof WebAssembly === "object";

let models = null;

function load() {
  // About 18 MB the first time. The service worker keeps them.
  models ??= (async () => {
    const ort = await import(`${FOLDER}ort.wasm.min.mjs`);
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = FOLDER;
    return loadSpotter(ort, FOLDER);
  })();
  models.catch(() => { models = null; });
  return models;
}

export class PhoneWakeEar {
  // In the Android app the phone listens for the name, also while other apps are open. Here it is only told when to let go
  // of the microphone.
  state = "off";

  constructor({onName, onChange}) {
    onPhone("name", onName);
    onPhone("permissions", () => { this.#look(); onChange(); });
  }

  want(isWanted) {
    phone.wake(isWanted);
    this.#look();
  }

  touched() {}

  #look() {
    this.state = phone.isListening() ? "on" : "off";
  }
}

export class WakeEar {
  // off, starting, on or blocked: the owner has to touch the screen once, or doesn't allow the microphone
  state = "off";

  #onName;
  #onChange;
  #isWanted = false;
  #turn = 0;
  #context = null;
  #stream = null;
  #lock = null;
  #heardAt = 0;

  // Whether Jarvis is speaking. Then a voice that is clearly louder counts like its name.
  isSpeaking = false;
  #louder = new Louder();

  constructor({onName, onChange}) {
    this.#onName = onName;
    this.#onChange = onChange;
  }

  want(isWanted) {
    if (this.#isWanted === isWanted) return;
    this.#isWanted = isWanted;
    if (isWanted) this.#start();
    else this.#stop("off");
  }

  touched() {
    // A phone lets the microphone begin only after a touch.
    if (this.#isWanted && this.state === "blocked") this.#start();
    else this.#context?.resume().catch(() => {});
  }

  async #start() {
    const turn = ++this.#turn;
    const isOld = () => turn !== this.#turn;
    this.#set("starting");
    let [context, stream] = [null, null];
    try {
      useSound("play-and-record");
      context = new AudioContext();
      stream = await navigator.mediaDevices.getUserMedia(
        {audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true}});
      const spotter = new NameSpotter(await load());
      await Promise.race([context.resume(), new Promise(resolve => { setTimeout(resolve, 1500); })]);
      if (!isOld() && context.state !== "running") throw new DOMException("Needs a touch", "NotAllowedError");
      await context.audioWorklet.addModule(scriptAddress("js/mic.js"));
      if (isOld()) return close(context, stream);
      const microphone = new AudioWorkletNode(context, "microphone", {numberOfOutputs: 0});
      const resampler = new Resampler(context.sampleRate, RATE);
      let last = Promise.resolve();
      let behind = 0;
      microphone.port.onmessage = ({data}) => {
        const samples = resampler.push(data);
        if (!this.isSpeaking) this.#louder.forget();
        else if (!isOld() && this.#louder.hears(loudness(samples), performance.now())) {
          this.#louder.forget();
          this.#onName("loud");
          return;
        }
        // A slow phone leaves something out rather than hear the name late.
        if (isOld() || behind > 12) return;
        behind++;
        last = last.then(() => isOld() ? 0 : spotter.push(samples)).then(sure => this.#judge(sure, spotter.short, isOld), () => {})
          .finally(() => { behind--; });
      };
      context.createMediaStreamSource(stream).connect(microphone);
      // Another app, such as a phone call, has taken the microphone.
      stream.getTracks()[0].onended = () => { if (!isOld()) this.#again(); };
      [this.#context, this.#stream] = [context, stream];
      this.#set("on");
      this.#stayAwake(isOld);
    } catch (error) {
      close(context, stream);
      if (isOld()) return;
      this.#set("blocked");
      if (error.name !== "NotAllowedError") setTimeout(() => { if (!isOld() && this.state === "blocked") this.#again(); }, TRY_AGAIN_AFTER);
    }
  }

  #again() {
    this.#stop("off");
    if (this.#isWanted) this.#start();
  }

  #judge(sure, short, isOld) {
    if (isOld() || (sure < SURE && short < SURE_SHORT) || performance.now() - this.#heardAt < REST_AFTER) return;
    this.#heardAt = performance.now();
    this.#onName(sure < SURE ? "short" : "");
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

  #stop(state) {
    this.#turn++;
    this.#lock?.release().catch(() => {});
    close(this.#context, this.#stream);
    [this.#context, this.#stream, this.#lock] = [null, null, null];
    this.#set(state);
  }

  #set(state) {
    if (this.state === state) return;
    this.state = state;
    this.#onChange();
  }
}

function close(context, stream) {
  stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
  if (context && context.state !== "closed") context.close().catch(() => {});
}
