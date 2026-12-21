#include <sys/types.h>
#include <sys/ipc.h>
#include <sys/shm.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <stdint.h>
static int name_for(int key,char *buf,size_t n){
 const char *ns=getenv("JIRA173_SHM_NAMESPACE");
 if(!ns||!*ns){errno=EINVAL;return -1;}
 for(const char *p=ns;*p;p++) if(!((*p>='a'&&*p<='z')||(*p>='0'&&*p<='9'))){errno=EINVAL;return -1;}
 if(snprintf(buf,n,"/j173_%s_%u",ns,(unsigned)key)>=(int)n){errno=EINVAL;return -1;}return 0;
}
static int test_shmget(key_t key,size_t size,int flags){
 char name[128];if(name_for((int)key,name,sizeof name))return -1;
 int of=O_RDWR;
 if(flags&IPC_CREAT)of|=O_CREAT;
 if(flags&IPC_EXCL)of|=O_EXCL;
 int fd=shm_open(name,of,0600);if(fd<0)return -1;
 struct stat st;
 if(fstat(fd,&st)<0){close(fd);return -1;}
 if(st.st_size==0&&size>0&&(flags&IPC_CREAT)){
  const char *log=getenv("JIRA173_SHM_LOG");
  if(log){FILE *f=fopen(log,"a");if(f){fprintf(f,"%s\n",name);fclose(f);}}
  if(ftruncate(fd,(off_t)size)<0){int e=errno;close(fd);shm_unlink(name);errno=e;return -1;}
 }else if(size>(size_t)st.st_size){close(fd);errno=EINVAL;return -1;}
 close(fd);return (int)key;
}
static struct {void *ptr;size_t size;} maps[128];
static void *test_shmat(int id,const void *addr,int flags){
 char name[128];if(name_for(id,name,sizeof name)||addr){errno=EINVAL;return (void*)-1;}
 int fd=shm_open(name,O_RDWR,0600);if(fd<0)return (void*)-1;
 struct stat st;if(fstat(fd,&st)<0){close(fd);return (void*)-1;}
 void *p=mmap(NULL,(size_t)st.st_size,(flags&SHM_RDONLY)?PROT_READ:PROT_READ|PROT_WRITE,MAP_SHARED,fd,0);
 int e=errno;close(fd);errno=e;if(p==MAP_FAILED)return (void*)-1;
 for(int i=0;i<128;i++)if(!maps[i].ptr){maps[i].ptr=p;maps[i].size=(size_t)st.st_size;return p;}
 munmap(p,(size_t)st.st_size);errno=ENOMEM;return (void*)-1;
}
static int test_shmdt(const void *p){
 for(int i=0;i<128;i++)if(maps[i].ptr==p){int r=munmap(maps[i].ptr,maps[i].size);maps[i].ptr=NULL;return r;}
 errno=EINVAL;return -1;
}
static int test_shmctl(int id,int cmd,struct shmid_ds *ds){
 char name[128];if(name_for(id,name,sizeof name))return -1;
 if(cmd==IPC_RMID)return shm_unlink(name);
 if(cmd!=IPC_STAT||!ds){errno=EINVAL;return -1;}
 int fd=shm_open(name,O_RDWR,0600);if(fd<0)return -1;
 struct stat st;int r=fstat(fd,&st);close(fd);if(r<0)return -1;
 memset(ds,0,sizeof *ds);ds->shm_segsz=(size_t)st.st_size;ds->shm_nattch=1;ds->shm_perm.uid=getuid();ds->shm_perm.cuid=getuid();return 0;
}
#define INTERPOSE(replacement,original) __attribute__((used)) static struct {const void *a;const void *b;} ip_##original __attribute__((section("__DATA,__interpose")))={(const void *)(uintptr_t)&replacement,(const void *)(uintptr_t)&original};
INTERPOSE(test_shmget,shmget)
INTERPOSE(test_shmat,shmat)
INTERPOSE(test_shmdt,shmdt)
INTERPOSE(test_shmctl,shmctl)
