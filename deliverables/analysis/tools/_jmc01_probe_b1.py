import json
import urllib.request

TOKEN = open("jme/data/.jme_token", encoding="utf-8").read().strip()
BASE = "http://127.0.0.1:8777"


def ctx(query: str, limit: int = 5) -> dict:
    req = urllib.request.Request(
        BASE + "/api/v1/memories/context",
        data=json.dumps({"query": query, "limit": limit}).encode(),
        headers={"X-API-Token": TOKEN, "Content-Type": "application/json"},
    )
    return json.load(urllib.request.urlopen(req, timeout=20))


for q in ["我喜欢喝什么茶", "我养狗吗", "我开什么车", "我喝不喝酒", "我家猫叫什么"]:
    r = ctx(q)
    print(f"{q:14} total={r['total']}")
    for i in r["items"]:
        print(f"                 - [{i['relevance_score']:.2f}] {i['content'][:34]}")
