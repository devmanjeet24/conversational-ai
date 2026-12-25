# AI-02: Conversational AI with Memory

A chat app that remembers. It keeps what matters from a conversation, searches your own documents by meaning, uses small tools when a question needs them, and shows how each answer was made.

## How an answer is made

| Step | What really happens |
|---|---|
| **MESSAGE** | The server checks the sign-in, the owner of the chat and the daily limit, then saves the message before any model is called. |
| **CONTEXT** | It puts together the persona, the recent messages and the chat's memory: Buffer, Summary, Entity, Knowledge Graph, or Hybrid (the last three together). Long chats lose messages from the middle, not the beginning or the end. |
| **LOOKUP** | Uploaded PDFs and text files are searched by meaning with embeddings and pgvector. Only pieces above a relevance threshold are used, and their sources are shown under the answer. |
| **REASON** | Gemini answers directly or asks for a tool: calculator, date and time, memory search or document search. The server checks and runs every tool, at most three per message. |
| **STREAM** | The answer reaches the browser piece by piece over Server-Sent Events (SSE). |
| **REMEMBER** | The turn is saved and the memory is updated. The screen says what was remembered, and names any part that failed. |

## Built with

React and Vite, FastAPI, SQLAlchemy, PostgreSQL (Neon) with pgvector, Alembic. Gemini writes the answers, calls the tools and makes the embeddings. Groq does the helper work: summaries, facts and message type.

The pipeline and the tool loop are written by hand in plain Python. LangChain is used only for its message types and model wrappers.

## Tested

More than 700 backend tests, 92 frontend unit tests and 280 browser tests.

## From the code

The streaming loop of the chat route (`backend/app/routers/messages.py`):

```python
async for token_chunk in token_stream:
    if isinstance(token_chunk, ToolEvent):  # a tool is starting or has finished: tell the page ("Using calculator...")
        yield f"data: {json.dumps({'type': 'tool', 'name': token_chunk.name, 'status': token_chunk.status, 'ok': token_chunk.ok})}\n\n"
        continue
    if not accumulated_tokens:
        used = (metadata.get("token_audit") or {}).get("total_used_tokens")
        kind = INTENT_LABELS.get(metadata.get("intent"), "")  # what kind of message it looked like: this is the Reason step's, not Lookup's
        sent = f"{used:,} tokens sent to the model" if used else "The model started answering"
        tools_ok, what = reason_text(trace)  # what REALLY happened: "Answered directly" or "Used: calculator"
        yield _stage("reason", f"{kind}. {what}. {sent}" if kind else f"{what}. {sent}", tools_ok)
    accumulated_tokens.append(token_chunk)
    yield f"data: {json.dumps({'type': 'token', 'token': token_chunk})}\n\n"
```
