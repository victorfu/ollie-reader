"""Run with Python 3 and opencc-python-reimplemented 0.1.7:
python3 scripts/build-reader-dictionary.py /path/to/ecdict.csv /path/to/wordnet.zip
Source https://github.com/skywind3000/ECDICT (MIT, see public/licenses/ECDICT.txt).
"""
import csv
import json
import re
import sys
import zipfile
from pathlib import Path
from opencc import OpenCC

rows = {}
with open(sys.argv[1], encoding="utf-8-sig") as data:
    for row in csv.DictReader(data):
        key = row["word"]
        if not re.fullmatch("[a-z]+(?:[-'][a-z]+)*", key):
            continue
        rank = min(int(row[k] or 0) or 999999 for k in ("frq", "bnc"))
        if row["oxford"] or {"gk", "zk"}.intersection(row["tag"].split()):
            rank = 0
        if rank > 40000 or "0:" in row["exchange"]:
            continue
        senses = []
        for line in row["translation"].split(r"\n"):
            match = re.match(r"([a-z]{1,6})\.\s*(.+)", line)
            if not match:
                continue
            pos, text = match.groups()
            text = re.sub(r"\([^()]*\)|（[^（）]*）|\[[^]]*\]", "", text)
            words = [w.strip() for w in re.split("[,，;；、]", text)
                     if re.fullmatch(r"[\u3400-\u9fff… ]{1,12}", w.strip())]
            if words:
                senses.append(pos + ". " + "、".join(words[:2]))
        if senses:
            rows[key] = (rank, "；".join(senses[:2]))

converter = OpenCC("s2twp")
entries = {k: converter.convert(rows[k][1]) for k in sorted(rows, key=lambda w: rows[w][0])[:20000]}
entries.update({
    "apple": "n. 蘋果", "smile": "v. 微笑；n. 笑容", "bank": "n. 銀行、河岸",
    "schoolbag": "n. 書包", "run": "v. 跑、運作；n. 跑步", "go": "v. 去、前往",
    "child": "n. 小孩、兒童", "good": "adj. 好的、優良的", "book": "n. 書；v. 預訂",
    "computer": "n. 電腦", "smartphone": "n. 智慧型手機", "ram": "n. 公羊；v. 猛撞、塞入",
    "read": "v. 閱讀、朗讀", "a": "art. 一個", "the": "art. 這個、那個",
    "time": "n. 時間、次數", "will": "aux. 將會；n. 意志", "word": "n. 單字、話語",
    "cat": "n. 貓", "dog": "n. 狗", "like": "v. 喜歡；prep. 像", "find": "v. 找到、發現",
    "next": "adj. 下一個的", "school": "n. 學校", "hello": "interj. 你好",
    "when": "adv. 何時；conj. 當…時", "right": "adj. 正確的、右邊的；n. 權利",
    "i": "pron. 我", "be": "v. 是、存在", "have": "v. 有、擁有", "do": "v. 做",
})
target = Path(__file__).resolve().parents[1] / "src/data/dictionary/quickZh.json"
target.write_text(json.dumps(entries, ensure_ascii=False, sort_keys=True, separators=(",", ":"))+"\n")
print(len(entries), target.stat().st_size)

# WordNet 3.0 from https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora/wordnet.zip
# Select the most frequently tagged sense across parts of speech.
senses = {}
english = {}
with zipfile.ZipFile(sys.argv[2]) as db:
    for line in db.read("wordnet/index.sense").decode().splitlines():
        label, offset, order, count = line.split()
        key, sense = label.split("%")
        if key not in entries:
            continue
        pos = ["", "noun", "verb", "adj", "adv", "adj"][int(sense[0])]
        score = (int(count), -int(order))
        if key not in senses or score > senses[key][0]:
            senses[key] = (score, pos, int(offset))
    for pos in ("noun", "verb", "adj", "adv"):
        data = db.read("wordnet/data." + pos)
        for key, (_, part, offset) in senses.items():
            if part != pos:
                continue
            line = data[offset:data.index(b"\n", offset)].decode()
            gloss = line.split("|", 1)[1].strip().split(";")[0].strip()
            english[key] = pos + ". " + gloss
english.update({
    "tiger": "a big wild cat with dark stripes",
    "perfect": "as good as it can be, with no mistakes",
    "describe": "to say or write what someone or something is like",
    "elephant": "a very large animal with a long nose called a trunk",
    "lion": "a large wild cat that roars",
    "fox": "a wild animal like a small dog with a thick, fluffy tail",
    "horse": "a large animal that people can ride",
    "bird": "an animal with feathers, wings and a beak",
    "rabbit": "a small animal with long ears that hops",
    "tree": "a tall plant with a trunk and branches",
    "sun": "the star that gives Earth light and warmth",
    "moon": "the round object that goes around Earth and shines at night",
    "orange": "a round, juicy fruit, or the color of its skin",
    "banana": "a long, curved fruit with a yellow skin when ripe",
    "river": "a long stream of water that flows across the land",
    "pencil": "a thin stick you use to write or draw",
    "school": "a place where children go to learn",
    "teacher": "someone who helps people learn",
    "friend": "someone you like and enjoy spending time with",
    "boy": "a male child", "girl": "a female child",
    "blue": "the color of the sky on a clear day",
    "red": "the color of a ripe tomato", "yellow": "the color of a ripe banana",
    "green": "the color of fresh grass",
    "play": "to have fun or take part in a game",
    "bed": "a place to lie down and sleep",
    "remember": "to keep something in your mind or think of it again",
    "beautiful": "very nice to look at or listen to",
    "sophisticated": "clever and complex, or knowing a lot about the world",
    "a": "one, or any one of a kind", "the": "points to a particular person or thing",
    "i": "the person speaking", "smile": "to show happiness by turning up the corners of your mouth",
    "go": "to move from one place to another", "run": "to move quickly on foot",
    "child": "a young person", "good": "of high quality", "word": "a unit of language with meaning",
    "will": "used to talk about the future", "like": "to enjoy something",
    "schoolbag": "a bag for school books and supplies", "apple": "a round fruit with red, yellow or green skin",
    "book": "a set of written or printed pages", "cat": "a small pet that meows", "dog": "a pet that barks",
    "be": "to exist or have a particular quality", "have": "to own or hold something",
    "to": "toward a place or person", "and": "used to join words or ideas", "of": "belonging to or part of",
    "what": "asks about a thing or action", "you": "the person or people being spoken to",
    "she": "a girl or woman already mentioned", "he": "a boy or man already mentioned",
    "me": "the person speaking", "we": "the speaker and others", "they": "people or things already mentioned",
    "them": "the people or things being talked about", "us": "the speaker and others",
    "at": "in a particular place or time", "on": "touching the surface of something",
    "in": "inside something", "it": "a thing already mentioned", "this": "a person or thing nearby",
    "that": "a person or thing being pointed out", "with": "together with someone or something",
    "from": "showing where something starts", "for": "intended to help or be used by someone",
    "so": "as a result, or to a great degree", "or": "used between choices", "but": "shows a contrast",
    "an": "one of a kind, used before a vowel sound", "can": "to be able to do something",
    "may": "used to say something is possible or allowed", "my": "belonging to me",
    "your": "belonging to you", "our": "belonging to us", "his": "belonging to him",
    "her": "a girl or woman, or something belonging to her", "their": "belonging to them",
    "by": "near, or done by someone", "as": "in the role of, or in the same way",
    "if": "used to introduce a condition", "no": "a negative answer", "yes": "a positive answer",
    "who": "asks about a person", "where": "asks about a place", "when": "asks about a time",
    "how": "asks about the way something happens", "why": "asks for the reason",
    "do": "to perform an action", "bank": "a place to keep money, or the edge of a river",
})
target = target.with_name("quickEn.json")
target.write_text(json.dumps(english, ensure_ascii=False, sort_keys=True, separators=(",", ":"))+"\n")
print(len(english), target.stat().st_size)
