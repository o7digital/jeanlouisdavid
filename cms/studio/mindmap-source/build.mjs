import {build} from 'esbuild';
import {copyFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const here=dirname(fileURLToPath(import.meta.url));
await build({entryPoints:[join(here,'browser.tsx')],bundle:true,format:'esm',platform:'browser',target:['es2022'],jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'},legalComments:'eof',outfile:join(here,'../public/mindmap.js')});
await copyFile(join(here,'mindmap.css'),join(here,'../public/mindmap.css'));
