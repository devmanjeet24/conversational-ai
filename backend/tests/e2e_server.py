"""The backend the browser tests talk to: the real app on a throw-away SQLite file, with a fake model in place of Gemini.

    DATABASE_URL=sqlite:////tmp/x.db python -m backend.tests.e2e_server        (scripts/test.sh e2e does this)

No key is read for chat or embeddings and nothing is sent anywhere, so every run gives the same answers. The model
  * asks for the calculator when a message holds "12.5% of 84000", and for the date tool for "what day is it",
  * answers "Your dog is <name>." only if the prompt it was given really contains that fact (proof that Context worked),
  * answers "The code word is <word>." when an attached file (or the message) holds that sentence,
  * otherwise repeats the question back.
A message containing one of the FAIL words below makes that one step fail, to show what the screen says then.
"""
import asyncio
import os
import re

if not os.environ.get("DATABASE_URL", "").startswith("sqlite:"):
    raise SystemExit("e2e_server only runs on a throw-away SQLite database (set DATABASE_URL=sqlite:///...)")
os.environ["GEMINI_API_KEY"] = ""  # set before the app is imported: backend/.env never overrides these
os.environ["GROQ_API_KEY"] = ""

import uvicorn  # noqa: E402
from langchain_core.messages import AIMessageChunk, HumanMessage, ToolMessage  # noqa: E402

from backend.app.core.config import settings  # noqa: E402
from backend.app.llm.client import llm_client  # noqa: E402
from backend.app.llm.embeddings import EmbeddingError, embedder  # noqa: E402
from backend.app.main import app  # noqa: E402
from backend.app.memory.manager import memory_manager  # noqa: E402
from backend.app.routers import messages as messages_route  # noqa: E402
from backend.tests.rag_helpers import fake_embed  # noqa: E402

FAIL_MESSAGE, FAIL_CONTEXT, FAIL_LOOKUP, FAIL_REASON, FAIL_STREAM, FAIL_REMEMBER, FAIL_TOOL = (
    "[fail message]", "[fail context]", "[fail lookup]", "[fail model]", "[fail midway]", "[fail remember]", "[fail tool]")


def _text(message) -> str:
    content = message.content
    if isinstance(content, str):
        return content
    return " ".join(p.get("text", "") for p in content if isinstance(p, dict))


class FakeModel:
    def __init__(self, bound=False):
        self.bound = bound

    def bind_tools(self, specs, **kwargs):
        return FakeModel(bound=True)

    async def astream(self, messages):
        asked = _text([m for m in messages if isinstance(m, HumanMessage)][-1])
        system = _text(messages[0])
        results = [m for m in messages if isinstance(m, ToolMessage)]
        if FAIL_REASON in asked:
            raise RuntimeError("fake model failure")

        call = None
        if self.bound and not results:
            if FAIL_TOOL in asked:
                call = ("calculator", '{"expression": "1/0"}')
            elif "12.5% of 84000" in asked:
                call = ("calculator", '{"expression": "0.125*84000"}')
            elif "what day is it" in asked.lower():
                call = ("get_current_datetime", "{}")
        if call:
            yield AIMessageChunk(content="", tool_call_chunks=[{"name": call[0], "args": call[1], "id": "call_1", "index": 0}])
            return

        dog = re.search(r"[Dd]og(?:'s name)? is (?:named )?([A-Z][a-z]+)", system)
        code = re.search(r"code word is (\w+)", asked)
        if results:
            found = re.search(r"<<<RESULT>>>\n(.*?)\n<<<END RESULT>>>", _text(results[-1]), re.S)
            answer = f"The tool said: {found.group(1) if found else 'nothing'}"
            if "my dog" in asked.lower() and dog:
                answer += f" Your dog is {dog.group(1)}."
        elif code:
            answer = f"The code word is {code.group(1)}."
        elif "what is my dog" in asked.lower():
            answer = f"Your dog is {dog.group(1)}." if dog else "I do not know your dog's name."
        else:
            answer = f"You asked: {asked[:200]}"
        for i, word in enumerate(answer.split(" ")):
            await asyncio.sleep(0.02)
            yield AIMessageChunk(content=word + " ")
            if i == 1 and FAIL_STREAM in asked:
                raise RuntimeError("fake failure in the middle of the answer")


async def _embed_documents(texts):
    return [fake_embed(t) for t in texts]


async def _embed_query(text):
    if FAIL_LOOKUP in text:
        raise EmbeddingError("busy")
    return fake_embed(text)


def _break(owner, name, word, argument):
    """Replace owner.name with a version that fails when its `argument` (position, keyword) holds `word`."""
    real = getattr(owner, name)
    position, keyword = argument

    def check(args, kwargs):
        value = kwargs.get(keyword, args[position] if len(args) > position else "")
        if word in (value or ""):
            raise RuntimeError(f"fake failure: {name}")

    if asyncio.iscoroutinefunction(real):
        async def broken(*args, **kwargs):
            check(args, kwargs)
            return await real(*args, **kwargs)
    else:
        def broken(*args, **kwargs):
            check(args, kwargs)
            return real(*args, **kwargs)
    setattr(owner, name, broken)


llm_client.get_primary_llm = lambda temperature=0.7: FakeModel()
settings.GEMINI_API_KEY = "fake-key-for-browser-tests"  # only so documents can be uploaded; the embedder below is fake
embedder.embed_documents = _embed_documents
embedder.embed_query = _embed_query
_break(messages_route, "save_user_message", FAIL_MESSAGE, (1, "content"))
_break(memory_manager, "get_context", FAIL_CONTEXT, (1, "current_query"))
_break(memory_manager, "update", FAIL_REMEMBER, (1, "user_message"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
