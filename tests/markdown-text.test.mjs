import test from "node:test";
import assert from "node:assert/strict";
import {parseMarkdown,parsePastedMarkdown,serializeMarkdown} from "../src/io.js";
const list = Array.from({length:147},(_,i)=>"- バンド"+(i+1)).join("\n");
test("a bare Markdown list appends ordered candidates, even inside a single Markdown code block",()=>{
 for(const src of [list,"\n```markdown\n"+list+"\n```\n","~~~md\r\n"+list.replaceAll("\n","\r\n")+"\r\n~~~"]){
   const {mode,board}=parsePastedMarkdown(src);assert.equal(mode,"append");assert.equal(board.unranked.length,147);
   assert.equal(board.unranked[0].name,"バンド1");assert.equal(board.unranked.at(-1).name,"バンド147");
 }
 assert.throws(()=>parseMarkdown(list));assert.throws(()=>parsePastedMarkdown("   "));assert.throws(()=>parsePastedMarkdown("あ".repeat(670000)),/2 MB/);
});
test("ranked and serialized Markdown still replace the board; embedded fenced examples are ignored",()=>{
 const ranked=parsePastedMarkdown("# 曲\n## S\n- 一番\n## 候補\n- 次");
 assert.equal(ranked.mode,"replace");const round=parsePastedMarkdown("```md\n"+serializeMarkdown(ranked.board)+"```");
 assert.equal(serializeMarkdown(round.board),serializeMarkdown(ranked.board));
 const mixed=parsePastedMarkdown("```md\n- 例\n```\n## S\n- 本文");assert.equal(mixed.mode,"replace");assert.deepEqual(mixed.board.ranks[0].items.map(i=>i.name),["本文"]);
});