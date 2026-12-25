from backend.app.routers.auth import router as auth_router
from backend.app.routers.conversations import router as conversations_router
from backend.app.routers.messages import router as messages_router
from backend.app.routers.memory import router as memory_router
from backend.app.routers.personas import router as personas_router
from backend.app.routers.search import router as search_router
from backend.app.routers.usage import router as usage_router
from backend.app.routers.attachments import router as attachments_router
from backend.app.routers.shared import router as shared_router
from backend.app.routers.user_memory import router as user_memory_router
from backend.app.routers.documents import router as documents_router

__all__ = [
    "auth_router",
    "conversations_router",
    "messages_router",
    "memory_router",
    "personas_router",
    "search_router",
    "usage_router",
    "attachments_router",
    "shared_router",
    "user_memory_router",
    "documents_router"
]
