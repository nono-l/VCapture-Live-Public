/* Low-latency audio in and out for the effector. All calls for one handle come from one Java thread. */
#include <aaudio/AAudio.h>
#include <jni.h>
#include <stdlib.h>
#include <time.h>

typedef struct {AAudioStream *in,*out,*side;int inChannels,burst,outBurst,xruns;} Rig;
#define FN(r,name) JNIEXPORT r JNICALL Java_online_vtuder_vcapture_FxIo_##name

static AAudioStream *start(int input,int device,int channels,int rate,int preset) {
    AAudioStreamBuilder *b=NULL;AAudioStream *s=NULL;
    if (AAudio_createStreamBuilder(&b)!=AAUDIO_OK) return NULL;
    AAudioStreamBuilder_setDirection(b,input?AAUDIO_DIRECTION_INPUT:AAUDIO_DIRECTION_OUTPUT);
    if (device>0) AAudioStreamBuilder_setDeviceId(b,device);
    AAudioStreamBuilder_setChannelCount(b,channels);
    AAudioStreamBuilder_setSampleRate(b,rate);
    AAudioStreamBuilder_setFormat(b,AAUDIO_FORMAT_PCM_FLOAT);
    AAudioStreamBuilder_setPerformanceMode(b,preset<0?AAUDIO_PERFORMANCE_MODE_NONE:AAUDIO_PERFORMANCE_MODE_LOW_LATENCY);
    AAudioStreamBuilder_setSharingMode(b,AAUDIO_SHARING_MODE_EXCLUSIVE); /* falls back to shared */
    if (input) AAudioStreamBuilder_setInputPreset(b,preset);
    else {AAudioStreamBuilder_setUsage(b,AAUDIO_USAGE_MEDIA);AAudioStreamBuilder_setContentType(b,AAUDIO_CONTENT_TYPE_MUSIC);}
    aaudio_result_t r=AAudioStreamBuilder_openStream(b,&s);
    AAudioStreamBuilder_delete(b);
    if (r!=AAUDIO_OK) return NULL;
    if (AAudioStream_getFormat(s)!=AAUDIO_FORMAT_PCM_FLOAT || AAudioStream_getSampleRate(s)!=rate || AAudioStream_getChannelCount(s)!=channels) {
        AAudioStream_close(s);return NULL;
    }
    return s;
}
static void end(AAudioStream *s) {if (s) {AAudioStream_requestStop(s);AAudioStream_close(s);}}

FN(jlong,open)(JNIEnv *env,jclass c,jint device,jint channels,jint rate,jboolean clean) {
    Rig *r=calloc(1,sizeof(Rig));if (!r) return 0;
    /* 10 VOICE_PERFORMANCE: unprocessed, for live monitoring. 7 VOICE_COMMUNICATION: the phone's own noise reduction. */
    r->in=start(1,device,channels,rate,clean?7:10);
    if (!r->in) {free(r);return 0;}
    /* Never record from a different microphone than the one which was chosen. */
    int32_t got=AAudioStream_getDeviceId(r->in);
    if ((device>0 && got!=0 && got!=device) || AAudioStream_requestStart(r->in)!=AAUDIO_OK) {end(r->in);free(r);return 0;}
    r->inChannels=channels;r->burst=AAudioStream_getFramesPerBurst(r->in);
    return (jlong)(intptr_t)r;
}
FN(jboolean,pair)(JNIEnv *env,jclass c,jlong h,jint device,jint rate) {
    Rig *r=(Rig*)(intptr_t)h;
    r->side=start(1,device,1,rate,10);
    if (!r->side) return JNI_FALSE;
    int32_t got=AAudioStream_getDeviceId(r->side),first=AAudioStream_getDeviceId(r->in);
    if (got!=device || got==first || AAudioStream_requestStart(r->side)!=AAUDIO_OK) {end(r->side);r->side=NULL;return JNI_FALSE;}
    /* Wait for both, then throw away what is queued, so they run side by side from here. */
    float block[2048];int size=2048/r->inChannels;
    AAudioStream_read(r->side,block,64,500000000LL);
    while (AAudioStream_read(r->in,block,size,0)>0) {}
    while (AAudioStream_read(r->side,block,2048,0)>0) {}
    return JNI_TRUE;
}
FN(jint,readPair)(JNIEnv *env,jclass c,jlong h,jfloatArray data,jint frames) {
    Rig *r=(Rig*)(intptr_t)h;float block[2048];
    if (!r->side) return 0;
    if (frames>2048) frames=2048;
    int n=AAudioStream_read(r->side,block,frames,100000000LL);
    if (n>0) (*env)->SetFloatArrayRegion(env,data,0,n,block);
    return n;
}
FN(jboolean,monitor)(JNIEnv *env,jclass c,jlong h,jint device,jint rate) {
    Rig *r=(Rig*)(intptr_t)h;
    end(r->out);r->out=start(0,device,2,rate,0);
    if (!r->out) r->out=start(0,device,2,rate,-1); /* some Bluetooth outputs refuse low latency */r->xruns=0;
    if (!r->out) return JNI_FALSE;
    r->outBurst=AAudioStream_getFramesPerBurst(r->out);
    int size=r->outBurst*2;if (size<r->burst+r->outBurst) size=r->burst+r->outBurst;
    AAudioStream_setBufferSizeInFrames(r->out,size);
    if (AAudioStream_requestStart(r->out)!=AAUDIO_OK) {end(r->out);r->out=NULL;return JNI_FALSE;}
    return JNI_TRUE;
}
/* Interleaved input. Returns frames, 0 on timeout, below 0 when the device is gone. */
FN(jint,read)(JNIEnv *env,jclass c,jlong h,jfloatArray data,jint frames) {
    Rig *r=(Rig*)(intptr_t)h;float block[4096];
    if (frames*r->inChannels>4096) frames=4096/r->inChannels;
    int n=AAudioStream_read(r->in,block,frames,200000000LL);
    if (n>0) (*env)->SetFloatArrayRegion(env,data,0,n*r->inChannels,block);
    return n;
}
FN(jint,write)(JNIEnv *env,jclass c,jlong h,jfloatArray mono,jint frames) {
    Rig *r=(Rig*)(intptr_t)h;float one[2048],two[4096];
    if (!r->out) return 0;
    if (frames>2048) frames=2048;
    (*env)->GetFloatArrayRegion(env,mono,0,frames,one);
    for (int i=0;i<frames;i++) two[2*i]=two[2*i+1]=one[i];
    int n=AAudioStream_write(r->out,two,frames,0); /* a full buffer drops the excess instead of adding delay */
    int x=AAudioStream_getXRunCount(r->out);
    if (x>r->xruns) {
        r->xruns=x;
        int size=AAudioStream_getBufferSizeInFrames(r->out)+r->outBurst;
        /* Bluetooth and other slow outputs have large bursts. */
        if (size<=48*30 || size<=r->outBurst*4) AAudioStream_setBufferSizeInFrames(r->out,size);
    }
    return n;
}
static int64_t age(AAudioStream *s,int input,int rate) {
    int64_t frame,at;struct timespec t;
    if (!s || AAudioStream_getTimestamp(s,CLOCK_MONOTONIC,&frame,&at)!=AAUDIO_OK) return -1;
    clock_gettime(CLOCK_MONOTONIC,&t);
    int64_t now=t.tv_sec*1000000000LL+t.tv_nsec;
    int64_t position=input?AAudioStream_getFramesRead(s):AAudioStream_getFramesWritten(s);
    int64_t when=at+(position-frame)*1000000000LL/rate;
    return input?now-when:when-now;
}
/* 0 burst, 1 input delay in us, 2 output delay in us, 3 output dropouts, 4 lost input. Below 0 when unknown. */
FN(jint,info)(JNIEnv *env,jclass c,jlong h,jint what,jint rate) {
    Rig *r=(Rig*)(intptr_t)h;
    if (what==0) return r->burst;
    if (what==3) return r->xruns;
    if (what==4) return AAudioStream_getXRunCount(r->in)+(r->side?AAudioStream_getXRunCount(r->side):0);
    int64_t v=age(what==1?r->in:r->out,what==1,rate);
    return v<0 || v>2000000000LL?-1:(jint)(v/1000);
}
FN(void,close)(JNIEnv *env,jclass c,jlong h) {Rig *r=(Rig*)(intptr_t)h;end(r->in);end(r->side);end(r->out);free(r);}
