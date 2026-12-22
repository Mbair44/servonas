#include <sys/types.h>
#include <sys/ipc.h>
#include <sys/shm.h>
#include <sys/mman.h>
#include <errno.h>
#include <unistd.h>
#include <string.h>
static size_t segment_size;
static void *segment;
static int local_shmget(key_t key,size_t size,int flags){
 (void)key;
 if(!(flags&IPC_CREAT)){errno=ENOENT;return -1;}
 segment_size=size;return 12345;
}
static void *local_shmat(int id,const void *addr,int flags){
 (void)id;(void)addr;(void)flags;
 segment=mmap(NULL,segment_size,PROT_READ|PROT_WRITE,MAP_SHARED|MAP_ANON,-1,0);
 return segment==MAP_FAILED?(void*)-1:segment;
}
static int local_shmctl(int id,int cmd,struct shmid_ds *buf){
 (void)id;
 if(cmd==IPC_STAT && buf){memset(buf,0,sizeof(*buf));buf->shm_nattch=1;return 0;}
 if(cmd==IPC_RMID)return 0;
 errno=EINVAL;return -1;
}
static int local_shmdt(const void *addr){return munmap((void*)addr,segment_size);}
#define INTERPOSE(replacement,original) __attribute__((used)) static struct {const void *replacement_ptr;const void *original_ptr;} interpose_##original __attribute__((section("__DATA,__interpose")))={(const void*)&replacement,(const void*)&original};
INTERPOSE(local_shmget,shmget)
INTERPOSE(local_shmat,shmat)
INTERPOSE(local_shmctl,shmctl)
INTERPOSE(local_shmdt,shmdt)
#include <sys/sem.h>
#include <stdarg.h>
#include <time.h>
#include <stdatomic.h>
struct local_semset { int count; _Atomic int values[256]; };
static struct local_semset *sets[128];
static int local_semget(key_t key,int count,int flags){
 (void)key;
 if(!(flags&IPC_CREAT)||count>256){errno=ENOENT;return -1;}
 for(int i=0;i<128;i++)if(!sets[i]){
  void *p=mmap(NULL,sizeof(struct local_semset),PROT_READ|PROT_WRITE,MAP_SHARED|MAP_ANON,-1,0);
  if(p==MAP_FAILED)return -1;
  sets[i]=p;sets[i]->count=count;return 20000+i;
 }
 errno=ENOSPC;return -1;
}
static int local_semctl(int id,int n,int cmd,...){
 int i=id-20000;if(i<0||i>=128||!sets[i]){errno=EINVAL;return -1;}
 if(cmd==IPC_RMID){sets[i]=NULL;return 0;}
 if(n<0||n>=sets[i]->count){errno=EINVAL;return -1;}
 if(cmd==SETVAL){va_list ap;va_start(ap,cmd);int v=va_arg(ap,int);va_end(ap);atomic_store(&sets[i]->values[n],v);return 0;}
 if(cmd==GETVAL)return atomic_load(&sets[i]->values[n]);
 errno=EINVAL;return -1;
}
static int local_semop(int id,struct sembuf *ops,size_t count){
 int i=id-20000;if(i<0||i>=128||!sets[i]||count!=1){errno=EINVAL;return -1;}
 int n=ops[0].sem_num, delta=ops[0].sem_op;
 if(n>=sets[i]->count){errno=EINVAL;return -1;}
 _Atomic int *v=&sets[i]->values[n];
 for(;;){int old=atomic_load(v);
  if((delta==0&&old==0)||(delta!=0&&old+delta>=0&&atomic_compare_exchange_weak(v,&old,old+delta)))return 0;
  if(ops[0].sem_flg&IPC_NOWAIT){errno=EAGAIN;return -1;}
  struct timespec t={0,1000000};nanosleep(&t,NULL);
 }
}
INTERPOSE(local_semget,semget)
INTERPOSE(local_semctl,semctl)
INTERPOSE(local_semop,semop)
