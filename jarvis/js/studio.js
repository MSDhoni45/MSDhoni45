// The page that is being built, live: it appears while Claude writes it, and the owner can ask for changes at any time.
//
// While it grows it is shown in a frame in which no script can run, so nothing in it reaches Jarvis. "Try it" shows the
// finished page with its scripts, shut off from Jarvis: the apps have a window of their own for that.

import {get, make, makeButton} from "./dom.js";
import {phone} from "./phone.js";
import {bare, settle} from "./reader.js";
import {complete, filled, siteFile} from "./sites.js";
import {giveFile} from "./actions.js";

const DRAW_EVERY = 90;
// A photo's short address may just be arriving, so the last signs wait.
const HELD_BACK = 40;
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
  #stream = null;           // {html, at}: what has gone into the frame so far
  #isReady = false;
  #began = 0;
  #doing = "";
  #clock = 0;
  #follows = true;
  #isTrying = false;
  #playing = null;

  constructor({sites, onChange, onOther}) {
    // onOther(site): the owner wants to see it in another look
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
    this.otherButton = makeButton("", "Other look", () => { if (this.#site) onOther(this.#site); });
    head.append(words, this.otherButton, this.codeButton, this.tryButton, this.shareButton, makeButton("", "Close", () => this.close()));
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
    if (!this.#writing && !/"html"\s*:\s*"/.test(json)) return;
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
    // It is read only when it is drawn: reading all of it for each new word would slow everything down.
    this.#writing.json = json;
    this.#doing = "Writing the page";
    this.#timer ||= setTimeout(() => { this.#timer = 0; this.#read(); this.#draw(); this.#tell(); }, DRAW_EVERY);
  }

  #read() {
    if (this.#writing?.json) this.#writing.html = textIn(this.#writing.json, "html") ?? "";
  }

  async play(name, html, more = {}, seconds = 5) {
    // Shows a page that is there already as it is put together, from the top. Gives back the site.
    const isMine = this.#playing = {};
    if (!this.#began) this.begin();
    this.#stopTrying();
    this.#follows = true;
    this.#site = null;
    this.#title.textContent = name;
    this.#sites.photosForNext = more.photos ?? [];
    this.#writing = {tool: "make_website", id: "", name, html: ""};
    this.#doing = more.doing ?? "Building the page";
    const start = performance.now();
    // The style in the head shows nothing, so it goes in at once.
    const head = Math.max(0, html.search(/<body\b/i));
    for (let part = 0; part < 1 && this.#playing === isMine;) {
      await new Promise(resolve => { setTimeout(resolve, DRAW_EVERY); });
      if (this.#playing !== isMine) break;
      part = Math.min(1, (performance.now() - start) / (seconds * 1000));
      this.#writing.html = html.slice(0, Math.round(head + (html.length - head) * part));
      this.#draw();
      this.#tell();
    }
    if (this.#playing !== isMine) return null;
    this.#playing = null;
    const {doing, isCopy, ...rest} = more;
    if (isCopy) html = await this.#settled(html);
    const site = this.#sites.add(name, html, rest);
    this.#sites.photosForNext = [];
    this.show(site);
    this.end(true);
    return site;
  }

  async #settled(html) {
    // The copy as it stands in the frame, put right there. Its style sheets come from the other site and may take a moment.
    const inside = this.#frame.contentDocument;
    if (!this.#pour(html, true) || !inside?.body) return html;
    const sheets = [...inside.querySelectorAll('link[rel~="stylesheet"]')].filter(link => !link.sheet);
    await Promise.race([new Promise(resolve => { setTimeout(resolve, 5000); }),
      Promise.all(sheets.map(link => new Promise(resolve => { link.onload = link.onerror = resolve; })))]);
    if (this.#frame.contentDocument !== inside) return html;
    settle(inside);
    const done = `<!DOCTYPE html>\n${inside.documentElement.outerHTML}`;
    // It stands there already, so nothing has to be drawn again.
    this.#stream = {html: done, at: done.length};
    return done;
  }

  show(site) {
    // A new state is finished.
    clearTimeout(this.#timer);
    this.#timer = 0;
    // What has grown already stays as it stands, without another flash.
    const isShown = this.#writing && this.#stream && !this.#isTrying && this.#full(site.html).startsWith(this.#stream.html.slice(0, this.#stream.at));
    this.#writing = null;
    this.#site = site;
    this.#open();
    if (isShown && this.#pour(this.#full(site.html), true)) {
      this.#title.textContent = site.name;
      this.#drawCode(site.html);
      return this.#tell();
    }
    this.#title.textContent = site.name;
    this.#draw(true);
    this.#tell();
  }

  keepDraft() {
    // The owner has interrupted, or the reply broke off. What is there stays, as far as the last whole tag.
    this.#read();
    const writing = this.#writing;
    this.#playing = null;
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
    if (!isWhole) this.#draw(true);
    const page = this.#isTrying ? null : this.#frame.contentDocument?.scrollingElement;
    if (page && this.#follows) page.scrollTo({top: 0, behavior: page.scrollTop > 3000 ? "instant" : "smooth"});
    this.#status.textContent = /<\/html>\s*$/i.test(this.#site.html) ? "Ready. Say what to change, or touch \"Other look\"." : "Stopped in the middle. Say \"carry on\" or what to change.";
  }

  close() {
    clearInterval(this.#clock);
    this.#began = 0;
    this.#playing = null;
    this.#writing = null;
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
    this.#isReady = false;
    this.#frame.onload = () => { if (!this.#isReady) this.#prepare(); };
    this.#onChange();
  }

  #prepare() {
    if (this.#isTrying) return;
    this.#stream = null;
    this.#isReady = true;
    this.#draw(true);
  }

  #listen(inside) {
    inside.addEventListener("click", event => {
      // Links of the page lead away from it, so only those within it work here.
      const link = event.target.closest?.("a[href]");
      if (!link) return;
      event.preventDefault();
      const to = link.getAttribute("href");
      if (to.length > 1 && to.startsWith("#")) inside.getElementById(to.slice(1))?.scrollIntoView({behavior: "smooth"});
      else this.#turnTo(to);
    });
    for (const kind of ["touchstart", "wheel"]) inside.addEventListener(kind, () => { this.#follows = false; }, {passive: true});
  }

  #turnTo(address) {
    // Another page of a site that was copied with all of them
    const page = this.#site?.pages?.find(one => one.address === bare(address));
    const inside = this.#frame.contentDocument;
    if (!page || this.#writing || !inside) return;
    this.#stream = null;
    this.#pour(page.html || this.#full(this.#site.html), true);
    if (inside.scrollingElement) inside.scrollingElement.scrollTop = 0;
    this.#title.textContent = page.title || this.#site.name;
  }

  note(text) {
    if (!this.#began && this.#site) this.#status.textContent = text || "Ready. Touch the links to see the other pages.";
  }

  async settledApart(html) {
    // The same as for the page on the screen, in a frame that nobody sees
    const frame = make("iframe");
    frame.setAttribute("sandbox", "allow-same-origin");
    frame.setAttribute("style", "position:fixed;left:-9999px;top:0;width:390px;height:800px;visibility:hidden");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    const isThere = new Promise(resolve => { frame.onload = resolve; });
    frame.src = "stage.html";
    document.body.append(frame);
    try {
      await isThere;
      const inside = frame.contentDocument;
      inside.open();
      inside.write(html);
      inside.close();
      const sheets = [...inside.querySelectorAll('link[rel~="stylesheet"]')].filter(link => !link.sheet);
      await Promise.race([new Promise(resolve => { setTimeout(resolve, 5000); }),
        Promise.all(sheets.map(link => new Promise(resolve => { link.onload = link.onerror = resolve; })))]);
      settle(inside);
      return `<!DOCTYPE html>\n${inside.documentElement.outerHTML}`;
    } catch {
      return html;
    } finally {
      frame.remove();
    }
  }

  #full(html) {
    return filled(html, this.#site?.photos ?? this.#sites.photosForNext);
  }

  #pour(html, isWhole) {
    // Gives the frame only what is new, as a browser gets a page from the network: nothing that stands there flashes or jumps.
    // Returns false if what is there already is another page.
    const {contentDocument: inside} = this.#frame;
    if (!inside || !this.#isReady) return false;
    if (!this.#stream || !html.startsWith(this.#stream.html.slice(0, this.#stream.at))) {
      if (!isWhole && html.length < HELD_BACK) return true;
      inside.open();
      this.#listen(inside);
      this.#stream = {html: "", at: 0};
    }
    const isHeld = !isWhole && (this.#site?.photos ?? this.#sites.photosForNext).length > 0;
    const to = isHeld ? Math.max(this.#stream.at, html.length - HELD_BACK) : html.length;
    if (to > this.#stream.at) inside.write(html.slice(this.#stream.at, to));
    this.#stream = {html, at: to};
    if (isWhole) {
      inside.close();
    } else if (this.#follows && inside.scrollingElement) inside.scrollingElement.scrollTop = inside.scrollingElement.scrollHeight;
    return true;
  }

  #drawCode(html) {
    if (this.#code.hidden) return;
    this.#code.textContent = html;
    if (this.#writing) this.#code.scrollTop = this.#code.scrollHeight;
  }

  get #html() {
    const {tool, id, html} = this.#writing ?? {};
    if (!this.#writing) return this.#site?.html ?? "";
    return tool === "continue_website" ? (this.#sites.find(id)?.html ?? "") + html : html;
  }

  #draw(isWhole = false) {
    const html = this.#html;
    this.#drawCode(html);
    const inside = this.#isTrying ? null : this.#frame.contentDocument;
    if (!inside || !this.#isReady || !html) return;
    const isEnd = isWhole && !this.#writing;
    const at = inside.scrollingElement?.scrollTop ?? 0;
    // A change somewhere in the page: it is written anew, and the owner stays at the place they are looking at.
    if (isEnd) this.#stream = null;
    this.#pour(this.#full(html), isEnd);
    if (isEnd && at && inside.scrollingElement) inside.scrollingElement.scrollTop = at;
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
    if (phone?.showPage) return phone.showPage(site.name, complete(site));
    if (this.#isTrying) return this.#stopTrying();
    this.#isTrying = true;
    this.tryButton.textContent = "Back";
    const ready = event => {
      if (event.source !== this.#frame.contentWindow || event.data !== "stage is ready") return;
      window.removeEventListener("message", ready);
      this.#frame.contentWindow.postMessage(complete(site), "*");
    };
    window.addEventListener("message", ready);
    this.#frame.setAttribute("sandbox", "allow-scripts");
    this.#frame.src = `stage.html?${Date.now()}`;
  }

  #stopTrying() {
    if (!this.#isTrying) return;
    this.#isTrying = false;
    this.tryButton.textContent = "Try it";
    this.#isReady = false;
    this.#stream = null;
    this.#frame.setAttribute("sandbox", "allow-same-origin");
    this.#frame.src = "stage.html";
  }

  #share() {
    if (!this.#site) return;
    const file = siteFile(this.#site);
    if (phone?.shareFile) phone.shareFile(file.name, complete(this.#site));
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
