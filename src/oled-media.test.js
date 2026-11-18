import test from 'node:test';
import assert from 'node:assert/strict';
import { packOledFrame, oledVideoTimes, oledCrc32, OLED_FRAME_BYTES } from './oled-media.js';

test('blue-only SSD1315 page packing preserves edge pixels and transparency', () => {
  const rgba = new Uint8Array(128 * 48 * 4);
  for (const [x, y] of [[0, 0], [127, 47], [64, 8]]) rgba.set([255, 255, 255, 255], (y * 128 + x) * 4);
  rgba.set([255, 255, 255, 0], 4);
  const bytes = packOledFrame(rgba);
  assert.equal(bytes.length, OLED_FRAME_BYTES);
  assert.equal(bytes[0], 1);
  assert.equal(bytes[767], 128);
  assert.equal(bytes[128 + 64], 1);
  assert.equal(bytes.reduce((a, b) => a + b, 0), 130);
  assert.throws(() => packOledFrame(new Uint8Array(1024)));
});

test('15 fps conversion enforces three seconds and a maximum of 45 frames', () => {
  assert.equal(oledVideoTimes(3).length, 45);
  assert.equal(oledVideoTimes(3)[44], 44 / 15);
  assert.deepEqual(oledVideoTimes(0.01), [0]);
  assert.equal(oledVideoTimes(1).length, 15);
  for (const duration of [0, -1, NaN, Infinity, 3.001]) assert.throws(() => oledVideoTimes(duration));
});

test('asset CRC matches the published CRC32 check vector', () => {
  assert.equal(oledCrc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('crop defaults to blue-area aspect and remains inside portrait/landscape bounds', async () => {
  const { oledImageCrop } = await import('./oled-media.js');
  assert.deepEqual(oledImageCrop(800,600),{x:0,y:150,width:800,height:300});
  for(const [w,h] of [[100,1000],[1200,100],[128,48]]) for(const zoom of [1,2,4]) for(const x of [0,.5,1]) for(const y of [0,.5,1]) {
    const r=oledImageCrop(w,h,{zoom,x,y});
    assert(Math.abs(r.width/r.height-8/3)<1e-10);
    assert(r.x>=0 && r.y>=0 && r.x+r.width<=w+.001 && r.y+r.height<=h+.001);
  }
  assert.deepEqual(oledImageCrop(800,600,{aspect:1}),{x:100,y:0,width:600,height:600});
  for(const options of [{zoom:0},{zoom:5},{aspect:0},{x:-1},{y:2},{zoom:NaN}])assert.throws(()=>oledImageCrop(800,600,options));
});

test('threshold changes pixel occupancy and sharpening restores a dim edge without lighting transparency', () => {
  const rgba=new Uint8Array(128*48*4);
  for(let i=0;i<128*48;i++)rgba.set([100,100,100,255],i*4);
  const center=24*128+64;rgba.set([125,125,125,255],center*4);
  const on=(bytes,x,y)=>!!(bytes[(y>>3)*128+x]&(1<<(y&7)));
  assert.equal(on(packOledFrame(rgba,128,0),64,24),false);
  assert.equal(on(packOledFrame(rgba,128,1),64,24),true);
  assert.equal(on(packOledFrame(rgba,128,1),63,24),false);
  assert.equal(on(packOledFrame(rgba,90,0),63,24),true);
  rgba.set([255,255,255,0],center*4);
  assert.equal(on(packOledFrame(rgba,0,2),64,24),false);
  assert.deepEqual(packOledFrame(new Uint8Array(rgba.length),0,2),new Uint8Array(768));
  for(const strength of [-1,2.1,NaN])assert.throws(()=>packOledFrame(rgba,128,strength));
  for(const threshold of [-1,256,NaN])assert.throws(()=>packOledFrame(rgba,threshold));
});

test('cached decoder crops with source coordinates and releases its bitmap after editing', async () => {
  const {loadOledMedia}=await import('./oled-media.js');
  const priorDocument=globalThis.document,priorBitmap=globalThis.createImageBitmap;
  const calls=[];let closes=0,decodes=0;
  const rgba=new Uint8Array(128*48*4).fill(255);
  globalThis.document={createElement:()=>({getContext:()=>({clearRect(){},drawImage(...args){calls.push(args)},getImageData:()=>({data:rgba})})})};
  globalThis.createImageBitmap=async()=>{decodes++;return {width:800,height:600,close(){closes++}}};
  try {
    const source=await loadOledMedia({size:10},2);
    const crop={x:0,y:150,width:800,height:300};
    const a=source.render({crop,threshold:128,sharpness:1});
    assert.deepEqual(calls[0].slice(1),[0,150,800,300,0,0,128,48]);
    assert.equal(a.bytes.length,768);assert.equal(a.crc,oledCrc32(a.bytes));
    source.render({crop,threshold:220});assert.equal(decodes,1);
    assert.throws(()=>source.render({crop:{...crop,x:800}}));
    source.close();assert.equal(closes,1);assert.throws(()=>source.render());
    const abort=new AbortController();abort.abort();
    await assert.rejects(loadOledMedia({size:10},2,{signal:abort.signal}));
    assert.equal(closes,2);
  }finally{globalThis.document=priorDocument;globalThis.createImageBitmap=priorBitmap;}
});

test('inversion leaves transparent padding off and ordered dithering reproduces mid-gray', () => {
  const rgba = new Uint8Array(128 * 48 * 4);
  rgba.set([0, 0, 0, 255]);
  assert.equal(packOledFrame(rgba, 128, 0, { invert: true })[0], 1);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([128, 128, 128, 255], i);
  const bytes = packOledFrame(rgba, 128, 0, { dither: true });
  const lit = [...bytes].reduce((sum, byte) => sum + byte.toString(2).replaceAll('0', '').length, 0);
  assert.equal(lit, 128 * 48 / 2);
});
