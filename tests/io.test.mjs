import test from "node:test";
import assert from "node:assert/strict";
import {parseMarkdown,serializeMarkdown} from "../src/io.js";
const sample = {title:"好きな | 音 #",ranks:[
  {name:"候補",color:"#bA102E",items:[{name:"みかん🍊, 牛乳"},{name:"<br> | [1] `2` & &#10; A\\B"},{name:" 名前\n続き "}]},
  {name:"A",color:"#6c0e39",items:[]},
  {name:"A",color:"#80b712",items:[{name:"🥑"}]},
],unranked:[{name:"同名"},{name:"同名"}]};
const stripIds = board => JSON.parse(JSON.stringify(board,(k,v)=>k==="id"?undefined:v));
test("Markdown roundtrip preserves titles, order, colors, empties, unranked, duplicate names and literal markup",()=>{
 const given=stripIds(sample), decoded=parseMarkdown(serializeMarkdown(given));
 assert.deepEqual(stripIds(decoded),given);
 assert.notEqual(decoded.unranked[0].id,decoded.unranked[1].id);
});
test("table syntax with reordered columns, optional colour and escaped pipes",()=>{
 const data=parseMarkdown("# ABC\n\n| 項目1 | Rank | 項目2 |\n| --- | :---: | ---: |\n| あ\\|い | S | う<br />え |");
 assert.equal(data.title,"ABC"); assert.deepEqual(data.ranks[0].items.map(x=>x.name),["あ|い","う","え"]);
});
test("read heading lists and queue candidates without evaluating HTML",()=>{
 const b=parseMarkdown("# 曲\n\n## B\n* <b>曲A</b>\n## S\n- 曲B\n## 候補\n- 曲C\n+ 曲D");
 assert.deepEqual(b.ranks.map(r=>r.name),["B","S"]);assert.equal(b.ranks[0].items[0].name,"<b>曲A</b>");assert.deepEqual(b.unranked.map(i=>i.name),["曲C","曲D"]);
});
test("fenced examples do not become data",()=>{
 const b=parseMarkdown("~~~md\n## 無視する\n- NG\n~~~\n## A\n- OK");assert.deepEqual(b.ranks.map(r=>r.name),["A"]);
});
test("invalid file and color yield actionable errors",()=>{
 assert.throws(()=>parseMarkdown("not a table"),/Markdown表/);
 assert.throws(()=>parseMarkdown("| ランク | 色 | 項目 |\n| --- | --- | --- |\n| A | blue | あ |"),/色は/);
 assert.throws(()=>parseMarkdown("| ランク | 項目 |\n| --- | --- |"),/行がありません/);
 assert.deepEqual(stripIds(parseMarkdown(serializeMarkdown({title:"表",ranks:[],unranked:[]}))),{title:"表",ranks:[],unranked:[]});
});
