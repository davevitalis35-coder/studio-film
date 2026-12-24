import asyncio
import base64
import json
import edge_tts

async def synthesize(text, voice):
    communicate = edge_tts.Communicate(text, voice)
    audio_chunks = []
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            audio_chunks.append(chunk["data"])
    return b"".join(audio_chunks)

def handler(event, context):
    params = event.get("queryStringParameters") or {}
    text = (params.get("text") or "").strip()
    voice = params.get("voice") or "fr-FR-DeniseNeural"

    if not text:
        return {
            "statusCode": 400,
            "headers": {"Access-Control-Allow-Origin": "*"},
            "body": "missing text"
        }

    try:
        audio = asyncio.run(synthesize(text, voice))
        if not audio:
            raise Exception("audio empty")
        return {
            "statusCode": 200,
            "headers": {
                "Content-Type": "audio/mpeg",
                "Access-Control-Allow-Origin": "*",
                "Cache-Control": "public, max-age=3600",
                "X-TTS-Engine": "edge-python"
            },
            "body": base64.b64encode(audio).decode("ascii"),
            "isBase64Encoded": True
        }
    except Exception as e:
        return {
            "statusCode": 500,
            "headers": {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "*"
            },
            "body": json.dumps({"error": str(e)})
        }
