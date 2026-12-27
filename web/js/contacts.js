// The owner's contacts, taken over once and kept on this device. Claude gets only the people it asks for by name.

const MOST = 10_000;
const MOST_FOUND = 6;
const IN_INDIA = /Kolkata|Calcutta/.test(Intl.DateTimeFormat().resolvedOptions().timeZone);

export class Contacts {
  #people;
  #keep;

  constructor({people, keep}) {
    this.#people = people;
    this.#keep = keep;
  }

  get count() {
    return this.#people.length;
  }

  add(given) {
    // given: [{name, numbers}]. Who is there already gets the new numbers. Returns how many people have a number.
    const known = new Map(this.#people.map(person => [plain(person.name), person]));
    let count = 0;
    for (const {name, numbers} of given) {
      const tidy = [...new Set(numbers.map(wholeNumber).filter(Boolean))];
      const label = name.replace(/\s+/g, " ").trim().slice(0, 100);
      if (!label || !tidy.length) continue;
      count++;
      const there = known.get(plain(label));
      if (there) there.numbers = [...new Set([...there.numbers, ...tidy])].slice(0, 8);
      else if (this.#people.length < MOST) {
        const person = {name: label, numbers: tidy.slice(0, 8)};
        this.#people.push(person);
        known.set(plain(label), person);
      }
    }
    this.#keep({people: this.#people});
    return count;
  }

  replace(people) {
    // The Android app reads them afresh each time it is opened.
    this.#people = [];
    return this.add(people);
  }

  clear() {
    this.#people = [];
    this.#keep({people: []});
  }

  list(start) {
    // For the page with the contacts: all of them, or those that fit what is typed
    const typed = plain(start);
    return (typed ? this.#people.filter(({name}) => plain(name).includes(typed)) : [...this.#people])
      .sort((one, other) => one.name.localeCompare(other.name)).slice(0, 100);
  }

  only(name) {
    // The one person who is surely meant, or null
    const wanted = words(name);
    const [first, second] = this.find(name);
    if (!first) return null;
    const score = likeness(wanted, words(first.name));
    if (plain(first.name) === plain(name)) return first;
    // "Vivek" is Vivek, even if there is a "Vivek Office", too.
    const isAlone = !second || (words(first.name).length === wanted.length && words(second.name).length > wanted.length);
    return score >= .45 && isAlone ? first : null;
  }

  find(name) {
    // The best first. A name that was spoken is often written a little differently.
    const wanted = words(name);
    if (!wanted.length) return [];
    return this.#people.map(person => ({person, score: likeness(wanted, words(person.name))}))
      .filter(({score}) => score > 0).sort((one, other) => other.score - one.score).slice(0, MOST_FOUND).map(({person}) => person);
  }
}

const plain = text => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const words = text => plain(text).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

function likeness(wanted, had) {
  let sum = 0;
  for (const word of wanted) {
    const best = Math.max(0, ...had.map(other => other === word ? 1 : word.length > 2 && other.startsWith(word) ? .8
      : word.length > 3 && steps(sounds(word), sounds(other)) <= (word.length > 6 ? 2 : 1) ? .6 : (bones(word).length > 1 || Math.min(word.length, other.length) > 3) && bones(word) === bones(other) ? .5 : 0));
    if (!best) return 0;
    sum += best;
  }
  return sum / wanted.length - Math.abs(had.length - wanted.length) * .01;
}

// Indian names have several usual spellings: Pooja and Puja, Vivek and Wivek, Saurabh and Sourav.
const sounds = word => word.replace(/oo/g, "u").replace(/ee/g, "i").replace(/w/g, "v").replace(/bh$/, "v").replace(/(.)\1+/g, "$1");

// A name can be heard in Hindi letters and stand in the contacts in English ones, and Myra may be Maira or Mayra there. What
// stays the same is the consonants, and whether there is a vowel in front.
const HINDI = {
  क: "k", ख: "k", ग: "g", घ: "g", च: "c", छ: "c", ज: "j", झ: "j", ट: "t", ठ: "t", ड: "d", ढ: "d", त: "t", थ: "t", द: "d", ध: "d", न: "n", ण: "n",
  ङ: "n", ञ: "n", प: "p", फ: "f", ब: "b", भ: "b", म: "m", य: "y", र: "r", ल: "l", ळ: "l", व: "v", श: "s", ष: "s", स: "s", ह: "h", "ं": "n", "ँ": "",
};

function bones(word) {
  const latin = [...word.normalize("NFD")].map(sign => /[अ-औ]/.test(sign) ? "a" : HINDI[sign] ?? (/[\u0900-\u097f]/.test(sign) ? "" : sign)).join("")
    .replace(/ksh|x/g, "ks").replace(/ph/g, "f").replace(/sh/g, "s").replace(/ch/g, "c").replace(/ck|q/g, "k").replace(/c(?![aeiouhc]|$)/g, "k")
    .replace(/([kgtdbj])h/g, "$1").replace(/w/g, "v").replace(/z/g, "j");
  const front = /^[aeiou]/.test(latin) ? "a" : "";
  return front + latin.replace(/[aeiouy]/g, "").replace(/(?<=.)h/g, "").replace(/(.)\1+/g, "$1");
}

function steps(one, other) {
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
    if (field === "BEGIN") person = {name: "", numbers: []};
    else if (!person) continue;
    else if (field === "FN") person.name = read();
    else if (field === "N") person.other = read().split(";").slice(0, 2).reverse().join(" ").trim();
    else if (field === "ORG") person.other ||= read().replaceAll(";", " ").trim();
    else if (field === "TEL") person.numbers.push(value);
    else if (field === "END") {
      people.push({name: person.name || person.other || "", numbers: person.numbers});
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
