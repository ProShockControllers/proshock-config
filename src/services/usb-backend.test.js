import test from "node:test";
import assert from "node:assert/strict";
import { readUsbBackend, selectUsbBackend } from "./usb-backend.js";
const client=(status,payload)=>({sendCommand:async(command,bytes)=>{
  assert.equal(command,0x21); return {status,payload:new Uint8Array(payload)};
}});
test("optional backend query distinguishes legacy DS4 from supported modes",async()=>{
  assert.equal(await readUsbBackend(client(2,[])),null);
  assert.equal(await readUsbBackend(client(0,[0,0])),0);
  assert.equal(await readUsbBackend(client(0,[1,1])),1);
  await assert.rejects(readUsbBackend(client(0,[1,0])));
  await assert.rejects(readUsbBackend(client(1,[])));
});
test("mode selection validates target and acknowledgement before reconnect",async()=>{
  await selectUsbBackend({sendCommand:async(c,p)=>{assert.equal(c,0x21);assert.deepEqual([...p],[1]);return {status:0,payload:new Uint8Array([0,1])};}},1);
  await assert.rejects(selectUsbBackend(client(0,[0,0]),1));
  await assert.rejects(selectUsbBackend(client(7,[]),1));
  await assert.rejects(selectUsbBackend(client(0,[0,0]),2));
});

test("remembered selection explicitly applies boot preference without sending Save", async () => {
  const sent = [];
  await selectUsbBackend({sendCommand: async(c,p) => {
    sent.push([c, [...p]]); return {status:0,payload:new Uint8Array([0,1])};
  }}, 1, true);
  assert.deepEqual(sent, [[0x21, [1,1]]]);
});
