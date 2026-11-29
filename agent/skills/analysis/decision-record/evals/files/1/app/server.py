from app.config import get_setting

def handle(request):
    limit = get_setting("rate_limit", 100)
    return {"ok": True, "limit": limit}
