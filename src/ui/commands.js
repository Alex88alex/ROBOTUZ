// ==================== ФАЙЛ commands.js (ЧАСТЬ 1 ИЗ 2) ====================
// commands.js — Единый центр локальных голосовых команд (RU / PL)

import { executeRobotCommand } from './vision.js';
import { getLiveWeatherAndCurrency, setLanguage, getLanguage, normalizeLangTag, getLangMeta, closeVoiceDialog, announceTimerFinished, announceAlarmFinished } from './voice.js';
import { loadSettings, saveSettings } from './storage.js';

function hasAny(text, keywords) {
  return keywords.some((kw) => text.includes(kw));
}

function startsWithAny(text, keywords) {
  const phrase = text.trim();
  return keywords.some((keyword) => {
    if (!phrase.startsWith(keyword)) return false;
    const nextChar = phrase[keyword.length];
    return nextChar === undefined || /[\s,.!?;:]/.test(nextChar);
  });
}

let localTimer = null;
let awaitingTimerDuration = false;
let localAlarm = null;
let awaitingAlarmTime = false;

const TIMER_NUMBER_WORDS = {
  ноль: 0, нуль: 0,
  один: 1, одна: 1, одну: 1, одно: 1,
  два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6,
  семь: 7, восемь: 8, девять: 9, десять: 10, одиннадцать: 11,
  двенадцать: 12, тринадцать: 13, четырнадцать: 14, пятнадцать: 15,
  шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19,
  двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60,
  jeden: 1, jedna: 1, jedną: 1, jedno: 1, dwa: 2, dwie: 2,
  trzy: 3, cztery: 4, pięć: 5, sześć: 6, siedem: 7, osiem: 8,
  dziewięć: 9, dziesięć: 10, jedenaście: 11, dwanaście: 12,
  trzynaście: 13, czternaście: 14, piętnaście: 15, szesnaście: 16,
  siedemnaście: 17, osiemnaście: 18, dziewiętnaście: 19,
  dwadzieścia: 20, trzydzieści: 30, czterdzieści: 40, pięćdziesiąt: 50,
  sześćdziesiąt: 60
};

const ALARM_TIME_WORDS = {
  ...TIMER_NUMBER_WORDS,
  pierwsza: 1, pierwszą: 1, pierwszej: 1,
  druga: 2, drugą: 2, drugiej: 2,
  trzecia: 3, trzecią: 3, trzeciej: 3,
  czwarta: 4, czwartą: 4, czwartej: 4,
  piąta: 5, piątą: 5, piątej: 5,
  szósta: 6, szóstą: 6, szóstej: 6,
  siódma: 7, siódmą: 7, siódmej: 7,
  ósma: 8, ósmą: 8, ósmej: 8,
  dziewiąta: 9, dziewiątą: 9, dziewiątej: 9,
  dziesiąta: 10, dziesiątą: 10, dziesiątej: 10,
  jedenasta: 11, jedenastą: 11, jedenastej: 11,
  dwunasta: 12, dwunastą: 12, dwunastej: 12
};

const timerNumberPattern = `(?:\\d+|${Object.keys(TIMER_NUMBER_WORDS)
  .sort((a, b) => b.length - a.length)
  .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|')})`;
const timerUnitPattern = '(час(?:а|ов|у)?|ч|godzin(?:a|y|ę)?|godz\\.?|минут(?:а|ы|у|ę)?|мин|minutes?|minuty?|min|секунд(?:а|ы|у|ę)?|сек|seconds?|sec|sekundy?|sekund)';
const timerDurationPattern = new RegExp(
  `(?:^|\\s)(${timerNumberPattern}(?:\\s+${timerNumberPattern})?)\\s*${timerUnitPattern}(?=$|\\s|[,.!?])`,
  'giu'
);

function parseTimerDuration(text) {
  timerDurationPattern.lastIndex = 0;
  let totalMs = 0;
  let foundDuration = false;
  let match;

  while ((match = timerDurationPattern.exec(text))) {
    const numberText = match[1].toLowerCase();
    const amount = /^\d+$/.test(numberText)
      ? Number(numberText)
      : numberText.split(/\s+/).reduce((sum, word) => {
          const value = TIMER_NUMBER_WORDS[word];
          return value === undefined ? NaN : sum + value;
        }, 0);
    if (!Number.isInteger(amount) || amount <= 0) continue;

    const unit = match[2].toLowerCase();
    const multiplier = /^(?:час|ч|godzin|godz)/.test(unit)
      ? 60 * 60 * 1000
      : /^(?:мин|minute|min)/.test(unit)
        ? 60 * 1000
        : 1000;
    totalMs += amount * multiplier;
    foundDuration = true;
  }

  if (!foundDuration || totalMs > 24 * 60 * 60 * 1000) return null;
  return totalMs;
}

function parseAlarmTime(text) {
  const normalized = text.toLowerCase().replace(/ё/g, 'е');
  let hour;
  let minute;

  const digitalTime = normalized.match(/(\d{1,2})\s*[:.,]\s*(\d{1,2})/);
  if (digitalTime) {
    hour = Number(digitalTime[1]);
    minute = Number(digitalTime[2]);
  } else {
    const tokens = normalized
      .replace(/[^a-ząćęłńóśźżа-я0-9\s]/gi, ' ')
      .split(/\s+/)
      .filter(Boolean);
    const ignoredSuffixes = new Set([
      'утра', 'дня', 'вечера', 'вечером', 'ночью',
      'rano', 'wieczorem', 'nocy', 'po', 'południu', 'poludniu',
      'am', 'pm', 'завтра', 'jutro', 'tomorrow'
    ]);

    let end = tokens.length - 1;
    while (end >= 0 && ignoredSuffixes.has(tokens[end])) end--;

    const values = [];
    while (end >= 0) {
      const token = tokens[end];
      const value = /^\d{1,2}$/.test(token) ? Number(token) : ALARM_TIME_WORDS[token];
      if (value === undefined) break;
      values.unshift(value);
      end--;
    }

    if (values.length >= 3) {
      const [first, second, third] = values.slice(-3);
      if (first >= 20 && second <= 9 && first + second <= 23) {
        hour = first + second;
        minute = third;
      } else if (second === 0 && third <= 9) {
        hour = first;
        minute = third;
      } else {
        hour = values[values.length - 2];
        minute = values[values.length - 1];
      }
    } else if (values.length === 2) {
      const [first, second] = values;
      if (first >= 20 && second > 0 && second <= 9 && first + second <= 23) {
        hour = first + second;
        minute = 0;
      } else {
        hour = first;
        minute = second;
      }
    } else if (values.length === 1) {
      hour = values[0];
      minute = 0;
    }
  }

  if (!Number.isInteger(hour) || hour < 0 || hour > 23 ||
      !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return null;
  }

  const tokens = normalized.split(/\s+/);
  const evening = tokens.some((token) =>
    ['вечера', 'вечером', 'дня', 'wieczorem', 'pm'].includes(token)
  ) || (tokens.includes('po') && (tokens.includes('południu') || tokens.includes('poludniu')));
  const morning = tokens.some((token) =>
    ['утра', 'rano', 'am'].includes(token)
  );
  if (evening && hour < 12) hour += 12;
  else if (morning && hour === 12) hour = 0;

  return {
    hour,
    minute,
    tomorrow: tokens.some((token) => ['завтра', 'jutro', 'tomorrow'].includes(token))
  };
}

function formatAlarmTime(hour, minute) {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function startLocalAlarm(time, lang) {
  const now = new Date();
  const target = new Date(now);
  target.setHours(time.hour, time.minute, 0, 0);

  if (time.tomorrow) {
    target.setDate(target.getDate() + 1);
  } else if (target <= now) {
    target.setDate(target.getDate() + 1);
  }

  const replaced = localAlarm !== null;
  if (localAlarm !== null) clearTimeout(localAlarm);
  localAlarm = setTimeout(() => {
    localAlarm = null;
    announceAlarmFinished(lang);
  }, target.getTime() - now.getTime());

  return { target, replaced };
}

function formatTimerDuration(durationMs) {
  let seconds = Math.ceil(durationMs / 1000);
  const hours = Math.floor(seconds / 3600);
  seconds %= 3600;
  const minutes = Math.floor(seconds / 60);
  seconds %= 60;
  const parts = [];
  if (hours) parts.push(`${hours} ч`);
  if (minutes) parts.push(`${minutes} мин`);
  if (seconds) parts.push(`${seconds} сек`);
  return parts.join(' ');
}

function startLocalTimer(durationMs, lang) {
  const replaced = localTimer !== null;
  if (localTimer !== null) clearTimeout(localTimer);
  localTimer = setTimeout(() => {
    localTimer = null;
    announceTimerFinished(lang);
  }, durationMs);
  return replaced;
}

const LOCAL_ENVIRONMENT_PREFIXES = [
  'погода', 'погод', 'какая погода', 'какая завтра погода', 'погода завтра',
  'температура', 'температур', 'на улице', 'курс', 'доллар', 'евро', 'злоты',
  'валюта', 'сколько времени', 'сколько время', 'сколько сейчас времени',
  'сколько сейчас время', 'сколько сейчас',
  'который час', 'время', 'какое сегодня число', 'какая сегодня дата',
  'дата', 'число', 'weather', 'temperature', 'exchange rate', 'what time',
  'what is the weather', 'what date', 'pogoda', 'temperatura', 'kurs',
  'czas', 'która godzina', 'jaka pogoda', 'jaka pogoda jutro', 'jaka temperatura',
  'jaki kurs', 'jaka data', 'która jest godzina'
];

const VOICE_LANG_SWITCH_RULES = [
  {
    code: 'pl-PL',
    base: 'pl',
    targetPatterns: ['на польский', 'включи польский', 'включи польский язык', 'na polski', 'to polish', 'in polish', 'по-польски', 'po polsku', 'język polski', 'польский язык', 'włącz polski', 'wlacz polski', 'włącz język polski', 'wlacz jezyk polski'],
    keywords: ['польск', 'polsku', 'polski', 'polish'],
    reply: 'Przełączam na język polski. Słucham cię!'
  },
  {
    code: 'ru-RU',
    base: 'ru',
    targetPatterns: ['на русский', 'включи русский', 'включи русский язык', 'на російську', 'na rosyjski', 'to russian', 'in russian', 'по-русски', 'по-російськи', 'po rosyjsku', 'język rosyjski', 'русский язык', 'російська мова', 'włącz rosyjski', 'wlacz rosyjski', 'włącz język rosyjski', 'wlacz jezyk rosyjski', 'влунчь росийску', 'влунчь русский'],
    keywords: ['русск', 'російськ', 'росийск', 'rosyjsk', 'russian'],
    reply: 'Переключаю на русский язык. Слушаю тебя!'
  },
  {
    code: 'en-US',
    base: 'en',
    targetPatterns: ['на английский', 'на англійську', 'na angielski', 'to english', 'in english', 'по-английски', 'по-англійськи', 'po angielsku', 'język angielski', 'английский язык', 'англійська мова'],
    keywords: ['английск', 'англійськ', 'angielsk', 'english'],
    reply: 'Switching to English. I am listening!'
  },
  {
    code: 'uk-UA',
    base: 'uk',
    targetPatterns: ['на украинский', 'на українську', 'na ukraiński', 'to ukrainian', 'in ukrainian', 'по-украински', 'українською', 'po ukraińsku', 'język ukraiński', 'украинский язык', 'українська мова'],
    keywords: ['украинск', 'українськ', 'ukraińsk', 'ukrainian'],
    reply: 'Перемикаю на українську мову. Слухаю тебе!'
  },
  {
    code: 'de-DE',
    base: 'de',
    targetPatterns: ['на немецкий', 'na niemiecki', 'to german', 'in german', 'по-немецки', 'po niemiecku', 'auf deutsch', 'немецкий язык'],
    keywords: ['немецк', 'niemieck', 'german', 'deutsch'],
    reply: 'Ich wechsle auf Deutsch. Ich höre zu!'
  },
  {
    code: 'cs-CZ',
    base: 'cs',
    targetPatterns: ['на чешский', 'na czeski', 'to czech', 'in czech', 'по-чешски', 'po czesku', 'česky', 'чешский язык'],
    keywords: ['чешск', 'czesk', 'czech', 'česk'],
    reply: 'Přepínám na češtinu. Poslouchám tě!'
  },
  {
    code: 'sk-SK',
    base: 'sk',
    targetPatterns: ['на словацкий', 'na słowacki', 'to slovak', 'in slovak', 'по-словацки', 'po słowacku', 'словацкий язык'],
    keywords: ['словацк', 'słowack', 'slovak', 'slovenčin'],
    reply: 'Prepínam na slovenčinu. Počúvam ťa!'
  },
  {
    code: 'fr-FR',
    base: 'fr',
    targetPatterns: ['на французский', 'na francuski', 'to french', 'in french', 'по-французски', 'po francusku', 'французский язык'],
    keywords: ['французск', 'francusk', 'french', 'français'],
    reply: 'Je passe au français. Je vous écoute !'
  },
  {
    code: 'es-ES',
    base: 'es',
    targetPatterns: ['на испанский', 'na hiszpański', 'to spanish', 'in spanish', 'по-испански', 'po hiszpańsku', 'испанский язык'],
    keywords: ['испанск', 'hiszpańsk', 'spanish', 'español'],
    reply: 'Cambio a español. ¡Te escucho!'
  },
  {
    code: 'it-IT',
    base: 'it',
    targetPatterns: ['на итальянский', 'na włoski', 'to italian', 'in italian', 'по-итальянски', 'po włosku', 'итальянский язык'],
    keywords: ['итальянск', 'włosk', 'italian', 'italiano'],
    reply: 'Passo all’italiano. Ti ascolto!'
  },
  {
    code: 'tr-TR',
    base: 'tr',
    targetPatterns: ['на турецкий', 'na turecki', 'to turkish', 'in turkish', 'по-турецки', 'po turecku', 'турецкий язык'],
    keywords: ['турецк', 'tureck', 'turkish', 'türkçe'],
    reply: 'Türkçeye geçiyorum. Seni dinliyorum!'
  },
  {
    code: 'pt-BR',
    base: 'pt',
    targetPatterns: ['на португальский', 'na portugalski', 'to portuguese', 'in portuguese', 'по-португальски', 'po portugalsku', 'португальский язык'],
    keywords: ['португальск', 'portugalsk', 'portuguese'],
    reply: 'Mudando para português. Estou ouvindo!'
  },
  {
    code: 'hr-HR',
    base: 'hr',
    targetPatterns: ['на хорватский', 'na chorwacki', 'to croatian', 'in croatian', 'по-хорватски', 'po chorwacku', 'хорватский язык'],
    keywords: ['хорватск', 'chorwack', 'croatian', 'hrvatski'],
    reply: 'Prebacujem na hrvatski. Slušam te!'
  },
  {
    code: 'eo',
    base: 'eo',
    targetPatterns: ['на эсперанто', 'to esperanto', 'in esperanto', 'по-эсперанто'],
    keywords: ['эсперанто', 'esperanto'],
    reply: 'Mi ŝaltas al Esperanto. Mi aŭskultas vin!'
  }
];

function matchLangRule(clean) {
  // 1. Сначала ищем явную цель переключения (важно для фраз «с польского на русский»)
  for (const rule of VOICE_LANG_SWITCH_RULES) {
    if (startsWithAny(clean, rule.targetPatterns)) {
      return rule;
    }
  }

  // 2. Если есть глагол переключения или короткая фраза только с названием языка
  const hasSwitchVerb = startsWithAny(clean, [
    'переключи', 'переключись', 'переключите', 'переключить', 'переключай',
    'перемкни', 'смени язык', 'сменить язык', 'зміни мову', 'поменяй язык',
    'перейди', 'говори', 'включи', 'включить', 'включите', 'включай',
    'włącz', 'wlacz', 'влунчь', 'влунч', 'przełącz', 'przelacz',
    'zmień język', 'zmien jezyk', 'mów', 'switch', 'change language', 'speak'
  ]);
  const isShortLangOnly = clean.split(/\s+/).length <= 2;

  if (hasSwitchVerb || isShortLangOnly) {
    for (const rule of VOICE_LANG_SWITCH_RULES) {
      if (hasAny(clean, rule.keywords)) {
        return rule;
      }
    }
  }
  return null;
}

export function processLocalCommand(rawText, executeActions = true) {
  if (!rawText) return null;
  const clean = rawText.toLowerCase().trim();
  const currentLang = normalizeLangTag(getLanguage());

  // 1. Смена языка (работает для всех добавленных в настройках языков)
  const langRule = matchLangRule(clean);
  if (langRule) {
    const settings = loadSettings();
    const enabledLangs = Array.isArray(settings.enabledLangs) && settings.enabledLangs.length
      ? settings.enabledLangs.map(normalizeLangTag)
      : ['ru-RU', 'pl-PL'];
    const targetCode = enabledLangs.find((code) => code.split('-')[0].toLowerCase() === langRule.base);

    if (targetCode) {
      if (executeActions) {
        setLanguage(targetCode);
        saveSettings({ lang: targetCode });
      }
      return {
        handled: true,
        lang: targetCode,
        reply: langRule.reply
      };
    }

    const meta = getLangMeta(langRule.code);
    const curBase = currentLang.split('-')[0];
    const notAddedMsg = curBase === 'pl'
      ? `Język ${meta.name} nie jest jeszcze dodany. Dodaj go w sekcji Języki i głosy.`
      : curBase === 'uk'
        ? `Мова ${meta.name} ще не додана. Додайте її в розділі «Языки и голоса».`
        : curBase === 'en'
          ? `${meta.name} is not added yet. Add it in the Languages and Voices section.`
          : `Язык ${meta.name} ещё не добавлен. Добавьте его в разделе «Языки и голоса».`;
    return {
      handled: true,
      lang: currentLang,
      reply: notAddedMsg
    };
  }

  // Определяем язык фразы для ответа
  const hasPlLetters = /[ąćęłńóśźż]/.test(clean);
  const hasPolishTimerWords = /\b(?:minutnik|ustaw|wlacz|nastaw|uruchom|zrob)\b/.test(clean);
  const hasRuLetters = /[а-яё]/.test(clean);
  const isPl = currentLang === 'pl-PL' || hasPlLetters || hasPolishTimerWords ||
    (!hasRuLetters && /[a-z]/.test(clean));
  const replyLang = isPl ? 'pl-PL' : 'ru-RU';

  const alarmCancel = startsWithAny(clean, [
    'отмени будильник', 'отменить будильник', 'останови будильник',
    'остановить будильник', 'выключи будильник', 'выключить будильник',
    'отключи будильник', 'отключить будильник', 'сбрось будильник',
    'сбросить будильник', 'anuluj budzik', 'zatrzymaj budzik',
    'wyłącz budzik', 'wylacz budzik', 'odwołaj budzik', 'odwolaj budzik',
    'anuluj alarm', 'wyłącz alarm', 'wylacz alarm'
  ]);
  if (alarmCancel) {
    const hadAlarm = localAlarm !== null;
    const wasAwaitingTime = awaitingAlarmTime;
    if (executeActions) {
      awaitingAlarmTime = false;
      if (localAlarm !== null) clearTimeout(localAlarm);
      localAlarm = null;
    }
    return {
      handled: true,
      lang: replyLang,
      reply: isPl
        ? (hadAlarm ? 'Budzik wyłączony.' : wasAwaitingTime ? 'Ustawianie budzika anulowane.' : 'Nie ma aktywnego budzika.')
        : (hadAlarm ? 'Будильник отключён.' : wasAwaitingTime ? 'Установка будильника отменена.' : 'Активного будильника нет.')
    };
  }

  if (awaitingAlarmTime) {
    const alarmTime = parseAlarmTime(clean);
    if (alarmTime !== null) {
      awaitingAlarmTime = false;
      if (executeActions) {
        const { target, replaced } = startLocalAlarm(alarmTime, replyLang);
        const today = new Date().toDateString() === target.toDateString();
        const day = isPl ? (today ? 'dziś' : 'jutro') : (today ? 'сегодня' : 'завтра');
        const timeText = formatAlarmTime(alarmTime.hour, alarmTime.minute);
        return {
          handled: true,
          lang: replyLang,
          reply: isPl
            ? `${replaced ? 'Poprzedni budzik zastąpiony. ' : ''}Budzik ustawiony na ${day}, ${timeText}.`
            : `${replaced ? 'Предыдущий будильник заменён. ' : ''}Будильник установлен на ${day}, ${timeText}.`
        };
      }
      return {
        handled: true,
        lang: replyLang,
        reply: isPl ? 'Budzik ustawiony.' : 'Будильник установлен.'
      };
    }
    if (executeActions) awaitingAlarmTime = false;
  }

  if (startsWithAny(clean, [
    'будильник', 'поставь будильник', 'включи будильник', 'установи будильник',
    'заведи будильник', 'настрой будильник',
    'budzik', 'ustaw budzik', 'włącz budzik', 'wlacz budzik',
    'nastaw budzik', 'uruchom budzik', 'zrób budzik', 'zrob budzik'
  ])) {
    const alarmTime = parseAlarmTime(clean);
    if (alarmTime === null) {
      if (executeActions) awaitingAlarmTime = true;
      return {
        handled: true,
        lang: replyLang,
        reply: isPl
          ? 'Na którą godzinę ustawić budzik? Na przykład: „ustaw budzik na 7:30”.'
          : 'На какое время поставить будильник? Например: «поставь будильник на 7:30».'
      };
    }
    if (executeActions) {
      awaitingAlarmTime = false;
      const { target, replaced } = startLocalAlarm(alarmTime, replyLang);
      const today = new Date().toDateString() === target.toDateString();
      const day = isPl ? (today ? 'dziś' : 'jutro') : (today ? 'сегодня' : 'завтра');
      const timeText = formatAlarmTime(alarmTime.hour, alarmTime.minute);
      return {
        handled: true,
        lang: replyLang,
        reply: isPl
          ? `${replaced ? 'Poprzedni budzik zastąpiony. ' : ''}Budzik ustawiony na ${day}, ${timeText}.`
          : `${replaced ? 'Предыдущий будильник заменён. ' : ''}Будильник установлен на ${day}, ${timeText}.`
      };
    }
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Budzik ustawiony.' : 'Будильник установлен.'
    };
  }

  const timerCancel = startsWithAny(clean, [
    'отмени таймер', 'отменить таймер', 'останови таймер', 'остановить таймер',
    'выключи таймер', 'выключить таймер', 'отключи таймер', 'отключить таймер',
    'сбрось таймер', 'сбросить таймер', 'останови минутник', 'выключи минутник',
    'отключи минутник', 'сбрось минутник',
    'anuluj timer', 'anuluj minutnik', 'zatrzymaj timer', 'zatrzymaj minutnik',
    'wyłącz timer', 'wyłącz minutnik', 'wylacz timer', 'wylacz minutnik',
    'odwołaj timer', 'odwołaj minutnik', 'odwolaj timer', 'odwolaj minutnik'
  ]);
  if (timerCancel) {
    awaitingTimerDuration = false;
    const hadTimer = localTimer !== null;
    if (executeActions && localTimer !== null) {
      clearTimeout(localTimer);
      localTimer = null;
    }
    return {
      handled: true,
      lang: replyLang,
      reply: isPl
        ? (hadTimer ? 'Minutnik anulowany.' : 'Nie ma aktywnego minutnika.')
        : (hadTimer ? 'Таймер отменён.' : 'Активного таймера нет.')
    };
  }

  if (awaitingTimerDuration) {
    const durationMs = parseTimerDuration(clean);
    if (durationMs !== null) {
      awaitingTimerDuration = false;
      if (executeActions) startLocalTimer(durationMs, replyLang);
      return {
        handled: true,
        lang: replyLang,
        reply: isPl
          ? `Minutnik ustawiony na ${formatTimerDuration(durationMs)}.`
          : `Таймер поставлен на ${formatTimerDuration(durationMs)}.`
      };
    }
    if (executeActions) awaitingTimerDuration = false;
  }

  if (startsWithAny(clean, [
    'таймер', 'поставь таймер', 'включи таймер', 'сделай таймер', 'запусти таймер',
    'установи таймер', 'минутник', 'поставь минутник', 'включи минутник',
    'сделай минутник', 'запусти минутник', 'установи минутник',
    'timer', 'set timer', 'start timer', 'turn on timer',
    'ustaw timer', 'ustaw minutnik', 'włącz timer', 'włącz minutnik',
    'wlacz timer', 'wlacz minutnik', 'nastaw timer', 'nastaw minutnik',
    'uruchom timer', 'uruchom minutnik', 'zrób timer', 'zrób minutnik',
    'zrob timer', 'zrob minutnik'
  ])) {
    const durationMs = parseTimerDuration(clean);
    if (durationMs === null) {
      if (executeActions) awaitingTimerDuration = true;
      return {
        handled: true,
        lang: replyLang,
        reply: isPl
          ? 'Na jak długo ustawić minutnik? Powiedz na przykład: „timer na 5 minut”.'
          : 'На сколько поставить таймер? Например: «таймер на 5 минут».'
      };
    }
    if (executeActions) {
      awaitingTimerDuration = false;
      startLocalTimer(durationMs, replyLang);
    }
    return {
      handled: true,
      lang: replyLang,
      reply: isPl
        ? `Minutnik ustawiony na ${formatTimerDuration(durationMs)}.`
        : `Таймер поставлен на ${formatTimerDuration(durationMs)}.`
    };
  }
  
  if (startsWithAny(clean, [
    'пока', 'до свидания', 'разговор закончен', 'хватит', 'всё хватит',
    'все хватит', 'отстань', 'отбой', 'замолчи', 'спасибо всё', 'спасибо все',
    'do widzenia', 'na razie', 'koniec', 'wystarczy', 'przestań', 'pa pa'
  ])) {
    if (executeActions) closeVoiceDialog();
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Pa.' : 'Пока.'
    };
  }

  // 2. Полная остановка
  if (startsWithAny(clean, ['стоп', 'стой', 'замри', 'остановись', 'не двигайся', 'stop', 'stój', 'zatrzymaj', 'nie ruszaj'])) {
    if (executeActions) executeRobotCommand('stop');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Zatrzymuję się.' : 'Останавливаюсь.'
    };
  }

  // 3. Поворот влево / вправо
  if (startsWithAny(clean, ['влево', 'налево', 'в лево', 'w lewo', 'skręć w lewo'])) {
    if (executeActions) executeRobotCommand('turn_left');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Skręcam w lewo!' : 'Поворачиваю влево!'
    };
  }

  if (startsWithAny(clean, ['вправо', 'направо', 'в право', 'w prawo', 'skręć w prawo'])) {
    if (executeActions) executeRobotCommand('turn_right');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Skręcam w prawo!' : 'Поворачиваю вправо!'
    };
  }
  
    // 3.1. Прямое движение вперёд / назад
  if (startsWithAny(clean, ['вперёд', 'вперед', 'поехали', 'едь', 'do przodu', 'jedź'])) {
    if (executeActions) executeRobotCommand('forward');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Jadę do przodu!' : 'Еду вперёд!'
    };
  }

  if (startsWithAny(clean, ['назад', 'сдай назад', 'do tyłu', 'cofnij się'])) {
    if (executeActions) executeRobotCommand('backward');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Cofam się!' : 'Еду назад!'
    };
  }


  // 4. Режим: только смотреть (поворачиваться на месте, без езды вперёд-назад)
  if (startsWithAny(clean, ['только смотри', 'не езди', 'на месте', 'без езды', 'tylko patrz', 'nie jedź', 'w miejscu'])) {
    if (executeActions) executeRobotCommand('look_only');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Dobrze, tylko patrzę na ciebie z miejsca.' : 'Хорошо, только слежу за тобой на месте.'
    };
  }
// ==================== КОНЕЦ ЧАСТИ 1 ИЗ 2 ====================
// ==================== ФАЙЛ commands.js (ЧАСТЬ 2 ИЗ 2) ====================

  // 5. Режим: следовать и ездить за человеком
  if (startsWithAny(clean, ['следи за мной', 'езди за мной', 'иди за мной', 'следуй за мной', 'за мной', 'śledź mnie', 'jedź za mną', 'chodź za mną'])) {
    if (executeActions) executeRobotCommand('follow_move');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Jadę i śledzę cię!' : 'Слежу за тобой и еду следом!'
    };
  }

  // 6. Дистанция: ближе / ещё чуть ближе
  if (startsWithAny(clean, ['ближе', 'поближе', 'подойди', 'подойдите', 'подъедь', 'подъедь ко мне', 'подойди ко мне', 'подойди сюда', 'ко мне', 'сюда', 'чуть ближе', 'немного ближе', 'немножко ближе', 'bliżej', 'podejdź', 'chodź tu', 'trochę bliżej', 'lekko bliżej'])) {
    const isLittle = hasAny(clean, ['чуть', 'немного', 'немножко', 'trochę', 'lekko']);
    if (executeActions) executeRobotCommand(isLittle ? 'closer_small' : 'closer');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl
        ? (isLittle ? 'Podjeżdżam trochę bliżej.' : 'Podjeżdżam bliżej!')
        : (isLittle ? 'Подъезжаю ещё чуть ближе.' : 'Подъезжаю поближе!')
    };
  }

  // 7. Дистанция: дальше / ещё чуть дальше
  if (startsWithAny(clean, ['дальше', 'подальше', 'отойди', 'отъедь', 'чуть дальше', 'немного дальше', 'немножко дальше', 'dalej', 'odejdź', 'trochę dalej', 'lekko dalej'])) {
    const isLittle = hasAny(clean, ['чуть', 'немного', 'немножко', 'trochę', 'lekko']);
    if (executeActions) executeRobotCommand(isLittle ? 'further_small' : 'further');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl
        ? (isLittle ? 'Cofam się trochę dalej.' : 'Odjeżdżam dalej!')
        : (isLittle ? 'Отъезжаю ещё чуть дальше.' : 'Отъезжаю подальше!')
    };
  }

  // 8. Поиск человека (круговой обзор)
  if (startsWithAny(clean, ['ищи', 'искать', 'поищи', 'найди меня', 'где я', 'szukaj', 'znajdź mnie', 'gdzie jestem'])) {
    if (executeActions) executeRobotCommand('search');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Szukam cię!' : 'Ищу тебя!'
    };
  }

  // 9. Разворот / танец
  if (startsWithAny(clean, ['кружись', 'покружись', 'развернись', 'повернись', 'станцуй', 'obróć', 'zawróć', 'zatańcz'])) {
    if (executeActions) executeRobotCommand('spin');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Obracam się!' : 'Кружусь на месте!'
    };
  }

  // 10. Быстрые локальные данные: погода, время, дата, курс валют
  const localEnv = startsWithAny(clean, LOCAL_ENVIRONMENT_PREFIXES)
    ? getLiveWeatherAndCurrency(clean, rawText)
    : null;
  if (localEnv) {
    return {
      handled: true,
      lang: localEnv.lang,
      reply: localEnv.text
    };
  }

  return null;
}
// ==================== КОНЕЦ ФАЙЛА commands.js ====================
