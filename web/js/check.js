// The page "Check Jarvis" in the Android app: each thing Jarvis needs, whether it works here, and what puts it right.

import {call, CallFailed, checkKey} from "./claude.js";
import {phone} from "./phone.js";
import {STANDARD_MODEL} from "./prices.js";
import {problem} from "./problems.js";
import {schemas} from "./tools.js";
import {deviceVoices} from "./voices.js";

const LONGEST = 40_000;

async function claude({claudeKey, model = STANDARD_MODEL}) {
  if (!claudeKey) {
    return {isGood: false, about: "There is no Claude key yet, so Jarvis hears you but can't answer.", fix: {label: "Put in the key", page: "key"}};
  }
  try {
    await checkKey(claudeKey, model);
    // Only a real question shows whether the account has credit.
    const reply = await call(claudeKey, {model, effort: "low", system: "Answer with the one word OK.", tools: schemas, isPlain: true,
      messages: [{role: "user", content: [{type: "text", text: "Are you there?"}]}]}, AbortSignal.timeout(LONGEST), () => {});
    return reply.content.length ? {isGood: true, about: "Claude answers."} : {isGood: false, about: problem("ended_early").text};
  } catch (error) {
    const code = error instanceof CallFailed ? error.code : error?.name === "TimeoutError" ? "timeout" : "internal";
    const {text, button} = problem(code === "bad_request" ? "first_bad_request" : code, model);
    return {isGood: false, about: text, fix: button};
  }
}

export async function checkAll(settings, show) {
  // show({name, isGood, about, fix}) is called for each. fix: {label} and page, allow, link, or nothing for the listening
  const has = JSON.parse(phone.permissions());
  const health = JSON.parse(phone.health());
  show({name: "Claude, the thinking", ...await claude(settings)});
  show({name: "Microphone", isGood: has.microphone, about: has.microphone ? "Jarvis may use it." : "Jarvis may not use the microphone, so it can't hear you.",
    fix: {label: "Allow", allow: "basics"}});
  const isDeaf = !health.hears;
  show({name: "Turning speech into words", isGood: !isDeaf || Boolean(settings.elevenKey), about: isDeaf
    ? "This phone has no speech recognition switched on. Install or update the app Google, open it once, and look again."
    : health.google ? "Google's recognition is on this phone." : "This phone has its own. If it doesn't understand you, install the app Google.",
  fix: {label: "Open the Play Store", link: "https://play.google.com/store/apps/details?id=com.google.android.googlequicksearchbox"}});
  const isEar = health.running && !health.silent && !health.trouble.startsWith("ear");
  show({name: "Listening for \"Hey Jarvis\"", isGood: isEar, about: isEar ? "It is listening now."
    : health.running && health.silent ? "Android gives Jarvis only silence. Close other apps that use the microphone, such as a call or a recorder, and look whether the "
      + "microphone is switched off in the quick settings at the top."
    : health.running ? `The listening has a fault: ${health.trouble}` : "It isn't switched on.", fix: {label: "Switch on the listening"}});
  show({name: "Voice", isGood: health.voice && deviceVoices("en").length > 0 || Boolean(settings.elevenKey), about: health.voice ? "Jarvis can speak."
    : "This phone has no voice. Install \"Speech Services by Google\", then open Jarvis again.",
  fix: {label: "Open the Play Store", link: "https://play.google.com/store/apps/details?id=com.google.android.tts"}});
  show({name: "Contacts and calls", isGood: has.contacts && has.calls, about: has.contacts ? `Jarvis knows ${health.people} people.${has.calls ? "" : " It may not call yet."}`
    : "Without them Jarvis can't find anybody by name.", fix: {label: "Allow", allow: "basics"}});
  show({name: "Coming to the front by itself", isGood: has.front, about: has.front ? "Jarvis opens when you call it in another app."
    : "In another app Jarvis can only show a message that you touch. Allow \"Display over other apps\" for it.", fix: {label: "Open that page", allow: "front"}});
  show({name: "Staying awake", isGood: has.unlimited, about: has.unlimited ? "Android lets Jarvis go on listening."
    : "Android may end Jarvis after a while to save battery.", fix: {label: "Allow", allow: "battery"}});
}
