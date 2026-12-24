import React,{useEffect,useRef,useState} from "react";
import {Dialog} from "radix-ui";
import {Link as Link2,X,Copy,ArrowSquareOut as ExternalLink,Check} from "@phosphor-icons/react";
import {Button} from "./components/ui/button";
import {Input} from "./components/ui/input";
import {isBoard} from "./board";
const recentKey="tier-table/recent-share";
function recent(){try{const id=localStorage.getItem(recentKey);return /^[0-9a-f]{32}$/.test(id||"")?id:null;}catch{return null;}}
const ownerKey=id=>"tier-table/share-owner/"+id;
function credential(id){try{return localStorage.getItem(ownerKey(id));}catch{return null;}}
export async function api(id,method="GET",payload) {
 const key=id&&credential(id),headers={"Accept":"application/json"};
 if(key)headers.Authorization="Bearer "+key;
 if(payload)headers["Content-Type"]="application/json";
 let res;try{res=await fetch("/api/boards"+(id?"/"+id:""),{method,headers,cache:"no-store",...(payload?{body:JSON.stringify(payload)}:{})});}catch{throw Error("共有サーバーに接続できませんでした。");}
 const json=await res.json().catch(()=>null);
 if(!res.ok){const msg=({400:"共有する表の内容を確認してください。",403:"このリンクでは変更を保存できません。",404:"この共有リンクは見つかりません。",422:"共有できるのは100ランク・2,000項目までです。名前とタイトルは500文字以内にしてください。",409:"ほかの端末で更新されました。最新版を読み込んでから変更してください。",413:"表が大きすぎるため共有できません。",429:"しばらく待ってからもう一度お試しください。"})[res.status]||"共有データを取得・保存できませんでした。";const err=Error(msg);err.status=res.status;throw err;}
 if(!json?.id||!isBoard(json.board)||!["view","edit"].includes(json.mode)||!Number.isInteger(json.version))throw Error("共有データを読み取れませんでした。");
 return json;
}
export function SharedLoader({id,Editor}){const [doc,setDoc]=useState(null),[err,setErr]=useState(""),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let live=true;api(id).then(x=>{if(live)setDoc(x);}).catch(e=>{if(live)setErr(e.message);});return()=>{live=false;};},[id,attempt]);
 if(!doc)return <main className="app-shell"><h1 className="text-2xl font-bold">Tier表</h1><p role={err?"alert":"status"} className="my-4">{err||"表を読み込み中"}</p>{err&&<div className="flex gap-3"><Button onClick={()=>{setErr("");setAttempt(a=>a+1);}}>再読み込み</Button><Button asChild variant="outline"><a href="/">自分の表を開く</a></Button></div>}</main>;
 return <Editor remote={doc} onRemote={setDoc}/>;
}
export function Share({board,remote,onRemote,dirty}) {
 const [show,setShow]=useState(false),[mode,setMode]=useState("view"),[out,setOut]=useState(null),[err,setErr]=useState(""),[busy,setBusy]=useState(false),[copied,setCopied]=useState(false);
 const linkRef=useRef(null),lastId=recent();
 const current=remote||out,owner=!!current?.isOwner,link=current?location.origin+"/t/"+current.id:"";
 const open=v=>{if(busy&&!v)return;setShow(v);if(v){setMode(remote?.mode||"view");setErr("");setOut(null);setCopied(false);}};
 const create=async()=>{setBusy(true);setErr("");try{localStorage.setItem("tier-table/check","1");localStorage.removeItem("tier-table/check");}catch{setErr("作成者の権限をこのブラウザに保存できません。");setBusy(false);return;}
 try{const created=await api(null,"POST",{board,mode});if(!created.ownerToken)throw Error("共有リンクの作成結果を確認できません。");localStorage.setItem(ownerKey(created.id),created.ownerToken);try{localStorage.setItem(recentKey,created.id);}catch{}setOut({...created,isOwner:true});}catch(e){setErr(e.message);}finally{setBusy(false);}};
 const change=async()=>{setBusy(true);setErr("");try{const updated=await api(current.id,"PATCH",{mode,version:current.version});if(remote)onRemote(updated);else setOut(updated);}catch(e){setErr(e.message);}finally{setBusy(false);}};
 return <Dialog.Root open={show} onOpenChange={open}><Dialog.Trigger asChild><Button variant="ghost" size="icon" title="共有" aria-label="共有"><Link2/></Button></Dialog.Trigger>{show&&<Dialog.Portal><Dialog.Overlay className="overlay"/><Dialog.Content className="dialog" aria-describedby={current?undefined:"share-note"}><div className="dialog-heading"><Dialog.Title>共有</Dialog.Title><Dialog.Close asChild><Button variant="ghost" size="icon" aria-label="閉じる"><X/></Button></Dialog.Close></div>
 {!current&&<Dialog.Description id="share-note" className="mb-4">今の表を共有リンクとして保存します。</Dialog.Description>}
 {(!current||owner)?<fieldset disabled={busy} className="share-modes"><legend className="sr-only">リンクの権限</legend>{[["view","閲覧のみ"],["edit","編集可"]].map(([v,label])=><label key={v}><input type="radio" name="share-mode" value={v} checked={mode===v} onChange={()=>setMode(v)}/>{label}</label>)}</fieldset>:<p>{current.mode==="view"?"閲覧のみ":"編集可"}</p>}
 {current&&<div className="field mt-4"><label htmlFor="shared-url">共有リンク</label><div className="url-field"><Input id="shared-url" value={link} readOnly onFocus={e=>e.target.select()} ref={linkRef}/><Button variant="ghost" size="icon" aria-label={copied?"コピーしました":"リンクをコピー"} title="リンクをコピー" onClick={async()=>{try{await navigator.clipboard.writeText(link);setCopied(true);}catch{linkRef.current?.focus();linkRef.current?.select();setErr("リンクを選択しました。コピーしてください。");}}}>{copied?<Check/>:<Copy/>}</Button></div></div>}
 {err&&<p role="alert" className="share-error">{err}</p>}
 <div className="actions">{!current&&lastId&&<Button asChild variant="outline"><a href={"/t/"+lastId} target="_blank" rel="noopener noreferrer"><ExternalLink/>前の共有表</a></Button>}{!current?<Button disabled={busy} onClick={create}>{busy?"作成中":"リンクを作成"}</Button>:<>{!remote&&<Button asChild variant="outline"><a target="_blank" rel="noopener noreferrer" href={link}><ExternalLink/>共有表を開く</a></Button>}{owner&&mode!==current.mode&&<Button disabled={busy||dirty} title={dirty?"先に表の変更を保存してください":undefined} onClick={change}>権限を保存</Button>}</>}</div>
 </Dialog.Content></Dialog.Portal>}</Dialog.Root>;
}
