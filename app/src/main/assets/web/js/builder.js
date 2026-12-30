// Without a Claude key, what needs thinking goes to a page of the owner in Claude itself, which thinks with the account they are
// signed in to. The words go along in the part of the address behind #, which is never sent to a server by itself.

import {phone} from "./phone.js";

const PAGE = "https://claude.ai/artifact/HyePXTkgG4UAJ62Uqfp9dm";
const MAKES = /\b(?:make|made|build|create|design)\b.*\b(?:web ?site|site|page|app|game|portfolio|invitation|dashboard|shop|store)\b|\b(?:website|web site|landing page)\b/i;
const ASKS = /^\W*(?:who|what|when|where|why|how|which|is|are|does|do|did|can|could|will|tell me|explain|search|find|write|give me|help me|translate|suggest)\b(?:\W+[\w']+){2,}/i;

export const isForClaude = words => MAKES.test(words) || ASKS.test(words);

export function goToClaude(words) {
  const sent = words.normalize("NFKD").replace(/['\u2019\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 280);
  const address = `${PAGE}#do-${sent}`;
  if (!phone?.open(address)) location.href = address;
}
