import sys

path = sys.argv[1]
with open(path, "r", encoding="utf-8-sig", newline="") as handle:
    text = handle.read()
text = text.replace("\r\n", "\n").replace("\r", "\n")
with open(path, "w", encoding="utf-8", newline="\n") as handle:
    handle.write(text)
print("normalized", path, len(text))
