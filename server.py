"""VODA website backend: FastAPI + SQLite, frontend and API on one origin.

Entry points: `python run.py` (local), `python manage.py ...` (admin tools),
`uvicorn server:app` (deploy/enable-server.sh). `init_db()` must run before serving;
the FastAPI lifespan and every entry point call it.
"""
import hashlib
import hmac
import io
import json
import os
import secrets
import sqlite3
import threading
import time
import warnings
from contextlib import asynccontextmanager, contextmanager
from datetime import datetime
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps
from pydantic import BaseModel, ConfigDict, Field

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get('VODA_DATA_DIR', str(ROOT / 'data'))).resolve()
DB = DATA / 'voda.sqlite3'
SECURE_COOKIE = os.environ.get('VODA_HTTPS', '0') == '1'

KINDS = Literal['board', 'projects', 'activities']
MAX_PHOTO = 10 * 1024 * 1024          # bytes per uploaded file
MAX_UPLOAD_BODY = MAX_PHOTO + 65536   # multipart overhead allowance
MAX_JSON_BODY = 1024 * 1024           # every non-upload request body
Image.MAX_IMAGE_PIXELS = 40_000_000
STORED_EDGE = 2400                    # longest edge of stored WebP photos
SESSION_SECONDS = 12 * 3600
LOGIN_WINDOW, LOGIN_LIMIT = 900, 10   # per client address
ORPHAN_PHOTO_SECONDS = 24 * 3600      # unreferenced uploads older than this are purged
SCHEMA_VERSION = 2

# Decoding a 40-megapixel image needs several hundred MB; cap concurrent decodes.
_image_slots = threading.BoundedSemaphore(2)


# ---------------------------------------------------------------- database

@contextmanager
def db():
    """One connection per unit of work; commits on success, rolls back on error."""
    conn = sqlite3.connect(DB, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA foreign_keys=ON')
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def _migrate_v1(conn):
    conn.executescript('''
    CREATE TABLE IF NOT EXISTS admins (username TEXT PRIMARY KEY, salt TEXT NOT NULL, password TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, username TEXT NOT NULL, expires REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS attempts (address TEXT PRIMARY KEY, count INTEGER NOT NULL, started REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS items_kind_created ON items(kind, created DESC);
    CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, name TEXT NOT NULL, data BLOB NOT NULL, created REAL NOT NULL);
    ''')


def _migrate_v2(conn):
    # Seed ids already applied once; a post an admin deletes later is not re-added.
    conn.execute('CREATE TABLE IF NOT EXISTS seeded (id TEXT PRIMARY KEY, applied REAL NOT NULL)')
    conn.execute("INSERT OR IGNORE INTO seeded(id, applied) SELECT id, created FROM items WHERE id LIKE 'voda-20261010-%'")


# Append new migrations here; never edit a released one. Index i upgrades user_version i -> i+1.
MIGRATIONS = [_migrate_v1, _migrate_v2]
assert len(MIGRATIONS) == SCHEMA_VERSION


def init_db():
    """Create the data directory and bring the schema to SCHEMA_VERSION. Idempotent."""
    DATA.mkdir(parents=True, exist_ok=True)
    with db() as conn:
        conn.execute('PRAGMA journal_mode=WAL')
        version = conn.execute('PRAGMA user_version').fetchone()[0]
        if version > SCHEMA_VERSION:
            raise RuntimeError(f'Database schema {version} is newer than this code ({SCHEMA_VERSION}). Update the code.')
        for step in range(version, SCHEMA_VERSION):
            MIGRATIONS[step](conn)
            conn.execute(f'PRAGMA user_version={step + 1}')


def backup_database(target: Path) -> Path:
    """Consistent online copy via the SQLite backup API, readable only by the owner."""
    target = Path(target).resolve()
    if target.exists() or target == DB:
        raise FileExistsError(f'Backup target already exists: {target}')
    target.parent.mkdir(parents=True, exist_ok=True)
    old_umask = os.umask(0o077)
    try:
        with db() as source:
            dest = sqlite3.connect(target)
            try:
                source.backup(dest)
            finally:
                dest.close()
    finally:
        os.umask(old_umask)
    return target


# ---------------------------------------------------------------- accounts

def normalize_username(username: str) -> str:
    return username.strip()


def password_hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()


def set_admin(username, password):
    username = normalize_username(username)
    if not username or len(username) > 80 or len(password) < 12 or len(password) > 256:
        raise ValueError('관리자 이름은 1~80자, 비밀번호는 12~256자로 입력하세요.')
    salt = secrets.token_hex(16)
    hashed = password_hash(password, salt)
    with db() as conn:
        conn.execute('INSERT OR REPLACE INTO admins(username, salt, password) VALUES(?,?,?)', (username, salt, hashed))
        conn.execute('DELETE FROM sessions WHERE username=?', (username,))


def _token_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# ---------------------------------------------------------------- app and middleware

@asynccontextmanager
async def lifespan(_app):
    init_db()
    yield


app = FastAPI(title='VODA API', version='2.0.0', lifespan=lifespan,
              docs_url=None, redoc_url=None, openapi_url=None)

SECURITY_HEADERS = [
    (b'x-content-type-options', b'nosniff'),
    (b'referrer-policy', b'strict-origin-when-cross-origin'),
    (b'x-frame-options', b'SAMEORIGIN'),
] + ([(b'strict-transport-security', b'max-age=31536000')] if SECURE_COOKIE else [])
STATIC_SUFFIXES = ('.html', '.css', '.js')


class GuardMiddleware:
    """Pure ASGI guard: write-request checks, streaming body-size cap, response headers.

    The byte counter also covers chunked bodies that carry no Content-Length,
    so oversized bodies are cut off before FastAPI spools or parses them.
    """

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.inner(scope, receive, send)
        method, path = scope['method'], scope['path']
        headers = {k.decode('latin-1'): v.decode('latin-1') for k, v in scope['headers']}

        async def send_with_headers(message):
            if message['type'] == 'http.response.start':
                extra = list(SECURITY_HEADERS)
                existing = {k.lower() for k, _ in message.get('headers', [])}
                if path.startswith('/api/'):
                    extra.append((b'cache-control', b'no-store'))
                elif path.endswith(STATIC_SUFFIXES) or path == '/' or '.' not in path.rsplit('/', 1)[-1]:
                    # Pages, CSS and JS revalidate on every load (ETag), so a deploy is never half-cached.
                    if b'cache-control' not in existing:
                        extra.append((b'cache-control', b'no-cache'))
                message = {**message, 'headers': list(message.get('headers', [])) + [h for h in extra if h[0] not in existing]}
            await send(message)

        async def reject(status, text):
            await send_with_headers({'type': 'http.response.start', 'status': status,
                                     'headers': [(b'content-type', b'text/plain; charset=utf-8')]})
            await send({'type': 'http.response.body', 'body': text.encode()})

        if method in ('POST', 'PUT', 'PATCH', 'DELETE'):
            if headers.get('x-voda-request') != '1':
                return await reject(403, 'Same-origin API request required')
            origin = headers.get('origin')
            if origin:
                scheme = scope.get('scheme', 'http')
                host = headers.get('host', '')
                if origin != f'{scheme}://{host}':
                    return await reject(403, 'Origin not allowed')
            limit = MAX_UPLOAD_BODY if path == '/api/photos' else MAX_JSON_BODY
            length = headers.get('content-length')
            if length is not None:
                if not length.isdigit():
                    return await reject(400, 'Bad Content-Length')
                if int(length) > limit:
                    return await reject(413, 'Request body too large')
            received = 0
            rejected = False

            async def limited_receive():
                nonlocal received, rejected
                message = await receive()
                if message['type'] == 'http.request':
                    received += len(message.get('body', b''))
                    if received > limit and not rejected:
                        # Answer 413 now; whatever the app sends afterwards is dropped.
                        rejected = True
                        await reject(413, 'Request body too large')
                        raise BodyTooLarge()
                return message

            async def guarded_send(message):
                if not rejected:
                    await send_with_headers(message)

            try:
                return await self.inner(scope, limited_receive, guarded_send)
            except BodyTooLarge:
                return
        return await self.inner(scope, receive, send_with_headers)


class BodyTooLarge(Exception):
    pass


app.add_middleware(GuardMiddleware)


# ---------------------------------------------------------------- auth

def admin(request: Request):
    token = request.cookies.get('voda_session', '')
    with db() as conn:
        row = conn.execute('SELECT username FROM sessions WHERE token=? AND expires>?',
                           (_token_digest(token), time.time())).fetchone()
    if not row:
        raise HTTPException(401, '관리자 로그인이 필요합니다.')
    return row['username']


class Login(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=256)


@app.post('/api/auth/login')
def login(body: Login, request: Request, response: Response):
    address = request.client.host if request.client else 'local'
    username = normalize_username(body.username)
    now = time.time()
    with db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        conn.execute('DELETE FROM attempts WHERE started<?', (now - LOGIN_WINDOW,))
        row = conn.execute('SELECT count FROM attempts WHERE address=?', (address,)).fetchone()
        if row and row['count'] >= LOGIN_LIMIT:
            raise HTTPException(429, '로그인 시도가 많습니다. 15분 후 다시 시도하세요.')
        conn.execute('INSERT INTO attempts(address, count, started) VALUES(?,1,?) '
                     'ON CONFLICT(address) DO UPDATE SET count=count+1', (address, now))
        user = conn.execute('SELECT salt, password FROM admins WHERE username=?', (username,)).fetchone()
    # Hash even for unknown users so response time does not reveal valid names.
    result = password_hash(body.password, user['salt'] if user else '00' * 16)
    if not user or not hmac.compare_digest(user['password'], result):
        raise HTTPException(401, '아이디 또는 비밀번호를 확인해주세요.')
    token = secrets.token_urlsafe(32)
    with db() as conn:
        conn.execute('DELETE FROM attempts WHERE address=?', (address,))
        conn.execute('DELETE FROM sessions WHERE expires<?', (now,))
        conn.execute('INSERT INTO sessions(token, username, expires) VALUES(?,?,?)',
                     (_token_digest(token), username, now + SESSION_SECONDS))
    response.set_cookie('voda_session', token, max_age=SESSION_SECONDS, httponly=True,
                        secure=SECURE_COOKIE, samesite='strict', path='/')
    return {'username': username}


@app.get('/api/auth/me')
def me(username=Depends(admin)):
    return {'username': username}


@app.post('/api/auth/logout')
def logout(request: Request, response: Response):
    with db() as conn:
        conn.execute('DELETE FROM sessions WHERE token=?', (_token_digest(request.cookies.get('voda_session', '')),))
    response.delete_cookie('voda_session', path='/')
    return {'ok': True}


# ---------------------------------------------------------------- content

class PhotoRef(BaseModel):
    model_config = ConfigDict(extra='forbid')
    id: str = Field(min_length=1, max_length=40)


class Content(BaseModel):
    """One request model for all kinds; save() keeps only the fields of the target kind."""
    model_config = ConfigDict(extra='forbid')
    title: str = Field(min_length=1, max_length=120)
    content: str = Field(default='', max_length=50000)
    description: str = Field(default='', max_length=50000)
    category: Literal['notice', 'activity', 'recruit'] = 'notice'
    pinned: bool = False
    projectCategory: str = Field(default='', max_length=80)
    link: str = Field(default='', max_length=2000)
    photos: list[PhotoRef] = Field(default_factory=list, max_length=20)
    updatedAt: int | None = None


def validate_link(link: str):
    """Allow absolute http(s) URLs and same-site paths such as /analysis/."""
    link = link.strip()
    if not link:
        return
    if link.startswith('/') and not link.startswith('//') and '\\' not in link:
        return
    try:
        url = urlsplit(link)
        ok = url.scheme in ('https', 'http') and url.hostname and not url.username and not url.password
    except ValueError:
        ok = False
    if not ok:
        raise HTTPException(422, '프로젝트 링크는 http(s) 주소 또는 /로 시작하는 사이트 내부 경로여야 합니다.')


def _photo_ids(item) -> set[str]:
    return {p['id'] for p in item.get('photos', [])}


def _delete_unreferenced(conn, candidates: set[str]):
    """Delete photos from `candidates` that no remaining item references."""
    if not candidates:
        return
    referenced = set()
    for row in conn.execute("SELECT data FROM items WHERE kind!='board'"):
        referenced |= _photo_ids(json.loads(row['data']))
    for photo_id in candidates - referenced:
        conn.execute('DELETE FROM photos WHERE id=?', (photo_id,))


def purge_orphan_photos(conn, older_than: float = ORPHAN_PHOTO_SECONDS) -> int:
    """Remove uploads never attached to any item (abandoned editor sessions)."""
    referenced = set()
    for row in conn.execute("SELECT data FROM items WHERE kind!='board'"):
        referenced |= _photo_ids(json.loads(row['data']))
    stale = [r['id'] for r in conn.execute('SELECT id FROM photos WHERE created<?', (time.time() - older_than,))
             if r['id'] not in referenced]
    for photo_id in stale:
        conn.execute('DELETE FROM photos WHERE id=?', (photo_id,))
    return len(stale)


@app.get('/api/content/{kind}')
def list_items(kind: KINDS, category: str | None = None, q: str = Query(default='', max_length=120),
               limit: int | None = Query(default=None, ge=1, le=100), offset: int = Query(default=0, ge=0)):
    sql = 'SELECT data FROM items WHERE kind=?'
    args: list = [kind]
    if category and category != 'all':
        sql += " AND json_extract(data, '$.category')=?"
        args.append(category)
    if q:
        # instr on lower() keeps the match literal (no LIKE wildcards); title search only.
        sql += " AND instr(lower(json_extract(data, '$.title')), lower(?)) > 0"
        args.append(q)
    sql += ' ORDER BY created DESC, id DESC LIMIT ? OFFSET ?'
    args += [limit if limit is not None else -1, offset]
    with db() as conn:
        return [json.loads(row['data']) for row in conn.execute(sql, args)]


@app.get('/api/content/{kind}/{item_id}')
def get_item(kind: KINDS, item_id: str):
    with db() as conn:
        row = conn.execute('SELECT data FROM items WHERE kind=? AND id=?', (kind, item_id)).fetchone()
    if not row:
        raise HTTPException(404, '게시물을 찾을 수 없습니다.')
    return json.loads(row['data'])


def save(kind, body: Content, item_id=None):
    title = body.title.strip()
    text = (body.content if kind == 'board' else body.description).strip()
    if not title or not text:
        raise HTTPException(422, '제목과 내용을 입력해주세요.')
    if kind == 'projects':
        validate_link(body.link)
    if (kind == 'board' and body.photos) or (kind == 'projects' and len(body.photos) > 1):
        raise HTTPException(422, '게시판은 사진 0장, 프로젝트는 대표 사진 1장까지 가능합니다.')
    with db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        existing = None
        if item_id:
            row = conn.execute('SELECT data FROM items WHERE id=? AND kind=?', (item_id, kind)).fetchone()
            if not row:
                raise HTTPException(404, '게시물을 찾을 수 없습니다.')
            existing = json.loads(row['data'])
            if body.updatedAt != existing['updatedAt']:
                raise HTTPException(409, '다른 곳에서 먼저 수정되었습니다.')
        photos, seen = [], set()
        for ref in body.photos:
            if ref.id in seen:
                raise HTTPException(422, '같은 사진을 중복으로 추가할 수 없습니다.')
            seen.add(ref.id)
            row = conn.execute('SELECT name FROM photos WHERE id=?', (ref.id,)).fetchone()
            if not row:
                raise HTTPException(422, '사진이 없습니다. 다시 업로드해주세요.')
            photos.append({'id': ref.id, 'name': row['name'], 'url': '/media/' + ref.id})
        now = max(int(time.time() * 1000), existing['updatedAt'] + 1 if existing else 0)
        item = {'id': item_id or str(uuid4()), 'title': title,
                'createdAt': existing['createdAt'] if existing else now, 'updatedAt': now}
        if kind == 'board':
            item.update(content=text, category=body.category, pinned=body.pinned,
                        date=existing['date'] if existing else datetime.now(ZoneInfo('Asia/Seoul')).strftime('%Y.%m.%d'))
        else:
            item.update(description=text, photos=photos)
            if kind == 'projects':
                item.update(projectCategory=body.projectCategory.strip(), link=body.link.strip())
        conn.execute('INSERT INTO items(id, kind, data, created) VALUES(?,?,?,?) '
                     'ON CONFLICT(id) DO UPDATE SET data=excluded.data',
                     (item['id'], kind, json.dumps(item, ensure_ascii=False), item['createdAt']))
        if existing:
            _delete_unreferenced(conn, _photo_ids(existing) - _photo_ids(item))
    return item


@app.post('/api/content/{kind}', status_code=201)
def create_item(kind: KINDS, body: Content, username=Depends(admin)):
    return save(kind, body)


@app.put('/api/content/{kind}/{item_id}')
def update_item(kind: KINDS, item_id: str, body: Content, username=Depends(admin)):
    return save(kind, body, item_id)


@app.delete('/api/content/{kind}/{item_id}')
def delete_item(kind: KINDS, item_id: str, updatedAt: int, username=Depends(admin)):
    with db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        row = conn.execute('SELECT data FROM items WHERE id=? AND kind=?', (item_id, kind)).fetchone()
        if not row:
            raise HTTPException(404, '게시물을 찾을 수 없습니다.')
        existing = json.loads(row['data'])
        if existing['updatedAt'] != updatedAt:
            raise HTTPException(409, '다른 곳에서 먼저 수정되었습니다.')
        conn.execute('DELETE FROM items WHERE id=? AND kind=?', (item_id, kind))
        _delete_unreferenced(conn, _photo_ids(existing))
    return {'ok': True}


# ---------------------------------------------------------------- photos

def encode_webp(raw: bytes) -> bytes:
    """Decode JPEG/PNG/WebP, apply EXIF rotation, shrink, re-encode as metadata-free WebP.

    Raises ValueError for anything that is not a decodable image within the pixel cap.
    """
    try:
        with _image_slots, warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as image:
                if image.format not in ('JPEG', 'PNG', 'WEBP'):
                    raise ValueError('unsupported format')
                if image.format == 'JPEG':
                    image.draft('RGB', (STORED_EDGE, STORED_EDGE))  # decode at reduced scale
                image.load()
                image = ImageOps.exif_transpose(image)
                has_alpha = image.mode in ('RGBA', 'LA', 'PA') or (image.mode == 'P' and 'transparency' in image.info)
                image = image.convert('RGBA' if has_alpha else 'RGB')
                image.thumbnail((STORED_EDGE, STORED_EDGE))
                output = io.BytesIO()
                # No exif/icc_profile arguments: the saved file carries pixels only.
                image.save(output, format='WEBP', quality=88)
                return output.getvalue()
    except ValueError:
        raise
    except Exception as error:  # Pillow raises SyntaxError, OSError, EOFError, struct.error, bomb errors...
        raise ValueError(type(error).__name__) from error


@app.post('/api/photos', status_code=201)
def upload_photo(file: UploadFile = File(...), username=Depends(admin)):
    raw = file.file.read(MAX_PHOTO + 1)
    if len(raw) > MAX_PHOTO:
        raise HTTPException(413, '사진 한 장은 10MB 이하여야 합니다.')
    try:
        data = encode_webp(raw)
    except ValueError:
        raise HTTPException(422, '올바른 JPG·PNG·WebP 사진을 선택해주세요. 최대 4천만 화소입니다.')
    photo_id = str(uuid4())
    name = Path((file.filename or 'photo').replace('\\', '/')).name[:160]
    with db() as conn:
        conn.execute('INSERT INTO photos(id, name, data, created) VALUES(?,?,?,?)', (photo_id, name, data, time.time()))
        purge_orphan_photos(conn)
    return {'id': photo_id, 'name': name, 'url': '/media/' + photo_id}


@app.get('/media/{photo_id}')
def media(photo_id: str):
    with db() as conn:
        row = conn.execute('SELECT data FROM photos WHERE id=?', (photo_id,)).fetchone()
    if not row:
        raise HTTPException(404)
    # Short public cache: a deleted photo must stop being served soon after deletion.
    return Response(row['data'], media_type='image/webp', headers={'Cache-Control': 'public, max-age=3600'})


@app.get('/api/health')
def health():
    try:
        with db() as conn:
            conn.execute('SELECT 1 FROM items LIMIT 1')
    except sqlite3.Error:
        return JSONResponse({'status': 'database unavailable'}, status_code=503)
    return {'status': 'ok'}


# ---------------------------------------------------------------- frontend files
# Explicit allowlist: only these root files are public. Never expose server code, data/ or .git.

PAGES = {'about': 'about.html', 'activities': 'activities.html', 'projects': 'projects.html',
         'board': 'board.html', 'apply': 'apply.html', 'admin': 'admin.html'}
ASSETS = {'style.css', 'admin.css', 'api.js', 'script.js', 'content.js', 'admin.js'}

app.mount('/images', StaticFiles(directory=ROOT / 'images'), name='images')


@app.get('/analysis/index.html')
def analysis_index(request: Request):
    return RedirectResponse('/analysis/' + ('?' + request.url.query if request.url.query else ''), status_code=308)


app.mount('/analysis', StaticFiles(directory=ROOT / 'analysis', html=True), name='analysis')


@app.get('/')
def index():
    return FileResponse(ROOT / 'index.html')


@app.get('/{filename}')
def frontend(filename: str, request: Request):
    stem = filename[:-5] if filename.endswith('.html') else None
    if filename == 'index.html' or stem in PAGES:
        target = '/' if filename == 'index.html' else '/' + stem
        return RedirectResponse(target + ('?' + request.url.query if request.url.query else ''), status_code=308)
    if filename in PAGES:
        return FileResponse(ROOT / PAGES[filename])
    if filename in ASSETS:
        return FileResponse(ROOT / filename)
    raise HTTPException(404)
