import subprocess as sp, json, time
rx=sp.Popen(['ffmpeg','-nostdin','-v','fatal','-y','-listen','1','-timeout','12','-i','rtmp://127.0.0.1:19458/live/switch','-c','copy','received.flv'])
try:
    time.sleep(.6)
    sp.run(['java','-cp','.','online.vtuder.vcapture.SwitchTest','send'],check=True,timeout=20)
    assert rx.wait(timeout=15)==0
finally:
    if rx.poll() is None:rx.kill()
packets=json.loads(sp.check_output(['ffprobe','-v','error','-show_entries','packet=codec_type,dts','-of','json','received.flv']))['packets']
for track,spacing,count in [('video',125,96),('audio',22,563)]:
    ts=[int(p['dts']) for p in packets if p['codec_type']==track]
    assert len(ts)==count and all(0<y-x<=spacing for x,y in zip(ts,ts[1:])),(len(ts),track)
    print(track,len(ts),'packets, monotone timestamps')
raw=sp.check_output(['ffmpeg','-v','error','-xerror','-i','received.flv','-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','-'])
for i,color in enumerate([0x202040,0xee2020,0x20eeee,0x2020ee,0x20ee20,0x202040,0x202040,0xeee020,0x202040,0xcc22ee,0x202040,0x20ee20]):
    offset=3*(i*8+4)
    assert all(abs(x-y)<15 for x,y in zip(raw[offset:offset+3],color.to_bytes(3,'big')))
print('PASS one loopback RTMP connection, 12 scenes including simulated USB, game and iPhone, no gaps')

import numpy as np
pcm=np.frombuffer(sp.check_output(['ffmpeg','-v','error','-i','received.flv','-ac','2','-ar','48000','-f','s16le','-']),dtype='<i2').reshape(-1,2)
for sec in (8,9,10):
    chunk=pcm[int((sec+.25)*48000):int((sec+.75)*48000)].astype(float)
    spec=np.abs(np.fft.rfft(chunk,axis=0))
    freq=2*spec.argmax(axis=0)
    amp=spec.max(axis=0)/12000
    if sec==9:
        assert tuple(freq)==(550,880) and amp.min()>4000,(freq,amp)
        print('PASS 44.1 -> 48 kHz, RTMP stereo tones',freq,'Hz')
    else:
        assert spec[275,0]<12000*150 and spec[440,1]<12000*150
        print('PASS no phone signals during', 'preview' if sec==8 else 'standby')
