import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as Vue from 'vue';
import * as media from './oled-media.js';
const source=fs.readFileSync(new URL('./components/OledMediaPreview.vue',import.meta.url),'utf8').split('<script setup>')[1].split('</script>')[0].replace(/import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];?/g,'');
/** @brief Exercise the real component with deterministic decoders and debounce timers. */
function harness(options = {}) {
 const props=Vue.reactive({kind:2,disabled:false,upload:null,...options}),jobs=new Map(),pending=[],events=[];let id=0,teardown,mount;
 const context=vm.createContext({...Vue,...media,AbortController,File,
  walleOriginal:'original.png',fetch:async()=>({ok:true,blob:async()=>new Blob()}),
  defineProps:()=>props,defineEmits:()=>((...args)=>{
    if (args[0] === 'draft') props.draft = args[1].file ? args[1] : undefined;
    else events.push(args);
  }),onMounted:fn=>{mount=fn},onBeforeUnmount:fn=>{teardown=fn},
  setTimeout:fn=>{jobs.set(++id,fn);return id},clearTimeout:key=>jobs.delete(key),setInterval:()=>++id,clearInterval:()=>{},
  loadOledMedia:(file,kind,opts)=>new Promise((resolve,reject)=>pending.push({resolve,reject,file,kind,opts})),
 });
 const scope=Vue.effectScope();const api=scope.run(()=>vm.runInContext(source+'\n({loadFile,selectFile,submit,reset,threshold,sharpness,crop,asset,converting,source,controls,filename,error,removeFile})',context));
 return {props,api,pending,events,mount,flush(){const list=[...jobs.values()];jobs.clear();list.forEach(fn=>fn())},close(){teardown();scope.stop()}};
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
 assert.equal(h.props.draft,undefined);
 h.close();
});

test('a remounted OLED editor restores the file, crop and tone controls without uploading or retaining decoded pixels', async () => {
  for (const kind of [1, 2]) {
    const first = harness({ kind });
    const file = new File(['sample'], kind === 2 ? 'sample.png' : 'sample.mp4');
    const selecting = first.api.loadFile(file);
    const original = decoded();
    first.pending[0].resolve(original);
    await selecting;
    const edits = { cropping: true, aspect: 'wide', zoom: 1.1, positionX: 0.3, positionY: 0.75, threshold: 87, sharpness: 1.2, dither: true, invert: true };
    for (const [key, value] of Object.entries(edits)) first.api.controls[key].value = value;
    const crop = first.api.crop.value;
    const draft = first.props.draft;
    assert.equal(draft.file, file);
    assert.equal(draft.pending, true);
    first.close(); first.flush();
    assert.equal(original.closes, 1);
    assert.equal(original.calls.length, 0);
    const reopened = harness({ kind, draft });
    reopened.mount();
    assert.equal(reopened.pending[0].file, file);
    reopened.pending[0].resolve(decoded());
    await new Promise(resolve => setImmediate(resolve)); reopened.flush();
    assert.equal(reopened.api.filename.value, file.name);
    assert.deepEqual(reopened.api.crop.value, crop);
    for (const [key, value] of Object.entries(edits)) assert.equal(reopened.api.controls[key].value, value);
    assert.equal(reopened.api.asset.value.bytes[0], 87);
    assert.equal(reopened.events.length, 0);
    reopened.api.submit();
    assert.equal(reopened.events[0][2], draft);
    draft.pending = false;
    reopened.api.controls.zoom.value = 1.2;
    assert.equal(reopened.props.draft.pending, true);
    assert.equal(draft.pending, false);
    reopened.api.removeFile();
    assert.equal(reopened.props.draft, undefined);
    assert.equal(reopened.api.asset.value, null);
    reopened.close();
  }
});

test('switching away during decode keeps the file and a bad replacement preserves the previous crop', async () => {
  const h = harness();
  const selecting = h.api.selectFile(event());
  const draft = h.props.draft;
  h.close();
  const obsolete = decoded();
  h.pending[0].resolve(obsolete);
  await selecting;
  assert.equal(obsolete.closes, 1);
  const current = harness({ draft });
  current.mount();
  current.pending[0].resolve(decoded());
  await new Promise(resolve => setImmediate(resolve));
  current.api.controls.zoom.value = 1.85;
  const bad = current.api.loadFile(new File(['invalid'], 'empty.png'));
  current.pending[1].reject(new Error('Decode failed'));
  await bad;
  assert.equal(current.pending[2].file.name, 'example.png');
  current.pending[2].resolve(decoded());
  await new Promise(resolve => setImmediate(resolve)); current.flush();
  assert.equal(current.api.controls.zoom.value, 1.85);
  assert.equal(current.api.error.value, 'Decode failed');
  assert.equal(current.events.length, 0);
  current.close();
});
