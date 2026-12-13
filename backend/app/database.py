from typing import Optional
from supabase import Client, create_client
from app.config import settings

_supabase_client: Optional[Client] = None


def get_supabase() -> Optional[Client]:
    global _supabase_client
    if _supabase_client is None and settings.supabase_url and settings.supabase_service_role_key:
        _supabase_client = create_client(
            settings.supabase_url,
            settings.supabase_service_role_key,
        )
    return _supabase_client
