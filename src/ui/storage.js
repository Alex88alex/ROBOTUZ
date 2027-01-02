// storage.js — Модуль хранения настроек, истории чата и счётчиков запросов

const STORAGE_KEYS = {
  SETTINGS: 'robot_sys_settings_v1',
  COUNTERS: 'robot_sys_counters_v1',
  CHAT_HISTORY: 'robot_sys_chat_v1'
};

const DEFAULT_SETTINGS = {
	robotName: 'Робот',
	blePin: '1234',
  geminiKey: '',
  tavilyKey: '',
  aiEnabled: true,
  searchEnabled: true,
  whisperGain: 28,
  noiseThresh: 16,
  geminiTts: false,
  whisperMode: false,
  lang: 'ru-RU',
  enabledLangs: ['ru-RU', 'pl-PL'],
  ttsVoices: {}
};


const DEFAULT_COUNTERS = {
  dayKey: new Date().toISOString().slice(0, 10),
  monthKey: new Date().toISOString().slice(0, 7),
  reqChat: 0,
  reqAudio: 0,
  reqSearch: 0
};

export const LIMITS = {
  CHAT_DAILY: 1500,
  AUDIO_DAILY: 100,
  SEARCH_MONTHLY: 1000
};

// Загрузка настроек с защитой от повреждённого JSON
export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch (e) {
    console.warn('Ошибка чтения настроек:', e);
    return { ...DEFAULT_SETTINGS };
  }
}

// Сохранение настроек (частичное или полное)
export function saveSettings(partial) {
  const current = loadSettings();
  const updated = { ...current, ...partial };
  try {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(updated));
  } catch (e) {
    console.warn('Ошибка сохранения настроек:', e);
  }
  return updated;
}

// Загрузка счётчиков с автоматическим сбросом при смене дня или месяца
export function loadCounters() {
  const today = new Date().toISOString().slice(0, 10);
  const currentMonth = new Date().toISOString().slice(0, 7);

  let data = { ...DEFAULT_COUNTERS, dayKey: today, monthKey: currentMonth };

  try {
    const raw = localStorage.getItem(STORAGE_KEYS.COUNTERS);
    if (raw) {
      const parsed = JSON.parse(raw);
      data = { ...data, ...parsed };
    }
  } catch (e) {
    console.warn('Ошибка чтения счётчиков:', e);
  }

  let changed = false;
  if (data.dayKey !== today) {
    data.dayKey = today;
    data.reqChat = 0;
    data.reqAudio = 0;
    changed = true;
  }
  if (data.monthKey !== currentMonth) {
    data.monthKey = currentMonth;
    data.reqSearch = 0;
    changed = true;
  }

  if (changed) {
    saveCounters(data);
  }
  return data;
}

function saveCounters(data) {
  try {
    localStorage.setItem(STORAGE_KEYS.COUNTERS, JSON.stringify(data));
  } catch (e) {
    console.warn('Ошибка сохранения счётчиков:', e);
  }
}

// Увеличение конкретного счётчика ('chat' | 'audio' | 'search')
export function incrementCounter(type, amount = 1) {
  const data = loadCounters();
  if (type === 'chat') data.reqChat += amount;
  if (type === 'audio') data.reqAudio += amount;
  if (type === 'search') data.reqSearch += amount;
  saveCounters(data);
  updateCountersUI(data);
  return data;
}

// Обновление цифр счётчиков в HTML-интерфейсе
export function updateCountersUI(data = loadCounters()) {
  const elChat = document.getElementById('reqChatDisp');
  const elAudio = document.getElementById('reqAudioDisp');
  const elSearch = document.getElementById('reqSearchDisp');

  if (elChat) elChat.textContent = `${data.reqChat} / ${LIMITS.CHAT_DAILY}`;
  if (elAudio) elAudio.textContent = `${data.reqAudio} / ${LIMITS.AUDIO_DAILY}`;
  if (elSearch) elSearch.textContent = `${data.reqSearch} / ${LIMITS.SEARCH_MONTHLY}`;
}

// Загрузка истории диалога (храним последние 30 сообщений для экономии памяти)
export function loadChatHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CHAT_HISTORY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

// Добавление сообщения в историю диалога
export function appendChatHistory(role, text) {
  const history = loadChatHistory();
  history.push({
    role, // 'user' | 'model'
    text,
    ts: Date.now()
  });
  const trimmed = history.slice(-30);
  try {
    localStorage.setItem(STORAGE_KEYS.CHAT_HISTORY, JSON.stringify(trimmed));
  } catch (e) {
    console.warn('Ошибка сохранения истории:', e);
  }
  return trimmed;
}

// Очистка истории диалога
export function clearChatHistory() {
  try {
    localStorage.removeItem(STORAGE_KEYS.CHAT_HISTORY);
  } catch (e) {
    console.warn('Ошибка очистки истории:', e);
  }
}
