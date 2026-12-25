import os
from pathlib import Path
from dotenv import load_dotenv

# Automatically locate the backend root directory and load .env
BASE_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(BASE_DIR / ".env")

class Settings:
    """
    Central Configuration for the Application.
    Loads values from .env with production-grade sensible defaults.
    """
    PROJECT_NAME: str = "Conversational AI Platform"
    VERSION: str = "1.0.0"
    
    # Server configuration
    HOST: str = os.getenv("HOST", "0.0.0.0")
    PORT: int = int(os.getenv("PORT", "8000"))
    DEBUG: bool = os.getenv("DEBUG", "False").lower() in ("true", "1", "t")
    
    # Database URL: Pure PostgreSQL
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL", 
        "postgresql://postgres:postgres@localhost:5432/conversational_ai"
    )
    
    # Primary LLM: Google Gemini (Chat Streaming)
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    
    # Secondary Utility LLM: Groq (Extraction, Summaries, KG)
    GROQ_API_KEY: str = os.getenv("GROQ_API_KEY", "")
    GROQ_MODEL: str = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")
    
    # New accounts allowed per address per hour (0 = no limit). Off while DEBUG is on so local tests can create many users.
    REGISTER_RATE_LIMIT: int = int(os.getenv("REGISTER_RATE_LIMIT_PER_HOUR", "0" if DEBUG else "20"))

    # Password reset: how the reset email is delivered and where its link points.
    #   EMAIL_BACKEND=console  (default) no email is sent; with DEBUG on, the message (with the link) is printed in the server console
    #   EMAIL_BACKEND=resend   real email through Resend's HTTPS API (needs RESEND_API_KEY and EMAIL_FROM). Works on hosts that block SMTP.
    #   EMAIL_BACKEND=smtp     real email through any SMTP server (needs SMTP_HOST, EMAIL_FROM, usually SMTP_USER and SMTP_PASSWORD)
    #   EMAIL_BACKEND=memory   tests only: messages are kept in a list
    EMAIL_BACKEND: str = os.getenv("EMAIL_BACKEND", "console").lower()
    EMAIL_FROM: str = os.getenv("EMAIL_FROM", "")  # e.g. "Conversational AI <no-reply@yourdomain.com>"
    RESEND_API_KEY: str = os.getenv("RESEND_API_KEY", "")
    SMTP_HOST: str = os.getenv("SMTP_HOST", "")
    SMTP_PORT: int = int(os.getenv("SMTP_PORT", "587"))
    SMTP_USER: str = os.getenv("SMTP_USER", "")
    SMTP_PASSWORD: str = os.getenv("SMTP_PASSWORD", "")
    SMTP_SECURITY: str = os.getenv("SMTP_SECURITY", "starttls").lower()  # starttls (port 587) | ssl (port 465) | none
    EMAIL_TIMEOUT_SECONDS: int = int(os.getenv("EMAIL_TIMEOUT_SECONDS", "10"))
    FRONTEND_URL: str = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")
    RESET_TOKEN_MINUTES: int = int(os.getenv("RESET_TOKEN_MINUTES", "30"))
    # "Forgot password" requests allowed per address per hour (0 = no limit). Off while DEBUG is on.
    FORGOT_RATE_LIMIT: int = int(os.getenv("FORGOT_RATE_LIMIT_PER_HOUR", "0" if DEBUG else "5"))

    # Email verification: a new account must open the link sent to its email before it can use the app.
    #   auto (default)  required when real email is set up (EMAIL_BACKEND=resend or smtp), not required otherwise, so local
    #                   development never locks you out
    #   true / false    force it on or off
    REQUIRE_EMAIL_VERIFICATION: str = os.getenv("REQUIRE_EMAIL_VERIFICATION", "auto").lower()
    VERIFY_TOKEN_HOURS: int = int(os.getenv("VERIFY_TOKEN_HOURS", "24"))
    # "Send the verification email again" requests allowed per account per hour (0 = no limit). Off while DEBUG is on.
    VERIFY_RESEND_LIMIT: int = int(os.getenv("VERIFY_RESEND_LIMIT_PER_HOUR", "0" if DEBUG else "5"))

    # Attachments (files and images in a chat message)
    MAX_ATTACHMENT_BYTES: int = int(os.getenv("MAX_ATTACHMENT_MB", "5")) * 1024 * 1024
    MAX_ATTACHMENTS_PER_MESSAGE: int = int(os.getenv("MAX_ATTACHMENTS_PER_MESSAGE", "3"))

    # Knowledge base (documents the person uploads, searched by meaning). EMBED_DIM is the size of the vector column in the database:
    # changing it means every document must be indexed again, so the startup checks it matches the table.
    EMBED_MODEL: str = os.getenv("EMBED_MODEL", "gemini-embedding-001")
    EMBED_DIM: int = int(os.getenv("EMBED_DIM", "768"))
    EMBED_BATCH: int = int(os.getenv("EMBED_BATCH", "50"))  # pieces sent to the embedding service in one request
    EMBED_QUERY_TIMEOUT: float = float(os.getenv("EMBED_QUERY_TIMEOUT", "8"))  # seconds the chat waits to embed a question
    EMBED_BATCH_TIMEOUT: float = float(os.getenv("EMBED_BATCH_TIMEOUT", "30"))  # seconds for one batch while a document is indexed
    EMBED_RATE_LIMIT_ATTEMPTS: int = int(os.getenv("EMBED_RATE_LIMIT_ATTEMPTS", "4"))  # tries for one batch when the service says "too many requests"
    EMBED_PRICE_INPUT: float = float(os.getenv("EMBED_PRICE_INPUT_PER_M", "0.15"))  # USD per million tokens, for the usage estimate only: check Google's price page
    RAG_MAX_FILE_BYTES: int = int(os.getenv("RAG_MAX_FILE_MB", "10")) * 1024 * 1024  # one knowledge-base file
    RAG_MAX_DOCUMENTS: int = int(os.getenv("RAG_MAX_DOCUMENTS", "20"))  # per account
    RAG_MAX_CHUNKS: int = int(os.getenv("RAG_MAX_CHUNKS", "500"))  # pieces in one document (about 250,000 tokens)
    RAG_MAX_PROCESSING: int = int(os.getenv("RAG_MAX_PROCESSING", "3"))  # documents being indexed at the same time, per account
    RAG_TOP_K: int = int(os.getenv("RAG_TOP_K", "4"))  # at most this many pieces are brought to a question
    RAG_MIN_SCORE: float = float(os.getenv("RAG_MIN_SCORE", "0.55"))  # cosine similarity (0..1) a piece needs to count as relevant; tune on real documents
    RAG_MAX_TOKENS: int = int(os.getenv("RAG_MAX_TOKENS", "1200"))  # all retrieved pieces together, so documents never crowd out the chat

    # Tool calling (the REASON step): the model may ask the server to run a small tool, a few times per message at most
    TOOLS_ENABLED: bool = os.getenv("TOOLS_ENABLED", "true").strip().lower() not in ("0", "false", "no", "off")  # the kill switch: false = the model never gets tools
    TOOL_MAX_CALLS: int = int(os.getenv("TOOL_MAX_CALLS", "3"))  # tool calls per message, all rounds together; then the model must answer
    TOOL_PHASE_SECONDS: float = float(os.getenv("TOOL_PHASE_SECONDS", "25"))  # the whole tool phase of one message
    TOOL_DEFAULT_TIMEZONE: str = os.getenv("TOOL_DEFAULT_TIMEZONE", "Asia/Kolkata")  # used when the browser sends none, or a name we do not know
    RAG_CHUNK_TOKENS: int = int(os.getenv("RAG_CHUNK_TOKENS", "500"))  # target size of one piece of a document
    RAG_CHUNK_OVERLAP: int = int(os.getenv("RAG_CHUNK_OVERLAP", "80"))  # the end of one piece is repeated at the start of the next
    # How much of a file's text the AI reads in one message (the rest is cut and the reader is told). Gemini takes far more than the
    # 4,000-token chat budget, but every token is billed, so this keeps one upload from costing a lot.
    ATTACHMENT_MAX_TOKENS: int = int(os.getenv("ATTACHMENT_MAX_TOKENS", "8000"))
    # How much of a file's text the memory (entities, facts) is allowed to learn from
    ATTACHMENT_MEMORY_TOKENS: int = int(os.getenv("ATTACHMENT_MEMORY_TOKENS", "1200"))

    # Usage: how many chat messages one account may send in any 24 hours (0 = no limit)
    DAILY_MESSAGE_LIMIT: int = int(os.getenv("DAILY_MESSAGE_LIMIT", "200"))
    # What the AI providers charge, in US dollars per 1 million tokens. Used only for the cost ESTIMATE on the Usage page:
    # set these to the real rates of the models you use (see your Google AI / Groq pricing pages).
    GEMINI_PRICE_INPUT: float = float(os.getenv("GEMINI_PRICE_INPUT_PER_M", "0.30"))
    GEMINI_PRICE_OUTPUT: float = float(os.getenv("GEMINI_PRICE_OUTPUT_PER_M", "2.50"))
    GROQ_PRICE_INPUT: float = float(os.getenv("GROQ_PRICE_INPUT_PER_M", "0.075"))
    GROQ_PRICE_OUTPUT: float = float(os.getenv("GROQ_PRICE_OUTPUT_PER_M", "0.30"))

    # Auth: JWT signing + Google Sign-In
    JWT_SECRET_KEY: str = os.getenv("JWT_SECRET_KEY", "")
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = int(os.getenv("JWT_EXPIRE_MINUTES", "10080"))  # 7 days
    GOOGLE_CLIENT_ID: str = os.getenv("GOOGLE_CLIENT_ID", "")

    # The login cookie (httpOnly: the page's JavaScript cannot read it). SameSite: "lax" when the site and the API share a domain (also
    # local development); "none" (needs https) when they are on different domains. COOKIE_SECURE: auto = on unless DEBUG.
    COOKIE_SAMESITE: str = os.getenv("COOKIE_SAMESITE", "lax").strip().lower()
    COOKIE_SECURE: str = os.getenv("COOKIE_SECURE", "auto").strip().lower()

    # How long a chat reply may wait for the "what kind of message is this?" helper before it carries on with simple rules (seconds)
    INTENT_TIMEOUT_SECONDS: float = float(os.getenv("INTENT_TIMEOUT_SECONDS", "2"))

    # CORS: comma-separated list of allowed frontend origins. The default allows only the local dev frontends;
    # set CORS_ORIGINS to your real site (e.g. https://app.example.com) in production. "*" allows every website.
    CORS_ORIGINS: list = [
        o.strip() for o in os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173"
        ).split(",") if o.strip()
    ]

    # Context Window Budget Allocation (Total: 4,000 tokens)
    TOTAL_TOKEN_BUDGET: int = 4000
    SYSTEM_PROMPT_BUDGET: int = 500       # Persona instructions
    MEMORY_BUDGET: int = 1000              # Summary + Entities + KG triples
    RECENT_MESSAGES_BUDGET: int = 1500     # Recent verbatim dialogue turns
    GENERATION_BUDGET: int = 1000          # Output buffer for response (only the share shown in the token audit)
    # The real cap on one Gemini reply, sent to the model. It is much bigger than GENERATION_BUDGET on purpose: Gemini counts its
    # hidden "thinking" tokens in this limit, so a small number would cut answers off. Set MAX_OUTPUT_TOKENS in the environment to change it.
    MAX_OUTPUT_TOKENS: int = int(os.getenv("MAX_OUTPUT_TOKENS", "8192"))
    
    # Memory Thresholds
    DEFAULT_SUMMARY_INTERVAL: int = 5      # Condense every 5 messages

settings = Settings()
