// Hears "Hey Jarvis" and "Jarvis" in a stream of sound, with three small models of openWakeWord. Without anything of the page,
// so that it runs in a worker, too.
//
// The models want 80 ms at a time. The first makes a picture of the sound, the second turns three quarters of a second of
// that into 96 numbers, and the third says how much the last 16 of those sound like "Hey Jarvis".

const PIECE = 1280;
const BEFORE = 480;
const [TONES, WINDOW, MOST_FRAMES, NUMBERS, STEPS] = [32, 76, 120, 96, 16];
// The same as in the PC version (jarvis/settings.py)
export const SURE = .3;
// "Jarvis" alone has its own small model. It is a short word, so it has to be surer.
export const SURE_SHORT = .9;

export async function loadSpotter(ort, folder) {
  const [picture, meaning, name, short] = await Promise.all(["melspectrogram", "embedding_model", "hey_jarvis_v0.1", "jarvis"]
    .map(file => ort.InferenceSession.create(`${folder}${file}.onnx`, {executionProviders: ["wasm"]})));
  return {ort, picture, meaning, name, short};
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
