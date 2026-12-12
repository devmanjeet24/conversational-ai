def test_graph_links_come_back_in_creation_order(client, user, conv):
    base = f"/api/conversations/{conv['id']}/memory/graph"
    triples = [("Priya", "plans", "Goa Trip"), ("Priya", "works at", "Acme"), ("Acme", "uses", "React"), ("Priya", "lives in", "Mumbai")]
    for s, p, o in triples:
        assert client.post(base, headers=user["headers"], json={"subject": s, "predicate": p, "object": o}).status_code == 201
    for _ in range(3):
        links = client.get(base, headers=user["headers"]).json()["links"]
        assert [(l["source"], l["label"], l["target"]) for l in links] == triples
