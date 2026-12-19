const KC = require('../www/js/engine.js'); require('../www/js/bots.js');
const E=KC.Engine,B=KC.Bots;
for (const lvl of ['easy','normal','hard']) for (let n=2;n<=6;n+=2){ let cnt=0,turns=0,G=600,resh=0;
  for(let g=0;g<G;g++){ const rng=E.makeRng(g*13+n); const st=E.createGame(Array.from({length:n},(_,i)=>({name:'B'+i,level:lvl})),{},g+1000*n); const mem=new B.Memory(n); E.startRound(st);
    while(st.phase!=='over'){ const s=st.turn; const before={top:st.top,called:st.called}; const r=E.apply(st,s,B.choose(E.viewFor(st,s),lvl,mem,rng)); mem.observe(r.events,before); turns++; }
    if(st.winReason==='count')cnt++; resh+=st.reshuffles; }
  console.log(lvl,'players',n,'count-ended',(100*cnt/G).toFixed(1)+'%','avg turns',(turns/G).toFixed(0),'avg reshuffles',(resh/G).toFixed(2)); }
