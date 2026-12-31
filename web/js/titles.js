// What people ask for by name most often. The small recogniser knows English words, so "Kesariya" would become "Tesla" without
// a list to compare the sound with, as "Myra" would without the contacts. Any other song goes as it was understood.

export const APPS = ["WhatsApp", "YouTube", "YouTube Music", "Instagram", "Facebook", "LinkedIn", "ChatGPT", "Claude", "Gemini", "Perplexity", "Google", "Gmail", "Google Drive", "Google Calendar", "Google Maps", "Google Meet",
  "Zoom", "Telegram", "Discord", "Slack", "Twitter", "Snapchat", "Reddit", "Pinterest", "Threads", "Spotify", "Netflix", "Prime Video", "Hotstar", "Amazon", "Flipkart", "Myntra", "Swiggy", "Zomato", "Blinkit", "Uber",
  "Canva", "Notion", "Figma", "GitHub", "Higgsfield", "Buffer", "my website"];

export const SONGS = ["Kesariya", "Tum Hi Ho", "Raataan Lambiyan", "Apna Bana Le", "Chaiyya Chaiyya", "Channa Mereya", "Ae Dil Hai Mushkil", "Kal Ho Naa Ho", "Tujhe Kitna Chahne Lage", "Shayad", "Agar Tum Saath Ho", "Kabira", "Ilahi",
  "Badtameez Dil", "Jhoome Jo Pathaan", "Besharam Rang", "Chaleya", "Zinda Banda", "Satranga", "Pehle Bhi Main", "Arjan Vailly", "Hua Main", "O Maahi", "Lutt Putt Gaya", "Heeriye", "Tere Vaaste", "Phir Aur Kya Chahiye", "What Jhumka",
  "Naatu Naatu", "Srivalli", "Oo Antava", "Pushpa Pushpa", "Saami Saami", "Kun Faya Kun", "Tum Se Hi", "Nadaan Parindey", "Senorita", "Gerua", "Janam Janam", "Samjhawan", "Galliyan", "Teri Galliyan", "Hawayein", "Phir Le Aya Dil",
  "Tera Ban Jaunga", "Bekhayali", "Kaise Hua", "Ranjha", "Mann Bharryaa", "Raabta", "Pasoori", "Kahani Suno", "Tu Hai Kahan", "Excuses", "Brown Munde", "Insane", "With You", "Softly", "Lover", "Born to Shine", "295", "So High", "Dilbar",
  "Lungi Dance", "London Thumakda", "Kala Chashma", "Gallan Goodiyaan", "Ghungroo", "Jai Ho", "Vande Mataram", "Maa Tujhe Salaam", "Teri Mitti", "Lag Ja Gale", "Pal Pal Dil Ke Paas", "Hanuman Chalisa", "Om Namah Shivaya", "Shiv Tandav",
  "Har Har Shambhu", "Namo Namo", "Aigiri Nandini", "Gayatri Mantra", "Tauba Tauba", "Aaj Ki Raat", "Aayi Nai", "Khoobsurat", "Sajni", "Ishq", "Jo Tum Mere Ho", "Husn", "Baarishein", "Paro", "Millionaire", "Saiyaara", "Dhun", "Barbaad", "Uyi Amma",
  "Believer", "Believer by Imagine Dragons", "Thunder", "Demons", "Bones", "Enemy", "Shape of You", "Perfect", "Photograph", "Blinding Lights", "Starboy", "Save Your Tears", "Die For You", "Closer", "Something Just Like This", "Faded",
  "Alone", "On My Way", "Despacito", "Bad Guy", "Birds of a Feather", "Levitating", "Flowers", "As It Was", "Watermelon Sugar", "Stay", "Peaches", "Baby", "Calm Down", "Unstoppable", "Cheap Thrills", "Dance Monkey", "Senorita by Shawn Mendes",
  "Counting Stars", "Let Me Love You", "Love Me Like You Do", "Until I Found You", "Night Changes", "Lose Yourself", "Rap God", "God's Plan", "One Dance", "Bohemian Rhapsody", "Hotel California", "Die With a Smile", "APT", "Interstellar", "lofi", "lofi songs",
  "relaxing music", "workout songs", "romantic songs", "old Hindi songs", "Hindi songs", "Punjabi songs", "Bhojpuri songs", "English songs", "party songs", "sad songs", "bhajan", "Arijit Singh songs", "Paper Birds"];

// How somebody who only knows English would write them down
export const SOUNDS_LIKE = {
  Kesariya: ["Casaria", "Kesaria", "Kessaria", "Cesaria", "case a real"], "Tum Hi Ho": ["Tummy Ho", "Tomy Ho", "Tum he ho"], "Raataan Lambiyan": ["Rattan Lambian", "Rata Lambia"], "Apna Bana Le": ["Upna Bana Lay", "Apna Banale"],
  "Channa Mereya": ["Channa Maria", "Chana Mereya"], "Chaleya": ["Chalea", "Chaleya", "Charlea"], "Heeriye": ["Hiriye", "Hearing a", "Heery A"], "Pasoori": ["Pasuri", "Passoorie"], "Shayad": ["Shy Ed", "Shayed"], "Bekhayali": ["Bekayali", "Baker Yali"],
  "Saiyaara": ["Sayara", "Syara", "Sahara"], "Srivalli": ["Sri Valley", "Srivali"], "Naatu Naatu": ["Natu Natu", "Not to not to"], "Agar Tum Saath Ho": ["Agar Tum Sath Ho", "Agatum Sat Ho"], "Kun Faya Kun": ["Kun Fire Kun", "Confire Kun"],
  "Hanuman Chalisa": ["Hanuman Chalisa", "Hanuman Jaleesa"], "Kala Chashma": ["Color Chashma", "Kala Chasma"], "Lungi Dance": ["Loongy Dance"], "Teri Mitti": ["Terry Mitty"], "Kal Ho Naa Ho": ["Kalhonaho", "Cal Ho Na Ho"], "Brown Munde": ["Brown Monday"],
};

export const NAMES_LIKE = {
  Bibek: ["Bebek", "Bee Beck", "Bee Back", "B back", "Bye back", "Bibeck"], Vivek: ["Vivec", "We wake", "Vivake"], Ankit: ["Uncut", "Unkit"], Rohit: ["Row hit", "Rohith"], Riddhi: ["Ridhi", "Riddy"], Ishani: ["Eshani", "Ishaani"],
};

// The film or the singer, so that a search finds that song and not another one of the same name
const WHO = {
  "Brahmastra Arijit Singh": "Kesariya", "Aashiqui 2 Arijit Singh": "Tum Hi Ho", "Shershaah Jubin Nautiyal": "Raataan Lambiyan", "Bhediya Arijit Singh": "Apna Bana Le", "Dil Se Sukhwinder Singh": "Chaiyya Chaiyya",
  "Ae Dil Hai Mushkil Arijit Singh": "Channa Mereya|Ae Dil Hai Mushkil", "Sonu Nigam title track": "Kal Ho Naa Ho", "Kabir Singh": "Tujhe Kitna Chahne Lage|Bekhayali|Kaise Hua", "Love Aaj Kal Arijit Singh": "Shayad", "Tamasha": "Agar Tum Saath Ho", "Yeh Jawaani Hai Deewani": "Kabira|Ilahi|Badtameez Dil",
  "Pathaan": "Jhoome Jo Pathaan|Besharam Rang", "Jawan": "Chaleya|Zinda Banda", "Animal": "Satranga|Pehle Bhi Main|Arjan Vailly|Hua Main", "Dunki": "O Maahi|Lutt Putt Gaya", "Jasleen Royal Arijit Singh": "Heeriye", "Zara Hatke Zara Bachke": "Tere Vaaste|Phir Aur Kya Chahiye",
  "Rocky Aur Rani Kii Prem Kahaani": "What Jhumka", "RRR": "Naatu Naatu", "Pushpa": "Srivalli|Oo Antava|Saami Saami", "Pushpa 2": "Pushpa Pushpa", "Rockstar A R Rahman": "Kun Faya Kun|Nadaan Parindey", "Jab We Met": "Tum Se Hi", "Zindagi Na Milegi Dobara": "Senorita", "Dilwale": "Gerua|Janam Janam",
  "Humpty Sharma Ki Dulhania": "Samjhawan", "Ek Villain": "Galliyan", "Ek Villain Returns": "Teri Galliyan", "Jab Harry Met Sejal": "Hawayein", "Barfi": "Phir Le Aya Dil", "B Praak": "Ranjha|Mann Bharryaa", "Ali Sethi Shae Gill Coke Studio": "Pasoori", "Kaifi Khalil": "Kahani Suno", "AUR": "Tu Hai Kahan",
  "AP Dhillon": "Excuses|Brown Munde|Insane|With You", "Karan Aujla": "Softly", "Diljit Dosanjh": "Lover|Born to Shine", "Sidhu Moose Wala": "295|So High", "Satyameva Jayate Neha Kakkar": "Dilbar", "Chennai Express Honey Singh": "Lungi Dance", "Queen Neha Kakkar": "London Thumakda", "Baar Baar Dekho": "Kala Chashma",
  "Dil Dhadakne Do": "Gallan Goodiyaan", "War": "Ghungroo", "Slumdog Millionaire A R Rahman": "Jai Ho", "A R Rahman": "Maa Tujhe Salaam", "Kesari B Praak": "Teri Mitti", "Lata Mangeshkar": "Lag Ja Gale|Vande Mataram", "Arijit Singh title track": "Pal Pal Dil Ke Paas", "Hariharan Gulshan Kumar": "Hanuman Chalisa",
  "Bad Newz Karan Aujla": "Tauba Tauba", "Stree 2": "Aaj Ki Raat|Aayi Nai|Khoobsurat", "Laapataa Ladies Arijit Singh": "Sajni", "Faheem Abdullah": "Ishq", "Anuv Jain": "Jo Tum Mere Ho|Husn|Baarishein", "Aditya Rikhari": "Paro", "Honey Singh": "Millionaire", "Saiyaara movie": "Saiyaara|Dhun|Barbaad", "Azaad": "Uyi Amma",
  "Imagine Dragons": "Believer|Believer by Imagine Dragons|Thunder|Demons|Bones|Enemy", "Ed Sheeran": "Shape of You|Perfect|Photograph", "The Weeknd": "Blinding Lights|Starboy|Save Your Tears|Die For You", "The Chainsmokers": "Closer|Something Just Like This", "Alan Walker": "Faded|Alone|On My Way", "Luis Fonsi": "Despacito",
  "Billie Eilish": "Bad Guy|Birds of a Feather", "Dua Lipa": "Levitating", "Miley Cyrus": "Flowers", "Harry Styles": "As It Was|Watermelon Sugar", "Justin Bieber": "Stay|Peaches|Baby", "Rema Selena Gomez": "Calm Down", "Sia": "Unstoppable|Cheap Thrills", "Tones and I": "Dance Monkey", "OneRepublic": "Counting Stars",
  "DJ Snake Justin Bieber": "Let Me Love You", "Ellie Goulding": "Love Me Like You Do", "Stephen Sanchez": "Until I Found You", "One Direction": "Night Changes", "Eminem": "Lose Yourself|Rap God", "Drake": "God's Plan|One Dance", "Queen": "Bohemian Rhapsody", "Eagles": "Hotel California", "Lady Gaga Bruno Mars": "Die With a Smile",
  "ROSE Bruno Mars": "APT", "Hans Zimmer main theme": "Interstellar", "Influnexus": "Paper Birds",
};
const HINTS = new Map(Object.entries(WHO).flatMap(([who, songs]) => songs.split("|").map(song => [song.toLowerCase(), who])));
const plainly = words => words.toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu, "").replace(/\b(?:song|gaana|gana|video|the|full)\b/g, "").replace(/\s+/g, " ").trim();
const letters = words => plainly(words).replace(/ /g, "").replace(/aa/g, "a").replace(/ee|ii/g, "i").replace(/oo/g, "u").replace(/([a-z])\1/g, "$1").replace(/w/g, "v").replace(/y/g, "i").replace(/h/g, "");

// The official video of each, checked with YouTube on 31 December 2026
const VIDEOS = new Map(`Kesariya BddP6PYo2gs|Tum Hi Ho Umqb9KENgmk|Raataan Lambiyan orYf6VDtj_k|Apna Bana Le u2NAuswnTKs|Channa Mereya bzSTpdcs-EI|Ae Dil Hai Mushkil 6FURuLYrR_Q|Agar Tum Saath Ho sK7riqg2mr4|Kabira jHNNMj5bNQw|Ilahi fdubeMFwuGs|Bekhayali VOLKJJvfAbg|Heeriye RLzC55ai0eo|Srivalli hcMzwMrr1tE|Kun Faya Kun T94PHkuydcw|Pasoori 5Eqb_-j3FDA|Tu Hai Kahan AX6OrbgS8lI|Excuses vX2cDW8LUWk|Dilbar JFcgOboQZ08|Believer 7wtfhZwyrcc|Believer by Imagine Dragons 7wtfhZwyrcc|Thunder fKopy74weus|Shape of You JGwWNGJdvx8|Perfect 2Vv-BfVoq4g|Photograph nSDgHBxUbVQ|Blinding Lights 4NRXx6U8ABQ|Starboy 34Na4j8AVgA|Save Your Tears XXYlFuWEuKI|Closer PT2_F-1esPk|Something Just Like This FM7MFYoylVs|Faded 60ItHLz5WEA|Alone 1-xGerv5FOk|Despacito kJQP7kiw5Fk|Bad Guy DyDfgMOUjCI|Birds of a Feather V9PVRfjEBTI|Levitating TUVcZfQe-Kw|Flowers G7KNmW9a75Y|As It Was H5v3kku4y6Q|Watermelon Sugar E07s5ZYygMg|Stay kTJczUoc26U|Peaches tQ0yjYUFKAE|Baby kffacxfA7G4|Calm Down WcIcVapfqXw|Cheap Thrills nYh-n7EOtMA|Dance Monkey q0hyYWKXF0Q|Counting Stars hT_nvWreIhg|Let Me Love You euCqAq6BRa4|Love Me Like You Do AJtDXIazrMo|Until I Found You GxldQ9eX2wo|Night Changes syFZfO_wfMQ|Lose Yourself _Yhyp-_hX2s|Rap God XbGs_qK2PQA|God's Plan xpVfcZ0ZcFM|Bohemian Rhapsody fJ9rUzIMcZQ|Die With a Smile kPa7bsKwL-c|Jhoome Jo Pathaan YxWlaYCA8MU|Besharam Rang huxhqphtDrM|Satranga HrnrqYxYrbk|Arjan Vailly zqGW6x_5N0k|Oo Antava u_wB6byrl5k|Tum Se Hi mt9xg0mmt28|Senorita 2Z0Put0teCM|Gerua AEIVhBS6baE|Galliyan FxAG_11PzCk|Hawayein cs1e0fRyI18|Raabta zlt38OOqwDc|Brown Munde VNs_cCtdbPc|295 n_FCrCQ6-bA|Lungi Dance 69CEiHfS_mc|London Thumakda udra3Mfw2oo|Kala Chashma k4yXQkG2s1E|Gallan Goodiyaan jCEdTq3j-0U|Ghungroo qFkNATtc3mc|Jai Ho xwwAVRyNmgQ|Teri Mitti wF_B_aagLfI|Hanuman Chalisa AETFvQonfV8|Tauba Tauba LK7-_dgAVQE|Aaj Ki Raat hxMNYkLN7tI|Sajni k3g_WjLCsXM|Husn gJLVTKhTnog|Millionaire XO8wew38VM8|Demons mWRsgZuwf_8|Bones TO-_3tck2tg|Enemy D9G1VOjN_84|Die For You uPD0QOGTmMI|On My Way dhYOPzcsbGM|Unstoppable cxjvTXo9WWM|Hotel California 09839DpTctU|APT ekr2nIex040|Senorita by Shawn Mendes Pkh8UtuejGw|Chaleya VAdGW7QDJiU|Pehle Bhi Main iAIBF2ngbWY|O Maahi Zlqf9cuaOBw|Tere Vaaste X7WXHhokylc|Phir Aur Kya Chahiye 8sLS2knUa6Y|What Jhumka 87JIOAX3njM|Saiyaara BSJa1UytM8w|Barbaad 0v5eHPfy5Lk|Dhun Wqu4MRQOgyo|Jo Tum Mere Ho ilNt2bikxDI|Baarishein PJWemSzExXs|Kahani Suno _XBVWlI8TsQ|Softly cWMxCE2HTag|Lover mH_LFkWxpI0|Born to Shine dCmp56tSSmA|So High GgmFC8y8q3k|With You mZQH8CPQ-wo|Paro DxsDekHDKXo|Naatu Naatu 4_eEgJhsBMo|Kal Ho Naa Ho g0eO74UmRBs|Shayad MJyKN-8UncM|Tujhe Kitna Chahne Lage 2IGDsD-dLF8|Chaiyya Chaiyya 9MX-QejdVaQ`.split("|").map(line => [line.slice(0, -12).toLowerCase(), line.slice(-11)]));

function apart(one, other) {
  let row = [...other, 0].map((_, n) => n);
  for (let a = 1; a <= one.length; a++) {
    const next = [a];
    for (let b = 1; b <= other.length; b++) next.push(Math.min(row[b] + 1, next[b - 1] + 1, row[b - 1] + (one[a - 1] === other[b - 1] ? 0 : 1)));
    row = next;
  }
  return row.at(-1);
}

function titleOf(words) {
  // "kesaria" and "Kesariya by Arijit Singh" are Kesariya. "Perfect by somebody else" isn't Perfect.
  const all = [...SONGS, ...Object.entries(SOUNDS_LIKE).filter(([title]) => SONGS.includes(title)).flatMap(([title, ways]) => ways.map(way => [title, way]))].map(one => Array.isArray(one) ? one : [one, one]);
  // One or two letters may be wrong in a long name: "Casario" is Kesariya.
  const find = asked => asked && (all.find(([, way]) => letters(way) === asked) ?? (asked.length > 5 ? all.find(([, way]) => letters(way).length > 5 && apart(letters(way), asked) <= (asked.length > 8 ? 2 : 1)) : null))?.[0];
  const whole = find(letters(words));
  if (whole) return whole;
  const [, song, who] = /^(.+?)\s+(?:by|from|of|movie)\s+(.+)$/i.exec(words) ?? [];
  const title = song && find(letters(song));
  const known = title && letters(HINTS.get(title.toLowerCase()) ?? "");
  return known && who.split(/\s+/).some(word => word.length > 2 && known.includes(letters(word))) ? title : "";
}

export function anySong() {
  // For "play a song": one of those whose video is known, so that it starts by itself
  const all = SONGS.filter(title => VIDEOS.has(title.toLowerCase()));
  return all[Math.floor(Math.random() * all.length)];
}

export function songAddress(words) {
  // The very video, or for any other song YouTube's own list, where the right one stands on top. The first hit of another
  // search engine was sometimes another song, or one that is gone.
  const title = titleOf(words);
  const video = title && VIDEOS.get(title.toLowerCase());
  if (video) return `https://www.youtube.com/watch?v=${video}`;
  const who = title && HINTS.get(title.toLowerCase());
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(title ? `${title} ${who ?? ""}`.trim() : words)}`;
}
