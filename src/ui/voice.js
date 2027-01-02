// ==================== ФАЙЛ voice.js (ЧАСТЬ 1 ИЗ 6) ====================
import { incrementCounter, loadSettings } from './storage.js';
import { processLocalCommand } from './commands.js';

let currentLang = 'ru-RU';
let onCommandCallback = null;
let onSpeakingStateChange = null;
let onListeningStateChange = null;
let onChatMsgCallback = null;
let onVoicesChangedCallback = null;


let rawAudioStream = null;
let boostedAudioStream = null;
let audioCtx = null;
let audioTimer = null;
let voiceGainNode = null;

let isRunning = false;
let isSpeaking = false;
let isRecording = false;
let isThinking = false;
let inDialogMode = false;

let activeRecorder = null;
let activeRecTimer = null;
let activeSilenceTimer = null;
let lastVoiceTickTime = 0;
let wakeProbeCooldownUntil = 0;
let speechRecWorking = false;

const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
const SPEECH_PAUSE_MS = 1200;
let wakeRec = null;
let wakeRecActive = false;
let wakePhraseTimer = null;
let wakeRestartTimer = null;
let wakeRestartDelay = 180;
let pendingWakeBase = '';
let latestFullHeard = '';
let currentTtsAudio = null;
let currentUtterance = null;

let liveWeatherTodayRu = 'Погода в Рыбнике загружается...';
let liveWeatherTomorrowRu = 'Прогноз на завтра загружается...';
let liveCurrencyInfoRu = '';
let liveWeatherTodayPl = 'Pogoda w Rybniku się ładuje...';
let liveWeatherTomorrowPl = 'Prognoza na jutro się ładuje...';
let liveCurrencyInfoPl = '';
let userLat = 50.0971;
let userLon = 18.5463;

function getWeatherDescRu(code) {
  const map = { 0: 'ясно', 1: 'преимущественно ясно', 2: 'переменная облачность', 3: 'пасмурно', 45: 'туман', 48: 'изморозь', 51: 'лёгкая морось', 53: 'морось', 55: 'сильная морось', 61: 'небольшой дождь', 63: 'дождь', 65: 'сильный дождь', 71: 'небольшой снег', 73: 'снег', 75: 'сильный снег', 80: 'ливень', 95: 'гроза' };
  return map[code] || 'облачно';
}

function getWeatherDescPl(code) {
  const map = { 0: 'bezchmurnie', 1: 'przeważnie słonecznie', 2: 'częściowe zachmurzenie', 3: 'pochmurno', 45: 'mgła', 48: 'szadź', 51: 'lekka mżawka', 53: 'mżawka', 55: 'silna mżawka', 61: 'słaby deszcz', 63: 'deszcz', 65: 'silny deszcz', 71: 'słaby śnieg', 73: 'śnieg', 75: 'silny śnieg', 80: 'ulewa', 95: 'burza' };
  return map[code] || 'pochmurno';
}

export async function refreshLiveEnvironment() {
  try {
    const wHost = ['api', 'open-meteo', 'com'].join('.');
    const wRes = await fetch(`https://${wHost}/v1/forecast?latitude=${userLat}&longitude=${userLon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,weather_code&timezone=Europe%2FWarsaw&forecast_days=2`);
    if (wRes.ok) {
      const w = await wRes.json();
      const cur = w.current;
      const descRu = getWeatherDescRu(cur.weather_code);
      const descPl = getWeatherDescPl(cur.weather_code);
      const tMin = Math.round(w.daily.temperature_2m_min[0]);
      const tMax = Math.round(w.daily.temperature_2m_max[0]);
      const tomMin = Math.round(w.daily.temperature_2m_min[1]);
      const tomMax = Math.round(w.daily.temperature_2m_max[1]);
      const tomDescRu = getWeatherDescRu(w.daily.weather_code[1]);
      const tomDescPl = getWeatherDescPl(w.daily.weather_code[1]);

      liveWeatherTodayRu = `Сейчас в Рыбнике ${cur.temperature_2m}°C (ощущается как ${cur.apparent_temperature}°C), ${descRu}, ветер ${cur.wind_speed_10m} км/ч. Сегодня днём от ${tMin}°C до ${tMax}°C.`;
      liveWeatherTomorrowRu = `Завтра в Рыбнике ожидается ${tomDescRu}, температура от ${tomMin}°C до ${tomMax}°C.`;

      liveWeatherTodayPl = `Teraz w Rybniku jest ${cur.temperature_2m}°C (odczuwalna ${cur.apparent_temperature}°C), ${descPl}, wiatr ${cur.wind_speed_10m} km/h. Dziś w dzień od ${tMin}°C do ${tMax}°C.`;
      liveWeatherTomorrowPl = `Jutro w Rybniku przewidywane jest ${tomDescPl}, temperatura od ${tomMin}°C do ${tomMax}°C.`;
    }
  } catch (e) {}

  try {
    const nHost = ['api', 'nbp', 'pl'].join('.');
    const [usdRes, eurRes] = await Promise.all([
      fetch(`https://${nHost}/api/exchangerates/rates/a/usd/?format=json`),
      fetch(`https://${nHost}/api/exchangerates/rates/a/eur/?format=json`)
    ]);
    const rates = [];
    if (usdRes.ok) {
      const u = await usdRes.json();
      rates.push(`1 USD = ${u.rates[0].mid.toFixed(2)} PLN`);
    }
    if (eurRes.ok) {
      const eu = await eurRes.json();
      rates.push(`1 EUR = ${eu.rates[0].mid.toFixed(2)} PLN`);
    }
    if (rates.length) {
      liveCurrencyInfoRu = `Курс НБП Польши: ${rates.join(', ')}.`;
      liveCurrencyInfoPl = `Kurs NBP: ${rates.join(', ')}.`;
    }
  } catch (e) {}
}

export function getLiveContextPrompt() {
  const now = new Date();
  const timeStr = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const dateStr = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return `Текущие точные дата и время: ${dateStr}, ${timeStr}. Местоположение пользователя: Рыбник, Польша (Rybnik, Polska). ${liveWeatherTodayRu} ${liveWeatherTomorrowRu} ${liveCurrencyInfoRu}`;
}

export function setVoiceCallbacks({ onCommand, onSpeakState, onListenState, onChatMsg, onVoicesChanged }) {
  onCommandCallback = onCommand;
  onSpeakingStateChange = onSpeakState;
  onListeningStateChange = onListenState;
  onChatMsgCallback = onChatMsg;
  onVoicesChangedCallback = onVoicesChanged || null;
}

function notifyListening(state) {
  if (onListeningStateChange) onListeningStateChange(state);
}


function logChat(type, text) {
  if (onChatMsgCallback) onChatMsgCallback(type, text);
}

function setAiBadge(text, color = '#aaa') {
  const el = document.getElementById('aiState');
  if (el) {
    el.textContent = text;
    el.style.color = color;
  }
  const hud = document.getElementById('hudStateBadge');
  if (hud) hud.textContent = text;
}

export function setWhisperGainValue(val) {
  if (voiceGainNode) voiceGainNode.gain.value = val;
}
// ==================== КОНЕЦ ЧАСТИ 1 ИЗ 6 ====================
// ==================== ФАЙЛ voice.js (ЧАСТЬ 2 ИЗ 6) ====================
const LANG_LABELS = {
  ru: { flag: '🇷🇺', short: 'RU', name: 'Русский' },
  pl: { flag: '🇵🇱', short: 'PL', name: 'Polski' },
  en: { flag: '🇬🇧', short: 'EN', name: 'English' },
  uk: { flag: '🇺🇦', short: 'UK', name: 'Українська' },
  de: { flag: '🇩🇪', short: 'DE', name: 'Deutsch' },
  fr: { flag: '🇫🇷', short: 'FR', name: 'Français' },
  es: { flag: '🇪🇸', short: 'ES', name: 'Español' },
  it: { flag: '🇮🇹', short: 'IT', name: 'Italiano' },
  cs: { flag: '🇨🇿', short: 'CS', name: 'Čeština' },
  sk: { flag: '🇸🇰', short: 'SK', name: 'Slovenčina' },
  tr: { flag: '🇹🇷', short: 'TR', name: 'Türkçe' },
  pt: { flag: '🇵🇹', short: 'PT', name: 'Português' },
  hr: { flag: '🇭🇷', short: 'HR', name: 'Hrvatski' },
  sr: { flag: '🇷🇸', short: 'SR', name: 'Srpski' },
  sq: { flag: '🇦🇱', short: 'SQ', name: 'Shqip' },
  mk: { flag: '🇲🇰', short: 'MK', name: 'Македонски' },
  tt: { flag: '🌐', short: 'TT', name: 'Татарский' },
  ky: { flag: '🇰🇬', short: 'KY', name: 'Кыргызча' },
  uz: { flag: '🇺🇿', short: 'UZ', name: 'Oʻzbekcha' },
  eo: { flag: '🌐', short: 'EO', name: 'Esperanto' }
};

export function normalizeLangTag(tag) {
  const cleaned = String(tag || '').trim().replace(/_/g, '-');
  if (!cleaned) return 'ru-RU';
  const parts = cleaned.split('-').filter(Boolean);
  if (parts.length === 1) return parts[0].toLowerCase();
  return `${parts[0].toLowerCase()}-${parts[1].toUpperCase()}`;
}

export function getLangMeta(tag) {
  const norm = normalizeLangTag(tag);
  const base = norm.split('-')[0].toLowerCase();
  const known = LANG_LABELS[base];
  if (known) {
    return { code: norm, flag: known.flag, short: known.short, name: known.name, badge: `${known.flag} ${known.short}` };
  }
  const short = base.toUpperCase().slice(0, 3) || '??';
  return { code: norm, flag: '🌐', short, name: norm, badge: `🌐 ${short}` };
}

export function detectLanguage(text) {
  if (!text) return currentLang;
  const hasUkrainianChars = /[іїєґІЇЄҐ]/.test(text);
  if (hasUkrainianChars) return 'uk-UA';
  const hasPolishChars = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(text);
  const hasCyrillic = /[а-яА-ЯёЁ]/.test(text);
  if (hasPolishChars) return 'pl-PL';
  if (hasCyrillic) return currentLang.startsWith('uk') ? 'uk-UA' : 'ru-RU';
  if (/[a-zA-Z]/.test(text)) {
    const curBase = currentLang.split('-')[0];
    if (!['ru', 'uk', 'tt', 'ky', 'mk'].includes(curBase)) {
      return currentLang;
    }
    return 'pl-PL';
  }
  return currentLang;
}

export function setLanguage(lang) {
  currentLang = normalizeLangTag(lang);
  const meta = getLangMeta(currentLang);
  const hudLang = document.getElementById('hudLangBadge');
  const faceLang = document.getElementById('faceHudLang');
  if (hudLang) hudLang.textContent = meta.badge;
  if (faceLang) faceLang.textContent = meta.badge;
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('robot-lang-changed', { detail: { lang: currentLang } }));
  }
}

export function getLanguage() {
  return currentLang;
}

function playBeep(freq = 920, dur = 0.25) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const bCtx = new Ctx();
    const osc = bCtx.createOscillator();
    const gain = bCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.35, bCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, bCtx.currentTime + dur);
    osc.connect(gain);
    gain.connect(bCtx.destination);
    osc.start();
    osc.stop(bCtx.currentTime + dur);
    setTimeout(() => { try { bCtx.close(); } catch (e) {} }, dur + 100);
  } catch (e) {}
}

let availableVoices = [];
function loadSynthVoices(notify = false) {
  if (!('speechSynthesis' in window)) return availableVoices;

  const nextVoices = window.speechSynthesis.getVoices() || [];
  const changed = nextVoices.length !== availableVoices.length
    || nextVoices.some((voice, index) => {
      const previous = availableVoices[index];
      return !previous
        || voice.voiceURI !== previous.voiceURI
        || voice.name !== previous.name
        || voice.lang !== previous.lang;
    });

  availableVoices = nextVoices;
  if (notify && changed && onVoicesChangedCallback) {
    onVoicesChangedCallback(availableVoices);
  }
  return availableVoices;
}

export function refreshSynthVoices() {
  return loadSynthVoices(true);
}

loadSynthVoices();
if ('speechSynthesis' in window && window.speechSynthesis.onvoiceschanged !== undefined) {
  window.speechSynthesis.onvoiceschanged = () => loadSynthVoices(true);
}

export function getVoicesForLang(langCode) {
  if (!availableVoices.length) loadSynthVoices();
  const prefix = normalizeLangTag(langCode).split('-')[0].toLowerCase();
  return availableVoices
    .filter((v) => normalizeLangTag(v.lang).split('-')[0].toLowerCase() === prefix)
    .sort((a, b) => {
      if (Boolean(a.localService) !== Boolean(b.localService)) {
        return a.localService ? -1 : 1;
      }
      return (a.name || '').localeCompare(b.name || '');
    });
}

export function getDetectedLangCodes() {
  if (!availableVoices.length) loadSynthVoices();
  const seen = new Set();
  availableVoices.forEach((v) => {
    const norm = normalizeLangTag(v.lang);
    if (norm) seen.add(norm);
  });
  return [...seen].sort();
}

function pickBestVoice(langCode) {
  if (!availableVoices.length) loadSynthVoices();
  const norm = normalizeLangTag(langCode);
  const langVoices = getVoicesForLang(norm);
  if (!langVoices.length) return null;

  const settings = loadSettings();
  const savedChoice = settings.ttsVoices && (settings.ttsVoices[norm] || settings.ttsVoices[norm.split('-')[0]]);
  if (savedChoice) {
    const exact = langVoices.find((v) => v.voiceURI === savedChoice || v.name === savedChoice);
    if (exact) return exact;
  }

  // Предпочитаем локальный офлайн-движок (например, RHVoice)
  const localVoice = langVoices.find((v) => v.localService && !/samsung/i.test(v.name)) || langVoices.find((v) => v.localService);
  if (localVoice) return localVoice;

  const googleVoice =
    langVoices.find((v) => /google/i.test(v.name) && /natural|online|network|русский|polski/i.test(v.name)) ||
    langVoices.find((v) => /google/i.test(v.name));
  if (googleVoice) return googleVoice;

  const nonSamsung = langVoices.find((v) => !/samsung/i.test(v.name));
  return nonSamsung || langVoices[0];
}

function cleanTextForSpeech(raw, langCode) {
  let t = raw
    .replace(/[*#_`~>\[\]]+/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (langCode === 'ru-RU') {
    t = t
      .replace(/(\d+)\s*PLN/gi, '$1 злотых')
      .replace(/(\d+)\s*zł/gi, '$1 злотых')
      .replace(/(\d+)\s*USD/gi, '$1 долларов')
      .replace(/(\d+)\s*EUR/gi, '$1 евро')
      .replace(/°C/g, ' градусов')
      .replace(/км\/ч/g, ' километров в час');
  } else {
    t = t
      .replace(/(\d+)\s*PLN/gi, '$1 złotych')
      .replace(/(\d+)\s*zł/gi, '$1 złotych')
      .replace(/°C/g, ' stopni');
  }
  return t;
}

function speakFallbackSystem(speechReadyText, detectedLang, finish) {
  if (!('speechSynthesis' in window)) {
    finish();
    return;
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(speechReadyText);
  currentUtterance = utterance;

  utterance.lang = detectedLang;
  const bestVoice = pickBestVoice(detectedLang);
  if (bestVoice) utterance.voice = bestVoice;
  utterance.rate = 0.98;
  utterance.pitch = 1.02;

  let actualStartTime = null;
  const minExpectedDuration = Math.max(800, speechReadyText.length * 55 + 250);
  const maxSafetyDuration = Math.max(6500, speechReadyText.length * 180 + 1500);

  let completed = false;
  const completeSpeech = () => {
    if (completed) return;
    completed = true;
    clearTimeout(safetyTimer);
    currentUtterance = null;
    setTimeout(finish, 450);
  };

  const safetyTimer = setTimeout(completeSpeech, maxSafetyDuration);

  utterance.onstart = () => {
    actualStartTime = performance.now();
  };

  utterance.onend = () => {
    const start = actualStartTime || performance.now();
    const elapsed = performance.now() - start;
    const remaining = minExpectedDuration - elapsed;

    if (remaining > 0) {
      setTimeout(completeSpeech, remaining);
    } else {
      completeSpeech();
    }
  };

  utterance.onerror = () => {
    completeSpeech();
  };

  setTimeout(() => {
    if (!completed) {
      window.speechSynthesis.speak(utterance);
    }
  }, 150);
}

let ttsPlaybackCtx = null;
let ttsCurrentSource = null;

function playPcm16Clean(base64Pcm, sampleRate = 24000, onEnded) {
  const bin = atob(base64Pcm);
  const sampleCount = Math.floor(bin.length / 2);
  if (sampleCount === 0) {
    onEnded();
    return Promise.resolve();
  }

  const pcmData = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const lo = bin.charCodeAt(i * 2);
    const hi = bin.charCodeAt(i * 2 + 1);
    let val = (hi << 8) | lo;
    if (val >= 0x8000) val -= 0x10000;
    pcmData[i] = val;
  }

  const trimSamples = Math.min(Math.floor(sampleRate * 0.02), Math.floor(sampleCount / 4));
  const validCount = sampleCount - trimSamples;

  const fadeIn = Math.min(Math.floor(sampleRate * 0.015), validCount);
  const fadeOut = Math.min(Math.floor(sampleRate * 0.05), validCount);

  for (let i = 0; i < fadeIn; i++) {
    pcmData[i] = Math.round(pcmData[i] * (i / fadeIn));
  }
  for (let i = 0; i < fadeOut; i++) {
    const idx = validCount - fadeOut + i;
    pcmData[idx] = Math.round(pcmData[idx] * (1 - i / fadeOut));
  }

  const padSilence = Math.floor(sampleRate * 0.15);
  const finalSamples = validCount + padSilence;
  const dataBytes = finalSamples * 2;

  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  view.setUint8(8, 'W'.charCodeAt(0));
  view.setUint8(9, 'A'.charCodeAt(0));
  view.setUint8(10, 'V'.charCodeAt(0));
  view.setUint8(11, 'E'.charCodeAt(0));
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  const outView = new Int16Array(buf, 44);
  for (let i = 0; i < validCount; i++) {
    outView[i] = pcmData[i];
  }

  const wavBlob = new Blob([buf], { type: 'audio/wav' });
  const url = URL.createObjectURL(wavBlob);
  const audio = new Audio(url);
  currentTtsAudio = audio;

  return new Promise((resolve) => {
    let done = false;
    const finishPlay = () => {
      if (done) return;
      done = true;
      currentTtsAudio = null;
      setTimeout(() => {
        try { URL.revokeObjectURL(url); } catch (e) {}
      }, 300);
      onEnded();
      resolve();
    };

    audio.onended = finishPlay;
    audio.onerror = finishPlay;
    audio.play().catch(finishPlay);
  });
}



// ==================== КОНЕЦ ЧАСТИ 2 ИЗ 6 ====================


// ==================== ФАЙЛ voice.js (ЧАСТЬ 3 ИЗ 6) ====================
export async function speak(text, options = {}) {
  if (!text) return;
  stopLocalWakeListener();

  if (currentTtsAudio) {
    try { currentTtsAudio.pause(); } catch (e) {}
    currentTtsAudio = null;
  }

  const detectedLang = options.lang || detectLanguage(text);
  setLanguage(detectedLang);
  const speechReadyText = cleanTextForSpeech(text, detectedLang);

  isSpeaking = true;
  if (onSpeakingStateChange) onSpeakingStateChange(true);
  const meta = getLangMeta(detectedLang);
  setAiBadge(detectedLang.startsWith('pl') ? '🔊 Mówię (PL)...' : `🔊 Говорю (${meta.short})...`, '#50fa7b');

  return new Promise(async (resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      isSpeaking = false;
      if (onSpeakingStateChange) onSpeakingStateChange(false);
      if (options.onDone) options.onDone();
      resolve();
    };

    const settings = loadSettings();
    
const useGeminiTts = Boolean(
  settings.aiEnabled !== false &&
  settings.geminiTts &&
  settings.geminiKey &&
  !options.forceLocal
);

    if (!useGeminiTts) {
      speakFallbackSystem(speechReadyText, detectedLang, finish);
      return;
    }

        try {
      const apiHost = 'https://generativelanguage.' + 'googleapis.com';
      const ttsModels = [
        'gemini-3.1-flash-tts-preview',
        'gemini-3.8-flash-lite-tts',
        'gemini-2.5-flash-preview-tts'
      ];

      let res = null;
      let lastTtsErr = '';

      for (const m of ttsModels) {
        const r = await fetch(`${apiHost}/v1beta/models/${m}:generateContent?key=${encodeURIComponent(settings.geminiKey)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: speechReadyText }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Aoede' }
                }
              }
            }
          })
        });

        if (r.ok) {
          res = r;
          break;
        }
        const errObj = await r.json().catch(() => ({}));
        lastTtsErr = `${m}: ${errObj?.error?.message || `HTTP ${r.status}`}`;
      }

      if (!res) throw new Error(lastTtsErr);

      const data = await res.json();
      const part = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
      if (!part || !part.inlineData?.data) throw new Error('Пустой аудиоответ');
     
       incrementCounter('audio', 1);
      await playPcm16Clean(part.inlineData.data, 24000, finish);

      
    } catch (e) {
      logChat('sys', `⚠️ Голос ИИ недоступен: ${e.message}`);
      speakFallbackSystem(speechReadyText, detectedLang, finish);
    }



  });
}

export function stopSpeaking() {
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  currentUtterance = null;
  if (currentTtsAudio) {
    try { currentTtsAudio.pause(); } catch (e) {}
    currentTtsAudio = null;
  }
  if (ttsCurrentSource) {
    try { ttsCurrentSource.stop(); } catch (e) {}
    ttsCurrentSource = null;
  }
  isSpeaking = false;
  if (onSpeakingStateChange) onSpeakingStateChange(false);
}



function normalizeWakeText(str) {
  return (str || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[m][n];
}

function getCustomWakeWords() {
  const rawName = loadSettings().robotName || '';
  const customList = rawName
    .split(',')
    .map((s) => normalizeWakeText(s))
    .filter(Boolean);
  const base = ['робот', 'робо', 'работ', 'robot', 'robocie'];
  return [...new Set([...customList, ...base])];
}

function isWakeWord(rawHeard) {
  const clean = normalizeWakeText(rawHeard);
  if (!clean) return false;

  const wakeList = getCustomWakeWords();
  if (wakeList.some((w) => clean === w || clean.startsWith(`${w} `))) return true;

  const firstWord = clean.split(' ')[0];
  return wakeList.some((w) => {
    if (w.includes(' ')) return false;
    const maxDist = w.length >= 6 ? 2 : w.length >= 4 ? 1 : 0;
    return maxDist > 0 &&
      Math.abs(firstWord.length - w.length) <= maxDist &&
      levenshtein(firstWord, w) <= maxDist;
  });
}

function stripWakeWord(text) {
  let res = text.trim();
  const wakeList = getCustomWakeWords();
  while (res) {
    let removed = false;
    for (const w of wakeList) {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/е/g, '[её]');
      const rx = new RegExp(`^${escaped}(?=$|[,\\s.!?-])[,\\s.!?-]*`, 'i');
      if (rx.test(res)) {
        res = res.replace(rx, '').trim();
        removed = true;
        break;
      }
    }
    if (removed) continue;

    const firstWord = res.split(/[\s,.!?-]+/)[0] || '';
    if (firstWord && isWakeWord(firstWord)) {
      res = res.slice(firstWord.length).replace(/^[,.\s!?-]+/, '').trim();
      continue;
    }
    break;
  }
  return res;
}



function stopLocalWakeListener() {
  wakeRecActive = false;
  pendingWakeBase = '';
  if (wakePhraseTimer) {
    clearTimeout(wakePhraseTimer);
    wakePhraseTimer = null;
  }
  if (wakeRestartTimer) {
    clearTimeout(wakeRestartTimer);
    wakeRestartTimer = null;
  }
  if (wakeRec) {
    try {
      wakeRec.onend = null;
      wakeRec.abort();
    } catch (e) {}
    wakeRec = null;
  }
}
// ==================== КОНЕЦ ЧАСТИ 3 ИЗ 6 ====================
// ==================== ФАЙЛ voice.js (ЧАСТЬ 4 ИЗ 6) ====================
export function startLocalWakeListener(preservePending = false, retry = false) {
  if (!isRunning || inDialogMode || isRecording || isSpeaking || isThinking) return;
  if (wakeRestartTimer) {
    clearTimeout(wakeRestartTimer);
    wakeRestartTimer = null;
  }
  if (!retry) wakeRestartDelay = 180;

  const settings = loadSettings();
  const bgWhisperEnabled = Boolean(settings.whisperMode);
  const langTag = currentLang === 'pl-PL' ? 'PL' : 'RU';
  const rName = settings.robotName || 'Робот';

  if (!preservePending) {
    setAiBadge(
      bgWhisperEnabled
        ? `🟢 [${langTag}] Локально + Фон. шёпот`
        : `🟢 [${langTag}] Жду «${rName}» (Эко)`,
      '#50fa7b'
    );
  }


  if (!SpeechRec) return;
  if (retry && wakeRec && wakeRecActive && wakeRec.lang === currentLang) {
    try {
      wakeRec.start();
      return;
    } catch (error) {
      logChat('sys', `Не удалось продолжить распознавание: ${error.message}`);
    }
  }
  if (!retry && wakeRec && wakeRecActive && wakeRec.lang === currentLang) return;
  if (wakeRec) {
    try {
      wakeRec.onend = null;
      wakeRec.abort();
    } catch (e) {}
    wakeRec = null;
  }

  if (!bgWhisperEnabled) {
    stopMonitorOnly();
    if (rawAudioStream) {
      rawAudioStream.getTracks().forEach((t) => t.stop());
      rawAudioStream = null;
    }
    const voiceBarEl = document.getElementById('voiceBar');
    if (voiceBarEl) voiceBarEl.style.width = '0%';
  }

  try {
    wakeRec = new SpeechRec();
    wakeRec.lang = currentLang;
    wakeRec.continuous = true;
    wakeRec.interimResults = true;
    wakeRecActive = true;

    wakeRec.onresult = (event) => {
      speechRecWorking = true;
      wakeRestartDelay = 180;
      if (inDialogMode || isRecording || isSpeaking || isThinking) return;

      let currentSessionText = '';
      for (let i = 0; i < event.results.length; i++) {
        currentSessionText += event.results[i][0].transcript + ' ';
      }
      currentSessionText = currentSessionText.trim();

      const combined =
        pendingWakeBase && !isWakeWord(currentSessionText.toLowerCase())
          ? `${pendingWakeBase} ${currentSessionText}`.trim()
          : currentSessionText;

      latestFullHeard = combined;
      const clean = combined.toLowerCase();

      if (clean) {
        setAiBadge(`👂 [${langTag}] "${clean.slice(-24)}"`, '#50fa7b');
      }

      if (isWakeWord(clean)) {
        if (!pendingWakeBase) {
          pendingWakeBase = currentSessionText;
        }
        if (wakePhraseTimer) {
          clearTimeout(wakePhraseTimer);
        } else {
          setAiBadge('⏳ Жду команду...', '#0ff');
        }
        wakePhraseTimer = setTimeout(() => {
          wakePhraseTimer = null;
          if (wakeRecActive && !inDialogMode && !isRecording && !isSpeaking && !isThinking) {
            finalizeWakeCommand(latestFullHeard || pendingWakeBase);
          }
        }, SPEECH_PAUSE_MS);
      }
    };

    wakeRec.onerror = (e) => {
      if (e.error === 'aborted' || e.error === 'no-speech') return;

      const fatalErrors = ['audio-capture', 'language-not-supported', 'not-allowed', 'service-not-allowed'];
      if (fatalErrors.includes(e.error)) {
        wakeRecActive = false;
        if (wakeRestartTimer) {
          clearTimeout(wakeRestartTimer);
          wakeRestartTimer = null;
        }
        logChat('sys', `Локальное распознавание остановлено: ${e.error}`);
        setAiBadge(`⚠️ Распознавание речи недоступно: ${e.error}`, '#f55');
        return;
      }

      logChat('sys', 'Микрофон (локально): ' + e.error);
      wakeRestartDelay = Math.min(wakeRestartDelay * 2, 5000);
    };

    wakeRec.onend = () => {
      if (wakeRecActive && !inDialogMode && !isRecording && !isSpeaking && !isThinking) {
        if (latestFullHeard && isWakeWord(latestFullHeard)) {
          pendingWakeBase = latestFullHeard;
        }
        wakeRestartTimer = setTimeout(() => {
          wakeRestartTimer = null;
          if (wakeRecActive && !inDialogMode && !isRecording && !isSpeaking && !isThinking) {
            startLocalWakeListener(!!pendingWakeBase, true);
          }
        }, wakeRestartDelay);
      }
    };

    wakeRec.start();
  } catch (e) {
    wakeRecActive = false;
    wakeRec = null;
    logChat('sys', `Не удалось запустить распознавание речи: ${e.message}`);
    setAiBadge('⚠️ Не удалось запустить распознавание речи', '#f55');
  }
}

function finalizeWakeCommand(phrase) {
  const finalPhrase = (phrase || latestFullHeard || pendingWakeBase).trim();
  pendingWakeBase = '';
  latestFullHeard = '';
  stopLocalWakeListener();

  const stripped = stripWakeWord(finalPhrase);

  if (stripped) {
    const localResult = processLocalCommand(stripped);
    if (localResult && localResult.handled) {
      logChat('user', finalPhrase);
      logChat('bot', localResult.reply);
      speak(localResult.reply, {
        lang: localResult.lang,
        forceLocal: true,
        onDone: () => {
          if (!inDialogMode) startLocalWakeListener(false);
        }
      });
      return;
    }
  }

  if (stripped.length > 3 && !/^(привет|здравствуй|слушай|cześć|hej|halo|dzień dobry)$/i.test(stripped)) {
    inDialogMode = true;
    if (onCommandCallback) onCommandCallback(stripped, true);
  } else {
    triggerLocalWakeResponse(finalPhrase);
  }
}
// ==================== КОНЕЦ ЧАСТИ 4 ИЗ 6 ====================
// ==================== ФАЙЛ voice.js (ЧАСТЬ 5 ИЗ 6) ====================
function triggerLocalWakeResponse(heardText) {
  const rName = (loadSettings().robotName || 'Робот').split(',')[0].trim();
  logChat('user', heardText || rName);


  const isPolishWake =
    currentLang === 'pl-PL' ||
    (/cześć|hej|robot/i.test(heardText || '') && !/[а-яА-ЯёЁ]/.test(heardText || ''));

  const greeting = isPolishWake ? 'Cześć' : 'Привет';

  logChat('bot', greeting);
  inDialogMode = true;

  speak(greeting, {
    lang: isPolishWake ? 'pl-PL' : 'ru-RU',
    forceLocal: true,
    onDone: () => {
      if (!inDialogMode) return;
      setTimeout(() => {
        if (!inDialogMode) return;
        playBeep();
        const settings = loadSettings();
        if (!settings.whisperMode || !settings.geminiKey || settings.aiEnabled === false) {
          startLocalDialogTurn();
        } else {
          startVoiceCapture('dialog', 60000, true);
        }
      }, 350);
    }
  });
}

function startLocalDialogTurn() {
  if (!SpeechRec) {
    startVoiceCapture('dialog', 60000, true);
    return;
  }

  stopLocalWakeListener();
  isRecording = true;
  notifyListening(true);
  setAiBadge('🔴 Слушаю (говорите)...', '#ff5555');

  const dRec = new SpeechRec();
  dRec.lang = currentLang;
  dRec.continuous = true;
  dRec.interimResults = true;

  let finalParts = [];
  let latestInterim = '';
  let silenceTimer = null;
  let dialogRestartTimer = null;
  let submitted = false;

  const submitDialogText = () => {
    if (submitted) return;
    submitted = true;
    if (silenceTimer) {
      clearTimeout(silenceTimer);
      silenceTimer = null;
    }
    if (dialogRestartTimer) {
      clearTimeout(dialogRestartTimer);
      dialogRestartTimer = null;
    }
    isRecording = false;
    notifyListening(false);
    try {
      dRec.onend = null;
      dRec.stop();
    } catch (e) {}

    const fullText = (finalParts.join(' ') + ' ' + latestInterim).replace(/\s+/g, ' ').trim();
    if (fullText) {
      if (onCommandCallback) onCommandCallback(fullText, true);
    } else if (!isThinking && !isSpeaking) {
      inDialogMode = false;
      logChat('sys', 'Диалог завершён (тишина).');
      startLocalWakeListener(false);
    }
  };

  const resetSilenceTimer = () => {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      submitDialogText();
    }, SPEECH_PAUSE_MS);
  };

  const restartDialogRecognition = () => {
    if (dialogRestartTimer) clearTimeout(dialogRestartTimer);
    dialogRestartTimer = setTimeout(() => {
      dialogRestartTimer = null;
      if (submitted || !isRecording) return;
      try {
        dRec.start();
      } catch (error) {
        logChat('sys', `Не удалось продолжить распознавание: ${error.message}`);
      }
    }, 250);
  };

  dRec.onresult = (event) => {
    resetSilenceTimer();
    let sessionFinal = '';
    let sessionInterim = '';

    for (let i = event.resultIndex; i < event.results.length; i++) {
      const tr = (event.results[i][0].transcript || '').trim();
      if (!tr) continue;
      if (event.results[i].isFinal) {
        sessionFinal += tr + ' ';
      } else {
        sessionInterim += tr + ' ';
      }
    }

    if (sessionFinal.trim()) {
      finalParts.push(sessionFinal.trim());
    }
    latestInterim = sessionInterim.trim();

    const preview = (finalParts.join(' ') + ' ' + latestInterim).trim();
    if (preview) {
      setAiBadge(`🔴 Слышу: "${preview.slice(-26)}"`, '#ff5555');
    }
  };

  dRec.onerror = (e) => {
    if (e.error === 'no-speech') return;
    const accumulated = (finalParts.join(' ') + ' ' + latestInterim).trim();
    if (accumulated) {
      resetSilenceTimer();
      return;
    }
    submitDialogText();
  };

  dRec.onend = () => {
    if (submitted) return;
    const accumulated = (finalParts.join(' ') + ' ' + latestInterim).trim();
    if (accumulated) {
      resetSilenceTimer();
      restartDialogRecognition();
    } else {
      isRecording = false;
      notifyListening(false);
      if (!isThinking && !isSpeaking) {
        inDialogMode = false;
        logChat('sys', 'Диалог завершён (тишина).');
        startLocalWakeListener(false);
      }
    }
  };

  try {
    dRec.start();
    silenceTimer = setTimeout(() => {
      submitDialogText();
    }, 7000);
  } catch (e) {
    isRecording = false;
    notifyListening(false);
    inDialogMode = false;
    startLocalWakeListener(false);
  }
}

function stopMonitorOnly() {
  if (audioTimer) {
    clearInterval(audioTimer);
    audioTimer = null;
  }
  if (audioCtx) {
    try { audioCtx.close(); } catch (e) {}
    audioCtx = null;
  }
  voiceGainNode = null;
  boostedAudioStream = null;
}

async function ensureRawStream() {
  if (rawAudioStream) {
    const tracks = rawAudioStream.getAudioTracks();
    if (tracks.length > 0 && tracks[0].readyState === 'live') return rawAudioStream;
  }
  rawAudioStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: true
    }
  });
  return rawAudioStream;
}

export async function restartAudioPipeline(forceFresh = false) {
  stopMonitorOnly();
  if (forceFresh && rawAudioStream) {
    rawAudioStream.getTracks().forEach((t) => t.stop());
    rawAudioStream = null;
  }

  const micStatusEl = document.getElementById('micStatus');
  const voiceBarEl = document.getElementById('voiceBar');
  const settings = loadSettings();

  if (!settings.whisperMode) {
    if (micStatusEl) {
      micStatusEl.textContent = 'Активен (Эко)';
      micStatusEl.style.color = '#0f0';
    }
    startLocalWakeListener(false);
    return;
  }

  try {
    const rawStream = await ensureRawStream();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') await audioCtx.resume();

    const source = audioCtx.createMediaStreamSource(rawStream);

    const highpass = audioCtx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 180;

    const clarityPeak = audioCtx.createBiquadFilter();
    clarityPeak.type = 'peaking';
    clarityPeak.frequency.value = 2200;
    clarityPeak.Q.value = 0.8;
    clarityPeak.gain.value = 8;

    voiceGainNode = audioCtx.createGain();
    voiceGainNode.gain.value = settings.whisperGain || 28;

    const compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -32;
    compressor.knee.value = 20;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.15;

    const dest = audioCtx.createMediaStreamDestination();
    const voiceAnalyser = audioCtx.createAnalyser();
    voiceAnalyser.fftSize = 256;

    source.connect(highpass);
    highpass.connect(clarityPeak);
    clarityPeak.connect(voiceGainNode);
    voiceGainNode.connect(compressor);
    compressor.connect(voiceAnalyser);
    compressor.connect(dest);

    boostedAudioStream = dest.stream;

    const voiceData = new Uint8Array(voiceAnalyser.frequencyBinCount);
    if (micStatusEl) {
      micStatusEl.textContent = 'Активен';
      micStatusEl.style.color = '#0f0';
    }

    audioTimer = setInterval(() => {
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
      voiceAnalyser.getByteTimeDomainData(voiceData);
      let maxVoice = 0;
      for (let i = 0; i < voiceData.length; i++) {
        const amp = Math.abs(voiceData[i] - 128);
        if (amp > maxVoice) maxVoice = amp;
      }
      if (maxVoice > 5) {
        lastVoiceTickTime = performance.now();
      }
      if (voiceBarEl) {
        const pct = Math.min(100, Math.round((maxVoice / 60) * 100));
        voiceBarEl.style.width = `${pct}%`;
      }

      const curSettings = loadSettings();
      const curThresh = curSettings.noiseThresh || 16;
      const now = performance.now();

      if (
  curSettings.aiEnabled !== false &&
  curSettings.whisperMode &&
  isRunning &&
  !speechRecWorking &&
  !inDialogMode &&
  !isRecording &&
  !isSpeaking &&
  !isThinking &&
  maxVoice >= curThresh &&
  now > wakeProbeCooldownUntil &&
  curSettings.geminiKey
) {

        wakeProbeCooldownUntil = now + 4500;
        startVoiceCapture('wake_probe', 3200, false);
      }
    }, 60);

    startLocalWakeListener(false);
  } catch (e) {
    if (micStatusEl) {
      micStatusEl.textContent = 'Ошибка: ' + e.message;
      micStatusEl.style.color = '#f55';
    }
  }
}
// ==================== КОНЕЦ ЧАСТИ 5 ИЗ 6 ====================

// ==================== ФАЙЛ voice.js (ЧАСТЬ 6 ИЗ 6) ====================
export async function initMicrophone() {
  isRunning = true;
  refreshLiveEnvironment();
  await restartAudioPipeline(true);
}

function stopActiveCapture() {
  if (activeRecTimer) {
    clearTimeout(activeRecTimer);
    activeRecTimer = null;
  }
  if (activeSilenceTimer) {
    clearInterval(activeSilenceTimer);
    activeSilenceTimer = null;
  }
  if (activeRecorder && activeRecorder.state === 'recording') {
    try { activeRecorder.stop(); } catch (e) {}
  }
}

export function triggerManualListen() {
  if (isRecording) {
    stopActiveCapture();
    return;
  }
  stopLocalWakeListener();
  inDialogMode = true;
  playBeep();
  const settings = loadSettings();
  if (!settings.whisperMode || !settings.geminiKey || settings.aiEnabled === false) {
    startLocalDialogTurn();
  } else {
    startVoiceCapture('dialog', 60000, true);
  }
}



async function startVoiceCapture(mode = 'dialog', maxDurationMs = 60000, autoStopOnPause = true) {
  const settings = loadSettings();
  const btnTalkEl = document.getElementById('btnTalk');

  if (!settings.geminiKey || isRecording || isSpeaking || isThinking) return;
  stopLocalWakeListener();

  try {
    if (!boostedAudioStream || !audioCtx || audioCtx.state === 'closed') {
      await restartAudioPipeline(false);
      stopLocalWakeListener();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    const recordStream =
      boostedAudioStream && boostedAudioStream.getAudioTracks().length > 0
        ? boostedAudioStream
        : await ensureRawStream();

    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
      ? 'audio/webm'
      : '';
    const recorder = mimeType ? new MediaRecorder(recordStream, { mimeType }) : new MediaRecorder(recordStream);
    activeRecorder = recorder;

    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = async () => {
      isRecording = false;
      notifyListening(false);
      activeRecorder = null;
      if (activeRecTimer) { clearTimeout(activeRecTimer); activeRecTimer = null; }
      if (activeSilenceTimer) { clearInterval(activeSilenceTimer); activeSilenceTimer = null; }

      if (btnTalkEl) {
        btnTalkEl.textContent = '🎤 Сказать вручную';
        btnTalkEl.className = 'btn-purple';
      }

      if (chunks.length === 0) {
        inDialogMode = false;
        if (mode === 'dialog') logChat('sys', 'Диалог завершён (тишина).');
        startLocalWakeListener(false);
        return;
      }

      const blob = new Blob(chunks, { type: mimeType || 'audio/webm' });
      await transcribeAudioWithGemini(blob, mode);
    };

    isRecording = true;
    notifyListening(true);
    const captureStartTime = performance.now();
    lastVoiceTickTime = captureStartTime;

    if (mode === 'dialog') {
      if (btnTalkEl) {
        btnTalkEl.textContent = '⏹ Отправить сейчас';
        btnTalkEl.className = 'btn-red';
      }
      setAiBadge('🎙️ Говорите (супер-шёпот)...', '#ff5555');
    } else {
      setAiBadge('👂 Слышу шёпот...', '#0ff');
    }

    recorder.start(500);

    if (autoStopOnPause) {
      activeSilenceTimer = setInterval(() => {
        if (!isRecording) {
          clearInterval(activeSilenceTimer);
          activeSilenceTimer = null;
          return;
        }
        const now = performance.now();
        if (now - captureStartTime > 2000 && now - lastVoiceTickTime > 2000) {
          stopActiveCapture();
        }
      }, 200);
    }

    activeRecTimer = setTimeout(() => stopActiveCapture(), maxDurationMs);
  } catch (err) {
    isRecording = false;
    notifyListening(false);
    inDialogMode = false;
    setAiBadge('Ошибка микрофона', '#f55');
    logChat('sys', 'Ошибка микрофона: ' + err.message);
    startLocalWakeListener(false);
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function transcribeAudioWithGemini(audioBlob, mode) {
  const settings = loadSettings();
  isThinking = true;
  setAiBadge(mode === 'wake_probe' ? '🔍 Разбираю шёпот...' : '🧠 Распознаю шёпот...', '#ff0');

  try {
    const base64Audio = await blobToBase64(audioBlob);
    const apiHost = 'https://generativelanguage.' + 'googleapis.com';
    const res = await fetch(`${apiHost}/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(settings.geminiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: audioBlob.type || 'audio/webm', data: base64Audio } },
              {
                text: 'Аудиозапись программно усилена — человек говорит тихо или шёпотом на русском или польском языке. Дословно расшифруй всю речь целиком, даже если она длинная. Если речи нет или только шум, напиши ТОЛЬКО слово: ТИШИНА'
              }
            ]
          }
        ],
        generationConfig: { temperature: 0.1, maxOutputTokens: 500 }
      })
    });

    isThinking = false;
    if (!res.ok) throw new Error('HTTP ' + res.status);

    const data = await res.json();
    const heard = (data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();

    if (!heard || heard.toUpperCase() === 'ТИШИНА' || heard.length < 2) {
      inDialogMode = false;
      if (mode === 'dialog') logChat('sys', 'Диалог завершён (тишина).');
      startLocalWakeListener(false);
      return;
    }

    const stripped = stripWakeWord(heard);
    if (mode === 'wake_probe') {
      if (isWakeWord(heard.toLowerCase())) {
        const localRes = stripped ? processLocalCommand(stripped) : null;
        if (localRes && localRes.handled) {
          logChat('user', heard);
          logChat('bot', localRes.reply);
          speak(localRes.reply, {
            lang: localRes.lang,
            forceLocal: true,
            onDone: () => startLocalWakeListener(false)
          });
        } else {
          triggerLocalWakeResponse(heard);
        }
      } else {
        startLocalWakeListener(false);
      }
      return;
    }

    if (onCommandCallback) onCommandCallback(heard, true);
  } catch (err) {
    isThinking = false;
    inDialogMode = false;
    setAiBadge('Ошибка ИИ', '#f55');
    logChat('sys', 'Ошибка распознавания: ' + err.message);
    startLocalWakeListener(false);
  }
}
export function closeVoiceDialog() {
  inDialogMode = false;
  stopLocalWakeListener();
  startLocalWakeListener(false);
}

export function announceTimerFinished(lang = 'ru-RU') {
  const resolvedLang = normalizeLangTag(lang);
  const message = resolvedLang.startsWith('pl')
    ? 'Uwaga! Minutnik zakończył odliczanie. Ustawiony czas właśnie minął.'
    : 'Внимание! Таймер сработал. Установленное время закончилось.';
  logChat('bot', message);
  speak(message, {
    lang: resolvedLang,
    forceLocal: true,
    onDone: () => startLocalWakeListener(false)
  });
}

export function announceAlarmFinished(lang = 'ru-RU') {
  const resolvedLang = normalizeLangTag(lang);
  const message = resolvedLang.startsWith('pl')
    ? 'Uwaga! Właśnie włączył się Twój budzik. Nadeszła zaplanowana godzina.'
    : 'Внимание! Сработал ваш будильник. Наступило время, на которое вы его установили.';
  logChat('bot', message);
  speak(message, {
    lang: resolvedLang,
    forceLocal: true,
    onDone: () => startLocalWakeListener(false)
  });
}

export function continueOrCloseDialog(continueVoiceDialog, userText) {
  const t = (userText || '').toLowerCase();
  const isGoodbye =
    t.includes('пока') ||
    t.includes('хватит') ||
    t.includes('отбой') ||
    t.includes('спасибо всё') ||
    t.includes('do widzenia') ||
    t.includes('na razie') ||
    t.includes('koniec');

  if (continueVoiceDialog && inDialogMode && !isGoodbye) {
    setTimeout(() => {
        if (!inDialogMode) return;
        playBeep();
        const settings = loadSettings();
        if (!settings.whisperMode || !settings.geminiKey || settings.aiEnabled === false) {
          startLocalDialogTurn();
        } else {
          startVoiceCapture('dialog', 60000, true);
        }
      }, 350);
  } else {
    inDialogMode = false;
    startLocalWakeListener(false);
  }
}

export function getLiveWeatherAndCurrency(lowQ, userText) {
  const askTomorrow = /завтра|на завтра|jutro|na jutro/.test(lowQ);
  const askWeather = /погод|температур|на улице|тепло|холодно|дождь|снег|pogod|temperatur|na dworze/.test(lowQ) || askTomorrow;
  const askCurrency = /курс|доллар|евро|злоты|валют|dolar|euro|złot|walut/.test(lowQ);
  const askTime = /врем|час|числ|дат|день|дня|дней|месяц|год|сегодня|godzin|czas|dat|dzień|dnia|dni|miesiąc|rok|dzisiaj|dziś|która/.test(lowQ);

  if (!askWeather && !askCurrency && !askTime) return null;

  const hasPolishTranslit = /який|яка|яке|яки ест|ктура|годзина|ютро|дзисяй|по иле|злот|иле коштуе/.test(lowQ);
  const isPl = (!/[а-яА-ЯёЁ]/.test(userText) && /[a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(userText)) || hasPolishTranslit;

  const parts = [];
  if (askTime) {
    const nowD = new Date();
    const tS = nowD.toLocaleTimeString(isPl ? 'pl-PL' : 'ru-RU', { hour: '2-digit', minute: '2-digit' });
    const dS = nowD.toLocaleDateString(isPl ? 'pl-PL' : 'ru-RU', { day: 'numeric', month: 'long' });
    parts.push(isPl ? `Jest ${dS}, godzina ${tS}.` : `Сейчас ${dS}, время ${tS}.`);
  }
  if (askWeather) {
    parts.push(isPl ? (askTomorrow ? liveWeatherTomorrowPl : liveWeatherTodayPl) : (askTomorrow ? liveWeatherTomorrowRu : liveWeatherTodayRu));
  }
  if (askCurrency) {
    parts.push(isPl ? (liveCurrencyInfoPl || 'Kurs NBP jeszcze się ładuje.') : (liveCurrencyInfoRu || 'Курс НБП ещё загружается.'));
  }

  return {
    text: parts.join(' '),
    lang: isPl ? 'pl-PL' : 'ru-RU'
  };
}
// ==================== КОНЕЦ ФАЙЛА voice.js ====================
