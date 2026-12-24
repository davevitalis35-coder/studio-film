async function azureTTS(text, voice) {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) throw new Error('Azure non configuré (AZURE_SPEECH_KEY / AZURE_SPEECH_REGION manquants)');

  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const ssml = `<speak version='1.0' xml:lang='fr-FR'><voice name='${voice}'><prosody rate='+0%'>${escaped}</prosody></voice></speak>`;

  const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3'
    },
    body: ssml
  });

  if (!res.ok) {
    const err = await res.text().catch(() => '');
    throw new Error(`Azure HTTP ${res.status}: ${err.slice(0, 160)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function googleTTS(text) {
  const chunks = [];
  let rest = String(text).trim();
  while (rest.length > 180) {
    let cut = rest.slice(0, 180);
    const sp = cut.lastIndexOf(' ');
    if (sp > 80) cut = cut.slice(0, sp);
    chunks.push(cut);
    rest = rest.slice(cut.length).trim();
  }
  if (rest) chunks.push(rest);
  const buffers = [];
  for (const chunk of chunks) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=fr&client=tw-ob`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': 'https://translate.google.com/'
      }
    });
    if (!res.ok) throw new Error(`Google TTS HTTP ${res.status}`);
    buffers.push(Buffer.from(await res.arrayBuffer()));
  }
  return Buffer.concat(buffers);
}

exports.handler = async (event) => {
  const q = event.queryStringParameters || {};
  const text = (q.text || '').trim();
  const voice = q.voice || 'fr-FR-DeniseNeural';

  if (!text) {
    return {
      statusCode: 400,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'missing text' })
    };
  }

  let audio = null;
  let engine = 'azure';
  let azureError = null;

  try {
    audio = await azureTTS(text, voice);
  } catch (e) {
    azureError = e.message || String(e);
    try {
      audio = await googleTTS(text);
      engine = 'google-fallback';
    } catch (e2) {
      return {
        statusCode: 500,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'Azure: ' + azureError + ' | Google: ' + (e2.message || e2) })
      };
    }
  }

  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'audio/mpeg',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600',
      'X-TTS-Engine': engine
    },
    body: audio.toString('base64'),
    isBase64Encoded: true
  };
};
