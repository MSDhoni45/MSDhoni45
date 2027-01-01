// The web pages Jarvis builds. Each is one whole file, kept on this device, and can be changed bit by bit.

import {giveFile} from "./actions.js";
import {lookAt, phone} from "./phone.js";

const MOST = 20;
const LONGEST = 1_500_000;
const PHOTO = /https:\/\/photo\.invalid\/(\d+)\.jpg/g;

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

  // Photos of the owner's own for the next page. In the file stands only a short address for each, which Claude can write.
  photosForNext = [];

  add(name, html, more = {}) {
    const number = Math.max(0, ...this.#sites.map(({id}) => Number(id.slice(1)))) + 1;
    const site = {id: `w${number}`, name: name.trim().slice(0, 80), html: whole(html), at: Date.now(), photos: this.photosForNext, ...more};
    this.#sites.unshift(site);
    this.#sites.length = Math.min(this.#sites.length, MOST);
    this.#save();
    return site;
  }

  addPhotos(site, photos) {
    // Gives back the short addresses that stand for them in the page.
    const from = (site.photos ??= []).length;
    site.photos = [...site.photos, ...photos];
    this.#save();
    return photos.map((_, n) => `https://photo.invalid/${from + n + 1}.jpg`);
  }

  addPages(site, pages) {
    // pages: [{address, title, html}] of a copied site. The first one is the page itself, without its html.
    site.pages = pages;
    this.#save();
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
    // Copies of whole sites are large, so only the newest few of those stay.
    let left = 60_000_000;
    this.#sites = this.#sites.filter((site, n) => (left -= site.html.length + (site.photos ?? []).join("").length + (site.pages ?? []).reduce((sum, {html}) => sum + html.length, 0)) > 0 || n === 0);
    this.#keep({sites: this.#sites});
  }
}

function whole(html) {
  if (html.length > LONGEST) throw new RangeError("too long");
  return /^\s*<!doctype/i.test(html) ? html : `<!DOCTYPE html>\n${html}`;
}

export const filled = (html, photos = []) => photos.length ? html.replace(PHOTO, (address, n) => photos[n - 1] ?? address) : html;

export const see = site => lookAt({html: filled(site.html, site.photos)});

export function complete({html, photos, pages}) {
  // The whole site in one file. A few lines in it change to another of its pages when a link is touched.
  const home = filled(html, photos);
  if (!pages?.length) return home;
  const all = Object.fromEntries(pages.map(page => [page.address, page.html || home]));
  const code = `<script type="application/json" id="all-pages">${JSON.stringify(all).replaceAll("<", "\\u003c")}</${"script"}><script>(function(){var box=document.getElementById("all-pages"),all=JSON.parse(box.textContent),more=box.outerHTML+document.currentScript.outerHTML;document.addEventListener("click",function(event){var link=event.target.closest&&event.target.closest("a[href]");if(!link)return;var to=link.getAttribute("href"),page=all[to.split(/[?#]/)[0].replace(/\\/$/,"")];if(!page)return;event.preventDefault();document.open();document.write(page.replace(/<\\/body>(?![\\s\\S]*<\\/body>)/i,function(end){return more+end}));document.close();scrollTo(0,0)})})()</${"script"}>`;
  return /<\/body>/i.test(home) ? home.replace(/<\/body>(?![\s\S]*<\/body>)/i, end => code + end) : home + code;
}

export function siteFile(site) {
  const {name} = site;
  const html = complete(site);
  const safe = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "website";
  return new File([html], `${safe}.html`, {type: "text/html"});
}

let openLive = null;
export const useStudio = open => { openLive = open; };

export function siteCard(site) {
  const save = {label: "Share or save the file", act: () => phone?.shareFile ? phone.shareFile(siteFile(site).name, complete(site)) : giveFile(siteFile(site), site.name)};
  const open = {label: "Open the website", act: () => { openLive(site); return true; }};
  return {
    icon: "globe", title: site.name, facts: [], note: "Shows the page. It is on this device only until you put it online.",
    button: open, others: [save],
  };
}
