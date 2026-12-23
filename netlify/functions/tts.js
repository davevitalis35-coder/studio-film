const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

exports.handler = async (event) => {
  const q = event.queryStringParameters || {};
  const text = q.text || '';
  const voice = q.voice || 'fr-FR-DeniseNeural';

  if (!text) {
    return {
      statusCode: 400,
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: 'missing text',
    };
  }

  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

    const stream = tts.toStream(text);
    const chunks = [];
    for await (const chunk of stream) {
      if (Buffer.isBuffer(chunk)) chunks.push(chunk);
      else if (chunk && chunk.data) chunks.push(Buffer.from(chunk.data));
      else if (chunk instanceof Uint8Array) chunks.push(Buffer.from(chunk));
    }
    if (tts.close) tts.close();

    const audio = Buffer.concat(chunks);
    if (!audio.length) throw new Error('audio vide');

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=3600',
      },
      body: audio.toString('base64'),
      isBase64Encoded: true,
    };
  } catch (e) {
    return {
      statusCode: 500,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
      body: JSON.stringify({ error: e.message }),
    };
  }
};
