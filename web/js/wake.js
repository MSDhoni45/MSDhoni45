// "Jarvis" and "Hey Jarvis": listens for the name while the app is open. Everything happens on this device: the sound goes through three
// small models of openWakeWord (CC BY-NC-SA 4.0, for private use only) and is thrown away. Nothing is sent or kept.
//
// The models want 80 ms at a time. The first makes a picture of the sound, the second turns three quarters of a second of
// that into 96 numbers, and the third says how much the last 16 of those sound like "Hey Jarvis".

import {canRecord} from "./device.js";
import {onPhone, phone} from "./phone.js";
import {Resampler, useSound} from "./sound.js";
import {scriptAddress} from "./updates.js";

const RATE = 16_000;
const PIECE = 1280;
const BEFORE = 480;
const [TONES, WINDOW, MOST_FRAMES, NUMBERS, STEPS] = [32, 76, 120, 96, 16];
// The same as in the PC version (jarvis/settings.py)
const SURE = .3;
// "Jarvis" alone has its own small model. It is a short word, so it has to be surer.
const SURE_SHORT = .9;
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
    const [picture, meaning, name, short] = await Promise.all(["melspectrogram", "embedding_model", "hey_jarvis_v0.1", "jarvis"]
      .map(file => ort.InferenceSession.create(`${FOLDER}${file}.onnx`, {executionProviders: ["wasm"]})));
    return {ort, picture, meaning, name, short};
  })();
  models.catch(() => { models = null; });
  return models;
}

export class NameSpotter {
  // Takes sound at 16,000 Hz as numbers from -1 to 1, and gives back how sure it is, from 0 to 1.
  #models;
  #sound = new Float32Array();
  #before = new Float32Array(BEFORE);
  #frames = [];
  #meanings = [];
  // How sure it was of "Jarvis" alone in the last sound
  short = 0;
  #lastShort = 0;

  constructor(given) {
    this.#models = given;
  }

  async push(samples) {
    const all = new Float32Array(this.#sound.length + samples.length);
    all.set(this.#sound);
    all.set(samples, this.#sound.length);
    let at = 0;
    let best = 0;
    this.short = 0;
    for (; all.length - at >= PIECE; at += PIECE) best = Math.max(best, await this.#look(all.subarray(at, at + PIECE)));
    this.#sound = all.slice(at);
    return best;
  }

  async #look(piece) {
    const {ort, picture, meaning, name, short} = this.#models;
    const sound = new Float32Array(BEFORE + PIECE);
    sound.set(this.#before);
    // The models know sound as 16-bit numbers.
    for (let n = 0; n < PIECE; n++) sound[BEFORE + n] = piece[n] * 32767;
    this.#before = sound.slice(-BEFORE);
    const drawn = await run(picture, new ort.Tensor("float32", sound, [1, sound.length]));
    for (let from = 0; from + TONES <= drawn.length; from += TONES) {
      this.#frames.push(Float32Array.from(drawn.subarray(from, from + TONES), value => value / 10 + 2));
    }
    this.#frames.splice(0, this.#frames.length - MOST_FRAMES);
    if (this.#frames.length < WINDOW) return 0;
    const seen = new Float32Array(WINDOW * TONES);
    this.#frames.slice(-WINDOW).forEach((frame, n) => seen.set(frame, n * TONES));
    this.#meanings.push(Float32Array.from(await run(meaning, new ort.Tensor("float32", seen, [1, WINDOW, TONES, 1]))));
    this.#meanings.splice(0, this.#meanings.length - STEPS);
    if (this.#meanings.length < STEPS) return 0;
    const heard = new Float32Array(STEPS * NUMBERS);
    this.#meanings.forEach((numbers, n) => heard.set(numbers, n * NUMBERS));
    // A short word has to sound right twice in a row.
    const now = (await run(short, new ort.Tensor("float32", heard.slice(), [1, STEPS, NUMBERS])))[0];
    this.short = Math.max(this.short, Math.min(now, this.#lastShort));
    this.#lastShort = now;
    return (await run(name, new ort.Tensor("float32", heard, [1, STEPS, NUMBERS])))[0];
  }
}

async function run(model, tensor) {
  const answer = await model.run({[model.inputNames[0]]: tensor});
  return answer[model.outputNames[0]].data;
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
