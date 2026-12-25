# AI-02 card: text for the website

Every line here is true to the code in this repository. Paste field by field.

## Title

AI Chatbot

## Subtitle

A chat app that remembers, searches your documents and shows how each answer was made.

## The six steps

| Step | Caption |
|---|---|
| **MESSAGE** | Save the question before any model is called. |
| **CONTEXT** | Gather the persona, recent messages and the chat's memory. |
| **LOOKUP** | Search your uploaded documents by meaning with pgvector. |
| **REASON** | Gemini answers directly or asks the server to run a tool. |
| **STREAM** | Send the answer piece by piece over Server-Sent Events. |
| **REMEMBER** | Save the exchange and update memory for the next message. |

## The problem

A plain chat model forgets what you told it, cannot read your own files and gives no clue how it reached an answer.

## The approach

A FastAPI backend runs every message through six visible steps. Memory can be a buffer, a summary, a list of entities, a knowledge graph or a hybrid of the last three. Documents are searched with embeddings in PostgreSQL. Gemini writes the answer and may ask for a tool: calculator, date and time, memory search or document search, at most three per message. The server checks and runs each one. The pipeline and the tool loop are plain Python.

## Built with

Python, FastAPI, React, PostgreSQL, pgvector, SQLAlchemy, Alembic, Server-Sent Events, Gemini, Groq, RAG, Tool calling

## Code panel

Filename label: `backend/app/routers/messages.py`

Excerpt from the streaming route (`# ...` marks skipped lines):

```python
yield _stage("message", f"{count_tokens(user_query):,} tokens received")
# ...
try:
    while True:
        waiter = asyncio.create_task(queue.get())
        await asyncio.wait({chain, waiter}, return_when=asyncio.FIRST_COMPLETED)
        if waiter.done():
            name, detail, ok = waiter.result()
            yield _stage(name, detail, ok)
            continue
# ...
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
# ...
yield _stage("stream", f"{words:,} word{'s' if words != 1 else ''} streamed")
# ...
    remember_ok, remember_line = remember_status(post_update_result.get("memory_update"))
    yield _stage("remember", remember_line, ok=remember_ok)
    yield f"data: {json.dumps({'type': 'done', 'data': post_update_result})}\n\n"
```

## Links

- **GITHUB:** https://github.com/devmanjeet24/conversational-ai
- **LIVE DEMO** and **API DOCS:** add them after the app is deployed. API docs are at `<backend address>/docs`.
