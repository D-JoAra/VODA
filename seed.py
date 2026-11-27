"""Idempotent seeding of the club's approved starter content (seed/posts.json).

Run with `python manage.py seed`. Rules:
- A post is added only if its id was never seeded before (table `seeded`), so a seeded
  post that an admin deleted on purpose is not brought back.
- A post is also skipped when a post with the same title already exists for that kind.
- An illustration is attached only when the post is added by this run; existing posts
  are never modified.
- A backup is written to data/backups/ before any change; nothing is written when
  there is nothing to add.
"""
import json
import time
from datetime import datetime
from pathlib import Path
from uuid import uuid4
from zoneinfo import ZoneInfo

from server import DATA, ROOT, Content, backup_database, db, encode_webp, validate_link

SEED_FILE = ROOT / 'seed' / 'posts.json'


def load_posts(path: Path = SEED_FILE):
    posts = []
    for raw in json.loads(path.read_text(encoding='utf-8')):
        raw = dict(raw)
        item_id, kind, illustration = raw.pop('id'), raw.pop('kind'), raw.pop('illustration', None)
        if kind not in ('board', 'projects', 'activities'):
            raise ValueError(f'{item_id}: unknown kind {kind!r}')
        if illustration and kind == 'board':
            raise ValueError(f'{item_id}: board posts cannot have photos')
        body = Content(**raw)
        if kind == 'projects':
            validate_link(body.link)
        if illustration and not (ROOT / illustration).is_file():
            raise FileNotFoundError(f'{item_id}: missing illustration {illustration}')
        posts.append((kind, item_id, body, illustration))
    return posts


def _pending(conn, posts):
    seeded = {r['id'] for r in conn.execute('SELECT id FROM seeded')}
    titles = {(r['kind'], json.loads(r['data']).get('title')) for r in conn.execute('SELECT kind, data FROM items')}
    return [p for p in posts if p[1] not in seeded and (p[0], p[2].title) not in titles]


def seed(path: Path = SEED_FILE):
    posts = load_posts(path)  # Validate everything before touching the database.
    with db() as conn:
        if not _pending(conn, posts):
            print('Seed: nothing to add.')
            return 0
    backup = backup_database(DATA / 'backups' / f'before-seed-{uuid4().hex[:8]}.sqlite3')
    now = int(time.time() * 1000)
    today = datetime.now(ZoneInfo('Asia/Seoul')).strftime('%Y.%m.%d')
    with db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        pending = _pending(conn, posts)  # Re-check inside the write lock.
        for kind, item_id, body, illustration in pending:
            item = {'id': item_id, 'title': body.title, 'createdAt': now, 'updatedAt': now}
            if kind == 'board':
                item.update(content=body.content, category=body.category, pinned=False, date=today)
            else:
                item.update(description=body.description, photos=[])
                if kind == 'projects':
                    item.update(projectCategory=body.projectCategory, link=body.link)
                if illustration:
                    photo_id, name = str(uuid4()), Path(illustration).name
                    conn.execute('INSERT INTO photos(id, name, data, created) VALUES(?,?,?,?)',
                                 (photo_id, name, encode_webp((ROOT / illustration).read_bytes()), time.time()))
                    item['photos'] = [{'id': photo_id, 'name': name, 'url': '/media/' + photo_id}]
            conn.execute('INSERT INTO items(id, kind, data, created) VALUES(?,?,?,?)',
                         (item_id, kind, json.dumps(item, ensure_ascii=False), now))
            conn.execute('INSERT INTO seeded(id, applied) VALUES(?,?)', (item_id, time.time()))
    print(f'Seed: {len(pending)} posts added. Backup: {backup}')
    return len(pending)
