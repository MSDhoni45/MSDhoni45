// Without a Claude key, a question that needs thinking goes to the owner's own Claude: its app or page opens with the words filled in.
// Websites are made here, in Jarvis (brief.js and local.js).

import {mindCard} from "./actions.js";
import {phone} from "./phone.js";

const ASKS = /^\W*(?:who|what|when|where|why|how|which|is|are|does|do|did|can|could|will|tell me|explain|search|find|write|give me|help me|translate|suggest)\b(?:\W+[\w']+){2,}/i;

export const isForClaude = words => ASKS.test(words);

export function goToClaude(words) {
  const address = mindCard({where: "claude", task: words.slice(0, 1500)}).button.href;
  if (!phone?.open(address)) location.href = address;
}
