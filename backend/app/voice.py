import base64
from typing import Optional
from app.config import settings

try:
    from google.cloud import speech, texttospeech
except ImportError:
    speech = None
    texttospeech = None


def transcribe_audio_google_stt(audio_bytes: bytes, language_code: str = "en-IN") -> str:
    if speech is None or not settings.google_application_credentials:
        raise RuntimeError(
            "Google Cloud Speech-to-Text requires google-cloud-speech and GOOGLE_APPLICATION_CREDENTIALS."
        )
    client = speech.SpeechClient()
    audio = speech.RecognitionAudio(content=audio_bytes)
    config = speech.RecognitionConfig(
        encoding=speech.RecognitionConfig.AudioEncoding.WEBM_OPUS,
        language_code=language_code,
        alternative_language_codes=["hi-IN", "en-IN"],
        enable_automatic_punctuation=True,
    )
    response = client.recognize(config=config, audio=audio)
    return " ".join(
        result.alternatives[0].transcript for result in response.results if result.alternatives
    ).strip()


DEFAULT_CALL_VOICE_NAME = "en-IN-Neural2-A"
DEFAULT_CALL_VOICE_LANG = "en-IN"
_SESSION_VOICES: dict[str, tuple[str, str]] = {}


def synthesize_speech_google_tts(
    text: str, language_code: str = "en-IN", session_key: Optional[str] = None
) -> str:
    if texttospeech is None or not settings.google_application_credentials:
        raise RuntimeError(
            "Google Cloud Text-to-Speech requires google-cloud-texttospeech and GOOGLE_APPLICATION_CREDENTIALS."
        )
    key = (session_key or "default-call").strip()
    if key not in _SESSION_VOICES:
        _SESSION_VOICES[key] = (DEFAULT_CALL_VOICE_LANG, DEFAULT_CALL_VOICE_NAME)
    locked_lang, locked_name = _SESSION_VOICES[key]

    client = texttospeech.TextToSpeechClient()
    synthesis_input = texttospeech.SynthesisInput(text=text)
    voice = texttospeech.VoiceSelectionParams(
        language_code=locked_lang,
        name=locked_name,
    )
    audio_config = texttospeech.AudioConfig(
        audio_encoding=texttospeech.AudioEncoding.MP3
    )
    response = client.synthesize_speech(
        input=synthesis_input, voice=voice, audio_config=audio_config
    )
    return base64.b64encode(response.audio_content).decode("utf-8")
