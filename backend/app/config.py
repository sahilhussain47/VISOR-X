import re
from pydantic import field_validator
from pydantic_settings import BaseSettings

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
_DEPRECATED_MODELS = {
    "gemini-1.5-flash",
    "gemini-1.5-pro",
    "gemini-pro",
    "gemini-2.0-flash",
    "gemini-2.0-pro",
    "gemini-2.0-flash-thinking",
}
_VALID_GEMINI_MODEL_RE = re.compile(
    r"^gemini-(?:2\.5|3(?:\.\d+)?|4)-[a-z0-9-]+$", re.IGNORECASE
)


class Settings(BaseSettings):
    gemini_api_key: str = ""
    gemini_model: str = DEFAULT_GEMINI_MODEL
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    google_cloud_project: str = ""
    google_application_credentials: str = ""
    vapi_api_key: str = ""
    vapi_assistant_id: str = ""
    vapi_phone_number_id: str = ""
    vapi_webhook_secret: str = ""
    frontend_url: str = "http://localhost:3000"
    backend_url: str = "http://localhost:8000"

    @field_validator("gemini_model", mode="before")
    @classmethod
    def sanitize_gemini_model(cls, value: str | None) -> str:
        if not value or not isinstance(value, str):
            return DEFAULT_GEMINI_MODEL
        cleaned = re.sub(r"^models/", "", value.strip(), flags=re.IGNORECASE).lower()
        if cleaned in _DEPRECATED_MODELS or not _VALID_GEMINI_MODEL_RE.match(cleaned):
            return DEFAULT_GEMINI_MODEL
        return cleaned

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
