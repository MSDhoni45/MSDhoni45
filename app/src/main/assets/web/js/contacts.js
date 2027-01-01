// The owner's contacts, taken over once and kept on this device. Claude gets only the people it asks for by name.

const MOST = 10_000;
const MOST_FOUND = 6;
const IN_INDIA = /Kolkata|Calcutta/.test(Intl.DateTimeFormat().resolvedOptions().timeZone);

export class Contacts {
  #people;
  #keep;
  // When somebody was called or written to, by name: who was meant lately is likely meant again.
  #used;

  constructor({people, keep, used = {}}) {
    this.#people = people;
    this.#used = used;
    this.#keep = keep;
  }

  get everybody() {
    return this.#people.filter(({numbers}) => numbers.length).map(({name}) => name);
  }

  named(name) {
    return this.#people.find(person => person.name === name) ?? null;
  }

  lately(people) {
    // The one of these who was called last, or null
    return people.filter(({name}) => this.#used[plain(name)]).sort((one, other) => this.#used[plain(other.name)] - this.#used[plain(one.name)])[0] ?? null;
  }

  get count() {
    return this.#people.length;
  }

  add(given) {
    // given: [{name, numbers, emails}]. Who is there already gets the new ones. Returns how many people can be reached.
    const known = new Map(this.#people.map(person => [plain(person.name), person]));
    let count = 0;
    for (const {name, numbers = [], emails = []} of given) {
      const tidy = [...new Set(numbers.map(wholeNumber).filter(Boolean))];
      const label = name.replace(/\s+/g, " ").trim().slice(0, 100);
      const mails = [...new Set(emails.map(one => String(one).trim()).filter(one => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(one)))].slice(0, 5);
      if (!label || !(tidy.length || mails.length)) continue;
      count++;
      const there = known.get(plain(label));
      if (there) {
        there.numbers = [...new Set([...there.numbers, ...tidy])].slice(0, 8);
        there.emails = [...new Set([...there.emails ?? [], ...mails])].slice(0, 5);
      } else if (this.#people.length < MOST) {
        const person = {name: label, numbers: tidy.slice(0, 8), emails: mails};
        this.#people.push(person);
        known.set(plain(label), person);
      }
    }
    this.#save();
    return count;
  }

  replace(people) {
    // The Android app reads them afresh each time it is opened.
    this.#people = [];
    return this.add(people);
  }

  clear() {
    this.#people = [];
    this.#used = {};
    this.#save();
  }

  #save() {
    this.#keep({people: this.#people, used: this.#used});
  }

  use(name) {
    this.#used[plain(name)] = Date.now();
    this.#save();
  }

  isSurely(person, name) {
    // Called just like that, or spelt another usual way: Pooja and Puja. "Maya" isn't surely Myra.
    const had = words(person.name);
    const wanted = meantBy(name);
    return wanted.length > 0 && wanted.every(word => had.some(other => other === word || (word.length > 3 && other.startsWith(word)) || sounds(other) === sounds(word)
      || (bones(word).length > 1 && bones(word) === bones(other) && alike(word, other) === 1)));
  }

  isCalled(person, name) {
    return likeness(words(name), words(person.name)) > 0;
  }

  namesLike(part) {
    const typed = plain(part);
    return this.#people.map(({name}) => name).filter(name => plain(name).includes(typed)).sort((one, other) => one.localeCompare(other));
  }

  hasWord(word) {
    const wanted = plain(word);
    return this.#people.some(({name}) => words(name).includes(wanted));
  }

  names(most) {
    // For the recogniser, which can only be told about a few: first who was reached lately, then all first names
    const lately = this.#people.filter(({name}) => this.#used[plain(name)]).sort((one, other) => this.#used[plain(other.name)] - this.#used[plain(one.name)]);
    const firsts = this.#people.map(({name}) => name.split(/\s+/).find(word => /^\p{L}{3,}$/u.test(word))).filter(Boolean);
    const count = new Map();
    for (const word of firsts) count.set(word, (count.get(word) ?? 0) + 1);
    return [...new Set([...lately.map(({name}) => name), ...[...count].sort((one, other) => other[1] - one[1]).map(([word]) => word)])].slice(0, most);
  }

  list(start) {
    // For the page with the contacts: all of them, or those that fit what is typed
    const typed = plain(start);
    return (typed ? this.#people.filter(({name}) => plain(name).includes(typed)) : [...this.#people])
      .sort((one, other) => one.name.localeCompare(other.name)).slice(0, 100);
  }

  only(name) {
    // The one person who is surely meant, or null
    const wanted = meantBy(name);
    const [first, second] = this.find(name);
    if (!first) return null;
    const score = likeness(wanted, words(first.name));
    if (plain(first.name) === plain(name)) return first;
    // "Vivek" is Vivek, even if there is a "Vivek Office", too.
    const isAlone = !second || (words(first.name).length === wanted.length && words(second.name).length > wanted.length)
      // Or if nobody else comes near: "Vivek" is Vivek Sharma and not Vicky.
      || score - likeness(wanted, words(second.name)) >= .15;
    return score >= .45 && isAlone ? first : null;
  }

  find(name) {
    // The best first. A name that was spoken is often written a little differently.
    const wanted = meantBy(name);
    if (!wanted.length) return [];
    const rated = this.#people.map(person => ({person, score: likeness(wanted, words(person.name)), at: this.#used[plain(person.name)] ?? 0}));
    const sure = rated.filter(({score}) => score > 0);
    // Nobody is called that. A recogniser may have made other words of the name, such as "we wake" of Vivek.
    const found = sure.length ? sure : rated.map(one => ({...one, score: soundsLike(wanted, words(one.person.name))})).filter(({score}) => score > 0);
    return found.sort((one, other) => other.score - one.score || other.at - one.at).slice(0, MOST_FOUND).map(({person}) => person);
  }
}

export const plain = text => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
function meantBy(name) {
  const all = words(name);
  return all.length > 1 && /^(?:the|a|an|my)$/.test(all[0]) ? all.slice(1) : all;
}
const words = text => plain(text).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

function likeness(wanted, had) {
  let sum = 0;
  for (const word of wanted) {
    const best = Math.max(0, ...had.map(other => other === word ? 1 : word.length > 2 && other.startsWith(word) ? .8
      : word.length > 3 && steps(sounds(word), sounds(other)) <= (word.length > 6 ? 2 : 1) ? .6 : (bones(word).length > 1 || Math.min(word.length, other.length) > 3) && bones(word) === bones(other) ? alike(word, other) === 1 ? .8 : .45 + .1 * alike(word, other) : 0));
    if (!best) return 0;
    sum += best;
  }
  return sum / wanted.length - Math.abs(had.length - wanted.length) * .01;
}

function soundsLike(wanted, had) {
  const said = loose(wanted.join(""));
  if (said.length < 2) return 0;
  return Math.max(0, ...[...had, had.join("")].map(word => {
    const meant = loose(word);
    if (meant.length < 2) return 0;
    const apart = steps(said, meant);
    return !apart ? .4 : apart === 1 && Math.min(said.length, meant.length) > 2 ? .2 - steps(plain(wanted.join("")), word) * .005 : 0;
  }));
}

// From 0 to 1, with the vowels: Vivaik is nearer to Vivek than to Vicky.
function alike(one, other) {
  const [a, b] = [one, other].map(word => sounds([...word.normalize("NFD")].map(sign => HINDI[sign] ?? VOWELS[sign] ?? (/[\u0900-\u097f]/.test(sign) ? "" : sign)).join("")));
  return 1 - steps(a, b) / Math.max(a.length, b.length, 1);
}
const VOWELS = {"ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", अ: "a", आ: "a", इ: "i", ई: "i", उ: "u", ऊ: "u", ए: "e", ऐ: "ai", ओ: "o", औ: "au"};

// B and V, S and C, P and F are often taken for one another.
const loose = word => bones(word).replace(/^a/, "").replace(/b/g, "v").replace(/c/g, "s").replace(/f/g, "p").replace(/(.)\1+/g, "$1");

// Indian names have several usual spellings: Pooja and Puja, Vivek and Wivek, Saurabh and Sourav.
const sounds = word => word.replace(/oo/g, "u").replace(/ee/g, "i").replace(/w/g, "v").replace(/bh$/, "v").replace(/(.)\1+/g, "$1");

// A name can be heard in Hindi letters and stand in the contacts in English ones, and Myra may be Maira or Mayra there. What
// stays the same is the consonants, and whether there is a vowel in front.
const HINDI = {
  क: "k", ख: "k", ग: "g", घ: "g", च: "c", छ: "c", ज: "j", झ: "j", ट: "t", ठ: "t", ड: "d", ढ: "d", त: "t", थ: "t", द: "d", ध: "d", न: "n", ण: "n",
  ङ: "n", ञ: "n", प: "p", फ: "f", ब: "b", भ: "b", म: "m", य: "y", र: "r", ल: "l", ळ: "l", व: "v", श: "s", ष: "s", स: "s", ह: "h", "ं": "n", "ँ": "",
};

export function bones(word) {
  const latin = [...word.normalize("NFD")].map(sign => /[अ-औ]/.test(sign) ? "a" : HINDI[sign] ?? (/[\u0900-\u097f]/.test(sign) ? "" : sign)).join("")
    .replace(/ksh|x/g, "ks").replace(/ph/g, "f").replace(/sh/g, "s").replace(/ch/g, "c").replace(/ck|q/g, "k").replace(/c(?![aeiouhc]|$)/g, "k")
    .replace(/([kgtdbj])h/g, "$1").replace(/w/g, "v").replace(/z/g, "j");
  const front = /^[aeiou]/.test(latin) ? "a" : "";
  return front + latin.replace(/[aeiouy]/g, "").replace(/(?<=.)h/g, "").replace(/(.)\1+/g, "$1");
}

export function steps(one, other) {
  // How many letters have to be changed to turn one word into the other
  let row = Array.from({length: other.length + 1}, (_, n) => n);
  for (let n = 1; n <= one.length; n++) {
    const next = [n];
    for (let m = 1; m <= other.length; m++) {
      next[m] = Math.min(row[m] + 1, next[m - 1] + 1, row[m - 1] + (one[n - 1] === other[m - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[other.length];
}

export function wholeNumber(text) {
  // With the country code, because WhatsApp needs it. "" if it isn't a number somebody can be reached at.
  const number = String(text).replace(/^tel:/i, "").replace(/[^\d+]/g, "").replace(/^00/, "+").replace(/(?!^)\+/g, "");
  if (/^\+\d{8,15}$/.test(number)) return number;
  if (IN_INDIA) {
    const [, last] = /^(?:0|91|091)?([6-9]\d{9})$/.exec(number) ?? [];
    if (last) return `+91${last}`;
  }
  return /^\d{3,15}$/.test(number) ? number : "";
}

export function readCards(file) {
  // The people in a contacts file (.vcf), as iPhone and Android write it
  const lines = file.replace(/=\r?\n(?=[^\r\n]*)/g, "=\n").split(/\r?\n/);
  const whole = [];
  for (const line of lines) {
    const last = whole.at(-1);
    if (/^[ \t]/.test(line) && whole.length) whole[whole.length - 1] += line.slice(1);
    // Older Android files break a long name after "=".
    else if (last?.endsWith("=") && /QUOTED-PRINTABLE/i.test(last.split(":")[0])) whole[whole.length - 1] = last.slice(0, -1) + line;
    else whole.push(line);
  }
  const people = [];
  let person = null;
  for (const line of whole) {
    const at = line.indexOf(":");
    if (at < 0) continue;
    const [head, value] = [line.slice(0, at).toUpperCase(), line.slice(at + 1)];
    const field = head.split(";")[0].split(".").at(-1);
    const read = () => clean(/QUOTED-PRINTABLE/.test(head) ? unquoted(value) : value);
    if (field === "BEGIN") person = {name: "", numbers: [], emails: []};
    else if (!person) continue;
    else if (field === "FN") person.name = read();
    else if (field === "N") person.other = read().split(";").slice(0, 2).reverse().join(" ").trim();
    else if (field === "ORG") person.other ||= read().replaceAll(";", " ").trim();
    else if (field === "TEL") person.numbers.push(value);
    else if (field === "EMAIL") person.emails.push(read());
    else if (field === "END") {
      people.push({name: person.name || person.other || "", numbers: person.numbers, emails: person.emails});
      person = null;
    }
  }
  return people;
}

const clean = value => value.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();

function unquoted(value) {
  const bytes = [];
  for (let at = 0; at < value.length; at++) {
    const code = value[at] === "=" ? parseInt(value.slice(at + 1, at + 3), 16) : NaN;
    if (Number.isNaN(code)) bytes.push(...new TextEncoder().encode(value[at]));
    else {
      bytes.push(code);
      at += 2;
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}
