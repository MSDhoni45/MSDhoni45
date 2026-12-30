// "Pay 500 rupees to Myra": the payment app opens with the person and the amount filled in. Jarvis never pays by itself and never
// sees a PIN. A UPI ID is asked for once, or read from a QR code, and kept on this device under the person's name.

import {NotPossible, PAY_NAMES, payCard} from "./actions.js";
import {plain} from "./contacts.js";
import {make, makeButton} from "./dom.js";
import {phone} from "./phone.js";
import {readPhoto} from "./photo.js";
import {read, write} from "./store.js";

const SMALL = {one: 1, a: 1, two: 2, to: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5, das: 10, bees: 20, pachas: 50};
const LARGE = {hundred: 100, sau: 100, so: 100, thousand: 1000, hazaar: 1000, hazar: 1000, hajar: 1000, k: 1000, lakh: 100_000, lac: 100_000};
const COUNTS = `(?:${[...Object.keys(SMALL).filter(word => !/^(?:a|to|for|do|so)$/.test(word)), ...Object.keys(LARGE).filter(word => word !== "so"), "a hundred", "a thousand", "do sau", "do hazaar", "and"].join("|")})`;
const AMOUNT = `(?:rs\\.?|inr|rupees|₹)?\\s*((?:\\d[\\d,]*(?:\\.\\d{1,2})?)(?:\\s*(?:k|hundred|thousand|lakh|sau|hazaar|hazar))?|${COUNTS}(?:[\\s-]+${COUNTS})*)\\s*(?:rs\\.?|rupees?|rupaye|rupay|rupya|bucks|₹|/-)?`;
const WHERE = "(?:\\s+(?:on|using|with|by|through|via|from|se)\\s+(phone ?pe|google pay|g ?pay|paytm|upi))?";
const PAYS = [
  new RegExp(`^(?:pay|send|transfer|give)\\s+${AMOUNT}\\s+(?:to\\s+)?(?!on\\b|using\\b|via\\b)(.{2,50}?)${WHERE}$`, "i"),
  new RegExp(`^(?:pay|send|transfer|give)\\s+(?:to\\s+)?(.{2,40}?)\\s+${AMOUNT}${WHERE}$`, "i"),
  new RegExp(`^(.{2,40}?)\\s+ko\\s+${AMOUNT}\\s*(?:bhejo|bhej do|de do|do|pay karo|transfer karo)$`, "i"),
];

export function amountOf(words) {
  // "1,500", "2 thousand", "two thousand five hundred". 0 if it isn't a number.
  let [sum, part] = [0, 0];
  for (const word of words.toLowerCase().replace(/,/g, "").replace(/(\d)k\b/, "$1 k").split(/[\s-]+/)) {
    if (/^\d+(?:\.\d+)?$/.test(word)) part += Number(word);
    else if (LARGE[word]) {
      part = (part || 1) * LARGE[word];
      if (LARGE[word] > 100) [sum, part] = [sum + part, 0];
    } else if (SMALL[word]) part += SMALL[word];
    else if (word !== "and") return 0;
  }
  return sum + part;
}

export function wantsPay(words) {
  // {who, amount, app}, or null if it isn't about paying. Without an amount it is null, too: "send flowers to Myra" is no payment.
  const said = words.trim().replace(/[.!?]+$/, "").replace(/^(?:(?:hey|hi|ok|okay)[\s,]+)?(?:jarvis[\s,.!]+)?(?:(?:please|can you|could you|i want you to|i want to|i need to)\s+)*/i, "");
  for (const [place, pattern] of PAYS.entries()) {
    const found = pattern.exec(said);
    if (!found) continue;
    const [who, count] = place ? [found[1], found[2]] : [found[2], found[1]];
    const amount = amountOf(count);
    // "Send 2 messages to Myra", "give 5 ideas for a film"
    const isMoney = /₹|\brs\b|rupee|rupay|rupya|\binr\b|bucks/i.test(said) || /^\W*(?:pay|transfer)\b/i.test(said) || Boolean(found[3]);
    if (!amount || !isMoney || /^(?:messages?|emails?|ideas?|photos?|percent)\b/i.test(who)) continue;
    const app = (found[3] ?? "").toLowerCase().replace(/\s/g, "");
    return {who: who.replace(/^(?:rs\.?|rupees?)\s+/i, "").replace(/^(?:to|my)\s+/i, "").trim(), amount, app: {phonepe: "phonepe", googlepay: "gpay", gpay: "gpay", paytm: "paytm"}[app] ?? "any"};
  }
  return null;
}

export function fromCode(code) {
  // What a payment QR code says: upi://pay?pa=name@bank&pn=Name&am=100
  if (!/^upi:\/\/pay\?/i.test(code)) return null;
  const about = new URLSearchParams(code.slice(code.indexOf("?") + 1));
  return about.get("pa") ? {id: about.get("pa"), name: (about.get("pn") ?? "").slice(0, 60), amount: Number(about.get("am")) || 0} : null;
}

const LABELS = {gpay: "Google Pay", phonepe: "PhonePe", paytm: "Paytm", any: "Another UPI app"};

export async function askToPay({name = "", amount = 0, app = "any", id = ""}) {
  // One box: who, how much, and the payment apps. What is missing is asked for in it.
  const kept = await read("upi", {});
  const known = id || kept[plain(name)] || "";
  const box = make("dialog", "going");
  const close = () => { box.close(); box.remove(); };
  const field = (label, value, about) => {
    const line = make("label", "", label);
    const input = Object.assign(document.createElement("input"), {value, autocomplete: "off", autocapitalize: "none", spellcheck: false, ...about});
    line.append(input);
    return [line, input];
  };
  const [toLine, to] = field("UPI ID", known, {placeholder: "name@okaxis", inputMode: "email"});
  const [sumLine, sum] = field("Rupees", amount ? String(amount) : "", {placeholder: "500", inputMode: "decimal"});
  const trouble = make("p", "small");
  trouble.setAttribute("role", "status");
  const pay = where => {
    try {
      const card = payCard({upi_id: to.value, name, amount: sum.value, app: where});
      if (name) write("upi", {...kept, [plain(name)]: to.value.trim()});
      if (!phone?.open(card.button.href)) location.href = card.button.href;
      trouble.textContent = "Check the name in the payment app, then enter your PIN only there. If nothing opened, that app isn't on this phone: choose another.";
    } catch (error) {
      trouble.textContent = error instanceof NotPossible ? error.message : "That didn't work. Please check both lines.";
      (/rupees/.test(trouble.textContent) ? sum : to).focus();
    }
  };
  const pick = Object.assign(document.createElement("input"), {type: "file", accept: "image/*", hidden: true});
  pick.onchange = async () => {
    const [file] = pick.files;
    if (!file) return;
    trouble.textContent = "Reading the QR code\u2026";
    const found = fromCode((await readPhoto(file).catch(() => null))?.code ?? "");
    trouble.textContent = found ? `It pays ${found.name || found.id}.` : "I can't find a payment QR code in that picture.";
    if (found) to.value = found.id;
    if (found?.amount && !sum.value) sum.value = String(found.amount);
  };
  const apps = app === "any" ? PAY_NAMES.filter(one => one !== "any").concat("any") : [app, "any"];
  box.append(make("h2", "", name ? `Pay ${name}` : "Pay"), sumLine, toLine);
  if (!known) box.append(make("p", "small", `I ask for ${name ? `${name}'s` : "the"} UPI ID only once. It stays on this phone.`));
  box.append(makeButton("large", "Read it from a QR picture", () => pick.click()), pick, ...apps.map((one, at) => makeButton(`large${at ? "" : " main"}`, LABELS[one], () => pay(one))), trouble, makeButton("large", "Close", close));
  box.addEventListener("cancel", event => { event.preventDefault(); close(); });
  document.body.append(box);
  box.showModal();
  return Boolean(known);
}
