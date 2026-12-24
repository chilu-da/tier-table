import test from 'node:test';
import assert from 'node:assert/strict';
import {newHistory,historyReducer} from '../src/history.js';
const edit=(state,board)=>historyReducer(state,{type:'edit',board});
const step=(state,type)=>historyReducer(state,{type});
test('undo and redo traverse multiple edits in order',()=>{
  let state=newHistory('a');
  state=edit(edit(state,'b'),'c');
  state=step(step(state,'undo'),'undo');
  assert.deepEqual(state,{past:[],present:'a',future:['b','c']});
  state=step(state,'redo');assert.equal(state.present,'b');
  state=step(state,'redo');assert.deepEqual(state,{past:['a','b'],present:'c',future:[]});
  assert.equal(step(state,'redo'),state);
});
test('new edits after undo clear redo; no-op does not',()=>{
  let state=step(edit(newHistory('a'),'b'),'undo');
  assert.equal(edit(state,'a'),state);
  state=edit(state,'c');assert.deepEqual(state,{past:['a'],present:'c',future:[]});
});
test('history retains 20 states and reset clears both directions',()=>{
  let state=newHistory(0);for(let i=1;i<=25;i++)state=edit(state,i);
  assert.equal(state.past.length,20);
  for(let i=0;i<20;i++)state=step(state,'undo');
  assert.equal(state.present,5);assert.equal(step(state,'undo'),state);
  assert.deepEqual(historyReducer(state,{type:'reset',board:99}),newHistory(99));
});
