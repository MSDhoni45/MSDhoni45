// What the Android app does by itself for others to see, a message or a call, is shown for a few seconds before. Whoever sees
// or hears that it is wrong can stop it.

import {make, makeButton} from "./dom.js";

const SECONDS = 4;

export function offer(card) {
  // In a browser another app opens only by the owner's touch. So the button comes at once, large and alone.
  const box = make("dialog", "going");
  const close = () => { box.close(); box.remove(); };
  const go = make("a", "button main large", card.button.label);
  go.href = card.button.href;
  if (/^https?:/.test(go.href)) go.target = "_blank";
  go.rel = "noopener noreferrer";
  go.addEventListener("click", () => setTimeout(close, 300));
  box.append(make("h2", "", card.title), ...card.facts.map(([, value]) => make("p", "", value)), ...(card.text ? [make("blockquote", "", card.text)] : []),
    go, makeButton("large", "Close", close));
  document.body.append(box);
  box.showModal();
}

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
