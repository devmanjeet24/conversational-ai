"""PORTFOLIO_CARD.md says its code sample comes from the chat route. This keeps that true: if the route changes, the card must too."""
import re
from pathlib import Path
from textwrap import dedent, indent

from backend.app.core.config import settings
from backend.app.core.tools import TOOLS

ROOT = Path(__file__).resolve().parents[2]
CARD = (ROOT / "PORTFOLIO_CARD.md").read_text(encoding="utf-8")


def test_the_code_sample_is_in_the_chat_route_word_for_word():
    route = (ROOT / "backend/app/routers/messages.py").read_text(encoding="utf-8")
    samples = re.findall(r"```python\n(.*?)```", CARD, re.S)
    assert len(samples) == 1
    assert indent(dedent(samples[0]), " " * 8) in route  # only the outer indentation was taken off


def test_the_numbers_and_tool_names_on_the_card_are_the_real_ones():
    assert set(TOOLS) == {"calculator", "get_current_datetime", "search_memory", "search_knowledge_base"}
    assert "calculator, date and time, memory search or document search" in CARD
    assert settings.TOOL_MAX_CALLS == 3 and "at most three per message" in CARD
