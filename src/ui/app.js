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
  refreshLiveEnvironment,
  normalizeLangTag,
  getLangMeta,
  getVoicesForLang,
  refreshSynthVoices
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
    },
    onVoicesChanged: () => renderVoiceSelect()
  });

  window.addEventListener('robot-lang-changed', () => {
    renderLangChips();
    renderVoiceSelect();
  });
});

function getEnabledLangs() {
  const settings = loadSettings();
  const list = Array.isArray(settings.enabledLangs) && settings.enabledLangs.length
    ? settings.enabledLangs.map(normalizeLangTag)
    : ['ru-RU', 'pl-PL'];
  const unique = [...new Set(list)];
  return unique.length ? unique : ['ru-RU', 'pl-PL'];
}

function renderLangChips() {
  const wrap = document.getElementById('ttsLangChips');
  if (!wrap) return;
  const langs = getEnabledLangs();
  const active = normalizeLangTag(getLanguage());
  wrap.innerHTML = '';

  langs.forEach((code) => {
    const meta = getLangMeta(code);
    const chip = document.createElement('span');
    chip.className = code === active ? 'lang-chip active' : 'lang-chip';

    const label = document.createElement('span');
    label.className = 'lang-chip-select';
    label.textContent = `${meta.badge} (${code})`;
    label.title = `Переключить на ${meta.name}`;
    label.addEventListener('click', () => switchLanguageManual(code));
    chip.appendChild(label);

    if (langs.length > 1) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'lang-chip-del';
      del.textContent = '×';
      del.title = `Удалить ${code}`;
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextLangs = getEnabledLangs().filter((l) => l !== code);
        if (!nextLangs.length) return;
        const settings = loadSettings();
        const nextVoices = { ...(settings.ttsVoices || {}) };
        delete nextVoices[code];
        saveSettings({ enabledLangs: nextLangs, ttsVoices: nextVoices });
        if (normalizeLangTag(getLanguage()) === code) {
          switchLanguageManual(nextLangs[0]);
        } else {
          renderLangChips();
          renderVoiceSelect();
        }
        addSysMessage(`🌐 Язык ${meta.badge} (${code}) удалён из списка.`);
      });
      chip.appendChild(del);
    }
    wrap.appendChild(chip);
  });
}

function renderVoiceSelect() {
  const sel = document.getElementById('ttsVoiceSelect');
  if (!sel) return;
  const active = normalizeLangTag(getLanguage());
  const settings = loadSettings();
  const saved = (settings.ttsVoices && settings.ttsVoices[active]) || '';
  const voices = getVoicesForLang(active);

  sel.innerHTML = '';
  const autoOpt = document.createElement('option');
  autoOpt.value = '';
  autoOpt.textContent = voices.length
    ? `Авто (лучший локальный для ${active})`
    : `Системный голос по умолчанию (для ${active} не найден)`;
  sel.appendChild(autoOpt);

  voices.forEach((v) => {
    const opt = document.createElement('option');
    opt.value = v.voiceURI || v.name;
    const kind = v.localService ? 'локальный' : 'сеть';
    opt.textContent = `${v.name} [${normalizeLangTag(v.lang)}, ${kind}]`;
    sel.appendChild(opt);
  });

  if (saved && [...sel.options].some((o) => o.value === saved)) {
    sel.value = saved;
  } else {
    sel.value = '';
  }
}

function switchLanguageManual(targetLang) {
  const langs = getEnabledLangs();
  let nextLang;
  if (targetLang) {
    nextLang = normalizeLangTag(targetLang);
  } else {
    const cur = normalizeLangTag(getLanguage());
    const idx = langs.indexOf(cur);
    nextLang = langs[(idx + 1) % langs.length];
  }
  setLanguage(nextLang);
  saveSettings({ lang: nextLang });
  renderLangChips();
  renderVoiceSelect();
  startLocalWakeListener(false);
  const meta = getLangMeta(nextLang);
  addSysMessage(`${meta.badge} Язык переключён на ${meta.name} (${nextLang}).`);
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
  renderLangChips();
  renderVoiceSelect();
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
      const activeLang = normalizeLangTag(getLanguage());
      const samples = {
        ru: 'Проверка русского голоса. Система работает отлично!',
        pl: 'Test polskiego głosu. System działa dobrze!',
        en: 'English voice test. System is ready!',
        uk: 'Перевірка українського голосу. Система працює добре!',
        de: 'Test der deutschen Stimme. Das System ist bereit!',
        cs: 'Test českého hlasu. Systém je připraven!',
        sk: 'Test slovenského hlasu. Systém je pripravený!',
        fr: 'Test de la voix française. Le système est prêt !',
        es: 'Prueba de voz en español. ¡El sistema está listo!',
        it: 'Test della voce italiana. Il sistema è pronto!'
      };
      const base = activeLang.split('-')[0];
      const testText = samples[base] || `Voice test for ${activeLang}.`;
      speak(testText, {
        lang: activeLang,
        onDone: () => startLocalWakeListener(false)
      });
    });
  }

  const ttsVoiceSelect = document.getElementById('ttsVoiceSelect');
  if (ttsVoiceSelect) {
    ttsVoiceSelect.addEventListener('change', () => {
      const active = normalizeLangTag(getLanguage());
      const settings = loadSettings();
      const nextVoices = { ...(settings.ttsVoices || {}) };
      if (ttsVoiceSelect.value) {
        nextVoices[active] = ttsVoiceSelect.value;
      } else {
        delete nextVoices[active];
      }
      saveSettings({ ttsVoices: nextVoices });
      addSysMessage(
        ttsVoiceSelect.value
          ? `🔊 Для ${active} выбран голос: ${ttsVoiceSelect.options[ttsVoiceSelect.selectedIndex].textContent}`
          : `🔊 Для ${active} включён автовыбор локального голоса.`
      );
    });
  }

  const btnRefreshVoices = document.getElementById('btnRefreshVoices');
  if (btnRefreshVoices) {
    btnRefreshVoices.addEventListener('click', () => {
      const all = refreshSynthVoices();
      renderVoiceSelect();
      const active = normalizeLangTag(getLanguage());
      const matched = getVoicesForLang(active);
      addSysMessage(`↻ Найдено голосов в системе: ${all.length} (для ${active}: ${matched.length}).`);
    });
  }

  const btnAddLang = document.getElementById('btnAddLang');
  const ttsAddLangSelect = document.getElementById('ttsAddLangSelect');
  const ttsCustomLangInput = document.getElementById('ttsCustomLangInput');
  if (btnAddLang) {
    btnAddLang.addEventListener('click', () => {
      const customRaw = ttsCustomLangInput ? ttsCustomLangInput.value.trim() : '';
      const rawCode = customRaw || (ttsAddLangSelect ? ttsAddLangSelect.value : '');
      if (!/^[a-z]{2,3}([-_][a-z0-9]{2,4})?$/i.test(rawCode)) {
        addSysMessage('⚠️ Укажите корректный код языка (например: en-US, uk-UA, de-DE).');
        return;
      }
      const code = normalizeLangTag(rawCode);
      const langs = getEnabledLangs();
      if (!langs.includes(code)) {
        langs.push(code);
        saveSettings({ enabledLangs: langs });
      }
      if (ttsCustomLangInput) ttsCustomLangInput.value = '';
      switchLanguageManual(code);
      const matched = getVoicesForLang(code);
      if (!matched.length) {
        addSysMessage(`ℹ️ Для ${code} голос ещё не найден в системе — скачайте его в RHVoice и нажмите «↻ Голоса».`);
      }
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

    if (cleanReply) {
      renderMessage('bot', cleanReply, true);
      await speak(cleanReply, { lang });
    } else {
      setAiState(lang === 'pl-PL' ? 'Oczekiwanie...' : 'Ожидание...', '#aaa');
    }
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
