import React,{useEffect,useState,useRef,useReducer} from "react";
import {createRoot} from "react-dom/client";
import {Dialog} from "radix-ui";
import {Image as ImageDown,FileArrowDown as FileDown,FileArrowUp as FileUp,FilePlus,PencilSimple as Pencil,Plus,DotsThree as MoreHorizontal,X,ArrowUp,ArrowDown,Trash as Trash2,Tray as Inbox,FloppyDisk as Save,ArrowClockwise as RotateCw,DotsSixVertical as GripVertical,ArrowUUpLeft as Undo2,ArrowUUpRight as Redo2,CaretDown as ChevronDown} from "@phosphor-icons/react";
import {newHistory,historyReducer} from "./history";
import {bindTouchDrag} from "./touch-drag";
import {SharedLoader,Share,api} from "./shared";
import {Button} from "./components/ui/button";
import {Input} from "./components/ui/input";
import {PALETTE,uid,initialBoard,pool,itemsAt,locate,moveItem,removeRank,shiftRank,isBoard,ink} from "./board";
import {parseMarkdown,parsePastedMarkdown,serializeMarkdown,renderPNG} from "./io";
const KEY="tier-table/board/1";
const defaultBoard=()=>{try{const b=JSON.parse(localStorage.getItem(KEY));if(isBoard(b))return b;}catch{}return initialBoard();};
function IButton({label,icon:Icon,...rest}){return <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} {...rest}><Icon aria-hidden="true"/></Button>;}
function download(blob,name){if(!(blob instanceof Blob)||!blob.size)throw new Error("空のファイルです。");const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.style.display="none";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
function fileName(name){return name.replace(/[\\/:*?"<>|\u0000-\u001f]/g,"_").replace(/^\.+/g,"").slice(0,100)||"tier-table";}
function App({remote=null,onRemote}){
 const locked=!!remote&&remote.mode==="view"&&!remote.isOwner;
 const [unsaved,setUnsaved]=useState(false),[writing,setWriting]=useState(false),[refreshNeeded,setRefreshNeeded]=useState(false);
 const [history,dispatchHistory]=useReducer(historyReducer,null,()=>newHistory(remote?.board||defaultBoard()));
 const {present:board,past:undo,future:redo}=history;
 const [dlg,setDlg]=useState(null),[error,setError]=useState(""),[persistError,setPersistError]=useState(false),[busy,setBusy]=useState(false),[drag,setDrag]=useState(null),[over,setOver]=useState(null),[entry,setEntry]=useState("");
 const shell=useRef(null),touchCommit=useRef(null);
 const exportText=useRef(null),entryRef=useRef(null),lastFocus=useRef(null);
 useEffect(()=>{if(!remote){try{localStorage.setItem(KEY,JSON.stringify(board));setPersistError(false);}catch{setPersistError(true);}}document.title=board.title==="Tier表"?"Tier表":board.title+" | Tier表";},[board]);
 const edit=b=>{if(!locked&&!writing&&b!==board){if(remote)setUnsaved(true);dispatchHistory({type:"edit",board:b});}};
 useEffect(()=>{if(!remote||!unsaved)return;const prevent=e=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",prevent);return()=>window.removeEventListener("beforeunload",prevent);},[remote,unsaved]);
 touchCommit.current=(id,target)=>{if(target)edit(moveItem(board,id,target.bucket,target.before));};
 useEffect(()=>{
   if(locked||writing)return;
   return bindTouchDrag(shell.current,{
     start:setDrag,hover:setOver,
     finish:(id,target)=>{setDrag(null);setOver(null);touchCommit.current(id,target);}
   });
 },[locked,writing]);
 const saveShared=async()=>{setWriting(true);setError("");try{const next=await api(remote.id,"PUT",{board,version:remote.version});onRemote(next);setUnsaved(false);setRefreshNeeded(false);}catch(e){setError(e.message);if(e.status===403||e.status===409)setRefreshNeeded(true);}finally{setWriting(false);}};
 const readShared=async()=>{setWriting(true);try{const next=await api(remote.id);onRemote(next);dispatchHistory({type:"reset",board:next.board});setUnsaved(false);setRefreshNeeded(false);setError("");}catch(e){setError(e.message);}finally{setWriting(false);close();}};
 const stepHistory=type=>{if(locked||writing||!(type==="undo"?undo:redo).length)return;if(remote)setUnsaved(true);dispatchHistory({type});};
 const open=d=>{lastFocus.current=document.activeElement;setDlg(d);};
 const close=()=>setDlg(null);
 const update=partial=>setDlg(d=>({...d,...partial}));
 const addItem=e=>{e.preventDefault();const name=entry.trim();if(!name)return;edit(itemsAt(board,"",xs=>[...xs,{id:uid(),name}]));setEntry("");entryRef.current?.focus();};
 const showItem=id=>{const h=locate(board,id);if(h)open({type:"item",id,name:h.item.name,dest:h.bucket});};
 const showRank=(r)=>open({type:"rank",id:r?.id||"",name:r?.name||"",color:r?.color||PALETTE[board.ranks.length%PALETTE.length]});
 const drop=(e,bucket,before)=>{e.preventDefault();e.stopPropagation();if(drag)edit(moveItem(board,drag,bucket,before));setDrag(null);setOver(null);};
 const zone=id=>({"data-bucket":id,onDragOver:e=>{if(drag){e.preventDefault();e.dataTransfer.dropEffect="move";setOver(id);}},onDrop:e=>drop(e,id)});
 const chips=(list,bucket)=>list.map(item=>(locked||writing)?<span className="item-chip" key={item.id}>{item.name}</span>:<button type="button" className={"item-chip"+(drag===item.id?" dragging":"")} key={item.id} data-item={item.id} draggable onDragStart={e=>{if(e.defaultPrevented)return;setDrag(item.id);e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",item.id);}} onDragEnd={()=>{setDrag(null);setOver(null);}} onDrop={e=>drop(e,bucket,item.id)} onClick={()=>showItem(item.id)} aria-label={item.name+"を編集"}><span className="item-grip" aria-hidden="true"><GripVertical size={14}/></span><span>{item.name}</span></button>);
 const save=e=>{e.preventDefault();const name=dlg.name?.trim();if(!name)return;
 if(dlg.type==="title")edit({...board,title:name});
 if(dlg.type==="rank"){const {id,color}=dlg;edit({...board,ranks:id?board.ranks.map(r=>r.id===id?{...r,name,color}:r):[...board.ranks,{id:uid(),name,color,items:[]}]});}
 if(dlg.type==="item")edit(moveItem(board,dlg.id,dlg.dest,undefined,name));
 close();};
 const importSource=(source,pasted=false)=>{
   if(locked||writing)return;
   if(new Blob([source]).size>2_000_000)throw new Error("2 MB以下のMarkdownを指定してください。");
   const parsed=pasted?parsePastedMarkdown(source):{mode:"replace",board:parseMarkdown(source)};
   const incoming=parsed.board;
   if(parsed.mode==="append"){
     const count=board.ranks.reduce((n,r)=>n+r.items.length,board.unranked.length);
     if(count+incoming.unranked.length>5000)throw new Error("項目は合計5,000件までです。");
     setError("");edit({...board,unranked:[...board.unranked,...incoming.unranked]});close();return;
   }
   if(!isBoard(incoming))throw new Error("ランクまたは項目を読み取れませんでした。");
   const untouched=!board.unranked.length&&board.title==="Tier表"&&board.ranks.length===5&&board.ranks.every((r,i)=>r.items.length===0&&r.name===["S","A","B","C","D"][i]&&r.color.toLowerCase()===PALETTE[i].toLowerCase());
   setError("");
   if(untouched){edit(incoming);close();}else setDlg({type:"import",incoming});
 };
 const readFile=async e=>{const f=e.target.files?.[0];e.target.value="";if(!f)return;
   try{if(f.size>2_000_000)throw new Error("2 MB以下のMarkdownを指定してください。");importSource(await f.text());}
   catch(err){setDlg(d=>d?.type==="readMd"?{...d,problem:err.message||"ファイルを読み込めませんでした。"}:d);}
 };
 const readPasted=e=>{e.preventDefault();try{importSource(dlg.text,true);}catch(err){update({problem:err.message||"Markdownを読み込めませんでした。"});}};
 const copyMarkdown=async()=>{const field=exportText.current;if(!field)return;
   try{await navigator.clipboard.writeText(field.value);if(field.isConnected)update({copied:true,problem:""});}
   catch{if(!field.isConnected)return;field.focus();field.select();update({copied:false,problem:"自動コピーできません。テキストを選択してコピーしてください。"});}
 };
 const exportFile=async type=>{try{setBusy(true);setError("");const blob=type==="png"?await renderPNG(board):new Blob([serializeMarkdown(board)],{type:"text/markdown;charset=utf-8"});download(blob,fileName(board.title)+"."+type);}catch(err){setError(err.message||"ファイルを書き出せませんでした。");}finally{setBusy(false);}};
 const dtitle=dlg?({title:"表の名前",item:"項目を編集",rank:dlg.id?"ランクを編集":"ランクを追加",remove:"項目を削除",removeRank:"ランクを削除",import:"表を読み込む",reload:"最新版を読み込む",newBoard:"新規作成",readMd:"Markdownを読み込む",writeMd:"Markdownを書き出す"})[dlg.type]:"";
 return <main className="app-shell" ref={shell}>
 {remote&&<div className="share-status">{locked?"閲覧のみ":unsaved?"未保存の変更":"共有中"}</div>}
 {error&&<div className="notice" role="alert">{error}{refreshNeeded&&<Button variant="outline" onClick={()=>open({type:"reload"})}><RotateCw/>最新版</Button>}{!refreshNeeded&&<IButton label="閉じる" icon={X} onClick={()=>setError("")}/>}</div>}
 {persistError&&<p className="notice" role="alert">このブラウザに保存できません。閉じる前にMarkdownを書き出してください。</p>}
 <h1 className="sr-only">{board.title}</h1>
 <section aria-label="ランク"><div className={"board"+(!board.ranks.length?" empty-board":"")}>{board.ranks.map(r=><div className={"tier-row"+(drag&&over===r.id?" drop-active":"")} key={r.id} {...zone(r.id)}><div className="rank-label" style={{backgroundColor:r.color,color:ink(r.color)}}>{r.name}</div><div className="row-content"><div className="chip-list">{chips(r.items,r.id)}</div>{!locked&&<IButton disabled={writing} label={r.name+"ランクを編集"} icon={MoreHorizontal} className="row-more" onClick={()=>showRank(r)}/>}</div></div>)}</div>
 {!locked&&<div className="add-rank"><Button disabled={writing} variant="ghost" size="sm" onClick={()=>showRank(null)}><Plus/>ランクを追加</Button></div>}</section>
 {board.title!=="Tier表"&&<p className="board-caption">{board.title}</p>}
 <details className="board-actions"><summary>表の操作<ChevronDown size={16} aria-hidden="true"/></summary>
 <div className="tools" role="group" aria-label="ファイル操作">{!locked&&<IButton disabled={writing} label="表の名前を変更" icon={Pencil} onClick={()=>open({type:"title",name:board.title})}/>}{!remote&&<IButton label="新規作成" icon={FilePlus} onClick={()=>open({type:"newBoard"})}/>}{!locked&&<div className="history-tools"><IButton label="元に戻す" icon={Undo2} disabled={!undo.length||writing} onClick={()=>stepHistory("undo")}/><IButton label="やり直す" icon={Redo2} disabled={!redo.length||writing} onClick={()=>stepHistory("redo")}/></div>}<span className="tool-sep" aria-hidden="true"/>{!locked&&<IButton disabled={writing} label="Markdownを読み込む" icon={FileUp} onClick={()=>open({type:"readMd",text:"",problem:""})}/>}<IButton label="Markdownを書き出す" icon={FileDown} onClick={()=>open({type:"writeMd",text:serializeMarkdown(board),copied:false,problem:""})}/><IButton label="PNG画像を書き出す" icon={ImageDown} disabled={busy} onClick={()=>exportFile("png")}/><Share board={board} remote={remote} onRemote={onRemote} dirty={unsaved||writing}/>{remote&&!locked&&unsaved&&<IButton label="共有表に保存" icon={Save} disabled={writing||refreshNeeded} onClick={saveShared}/>}</div>
 </details>
 <section className={"pool"+(drag&&over===""?" drop-active":"")} aria-label="未分類" {...zone("")}><div className="pool-head"><h2><Inbox size={17} aria-hidden="true"/>未分類</h2><span className="count" aria-label={board.unranked.length+"件"}>{board.unranked.length}</span></div><div className="pool-body">{board.unranked.length>0&&<div className="pool-chips chip-list">{chips(board.unranked,"")}</div>}
 {!locked&&<form className="entry" onSubmit={addItem}><label htmlFor="entry">項目名</label><div className="entry-field"><Input id="entry" ref={entryRef} disabled={writing} value={entry} onChange={e=>setEntry(e.target.value)}/><IButton label="項目を追加" icon={Plus} disabled={!entry.trim()||writing} type="submit"/></div></form>}</div></section>
 <Dialog.Root open={!!dlg} onOpenChange={v=>{if(!v)close();}}>{dlg&&<Dialog.Portal><Dialog.Overlay className="overlay"/><Dialog.Content className="dialog" aria-describedby={["remove","removeRank","import","reload","newBoard"].includes(dlg.type)?"dialog-hint":undefined} onCloseAutoFocus={e=>{e.preventDefault();if(lastFocus.current?.isConnected)lastFocus.current.focus();else entryRef.current?.focus();}}><div className="dialog-heading"><Dialog.Title>{dtitle}</Dialog.Title><IButton label="閉じる" icon={X} onClick={close}/></div>
 {dlg.type==="readMd"?<form onSubmit={readPasted}>
 <label className="field"><span>Markdownテキスト</span><textarea className="md-text" spellCheck={false} autoCapitalize="off" value={dlg.text} placeholder={"## S\n- 項目名"} onChange={e=>update({text:e.target.value,problem:""})}/></label>
 {dlg.problem&&<p className="share-error" role="alert">{dlg.problem}</p>}
 <div className="actions md-actions"><label className="md-file"><span>ファイルを選ぶ</span><input type="file" aria-label="Markdownファイルを選ぶ" accept=".md,.markdown,.txt,text/markdown,text/plain" onChange={readFile}/></label><Button type="submit" disabled={!dlg.text.trim()||locked||writing}>読み込む</Button></div>
 </form>:dlg.type==="writeMd"?<>
 <label className="field"><span>Markdownテキスト</span><textarea className="md-text" readOnly ref={exportText} spellCheck={false} value={dlg.text}/></label>
 {dlg.problem&&<p className="share-error" role="alert">{dlg.problem}</p>}
 <div className="actions md-actions"><Button variant="outline" disabled={busy} onClick={()=>exportFile("md")}>ファイルを保存</Button><Button onClick={copyMarkdown}>{dlg.copied?"コピーしました":"コピー"}</Button></div><span role="status" className="sr-only">{dlg.copied?"Markdownをコピーしました":""}</span>
 </>:["title","rank","item"].includes(dlg.type)?<form onSubmit={save}><label className="field"><span>{dlg.type==="rank"?"ランク名":dlg.type==="item"?"項目名":"タイトル"}</span><Input autoFocus value={dlg.name} required onFocus={e=>e.target.select()} onChange={e=>update({name:e.target.value})}/></label>
 {dlg.type==="rank"&&<><div className="field"><span>色</span><div className="colors">{PALETTE.map(c=><button type="button" key={c} style={{background:c}} aria-label={c} title={c} aria-pressed={dlg.color.toLowerCase()===c.toLowerCase()} onClick={()=>update({color:c})}/>) }<input type="color" aria-label="色を選ぶ" value={dlg.color} onChange={e=>update({color:e.target.value})}/></div></div>{dlg.id&&<div className="rank-order"><span>並び順</span><div><IButton label="上に移動" icon={ArrowUp} disabled={board.ranks[0]?.id===dlg.id} onClick={()=>edit(shiftRank(board,dlg.id,-1))}/><span aria-live="polite">{board.ranks.findIndex(r=>r.id===dlg.id)+1} / {board.ranks.length}</span><IButton label="下に移動" icon={ArrowDown} disabled={board.ranks.at(-1)?.id===dlg.id} onClick={()=>edit(shiftRank(board,dlg.id,1))}/></div></div>}</>}
 {dlg.type==="item"&&<label className="field"><span>移動先</span><div className="selectwrap"><select value={dlg.dest} onChange={e=>update({dest:e.target.value})}><option value="">未分類</option>{board.ranks.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select><ChevronDown size={15} aria-hidden="true"/></div></label>}
 <div className="actions">{dlg.id&&<IButton className="delete-btn" label={dlg.type==="rank"?"ランクを削除":"項目を削除"} icon={Trash2} onClick={()=>update({type:dlg.type==="rank"?"removeRank":"remove"})}/>}<Button type="submit" disabled={!dlg.name.trim()}>{dlg.type==="rank"&&!dlg.id?"追加":"保存"}</Button></div></form>:<><Dialog.Description id="dialog-hint">{dlg.type==="remove"?("「"+locate(board,dlg.id)?.item.name+"」を表から削除します。"):dlg.type==="removeRank"?("「"+board.ranks.find(r=>r.id===dlg.id)?.name+"」を削除します。ランク内の項目は未分類に戻ります。"):dlg.type==="reload"?"未保存の変更を破棄して、共有表を読み直します。":dlg.type==="newBoard"?"現在の表を空の新しい表に置き換えます。元に戻すこともできます。":("今の表を「"+dlg.incoming.title+"」に置き換えます。")}</Dialog.Description><div className="actions"><Button variant="outline" onClick={close}>キャンセル</Button><Button onClick={()=>{if(dlg.type==="reload"){readShared();return;}if(dlg.type==="newBoard"){edit(initialBoard());setEntry("");setError("");close();return;}if(dlg.type==="remove"){const h=locate(board,dlg.id);if(h)edit(itemsAt(board,h.bucket,items=>items.filter(i=>i.id!==dlg.id)));}else if(dlg.type==="removeRank")edit(removeRank(board,dlg.id));else edit(dlg.incoming);close();}}>{dlg.type==="newBoard"?"作成する":["import","reload"].includes(dlg.type)?"読み込む":"削除"}</Button></div></>}
 </Dialog.Content></Dialog.Portal>}</Dialog.Root></main>;
}
const shareId=/^\/t\/([0-9a-f]{32})\/?$/i.exec(location.pathname)?.[1];
createRoot(document.getElementById("root")).render(shareId?<SharedLoader id={shareId} Editor={App}/>:location.pathname.startsWith("/t/")?<main className="app-shell"><h1>共有リンクは見つかりません</h1><a className="underline" href="/">自分の表を開く</a></main>:<App/>);
