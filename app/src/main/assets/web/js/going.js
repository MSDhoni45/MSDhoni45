// What the Android app does by itself for others to see, a message or a call, is shown for a few seconds before. Whoever sees
// or hears that it is wrong can stop it.

import {make, makeButton} from "./dom.js";

const SECONDS = 4;

export function goesAhead({title, facts, text = ""}, signal) {
  return new Promise(resolve => {
    const box = make("dialog", "going");
    const left = make("p", "small");
    let seconds = SECONDS;
    const end = answer => {
      clearInterval(clock);
      box.close();
      box.remove();
      resolve(answer);
    };
    const show = () => { left.textContent = `In ${seconds} ${seconds === 1 ? "second" : "seconds"}`; };
    const clock = setInterval(() => { if (--seconds) show(); else end(true); }, 1000);
    box.append(make("h2", "", title), ...facts.map(fact => make("p", "", fact)), ...(text ? [make("blockquote", "", text)] : []), left,
      makeButton("main large", "Stop", () => end(false)), makeButton("large", "Now", () => end(true)));
    box.addEventListener("cancel", event => { event.preventDefault(); end(false); });
    signal?.addEventListener("abort", () => { if (box.isConnected) end(false); });
    document.body.append(box);
    show();
    box.showModal();
  });
}
