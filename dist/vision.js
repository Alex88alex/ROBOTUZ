// ==================== ФАЙЛ vision.js (ЧАСТЬ 1 ИЗ 4) ====================
// WebUSB (ESP32 M,L,R), блокировка сна экрана (WakeLock), инициализация камеры

let usbDevice = null;
let outEndpoint = 1;
let wakeLock = null;

let bleDevice = null;
let bleCharacteristic = null;
let isSendingBle = false;

const BLE_UART_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
const BLE_UART_RX_CHAR = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';


let videoEl = null;
let canvasEl = null;
let ctx = null;
let faceDetection = null;

let isCameraRunning = false;
let isProcessingFrame = false;
let isChatFullscreen = false;
let isRobotSpeaking = false;
let isRobotListening = false;


let lastFrameTime = performance.now();
let lastVisionTick = 0;

let smoothWidth = 0;
let smoothX = 0.5;
let currentMotionState = 'STOP';
let lastKnownDir = 0;
let faceLostTime = 0;
let lostFrameStreak = 0;
let validFaceStreak = 0;
let voiceSearchUntil = 0;
let aiOverrideCmd = null;
let aiOverrideUntil = 0;
let wasVisionPaused = false;

// Новые состояния из commands.js
let lookOnlyMode = false;
let targetMinWidth = 0.065;
let targetMaxWidth = 0.22;

let prevSentLeft = 0;
let prevSentRight = 0;
let kickUntil = 0;

const PROC_W = 640;
const PROC_H = 480;
const EDGE_SEARCH_MS = 2200;
const VOICE_SEARCH_MS = 5000;
const SEARCH_PWM = 135;

let faceScreenEl = null;
let faceCanvasEl = null;
let faceCtx = null;
let faceAnimId = null;
let faceLookX = 0;
let faceLookY = 0;
let blinkTimer = 0;
let isBlinking = false;

export async function keepScreenAwake() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
    }
  } catch (err) {}
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && isCameraRunning) {
    keepScreenAwake();
  }
});

export function setChatFullscreenState(state) {
  isChatFullscreen = Boolean(state);
}

export function setRobotSpeakingState(speaking) {
  isRobotSpeaking = Boolean(speaking);
}
export function setRobotListeningState(listening) {
  isRobotListening = Boolean(listening);
}

// ==================== КОНЕЦ ЧАСТИ 1 ИЗ 4 ====================
// ==================== ФАЙЛ vision.js (ЧАСТЬ 2 ИЗ 4) ====================
// Выполнение команд движения, дистанции, поворотов и подключение WebUSB

export function executeRobotCommand(cmd) {
  const now = performance.now();
  if (cmd === 'stop') {
    aiOverrideCmd = 'STOP';
    aiOverrideUntil = Infinity;
  } else if (cmd === 'spin') {
    aiOverrideCmd = 'SPIN';
    aiOverrideUntil = now + 2600;
  } else if (cmd === 'turn_left') {
    aiOverrideCmd = 'TURN_LEFT';
    aiOverrideUntil = now + 650;
  } else if (cmd === 'turn_right') {
    aiOverrideCmd = 'TURN_RIGHT';
    aiOverrideUntil = now + 650;
  } else if (cmd === 'forward') {
    aiOverrideCmd = 'FORWARD';
    aiOverrideUntil = now + 1200;
  } else if (cmd === 'backward') {
    aiOverrideCmd = 'BACKWARD';
    aiOverrideUntil = now + 1200;
  } else if (cmd === 'look_only') {
    lookOnlyMode = true;
    aiOverrideCmd = null;
    aiOverrideUntil = 0;
  } else if (cmd === 'follow_move' || cmd === 'follow') {
    lookOnlyMode = false;
    aiOverrideCmd = null;
    aiOverrideUntil = 0;
    validFaceStreak = 0;
    voiceSearchUntil = now + VOICE_SEARCH_MS;
  } else if (cmd === 'search') {
    aiOverrideCmd = null;
    aiOverrideUntil = 0;
    validFaceStreak = 0;
    voiceSearchUntil = now + VOICE_SEARCH_MS;
  } else if (cmd === 'closer' || cmd === 'come') {
    lookOnlyMode = false;
    aiOverrideCmd = null;
    targetMinWidth = Math.min(0.24, targetMinWidth + 0.035);
    targetMaxWidth = Math.min(0.32, targetMaxWidth + 0.035);
  } else if (cmd === 'closer_small') {
    lookOnlyMode = false;
    aiOverrideCmd = null;
    targetMinWidth = Math.min(0.24, targetMinWidth + 0.015);
    targetMaxWidth = Math.min(0.32, targetMaxWidth + 0.015);
  } else if (cmd === 'further') {
    lookOnlyMode = false;
    aiOverrideCmd = null;
    targetMinWidth = Math.max(0.03, targetMinWidth - 0.035);
    targetMaxWidth = Math.max(0.08, targetMaxWidth - 0.035);
  } else if (cmd === 'further_small') {
    lookOnlyMode = false;
    aiOverrideCmd = null;
    targetMinWidth = Math.max(0.03, targetMinWidth - 0.015);
    targetMaxWidth = Math.max(0.08, targetMaxWidth - 0.015);
  }
}


export async function connectUsb(onVoiceFeedback) {
  const usbStatusEl = document.getElementById('usbStatus');
  if (!('usb' in navigator)) {
    throw new Error('WebUSB не поддерживается (используйте Chrome на Android/ПК).');
  }

  try {
    usbDevice = await navigator.usb.requestDevice({ filters: [] });
    await usbDevice.open();
    if (usbDevice.configuration === null) {
      await usbDevice.selectConfiguration(1);
    }

    const iface = usbDevice.configuration.interfaces[0];
    const interfaceNumber = iface.interfaceNumber;
    for (const ep of iface.alternates[0].endpoints) {
      if (ep.direction === 'out') outEndpoint = ep.endpointNumber;
    }

    await usbDevice.claimInterface(interfaceNumber);

    if (usbDevice.vendorId === 0x10C4) {
      await usbDevice.controlTransferOut({
        requestType: 'vendor',
        recipient: 'interface',
        request: 0x00,
        value: 0x0001,
        index: interfaceNumber
      });
      await usbDevice.controlTransferOut(
        {
          requestType: 'vendor',
          recipient: 'interface',
          request: 0x1E,
          value: 0,
          index: interfaceNumber
        },
        new Uint8Array([0x00, 0xC2, 0x01, 0x00])
      );
    } else if (usbDevice.vendorId === 0x1A86) {
      await usbDevice.controlTransferOut({ requestType: 'vendor', recipient: 'device', request: 0xA1, value: 0xC29C, index: 0xB2B9 });
      await usbDevice.controlTransferOut({ requestType: 'vendor', recipient: 'device', request: 0x9A, value: 0x1312, index: 0xB202 });
      await usbDevice.controlTransferOut({ requestType: 'vendor', recipient: 'device', request: 0x9A, value: 0x0F2C, index: 0x0008 });
    }

    if (usbStatusEl) {
      usbStatusEl.textContent = `OK: ${usbDevice.productName || 'ESP32'}`;
      usbStatusEl.style.color = '#0f0';
    }
    if (onVoiceFeedback) onVoiceFeedback('Ю Эс Би подключено.');
    return true;
  } catch (err) {
    if (usbStatusEl) {
      usbStatusEl.textContent = `Ошибка: ${err.message}`;
      usbStatusEl.style.color = '#f55';
    }
    throw err;
  }
}

export async function connectBle(pinCode, onVoiceFeedback) {
  const statusEl = document.getElementById('usbStatus');
  if (!('bluetooth' in navigator)) {
    throw new Error('Web Bluetooth не поддерживается (используйте Chrome на Android/ПК или Bluefy на iPhone).');
  }

  try {
    bleDevice = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [BLE_UART_SERVICE]
    });

    bleDevice.addEventListener('gattserverdisconnected', () => {
      bleCharacteristic = null;
      if (statusEl) {
        statusEl.textContent = 'BLE отключено';
        statusEl.style.color = '#f55';
      }
    });

    const server = await bleDevice.gatt.connect();
    const service = await server.getPrimaryService(BLE_UART_SERVICE);
    bleCharacteristic = await service.getCharacteristic(BLE_UART_RX_CHAR);

    const cleanPin = (pinCode || '1234').trim();
    const authPayload = new TextEncoder().encode(`AUTH:${cleanPin}\n`);
    if (bleCharacteristic.writeValueWithoutResponse) {
      await bleCharacteristic.writeValueWithoutResponse(authPayload);
    } else {
      await bleCharacteristic.writeValue(authPayload);
    }

    if (statusEl) {
      statusEl.textContent = `BLE OK: ${bleDevice.name || 'ESP32'}`;
      statusEl.style.color = '#0f0';
    }
    if (onVoiceFeedback) onVoiceFeedback('Блютуз подключено.');
    return true;
  } catch (err) {
    if (statusEl) {
      statusEl.textContent = `BLE Ошибка: ${err.message}`;
      statusEl.style.color = '#f55';
    }
    throw err;
  }
}

export async function sendCommand(letter) {
  const payload = new TextEncoder().encode(letter + '\n');

  if (usbDevice && usbDevice.opened) {
    try {
      await usbDevice.transferOut(outEndpoint, payload);
    } catch (err) {}
  }

  if (bleCharacteristic && !isSendingBle) {
    isSendingBle = true;
    try {
      if (bleCharacteristic.writeValueWithoutResponse) {
        await bleCharacteristic.writeValueWithoutResponse(payload);
      } else {
        await bleCharacteristic.writeValue(payload);
      }
    } catch (err) {
    } finally {
      isSendingBle = false;
    }
  }
}


function sendDifferentialPWM(leftPwm, rightPwm, label) {
  const now = performance.now();
  let l = leftPwm;
  let r = rightPwm;

  if ((Math.abs(l) > 10 || Math.abs(r) > 10) && prevSentLeft === 0 && prevSentRight === 0) {
    kickUntil = now + 120;
  }

  if (now < kickUntil) {
    if (Math.abs(l) > 10) l = Math.sign(l) * Math.max(Math.abs(l), 170);
    if (Math.abs(r) > 10) r = Math.sign(r) * Math.max(Math.abs(r), 170);
  }

  const finalL = Math.max(-255, Math.min(255, Math.round(l)));
  const finalR = Math.max(-255, Math.min(255, Math.round(r)));
  prevSentLeft = finalL;
  prevSentRight = finalR;

  const cmdEl = document.getElementById('cmdStatus');
  if (cmdEl) {
    cmdEl.textContent = `${label} (${finalL}, ${finalR})`;
  }
  sendCommand(`M,${finalL},${finalR}`);
}
// ==================== КОНЕЦ ЧАСТИ 2 ИЗ 4 ====================
// ==================== ФАЙЛ vision.js (ЧАСТЬ 3 ИЗ 4) ====================
// Инициализация камеры, MediaPipe и обработка результатов детекции

export async function initCameraAndVision() {
  if (isCameraRunning) return;

  await keepScreenAwake();

  videoEl = document.getElementById('videoInput');
  canvasEl = document.getElementById('outputCanvas');
  ctx = canvasEl ? canvasEl.getContext('2d', { alpha: false }) : null;

  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      width: { ideal: 640 },
      height: { ideal: 480 },
      facingMode: 'user'
    },
    audio: false
  });

  videoEl.srcObject = stream;
  await videoEl.play();
  if (canvasEl && videoEl.videoWidth && videoEl.videoHeight) {
    canvasEl.width = videoEl.videoWidth;
    canvasEl.height = videoEl.videoHeight;
  }

  await setupMediaPipeFace();
  isCameraRunning = true;
  requestAnimationFrame(visionLoop);
}

function setupMediaPipeFace() {
  return new Promise((resolve) => {
    const cdnHost = ['cdn', 'jsdelivr', 'net'].join('.');
    const cdnBase = `https://${cdnHost}/npm/@mediapipe/face_detection@0.4`;

    const initDetector = () => {
      if (typeof window.FaceDetection === 'undefined') {
        const errEl = document.getElementById('errLog');
        if (errEl) errEl.textContent = 'Не удалось инициализировать FaceDetection.';
        resolve();
        return;
      }

      faceDetection = new window.FaceDetection({
        locateFile: (file) => `${cdnBase}/${file}`
      });

      faceDetection.setOptions({
        model: 'full',
        minDetectionConfidence: 0.52
      });

      faceDetection.onResults(onFaceResults);
      resolve();
    };

    if (typeof window.FaceDetection !== 'undefined') {
      initDetector();
      return;
    }

    const script = document.createElement('script');
    script.src = `${cdnBase}/face_detection.js`;
    script.crossOrigin = 'anonymous';
    script.onload = () => initDetector();
    script.onerror = () => {
      const errEl = document.getElementById('errLog');
      if (errEl) errEl.textContent = 'Ошибка загрузки MediaPipe с CDN.';
      resolve();
    };
    document.head.appendChild(script);
  });
}

async function visionLoop(now) {
  if (!isCameraRunning) return;
  requestAnimationFrame(visionLoop);

  const isPaused = document.hidden || isChatFullscreen;
  if (isPaused) {
    if (!wasVisionPaused) {
      wasVisionPaused = true;
      sendDifferentialPWM(0, 0, 'ПАУЗА (СТОП)');
    }
    return;
  }
  wasVisionPaused = false;

  const isFaceFsOpen = faceScreenEl && faceScreenEl.style.display === 'flex';
  const tickInterval = isFaceFsOpen ? 260 : 220;

  if (!isProcessingFrame && now - lastVisionTick >= tickInterval && videoEl && videoEl.readyState >= 2) {
    if (faceDetection) {
      isProcessingFrame = true;
      lastVisionTick = now;
      try {
        await faceDetection.send({ image: videoEl });
      } catch (e) {
        console.warn('MediaPipe error:', e);
      } finally {
        isProcessingFrame = false;
      }
    } else if (ctx && canvasEl && !isFaceFsOpen) {
      ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);
    }
  }
}


function isValidFace(det) {
  const box = det.boundingBox;
  if (!box || box.width <= 0 || box.height <= 0) return false;
  const ratio = box.width / box.height;
  if (ratio < 0.45 || ratio > 1.45) return false;
  const kp = det.landmarks;
  if (kp && kp.length >= 4) {
    const rightEyeY = kp[0].y;
    const leftEyeY = kp[1].y;
    const mouthY = kp[3].y;
    if (rightEyeY >= mouthY || leftEyeY >= mouthY) return false;
  }
  return true;
}

function onFaceResults(results) {
  const now = performance.now();
  const dt = now - lastFrameTime;
  lastFrameTime = now;
  const fpsEl = document.getElementById('fpsStatus');
  if (dt > 0 && fpsEl) fpsEl.textContent = String(Math.round(1000 / dt));

    const cw = canvasEl ? canvasEl.width : 640;
  const ch = canvasEl ? canvasEl.height : 480;

  const isFaceFsOpen = faceScreenEl && faceScreenEl.style.display === 'flex';
  if (ctx && canvasEl && !isFaceFsOpen) {
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(results.image, 0, 0, cw, ch);
  }


  const cmdEl = document.getElementById('cmdStatus');
  const widthEl = document.getElementById('widthStatus');

  if (aiOverrideCmd && now < aiOverrideUntil) {
    if (aiOverrideCmd === 'STOP') {
      if (cmdEl) cmdEl.style.color = '#ff5555';
      sendDifferentialPWM(0, 0, 'ИИ: СТОП');
    } else if (aiOverrideCmd === 'SPIN') {
      if (cmdEl) cmdEl.style.color = '#bd93f9';
      sendDifferentialPWM(SEARCH_PWM, -SEARCH_PWM, 'ИИ: КРУЖУСЬ');
    } else if (aiOverrideCmd === 'TURN_LEFT') {
      if (cmdEl) cmdEl.style.color = '#00e5ff';
      sendDifferentialPWM(-SEARCH_PWM, SEARCH_PWM, 'ИИ: ВЛЕВО');
    } else if (aiOverrideCmd === 'TURN_RIGHT') {
      if (cmdEl) cmdEl.style.color = '#00e5ff';
      sendDifferentialPWM(SEARCH_PWM, -SEARCH_PWM, 'ИИ: ВПРАВО');
    } else if (aiOverrideCmd === 'FORWARD') {
      if (cmdEl) cmdEl.style.color = '#50fa7b';
      sendDifferentialPWM(150, 150, 'ИИ: ВПЕРЁД');
    } else if (aiOverrideCmd === 'BACKWARD') {
      if (cmdEl) cmdEl.style.color = '#ffb86c';
      sendDifferentialPWM(-150, -150, 'ИИ: НАЗАД');
    }
    return;
  } else if (aiOverrideCmd) {
    aiOverrideCmd = null;
  }
// ==================== КОНЕЦ ЧАСТИ 3 ИЗ 4 ====================
// ==================== ФАЙЛ vision.js (ЧАСТЬ 4 ИЗ 4) ====================
// Расчёт моторов, режим look_only, дистанция и анимация лица робота

  const validDetections = (results.detections || []).filter(isValidFace);

  if (validDetections.length > 0) {
    validFaceStreak++;
    lostFrameStreak = 0;

    let best = validDetections[0];
    for (let i = 1; i < validDetections.length; i++) {
      if (validDetections[i].boundingBox.width > best.boundingBox.width) {
        best = validDetections[i];
      }
    }

    const box = best.boundingBox;
    const x = (box.xCenter - box.width / 2) * cw;
    const y = (box.yCenter - box.height / 2) * ch;
    const w = box.width * cw;
    const h = box.height * ch;

    faceLookX = (0.5 - box.xCenter) * 2;
    faceLookY = (box.yCenter - 0.5) * 2;

    if (ctx && !isFaceFsOpen) {
      ctx.strokeStyle = validFaceStreak >= 2 ? '#00ff00' : '#ffff00';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
    }

    if (validFaceStreak < 2) return;

    if (smoothWidth === 0) {
      smoothWidth = box.width;
      smoothX = box.xCenter;
    } else {
      smoothWidth = smoothWidth * 0.65 + box.width * 0.35;
      smoothX = smoothX * 0.65 + box.xCenter * 0.35;
    }

    if (widthEl) widthEl.textContent = smoothWidth.toFixed(2);
    voiceSearchUntil = 0;
    faceLostTime = 0;

    if (smoothX < 0.32) lastKnownDir = -1;
    else if (smoothX > 0.68) lastKnownDir = 1;
    else lastKnownDir = 0;

    let throttle = 0;

    if (lookOnlyMode) {
      currentMotionState = 'STOP';
      throttle = 0;
    } else {
      if (smoothWidth > targetMaxWidth) {
        currentMotionState = 'BACK';
      } else if (currentMotionState === 'BACK' && smoothWidth <= targetMaxWidth - 0.025) {
        currentMotionState = 'STOP';
      } else if (smoothWidth < targetMinWidth) {
        currentMotionState = 'FWD';
      } else if (currentMotionState === 'FWD' && smoothWidth >= targetMinWidth + 0.02) {
        currentMotionState = 'STOP';
      } else if (
        smoothWidth >= targetMinWidth &&
        smoothWidth <= targetMaxWidth &&
        currentMotionState !== 'BACK' &&
        currentMotionState !== 'FWD'
      ) {
        currentMotionState = 'STOP';
      }

      if (currentMotionState === 'BACK') {
        throttle = -120;
      } else if (currentMotionState === 'FWD') {
        throttle = smoothWidth < targetMinWidth * 0.68 ? 160 : 120;
      } else {
        throttle = 0;
      }
    }

    const errorX = smoothX - 0.5;
    const DEADBAND_X = 0.11;
    let turn = 0;

    if (Math.abs(errorX) > DEADBAND_X) {
      const normErr = (Math.abs(errorX) - DEADBAND_X) / (0.5 - DEADBAND_X);
      const turnMag = 105 + Math.min(1, normErr) * 40;
      turn = errorX < 0 ? turnMag : -turnMag;
    }

    if (throttle === 0 && turn === 0) {
      if (cmdEl) cmdEl.style.color = '#0f0';
      sendDifferentialPWM(0, 0, lookOnlyMode ? 'СЛЕЖУ НА МЕСТЕ' : 'СТОП (ОК)');
    } else {
      if (cmdEl) cmdEl.style.color = '#0ff';
      const dirLabel = throttle > 0 ? 'ВПЕРЁД' : throttle < 0 ? 'НАЗАД' : 'ПОВОРОТ';
      sendDifferentialPWM(throttle + turn, throttle - turn, dirLabel);
    }
  } else {
    lostFrameStreak++;
    if (lostFrameStreak < 3) return;

    validFaceStreak = 0;
    if (faceLostTime === 0) {
      faceLostTime = now;
    }
    smoothWidth = 0;
    currentMotionState = 'STOP';
    faceLookX *= 0.85;
    faceLookY *= 0.85;
    if (widthEl) widthEl.textContent = '0.00';

    if (lastKnownDir !== 0 && now - faceLostTime < EDGE_SEARCH_MS) {
      if (cmdEl) cmdEl.style.color = '#ff0';
      const searchTurn = lastKnownDir < 0 ? SEARCH_PWM : -SEARCH_PWM;
      sendDifferentialPWM(searchTurn, -searchTurn, 'ПОИСК ПО КРАЮ');
    } else if (now < voiceSearchUntil) {
      if (cmdEl) cmdEl.style.color = '#0ff';
      sendDifferentialPWM(SEARCH_PWM, -SEARCH_PWM, 'ПОИСК ПО КОМАНДЕ');
    } else {
      if (cmdEl) cmdEl.style.color = '#888';
      sendDifferentialPWM(0, 0, 'ОЖИДАНИЕ (S)');
    }
  }
}

function resizeFaceCanvas() {
  if (!faceCanvasEl) return;
  faceCanvasEl.width = window.innerWidth;
  faceCanvasEl.height = window.innerHeight;
  drawRobotFace(performance.now());
}

export function initRobotFaceUI() {
  faceScreenEl = document.getElementById('robotFaceScreen');
  faceCanvasEl = document.getElementById('robotFaceCanvas');
  const btnOpen = document.getElementById('btnYouTubeFs');
  const btnClose = document.getElementById('btnCloseRobotFace');

  if (!faceScreenEl || !faceCanvasEl) return;
  faceCtx = faceCanvasEl.getContext('2d');

  const closeFullScreenFace = () => {
    faceScreenEl.style.display = 'none';
    stopFaceAnimation();
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    }
  };

  if (btnOpen) {
    btnOpen.addEventListener('click', async () => {
      faceScreenEl.style.display = 'flex';
      resizeFaceCanvas();
      startFaceAnimation();

      try {
        if (faceScreenEl.requestFullscreen) {
          await faceScreenEl.requestFullscreen({ navigationUI: 'hide' });
        } else if (faceScreenEl.webkitRequestFullscreen) {
          faceScreenEl.webkitRequestFullscreen();
        }
      } catch (e) {
        console.warn('Fullscreen error:', e);
      }

      setTimeout(resizeFaceCanvas, 150);
      setTimeout(resizeFaceCanvas, 400);
    });
  }

  if (btnClose) {
    btnClose.addEventListener('click', closeFullScreenFace);
  }

  const onFsChange = () => {
    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    if (!isFs && faceScreenEl.style.display === 'flex') {
      faceScreenEl.style.display = 'none';
      stopFaceAnimation();
    } else if (isFs) {
      setTimeout(resizeFaceCanvas, 150);
    }
  };

  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);

  window.addEventListener('resize', () => {
    if (faceScreenEl.style.display === 'flex') {
      resizeFaceCanvas();
      setTimeout(resizeFaceCanvas, 200);
    }
  });
}

function startFaceAnimation() {
  if (faceAnimId) return;
  const loop = (now) => {
    drawRobotFace(now);
    faceAnimId = requestAnimationFrame(loop);
  };
  faceAnimId = requestAnimationFrame(loop);
}

function stopFaceAnimation() {
  if (faceAnimId) {
    cancelAnimationFrame(faceAnimId);
    faceAnimId = null;
  }
}

function drawRobotFace(now) {
  if (!faceCtx || !faceCanvasEl) return;
  const w = faceCanvasEl.width;
  const h = faceCanvasEl.height;

  faceCtx.fillStyle = '#05070a';
  faceCtx.fillRect(0, 0, w, h);

  if (!isBlinking && now - blinkTimer > 3500) {
    isBlinking = true;
    blinkTimer = now;
  } else if (isBlinking && now - blinkTimer > 180) {
    isBlinking = false;
    blinkTimer = now;
  }

  const eyeOffsetX = Math.max(-35, Math.min(35, faceLookX * 35));
  const eyeOffsetY = Math.max(-25, Math.min(25, faceLookY * 25));

  const eyeY = h * 0.42 + eyeOffsetY;
  const leftEyeX = w * 0.34 + eyeOffsetX;
  const rightEyeX = w * 0.66 + eyeOffsetX;
  const eyeRadius = Math.min(w, h) * 0.09;

  faceCtx.fillStyle = '#00e5ff';
  [leftEyeX, rightEyeX].forEach((ex) => {
    faceCtx.beginPath();
    if (isBlinking) {
      faceCtx.roundRect(ex - eyeRadius, eyeY - 4, eyeRadius * 2, 8, 4);
    } else {
      faceCtx.arc(ex, eyeY, eyeRadius, 0, Math.PI * 2);
    }
    faceCtx.fill();
  });

  const mouthX = w * 0.5 + eyeOffsetX * 0.5;
  const mouthY = h * 0.68 + eyeOffsetY * 0.5;
  const mouthW = Math.min(w, h) * 0.22;
  const mouthH = isRobotSpeaking
    ? 12 + Math.abs(Math.sin(now * 0.025)) * 34
    : 10;

  faceCtx.fillStyle = isRobotSpeaking ? '#50fa7b' : '#00e5ff';
  faceCtx.beginPath();
  faceCtx.roundRect(mouthX - mouthW / 2, mouthY - mouthH / 2, mouthW, mouthH, 12);
  faceCtx.fill();

  if (isRobotListening) {
    const pulse = 0.65 + 0.35 * Math.sin(now * 0.012);
    const dotX = w * 0.5;
    const dotY = 34;

    faceCtx.fillStyle = `rgba(255, 59, 48, ${pulse.toFixed(2)})`;
    faceCtx.beginPath();
    faceCtx.arc(dotX, dotY, 10, 0, Math.PI * 2);
    faceCtx.fill();

    faceCtx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    faceCtx.font = 'bold 14px sans-serif';
    faceCtx.textAlign = 'left';
    faceCtx.textBaseline = 'middle';
    faceCtx.fillText('СЛУШАЮ...', dotX + 16, dotY);
  }
}
// ==================== КОНЕЦ ФАЙЛА vision.js ====================
