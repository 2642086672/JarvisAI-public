import json
import urllib.request

TOKEN = open("jme/data/.jme_token", encoding="utf-8").read().strip()
BASE = "http://127.0.0.1:8777"


def post(path: str, payload: dict) -> dict:
    req = urllib.request.Request(
        BASE + path,
        data=json.dumps(payload).encode(),
        headers={"X-API-Token": TOKEN, "Content-Type": "application/json"},
    )
    return json.load(urllib.request.urlopen(req, timeout=20))


for query in [
    "手冲咖啡",
    "我喜欢喝什么咖啡",
    "我是谁",
    "我叫什么名字",
    "今天杭州天气怎么样",
    "我平时爱好什么",
    "我养了什么宠物",
    "我在做什么项目",
]:
    result = post("/api/v1/memories/context", {"query": query, "limit": 5})
    contents = [item["content"][:26] for item in result["items"]]
    print(f"{query:16} total={result['total']} excluded={result['excluded']}")
    for content in contents:
        print(f"                 - {content}")
