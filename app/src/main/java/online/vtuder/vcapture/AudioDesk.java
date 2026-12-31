package online.vtuder.vcapture;

import android.content.Context;
import android.media.*;
import android.media.projection.MediaProjection;
import android.net.Uri;
import java.io.*;
import java.nio.*;
import java.util.*;

/** Streams decoded PCM a block at a time, mixes a live mono microphone and encodes stereo AAC-LC. */
final class AudioDesk implements Show.Audio,Closeable {
    static class Problem extends IOException {
        private static final long serialVersionUID=1;
        Problem(String s){super(s);}
    }
    private final Commentary mix;
    private MediaExtractor file;
    private MediaCodec dec,enc;
    private int rate=48000,channels;
    StudioFeed studio;
    private AudioRecord source;
    private AudioDeviceInfo usbDevice;
    private AudioManager manager;
    private Context app;
    private boolean usbInput;
    private long usbGrace,usbCheck;
    private boolean eos,ended,encoded,started;
    private long samples;
    private ShortBuffer decoded;
    private final short[] bed=new short[2048],voice=new short[1024];
    private final MediaCodec.BufferInfo di=new MediaCodec.BufferInfo(),ei=new MediaCodec.BufferInfo();
    private final ByteArrayOutputStream pending=new ByteArrayOutputStream(4096);
    private final byte[] block=new byte[4096];
    private final ByteBuffer pcm=ByteBuffer.wrap(block).order(ByteOrder.LITTLE_ENDIAN);
    AudioDesk(Commentary controls){mix=controls;}
    public int rate(){return rate;}
    void prepare(Context ctx,Uri uri,MediaProjection projection,boolean program,int audioKbps)throws Exception{
        if(uri!=null && program)openTrack(ctx,uri);
        Trace.step("音声 AAC 初期化 "+audioKbps+" kbps");
        MediaFormat output=MediaFormat.createAudioFormat("audio/mp4a-latm",rate,2);
        output.setInteger(MediaFormat.KEY_AAC_PROFILE,MediaCodecInfo.CodecProfileLevel.AACObjectLC);
        output.setInteger(MediaFormat.KEY_BIT_RATE,audioKbps*1000);output.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE,8192);
        try{
            enc=MediaCodec.createEncoderByType("audio/mp4a-latm");
            enc.configure(output,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);enc.start();
        }catch(Exception ex){EncoderSetup.codecError(ex);throw new Problem("AAC "+audioKbps+" kbps の初期化に失敗しました。音声ビットレートを変更してください。");}
        app=ctx.getApplicationContext();manager=ctx.getSystemService(AudioManager.class);
        usbInput=uri==null && projection==null && switcher==null && studio==null && program;
        for(AudioDeviceInfo d:manager.getDevices(AudioManager.GET_DEVICES_INPUTS)){
            int type=d.getType();
            if(type==AudioDeviceInfo.TYPE_USB_DEVICE || type==AudioDeviceInfo.TYPE_USB_HEADSET || type==AudioDeviceInfo.TYPE_USB_ACCESSORY){
                if(usbDevice==null || type==AudioDeviceInfo.TYPE_USB_DEVICE)usbDevice=d;
            }
        }
        if(program && uri==null){
            Trace.step(projection==null?"USB 音声入力":"端末の再生音声入力");
            if(projection==null){
                if(usbDevice==null)throw new Problem("USB音声入力がありません。入力音をオフにすると解説のみで配信できます。");
                source=record(false,usbDevice,null);
            }else source=record(false,null,projection);
        }
    }
    private static void release(AudioRecord recorder){
        if(recorder==null)return;
        try{recorder.stop();}catch(RuntimeException ignored){}
        try{recorder.release();}catch(RuntimeException ignored){}
    }
    private LiveMic.Source openMic()throws Exception{
        // The USB capture mode owns the USB audio device, so it keeps the ordinary microphone.
        if(!usbInput && FxRig.wanted(app)){
            FxRig rig=FxRig.get(app);mix.instrument=()->rig.usbInput;
            Trace.note("解説マイクにエフェクターの音を使用");return rig.source(rate);
        }
        mix.instrument=()->false;
        AudioDeviceInfo built=null,headset=null;
        for(AudioDeviceInfo d:manager.getDevices(AudioManager.GET_DEVICES_INPUTS)){
            if(d.getType()==AudioDeviceInfo.TYPE_BUILTIN_MIC)built=d;
            if(d.getType()==AudioDeviceInfo.TYPE_WIRED_HEADSET)headset=d;
        }
        final AudioDeviceInfo preferred=headset!=null?headset:built;
        if(preferred==null && usbInput)throw new Problem("別のマイクが見つかりません");
        final AudioRecord input=record(true,preferred,null);
        try{begin(input);}catch(Exception e){release(input);throw e;}
        return new LiveMic.Source(){
            long nextCheck;
            boolean silenced;
            public int read(short[] block){
                long now=System.nanoTime();
                if(now>=nextCheck){
                    nextCheck=now+250000000L;
                    AudioRecordingConfiguration config=input.getActiveRecordingConfiguration();
                    silenced=config!=null && config.isClientSilenced();
                }
                if(silenced)return 0;
                AudioDeviceInfo route=input.getRoutedDevice();
                if(preferred!=null && (route==null || route.getId()!=preferred.getId()))return 0;
                int n=input.read(block,0,block.length,AudioRecord.READ_NON_BLOCKING);
                if(n>0 && preferred!=null){
                    route=input.getRoutedDevice();
                    if(route==null || route.getId()!=preferred.getId())return 0;
                }
                return n;
            }
            public void close(){release(input);}
        };
    }
    BgmPlayer bgm;
    private final short[] backing=new short[2048];
    SwitchDesk switcher;
    RemoteTools privacy;
    boolean openTrack(Context ctx,Uri uri)throws Exception{return openTrack(ctx,uri,false);}
    boolean openMusic(Context ctx,Uri uri)throws Exception{return openTrack(ctx,uri,true);}
    int musicBlock(short[] out)throws Exception{
        int frames=decode(1024);
        System.arraycopy(bed,0,out,0,frames*2);
        return frames;
    }
    private boolean openTrack(Context ctx,Uri uri,boolean music)throws Exception{
        {
            if(!music)Trace.note("動画の音声トラック読込 MediaExtractor");file=new MediaExtractor();file.setDataSource(ctx,uri,null);
            for(int i=0;i<file.getTrackCount();i++){
                MediaFormat f=file.getTrackFormat(i);String mime=f.getString(MediaFormat.KEY_MIME);
                if(mime==null || !mime.startsWith("audio/"))continue;
                rate=f.getInteger(MediaFormat.KEY_SAMPLE_RATE);channels=f.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                if(!music)Trace.note("音声デコーダー "+rate+" Hz / "+channels+" ch");
                if((music?(rate<8000 || rate>96000):(rate!=48000 && rate!=44100)) || channels<1 || channels>2)
                    throw new Problem("音声は 44.1 / 48 kHz、モノラルかステレオのファイルを選んでください");
                file.selectTrack(i);dec=MediaCodec.createDecoderByType(mime);
                dec.configure(f,null,null,0);dec.start();break;
            }
        }
        if(!music && file!=null && dec==null)Trace.note("動画に音声トラックなし");
        return dec!=null;
    }
    short[] sourcePcm(int n)throws Exception{decode(n);return bed;}
    private long audioDeadline;
    void openUsb(AudioDeviceInfo device)throws Exception{
        usbDevice=device;
        source=record(false,device,null);
        begin(source);
        audioDeadline=System.nanoTime()+1800000000L;
    }
    void usbPcm(short[] out,int n)throws Exception{
        long now=System.nanoTime();
        AudioDeviceInfo route=source.getRoutedDevice();
        if(now>=usbCheck){
            usbCheck=now+250000000L;
            AudioRecordingConfiguration cfg=source.getActiveRecordingConfiguration();
            if(cfg!=null && cfg.isClientSilenced() && now>audioDeadline)throw new Problem("USB音声の競合");
        }
        if(route==null || route.getId()!=usbDevice.getId()){
            Arrays.fill(out,(short)0);
            if(now>audioDeadline)throw new Problem("USB音声の経路がありません");
            return;
        }
        read(source,out,n,usbDevice);
    }
    void openScreen(MediaProjection token)throws Exception{
        source=record(false,null,token);begin(source);
    }
    void screenPcm(short[] out,int n)throws Exception{read(source,out,n,null);}
    private AudioRecord record(boolean mono,AudioDeviceInfo device,MediaProjection projection)throws Exception{
        int mask=mono?AudioFormat.CHANNEL_IN_MONO:AudioFormat.CHANNEL_IN_STEREO;
        AudioFormat format=new AudioFormat.Builder().setSampleRate(rate).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(mask).build();
        AudioRecord.Builder builder=new AudioRecord.Builder().setAudioFormat(format)
            .setBufferSizeInBytes(Math.max(24576,AudioRecord.getMinBufferSize(rate,mask,AudioFormat.ENCODING_PCM_16BIT)*3));
        if(projection!=null){
            builder.setAudioPlaybackCaptureConfig(new AudioPlaybackCaptureConfiguration.Builder(projection)
                .addMatchingUsage(AudioAttributes.USAGE_MEDIA).addMatchingUsage(AudioAttributes.USAGE_GAME)
                .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN).excludeUid(android.os.Process.myUid()).build());
        }else builder.setAudioSource(mono?MediaRecorder.AudioSource.VOICE_RECOGNITION:MediaRecorder.AudioSource.MIC);
        AudioRecord r=builder.build();
        try{
            if(device!=null && !r.setPreferredDevice(device))throw new Problem("音声入力を選択できません。入力音とマイクの設定を確認してください。");
            return r;
        }catch(Exception e){release(r);throw e;}
    }
    private void begin(AudioRecord r)throws Exception{
        if(r==null)return;
        r.startRecording();
        if(r.getRecordingState()!=AudioRecord.RECORDSTATE_RECORDING)throw new Problem("音声入力を開始できません。別のアプリが使用中か確認してください。");
    }
    private void read(AudioRecord input,short[] dst,int n,AudioDeviceInfo expected)throws Exception{
        Arrays.fill(dst,(short)0);
        if(input==null)return;
        AudioDeviceInfo active=input.getRoutedDevice();
        if(expected!=null && (active==null || active.getId()!=expected.getId())){
            if(samples>rate/2)throw new Problem("音声経路を確保できません。USB入力音をオフにしてマイクのみでお試しください。");
            return;
        }
        int got=input.read(dst,0,n,AudioRecord.READ_NON_BLOCKING);
        if(got<0)throw new Problem("音声機器との接続が切れました AudioRecord="+got);
        if(expected!=null){
            active=input.getRoutedDevice();
            if(active==null || active.getId()!=expected.getId())Arrays.fill(dst,(short)0);
        }
    }
    private int decode(int frames)throws Exception{
        int pos=0;
        long stop=System.nanoTime()+2000000000L;
        while(pos<frames){
            if(decoded!=null && decoded.remaining()>=channels){
                short v=decoded.get();bed[pos*2]=v;bed[pos*2+1]=channels==1?v:decoded.get();pos++;continue;
            }
            if(ended){Arrays.fill(bed,pos*2,frames*2,(short)0);return pos;}
            if(System.nanoTime()>stop || Thread.currentThread().isInterrupted())throw new Problem("音声の読み込みが停止しました");
            if(!eos){
                int id=dec.dequeueInputBuffer(0);
                if(id>=0){
                    ByteBuffer b=dec.getInputBuffer(id);b.clear();
                    int bytes=file.readSampleData(b,0);
                    if(bytes<0){dec.queueInputBuffer(id,0,0,0,MediaCodec.BUFFER_FLAG_END_OF_STREAM);eos=true;}
                    else{dec.queueInputBuffer(id,0,bytes,file.getSampleTime(),0);file.advance();}
                }
            }
            int id=dec.dequeueOutputBuffer(di,2000);
            if(id==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){
                MediaFormat f=dec.getOutputFormat();channels=f.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                if(f.getInteger(MediaFormat.KEY_SAMPLE_RATE)!=rate || channels<1 || channels>2 ||
                    f.getInteger(MediaFormat.KEY_PCM_ENCODING,AudioFormat.ENCODING_PCM_16BIT)!=AudioFormat.ENCODING_PCM_16BIT)
                    throw new Problem("非対応の音声形式です。AAC-LCに変換してください。");
            }else if(id>=0){
                if(di.size>0){
                    ByteBuffer data=dec.getOutputBuffer(id);data.position(di.offset);data.limit(di.offset+di.size);
                    short[] copy=new short[di.size/2];data.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(copy);decoded=ShortBuffer.wrap(copy);
                }
                ended=(di.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;
                dec.releaseOutputBuffer(id,false);
            }
        }
        return pos;
    }
    public void rewind(){
        if(dec!=null){file.seekTo(0,MediaExtractor.SEEK_TO_PREVIOUS_SYNC);dec.flush();eos=false;ended=false;decoded=null;}
    }
    private void queue(byte[] data,int bytes,boolean last)throws Exception{
        int id=enc.dequeueInputBuffer(750000);
        if(id<0)throw new Problem("AACエンコーダーが応答しません");
        ByteBuffer b=enc.getInputBuffer(id);b.clear();b.put(data,0,bytes);
        enc.queueInputBuffer(id,0,bytes,samples*1000000L/rate,last?MediaCodec.BUFFER_FLAG_END_OF_STREAM:0);samples+=bytes/4;
    }
    public void feed(int frames)throws Exception{
        if(!started){begin(source);mix.mic.attach(this::openMic);started=true;}
        int channel=-1;
        if(switcher!=null)channel=switcher.read(bed,frames*2,bgm!=null && bgm.active());
        else if(studio!=null)studio.read(bed,frames*2);
        else if(dec!=null)decode(frames);
        else try{
            if(usbInput && mix.mic.capturing() && System.nanoTime()>=usbCheck){
                usbCheck=System.nanoTime()+250000000L;
                AudioRecordingConfiguration cfg=source.getActiveRecordingConfiguration();
                if(cfg!=null && cfg.isClientSilenced())throw new Problem("USB音声の競合");
            }
            read(source,bed,frames*2,usbInput?usbDevice:null);
            usbGrace=0;
        }catch(Problem lost){
            // A second capture can take the USB route. Drop commentary and allow routing to recover.
            if(!usbInput)throw lost;
            if(mix.mic.wanted()){
                mix.mic.fail();usbGrace=System.nanoTime()+2000000000L;
                Trace.note("USB音声を優先して解説マイクを解除");
            }
            if(usbGrace==0 || System.nanoTime()>usbGrace)throw lost;
            Arrays.fill(bed,(short)0);
        }
        ScreenPause guard=privacy==null?null:privacy.sharing;
        if(guard!=null)guard.audio(bed,frames*2,rate);
        mix.mic.pull(voice,frames);
        boolean withMusic=bgm!=null && bgm.read(backing,frames,channel);
        mix.mix(bed,voice,frames,rate,channel,withMusic?backing:null);
        pcm.clear();pcm.asShortBuffer().put(bed,0,frames*2);
        int n=Math.min(4096-pending.size(),frames*4);pending.write(block,0,n);
        if(pending.size()==4096){queue(pending.toByteArray(),4096,false);pending.reset();}
        if(n<frames*4)pending.write(block,n,frames*4-n);
    }
    public byte[] poll(boolean drain)throws Exception{
        while(!encoded){
            int id=enc.dequeueOutputBuffer(ei,drain?500000:0);
            if(id==MediaCodec.INFO_TRY_AGAIN_LATER)return null;
            if(id<0)continue;
            encoded=(ei.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;
            byte[] payload=null;
            if(ei.size>0 && (ei.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){
                payload=new byte[ei.size];ByteBuffer b=enc.getOutputBuffer(id);b.position(ei.offset);b.get(payload);
            }
            enc.releaseOutputBuffer(id,false);if(payload!=null)return payload;
        }
        return null;
    }
    public void end()throws Exception{queue(pending.toByteArray(),pending.size(),true);}
    public void close(){
        mix.mic.close();release(source);
        for(MediaCodec c:new MediaCodec[]{dec,enc})if(c!=null){try{c.stop();}catch(Exception ignored){}c.release();}
        if(file!=null)file.release();
    }
}
