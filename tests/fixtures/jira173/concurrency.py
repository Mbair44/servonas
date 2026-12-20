"""Run only against the disposable fixture database using an explicit Unix socket."""
import json, os, subprocess, time

host = os.environ["J173_TEST_SOCKET"]
port = os.environ["J173_TEST_PORT"]
database = os.environ["J173_TEST_DATABASE"]
if not host.startswith("/") or not database.startswith("jira173_test"):
    raise SystemExit("Use a disposable jira173_test database over a local Unix socket.")
base = ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", host, "-p", port, "-d", database]
user = "00000000-0000-4000-8000-000000000002"
business = "10000000-0000-4000-8000-000000000002"
layout = '[{"id":"operations","visible":true},{"id":"attention","visible":true},{"id":"upcoming","visible":true},{"id":"workforce","visible":false},{"id":"financial","visible":false}]'
def query(sql):
    return subprocess.check_output(base + ["-c", sql], text=True).strip()
def statement(revision):
    return f"select save_mobile_dashboard_preferences('{business}','{layout}',{revision});"
def session(revision, hold=False):
    sql = f"begin; set local application_name='jira173-holder'; set local role authenticated; set local request.jwt.claim.sub='{user}'; "
    sql += statement(revision)
    if hold:
        sql += " select pg_sleep(1.5);"
    return sql + " commit;"
for revision, expected in [("null", 1), ("1", 2)]:
    first = subprocess.Popen(base + ["-c", session(revision, True)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    for _ in range(100):
        if query("select count(*) from pg_stat_activity where application_name='jira173-holder' and wait_event='PgSleep'") == "1":
            break
        if first.poll() is not None:
            raise RuntimeError(first.communicate())
        time.sleep(.03)
    else:
        raise RuntimeError("First transaction did not reach the lock hold")
    second = subprocess.Popen(base + ["-c", session(revision)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    a, ae = first.communicate(timeout=10)
    b, be = second.communicate(timeout=10)
    if first.returncode or second.returncode:
        raise RuntimeError((ae, be))
    records = [json.loads(next(line for line in out.splitlines() if line.startswith("{"))) for out in (a,b)]
    assert [r["status"] for r in records] == ["ok","conflict"], records
    assert [r["revision"] for r in records] == [expected, expected], records
    print(f"Concurrent {revision}: one success, one conflict, revision {expected}")
