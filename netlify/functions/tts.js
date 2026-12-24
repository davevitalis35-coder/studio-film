
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

async function edgeTTS(text, voice) {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(text);

  const chunks = [];
  await new Promise((resolve, reject) => {
    audioStream.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    audioStream.on('end', resolve);
    audioStream.on('close', resolve);
    audioStream.on('error', reject);
  });

  const buf = Buffer.concat(chunks);
  if (!buf.length) throw new Error('Edge TTS: audio vide');
  return buf;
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
  let engine = 'edge';
  let edgeError = null;

  try {
    audio = await edgeTTS(text, voice);
  } catch (e) {
    edgeError = e.message || String(e);
    try {
      audio = await googleTTS(text);
      engine = 'google-fallback';
    } catch (e2) {
      return {
        statusCode: 500,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'Edge: ' + edgeError + ' | Google: ' + (e2.message || e2) })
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
