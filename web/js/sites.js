// The web pages Jarvis builds. Each is one whole file, kept on this device, and can be changed bit by bit.

import {giveFile} from "./actions.js";
import {lookAt, phone} from "./phone.js";

const MOST = 20;
const LONGEST = 400_000;

export class Sites {
  #sites;
  #keep;

  constructor({sites = [], keep}) {
    this.#sites = sites;
    this.#keep = keep;
  }

  get all() {
    return this.#sites;
  }

  find(id) {
    return this.#sites.find(site => site.id === id) ?? null;
  }

  add(name, html) {
    const number = Math.max(0, ...this.#sites.map(({id}) => Number(id.slice(1)))) + 1;
    const site = {id: `w${number}`, name: name.trim().slice(0, 80), html: whole(html), at: Date.now()};
    this.#sites.unshift(site);
    this.#sites.length = Math.min(this.#sites.length, MOST);
    this.#save();
    return site;
  }

  rewrite(site, html) {
    site.html = whole(html);
    site.at = Date.now();
    this.#save();
    return site;
  }

  change(site, find, replace) {
    // Returns how often the words were there. Only a single place is changed, so that nothing happens by mistake.
    const count = site.html.split(find).length - 1;
    if (count === 1) {
      site.html = whole(site.html.replace(find, () => replace));
      site.at = Date.now();
      this.#save();
    }
    return count;
  }

  #save() {
    this.#keep({sites: this.#sites});
  }
}

function whole(html) {
  if (html.length > LONGEST) throw new RangeError("too long");
  return /^\s*<!doctype/i.test(html) ? html : `<!DOCTYPE html>\n${html}`;
}

export const see = site => lookAt({html: site.html});

export function siteFile({name, html}) {
  const safe = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "website";
  return new File([html], `${safe}.html`, {type: "text/html"});
}

let openLive = null;
export const useStudio = open => { openLive = open; };

export function siteCard(site) {
  const save = {label: "Share or save the file", act: () => phone?.shareFile ? phone.shareFile(siteFile(site).name, site.html) : giveFile(siteFile(site), site.name)};
  const open = {label: "Open the website", act: () => { openLive(site); return true; }};
  return {
    icon: "globe", title: site.name, facts: [], note: "Shows the page. It is on this device only until you put it online.",
    button: open, others: [save],
  };
}
