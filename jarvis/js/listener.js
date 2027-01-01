// Listening: which ear is used, and what a press means. A short touch listens until the owner has finished; a long one
// listens as long as it lasts.

import {canRecord, isFragile, Recognition} from "./device.js";
import {DeviceEar, LiveEar} from "./ear.js";
import {phone} from "./phone.js";
import {earProblem} from "./problems.js";

export const HOLD_AFTER = 400;

export class Listener {
  // idle, opening or open
  state = "idle";

  #settings;
  #calls;
  #ear = null;
  #along = null;

  constructor(settings, calls) {
    // calls: onChange(), onLevel(value), onWords(text), onSaid(text, heardAs), onProblem(problem), onNothing(wasAsked)
    this.#settings = settings;
    this.#calls = calls;
  }

  get kind() {
    // "eleven", "device", or null if this browser has neither
    if (this.#settings.elevenKey && canRecord && !this.#settings.elevenCannotHear) return "eleven";
    return Recognition ? "device" : null;
  }

  get usesPhone() {
    return this.kind === "device" && Boolean(phone);
  }

  get canHold() {
    // The recognition of an iPhone must not be cut short, or it hears nothing the next time.
    return this.kind === "eleven" || !isFragile;
  }

  get isHeld() {
    return Boolean(this.#ear?.isHeld);
  }

  get isOn() {
    return this.state !== "idle";
  }

  get canHearItsName() {
    // The ear for the name holds the microphone, and that makes the recognition of an iPhone deaf.
    return this.kind === "eleven" || (this.kind === "device" && !isFragile);
  }

  get isOverhearing() {
    return Boolean(this.#along);
  }

  get canOverhear() {
    // A microphone makes the voice of an iPhone quiet.
    return this.kind === "eleven" && !isFragile;
  }

  overhear(onWords, onEnd = () => {}) {
    // Hears along while Jarvis speaks. Its own voice is taken out by the phone as far as it can; the words tell the rest.
    if (this.#ear || this.#along || !this.canOverhear) return;
    const mine = {wasAsked: false};
    const ear = new LiveEar(this.#settings.elevenKey, {
      onOpen: () => {}, isOrder: () => false,
      onLevel: value => { if (this.#ear === ear) this.#calls.onLevel(value); },
      onWords: text => { if (this.#along?.ear === ear) onWords(text); else if (this.#ear === ear) this.#calls.onWords(text); },
      onDone: result => { if (this.#along?.ear === ear) { this.#along = null; onEnd(result); } else this.#finish(ear, result, mine.wasAsked); },
    });
    ear.isHeld = false;
    ear.language = this.#settings.language;
    ear.isOverhearing = true;
    this.#along = {ear, mine};
    ear.start();
  }

  takeOver({echo = "", hasBegun = false, wasAsked = false} = {}) {
    // echo: what Jarvis said in the meantime. hasBegun: the owner is already speaking.
    // What was only overheard is meant for Jarvis. Nothing of it is lost, as it would be if another ear had to open first.
    if (!this.#along) return false;
    const {ear, mine} = this.#along;
    this.#along = null;
    mine.wasAsked = wasAsked;
    this.#ear = ear;
    ear.wasAsked = wasAsked;
    ear.takeOver(echo, hasBegun);
    this.#set("open");
    return true;
  }

  stopOverhearing() {
    const along = this.#along;
    this.#along = null;
    along?.ear.cancel();
  }

  start({isHeld, wasAsked = false, echo = ""}) {
    // wasAsked: Jarvis has asked something and waits for the answer. Silence is no reason to complain then.
    if (this.#ear) return;
    if (!isHeld && this.takeOver({echo, wasAsked})) return;
    this.stopOverhearing();
    if (!this.kind) return this.#calls.onProblem(earProblem("no_ears"));
    const calls = {
      onOpen: () => { this.#set("open"); },
      onLevel: value => this.#calls.onLevel(value),
      onWords: text => this.#calls.onWords(text),
      isOrder: text => this.#calls.isOrder?.(text) ?? false,
      onDone: result => this.#finish(ear, result, wasAsked),
    };
    const ear = this.kind === "eleven" ? new LiveEar(this.#settings.elevenKey, calls) : new DeviceEar(this.#settings.language, calls);
    this.#ear = ear;
    ear.isHeld = isHeld;
    ear.language = this.#settings.language;
    ear.wasAsked = wasAsked;
    this.#set("opening");
    ear.start();
  }

  letGoAtOnce() {
    // The touch was short, so from now on a pause ends it.
    if (this.#ear) {
      this.#ear.isHeld = false;
      this.#ear.wake();
    }
    this.#calls.onChange();
  }

  finish() {
    this.#ear?.release();
    this.#calls.onChange();
  }

  cancel() {
    this.#ear?.cancel();
  }

  #finish(ear, {text, heardAs, problem, isCancelled}, wasAsked) {
    if (this.#ear !== ear) return;
    this.#ear = null;
    // Another key helps, but not another try with this one.
    if (problem?.isFinal && Recognition) this.#settings.elevenCannotHear = true;
    this.#set("idle");
    if (problem) this.#calls.onProblem(problem);
    else if (text) this.#calls.onSaid(text, heardAs);
    else if (!isCancelled) this.#calls.onNothing(wasAsked);
  }

  #set(state) {
    this.state = state;
    this.#calls.onChange();
  }
}
