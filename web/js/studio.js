// The page that is being built, live: it appears while Claude writes it, and the owner can ask for changes at any time.
//
// While it grows it is shown in a frame in which no script can run, so nothing in it reaches Jarvis. "Try it" shows the
// finished page with its scripts, shut off from Jarvis: the apps have a window of their own for that.

import {get, make, makeButton} from "./dom.js";
import {phone} from "./phone.js";
import {siteFile} from "./sites.js";
import {giveFile} from "./actions.js";

const DRAW_EVERY = 450;
const LEAST_DRAFT = 150;

export class Studio {
  #sites;
  #onChange;
  #box = get("studio");
  #title = make("b");
  #status = make("p");
  #said = make("p", "said");
  #code = make("pre");
  #frame = make("iframe");
  #site = null;
  #writing = null;          // {tool, name, id, html}: what is being written now
  #timer = 0;
  #began = 0;
  #doing = "";
  #clock = 0;
  #follows = true;
  #isTrying = false;

  constructor({sites, onChange}) {
    this.#sites = sites;
    this.#onChange = onChange;
    const head = make("header");
    const words = make("div");
    words.append(this.#title, this.#status, this.#said);
    this.codeButton = makeButton("", "Code", () => {
      this.#code.hidden = !this.#code.hidden;
      this.codeButton.textContent = this.#code.hidden ? "Code" : "Page";
      this.#draw(true);
    });
    this.tryButton = makeButton("", "Try it", () => this.#try());
    this.shareButton = makeButton("", "Share", () => this.#share());
    head.append(words, this.codeButton, this.tryButton, this.shareButton, makeButton("", "Close", () => this.close()));
    this.#code.hidden = true;
    this.#frame.title = "The website";
    this.#box.append(head, this.#frame, this.#code);
    this.#box.hidden = true;
  }

  get isOpen() {
    return !this.#box.hidden;
  }

  get isRunning() {
    return Boolean(this.#began);
  }

  get site() {
    return this.isOpen ? this.#site : null;
  }

  begin() {
    // A website was asked for. It opens at once, so that the owner sees that something is going on.
    if (!this.isOpen) this.#site = null;
    this.#open();
    this.#title.textContent = this.#site?.name ?? "Your website";
    this.#began = Date.now();
    this.#doing = "Thinking about the design";
    clearInterval(this.#clock);
    this.#clock = setInterval(() => this.#tell(), 1000);
    this.#tell();
  }

  step(doing, what) {
    if (!this.#began) return;
    this.#doing = `${doing}${what ? `: ${what}` : ""}`;
    this.#tell();
  }

  say(words) {
    // What Jarvis answers, because the conversation is hidden behind the page
    this.#said.textContent = words.split("\n\n")[0].slice(0, 220);
  }

  write(tool, json) {
    // json: the input of a tool as far as it has come. Only its beginning is there, so it is read by hand.
    if (!["make_website", "continue_website"].includes(tool)) return;
    const html = textIn(json, "html");
    if (html === null) return;
    if (!this.#writing) {
      const id = textIn(json, "id") ?? "";
      this.#writing = {tool, id, name: textIn(json, "name") ?? "Your website", html: ""};
      if (!this.#began) this.begin();
      this.#open();
      this.#stopTrying();
      this.#follows = true;
      if (tool === "make_website") this.#site = null;
      this.#title.textContent = tool === "make_website" ? this.#writing.name : this.#sites.find(id)?.name ?? "Your website";
    }
    this.#writing.html = html;
    this.#doing = "Writing the page";
    this.#timer ||= setTimeout(() => { this.#timer = 0; this.#draw(); this.#tell(); }, DRAW_EVERY);
  }

  show(site) {
    // A new state is finished.
    this.#writing = null;
    this.#site = site;
    this.#open();
    this.#title.textContent = site.name;
    this.#draw(true);
    this.#tell();
  }

  keepDraft() {
    // The owner has interrupted, or the reply broke off. What is there stays, as far as the last whole tag.
    const writing = this.#writing;
    this.#writing = null;
    if (!writing || writing.html.length < LEAST_DRAFT) return null;
    const part = writing.html.slice(0, writing.html.lastIndexOf(">") + 1);
    const old = writing.tool === "continue_website" ? this.#sites.find(writing.id) : null;
    this.#site = old ? this.#sites.rewrite(old, old.html + part) : this.#sites.add(writing.name, part);
    return this.#site;
  }

  end(isWhole) {
    // The request is over.
    if (!this.#began) return;
    clearInterval(this.#clock);
    this.#began = 0;
    if (!isWhole) this.keepDraft();
    if (!this.#site) return this.close();
    this.#draw(true);
    const page = this.#isTrying ? null : this.#frame.contentDocument?.scrollingElement;
    if (page && this.#follows) page.scrollTop = 0;
    this.#status.textContent = /<\/html>\s*$/i.test(this.#site.html) ? "Ready. Say or type what to change." : "Stopped in the middle. Say \"carry on\" or what to change.";
  }

  close() {
    clearInterval(this.#clock);
    this.#began = 0;
    this.#stopTrying();
    this.#box.hidden = true;
    document.body.classList.remove("studio");
    this.#onChange();
  }

  #open() {
    if (this.isOpen) return;
    this.#box.hidden = false;
    document.body.classList.add("studio");
    this.#frame.setAttribute("sandbox", "allow-same-origin");
    this.#frame.src = "stage.html";
    this.#frame.onload = () => this.#prepare();
    this.#onChange();
  }

  #prepare() {
    if (this.#isTrying) return;
    const inside = this.#frame.contentDocument;
    if (!inside) return;
    inside.documentElement.innerHTML = "<body></body>";
    inside.addEventListener("click", event => {
      // Links of the page lead away from it, so only those within it work here.
      const link = event.target.closest?.("a[href]");
      if (!link) return;
      event.preventDefault();
      const to = link.getAttribute("href");
      if (to.length > 1 && to.startsWith("#")) inside.getElementById(to.slice(1))?.scrollIntoView({behavior: "smooth"});
    });
    for (const kind of ["touchstart", "wheel"]) inside.addEventListener(kind, () => { this.#follows = false; }, {passive: true});
    this.#draw(true);
  }

  get #html() {
    const {tool, id, html} = this.#writing ?? {};
    if (!this.#writing) return this.#site?.html ?? "";
    return tool === "continue_website" ? (this.#sites.find(id)?.html ?? "") + html : html;
  }

  #draw(isWhole = false) {
    const html = this.#html;
    if (!this.#code.hidden) {
      this.#code.textContent = html;
      if (this.#writing) this.#code.scrollTop = this.#code.scrollHeight;
    }
    const inside = this.#isTrying ? null : this.#frame.contentDocument;
    if (!inside?.body || !html) return;
    const page = inside.scrollingElement;
    const at = page?.scrollTop ?? 0;
    const cut = isWhole && !this.#writing ? html : html.slice(0, html.lastIndexOf(">") + 1);
    const [, attributes = ""] = /<html([^>]*)>/i.exec(cut) ?? [];
    inside.documentElement.className = /class="([^"]*)"/i.exec(attributes)?.[1] ?? "";
    inside.documentElement.innerHTML = cut.replace(/^\s*<!doctype[^>]*>/i, "").replace(/<html[^>]*>|<\/html>/gi, "");
    if (page) page.scrollTop = this.#writing && this.#follows ? page.scrollHeight : at;
  }

  #tell() {
    if (!this.#began) return;
    const seconds = Math.round((Date.now() - this.#began) / 1000);
    const lines = this.#writing ? `, ${this.#html.split("\n").length} lines` : "";
    this.#status.textContent = `${this.#doing}${lines} · ${seconds} s. You can say changes now.`;
  }

  #try() {
    const site = this.#site;
    if (!site) return;
    if (phone?.showPage) return phone.showPage(site.name, site.html);
    if (this.#isTrying) return this.#stopTrying();
    this.#isTrying = true;
    this.tryButton.textContent = "Back";
    const ready = event => {
      if (event.source !== this.#frame.contentWindow || event.data !== "stage is ready") return;
      window.removeEventListener("message", ready);
      this.#frame.contentWindow.postMessage(site.html, "*");
    };
    window.addEventListener("message", ready);
    this.#frame.setAttribute("sandbox", "allow-scripts");
    this.#frame.src = `stage.html?${Date.now()}`;
  }

  #stopTrying() {
    if (!this.#isTrying) return;
    this.#isTrying = false;
    this.tryButton.textContent = "Try it";
    this.#frame.setAttribute("sandbox", "allow-same-origin");
    this.#frame.src = "stage.html";
  }

  #share() {
    if (!this.#site) return;
    const file = siteFile(this.#site);
    if (phone?.shareFile) phone.shareFile(file.name, this.#site.html);
    else giveFile(file, this.#site.name).catch(() => {});
  }
}

export function textIn(json, name) {
  // The value of a text in JSON that may still be growing, or null if it hasn't begun
  const found = new RegExp(`"${name}"\\s*:\\s*"`).exec(json);
  if (!found) return null;
  const from = found.index + found[0].length;
  let to = from;
  while (to < json.length && json[to] !== "\"") to += json[to] === "\\" ? 2 : 1;
  for (let end = Math.min(to, json.length); end > from - 1; end--) {
    try {
      return JSON.parse(`"${json.slice(from, end)}"`);
    } catch {
      if (to - end > 8) break;
    }
  }
  return "";
}
