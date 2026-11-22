import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHardwareInfoResponse as parse} from './protocol.js';
test('hardware report validates version, length, status and boot evidence', () => {
  const packet = bytes => ({status:0,payload:Uint8Array.from(bytes)});
  assert.equal(parse(packet([1,1,1,0])).revision, 'A');
  assert.equal(parse(packet([1,2,1,255])).revision, 'B');
  assert.equal(parse(packet([1,0,2,7])).revision, 'Unknown');
  assert.equal(parse(packet([1,0,0,0])).revision, 'Unknown');
  for (const bytes of [[2,2,1,255],[1,2,1],[1,2,1,0],[1,1,1,255],[1,0,1,0],[1,0,2,255],[1,3,1,0]])
    assert.throws(() => parse(packet(bytes)), /Malformed/);
  assert.throws(() => parse({status:1,payload:new Uint8Array()}), /failed/);
  assert.equal(parse({status:2}).revision, 'A');
  assert.equal(parse({status:2}).reported, false);
});
