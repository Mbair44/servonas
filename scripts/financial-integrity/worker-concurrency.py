import os,subprocess,time
from pathlib import Path
root=Path(os.environ['PGHOST']).parent
assert root.name.startswith('servonas-worker-test.') and str(root/'socket')==os.environ['PGHOST']
cmd=['psql','-X','-qAt','-v','ON_ERROR_STOP=1','-d','postgres']
def query(s):return subprocess.check_output(cmd+['-c',s],text=True).strip()
assert query("select coalesce(inet_server_addr()::text,'unix')||'|'||current_setting('data_directory')")=='unix|'+str(root/'data')
query("insert into release_drain.workers(worker) values ('concurrent'); select release_drain.pause();")
g=int(query("select generation from release_drain.control"))
assert all(x=='t' for x in query(f"select release_drain.ack(worker,{g}) from release_drain.workers").splitlines())
assert query('select release_drain.resume()')=='t'
env=dict(os.environ,PGAPPNAME='synthetic-claim-holder')
p=subprocess.Popen(cmd+['-c',"begin; select release_drain.claim('concurrent','00000000-0000-0000-0000-000000000099'); select pg_sleep(2); commit;"],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env=env)
deadline=time.monotonic()+8
while query("select count(*) from pg_stat_activity where application_name='synthetic-claim-holder' and wait_event='PgSleep'")!='1':
 if time.monotonic()>deadline: raise RuntimeError('Claim holder did not enter test barrier')
 time.sleep(.03)
start=time.monotonic()
g=int(query('select release_drain.pause()'))
elapsed=time.monotonic()-start
assert p.wait(timeout=10)==0 and elapsed>0.5, 'Pause did not serialize with claim'
assert all(x=='t' for x in query(f"select release_drain.ack(worker,{g}) from release_drain.workers").splitlines())
assert query('select release_drain.drained()')=='f'
assert query("select release_drain.finish('00000000-0000-0000-0000-000000000099','settled')")=='t'
assert query('select release_drain.drained()')=='t'
assert query('select release_drain.resume()')=='t'
print('Concurrent pause serialized with active claim and resumes only after settlement PASS')
