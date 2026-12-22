#include <stdlib.h>
#include <unistd.h>
int main(int argc,char **argv){
 (void)argc;
 const char *postgres=getenv("JIRA51A_POSTGRES"), *shim=getenv("JIRA51A_SHIM");
 if(!postgres||!shim)return 1;
 setenv("DYLD_INSERT_LIBRARIES",shim,1);
 argv[0]=(char *)postgres;
 execv(postgres,argv);
 return 1;
}
