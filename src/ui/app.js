// ==================== ФАЙЛ app.js (ЧАСТЬ 1 ИЗ 7) ====================
// Импорты модулей, инициализация и переключение языка



import {
  loadSettings,
  saveSettings,
  loadCounters,
  updateCountersUI,
  loadChatHistory,
  appendChatHistory,
  clearChatHistory
} from './storage.js';

import {
  speak,
  stopSpeaking,
  initMicrophone,
  triggerManualListen,
  detectLanguage,
  setLanguage,
  getLanguage,
  setVoiceCallbacks,
  setWhisperGainValue,
  restartAudioPipeline,
  startLocalWakeListener,
  continueOrCloseDialog,
  refreshLiveEnvironment
} from './voice.js';

import {
  connectUsb,
  connectBle,
  executeRobotCommand,
  initCameraAndVision,
  initRobotFaceUI,
  setChatFullscreenState,
  setRobotSpeakingState,
  setRobotListeningState,
  keepScreenAwake
} from './vision.js';

import { processLocalCommand } from './commands.js';
import { searchTavily, askGemini } from './api.js';

let isBusy = false;

document.addEventListener('DOMContentLoaded', () => {
  restoreSavedState();
  bindUIEvents();
  initRobotFaceUI();
  refreshLiveEnvironment();

  setVoiceCallbacks({
    onCommand: (text, continueDialog) => handleUserQuery(text, continueDialog),
    onSpeakState: (speaking) => setRobotSpeakingState(speaking),
    onListenState: (listening) => setRobotListeningState(listening),
    onChatMsg: (type, text) => {
      if (type === 'sys') addSysMessage(text);
      else renderMessage(type, text, true);
    }
  });
});

function switchLanguageManual(targetLang) {
  const nextLang = targetLang || (getLanguage() === 'pl-PL' ? 'ru-RU' : 'pl-PL');
  setLanguage(nextLang);
  saveSettings({ lang: nextLang });
  startLocalWakeListener(false);
  addSysMessage(
    nextLang === 'pl-PL'
      ? '🇵🇱 Язык распознавания переключён на польский (PL).'
      : '🇷🇺 Язык распознавания переключён на русский (RU).'
  );
}
// ==================== КОНЕЦ ЧАСТИ 1 ИЗ 7 ====================

// ==================== ФАЙЛ app.js (ЧАСТЬ 2 ИЗ 7) ====================
// Восстановление настроек, счётчиков и истории диалога

function restoreSavedState() {
  const settings = loadSettings();

  const robotNameInput = document.getElementById('robotNameInput');
  if (robotNameInput) {
    robotNameInput.value = settings.robotName || 'Робот';
  }

  const blePinInput = document.getElementById('blePinInput');
  if (blePinInput) {
    blePinInput.value = settings.blePin || '1234';
  }


  const apiKeyInput = document.getElementById('apiKeyInput');
  const tavilyKeyInput = document.getElementById('tavilyKeyInput');
  const whisperGain = document.getElementById('whisperGain');
  const whisperGainVal = document.getElementById('whisperGainVal');
  const noiseThresh = document.getElementById('noiseThresh');
  const noiseThreshVal = document.getElementById('noiseThreshVal');
  const chkGeminiTts = document.getElementById('chkGeminiTts');
  const btnWhisperToggle = document.getElementById('btnWhisperToggle');

  if (apiKeyInput && settings.geminiKey) apiKeyInput.value = settings.geminiKey;
  if (tavilyKeyInput && settings.tavilyKey) tavilyKeyInput.value = settings.tavilyKey;

  if (whisperGain) {
    whisperGain.value = settings.whisperGain;
    if (whisperGainVal) whisperGainVal.textContent = `${settings.whisperGain}x`;
  }

  if (noiseThresh) {
    noiseThresh.value = settings.noiseThresh;
    if (noiseThreshVal) noiseThreshVal.textContent = String(settings.noiseThresh);
  }

  if (chkGeminiTts) {
    chkGeminiTts.checked = Boolean(settings.geminiTts);
    const chkAiEnabled = document.getElementById('chkAiEnabled');
  const chkSearchEnabled = document.getElementById('chkSearchEnabled');

  const isAiOn = settings.aiEnabled !== false;
  if (chkAiEnabled) chkAiEnabled.checked = isAiOn;
  if (chkSearchEnabled) {
    chkSearchEnabled.checked = isAiOn && settings.searchEnabled !== false;
    chkSearchEnabled.disabled = !isAiOn;
  }

  }

  if (btnWhisperToggle) {
    updateWhisperToggleUI(btnWhisperToggle, Boolean(settings.whisperMode));
  }

  setLanguage(settings.lang || 'ru-RU');
  updateCountersUI(loadCounters());

  const history = loadChatHistory();
  if (history.length > 0) {
    const logEl = document.getElementById('aiChatLog');
    if (logEl) {
      logEl.innerHTML = '';
      history.forEach((item) => {
        renderMessage(item.role === 'user' ? 'user' : 'bot', item.text, false);
      });
    }
  }
}

// ==================== КОНЕЦ ЧАСТИ 2 ИЗ 7 ====================
// ==================== ФАЙЛ app.js (ЧАСТЬ 3 ИЗ 7) ====================
// Привязка кнопок интерфейса и запуск камеры/микрофона

function bindUIEvents() {
	const btnSaveName = document.getElementById('btnSaveName');
const robotNameInput = document.getElementById('robotNameInput');
if (btnSaveName && robotNameInput) {
  btnSaveName.addEventListener('click', () => {
    const val = robotNameInput.value.trim() || 'Робот';
    robotNameInput.value = val;
    saveSettings({ robotName: val });
    startLocalWakeListener(false);
    addSysMessage(`🤖 Новое имя робота: «${val}».`);
  });
}

  const hudLangBadge = document.getElementById('hudLangBadge');
  if (hudLangBadge) {
    hudLangBadge.addEventListener('click', () => switchLanguageManual());
  }

  const faceHudLang = document.getElementById('faceHudLang');
  if (faceHudLang) {
    faceHudLang.addEventListener('click', () => switchLanguageManual());
  }

  const btnConnect = document.getElementById('btnConnect');
  if (btnConnect) {
    btnConnect.addEventListener('click', async () => {
      clearError();
      try {
        await connectUsb((msg) => speak(msg, { forceLocal: true }));
      } catch (err) {
        showError(`USB: ${err.message}`);
      }
    });
  }
  
    const btnSaveBlePin = document.getElementById('btnSaveBlePin');
  const blePinInput = document.getElementById('blePinInput');
  if (btnSaveBlePin && blePinInput) {
    btnSaveBlePin.addEventListener('click', () => {
      const val = blePinInput.value.trim() || '1234';
      blePinInput.value = val;
      saveSettings({ blePin: val });
      addSysMessage('🔐 PIN-пароль для Bluetooth сохранён.');
    });
  }

  const btnConnectBle = document.getElementById('btnConnectBle');
  if (btnConnectBle) {
    btnConnectBle.addEventListener('click', async () => {
      clearError();
      try {
        const pin = loadSettings().blePin || '1234';
        await connectBle(pin, (msg) => speak(msg, { forceLocal: true }));
      } catch (err) {
        showError(`BLE: ${err.message}`);
      }
    });
  }


  const btnStart = document.getElementById('btnStart');
  if (btnStart) {
    btnStart.addEventListener('click', async () => {
      clearError();
      btnStart.disabled = true;
      btnStart.textContent = 'Запуск...';

      try {
        await keepScreenAwake();
        await initCameraAndVision();
        await initMicrophone();

        btnStart.textContent = '✅ Работает';
        btnStart.style.background = '#28a745';
      } catch (err) {
        btnStart.disabled = false;
        btnStart.textContent = '2. Старт (Камера + Звук)';
        showError(`Ошибка запуска: ${err.message}`);
      }
    });
  }

  const btnSaveKey = document.getElementById('btnSaveKey');
  const apiKeyInput = document.getElementById('apiKeyInput');
  if (btnSaveKey && apiKeyInput) {
    btnSaveKey.addEventListener('click', () => {
      const val = apiKeyInput.value.trim();
      saveSettings({ geminiKey: val });
      addSysMessage(val ? 'API ключ Gemini сохранён.' : 'Ключ очищен.');
    });
  }

  const btnSaveTavily = document.getElementById('btnSaveTavily');
    const chkAiEnabled = document.getElementById('chkAiEnabled');
  const chkSearchEnabled = document.getElementById('chkSearchEnabled');

  if (chkAiEnabled) {
    chkAiEnabled.addEventListener('change', () => {
      const isAiOn = chkAiEnabled.checked;
      if (!isAiOn) {
        if (chkSearchEnabled) {
          chkSearchEnabled.checked = false;
          chkSearchEnabled.disabled = true;
        }
        saveSettings({ aiEnabled: false, searchEnabled: false });
        addSysMessage('🧠 ИИ и 🌐 поиск отключены (только локальный режим).');
      } else {
        if (chkSearchEnabled) {
          chkSearchEnabled.disabled = false;
        }
        saveSettings({ aiEnabled: true });
        addSysMessage('🧠 ИИ (Gemini) включён.');
      }
    });
  }

  if (chkSearchEnabled) {
    chkSearchEnabled.addEventListener('change', () => {
      if (chkAiEnabled && !chkAiEnabled.checked) {
        chkSearchEnabled.checked = false;
        return;
      }
      saveSettings({ searchEnabled: chkSearchEnabled.checked });
      addSysMessage(
        chkSearchEnabled.checked
          ? '🌐 Поиск в интернете включён.'
          : '🌐 Поиск в интернете отключён.'
      );
    });
  }

  const tavilyKeyInput = document.getElementById('tavilyKeyInput');
  if (btnSaveTavily && tavilyKeyInput) {
    btnSaveTavily.addEventListener('click', () => {
      const val = tavilyKeyInput.value.trim();
      saveSettings({ tavilyKey: val });
      addSysMessage(val ? 'Ключ поиска Tavily сохранён.' : 'Ключ поиска очищен.');
    });
  }
// ==================== КОНЕЦ ЧАСТИ 3 ИЗ 7 ====================
// ==================== ФАЙЛ app.js (ЧАСТЬ 4 ИЗ 7) ====================
// Ползунки усиления, кнопки управления диалогом и отправка текста

  const whisperGain = document.getElementById('whisperGain');
  const whisperGainVal = document.getElementById('whisperGainVal');
  if (whisperGain) {
    whisperGain.addEventListener('input', () => {
      const val = Number(whisperGain.value);
      if (whisperGainVal) whisperGainVal.textContent = `${val}x`;
      saveSettings({ whisperGain: val });
      setWhisperGainValue(val);
    });
  }

  const noiseThresh = document.getElementById('noiseThresh');
  const noiseThreshVal = document.getElementById('noiseThreshVal');
  if (noiseThresh) {
    noiseThresh.addEventListener('input', () => {
      const val = Number(noiseThresh.value);
      if (noiseThreshVal) noiseThreshVal.textContent = String(val);
      saveSettings({ noiseThresh: val });
    });
  }

  const chkGeminiTts = document.getElementById('chkGeminiTts');
    

  if (chkGeminiTts) {
    chkGeminiTts.addEventListener('change', () => {
      saveSettings({ geminiTts: chkGeminiTts.checked });
    });
  }

  const btnTalk = document.getElementById('btnTalk');
  if (btnTalk) {
    btnTalk.addEventListener('click', () => {
      triggerManualListen();
    });
  }

  const btnWhisperToggle = document.getElementById('btnWhisperToggle');
  if (btnWhisperToggle) {
    btnWhisperToggle.addEventListener('click', async () => {
      const current = loadSettings();
      const nextState = !current.whisperMode;
      saveSettings({ whisperMode: nextState });
      updateWhisperToggleUI(btnWhisperToggle, nextState);
      addSysMessage(
        nextState
          ? 'Фоновый автозахват шёпота ВКЛЮЧЕН.'
          : 'Фоновый автозахват шёпота ВЫКЛЮЧЕН (режим Эко — стабильно на Android).'
      );
      await restartAudioPipeline(false);
    });
  }

  const btnTestSound = document.getElementById('btnTestSound');
  if (btnTestSound) {
    btnTestSound.addEventListener('click', () => {
      speak('Проверка естественного русского голоса. A teraz test polskiego głosu!', {
        onDone: () => startLocalWakeListener(false)
      });
    });
  }

  const btnClearChat = document.getElementById('btnClearChat');
  if (btnClearChat) {
    btnClearChat.addEventListener('click', () => {
      clearChatHistory();
      const logEl = document.getElementById('aiChatLog');
      if (logEl) {
        logEl.innerHTML = '<div class="msg-sys">История очищена.</div>';
      }
    });
  }

  const btnExpandChat = document.getElementById('btnExpandChat');
  const aiBox = document.querySelector('.ai-box');
  if (btnExpandChat && aiBox) {
    btnExpandChat.addEventListener('click', () => {
      const isFs = aiBox.classList.toggle('fullscreen');
      setChatFullscreenState(isFs);
      btnExpandChat.textContent = isFs ? '✕' : '⛶';
    });
  }

  const btnSendText = document.getElementById('btnSendText');
  const textMsgInput = document.getElementById('textMsgInput');
  if (btnSendText && textMsgInput) {
    const sendText = () => {
      const text = textMsgInput.value.trim();
      if (!text) return;
      textMsgInput.value = '';
      handleUserQuery(text, false);
    };

    btnSendText.addEventListener('click', sendText);
    textMsgInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendText();
    });
  }
}

function updateWhisperToggleUI(btn, active) {
  btn.textContent = active ? '🤫 Фон. шёпот: ВКЛ' : '🤫 Фон. шёпот: ВЫКЛ';
  btn.className = active ? 'btn-small btn-amber' : 'btn-small btn-gray';
}
// ==================== КОНЕЦ ЧАСТИ 4 ИЗ 7 ====================
// ==================== ФАЙЛ app.js (ЧАСТЬ 5 ИЗ 7) ====================
async function handleUserQuery(userText, continueVoiceDialog = false) {
  if (!userText || isBusy) return;
  isBusy = true;
  clearError();
  stopSpeaking();

  const localResult = processLocalCommand(userText);
  if (localResult && localResult.handled) {
    renderMessage('user', userText, true);
    renderMessage('bot', localResult.reply, true);
    await speak(localResult.reply, { lang: localResult.lang, forceLocal: true });
    isBusy = false;
    continueOrCloseDialog(continueVoiceDialog, userText);
    return;
  }

  const lang = detectLanguage(userText);
  setLanguage(lang);
  renderMessage('user', userText, true);

    const settings = loadSettings();
  const isAiActive = Boolean(settings.aiEnabled !== false && settings.geminiKey);

  if (!isAiActive) {
    const warn = lang === 'pl-PL'
      ? (settings.aiEnabled === false
          ? 'Sztuczna inteligencja jest wyłączona. Działam w trybie lokalnym.'
          : 'Brak klucza Gemini API. Działam w trybie lokalnym — słucham poleceń!')
      : (settings.aiEnabled === false
          ? 'ИИ отключён галочкой. Работаю только в локальном режиме.'
          : 'Ключ Gemini не вставлен, работаю в локальном режиме. Слушаю команды!');
    renderMessage('bot', warn, false);
    await speak(warn, { lang, forceLocal: true });
    isBusy = false;
    continueOrCloseDialog(continueVoiceDialog, userText);
    return;
  }

  const lowQ = userText.toLowerCase();
  setAiState(lang === 'pl-PL' ? '🧠 Myślę...' : '🧠 Думаю...', '#ff0');

  try {
    let searchContext = '';
    const isSearchAllowed = settings.searchEnabled !== false;
    const needsSearch = isSearchAllowed && /интернет|поищи|найди|цена|цены|сколько стоит|allegro|ceneo|olx|новост|szukaj|znajdź|cena|ile kosztuje/i.test(lowQ);

    if (needsSearch && settings.tavilyKey) {
      setAiState('🌐 Ищу в интернете...', '#0ff');
      searchContext = await searchTavily(userText, settings.tavilyKey);
    }

    const rawReply = await askGemini(userText, searchContext, settings.geminiKey, lang, needsSearch);


    

    let cleanReply = rawReply;
    const cmdMatch = rawReply.match(/\[CMD:(STOP|SPIN|COME|FOLLOW|TURN_LEFT|TURN_RIGHT|LOOK_ONLY)\]/i);
    if (cmdMatch) {
      executeRobotCommand(cmdMatch[1].toLowerCase());
      cleanReply = rawReply.replace(/\[CMD:(STOP|SPIN|COME|FOLLOW|TURN_LEFT|TURN_RIGHT|LOOK_ONLY)\]/gi, '').trim();
    }

    renderMessage('bot', cleanReply, true);
    await speak(cleanReply, { lang });
    isBusy = false;
    continueOrCloseDialog(continueVoiceDialog, userText);
  } catch (err) {
    isBusy = false;
    const isQuota = /429|quota|limit|exceeded|resource_exhausted/i.test(err.message);
    showError(isQuota ? 'Все модели достигли дневного лимита API.' : err.message);
    setAiState(isQuota ? '⛔ Лимит ИИ исчерпан' : 'Ошибка ИИ', '#f55');
    startLocalWakeListener(false);
  }
}


function renderMessage(sender, text, saveToHistory = true) {
  const logEl = document.getElementById('aiChatLog');
  if (!logEl) return;
  const rName = loadSettings().robotName || 'Робот';
  const div = document.createElement('div');
  div.className = sender === 'user' ? 'msg-user' : 'msg-bot';
  div.textContent = `${sender === 'user' ? 'Вы: ' : `${rName}: `}${text}`;

  logEl.appendChild(div);
  logEl.scrollTop = logEl.scrollHeight;

  if (saveToHistory) {
    appendChatHistory(sender === 'user' ? 'user' : 'model', text);
  }
}

function addSysMessage(text) {
  const logEl = document.getElementById('aiChatLog');
  if (!logEl) return;
  const div = document.createElement('div');
  div.className = 'msg-sys';
  div.textContent = text;
  logEl.appendChild(div);
  logEl.scrollTop = logEl.scrollHeight;
}

function setAiState(text, color = '#aaa') {
  const el = document.getElementById('aiState');
  if (el) {
    el.textContent = text;
    el.style.color = color;
  }
  const hud = document.getElementById('hudStateBadge');
  if (hud) hud.textContent = text;
}

function showError(msg) {
  const el = document.getElementById('errLog');
  if (el) el.textContent = msg;
}

function clearError() {
  const el = document.getElementById('errLog');
  if (el) el.textContent = '';
}
// ==================== КОНЕЦ ФАЙЛА app.js ====================
