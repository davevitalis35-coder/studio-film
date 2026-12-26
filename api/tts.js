import { EdgeTTS } from 'edge-tts-universal';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const text = (req.query.text || '').trim();
  const voice = req.query.voice || 'fr-FR-DeniseNeural';

  if (!text) {
    res.status(400).json({ error: 'missing text' });
    return;
  }

  try {
    const tts = new EdgeTTS(text, voice);
    const result = await tts.synthesize();
    const buffer = Buffer.from(await result.audio.arrayBuffer());

    if (!buffer.length) throw new Error('audio vide');

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-TTS-Engine', 'edge-vercel');
    res.status(200).send(buffer);
  } catch (e) {
    try {
      // Fallback Google TTS (une seule voix française) si Edge échoue
      const chunks = [];
      let rest = text;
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
        const r = await fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Referer': 'https://translate.google.com/'
          }
        });
        if (!r.ok) throw new Error(`Google HTTP ${r.status}`);
        buffers.push(Buffer.from(await r.arrayBuffer()));
      }

      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('X-TTS-Engine', 'google-fallback');
      res.status(200).send(Buffer.concat(buffers));
    } catch (e2) {
      res.status(500).json({ error: 'Edge: ' + (e.message || e) + ' | Google: ' + (e2.message || e2) });
    }
  }
}
