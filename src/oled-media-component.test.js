import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as Vue from 'vue';
import * as media from './oled-media.js';
const source=fs.readFileSync(new URL('./components/OledMediaPreview.vue',import.meta.url),'utf8').split('<script setup>')[1].split('</script>')[0].replace(/import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];?/g,'');
/** @brief Exercise the real component with deterministic decoders and debounce timers. */
function harness() {
 const props=Vue.reactive({kind:2,disabled:false,upload:null}),jobs=new Map(),pending=[],events=[];let id=0,teardown;
 const context=vm.createContext({...Vue,...media,AbortController,File,
  walleOriginal:'original.png',fetch:async()=>({ok:true,blob:async()=>new Blob()}),
  defineProps:()=>props,defineEmits:()=>((...args)=>events.push(args)),onMounted:()=>{},onBeforeUnmount:fn=>{teardown=fn},
  setTimeout:fn=>{jobs.set(++id,fn);return id},clearTimeout:key=>jobs.delete(key),setInterval:()=>++id,clearInterval:()=>{},
  loadOledMedia:(file,kind,opts)=>new Promise(resolve=>pending.push({resolve,file,kind,opts})),
 });
 const scope=Vue.effectScope();const api=scope.run(()=>vm.runInContext(source+'\n({loadFile,selectFile,submit,reset,threshold,sharpness,crop,asset,converting,source})',context));
 return {props,api,pending,events,flush(){const list=[...jobs.values()];jobs.clear();list.forEach(fn=>fn())},close(){teardown();scope.stop()}};
}
/** @brief Fake an adjustable source, recording crop and processing options. */
function decoded() {return {width:800,height:600,closes:0,calls:[],close(){this.closes++},render(options){this.calls.push(options);return {kind:2,frames:1,bytes:new Uint8Array([options.threshold]),crc:options.threshold}}};}
const event=()=>({target:{files:[{name:'example.png'}],value:'example.png'}});

test('adjustments immediately block stale upload and submit exactly the current preview asset',async()=>{
 const h=harness(),image=decoded();
 const selecting=h.api.selectFile(event());h.pending[0].resolve(image);await selecting;h.flush();
 assert.equal(h.api.crop.value.width/h.api.crop.value.height,8/3);
 assert.equal(image.calls[0].crop.y,150);
 h.api.submit();assert.equal(h.events.length,1);assert.equal(h.events[0][1],h.api.asset.value);
 h.api.threshold.value=200;assert.equal(h.api.converting.value,true);
 h.api.submit();assert.equal(h.events.length,1);
 h.api.sharpness.value=1;h.flush();h.api.submit();
 assert.equal(h.events.length,2);assert.equal(h.events[1][1],h.api.asset.value);
 assert.equal(h.events[1][1].bytes[0],200);assert.equal(image.calls.at(-1).sharpness,1);
 h.props.disabled=true;h.api.submit();assert.equal(h.events.length,2);
 h.close();assert.equal(image.closes,1);
});

test('replacement and mode switches release obsolete media without overwriting the new asset',async()=>{
 const h=harness(),old=decoded(),latest=decoded();
 const a=h.api.selectFile(event()),b=h.api.selectFile(event());
 assert.equal(h.pending[0].opts.signal.aborted,true);
 h.pending[1].resolve(latest);await b;h.flush();const asset=h.api.asset.value;
 h.pending[0].resolve(old);await a;
 assert.equal(old.closes,1);assert.equal(h.api.asset.value,asset);
 h.props.kind=1;await Vue.nextTick();assert.equal(latest.closes,1);assert.equal(h.api.asset.value,null);
 h.close();
});

test('Wallé preset stages an inverted, cropped image without uploading', async () => {
 const h=harness(), image=decoded();
 const selecting=h.api.loadFile(null,true);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.pending[0].file.name,'Wallé Customs.png');
 h.pending[0].resolve(image); await selecting; h.flush();
 assert.equal(image.calls[0].invert,true);
 assert.equal(image.calls[0].crop.width/image.calls[0].crop.height,1354/576);
 assert.equal(h.events.length,0);
 h.close();
});
