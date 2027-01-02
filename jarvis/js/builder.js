// Without a Claude key, a question that needs thinking goes to the owner's own Claude: its app or page opens with the words filled in.
// Websites are made here, in Jarvis (brief.js and local.js).

import {mindCard} from "./actions.js";
import {phone} from "./phone.js";

const ASKS = /^\W*(?:who|what|when|where|why|how|which|is|are|does|do|did|can|could|will|tell me|explain|search|find|write|give me|help me|translate|suggest)\b(?:\W+[\w']+){2,}/i;

// The owner's own page in Claude that builds a website before their eyes, with the owner's own Claude
const BUILDER = "https://claude.ai/artifact/HyePXTkgG4UAJ62Uqfp9dm";

export function goToBuilder(words) {
  const sent = words.normalize("NFKD").replace(/['\u2019\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 280);
  const address = `${BUILDER}#do-${sent}`;
  if (!phone?.open(address)) location.href = address;
}

export const isForClaude = words => ASKS.test(words);

export function goToClaude(words) {
  const address = mindCard({where: "claude", task: words.slice(0, 1500)}).button.href;
  if (!phone?.open(address)) location.href = address;
}
