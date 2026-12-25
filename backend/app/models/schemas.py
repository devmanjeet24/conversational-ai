from pydantic import BaseModel, BeforeValidator, Field, field_validator
from typing import Annotated, Literal, Optional, List, Dict, Any
from datetime import datetime

# Memory techniques the chat engine really implements. Anything else is rejected instead of silently acting as "buffer".
MemoryType = Annotated[
    Literal["buffer", "summary", "entity", "kg", "hybrid"],
    BeforeValidator(lambda v: v.strip().lower() if isinstance(v, str) else v),
]


def _not_blank(v: str) -> str:
    if not v.strip():
        raise ValueError("This field cannot be empty or only spaces.")
    return v


# ----------------- Persona Schemas -----------------
class PersonaBase(BaseModel):
    name: str = Field(..., example="General Assistant")
    avatar: str = Field(default="🤖", example="🤖")
    system_prompt: str = Field(..., example="You are a helpful AI assistant.")
    personality: str = Field(default="Helpful, friendly, precise")
    default_memory: str = Field(default="hybrid", example="hybrid")
    temperature: float = Field(default=0.7, ge=0.0, le=1.0)
    domain: str = Field(default="general", example="general")

# Strict rules apply to what users SEND. PersonaResponse stays loose so older rows can always be read back.
class PersonaCreate(PersonaBase):
    id: str = Field(..., pattern=r"^[A-Za-z0-9_-]{1,50}$", example="custom_assistant")
    name: str = Field(..., min_length=1, max_length=100, example="General Assistant")
    avatar: str = Field(default="🤖", max_length=50, example="🤖")
    system_prompt: str = Field(..., min_length=1, max_length=8000, example="You are a helpful AI assistant.")
    personality: str = Field(default="Helpful, friendly, precise", max_length=255)
    default_memory: MemoryType = Field(default="hybrid", example="hybrid")
    domain: str = Field(default="general", max_length=50, example="general")

    _not_blank = field_validator("name", "system_prompt")(_not_blank)

class PersonaResponse(PersonaBase):
    id: str
    is_builtin: bool
    usage_count: int
    created_at: datetime

    class Config:
        from_attributes = True


# ----------------- Message Schemas -----------------
MAX_MESSAGE_CHARS = 32_000  # about 8,000 tokens, the most the message box lets anyone send


class MessageCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=MAX_MESSAGE_CHARS, example="Hello, tell me about our project plans.")
    attachment_ids: List[str] = Field(default_factory=list, max_length=10)  # files uploaded first with POST /api/attachments
    timezone: Optional[str] = Field(None, max_length=64)  # the browser's IANA timezone (for the date tool); checked on the server, never trusted

    @field_validator("content")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Message cannot be empty or only spaces.")
        return v

class ShareStatus(BaseModel):
    shared: bool
    token: Optional[str] = None
    shared_at: Optional[datetime] = None


class FeedbackRequest(BaseModel):
    value: Optional[Literal["up", "down"]] = None  # null takes the thumb back


class AttachmentInfo(BaseModel):
    id: str
    filename: str
    kind: str
    mime: str
    size_bytes: int
    token_count: int = 0
    truncated: bool = False

    class Config:
        from_attributes = True


class DocumentInfo(BaseModel):
    id: str
    filename: str
    size_bytes: int
    status: str  # "processing" | "ready" | "failed"
    error: Optional[str] = None  # a plain sentence when status is "failed"
    chunk_count: int = 0
    can_retry: bool = False  # failed after its text was read: indexing can be tried again without a new upload
    created_at: datetime

    class Config:
        from_attributes = True


class DocumentList(BaseModel):
    documents: List[DocumentInfo]
    max_documents: int
    max_file_mb: int
    max_chunks: int
    available: bool = True  # False when this server has no vector database (the knowledge base is switched off)


class SourceInfo(BaseModel):
    document_id: str
    filename: str
    position: int
    snippet: str
    score: float


class ToolUse(BaseModel):
    name: str
    ok: bool


class MessageResponse(BaseModel):
    id: str
    conversation_id: str
    role: str
    content: str
    token_count: int
    created_at: datetime
    attachments: List[AttachmentInfo] = []
    feedback: Optional[str] = None
    sources: Optional[List[SourceInfo]] = None  # the document pieces a reply was based on (only replies that used the knowledge base)
    tools: Optional[List[ToolUse]] = None  # the tools a reply used, by name (only replies that used any)

    class Config:
        from_attributes = True


# ----------------- Conversation Schemas -----------------
class ConversationCreate(BaseModel):
    title: Optional[str] = Field(default="New Conversation", max_length=255)
    persona_id: str = Field(default="general_assistant", max_length=50)
    memory_type: Optional[MemoryType] = None  # left out: the persona's recommended memory, or "hybrid"
    memory_config: Optional[Dict[str, Any]] = None

class ConversationUpdate(BaseModel):
    title: Optional[str] = Field(default=None, max_length=255)
    persona_id: Optional[str] = Field(default=None, max_length=50)
    memory_type: Optional[MemoryType] = None
    is_pinned: Optional[bool] = None
    is_archived: Optional[bool] = None
    memory_config: Optional[Dict[str, Any]] = None

    @field_validator("title")
    @classmethod
    def title_not_blank(cls, v):
        if v is not None and not v.strip():
            raise ValueError("The title cannot be empty.")
        return v

class ConversationResponse(BaseModel):
    id: str
    title: str
    persona_id: str
    memory_type: str
    pre_switch_summary: Optional[str] = None
    memory_config: Optional[Dict[str, Any]] = None
    is_pinned: bool
    is_archived: bool
    created_at: datetime
    updated_at: datetime
    message_count: Optional[int] = 0
    # Only set by PATCH when a memory-type switch could not make its summary ("no_key" or "error"); the old summary is kept
    summary_failed: bool = False
    summary_failed_reason: Optional[str] = None

    class Config:
        from_attributes = True

class ConversationDetailResponse(ConversationResponse):
    messages: List[MessageResponse] = []
    persona: Optional[PersonaResponse] = None


# ----------------- Memory Schemas -----------------
class EntityCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=150, example="Gemini 2.0")
    entity_type: str = Field(default="technology", min_length=1, max_length=50, example="technology")
    description: str = Field(..., min_length=1, max_length=2000, example="High-performance multimodal generative model from Google")
    is_global: bool = Field(default=False)

class EntityHistoryResponse(BaseModel):
    id: int
    version: int
    description_snapshot: str
    source_message_id: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True

class EntityResponse(BaseModel):
    id: int
    conversation_id: Optional[str] = None
    name: str
    entity_type: str
    description: str
    message_count: int
    is_global: bool
    last_updated: datetime
    history: List[EntityHistoryResponse] = []

    class Config:
        from_attributes = True

class UserFactResponse(BaseModel):
    id: int
    key: str
    value: str
    text: str
    status: str  # "active" | "earlier"
    replaced_by: Optional[int] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True

class UserMemoryResponse(BaseModel):
    facts: List[UserFactResponse]  # newest first; the panel splits them into active and earlier
    max_active: int
    prompt_max_facts: int

class KGTripleCreate(BaseModel):
    subject: str = Field(..., min_length=1, max_length=150, example="Alice")
    predicate: str = Field(..., min_length=1, max_length=100, example="manages")
    object: str = Field(..., min_length=1, max_length=200, example="Project Gemini")

class KGTripleResponse(BaseModel):
    id: int
    conversation_id: str
    subject: str
    predicate: str
    object: str
    source_message_id: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True

class GraphNode(BaseModel):
    id: str
    label: str
    type: str = "concept"

class GraphLink(BaseModel):
    source: str
    target: str
    label: str

class GraphResponse(BaseModel):
    nodes: List[GraphNode]
    links: List[GraphLink]


class SummaryResponse(BaseModel):
    conversation_id: str
    summary_text: str
    last_summarized_message_id: Optional[str] = None
    updated_at: datetime

    class Config:
        from_attributes = True

class TokenUsageResponse(BaseModel):
    conversation_id: str
    total_budget: int = 4000
    system_prompt_tokens: int
    memory_tokens: int
    recent_messages_tokens: int
    generation_reserved_tokens: int
    total_used_tokens: int
    percentage_used: float
    is_warning: bool


# ----------------- Auth Schemas -----------------
EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"

class RegisterRequest(BaseModel):
    email: str = Field(..., pattern=EMAIL_PATTERN, max_length=255, example="you@example.com")
    password: str = Field(..., min_length=8, max_length=128)
    name: str = Field(default="", max_length=150)

class UpdateProfileRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)

class AvatarRequest(BaseModel):
    # A small square image as a data URL, cropped in the browser (max ~150 KB)
    image: str = Field(..., max_length=200_000)

class LoginRequest(BaseModel):
    email: str = Field(..., max_length=255)
    password: str = Field(..., max_length=128)

class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., max_length=255)

class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=10, max_length=200)
    password: str = Field(..., min_length=8, max_length=128)

class VerifyEmailRequest(BaseModel):
    token: str = Field(..., min_length=10, max_length=200)

class NoticeResponse(BaseModel):
    message: str

class GoogleLoginRequest(BaseModel):
    credential: str = Field(..., min_length=10, description="Google ID token from Google Sign-In")

class UserResponse(BaseModel):
    id: str
    email: str
    name: str
    avatar_url: Optional[str] = None
    has_password: bool = False
    has_google: bool = False
    email_verified: bool = True
    needs_verification: bool = False  # the server requires a verified email and this account has not verified yet

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse
