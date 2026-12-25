import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Column, String, Text, Integer, Float, Boolean, 
    DateTime, ForeignKey, JSON, Index, LargeBinary
)
from sqlalchemy.orm import relationship, deferred
from backend.app.core.database import Base
from backend.app.core.config import settings
from backend.app.core.vectors import Vector

# Global Helper: Generates unique UUID keys across all memory tables and messages
def generate_uuid() -> str:
    return str(uuid.uuid4())

# Global Helper: Provides timezone-aware UTC timestamps for memory versioning and ordering
def get_utc_now() -> datetime:
    return datetime.now(timezone.utc)


# Auth: Registered user (email/password and/or Google account)
class User(Base):
    """
    Application user. password_hash is NULL for Google-only accounts;
    google_sub is NULL for email/password-only accounts (both can be set after linking).
    """
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    email = Column(String(255), nullable=False, unique=True, index=True)
    name = Column(String(150), nullable=False, default="")
    password_hash = Column(String(255), nullable=True)
    google_sub = Column(String(64), nullable=True, unique=True, index=True)
    avatar_url = Column(String(500), nullable=True)  # Google profile photo URL
    avatar_data = Column(Text, nullable=True)  # uploaded photo as a data URL (wins over avatar_url)
    # Goes up by one when the password is reset. Every login token carries the number it was issued with, so all
    # sessions opened before the reset stop working.
    token_version = Column(Integer, nullable=False, default=0, server_default="0")
    # When the owner proved the email address (opened the link we sent, signed in with Google, or reset the password by email).
    # NULL = not proven yet. Accounts that existed before this column were marked verified when it was added.
    email_verified_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=get_utc_now, nullable=False)


# A file or image sent with a message. It is uploaded first (message_id empty = waiting for its message), then linked when the message
# is sent. Text and PDF files keep only the extracted text; images keep their bytes (so the reader can see them again).
class Attachment(Base):
    __tablename__ = "attachments"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    message_id = Column(String(36), ForeignKey("messages.id", ondelete="CASCADE"), nullable=True, index=True)
    filename = Column(String(255), nullable=False)
    mime = Column(String(100), nullable=False)
    kind = Column(String(10), nullable=False)  # "text" (text, code, PDF) | "image"
    size_bytes = Column(Integer, nullable=False, default=0)
    token_count = Column(Integer, nullable=False, default=0)  # of the extracted text
    truncated = Column(Boolean, nullable=False, default=False)  # the AI is given only the first part of a long file
    extracted_text = deferred(Column(Text, nullable=True))  # deferred: message lists do not load file contents
    data = deferred(Column(LargeBinary, nullable=True))
    created_at = Column(DateTime(timezone=True), default=get_utc_now, nullable=False)


# Usage: one row per AI call (kind chat / extract / summary / intent, with its tokens) and one per answered message (kind
# "message", no tokens: it is what the daily limit counts). Kept after a chat is deleted, so deleting chats cannot reset the limit.
class UsageEvent(Base):
    __tablename__ = "usage_events"
    __table_args__ = (Index("ix_usage_user_time", "user_id", "created_at"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    conversation_id = Column(String(36), nullable=True)
    kind = Column(String(20), nullable=False)
    provider = Column(String(20), nullable=False, default="")  # gemini | groq
    model = Column(String(80), nullable=False, default="")
    input_tokens = Column(Integer, nullable=False, default=0)
    output_tokens = Column(Integer, nullable=False, default=0)
    estimated = Column(Boolean, nullable=False, default=False)  # True when the provider gave no count and the app counted
    created_at = Column(DateTime(timezone=True), default=get_utc_now, nullable=False)


# Auth: a one-time link token (for now: password reset). Only the SHA-256 of the token is stored, never the token itself.
class AuthToken(Base):
    __tablename__ = "auth_tokens"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    purpose = Column(String(20), nullable=False)  # "reset" | "verify"
    token_hash = Column(String(64), nullable=False, unique=True, index=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=get_utc_now, nullable=False)


# Memory Technique: Central Orchestrator — stores active memory_type (buffer, summary, entity, kg) and auto-switching state
class Conversation(Base):
    """
    Tracks a chat session.
    Stores the active persona, memory strategy (buffer, summary, entity, kg),
    and user customization options.
    """
    __tablename__ = "conversations"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    title = Column(String(255), nullable=False, default="New Conversation")
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    persona_id = Column(String(50), ForeignKey("personas.id"), nullable=False, default="general_assistant")
    # Read-only share link: while share_token is set, anyone who knows it can read this chat's messages (see routers/shared.py)
    share_token = Column(String(64), nullable=True, unique=True, index=True)
    shared_at = Column(DateTime(timezone=True), nullable=True)
    memory_type = Column(String(50), nullable=False, default="hybrid")  # buffer, summary, entity, kg
    pre_switch_summary = Column(Text, nullable=True, default=None)  # Stores summary of past messages when user switches memory type mid-conversation
    memory_config = Column(JSON, nullable=True, default=lambda: {
        "summary_interval": 5,
        "max_buffer_size": 20,
        "max_entity_store_size": 50
    })
    is_pinned = Column(Boolean, default=False, nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=get_utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=get_utc_now, onupdate=get_utc_now, nullable=False)

    # Relationships (Cascades ensure clean deletion)
    messages = relationship("Message", back_populates="conversation", cascade="all, delete-orphan", order_by="Message.created_at")
    entities = relationship("Entity", back_populates="conversation", cascade="all, delete-orphan")
    kg_triples = relationship("KGTriple", back_populates="conversation", cascade="all, delete-orphan")
    summary = relationship("ConversationSummary", back_populates="conversation", uselist=False, cascade="all, delete-orphan")
    persona = relationship("Persona", back_populates="conversations")


# Memory Technique: Buffer Memory (stores verbatim dialogue turns) & Smart Middle-Truncation (via has_entity_definition)
class Message(Base):
    """
    Stores each message turn in a conversation verbatim.
    Includes token count and an entity protection flag for Smart Middle-Truncation.
    """
    __tablename__ = "messages"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    conversation_id = Column(String(36), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(20), nullable=False)  # 'user', 'assistant', 'system'
    content = Column(Text, nullable=False)
    token_count = Column(Integer, nullable=False, default=0)
    has_entity_definition = Column(Boolean, default=False, nullable=False)  # Never middle-truncated if True
    feedback = Column(String(4), nullable=True)  # the reader's thumb on a reply: "up", "down" or NULL
    sources = Column(JSON, nullable=True)  # for a reply that used the knowledge base: [{document_id, filename, position, snippet, score}]
    tools = Column(JSON, nullable=True)  # for a reply that used tools: [{name, ok}] (names only, never arguments or results)
    created_at = Column(DateTime(timezone=True), default=get_utc_now, nullable=False)

    # Relationship
    conversation = relationship("Conversation", back_populates="messages")
    attachments = relationship("Attachment", cascade="all, delete", order_by="Attachment.created_at", lazy="selectin")


# Memory Technique: Entity Memory (dynamic fact store for people, projects, dates) & Cross-Session Memory (via is_global)
class Entity(Base):
    """
    Entity Memory Store:
    Tracks facts learned about people, organizations, projects, technologies, and dates.
    """
    __tablename__ = "entities"

    id = Column(Integer, primary_key=True, autoincrement=True)
    conversation_id = Column(String(36), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=True, index=True)
    name = Column(String(150), nullable=False, index=True)
    entity_type = Column(String(50), nullable=False, default="other")  # person, organization, project, technology, date, concept
    description = Column(Text, nullable=False)
    message_count = Column(Integer, default=1, nullable=False)
    is_global = Column(Boolean, default=False, nullable=False)  # For cross-session memory
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)  # owner (scopes global entities)
    last_updated = Column(DateTime(timezone=True), default=get_utc_now, onupdate=get_utc_now, nullable=False)

    # Relationships
    conversation = relationship("Conversation", back_populates="entities")
    history = relationship("EntityHistory", back_populates="entity", cascade="all, delete-orphan", order_by="EntityHistory.version")


# Memory Technique: "About you" (user-level memory). Stable personal facts (name, pets, city, tastes) that belong to the PERSON, not to
# one chat: they are read in every chat of that user. One row per fact. A fact that changes ("I moved to Mumbai") is not edited:
# the old row becomes status "earlier" and points at the new one, so the AI only ever sees what is true now.
class UserFact(Base):
    __tablename__ = "user_facts"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    key = Column(String(60), nullable=False, index=True)  # what the fact is about, e.g. "lives_in", "dog_name": the same key means "replace"
    value = Column(String(100), nullable=False)  # e.g. "Mumbai"
    text = Column(String(120), nullable=False)  # the line shown to the person and the AI, e.g. "Lives in Mumbai"
    status = Column(String(10), nullable=False, default="active")  # "active" | "earlier" (replaced or no longer true; never sent to the AI)
    replaced_by = Column(Integer, nullable=True)  # id of the row that replaced this one
    source_message_id = Column(String(36), ForeignKey("messages.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=get_utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=get_utc_now, onupdate=get_utc_now, nullable=False)

    __table_args__ = (Index("ix_user_facts_user_status", "user_id", "status"),)


# Knowledge base: a document the person uploaded (searched by meaning at question time) and its pieces.
# Both tables carry user_id, so a search is filtered by owner inside the database query itself, and deleting a document
# or the account deletes the pieces too.
class Document(Base):
    __tablename__ = "documents"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    filename = Column(String(255), nullable=False)
    mime = Column(String(100), nullable=False, default="")
    size_bytes = Column(Integer, nullable=False, default=0)
    status = Column(String(12), nullable=False, default="processing")  # "processing" | "ready" | "failed"
    error = Column(String(200), nullable=True)  # a fixed plain sentence when status is "failed", never provider error text
    chunk_count = Column(Integer, nullable=False, default=0)  # pieces saved. On a failed document: > 0 means the text was read, so it can be retried
    content_hash = Column(String(64), nullable=True)  # SHA-256 of the file, to notice the same file again (NULL on documents from before this existed)
    created_at = Column(DateTime(timezone=True), default=get_utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=get_utc_now, onupdate=get_utc_now, nullable=False)

    @property
    def can_retry(self) -> bool:
        return self.status == "failed" and (self.chunk_count or 0) > 0

    chunks = relationship("DocumentChunk", back_populates="document", cascade="all, delete-orphan")  # the ORM deletes the pieces itself, so it also works where the database does not enforce foreign keys (SQLite)


class DocumentChunk(Base):
    __tablename__ = "document_chunks"
    __table_args__ = (
        Index("ix_chunks_document_position", "document_id", "position"),
        # pgvector's fast nearest-neighbour index. PostgreSQL only: SQLite (the tests) searches in Python
        Index("ix_chunks_embedding_hnsw", "embedding", postgresql_using="hnsw", postgresql_ops={"embedding": "vector_cosine_ops"}).ddl_if(dialect="postgresql"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    document_id = Column(String(36), ForeignKey("documents.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    position = Column(Integer, nullable=False, default=0)  # the piece's place in the document, from 0
    text = Column(Text, nullable=False)
    token_count = Column(Integer, nullable=False, default=0)
    embedding = Column(Vector(settings.EMBED_DIM), nullable=True)  # NULL until the piece has been embedded

    document = relationship("Document", back_populates="chunks")


# Memory Technique: Entity Memory Evolution Timeline (records fact snapshots v1 -> v2 as dialogue progresses)
class EntityHistory(Base):
    """
    Entity Evolution Timeline:
    Records version snapshots (v1 -> v2 -> v3) of how an entity's description
    evolved as new facts were revealed across the conversation.
    """
    __tablename__ = "entity_history"

    id = Column(Integer, primary_key=True, autoincrement=True)
    entity_id = Column(Integer, ForeignKey("entities.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, nullable=False, default=1)
    description_snapshot = Column(Text, nullable=False)
    source_message_id = Column(String(36), ForeignKey("messages.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=get_utc_now, nullable=False)

    # Relationship
    entity = relationship("Entity", back_populates="history")


# Memory Technique: Knowledge Graph Memory (extracts and stores Subject-Predicate-Object relationship triples)
class KGTriple(Base):
    """
    Knowledge Graph Triples:
    Stores (Subject, Predicate, Object) relational facts extracted from conversations.
    Powers the interactive force-directed graph visualization in the UI.
    """
    __tablename__ = "kg_triples"

    id = Column(Integer, primary_key=True, autoincrement=True)
    conversation_id = Column(String(36), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False, index=True)
    subject = Column(String(150), nullable=False, index=True)
    predicate = Column(String(100), nullable=False, index=True)
    object = Column(String(200), nullable=False, index=True)
    source_message_id = Column(String(36), ForeignKey("messages.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=get_utc_now, nullable=False)

    # Relationship
    conversation = relationship("Conversation", back_populates="kg_triples")


# Memory Technique: Summary Memory (stores LLM-condensed macro-summary updated periodically every N turns)
class ConversationSummary(Base):
    """
    Summary Memory:
    Stores the running condensed summary paragraph updated periodically by the Utility LLM.
    """
    __tablename__ = "conversation_summaries"

    id = Column(Integer, primary_key=True, autoincrement=True)
    conversation_id = Column(String(36), ForeignKey("conversations.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    summary_text = Column(Text, nullable=False)
    last_summarized_message_id = Column(String(36), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=get_utc_now, onupdate=get_utc_now, nullable=False)

    # Relationship
    conversation = relationship("Conversation", back_populates="summary")


# Memory Technique: Persona-Memory Pairing (maps each persona to its recommended memory strategy)
class Persona(Base):
    """
    Chatbot Personas:
    Pre-configured or user-created AI personalities with custom system prompts,
    recommended memory strategies, and temperature settings.
    """
    __tablename__ = "personas"

    id = Column(String(50), primary_key=True)  # e.g., "general_assistant", "code_helper"
    name = Column(String(100), nullable=False)
    avatar = Column(String(50), nullable=False, default="🤖")
    system_prompt = Column(Text, nullable=False)
    personality = Column(String(255), nullable=False)
    default_memory = Column(String(50), nullable=False, default="hybrid")  # recommended memory strategy
    temperature = Column(Float, nullable=False, default=0.7)
    domain = Column(String(50), nullable=False, default="general")  # general, technical, creative, business, educational
    is_builtin = Column(Boolean, default=False, nullable=False)
    owner_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)  # NULL for built-in personas
    usage_count = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), default=get_utc_now, nullable=False)

    # Relationship
    conversations = relationship("Conversation", back_populates="persona")
