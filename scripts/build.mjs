import { mkdir,cp } from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {build} from "esbuild";
await mkdir("dist/assets",{recursive:true});
await cp("public","dist",{recursive:true});
await build({entryPoints:["src/app.jsx"],bundle:true,minify:true,format:"esm",jsx:"automatic",target:"es2022",outfile:"dist/assets/app.js",legalComments:"eof"});
execFileSync("node_modules/.bin/tailwindcss",["-i","src/style.css","-o","dist/assets/app.css","--minify"],{stdio:"inherit"});
