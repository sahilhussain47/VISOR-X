import uuid
from typing import Optional
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel
from app.agent import handle_receptionist_turn
from app.database import get_supabase
from app.voice import synthesize_speech_google_tts, transcribe_audio_google_stt

router = APIRouter(tags=["Hospital Operations"])


class PatientCreate(BaseModel):
    full_name: str
    phone_number: str
    age: Optional[int] = None
    gender: Optional[str] = "Prefer not to say"
    preferred_language: str = "English"


class AppointmentCreate(BaseModel):
    patient_id: str
    slot_id: str
    reason_for_visit: str = "OPD Consultation"


class AppointmentReschedule(BaseModel):
    new_slot_id: str


class VoiceTurnRequest(BaseModel):
    session_key: Optional[str] = None
    utterance: str
    channel: str = "WEB_VOICE"
    caller_phone: Optional[str] = None


class EscalationUpdate(BaseModel):
    status: str
    note: Optional[str] = None
    resolution_summary: Optional[str] = None


@router.get("/patients")
def list_patients():
    sb = get_supabase()
    if not sb:
        return {"patients": [], "notice": "Supabase not configured"}
    res = sb.table("patients").select("*").execute()
    return {"patients": res.data}


@router.get("/patients/{patient_id}")
def get_patient(patient_id: str):
    sb = get_supabase()
    if not sb:
        raise HTTPException(status_code=503, detail="Supabase not configured")
    res = sb.table("patients").select("*").eq("id", patient_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Patient not found")
    return {"patient": res.data[0]}


@router.post("/patients", status_code=201)
def create_patient(payload: PatientCreate):
    sb = get_supabase()
    if not sb:
        raise HTTPException(status_code=503, detail="Supabase not configured")
    uid = f"PAT-{str(uuid.uuid4())[:6].upper()}"
    res = sb.table("patients").insert({**payload.model_dump(), "patient_uid": uid}).execute()
    return {"patient": res.data[0], "created": True}


@router.get("/appointments")
def list_appointments():
    sb = get_supabase()
    if not sb:
        return {"appointments": []}
    return {"appointments": sb.table("appointments").select("*").execute().data}


@router.get("/appointments/available-slots")
def available_slots(department: Optional[str] = None, doctor_id: Optional[str] = None):
    sb = get_supabase()
    if not sb:
        return {"slots": []}
    query = sb.table("appointment_slots").select("*").eq("is_booked", False)
    if doctor_id:
        query = query.eq("doctor_id", doctor_id)
    return {"slots": query.execute().data}


@router.post("/appointments", status_code=201)
def book_appointment(payload: AppointmentCreate):
    sb = get_supabase()
    if not sb:
        raise HTTPException(status_code=503, detail="Supabase not configured")
    slot = sb.table("appointment_slots").select("*").eq("id", payload.slot_id).single().execute()
    if not slot.data or slot.data.get("is_booked"):
        raise HTTPException(status_code=409, detail="Slot unavailable or already booked")
    sb.table("appointment_slots").update({"is_booked": True}).eq("id", payload.slot_id).execute()
    ref = f"VX-{str(uuid.uuid4())[:6].upper()}"
    appt = sb.table("appointments").insert({
        "booking_reference": ref,
        "patient_id": payload.patient_id,
        "doctor_id": slot.data["doctor_id"],
        "slot_id": payload.slot_id,
        "appointment_date": slot.data["slot_date"],
        "appointment_time": slot.data["start_time"],
        "reason_for_visit": payload.reason_for_visit,
        "status": "CONFIRMED",
    }).execute()
    return {"appointment": appt.data[0]}


@router.put("/appointments/{appointment_id}")
def reschedule_appointment(appointment_id: str, payload: AppointmentReschedule):
    sb = get_supabase()
    if not sb:
        raise HTTPException(status_code=503, detail="Supabase not configured")
    res = sb.table("appointments").update({"slot_id": payload.new_slot_id, "status": "RESCHEDULED"}).eq("id", appointment_id).execute()
    return {"appointment": res.data}


@router.delete("/appointments/{appointment_id}")
def cancel_appointment(appointment_id: str):
    sb = get_supabase()
    if not sb:
        raise HTTPException(status_code=503, detail="Supabase not configured")
    res = sb.table("appointments").update({"status": "CANCELLED"}).eq("id", appointment_id).execute()
    return {"appointment": res.data}


@router.get("/doctors")
def list_doctors():
    sb = get_supabase()
    return {"doctors": sb.table("doctors").select("*").execute().data if sb else []}


@router.get("/departments")
def list_departments():
    sb = get_supabase()
    return {"departments": sb.table("departments").select("*").execute().data if sb else []}


@router.get("/billing/{patient_id}")
def get_billing(patient_id: str):
    sb = get_supabase()
    return {"billing_records": sb.table("billing_records").select("*").eq("patient_id", patient_id).execute().data if sb else []}


@router.get("/reports/{patient_id}")
def get_reports(patient_id: str):
    sb = get_supabase()
    return {"reports": sb.table("reports").select("*").eq("patient_id", patient_id).execute().data if sb else []}


@router.get("/queue/{department_id}")
def get_queue(department_id: str):
    sb = get_supabase()
    return {"queues": sb.table("queue_records").select("*").eq("department_id", department_id).execute().data if sb else []}


@router.post("/voice/turn")
async def voice_turn(payload: VoiceTurnRequest):
    session_key = payload.session_key or f"sess-{str(uuid.uuid4())[:8]}"
    return await handle_receptionist_turn(
        session_key=session_key,
        utterance=payload.utterance,
        channel=payload.channel,
        caller_phone=payload.caller_phone,
    )


@router.websocket("/ws/voice/{session_key}")
async def voice_websocket(websocket: WebSocket, session_key: str):
    await websocket.accept()
    try:
        while True:
            data = await websocket.receive_json()
            utterance = data.get("utterance", "")
            if utterance:
                result = await handle_receptionist_turn(session_key, utterance)
                await websocket.send_json(result)
    except WebSocketDisconnect:
        pass


@router.get("/escalations")
def list_escalations():
    sb = get_supabase()
    return {"escalations": sb.table("escalations").select("*").execute().data if sb else []}


@router.put("/escalations/{escalation_id}")
def update_escalation(escalation_id: str, payload: EscalationUpdate):
    sb = get_supabase()
    if not sb:
        raise HTTPException(status_code=503, detail="Supabase not configured")
    res = sb.table("escalations").update({
        "status": payload.status,
        "resolution_summary": payload.resolution_summary,
    }).eq("id", escalation_id).execute()
    return {"escalation": res.data}


@router.get("/audit-logs")
def list_audit_logs():
    sb = get_supabase()
    return {"audit_logs": sb.table("audit_logs").select("*").order("created_at", desc=True).limit(100).execute().data if sb else []}
