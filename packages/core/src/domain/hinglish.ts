const INDEPENDENT_VOWELS: Record<string, string> = {
  '\u0905': 'a', '\u0906': 'aa', '\u0907': 'i', '\u0908': 'ee', '\u0909': 'u', '\u090A': 'oo',
  '\u090B': 'ri', '\u090C': 'lri', '\u090D': 'e', '\u090E': 'e', '\u090F': 'e', '\u0910': 'ai',
  '\u0911': 'o', '\u0912': 'o', '\u0913': 'o', '\u0914': 'au',
};

const CONSONANTS: Record<string, string> = {
  '\u0915': 'k', '\u0916': 'kh', '\u0917': 'g', '\u0918': 'gh', '\u0919': 'ng',
  '\u091A': 'ch', '\u091B': 'chh', '\u091C': 'j', '\u091D': 'jh', '\u091E': 'ny',
  '\u091F': 't', '\u0920': 'th', '\u0921': 'd', '\u0922': 'dh', '\u0923': 'n',
  '\u0924': 't', '\u0925': 'th', '\u0926': 'd', '\u0927': 'dh', '\u0928': 'n',
  '\u092A': 'p', '\u092B': 'ph', '\u092C': 'b', '\u092D': 'bh', '\u092E': 'm',
  '\u092F': 'y', '\u0930': 'r', '\u0932': 'l', '\u0933': 'l', '\u0935': 'v',
  '\u0936': 'sh', '\u0937': 'sh', '\u0938': 's', '\u0939': 'h',
  '\u0958': 'q', '\u0959': 'kh', '\u095A': 'gh', '\u095B': 'z', '\u095C': 'r', '\u095D': 'rh',
  '\u095E': 'f', '\u095F': 'y',
};

const MATRAS: Record<string, string> = {
  '\u093E': 'aa', '\u093F': 'i', '\u0940': 'ee', '\u0941': 'u', '\u0942': 'oo', '\u0943': 'ri',
  '\u0944': 'lri', '\u0945': 'e', '\u0946': 'e', '\u0947': 'e', '\u0948': 'ai', '\u0949': 'o',
  '\u094A': 'o', '\u094B': 'o', '\u094C': 'au', '\u094E': 'e', '\u094F': 'au',
};

const VIRAMA = '\u094D';
const NUKTA = '\u093C';
const ANUSVARA = '\u0902';
const CHANDRABINDU = '\u0901';
const VISARGA = '\u0903';

/** Common Hindi words and loanwords where literal character transliteration reads awkwardly. */
const WORDS: Record<string, string> = {
  'में': 'mein', 'हैं': 'hain', 'है': 'hai', 'हूँ': 'hoon', 'हूं': 'hoon', 'के': 'ke', 'की': 'ki',
  'का': 'ka', 'को': 'ko', 'से': 'se', 'पर': 'par', 'और': 'aur', 'यह': 'yeh', 'ये': 'ye', 'वह': 'woh',
  'वो': 'wo', 'क्या': 'kya', 'क्यों': 'kyon', 'कैसे': 'kaise', 'कहाँ': 'kahan', 'कहां': 'kahan',
  'नहीं': 'nahi', 'ना': 'na', 'हाँ': 'haan', 'हां': 'haan', 'जी': 'ji', 'आप': 'aap', 'मैं': 'main',
  'हम': 'hum', 'तुम': 'tum', 'अपना': 'apna', 'अपने': 'apne', 'मेरा': 'mera', 'मेरे': 'mere',
  'तेरा': 'tera', 'तेरे': 'tere', 'हमारा': 'hamara', 'हमारे': 'hamare', 'आपका': 'aapka', 'आपके': 'aapke',
  'इस': 'is', 'उस': 'us', 'इन': 'in', 'उन': 'un', 'एक': 'ek', 'भी': 'bhi', 'तो': 'to', 'हो': 'ho',
  'था': 'tha', 'थी': 'thi', 'थे': 'the', 'होता': 'hota', 'होती': 'hoti', 'होते': 'hote', 'गया': 'gaya',
  'गई': 'gayi', 'गए': 'gaye', 'रहा': 'raha', 'रही': 'rahi', 'रहे': 'rahe', 'कुछ': 'kuch', 'सब': 'sab',
  'बहुत': 'bahut', 'लेकिन': 'lekin', 'साथ': 'saath', 'लिए': 'liye', 'कि': 'ki', 'जाता': 'jaata',
  'जाती': 'jaati', 'जाते': 'jaate', 'सकता': 'sakta', 'सकती': 'sakti', 'सकते': 'sakte', 'चाहिए': 'chahiye',
  'बारे': 'baare', 'लोग': 'log', 'बात': 'baat', 'दिन': 'din', 'समय': 'samay', 'काम': 'kaam',
  'क्योंकि': 'kyunki', 'अगर': 'agar', 'फिर': 'phir', 'अब': 'ab', 'यहाँ': 'yahan', 'यहां': 'yahan',
  'वहाँ': 'wahan', 'वहां': 'wahan', 'आपसे': 'aapse', 'मुझसे': 'mujhse', 'हमसे': 'hamse', 'तुमसे': 'tumse', 'करना': 'karna', 'करने': 'karne', 'करता': 'karta', 'करती': 'karti', 'करते': 'karte', 'देखो': 'dekho', 'सुनो': 'suno', 'बताओ': 'batao', 'मिलता': 'milta', 'मिलती': 'milti', 'मिलते': 'milte', 'चाहता': 'chahta', 'चाहती': 'chahti', 'चाहते': 'chahte', 'मिनट': 'minute', 'वीडियो': 'video', 'फ्री': 'free', 'वेबसाइट': 'website',
  'ऑनलाइन': 'online', 'ऑफलाइन': 'offline', 'कंटेंट': 'content', 'चैनल': 'channel', 'यूट्यूब': 'YouTube',
  'इंस्टाग्राम': 'Instagram', 'इंटरनेट': 'internet', 'मोबाइल': 'mobile', 'फोन': 'phone',
  'कंप्यूटर': 'computer', 'टेक्नोलॉजी': 'technology', 'मॉडल': 'model', 'इमेज': 'image', 'टूल्स': 'tools',
  'टूल': 'tool', 'ऐप': 'app', 'एआई': 'AI', 'क्रिएटर': 'creator', 'कमर्शियल': 'commercial',
  'पर्सनल': 'personal', 'प्रोफेशनल': 'professional', 'ऑटोमेशन': 'automation', 'डिजिटल': 'digital',
};

function transliterateWord(word: string): string {
  let out = '';
  let suppressInherent = false;
  let lastWasInherent = false;
  let i = 0;
  const isMatra = (ch: string | undefined) => ch !== undefined && MATRAS[ch] !== undefined;
  while (i < word.length) {
    const ch = word[i];
    if (CONSONANTS[ch] !== undefined) {
      out += CONSONANTS[ch];
      i++;
      if (word[i] === NUKTA) i++;
      lastWasInherent = false;
      if (word[i] === VIRAMA) {
        i++;
        suppressInherent = true;
        continue;
      }
      if (isMatra(word[i])) {
        out += MATRAS[word[i]];
        i++;
        suppressInherent = false;
        continue;
      }
      if (!suppressInherent) {
        out += 'a';
        lastWasInherent = true;
      }
      suppressInherent = false;
      continue;
    }
    if (INDEPENDENT_VOWELS[ch] !== undefined) {
      out += INDEPENDENT_VOWELS[ch];
      i++;
      suppressInherent = false;
      lastWasInherent = false;
      continue;
    }
    if (isMatra(ch)) {
      out += MATRAS[ch];
      i++;
      lastWasInherent = false;
      continue;
    }
    if (ch === ANUSVARA || ch === CHANDRABINDU) {
      out += 'n';
      i++;
      lastWasInherent = false;
      continue;
    }
    if (ch === VISARGA) {
      out += 'h';
      i++;
      lastWasInherent = false;
      continue;
    }
    if (ch === NUKTA) {
      i++;
      continue;
    }
    if (ch >= '\u0966' && ch <= '\u096F') {
      out += String(ch.charCodeAt(0) - 0x0966);
      i++;
      lastWasInherent = false;
      continue;
    }
    if (ch === '\u0950') {
      out += 'om';
      i++;
      lastWasInherent = false;
      continue;
    }
    out += ch;
    i++;
    lastWasInherent = false;
  }
  if (lastWasInherent) out = out.slice(0, -1);
  return out;
}

/**
 * Convert Devanagari (Hindi) text into readable Latin-script Hinglish for captions.
 * English words and punctuation pass through unchanged. A mixed Hindi-English sentence
 * becomes Hinglish (Devanagari words transliterated, English words left alone).
 */
export function toHinglish(text: string): string {
  const prepared = text.replace(/\u0964/g, '.').replace(/\u0965/g, '..');
  return prepared.replace(/[\u0900-\u097F]+/g, (run) => WORDS[run] ?? transliterateWord(run));
}

export function containsDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}
