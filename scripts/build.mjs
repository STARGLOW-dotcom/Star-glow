import { rm, mkdir, copyFile, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const files=['index.html','style.css','app-config.js','app.js'];
for(const file of ['app.js','app-config.js'])execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
const html=await readFile('index.html','utf8');
if(!html.includes('Beta v0.3')||!html.includes('integrity="sha384-'))throw Error('Expected version or SDK integrity missing');
await rm('dist',{force:true,recursive:true});await mkdir('dist');
for(const file of files)await copyFile(file,'dist/'+file);
console.log('Static production build complete: dist/ (4 assets)');
