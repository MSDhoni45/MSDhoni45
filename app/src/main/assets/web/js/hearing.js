// Puts right what a recogniser is known to write wrongly: names of people and words it has never seen, such as Higgsfield.

import {bones, plain, steps} from "./contacts.js";

export const FIRST_WORDS = "Higgsfield = hicks field, higgs field\nInflunexus = info nexus";
// What recognisers have really made of the two. It counts whatever stands in the settings.
const ALWAYS = "Higgsfield = hicksfield, higgsfield, hicks field, higges field, xfill, x fill, x field, ex fill, exfield, hicks fill, higgs fill, higgs feel, hicks feel, hexfield, hex field, hexfill, hex fill, eggs field, higg field, hig field, hicks filled, higgs filled\n"
  + "Influnexus = influ nexus, info nexus, in flu nexus, influence nexus, influenza nexus, influ next us, info next us, in four nexus, influx nexus, info lexus";
const MOST_WORDS = 60;
const LONGEST_RUN = 3;
const LEAST_BONES = 5;

export function readWords(written) {
  // One in a line: the word itself and, if the owner likes, behind "=" how it is heard. Gives back [{word, heard}].
  return `${written ?? ""}\n${ALWAYS}`.split("\n").map(line => {
    const [word, heard = ""] = line.split("=");
    return {word: word.trim().slice(0, 40), heard: heard.split(",").map(close).filter(Boolean)};
  }).filter(({word}) => word).slice(0, MOST_WORDS);
}

const close = text => plain(text).replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

function apart(run, {word, heard}) {
  // How many letters lie between what was heard and the word, or Infinity if something else was meant
  const said = close(run.replace(/['’]s(?=[^\p{L}]*$)/iu, ""));
  const meant = close(word);
  if (!said) return Infinity;
  if (said === meant || heard.includes(said)) return 0;
  // By its sound only a long word, because short ones sound like too much else. "His field" lacks a sound and is no Higgsfield.
  const [one, other] = [bones(said), bones(meant)];
  const sounds = other.length >= LEAST_BONES && one[0] === other[0] && one.length === other.length && steps(one, other) <= 1;
  const letters = steps(said, meant);
  return sounds && letters <= meant.length / 2.5 ? letters : Infinity;
}

export function putRight(text, words) {
  if (!words.length) return text;
  const parts = text.split(/(\s+)/);
  const said = parts.filter((_, n) => n % 2 === 0);
  const gaps = parts.filter((_, n) => n % 2 === 1);
  let done = "";
  for (let at = 0; at < said.length;) {
    let best = {far: Infinity, length: 1, right: ""};
    for (let length = 1; length <= Math.min(LONGEST_RUN, said.length - at); length++) {
      const heard = said.slice(at, at + length).join(" ");
      for (const one of words) {
        const far = apart(heard, one);
        if (far >= best.far) continue;
        const [, before, after] = /^([^\p{L}\p{N}]*).*?([^\p{L}\p{M}\p{N}]*)$/su.exec(heard);
        best = {far, length, right: before + one.word + (/['’]s[^\p{L}]*$/iu.test(heard) ? "'s" : "") + after};
      }
    }
    done += (best.right || said[at]) + (gaps[at + best.length - 1] ?? "");
    at += best.length;
  }
  return done;
}

// Where a name stands: "call Vivek", "WhatsApp Vivek that ...", "send a message to Vivek", "Vivek ko message karo"
const BEFORE_A_NAME = /\b(?:call|phone|ring|dial|whatsapp|whats app|text|message|tell|email|mail|ask|to)\s+((?:\p{L}+\s*){1,2})/giu;
const BEHIND_A_NAME = /((?:\p{L}+\s+){1,2})(?:ko|se)\b/giu;

export function bestOf(text, others, contacts) {
  // The recogniser has several ideas. If the first names nobody the owner knows and another one does, that one is right.
  if (!contacts.count || !others.length || namesOf(text, contacts)) return text;
  return others.find(other => namesOf(other, contacts)) ?? text;
}

function namesOf(text, contacts) {
  return [...text.matchAll(BEFORE_A_NAME), ...text.matchAll(BEHIND_A_NAME)].some(([, name]) => {
    const all = name.trim().split(/\s+/);
    return all.some(one => one.length > 2 && contacts.hasWord(one));
  });
}
