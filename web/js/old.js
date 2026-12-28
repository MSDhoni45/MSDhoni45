// Not a module, so that every browser can read it, however old. The app itself needs one of 2021 or later. An older one stops at the first line that it doesn't know, and would show "Starting" for ever. So would every
// browser when the connection drops while the app is loading for the first time: then this loads the page again.
(function () {
  function isNewEnough() {
    try {
      new RegExp("(?<!a)b");
      return "replaceAll" in String.prototype && "noModule" in document.createElement("script");
    } catch (error) {
      return false;
    }
  }

  function add(to, name, value) {
    if (!(name in to)) Object.defineProperty(to, name, {value: value, writable: true, configurable: true});
  }

  function catchUp() {
    // What phones from about 2021 on lack, because their part for web pages was never updated
    add(Object, "hasOwn", function (thing, name) { return Object.prototype.hasOwnProperty.call(thing, name); });
    function at(n) { n = Math.trunc(n) || 0; return this[n < 0 ? this.length + n : n]; }
    [Array.prototype, String.prototype, Object.getPrototypeOf(Int8Array.prototype)].forEach(function (kind) { add(kind, "at", at); });
    add(Array.prototype, "findLastIndex", function (fits, self) {
      for (var n = this.length - 1; n >= 0; n--) if (fits.call(self, this[n], n, this)) return n;
      return -1;
    });
    add(Array.prototype, "findLast", function (fits, self) { return this[this.findLastIndex(fits, self)]; });
    add(window, "structuredClone", function (thing) { return thing === undefined ? undefined : JSON.parse(JSON.stringify(thing)); });
    add(AbortSignal, "timeout", function (time) {
      var stopper = new AbortController();
      setTimeout(function () { stopper.abort(); }, time);
      return stopper.signal;
    });
    add(AbortSignal.prototype, "reason", undefined);
    add(AbortSignal.prototype, "throwIfAborted", function () { if (this.aborted) throw this.reason || new DOMException("Stopped", "AbortError"); });
    if (window.crypto) add(crypto, "randomUUID", function () {
      return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, function (sign) {
        return (sign ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> sign / 4).toString(16);
      });
    });
  }

  function tell(state, hint) {
    document.getElementById("state").textContent = state;
    document.getElementById("hint").textContent = hint;
  }

  // The times at which the page has loaded itself again, so that it doesn't do that for ever
  function mayTryAgain() {
    try {
      var tries = JSON.parse(sessionStorage.getItem("loaded again") || "[]").filter(function (time) { return Date.now() - time < 60000; });
      if (tries.length >= 2) return false;
      sessionStorage.setItem("loaded again", JSON.stringify(tries.concat(Date.now())));
      return true;
    } catch (error) {
      return false;
    }
  }

  var hasFailed = false;
  function notLoaded() {
    if (hasFailed) return;
    hasFailed = true;
    if (navigator.onLine !== false && mayTryAgain()) {
      setTimeout(function () { location.reload(); }, 1500);
      return;
    }
    tell("Not fully loaded", "The connection was lost. Touch the ring to try again.");
    document.getElementById("ring").addEventListener("click", function () { location.reload(); });
    window.addEventListener("online", function () { location.reload(); });
  }

  if (!isNewEnough()) {
    tell("This browser is too old", "Update this device or its browser, then open Jarvis again.");
    return;
  }
  catchUp();
  // It is enough that one of the files is missing: then none of them runs.
  window.addEventListener("error", function (event) {
    if (event.error instanceof SyntaxError) tell("This browser is too old", "Update Chrome and Android System WebView in the Play Store, then open Jarvis again.");
    else if (event.target && event.target.tagName === "SCRIPT") notLoaded();
  }, true);
  var style = document.querySelector("link[rel=stylesheet]");
  if (style && !style.sheet) notLoaded();
})();
