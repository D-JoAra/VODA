"""Local run: create the first administrator if none exists, then serve the site.

The password is typed in this terminal only; it is never stored in plain text.
Environment: VODA_HOST (default 127.0.0.1), VODA_PORT (default 8000), VODA_DATA_DIR.
"""
import getpass
import os

import uvicorn

import server


def first_admin():
    with server.db() as conn:
        if conn.execute('SELECT 1 FROM admins LIMIT 1').fetchone():
            return
    print('VODA 첫 실행: 관리자 계정을 만듭니다.')
    username = input('관리자 아이디 [admin]: ').strip() or 'admin'
    while True:
        password = getpass.getpass('비밀번호 (12자 이상): ')
        if password != getpass.getpass('비밀번호 확인: '):
            print('비밀번호가 다릅니다. 다시 입력하세요.')
            continue
        try:
            server.set_admin(username, password)
            return
        except ValueError as error:
            print(error)


if __name__ == '__main__':
    host = os.environ.get('VODA_HOST', '127.0.0.1')
    port_text = os.environ.get('VODA_PORT', '8000')
    if not port_text.isdigit():
        raise SystemExit(f'VODA_PORT must be a number, got {port_text!r}')
    port = int(port_text)
    server.init_db()
    first_admin()
    shown = '127.0.0.1' if host in ('0.0.0.0', '::') else host
    print(f'\n홈페이지: http://{shown}:{port}\n관리자: http://{shown}:{port}/admin\n종료: Ctrl+C\n')
    if host not in ('127.0.0.1', 'localhost', '::1') and not server.SECURE_COOKIE:
        print('주의: 다른 기기에 공개 중이며 HTTPS가 아닙니다. 공용 와이파이에서는 쓰지 마세요.\n')
    uvicorn.run(server.app, host=host, port=port)
