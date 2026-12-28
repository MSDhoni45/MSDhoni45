// Records a video or takes a photo with the camera of this device. It begins by itself, and the owner sees that it runs.

import {giveFile} from "./actions.js";
import {make, makeButton} from "./dom.js";
import {phone} from "./phone.js";
import {base64} from "./sound.js";

const LONGEST = 10 * 60_000;
const PIECE = 300_000;
const KINDS = ["video/mp4", "video/webm;codecs=vp8,opus", "video/webm"];

let running = null;
export const isRecording = () => Boolean(running);
export const stopRecording = () => { running?.stop(); return Boolean(running); };

export async function record({front = false, seconds = 0, onChange = () => {}}) {
  // Resolves as soon as it runs. Throws the error of the browser if the camera isn't allowed.
  if (running) return;
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {facingMode: front ? "user" : "environment", width: {ideal: 1280}, height: {ideal: 720}}, audio: true});
  const box = make("dialog", "going recording");
  const title = make("h2", "", "Recording");
  const picture = make("video");
  Object.assign(picture, {srcObject: stream, muted: true, playsInline: true, autoplay: true});
  const kind = KINDS.find(one => MediaRecorder.isTypeSupported(one)) ?? "";
  const recorder = new MediaRecorder(stream, {...(kind ? {mimeType: kind} : {}), videoBitsPerSecond: 2_500_000});
  const parts = [];
  const began = Date.now();
  const clock = setInterval(() => {
    const gone = Math.floor((Date.now() - began) / 1000);
    title.textContent = `Recording ${Math.floor(gone / 60)}:${String(gone % 60).padStart(2, "0")}`;
    if (Date.now() - began > (seconds ? seconds * 1000 : LONGEST)) stop();
  }, 250);
  const stop = () => { if (recorder.state !== "inactive") recorder.stop(); };
  const button = makeButton("main large", "Stop", stop);
  const close = () => { box.close(); box.remove(); };
  recorder.ondataavailable = ({data}) => { if (data.size) parts.push(data); };
  recorder.onstop = () => {
    clearInterval(clock);
    stream.getTracks().forEach(track => track.stop());
    running = null;
    onChange();
    const type = (recorder.mimeType || kind || "video/mp4").split(";")[0];
    const file = new File(parts, `jarvis-${new Date(began).toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${type.endsWith("webm") ? "webm" : "mp4"}`, {type});
    title.textContent = "Your video";
    Object.assign(picture, {srcObject: null, src: URL.createObjectURL(file), muted: false, controls: true});
    const said = make("p", "small");
    button.replaceWith(makeButton("main large", "Save or share", async () => {
      said.textContent = "One moment…";
      said.textContent = await save(file).catch(() => false) ? "Handed over." : "Not saved.";
    }), makeButton("large", "Close", close), said);
  };
  box.addEventListener("cancel", event => { event.preventDefault(); if (running) stop(); else close(); });
  box.append(title, picture, button);
  document.body.append(box);
  box.showModal();
  recorder.start(1000);
  running = {stop};
  onChange();
}

async function save(file) {
  if (!phone?.saveChunk) return giveFile(file, file.name);
  // The apps take it over the bridge, bit by bit.
  const bytes = new Uint8Array(await file.arrayBuffer());
  for (let at = 0; at < bytes.length; at += PIECE) if (!phone.saveChunk(base64(bytes.subarray(at, at + PIECE)), at === 0)) return false;
  return phone.saveDone(file.name, file.type);
}
