// What the Android app does by itself for others to see, a message or a call, is shown for a few seconds before. Whoever sees
// or hears that it is wrong can stop it.

import {isIOS} from "./device.js";
import {make, makeButton} from "./dom.js";
import {phone} from "./phone.js";

const SECONDS = 4;

export function placeOf(href) {
  // The app instead of the web page. On an iPhone a page that opens another one is gone itself, and an app leaves Jarvis as it is.
  const place = href.replace(/^https:\/\/wa\.me\/(\d*)\??/, (_, number) => `whatsapp://send?${number ? `phone=${number}&` : ""}`);
  if (!isIOS) return place;
  return place.replace(/^https:\/\/(?:www\.|m\.)?youtube\.com\//, "youtube://www.youtube.com/").replace(/^https:\/\/www\.instagram\.com\/$/, "instagram://app")
    .replace(/^https:\/\/mail\.google\.com\/$/, "googlegmail://").replace(/^https:\/\/open\.spotify\.com\/search\//, "spotify:search:");
}

export function goTo({button: {href}}) {
  // Opens the phone app or WhatsApp at once. An iPhone asks "Call ...?" itself, and no page can take that away.
  location.href = placeOf(href);
}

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

export function askForContacts(who, give) {
  // A page sees the contacts only after they were given to it once. Many can be given at a time, so that it asks no second time.
  const box = make("dialog", "going");
  const close = () => { box.close(); box.remove(); };
  box.append(make("h2", "", who ? `Who is ${who}?` : "Your contacts"), make("p", "", "Mark everybody you call or write to, then Done. I remember them, so this is only once."),
    makeButton("main large", "Open my contacts", () => { close(); give(); }), makeButton("large", "Close", close));
  box.addEventListener("cancel", event => { event.preventDefault(); close(); });
  document.body.append(box);
  box.showModal();
}

export function whomToCall(people, act) {
  // One large button for each number. In a browser only a link that is touched may open the phone app.
  const box = make("dialog", "going");
  const close = () => { box.close(); box.remove(); };
  const all = people.flatMap(person => person.numbers.slice(0, 3).map(number => ({person, number}))).slice(0, 6);
  box.append(make("h2", "", people.length > 1 ? "Whom shall I call?" : `Call ${people[0].name}`));
  for (const {person, number} of all) {
    // The number only where somebody has more than one
    const label = person.numbers.length > 1 ? `${person.name}, ${number}` : person.name;
    if (phone) {
      box.append(makeButton("main large", label, () => { close(); act(person, number); }));
      continue;
    }
    const link = make("a", "button main large", label);
    link.href = `tel:${number}`;
    link.addEventListener("click", () => { act(person, number); setTimeout(close, 300); });
    box.append(link);
  }
  box.append(makeButton("large", "Close", close));
  box.addEventListener("cancel", event => { event.preventDefault(); close(); });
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
