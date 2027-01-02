import { incrementCounter, loadChatHistory } from './storage.js';
import { getLiveContextPrompt } from './voice.js';

export async function searchTavily(query, tavilyKey) {
  const tavilyHost = ['api', 'tavily', 'com'].join('.');
  const res = await fetch(`https://${tavilyHost}/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: tavilyKey,
      query,
      search_depth: 'basic',
      max_results: 3
    })
  });

  if (!res.ok) throw new Error(`Ошибка Tavily (${res.status})`);
  incrementCounter('search', 1);
  const data = await res.json();
  return (data.results || [])
    .map((result, index) => `[${index + 1}] ${result.title}: ${result.content}`)
    .join('\n');
}

export async function askGemini(userText, searchContext, apiKey, lang, useGoogleSearchFallback = false) {
  const geminiHost = ['generativelanguage', 'googleapis', 'com'].join('.');
  const models = useGoogleSearchFallback
    ? [
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
        'gemini-3.6-flash',
        'gemini-3.8-flash',
        'gemma-4-31b-it',
        'gemma-3-27b-it',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite'
      ]
    : [
        'gemini-3.1-flash-lite',
        'gemini-3.5-flash-lite',
        'gemini-3.6-flash',
        'gemini-3.8-flash',
        'gemma-4-31b-it',
        'gemma-3-27b-it',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite'
      ];

  const liveContext = getLiveContextPrompt();
  const systemPrompt = `Ты — дружелюбный, умный домашний робот на колёсах. ${liveContext}
ВАЖНОЕ ПРАВИЛО ЯЗЫКА: Отвечай строго на том же языке, на котором задан последний вопрос пользователя.
Отвечай кратко, живо и естественно (1–3 предложения без лишнего форматирования и звёздочек).
Если пользователь ведёт опрос, интервью или просит задавать ему последовательные вопросы, проверяй историю диалога и не повторяй уже заданные вопросы. Задавай за раз один новый вопрос; повторяй вопрос только по просьбе пользователя или если необходимо уточнить непонятный ответ.
Если пользователь просит выполнить действие с движением, добавь в самый конец ответа ровно один тег:
[CMD:STOP] — остановиться;
[CMD:SPIN] — покружиться;
[CMD:TURN_LEFT] — повернуть влево;
[CMD:TURN_RIGHT] — повернуть вправо;
[CMD:LOOK_ONLY] — только смотреть;
[CMD:COME] — подъехать ближе;
[CMD:FOLLOW] — следовать за человеком.`;

  const storedHistory = loadChatHistory();
  const lastMessage = storedHistory[storedHistory.length - 1];
  const currentUserAlreadyStored =
    lastMessage && lastMessage.role === 'user' && lastMessage.text === userText;
  const requestText = searchContext
    ? `${userText}\n\nАктуальные данные из интернета:\n${searchContext}`
    : userText;
  const historyForRequest = storedHistory.slice();
  if (currentUserAlreadyStored) {
    historyForRequest[historyForRequest.length - 1] = {
      ...lastMessage,
      text: requestText
    };
  } else {
    historyForRequest.push({ role: 'user', text: requestText });
  }

  const baseContents = historyForRequest.slice(-30).map((message) => ({
    role: message.role === 'user' ? 'user' : 'model',
    parts: [{ text: message.text }]
  }));

  let lastError = 'Ошибка сервера';
  for (let index = 0; index < models.length; index++) {
    const model = models[index];
    const isGemma = model.startsWith('gemma');
    const contents = JSON.parse(JSON.stringify(baseContents));
    const requestBody = {
      contents,
      generationConfig: { temperature: 0.7, maxOutputTokens: 450 }
    };

    if (isGemma) {
      if (contents[0]?.parts?.[0]?.text) {
        contents[0].parts[0].text = `${systemPrompt}\n\nВопрос пользователя: ${contents[0].parts[0].text}`;
      }
    } else {
      requestBody.systemInstruction = { parts: [{ text: systemPrompt }] };
      if (useGoogleSearchFallback && !searchContext) {
        requestBody.tools = [{ googleSearch: {} }];
      }
    }

    try {
      const response = await fetch(
        `https://${geminiHost}/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody)
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        lastError = errorData?.error?.message || `HTTP ${response.status}`;
        continue;
      }

      incrementCounter('chat', 1);
      const data = await response.json();
      const reply = data?.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || '')
        .join('') || '';
      if (reply) return reply.replace(/[*#_`]/g, '').trim();
    } catch (error) {
      lastError = error.message;
    }
  }

  throw new Error(lastError);
}
