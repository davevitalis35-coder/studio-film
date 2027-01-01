export const config = {
  maxDuration: 60
};

// Sécurité : évite qu'une erreur asynchrone non gérée fasse planter tout le processus
process.on('unhandledRejection', (reason) => {
  console.error('unhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('uncaughtException:', err);
});

function getVoiceName(voice) {
  if (typeof voice === 'string' && voice.trim()) return voice.trim();
  if (voice && typeof voice === 'object') {
    return voice.ShortName || voice.Name || 'fr-FR-DeniseNeural';
  }
  return 'fr-FR-DeniseNeural';
}

async function tryAndresaya(text, voice) {
  try {
    const mod = await import('@andresaya/edge-tts');
    const EdgeTTS = mod.EdgeTTS || mod.default?.EdgeTTS || mod.default;
    if (!EdgeTTS) throw new Error('EdgeTTS introuvable');

    const tts = new EdgeTTS();
    const voiceName = getVoiceName(voice);

    // Synthèse : la voix est passée en 2e argument (chaîne)
    await tts.synthesize(text, voiceName);

    // Récupération du buffer audio
    const buffer = tts.toBuffer();
    if (!buffer || buffer.length < 100) {
      throw new Error('buffer vide ou trop petit');
    }
    return buffer;
  } catch (e) {
    throw new Error('andresaya: ' + (e?.message || String(e)));
  }
}

async function tryMsEdge(text, voice) {
  try {
    const mod = await import('msedge-tts');
    const MsEdgeTTS = mod.MsEdgeTTS || mod.default?.MsEdgeTTS;
    const OUTPUT_FORMAT = mod.OUTPUT_FORMAT || mod.default?.OUTPUT_FORMAT;
    if (!MsEdgeTTS) throw new Error('MsEdgeTTS introuvable');
    if (!OUTPUT_FORMAT) throw new Error('OUTPUT_FORMAT introuvable');

    const tts = new MsEdgeTTS();
    const voiceName = getVoiceName(voice);

    // 1. Configurer la voix et le format
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

    // 2. Générer le flux audio
    const chunks = [];
    const { audioStream } = tts.toStream(text);

    if (!audioStream || typeof audioStream.on !== 'function') {
      throw new Error('audioStream introuvable dans toStream()');
    }

    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('timeout 20s')), 20000);
      audioStream.on('data', (chunk) =>
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      );
      audioStream.on('end', () => { clearTimeout(to); resolve(); });
      audioStream.on('close', () => { clearTimeout(to); resolve(); });
      audioStream.on('error', (e) => { clearTimeout(to); reject(e); });
    });

    const buf = Buffer.concat(chunks);
    if (!buf || buf.length < 100) {
      throw new Error('buffer vide ou trop petit');
    }
    return buf;
  } catch (e) {
    throw new Error('msedge: ' + (e?.message || String(e)));
  }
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
    if (!res.ok) throw new Error(`Google HTTP ${res.status}`);
    buffers.push(Buffer.from(await res.arrayBuffer()));
  }
  return Buffer.concat(buffers);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  const text = String(req.query.text || '').trim();
  const voice = getVoiceName(req.query.voice || 'fr-FR-DeniseNeural');
  if (!text) return res.status(400).json({ error: 'missing text' });

  const errors = [];

  for (const [name, fn] of [['andresaya', tryAndresaya], ['msedge', tryMsEdge]]) {
    try {
      const audio = await fn(text, voice);
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-TTS-Engine', 'edge-' + name);
      res.setHeader('X-TTS-Voice', voice);
      return res.status(200).send(audio);
    } catch (e) {
      errors.push((e?.message || String(e)).slice(0, 150));
    }
  }

  try {
    const audio = await googleTTS(text);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-TTS-Engine', 'google-fallback');
    res.setHeader('X-TTS-Voice', voice);
    res.setHeader('X-TTS-Errors', errors.join(' | ').slice(0, 500));
    return res.status(200).send(audio);
  } catch (e) {
    errors.push('google: ' + (e?.message || String(e)).slice(0, 150));
    return res.status(500).json({ error: 'all engines failed', details: errors });
  }
}
