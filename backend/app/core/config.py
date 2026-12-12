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
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    
    # Secondary Utility LLM: Groq (Extraction, Summaries, KG)
    GROQ_API_KEY: str = os.getenv("GROQ_API_KEY", "")
    GROQ_MODEL: str = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")
    
    # Auth: JWT signing + Google Sign-In
    JWT_SECRET_KEY: str = os.getenv("JWT_SECRET_KEY", "")
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = int(os.getenv("JWT_EXPIRE_MINUTES", "10080"))  # 7 days
    GOOGLE_CLIENT_ID: str = os.getenv("GOOGLE_CLIENT_ID", "")

    # CORS: comma-separated list of allowed frontend origins ("*" = allow all)
    CORS_ORIGINS: list = [
        o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",") if o.strip()
    ]

    # Context Window Budget Allocation (Total: 4,000 tokens)
    TOTAL_TOKEN_BUDGET: int = 4000
    SYSTEM_PROMPT_BUDGET: int = 500       # Persona instructions
    MEMORY_BUDGET: int = 1000              # Summary + Entities + KG triples
    RECENT_MESSAGES_BUDGET: int = 1500     # Recent verbatim dialogue turns
    GENERATION_BUDGET: int = 1000          # Output buffer for response
    
    # Memory Thresholds
    DEFAULT_SUMMARY_INTERVAL: int = 5      # Condense every 5 messages
    AUTO_SWITCH_THRESHOLD: int = 15        # Auto-switch from Buffer to Hybrid after 15 msgs

settings = Settings()
