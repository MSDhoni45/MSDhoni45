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
  "Har Har Shambhu", "Namo Namo", "Aigiri Nandini", "Gayatri Mantra", "Tauba Tauba", "Aaj Ki Raat", "Aayi Nai", "Khoobsurat", "Sajni", "Ishq", "Jo Tum Mere Ho", "Husn", "Baarishein", "Millionaire", "Saiyaara", "Dhun", "Barbaad", "Uyi Amma",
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
