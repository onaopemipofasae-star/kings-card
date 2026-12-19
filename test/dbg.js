const KC = require('../www/js/engine.js'); require('../www/js/bots.js');
const E=KC.Engine,B=KC.Bots;
const ruleSets=[{}, { stackPicks: false, finishOnAction: false, callLast: true },{ marketOut: 'count', handSize: 7 },{ holdOn: false, pickTwo: false, pickThree: false, suspension: false, generalMarket: false, handSize: 3 },{ handSize: 7, callLast: true, marketOut: 'count', finishOnAction: false }];
let seed=1;
outer: for (const [ri,rules] of ruleSets.entries()) for (let n=2;n<=6;n++) for(let g=0;g<400;g++){
  const rng=E.makeRng(seed*31+7); const levels=[]; for(let i=0;i<n;i++)levels.push(['easy','normal','hard'][(i+g)%3]);
  const st=E.createGame(levels.map((l,i)=>({name:'B'+i,level:l})),rules,seed++); const mem=new B.Memory(n);
  E.startRound(st); let steps=0; const log=[];
  while(st.phase!=='over'){ const s=st.turn; const v=E.viewFor(st,s); const a=B.choose(v,levels[s],mem,rng);
    if (a.type==='play'&&rules.callLast&&v.hand.length===2) E.apply(st,s,{type:'last'});
    const r=E.apply(st,s,a); log.push(s+':'+JSON.stringify(a)+' top='+st.top.id+' hands='+st.players.map(p=>p.hand.length)+' mk='+st.market.length+' pile='+st.pile.length+' stall='+st.stall);
    if(++steps>3000){console.log('ruleset',ri,'n',n,'g',g); console.log(log.slice(-14).join('\n')); console.log(st.players.map(p=>p.hand.map(c=>c.id).join(' '))); break outer;} }
}
