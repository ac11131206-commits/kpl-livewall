// Regenerate embedded catalog in public/index.html from players.json: node tools/embed-players.js
const fs=require('fs'),path=require('path');
const players=fs.readFileSync(path.join(__dirname,'..','players.json'),'utf8').trim();
JSON.parse(players);
const fp=path.join(__dirname,'..','public','index.html');
let html=fs.readFileSync(fp,'utf8');
html=html.replace(/const EMBEDDED=\/\*__PLAYERS__\*\/\[.*?\];/s,'const EMBEDDED=/*__PLAYERS__*/'+players+';');
fs.writeFileSync(fp,html);console.log('embedded',JSON.parse(players).length,'players');
