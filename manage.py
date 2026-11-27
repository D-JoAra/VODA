"""VODA admin tools. Run `python manage.py --help`.

Commands:
  create-admin   create or reset an administrator (password typed in this terminal only)
  list-admins    show administrator names
  delete-admin   remove an administrator and end their sessions
  backup         consistent copy of the database into data/backups/ (keeps the newest --keep)
  seed           add the approved starter posts from seed/posts.json (idempotent)
  gc-photos      delete uploaded photos that no post references (older than 24 hours)
"""
import argparse
import getpass
import sys
from datetime import datetime
from pathlib import Path


def main(argv=None):
    parser = argparse.ArgumentParser(description='VODA 관리 도구')
    sub = parser.add_subparsers(dest='action', required=True)
    sub.add_parser('create-admin', help='관리자 계정 생성 또는 비밀번호 재설정')
    sub.add_parser('list-admins', help='관리자 목록')
    delete = sub.add_parser('delete-admin', help='관리자 삭제')
    delete.add_argument('username')
    backup = sub.add_parser('backup', help='DB 백업')
    backup.add_argument('--output', help='백업 파일 경로 (기본: data/backups/voda-<시각>.sqlite3)')
    backup.add_argument('--keep', type=int, default=30, help='data/backups에 남길 최신 백업 수 (기본 30, 0=무제한)')
    sub.add_parser('seed', help='seed/posts.json의 승인된 초기 게시물 등록')
    sub.add_parser('gc-photos', help='어느 글에도 연결되지 않은 사진 정리')
    args = parser.parse_args(argv)

    # Import only after argument parsing so `--help` never touches the database.
    import server
    server.init_db()

    if args.action == 'create-admin':
        username = input('관리자 아이디: ').strip()
        password = getpass.getpass('비밀번호 (12자 이상): ')
        if password != getpass.getpass('비밀번호 확인: '):
            raise SystemExit('비밀번호가 다릅니다.')
        try:
            server.set_admin(username, password)
        except ValueError as error:
            raise SystemExit(str(error))
        print('계정을 저장했습니다. 해당 계정의 기존 세션은 종료되었습니다.')
    elif args.action == 'list-admins':
        with server.db() as conn:
            for row in conn.execute('SELECT username FROM admins ORDER BY username'):
                print(row['username'])
    elif args.action == 'delete-admin':
        with server.db() as conn:
            if conn.execute('SELECT COUNT(*) FROM admins').fetchone()[0] <= 1:
                raise SystemExit('마지막 관리자는 삭제할 수 없습니다. 먼저 다른 관리자를 만드세요.')
            if not conn.execute('DELETE FROM admins WHERE username=?', (args.username,)).rowcount:
                raise SystemExit('그런 관리자가 없습니다.')
            conn.execute('DELETE FROM sessions WHERE username=?', (args.username,))
        print('삭제했습니다.')
    elif args.action == 'backup':
        backups = server.DATA / 'backups'
        target = Path(args.output) if args.output else backups / f"voda-{datetime.now():%Y%m%d-%H%M%S-%f}.sqlite3"
        try:
            print('백업 완료:', server.backup_database(target))
        except FileExistsError as error:
            raise SystemExit(str(error))
        if args.keep > 0:
            for old in sorted(backups.glob('voda-*.sqlite3'))[:-args.keep]:
                old.unlink()
    elif args.action == 'seed':
        import seed
        seed.seed()
    elif args.action == 'gc-photos':
        with server.db() as conn:
            print('삭제한 사진:', server.purge_orphan_photos(conn))
    return 0


if __name__ == '__main__':
    sys.exit(main())
