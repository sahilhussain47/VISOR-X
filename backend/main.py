from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.routers import hospital
from app.telephony import router as telephony_router

app = FastAPI(
    title="VISOR-X Autonomous Hospital Receptionist API",
    description=(
        "Production Python FastAPI backend for VISOR-X (CODERED'26). "
        "Note: Hospital scheduling, billing, reports, and queues are demonstration mock hospital APIs."
    ),
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url, "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(hospital.router, prefix="/api")
app.include_router(telephony_router, prefix="/api/telephony")


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "VISOR-X FastAPI Backend",
        "gemini_configured": bool(settings.gemini_api_key),
        "gemini_model": settings.gemini_model,
        "supabase_configured": bool(settings.supabase_url and settings.supabase_service_role_key),
        "vapi_configured": bool(settings.vapi_api_key),
        "vapi_webhook_protected": bool(settings.vapi_webhook_secret),
    }
