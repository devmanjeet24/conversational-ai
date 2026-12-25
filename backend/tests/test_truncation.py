"""Smart middle-truncation: which messages of a long chat still go to the model."""
from types import SimpleNamespace

from backend.app.core.context_manager import ContextManager

cm = ContextManager()


def chat(n, tokens=100, facts=()):
    return [SimpleNamespace(id=str(i), content="x", token_count=tokens, created_at=i, has_entity_definition=i in facts) for i in range(n)]


def ids(messages):
    return [int(m.id) for m in messages]


def test_an_empty_or_fitting_chat_is_left_alone():
    assert cm.smart_middle_truncate([]) == ([], False, 0)
    msgs = chat(10)
    assert cm.smart_middle_truncate(msgs, max_tokens=1000) == (msgs, False, 0)  # exactly the budget still fits


def test_the_oldest_middle_messages_go_first_and_order_is_kept():
    kept, cut, pruned = cm.smart_middle_truncate(chat(10), max_tokens=700)
    assert ids(kept) == [0, 1, 5, 6, 7, 8, 9] and cut is True and pruned == 3


def test_the_first_two_and_last_three_always_stay_even_over_the_budget():
    kept, cut, pruned = cm.smart_middle_truncate(chat(10), max_tokens=1)
    assert ids(kept) == [0, 1, 7, 8, 9] and pruned == 5


def test_five_messages_or_fewer_are_never_cut():
    kept, cut, pruned = cm.smart_middle_truncate(chat(5, tokens=5000), max_tokens=100)
    assert len(kept) == 5 and cut is False and pruned == 0


def test_messages_that_define_something_are_kept_in_their_place():
    kept, _, pruned = cm.smart_middle_truncate(chat(10, facts={3}), max_tokens=1)
    assert ids(kept) == [0, 1, 3, 7, 8, 9] and pruned == 4


def test_messages_protected_by_id_are_kept():
    kept, _, _ = cm.smart_middle_truncate(chat(10), max_tokens=1, protected_message_ids={"4"})
    assert ids(kept) == [0, 1, 4, 7, 8, 9]


def test_the_given_list_is_not_changed():
    msgs = chat(10)
    cm.smart_middle_truncate(msgs, max_tokens=1)
    assert ids(msgs) == list(range(10))
