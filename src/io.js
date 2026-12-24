// Markdown stays plain text throughout. No HTML is inserted or URLs fetched.
const FALLBACK_COLORS = ["#ef9999", "#eab27e", "#e2c97c", "#acc593", "#93b2cf", "#b5a5d1"];
const UNTITLED = "Tier表";
const uid = () => globalThis.crypto.randomUUID();
const makeItem = name => ({ id: uid(), name });

function encode(text) {
  return String(text).replace(/[&<>|\\*_`\[\]~#\r\n]/g, c => `&#${c.codePointAt(0)};`)
    .replace(/^\s+|\s+$/g, s => Array.from(s, c => `&#${c.codePointAt(0)};`).join(""));
}

function decode(text) {
  const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
  return text.trim()
    .replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, "$1")
    .replace(/&(#(?:x[\da-f]+|\d+)|amp|lt|gt|quot|apos|nbsp);/gi, (all, key) => {
      if (key[0] !== "#") return entities[key.toLowerCase()];
      const hex = key[1].toLowerCase() === "x";
      const n = parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : all;
    });
}

function cells(line) {
  let list = [""];
  for (let i = 0; i < line.length; i++) {
    let c = line[i];
    if (c === "\\" && i + 1 < line.length) list[list.length - 1] += c + line[++i];
    else if (c === "|") list.push("");
    else list[list.length - 1] += c;
  }
  if (!list[0].trim()) list.shift();
  if (list.length && !list[list.length - 1].trim()) list.pop();
  return list;
}

function validColor(value) {
  const s = String(value ?? "").trim();
  if (/^#[\da-f]{6}$/i.test(s)) return s;
  if (/^#[\da-f]{3}$/i.test(s)) return "#" + s.slice(1).split("").map(c => c + c).join("");
  return undefined;
}

export function serializeMarkdown(board) {
  const rows = ["# " + encode(board.title || UNTITLED), "", "| ランク | 色 | 項目 |", "| --- | --- | --- |"];
  const row = (name, color, items) => `| ${encode(name)} | ${color} | ${items.map(i => encode(i.name)).join("<br>")} |`;
  board.ranks.forEach((r, i) => rows.push(row(r.name, validColor(r.color) || FALLBACK_COLORS[i % FALLBACK_COLORS.length], r.items)));
  rows.push(row("未分類", "—", board.unranked));
  return rows.join("\n") + "\n";
}

export function parseMarkdown(source) {
  if (typeof source !== "string" || source.length > 2_000_000) throw Error("2 MB以下のMarkdownファイルを選んでください。");
  const lines = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  let fence, count = 0;
  const content = lines.map(l => {
    const fenceLine = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(l);
    if (fence) {
      if (fenceLine && fenceLine[1][0] === fence[0] && fenceLine[1].length >= fence.length && !fenceLine[2].trim()) fence = undefined;
      return "";
    }
    if (fenceLine) { fence = fenceLine[1]; return ""; }
    return l.trim();
  });
  const board = {title: UNTITLED, ranks: [], unranked: []};
  const firstTitle = content.find(l => /^#\s+/.test(l));
  if (firstTitle) board.title = decode(firstTitle.replace(/^#\s+/, "")) || UNTITLED;
  function addRank(rawName, rawColor) {
    const name = decode(rawName);
    if (!name) throw Error("ランク名が空の行があります。");
    const color = validColor(rawColor);
    if (rawColor && !color && !/^(?:[-—–]|なし)$/u.test(rawColor.trim())) throw Error("色は #から始まる3桁か6桁で指定してください。");
    if (!color && /^(?:未分類|未配置|候補|候補一覧|候補リスト|unranked|pool|candidates)$/i.test(name)) return board.unranked;
    const rank = {id: uid(), name, color: color || FALLBACK_COLORS[board.ranks.length % FALLBACK_COLORS.length], items: []};
    board.ranks.push(rank);
    if (board.ranks.length > 512) throw Error("ランク数は512件まで読み込めます。");
    return rank.items;
  }
  function addItem(list, text) {
    const name = decode(text);
    if (!name) return;
    if (++count > 5000) throw Error("項目数は5,000件まで読み込めます。");
    list.push(makeItem(name));
  }
  for (let i = 0; i + 1 < content.length; i++) {
    if (!content[i].includes("|") || !content[i + 1].includes("|")) continue;
    const header = cells(content[i]).map(x => decode(x).trim());
    const sep = cells(content[i + 1]);
    if (header.length < 2 || header.length !== sep.length || !sep.every(s => /^:?-{3,}:?$/.test(s.trim()))) continue;
    const rankIdx = header.findIndex(s => /^(?:ランク(?:名)?|ティア|tier|rank)$/i.test(s));
    if (rankIdx < 0) continue;
    const colorIdx = header.findIndex(s => /^(?:色|カラー|colou?r)$/i.test(s));
    let rowCount = 0;
    for (let j = i + 2; j < content.length && content[j].includes("|"); j++) {
      const data = cells(content[j]);
      const list = addRank(data[rankIdx] || "", data[colorIdx]?.trim());
      data.forEach((v,k) => {
        if (k !== colorIdx && k !== rankIdx) v.split(/<br\s*\/?\s*>/ig).forEach(text => addItem(list, text));
      });
      rowCount++;
    }
    if (!rowCount) throw Error("表にランクの行がありません。");
    return board;
  }
  let active = null, headings = 0;
  for (const line of content) {
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) {
      active = addRank(heading[1], null);
      headings++;
    } else if (active && /^(?:[-+*]|\d+[.)])\s+/.test(line)) addItem(active, line.replace(/^(?:[-+*]|\d+[.)])\s+/, ""));
  }
  if (!headings) throw Error("「ランク」列のあるMarkdown表、または「## ランク名」と箇条書きが必要です。");
  return board;
}

// Whole pasted code blocks are commonly copied from chat. File parsing still ignores example fences.
export function parsePastedMarkdown(source) {
  if (typeof source !== "string" || new Blob([source]).size > 2_000_000) throw Error("2 MB以下のMarkdownを指定してください。");
  let lines = source.trim().replace(/\r\n?/g,"\n").split("\n");
  const opener = /^ {0,3}(`{3,}|~{3,})[ \t]*(?:md|markdown)?[ \t]*$/i.exec(lines[0]);
  if (opener && lines.length > 2) {
    const ends = line => { const s=line.trim(); return s.length >= opener[1].length && [...s].every(c => c === opener[1][0]); };
    if (lines.findIndex((line,i)=>i>0 && ends(line)) === lines.length-1) lines = lines.slice(1,-1);
  }
  const nonblank = lines.map(s=>s.trim()).filter(Boolean);
  if (!nonblank.length) throw Error("Markdownを入力してください。");
  const candidates = nonblank.every(s=> /^(?:[-+*]|\d+[.)])\s+\S/.test(s));
  if (candidates) return {mode:"append",board:parseMarkdown("## 候補\n"+lines.join("\n"))};
  return {mode:"replace",board:parseMarkdown(lines.join("\n"))};
}

const FACE = '"Chilu UI JP", "Noto Sans JP", "Hiragino Sans", "Yu Gothic", "Noto Sans CJK JP", "Noto Sans JP", system-ui, sans-serif';
const font = (size, weight) => `${weight} ${size}px ${FACE}`;
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ja", { granularity:"grapheme" }) : null;
function wrap(ctx, text, maxWidth) {
  const lines = [];
  for (const para of String(text).replace(/\r\n?/g,"\n").split("\n")) {
    if (ctx.measureText(para).width <= maxWidth) { lines.push(para); continue; }
    let line = "";
    const chunks = segmenter ? segmenter.segment(para) : para;
    for (const ch of chunks) {
      const g = typeof ch === "string" ? ch : ch.segment;
      if (line && ctx.measureText(line + g).width > maxWidth) { lines.push(line); line = g; }
      else line += g;
    }
    lines.push(line);
  }
  return lines;
}
function ink(hex) {
  const [r,g,b] = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255).map(x => x <= 0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4);
  return r*0.2126 + g*0.7152 + b*0.0722 > 0.179 ? "#000000" : "#ffffff";
}

export async function renderPNG(board) {
  if (typeof document === "undefined") throw Error("ブラウザで画像を書き出してください。");
  if (document.fonts?.ready) await document.fonts.ready;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("画像を作成できませんでした。");
  const W=1000, pad=32, labelW=112, laneX=pad+labelW, laneW=W-2*pad-labelW;
  const titleFont = font(32,700), itemFont=font(18,500), rankFont=font(22,700);
  ctx.font = titleFont;
  const title = wrap(ctx, board.title || UNTITLED, W-2*pad);
  let y = pad + title.length * 42 + 24;
  const rows=[];
  const parts=[...board.ranks];
  if (board.unranked.length) parts.push({name:"未分類", color:"#3B3C3D", items:board.unranked});
  for (let index=0;index<parts.length;index++) {
    const r=parts[index];
    ctx.font=rankFont;
    const label=wrap(ctx,r.name,labelW-16);
    ctx.font=itemFont;
    const chips=[];
    let left=16, top=12, lineHeight=0;
    for (const item of r.items) {
      const lines=wrap(ctx,item.name,Math.min(340,laneW-56));
      const width=Math.min(laneW-32, Math.ceil(Math.max(...lines.map(l=>ctx.measureText(l).width)))+24);
      const height=lines.length*25+14;
      if (left>16 && left+width>laneW-16) { top+=lineHeight+8; left=16; lineHeight=0; }
      chips.push({x:laneX+left,y:top,lines,width,height});
      left+=width+8; lineHeight=Math.max(lineHeight,height);
    }
    const height=Math.max(72,label.length*29+20,top+lineHeight+12);
    rows.push({y,height,label,color:validColor(r.color)||FALLBACK_COLORS[index%FALLBACK_COLORS.length],chips});
    y+=height+1;
    if (y>15000) throw Error("この表は画像に収まりません。項目を減らすか、Markdownで書き出してください。");
  }
  const H=Math.max(y+pad,140);
  const scale=Math.min(2,15000/H,Math.sqrt(15_000_000/(W*H)));
  canvas.width=Math.ceil(W*scale); canvas.height=Math.ceil(H*scale);
  ctx.scale(scale,scale);
  ctx.textBaseline="middle";
  ctx.fillStyle="#1F2021"; ctx.fillRect(0,0,W,H);
  ctx.font=titleFont; ctx.fillStyle="#FFFFFF";
  title.forEach((l,k)=>ctx.fillText(l,pad,pad+20+42*k));
  for (const row of rows) {
    ctx.fillStyle="#272829";ctx.fillRect(laneX,row.y,laneW,row.height);
    ctx.fillStyle=row.color;ctx.fillRect(pad,row.y,labelW,row.height);
    ctx.fillStyle=ink(row.color);ctx.font=rankFont;ctx.textAlign="center";
    const firstY=row.y+(row.height-(row.label.length-1)*29)/2;
    row.label.forEach((l,k)=>ctx.fillText(l,pad+labelW/2,firstY+k*29));
    ctx.textAlign="left";ctx.font=itemFont;
    for (const c of row.chips) {
      const cy=row.y+c.y;
      ctx.fillStyle="#343638";ctx.fillRect(c.x,cy,c.width,c.height);
      ctx.strokeStyle="#505254";ctx.lineWidth=1;ctx.strokeRect(c.x+0.5,cy+0.5,c.width-1,c.height-1);
      ctx.fillStyle="#FFFFFF";
      c.lines.forEach((l,k)=>ctx.fillText(l,c.x+12,cy+20+k*25));
    }
  }
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob ? resolve(blob) : reject(Error("PNGを作成できませんでした。")),"image/png"));
}
