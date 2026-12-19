const KC = require('../www/js/engine.js'); require('../www/js/bots.js');
const E=KC.Engine,B=KC.Bots;
for (const lvl of ['easy','hard']) for (let n=2;n<=6;n++){ let cnt=0,G=400,resh=0; const T=[];
  for(let g=0;g<G;g++){ const rng=E.makeRng(g*13+n); const st=E.createGame(Array.from({length:n},(_,i)=>({name:'B'+i,level:lvl})),{},g+1000*n); const mem=new B.Memory(n); E.startRound(st); let t=0;
    while(st.phase!=='over' && t<20000){ const s=st.turn; const before={top:st.top,called:st.called}; const r=E.apply(st,s,B.choose(E.viewFor(st,s),lvl,mem,rng)); mem.observe(r.events,before); t++; }
    if(st.winReason==='count'||st.phase!=='over')cnt++; resh+=st.reshuffles; T.push(t); }
  T.sort((a,b)=>a-b);
  console.log(lvl,'players',n,'not-checkup',(100*cnt/G).toFixed(1)+'%','median turns',T[G/2],'p90',T[Math.floor(G*.9)],'max',T[G-1],'avg reshuffles',(resh/G).toFixed(1)); }
