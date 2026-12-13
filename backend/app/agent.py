from typing import Any, Dict, Optional
from google import genai
from google.genai import types
from app.config import settings
from app.database import get_supabase
from app.safety import evaluate_clinical_safety


async def handle_receptionist_turn(
    session_key: str,
    utterance: str,
    channel: str = "WEB_VOICE",
    caller_phone: Optional[str] = None,
) -> Dict[str, Any]:
    # 1. Deterministic Clinical Safety Check ALWAYS runs before Gemini
    safety = evaluate_clinical_safety(utterance)
    if safety["is_emergency"]:
        sb = get_supabase()
        if sb:
            sb.table("escalations").insert({
                "escalation_code": f"ESC-{session_key[-4:].upper()}",
                "urgency_level": "CRITICAL",
                "trigger_source": "DETERMINISTIC_SAFETY",
                "reason": safety["reason"],
                "handoff_packet": {
                    "reported_concerns": utterance,
                    "matched_rules": safety["matched_rules"],
                    "caller_phone": caller_phone,
                },
                "status": "PENDING",
            }).execute()
        return {
            "session_key": session_key,
            "intent": "EMERGENCY",
            "journey_state": "ESCALATED",
            "escalation": True,
            "reply": (
                "The symptoms you described may require urgent clinical attention. "
                "Routine booking has been halted and an urgent escalation packet has been sent to hospital staff. "
                "Please call 112 or proceed to the Emergency Department immediately."
            ),
        }

    # 2. Gemini Autonomous Agent
    if not settings.gemini_api_key:
        return {
            "session_key": session_key,
            "intent": "UNKNOWN",
            "journey_state": "CALL_STARTED",
            "escalation": False,
            "reply": "GEMINI_API_KEY is not configured. Please set GEMINI_API_KEY to enable the AI receptionist.",
        }

    client = genai.Client(api_key=settings.gemini_api_key)
    response = client.models.generate_content(
        model=settings.gemini_model,
        contents=utterance,
        config=types.GenerateContentConfig(
            system_instruction=(
                "You are VISOR-X, the autonomous AI hospital receptionist for Aarya Multi-Specialty Hospital "
                "(24x7 Helpline: +1 442 250 1119). "
                "Never diagnose or prescribe. Support English, Hindi, and Hinglish code-switching."
            )
        ),
    )

    return {
        "session_key": session_key,
        "intent": "APPOINTMENT_BOOKING",
        "journey_state": "INTENT_CLASSIFIED",
        "escalation": False,
        "reply": response.text or "How can I assist you at Aarya Multi-Specialty Hospital?",
    }
