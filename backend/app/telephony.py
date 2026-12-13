import hmac
import json
import uuid
import httpx
from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from app.agent import handle_receptionist_turn
from app.config import settings

router = APIRouter(tags=["Telephony"])


def _verify_vapi_secret(
    x_vapi_secret: str | None, authorization: str | None
) -> None:
    expected = settings.vapi_webhook_secret.strip()
    if not expected:
        return
    if x_vapi_secret and hmac.compare_digest(x_vapi_secret.strip(), expected):
        return
    if authorization and authorization.startswith("Bearer "):
        token = authorization[len("Bearer ") :].strip()
        if hmac.compare_digest(token, expected):
            return
    raise HTTPException(status_code=401, detail="Invalid Vapi webhook secret")


@router.get("/vapi/status")
async def vapi_status():
    base = settings.backend_url.rstrip("/")
    return {
        "provider": "VAPI_AI",
        "vapi_configured": bool(settings.vapi_api_key),
        "vapi_phone_number_configured": bool(settings.vapi_phone_number_id),
        "vapi_assistant_configured": bool(settings.vapi_assistant_id),
        "vapi_webhook_protected": bool(settings.vapi_webhook_secret),
        "endpoints": {
            "webhook_url": f"{base}/api/telephony/vapi/webhook",
            "custom_llm_url": f"{base}/api/telephony/vapi",
            "custom_llm_completions_url": f"{base}/api/telephony/vapi/chat/completions",
        },
    }


@router.post("/vapi/webhook")
async def vapi_webhook(
    request: Request,
    x_vapi_secret: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
):
    _verify_vapi_secret(x_vapi_secret, authorization)
    payload = await request.json()
    message = payload.get("message", payload)
    event_type = message.get("type", "")
    call_obj = message.get("call") or {}
    call_id = call_obj.get("id") or f"call-{uuid.uuid4().hex[:8]}"
    customer = call_obj.get("customer") or {}
    caller_phone = customer.get("number", "Unknown")
    base = settings.backend_url.rstrip("/")

    if event_type == "assistant-request":
        if settings.vapi_assistant_id:
            return {"assistantId": settings.vapi_assistant_id}
        return {
            "assistant": {
                "name": "VISOR-X Hospital Receptionist",
                "firstMessage": "Namaste and welcome to Aarya Multi-Specialty Hospital. How may I assist you today?",
                "firstMessageMode": "assistant-speaks-first",
                "serverUrl": f"{base}/api/telephony/vapi/webhook",
                "model": {
                    "provider": "custom-llm",
                    "url": f"{base}/api/telephony/vapi",
                    "model": "visorx-gemini-receptionist",
                    "messages": [
                        {
                            "role": "system",
                            "content": "You are VISOR-X, the autonomous receptionist at Aarya Multi-Specialty Hospital (24x7 Helpline: +1 442 250 1119).",
                        }
                    ],
                },
                "transcriber": {
                    "provider": "deepgram",
                    "model": "nova-2",
                    "language": "multi",
                },
                "voice": {"provider": "vapi", "voiceId": "Neha"},
            }
        }

    if event_type in ("tool-calls", "function-call"):
        tool_list = message.get("toolCallList") or []
        results = []
        for tc in tool_list:
            fn = tc.get("function") or {}
            name = fn.get("name") or tc.get("name") or ""
            tc_id = tc.get("id") or "tc-1"
            turn = await handle_receptionist_turn(
                session_key=f"vapi-{call_id}",
                utterance=f"Execute hospital tool {name} with args {json.dumps(fn.get('arguments') or {})}",
                channel="VAPI_PHONE",
                caller_phone=caller_phone,
            )
            results.append({"toolCallId": tc_id, "result": turn.get("reply", "")})
        return {"results": results}

    return {"received": True, "event_type": event_type, "call_id": call_id}


@router.post("/vapi/chat/completions")
async def vapi_custom_llm(
    request: Request,
    x_vapi_secret: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
):
    _verify_vapi_secret(x_vapi_secret, authorization)
    payload = await request.json()
    call_obj = payload.get("call") or {}
    call_id = call_obj.get("id") or f"call-{uuid.uuid4().hex[:8]}"
    caller_phone = (call_obj.get("customer") or {}).get("number")
    messages = payload.get("messages") or []
    stream = payload.get("stream", True)

    utterance = ""
    for msg in reversed(messages):
        if msg.get("role") == "user" and isinstance(msg.get("content"), str):
            utterance = msg["content"].strip()
            if utterance:
                break

    if utterance:
        turn = await handle_receptionist_turn(
            session_key=f"vapi-{call_id}",
            utterance=utterance,
            channel="VAPI_PHONE",
            caller_phone=caller_phone,
        )
        reply = turn.get("reply", "How may I help you today?")
    else:
        reply = "Namaste and welcome to Aarya Multi-Specialty Hospital. How may I assist you?"

    if not stream:
        return JSONResponse(
            {
                "id": f"chatcmpl-vapi-{uuid.uuid4().hex[:8]}",
                "object": "chat.completion",
                "model": "visorx-gemini-receptionist",
                "choices": [
                    {
                        "index": 0,
                        "message": {"role": "assistant", "content": reply},
                        "finish_reason": "stop",
                    }
                ],
            }
        )

    async def sse_gen():
        chunk = {
            "id": f"chatcmpl-vapi-{uuid.uuid4().hex[:8]}",
            "object": "chat.completion.chunk",
            "model": "visorx-gemini-receptionist",
            "choices": [
                {
                    "index": 0,
                    "delta": {"role": "assistant", "content": reply},
                    "finish_reason": None,
                }
            ],
        }
        yield f"data: {json.dumps(chunk)}\n\n"
        stop_chunk = {
            "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]
        }
        yield f"data: {json.dumps(stop_chunk)}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(sse_gen(), media_type="text/event-stream")


@router.post("/vapi/outbound")
async def vapi_outbound_call(request: Request):
    if not settings.vapi_api_key or not settings.vapi_phone_number_id:
        raise HTTPException(
            status_code=400,
            detail="VAPI_API_KEY and VAPI_PHONE_NUMBER_ID must be configured.",
        )
    body = await request.json()
    to_phone = str(body.get("toPhone") or "").strip()
    if not to_phone.startswith("+"):
        raise HTTPException(status_code=400, detail="E.164 phone number required")

    call_payload = {
        "phoneNumberId": settings.vapi_phone_number_id,
        "customer": {"number": to_phone},
    }
    if settings.vapi_assistant_id:
        call_payload["assistantId"] = settings.vapi_assistant_id

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            "https://api.vapi.ai/call",
            headers={
                "Authorization": f"Bearer {settings.vapi_api_key}",
                "Content-Type": "application/json",
            },
            json=call_payload,
        )
        if resp.status_code >= 400:
            raise HTTPException(status_code=resp.status_code, detail=resp.text)
        return resp.json()
