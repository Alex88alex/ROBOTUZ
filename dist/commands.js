// ==================== ФАЙЛ commands.js (ЧАСТЬ 1 ИЗ 2) ====================
// commands.js — Единый центр локальных голосовых команд (RU / PL)

import { executeRobotCommand } from './vision.js';
import { getLiveWeatherAndCurrency, setLanguage, getLanguage,   
   closeVoiceDialog
      } from './voice.js';
import { saveSettings } from './storage.js';

function hasAny(text, keywords) {
  return keywords.some((kw) => text.includes(kw));
}

export function processLocalCommand(rawText, executeActions = true) {
  if (!rawText) return null;
  const clean = rawText.toLowerCase().trim();
  const currentLang = getLanguage();

  // 1. Смена языка распознавания
  if (hasAny(clean, ['польск', 'по-польски', 'на польский', 'po polsku', 'na polski'])) {
    if (executeActions) {
      setLanguage('pl-PL');
      saveSettings({ lang: 'pl-PL' });
    }
    return {
      handled: true,
      lang: 'pl-PL',
      reply: 'Przełączam na język polski. Słucham cię!'
    };
  }

  if (hasAny(clean, ['rosyjsk', 'po rosyjsku', 'na rosyjski', 'по-русски', 'на русский', 'русский язык'])) {
    if (executeActions) {
      setLanguage('ru-RU');
      saveSettings({ lang: 'ru-RU' });
    }
    return {
      handled: true,
      lang: 'ru-RU',
      reply: 'Переключаю на русский язык. Слушаю тебя!'
    };
  }

  // Определяем язык фразы для ответа
  const hasPlLetters = /[ąćęłńóśźż]/.test(clean);
  const hasRuLetters = /[а-яё]/.test(clean);
  const isPl = currentLang === 'pl-PL' || hasPlLetters || (!hasRuLetters && /[a-z]/.test(clean));
  const replyLang = isPl ? 'pl-PL' : 'ru-RU';
  
  if (hasAny(clean, [
    'пока', 'до свидания', 'разговор закончен', 'хватит', 'всё хватит',
    'все хватит', 'отстань', 'отбой', 'замолчи', 'спасибо всё', 'спасибо все',
    'do widzenia', 'na razie', 'koniec', 'wystarczy', 'przestań', 'pa pa'
  ])) {
    if (executeActions) closeVoiceDialog();
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Do usłyszenia! Jeśli będziesz mnie potrzebować, zawołaj.' : 'До связи! Если понадоблюсь — просто позови.'
    };
  }

  // 2. Полная остановка
  if (hasAny(clean, ['стоп', 'стой', 'замри', 'остановись', 'не двигайся', 'stop', 'stój', 'zatrzymaj', 'nie ruszaj'])) {
    if (executeActions) executeRobotCommand('stop');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Zatrzymuję się.' : 'Останавливаюсь.'
    };
  }

  // 3. Поворот влево / вправо
  if (hasAny(clean, ['влево', 'налево', 'в лево', 'w lewo', 'skręć w lewo'])) {
    if (executeActions) executeRobotCommand('turn_left');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Skręcam w lewo!' : 'Поворачиваю влево!'
    };
  }

  if (hasAny(clean, ['вправо', 'направо', 'в право', 'w prawo', 'skręć w prawo'])) {
    if (executeActions) executeRobotCommand('turn_right');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Skręcam w prawo!' : 'Поворачиваю вправо!'
    };
  }
  
    // 3.1. Прямое движение вперёд / назад
  if (hasAny(clean, ['вперёд', 'вперед', 'поехали', 'едь', 'do przodu', 'jedź'])) {
    if (executeActions) executeRobotCommand('forward');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Jadę do przodu!' : 'Еду вперёд!'
    };
  }

  if (hasAny(clean, ['назад', 'сдай назад', 'do tyłu', 'cofnij się'])) {
    if (executeActions) executeRobotCommand('backward');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Cofam się!' : 'Еду назад!'
    };
  }


  // 4. Режим: только смотреть (поворачиваться на месте, без езды вперёд-назад)
  if (hasAny(clean, ['только смотри', 'не езди', 'на месте', 'без езды', 'tylko patrz', 'nie jedź', 'w miejscu'])) {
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
  if (hasAny(clean, ['следи за мной', 'езди за мной', 'иди за мной', 'следуй за мной', 'за мной', 'śledź mnie', 'jedź za mną', 'chodź za mną'])) {
    if (executeActions) executeRobotCommand('follow_move');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Jadę i śledzę cię!' : 'Слежу за тобой и еду следом!'
    };
  }

  // 6. Дистанция: ближе / ещё чуть ближе
  if (hasAny(clean, ['ближе', 'поближе', 'подъедь', 'ко мне', 'сюда', 'bliżej', 'podejdź', 'chodź tu'])) {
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
  if (hasAny(clean, ['дальше', 'подальше', 'отойди', 'отъедь', 'dalej', 'odejdź'])) {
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
  if (hasAny(clean, ['ищи', 'искать', 'поищи', 'найди меня', 'где я', 'szukaj', 'znajdź mnie', 'gdzie jestem'])) {
    if (executeActions) executeRobotCommand('search');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Szukam cię!' : 'Ищу тебя!'
    };
  }

  // 9. Разворот / танец
  if (hasAny(clean, ['кружись', 'покружись', 'развернись', 'повернись', 'станцуй', 'obróć', 'zawróć', 'zatańcz'])) {
    if (executeActions) executeRobotCommand('spin');
    return {
      handled: true,
      lang: replyLang,
      reply: isPl ? 'Obracam się!' : 'Кружусь на месте!'
    };
  }

  // 10. Быстрые локальные данные: погода, время, дата, курс валют
  const localEnv = getLiveWeatherAndCurrency(clean, rawText);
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
