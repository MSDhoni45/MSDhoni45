// What somebody wants of a website, as they say it: which kind, for whom, with which products, and what it should look like.

export const KINDS = {
  shop: ["Online shop", /\b(?:shop|store|e-?commerce|sell(?:ing)?|products?|boutique|jewell?ery|clothing|dukaan|dukan)\b/i],
  food: ["Restaurant or café", /\b(?:restaurant|caf[eé]|coffee|food|bakery|kitchen|dhaba|hotel menu|sweets?|pizza|cloud kitchen)\b/i],
  portfolio: ["Portfolio", /\b(?:portfolio|my work|photographer|photography|designer|artist|film ?maker|personal|resume)\b/i],
  service: ["Business or services", /\b(?:business|company|agency|services?|studio|consult\w*|clinic|doctor|gym|salon|coaching|school|real estate|lawyer|startup|app)\b/i],
  event: ["Event or invitation", /\b(?:event|wedding|invitation|birthday|party|concert|launch)\b/i],
};
export const LOOKS = {
  clean: ["Clean and light", /\b(?:clean|light|white|simple|minimal|modern|bright)\b/i], dark: ["Dark and bold", /\b(?:dark|black|bold|night|cinematic)\b/i],
  warm: ["Warm and natural", /\b(?:warm|natural|earthy|brown|cream|organic|cosy)\b/i], fun: ["Colourful and fun", /\b(?:colou?rful|fun|playful|vibrant|bright colou?rs)\b/i],
  rich: ["Elegant and rich", /\b(?:elegant|luxury|luxurious|royal|premium|rich|classy|gold(?:en)?)\b/i],
};
export const COLOURS = {red: "#d3263a", blue: "#1f5eff", green: "#14804a", yellow: "#f2b705", orange: "#f06a1d", pink: "#e0408a", purple: "#7a3ff2", violet: "#7a3ff2", black: "#111111", gold: "#b88a2b", golden: "#b88a2b", teal: "#0b8a8f", brown: "#7b4a2a", maroon: "#7d1f36", navy: "#1c2f6b", grey: "#5a6370", gray: "#5a6370"};

const PLACE = "(?:web ?-?sites?|web ?-?pages?|sites?|landing ?-?pages?|home ?-?pages?|portfolio|online (?:shop|store))";
const MAKES = new RegExp(`\\b(?:make|made|build|create|design|redesign|copy|clone|rebuild|replicate|code|develop|complete|bana\\w*|banwa\\w*)\\b.*\\b${PLACE}\\b`, "i");
const WANTS = new RegExp(`\\b(?:i |we )?(?:want|need|get)(?: me)? (?:an?|my own|new|one)\\b.*\\b${PLACE}\\b|\\b${PLACE}\\b.*\\b(?:bana\\w*|banwa\\w*|chahiye|copy|clone)\\b|वेबसाइट.*(?:बना|चाहिए)`, "i");
// "I want the meek a website" is what a small recogniser makes of it.
const WISHES = new RegExp(`\\bi (?:want|need|would like)\\b(?!.*\\b(?:see|open|visit|look at|go to|show|check)\\b).*\\b${PLACE}\\b`, "i");
const ASKS = /^\W*(?:how|what|why|when|who|which|can you explain|tell me about|open|show|go to|visit)\b/i;
const COPIES = /\b(?:copy|clone|replicate|same (?:as|to same)|exact(?:ly)? like|duplicate)\b/i;
const ENDS = "com|in|org|net|io|ai|co|app|dev|uk|ae|edu|gov|shop|store|studio|me|xyz|online|site";
const ADDRESS = new RegExp(`(?:https?:\\/\\/)?((?:[a-z0-9-]+(?:\\.| dot ))+(?:${ENDS}))\\b((?:\\/[^\\s"'<>]*)?)`, "i");

export function addressIn(words) {
  // The owner's own one, however it was heard: "Inflanexus", "Influenex", "influ nexus"
  if (/\binfl\w{0,4}[\s-]?n[ei]x\w*/i.test(words)) return "https://www.influnexus.com";
  const [, host, path = ""] = ADDRESS.exec(words) ?? [];
  if (!host) {
    // "Copy the Zara website", "copy the website of Zara"
    const [, one, other] = /\b(?:copy|clone|replicate|like|same as)\s+(?:the\s+)?(?:(?:web ?site|site|page)\s+(?:of|from)\s+([a-z0-9]{3,20})\b|([a-z0-9]{3,20})(?:['’]s)?\s+(?:web ?site|site|page)\b)/i.exec(words) ?? [];
    const brand = (one ?? other ?? "").toLowerCase();
    return brand && !/^(?:this|that|the|same|old|new|whole|entire|exact|their|his|her|its|another|other|good|nice|modern|simple|landing|home|web|first|any|some|shop|store|company|business|portfolio)$/.test(brand) ? `https://www.${brand}.com` : "";
  }
  return host ? `https://${host.toLowerCase().replace(/ dot /g, ".")}${path.replace(/[.,!?]+$/, "")}` : "";
}

export function itemsIn(words) {
  // "Silver ring 799, gold chain for 2500 rupees and earrings" as [{name, price}]. The price is the last number: an iPhone 17 Pro
  // for 134900 doesn't cost 17, and the 26 of a Galaxy S26 is no price at all.
  return words.split(/\s*(?:[;\n•]|,(?!\d{2,3}\b)|\.\s+(?=\D)|\band\b|\baur\b|\bplus\b)\s*/i).map(part => {
    const plain = part.replace(/[.\s]+$/, "");
    const [, before, sign, digits, unit] = /^(.*?)(?:^|\s+)((?:(?:for|at|costs?|price(?: is)?|is|of|rs\.?|inr|[-:–@₹])\s*)*)(\d[\d,]*(?:\.\d+)?)\s*(\/-|rs\.?|rupees?|rupaye|inr|₹)?(?:\s+(?:each|only))?$/i.exec(plain) ?? [null, plain, "", "", ""];
    const isPrice = Boolean(digits) && (Boolean(sign.trim() || unit) || Number(digits.replace(/,/g, "")) >= 20);
    const name = (isPrice ? before : plain).replace(/^\W*(?:(?:the|a|an|some|my|products? (?:are|is|like)?|we sell|i sell|sell(?:ing)?|like|add)\s+)+/i, "").replace(/\s+/g, " ").replace(/^[\s,:-]+|[\s,.:-]+$/g, "");
    return {name: /^[a-z][A-Z]/.test(name) ? name : name && name[0].toUpperCase() + name.slice(1), price: isPrice ? digits.replace(/,/g, "") : ""};
  }).filter(({name}) => name.length > 1).slice(0, 24);
}

const pick = (all, words) => Object.entries(all).find(([, [, says]]) => says.test(words))?.[0] ?? "";
export const kindIn = words => pick(KINDS, words);
export const lookIn = words => pick(LOOKS, words);
export const colourIn = words => COLOURS[Object.keys(COLOURS).find(name => new RegExp(`\\b${name}\\b`, "i").test(words))] ?? "";

export function wishIn(text) {
  // What is known already from the first sentence, or null if no website is wanted
  const words = text.replace(/^\W*(?:(?:hey|hi|hello|ok|okay)\W+)?jarvis\b\W*/i, "").trim();
  const address = addressIn(words);
  const isCopy = COPIES.test(words) && (Boolean(address) || new RegExp(`\\b${PLACE}\\b`, "i").test(words));
  if (ASKS.test(words) || !(isCopy || MAKES.test(words) || WANTS.test(words) || WISHES.test(words))) return null;
  const [, called] = /\b(?:called|named|name is|naam)\s+["“]?(.{2,40}?)["”]?(?=[.,!?]|\s+(?:with|and|that|which|in|selling|for|where)\b|$)/i.exec(words) ?? [];
  const [, sold] = /\b(?:selling|that sells?|with (?:these |the |my )?products?|products? (?:are|is)|i sell|we sell)\s*[:,]?\s*(.{3,600})$/is.exec(words) ?? [];
  // "Gold chain" is a product, and no wish for a golden page.
  const about = words.replace(sold ?? "\0", "").replace(called ?? "\0", "");
  const isLike = !isCopy && Boolean(address);
  return {
    text: words, isCopy, address, isLike, name: called ? called.replace(/\b\w/, one => one.toUpperCase()) : "", kind: kindIn(words.replace(/\bmake\b.*?\b(?:a|an)\b/i, "")), look: lookIn(about), colour: colourIn(about),
    items: sold ? itemsIn(sold) : [], isDetailed: words.length > 220,
  };
}
