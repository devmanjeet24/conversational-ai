import threading
import uuid


def test_two_sign_ups_with_the_same_email_at_once_give_one_account_and_one_409(client):
    email = f"{uuid.uuid4().hex[:10]}@example.com"
    codes = []
    start = threading.Barrier(2)

    def go():
        start.wait()  # both requests leave together, so both pass the "email is free" check
        codes.append(client.post("/api/auth/register", json={"email": email, "password": "Passw0rd!x"}).status_code)

    threads = [threading.Thread(target=go) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(codes) == [201, 409], codes  # never a 500
