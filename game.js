(() => {
  const W = 960;
  const H = 540;
  const GRAVITY = 1520;
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const stage = document.getElementById('stage');

  const ui = {
    home: document.getElementById('homeScreen'),
    pause: document.getElementById('pauseScreen'),
    pauseTitle: document.getElementById('pauseTitle'),
    pauseText: document.getElementById('pauseText'),
    p1Hp: document.getElementById('p1Hp'),
    p2Hp: document.getElementById('p2Hp'),
    p1Score: document.getElementById('p1Score'),
    p2Score: document.getElementById('p2Score'),
    p1Tag: document.getElementById('p1Tag'),
    p2Tag: document.getElementById('p2Tag'),
    p1Name: document.getElementById('p1Name'),
    p2Name: document.getElementById('p2Name'),
    networkStatus: document.getElementById('networkStatus'),
    roomPanel: document.getElementById('roomPanel'),
    roomCode: document.getElementById('roomCodeLabel'),
    roomInput: document.getElementById('roomCodeInput'),
  };

  const MAPS = {
    skyline: {
      top: '#091530', bottom: '#1d315e', accent: '#38bdf8',
      spawns: [[140,390],[820,390]],
      platforms: [[0,492,960,48],[70,378,190,16],[700,378,190,16],[350,332,260,16],[160,236,170,16],[630,236,170,16],[400,158,160,16]],
      pads: [[448,484,64,-780],[105,484,54,-680],[801,484,54,-680]],
    },
    foundry: {
      top: '#1a111f', bottom: '#361f2f', accent: '#fb923c',
      spawns: [[120,340],[840,340]],
      platforms: [[0,496,960,44],[40,392,210,16],[710,392,210,16],[300,398,120,16],[540,398,120,16],[220,280,520,16],[60,190,140,16],[760,190,140,16],[410,170,140,16],[462,296,36,102]],
      pads: [[24,488,52,-760],[884,488,52,-760],[452,272,56,-640]],
    },
    outpost: {
      top: '#081b21', bottom: '#12363f', accent: '#2dd4bf',
      spawns: [[180,240],[780,240]],
      platforms: [[0,492,960,48],[90,310,200,16],[670,310,200,16],[380,404,200,16],[330,220,300,16],[170,138,120,16],[670,138,120,16]],
      pads: [[210,484,60,-760],[690,484,60,-760],[450,396,60,-720]],
    },
  };

  const WEAPONS = {
    blaster: { name:'Blaster', cooldown:.28, speed:690, damage:18, color:'#fde047', size:5, count:1, spread:0, pierce:false },
    rapid: { name:'Rapid', cooldown:.10, speed:760, damage:10, color:'#38bdf8', size:4, count:1, spread:.025, pierce:false },
    shotgun: { name:'Shotgun', cooldown:.62, speed:610, damage:11, color:'#fb923c', size:5, count:5, spread:.13, pierce:false },
    rail: { name:'Railgun', cooldown:.75, speed:1200, damage:42, color:'#f472b6', size:7, count:1, spread:0, pierce:true },
  };

  const state = {
    mode:'bot',
    difficulty:'medium',
    map:'skyline',
    phase:'menu',
    online:false,
    muted:false,
    winScore:5,
    scores:[0,0],
    countdown:0,
    roundTimer:0,
    pickupTimer:4,
    shake:0,
    hitstop:0,
    pauseLocally:false,
    players:[],
    bullets:[],
    particles:[],
    pickups:[],
    floats:[],
    stars:Array.from({length:55},()=>({x:Math.random()*W,y:Math.random()*H*.72,r:Math.random()*1.5+.3,a:Math.random()*.55+.15})),
  };

  const keys = new Set();
  let audioContext = null;
  let raf = 0;
  let lastTime = performance.now();
  let peerSocket = null;
  let peerConnection = null;
  let dataChannel = null;
  let remoteInput = {left:false,right:false,jump:false,shoot:false,dash:false};
  let isHost = false;
  let roomCode = '';

  function ensureAudio() {
    if (state.muted) return null;
    if (!audioContext) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioContext = new AC();
    }
    if (audioContext?.state === 'suspended') audioContext.resume().catch(()=>{});
    return audioContext;
  }

  function tone(f1,f2,duration,type='triangle',volume=.055) {
    const ac = ensureAudio();
    if (!ac) return;
    const o = ac.createOscillator();
    const g = ac.createGain();
    const now = ac.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(f1,now);
    o.frequency.exponentialRampToValueAtTime(Math.max(35,f2),now+duration);
    g.gain.setValueAtTime(volume,now);
    g.gain.exponentialRampToValueAtTime(.001,now+duration);
    o.connect(g); g.connect(ac.destination);
    o.start(now); o.stop(now+duration);
  }

  function makePlayer(id,x,y,color,facing) {
    return {
      id,x,y,w:30,h:40,vx:0,vy:0,facing,hp:100,maxHp:100,
      color, onGround:false,coyote:0,jumps:2,jumpHeld:false,
      shootCd:0,weapon:'blaster',weaponTimer:0,dashCd:0,dashTime:0,
      damageTime:0,speedTime:0,multiTime:0,hitFlash:0,muzzle:0,alive:true,
      botTimer:0,botTarget:x,trail:[],invuln:0,respawnTimer:0,
    };
  }

  function syncHud() {
    const p1 = state.players[0];
    const p2 = state.players[1];
    if (p1) {
      ui.p1Hp.style.width = `${Math.max(0,p1.hp)}%`;
      ui.p1Tag.textContent = p1.weapon === 'blaster' ? 'Blaster' : WEAPONS[p1.weapon].name;
    }
    if (p2) {
      ui.p2Hp.style.width = `${Math.max(0,p2.hp)}%`;
      ui.p2Tag.textContent = p2.weapon === 'blaster' ? 'Blaster' : WEAPONS[p2.weapon].name;
    }
    ui.p1Score.textContent = state.scores[0];
    ui.p2Score.textContent = state.scores[1];
    document.querySelector('.score small').textContent = `FIRST TO ${state.winScore}`;
  }

  function resetRound(countdown=true) {
    const map = MAPS[state.map];
    state.players = [
      makePlayer(0,map.spawns[0][0],map.spawns[0][1],'#22d3ee',1),
      makePlayer(1,map.spawns[1][0],map.spawns[1][1],'#fb7185',-1),
    ];
    state.bullets=[]; state.pickups=[]; state.particles=[]; state.floats=[];
    state.pickupTimer=4.5;
    state.phase=countdown?'countdown':'play';
    state.countdown=1.35;
    syncHud();
  }

  function startMatch() {
    ensureAudio();
    state.scores=[0,0];
    state.winScore=Number(document.getElementById('winSelect').value);
    ui.home.classList.add('hidden');
    ui.pause.classList.add('hidden');
    resetRound(true);
  }

  function showHome() {
    if (peerConnection) peerConnection.close();
    if (peerSocket) peerSocket.close();
    peerConnection=null; dataChannel=null; peerSocket=null;
    isHost=false; roomCode=''; state.online=false;
    state.phase='menu';
    ui.home.classList.remove('hidden');
    ui.pause.classList.add('hidden');
    ui.networkStatus.textContent='Local Arena';
  }

  function setMode(mode) {
    state.mode=mode;
    state.online=false;
    document.querySelectorAll('.mode-card').forEach(el=>el.classList.toggle('selected',el.dataset.mode===mode));
    document.getElementById('botSettings').style.display=mode==='bot'? 'flex':'none';
    ui.roomPanel.classList.toggle('active',mode==='online');
    ui.p1Name.textContent='P1 · CYAN';
    ui.p2Name.textContent=mode==='bot'?'BOT · CORAL':mode==='online'?'REMOTE · CORAL':'P2 · CORAL';
    syncHud();
  }

  function spawnParticles(x,y,color,count=10,speed=180,life=.35) {
    for(let i=0;i<count;i++) {
      const a=Math.random()*Math.PI*2, sp=speed*(.25+Math.random()*.75);
      state.particles.push({x,y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-45,color,size:2+Math.random()*3,life,maxLife:life});
    }
  }

  function floatText(x,y,text,color) {
    state.floats.push({x,y,text,color,life:.75,maxLife:.75});
  }

  function spawnPickup() {
    const types=['rapid','shotgun','rail','damage','speed','multishot','medkit'];
    const type=types[Math.floor(Math.random()*types.length)];
    state.pickups.push({type,x:110+Math.random()*740,y:-20,vy:0,r:14,life:18,bob:Math.random()*6});
  }

  function fireWeapon(p) {
    if(!p.alive||p.shootCd>0||state.phase!=='play') return;
    const w=WEAPONS[p.weapon];
    p.shootCd=w.cooldown;
    p.muzzle=.07;
    const mx=p.x+p.w/2+p.facing*22;
    const my=p.y+17;
    const projectileCount=p.multiTime>0 ? Math.min(3,w.count+1) : w.count;
    for(let i=0;i<projectileCount;i++) {
      const offset=projectileCount>1?(i-(projectileCount-1)/2)*.12:0;
      const angle=(Math.random()-.5)*w.spread+offset;
      state.bullets.push({
        owner:p.id,x:mx,y:my,
        vx:Math.cos(angle)*p.facing*w.speed,
        vy:Math.sin(angle)*w.speed,
        damage:w.damage*(p.damageTime>0?1.5:1),
        color:w.color,size:w.size,pierce:w.pierce,hit:[],life:w.pierce?1.2:1.55,
      });
    }
    p.vx-=p.facing*(p.weapon==='rail'?115:26);
    tone(p.weapon==='rail'?900:520,p.weapon==='rail'?110:180,.09,p.weapon==='rail'?'sawtooth':'triangle',.06);
  }

  function botInput(p,dt) {
    const target=state.players[0];
    const config={
      easy:{reaction:.42,accuracy:.46,aggression:.55},
      medium:{reaction:.24,accuracy:.72,aggression:.72},
      hard:{reaction:.11,accuracy:.9,aggression:.92},
    }[state.difficulty];
    if(!target||!target.alive) return {left:false,right:false,jump:false,shoot:false,dash:false};
    p.botTimer-=dt;
    if(p.botTimer<=0) {
      p.botTimer=config.reaction;
      const dist=target.x-p.x;
      p.botTarget=Math.max(70,Math.min(W-70,target.x+(dist>0?-175:175)+(Math.random()-.5)*160));
    }
    const dx=target.x-p.x, dy=target.y-p.y;
    const left=p.x>p.botTarget+30, right=p.x<p.botTarget-30;
    let wantJump=false;
    if(dy<-95&&Math.random()<config.aggression*.025) wantJump=true;
    if(p.onGround&&Math.random()<.004*config.aggression) wantJump=true;
    for(const b of state.bullets) {
      if(b.owner!==p.id&&Math.abs(b.y-(p.y+p.h/2))<45&&Math.abs(b.x-(p.x+p.w/2))<150) wantJump=true;
    }
    let shoot=Math.abs(dx)<720&&Math.abs(dy)<70&&((dx>0&&p.facing>0)||(dx<0&&p.facing<0));
    if(Math.random()>config.accuracy) shoot=false;
    return {left,right,jump:wantJump,shoot,dash:false};
  }

  function getInput(p,dt) {
    if(p.id===0) return {
      left:keys.has('KeyA'),right:keys.has('KeyD'),jump:keys.has('KeyW'),
      shoot:keys.has('KeyF')||keys.has('KeyG'),dash:keys.has('ShiftLeft')||keys.has('ShiftRight'),
    };
    if(state.mode==='local') return {
      left:keys.has('ArrowLeft'),right:keys.has('ArrowRight'),jump:keys.has('ArrowUp'),
      shoot:keys.has('Slash')||keys.has('Enter'),dash:keys.has('ShiftRight'),
    };
    if(state.online) return p.id===1?remoteInput:{left:false,right:false,jump:false,shoot:false,dash:false};
    return botInput(p,dt);
  }

  function damagePlayer(target,amount,dir,owner) {
    if(!target.alive||target.invuln>0||state.phase!=='play') return;
    target.hp-=amount;
    target.hitFlash=.12;
    target.vx+=dir*(amount>25?240:150);
    target.vy-=80;
    state.shake=Math.max(state.shake,amount>25?12:6);
    state.hitstop=amount>35?.055:.018;
    spawnParticles(target.x+target.w/2,target.y+target.h/2,target.color,10,190,.3);
    floatText(target.x+target.w/2,target.y-8,`-${Math.round(amount)}`,'#fde047');
    tone(170,65,.07,'sawtooth',.055);
    if(target.hp<=0) {
      target.hp=0; target.alive=false;
      state.shake=14;
      spawnParticles(target.x+15,target.y+20,target.color,28,320,.65);
      tone(260,55,.28,'sawtooth',.08);
      if(owner>=0) state.scores[owner]+=1;
      if(state.scores[owner]>=state.winScore) {
        state.phase='matchEnd';
        setTimeout(()=>showWinner(owner),480);
      } else {
        state.phase='roundEnd';
        state.roundTimer=1.25;
      }
      syncHud();
    }
  }

  function showWinner(owner) {
    const name=owner===0?'Player 1 (Cyan)':state.mode==='bot'?'Bot (Coral)':state.mode==='online'?'Remote Player (Coral)':'Player 2 (Coral)';
    ui.pauseTitle.textContent=`${name} Wins!`;
    ui.pauseText.textContent=`Final score ${state.scores[0]} – ${state.scores[1]}`;
    document.getElementById('resumeMatch').textContent='Play Again';
    ui.pause.classList.remove('hidden');
  }

  function update(dt) {
    if(state.phase==='menu'||state.phase==='paused'||state.phase==='matchEnd') return;
    if(state.hitstop>0) { state.hitstop-=dt; return; }
    state.shake=Math.max(0,state.shake-dt*38);

    if(state.phase==='countdown') {
      state.countdown-=dt;
      if(state.countdown<=0) state.phase='play';
    } else if(state.phase==='roundEnd') {
      state.roundTimer-=dt;
      if(state.roundTimer<=0) resetRound(true);
    }

    const map=MAPS[state.map];
    if(state.phase==='play') {
      state.pickupTimer-=dt;
      if(state.pickupTimer<=0&&state.pickups.length<3) {
        spawnPickup(); state.pickupTimer=6+Math.random()*4;
      }
    }

    for(const p of state.players) {
      if(!p.alive) {
        continue;
      }
      p.invuln=Math.max(0,p.invuln-dt);
      p.shootCd=Math.max(0,p.shootCd-dt);
      p.dashCd=Math.max(0,p.dashCd-dt);
      p.hitFlash=Math.max(0,p.hitFlash-dt);
      p.muzzle=Math.max(0,p.muzzle-dt);
      p.damageTime=Math.max(0,p.damageTime-dt);
      p.speedTime=Math.max(0,p.speedTime-dt);
      p.multiTime=Math.max(0,p.multiTime-dt);
      if(p.weapon!=='blaster') {
        p.weaponTimer-=dt;
        if(p.weaponTimer<=0) p.weapon='blaster';
      }

      const input=state.phase==='play'?getInput(p,dt):{left:false,right:false,jump:false,shoot:false,dash:false};
      const speed=p.speedTime>0?390:305;
      const accel=p.onGround?2600:1750;

      if(input.left) {p.vx-=accel*dt;p.facing=-1;}
      else if(input.right) {p.vx+=accel*dt;p.facing=1;}
      else {
        p.vx*=Math.pow(p.onGround?.78:.94,dt*60);
        if(Math.abs(p.vx)<5)p.vx=0;
      }

      if(input.dash&&!p.jumpHeld&&p.dashCd<=0&&p.dashTime<=0) {
        p.dashTime=.12;p.dashCd=.72;p.vx=p.facing*(p.speedTime>0?620:540);p.vy*=.25;
        spawnParticles(p.x+p.w/2,p.y+p.h/2,p.color,8,130,.22);
      }
      p.dashTime=Math.max(0,p.dashTime-dt);

      if(p.onGround) {p.coyote=.1;p.jumps=2;}
      else p.coyote=Math.max(0,p.coyote-dt);

      if(input.jump&&!p.jumpHeld) {
        if(p.coyote>0) {
          p.vy=-565;p.onGround=false;p.coyote=0;p.jumps=1;
          tone(240,430,.10,'sine',.055);
        } else if(p.jumps>0) {
          p.vy=-530;p.jumps--;
          spawnParticles(p.x+15,p.y+p.h,p.color,7,120,.24);
          tone(340,610,.11,'sine',.055);
        }
      }
      p.jumpHeld=input.jump;

      if(input.shoot) fireWeapon(p);
      if(!input.jump&&p.vy<-250) p.vy+=950*dt*.4;

      const prevY=p.y;
      p.vy=Math.min(900,p.vy+GRAVITY*dt);
      p.x+=p.vx*dt;p.y+=p.vy*dt;

      p.vx=Math.max(-speed,Math.min(speed,p.vx));
      if(p.x<12){p.x=12;p.vx=0;}
      if(p.x+p.w>W-12){p.x=W-12-p.w;p.vx=0;}
      if(p.y<12){p.y=12;p.vy=Math.max(0,p.vy);}

      p.onGround=false;
      for(const [x,y,w,h] of map.platforms) {
        const solid=(x===0&&w===W)||(h>40);
        if(p.x+p.w>x&&p.x<x+w&&p.y+p.h>y&&p.y<y+h) {
          if(!solid) {
            if(p.vy>=0&&prevY+p.h<=y+8&&p.y+p.h>=y) {
              p.y=y-p.h;p.vy=0;p.onGround=true;
            }
          } else if(prevY+p.h<=y+10) {
            p.y=y-p.h;p.vy=0;p.onGround=true;
          } else if(prevY>=y+h-10) {
            p.y=y+h;p.vy=0;
          } else if(p.x+p.w/2<x+w/2) {p.x=x-p.w;p.vx=0;}
          else {p.x=x+w;p.vx=0;}
        }
      }

      for(const [x,y,width,boost] of map.pads) {
        if(p.x+p.w>x&&p.x<x+width&&p.vy>=0&&p.y+p.h>=y&&p.y+p.h<=y+18) {
          p.vy=boost;p.onGround=false;p.jumps=1;
          spawnParticles(x+width/2,y,'#34d399',10,180,.28);
          tone(220,760,.2,'sine',.07);
        }
      }

      p.trail.unshift({x:p.x+p.w/2,y:p.y+p.h/2,life:.18});
      p.trail=p.trail.slice(0,5);
      for(const t of p.trail)t.life-=dt;
    }

    for(let i=state.bullets.length-1;i>=0;i--) {
      const b=state.bullets[i];
      b.x+=b.vx*dt;b.y+=b.vy*dt;b.life-=dt;
      let remove=b.life<=0||b.x<0||b.x>W||b.y<0||b.y>H;
      if(!remove) {
        for(const [x,y,w,h] of map.platforms) {
          if(h>40&&b.x>x&&b.x<x+w&&b.y>y&&b.y<y+h) {
            spawnParticles(b.x,b.y,b.color,5,110,.18);remove=true;break;
          }
        }
      }
      if(!remove) {
        for(const p of state.players) {
          if(!p.alive||p.id===b.owner||b.hit.includes(p.id))continue;
          if(b.x+b.size>p.x&&b.x-b.size<p.x+p.w&&b.y+b.size>p.y&&b.y-b.size<p.y+p.h) {
            damagePlayer(p,b.damage,b.vx>=0?1:-1,b.owner);
            b.hit.push(p.id);
            if(!b.pierce) {remove=true;break;}
          }
        }
      }
      if(remove)state.bullets.splice(i,1);
    }

    for(let i=state.pickups.length-1;i>=0;i--) {
      const pk=state.pickups[i];
      pk.life-=dt;pk.bob+=dt*4;
      pk.vy=Math.min(300,pk.vy+820*dt);pk.y+=pk.vy*dt;
      for(const [x,y,w] of map.platforms) {
        if(pk.x>x&&pk.x<x+w&&pk.y+pk.r>=y&&pk.vy>=0&&pk.y-pk.r<y) {
          pk.y=y-pk.r;pk.vy=0;
        }
      }
      let grabbed=false;
      for(const p of state.players) {
        if(!p.alive)continue;
        if(Math.hypot(p.x+p.w/2-pk.x,p.y+p.h/2-pk.y)<34) {
          grabbed=true;
          if(pk.type==='medkit') {
            p.hp=Math.min(100,p.hp+35);floatText(p.x+15,p.y-8,'+35 HP','#34d399');
          } else if(pk.type==='damage') {
            p.damageTime=10;floatText(p.x+15,p.y-8,'1.5X DAMAGE','#fde047');
          } else if(pk.type==='speed') {
            p.speedTime=10;floatText(p.x+15,p.y-8,'TURBO','#38bdf8');
          } else if(pk.type==='multishot') {
            p.multiTime=10;floatText(p.x+15,p.y-8,'MULTI-SHOT','#fb7185');
          } else {
            p.weapon=pk.type;p.weaponTimer=10;
            floatText(p.x+15,p.y-8,WEAPONS[pk.type].name.toUpperCase(),WEAPONS[pk.type].color);
          }
          spawnParticles(pk.x,pk.y,'#ffffff',14,170,.32);tone(440,880,.12,'sine',.06);
          break;
        }
      }
      if(grabbed||pk.life<=0)state.pickups.splice(i,1);
    }

    for(let i=state.particles.length-1;i>=0;i--) {
      const p=state.particles[i];p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=420*dt;p.life-=dt;
      if(p.life<=0)state.particles.splice(i,1);
    }
    for(let i=state.floats.length-1;i>=0;i--) {
      const f=state.floats[i];f.y-=32*dt;f.life-=dt;
      if(f.life<=0)state.floats.splice(i,1);
    }
    syncHud();
  }

  function roundedRect(x,y,w,h,r) {
    ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();
  }

  function drawPlayer(p) {
    if(!p.alive)return;
    ctx.save();
    for(const t of p.trail) {
      ctx.globalAlpha=Math.max(0,t.life/.18)*.22;
      ctx.fillStyle=p.color;ctx.beginPath();ctx.arc(t.x,t.y,9,0,Math.PI*2);ctx.fill();
    }
    ctx.globalAlpha=1;
    ctx.fillStyle=p.hitFlash>0?'#ffffff':p.color;
    ctx.beginPath();ctx.roundRect(p.x,p.y,p.w,p.h,8);ctx.fill();
    ctx.fillStyle='#091020';
    const vx=p.facing>0?p.x+12:p.x+4;
    ctx.beginPath();ctx.roundRect(vx,p.y+9,14,9,4);ctx.fill();
    ctx.fillStyle='#e0f2fe';ctx.fillRect(p.facing>0?vx+7:vx+2,p.y+12,5,3);
    ctx.fillStyle=p.damageTime>0?'#fde047':'#64748b';ctx.fillRect(p.x+5,p.y+25,p.w-10,5);
    const gx=p.facing>0?p.x+p.w-2:p.x-16;
    ctx.fillStyle='#e2e8f0';ctx.beginPath();ctx.roundRect(gx,p.y+18,18,7,3);ctx.fill();
    ctx.fillStyle=WEAPONS[p.weapon].color;ctx.fillRect(p.facing>0?gx+12:gx+1,p.y+19.5,5,4);
    if(p.muzzle>0){ctx.fillStyle='#fff7b2';ctx.beginPath();ctx.arc(p.facing>0?gx+21:gx-3,p.y+21.5,7,0,Math.PI*2);ctx.fill();}
    ctx.restore();
  }

  function render() {
    const map=MAPS[state.map];
    ctx.save();
    if(state.shake>.2)ctx.translate((Math.random()-.5)*state.shake,(Math.random()-.5)*state.shake);
    const grad=ctx.createLinearGradient(0,0,0,H);
    grad.addColorStop(0,map.top);grad.addColorStop(1,map.bottom);
    ctx.fillStyle=grad;ctx.fillRect(0,0,W,H);
    ctx.fillStyle='rgba(226,232,240,.5)';
    for(const s of state.stars){ctx.globalAlpha=s.a;ctx.beginPath();ctx.arc(s.x,s.y,s.r,0,Math.PI*2);ctx.fill();}
    ctx.globalAlpha=1;
    ctx.fillStyle='rgba(7,12,28,.38)';
    for(let i=0;i<12;i++){const bw=58+(i%3)*26,bh=90+(i*37)%140;ctx.fillRect(i*84-10,H-48-bh,bw,bh);}
    ctx.strokeStyle='rgba(255,255,255,.025)';
    for(let x=0;x<W;x+=48){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
    for(let y=0;y<H;y+=48){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
    for(const [x,y,w,h] of map.platforms){
      ctx.fillStyle=h>40?'#1c2541':'#243356';
      ctx.beginPath();ctx.roundRect(x,y,w,h,h>40?0:7);ctx.fill();
      ctx.fillStyle=h>40?'#3b4f82':map.accent;ctx.fillRect(x,y,w,3);
    }
    for(const [x,y,w,boost] of map.pads){
      ctx.fillStyle='#10b981';ctx.beginPath();ctx.roundRect(x,y,w,8,4);ctx.fill();
      ctx.fillStyle='#a7f3d0';ctx.fillRect(x+8,y+1,w-16,2);
    }
    for(const pk of state.pickups){
      const py=pk.y+Math.sin(pk.bob)*4;
      let color='#34d399',icon='+';
      if(pk.type==='damage'){color='#fde047';icon='D';}
      else if(pk.type==='speed'){color='#38bdf8';icon='S';}
      else if(pk.type==='multishot'){color='#fb7185';icon='M';}
      else if(pk.type!=='medkit'){color=WEAPONS[pk.type].color;icon=pk.type[0].toUpperCase();}
      ctx.save();ctx.shadowColor=color;ctx.shadowBlur=16;
      ctx.fillStyle='#0f172a';ctx.strokeStyle=color;ctx.lineWidth=2.5;
      ctx.beginPath();ctx.roundRect(pk.x-14,py-14,28,28,8);ctx.fill();ctx.stroke();
      ctx.shadowBlur=0;ctx.fillStyle=color;ctx.font='900 12px Inter, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(icon,pk.x,py+.5);ctx.restore();
    }
    for(const p of state.players)drawPlayer(p);
    for(const b of state.bullets){
      ctx.save();ctx.shadowColor=b.color;ctx.shadowBlur=12;ctx.fillStyle=b.color;
      ctx.beginPath();
      if(b.pierce)ctx.roundRect(b.x-14,b.y-3,28,6,3);else ctx.arc(b.x,b.y,b.size,0,Math.PI*2);
      ctx.fill();ctx.restore();
    }
    for(const p of state.particles){ctx.globalAlpha=Math.max(0,p.life/p.maxLife);ctx.fillStyle=p.color;ctx.fillRect(p.x-p.size/2,p.y-p.size/2,p.size,p.size);}
    ctx.globalAlpha=1;
    ctx.textAlign='center';ctx.font='900 14px Inter, sans-serif';
    for(const f of state.floats){ctx.globalAlpha=Math.max(0,f.life/f.maxLife);ctx.fillStyle=f.color;ctx.fillText(f.text,f.x,f.y);}
    ctx.globalAlpha=1;
    if(state.phase==='countdown'){
      ctx.fillStyle='rgba(8,12,26,.42)';ctx.fillRect(0,0,W,H);
      ctx.fillStyle='#fff';ctx.font='950 54px Inter, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText(state.countdown>.45?'READY':'FIGHT!',W/2,H/2);
    }
    ctx.restore();
  }

  function snapshot() {
    return {
      map:state.map,phase:state.phase,countdown:state.countdown,roundTimer:state.roundTimer,
      scores:state.scores,
      players:state.players.map(p=>({id:p.id,x:p.x,y:p.y,vx:p.vx,vy:p.vy,facing:p.facing,hp:p.hp,alive:p.alive,weapon:p.weapon,damageTime:p.damageTime,speedTime:p.speedTime,multiTime:p.multiTime,hitFlash:p.hitFlash,muzzle:p.muzzle})),
      bullets:state.bullets.map(b=>({
        owner:b.owner,x:b.x,y:b.y,vx:b.vx,vy:b.vy,
        size:b.size,color:b.color,pierce:b.pierce,
        damage:b.damage,life:b.life,
        hit:Array.isArray(b.hit)?b.hit.slice():[],
      })),
      pickups:state.pickups.map(p=>({type:p.type,x:p.x,y:p.y,r:p.r,bob:p.bob})),
      particles:state.particles,
    };
  }

  function applySnapshot(s) {
    state.map=s.map||state.map;
    if(!state.pauseLocally) state.phase=s.phase||state.phase;
    if(s.phase==='paused'&&!state.pauseLocally) {
      state.phase='paused';
      ui.pauseTitle.textContent='Paused';
      ui.pauseText.textContent='The arena is frozen.';
      document.getElementById('resumeMatch').textContent='Resume';
      ui.pause.classList.remove('hidden');
    } else if(s.phase!=='paused'&&!state.pauseLocally&&state.phase!=='matchEnd') {
      ui.pause.classList.add('hidden');
    }
    state.countdown=s.countdown??state.countdown;
    state.roundTimer=s.roundTimer??state.roundTimer;
    state.scores=s.scores||state.scores;
    if(s.players) {
      for(const r of s.players) {
        const p=state.players[r.id]||makePlayer(r.id,r.x,r.y,r.id?'#fb7185':'#22d3ee',r.facing);
        if(!state.players[r.id]) state.players[r.id]=p;
        Object.assign(p,r);
      }
    }
    state.bullets=(s.bullets||[]).map(b=>({...b,hit:Array.isArray(b.hit)?b.hit:[],owner:typeof b.owner==='number'?b.owner:-1}));
    state.pickups=s.pickups||[];
    state.particles=s.particles||[];
    syncHud();
  }

  function sendData(payload) {
    if(dataChannel?.readyState==='open')dataChannel.send(JSON.stringify(payload));
  }

  function setupPeerConnection() {
    peerConnection=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
    peerConnection.onicecandidate=e=>{
      if(e.candidate) sendSignal({type:'ice',candidate:e.candidate});
    };
    peerConnection.ondatachannel=e=>{
      dataChannel=e.channel;
      bindDataChannel();
    };
  }

  function bindDataChannel() {
    dataChannel.onopen=()=>{
      ui.networkStatus.textContent='Peer connected';
      ui.roomCode.textContent='CONNECTED';
    };
    dataChannel.onmessage=e=>{
      const msg=JSON.parse(e.data);
      if(msg.type==='input') remoteInput=msg.input;
      if(msg.type==='snapshot') applySnapshot(msg.snapshot);
      if(msg.type==='start') startMatch();
      if(msg.type==='pause') {
        state.pauseLocally=false;
        state.phase='paused';
        ui.pauseTitle.textContent='Paused';
        ui.pauseText.textContent='The arena is frozen.';
        document.getElementById('resumeMatch').textContent='Resume';
        ui.pause.classList.remove('hidden');
      }
      if(msg.type==='resume') {
        state.pauseLocally=false;
        state.phase='play';
        ui.pause.classList.add('hidden');
      }
    };
  }

  function signalSocket() {
    if(peerSocket?.readyState===WebSocket.OPEN)return peerSocket;
    const protocol=location.protocol==='https:'?'wss':'ws';
    peerSocket=new WebSocket(`${protocol}://${location.host}/ws`);
    peerSocket.onmessage=e=>{
      const msg=JSON.parse(e.data);
      if(msg.type==='room') {
        roomCode=msg.code;ui.roomCode.textContent=`ROOM ${roomCode}`;
      } else if(msg.type==='peer') {
        setupPeerConnection();
        if(isHost) createOffer();
      } else if(msg.type==='offer') {
        acceptOffer(msg.offer);
      } else if(msg.type==='answer') {
        peerConnection.setRemoteDescription(msg.answer).catch(console.error);
      } else if(msg.type==='ice') {
        peerConnection?.addIceCandidate(msg.candidate).catch(()=>{});
      } else if(msg.type==='error') {
        ui.roomCode.textContent=msg.message;
      }
    };
    peerSocket.onclose=()=>{peerSocket=null;};
    return peerSocket;
  }

  function sendSignal(payload) {
    if(peerSocket?.readyState===WebSocket.OPEN)peerSocket.send(JSON.stringify({...payload,code:roomCode}));
  }

  async function createOffer() {
    dataChannel=peerConnection.createDataChannel('skyduel');
    bindDataChannel();
    const offer=await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    sendSignal({type:'offer',offer});
  }

  async function acceptOffer(offer) {
    await peerConnection.setRemoteDescription(offer);
    const answer=await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    sendSignal({type:'answer',answer});
  }

  function createRoom() {
    state.online=true;isHost=true;
    const socket=signalSocket();
    const create=()=>socket.send(JSON.stringify({type:'create',game:'skyduel'}));
    if(socket.readyState===WebSocket.OPEN)create();
    else socket.addEventListener('open',create,{once:true});
  }

  function joinRoom() {
    state.online=true;isHost=false;
    roomCode=ui.roomInput.value.trim().toUpperCase();
    if(!roomCode)return;
    const socket=signalSocket();
    const join=()=>socket.send(JSON.stringify({type:'join',code:roomCode,game:'skyduel'}));
    if(socket.readyState===WebSocket.OPEN)join();
    else socket.addEventListener('open',join,{once:true});
  }

  function loop(now) {
    const dt=Math.min(.033,Math.max(.001,(now-lastTime)/1000||.016));
    lastTime=now;
    update(dt);
    render();
    if(!isHost&&dataChannel?.readyState==='open') {
      sendData({type:'input',input:{
        left:keys.has('KeyA')||keys.has('ArrowLeft'),
        right:keys.has('KeyD')||keys.has('ArrowRight'),
        jump:keys.has('KeyW')||keys.has('ArrowUp'),
        shoot:keys.has('KeyF')||keys.has('KeyG')||keys.has('Slash')||keys.has('Enter'),
        dash:keys.has('ShiftLeft')||keys.has('ShiftRight'),
      }});
    }
    if(isHost&&dataChannel?.readyState==='open'&&state.phase!=='menu')sendData({type:'snapshot',snapshot:snapshot()});
    raf=requestAnimationFrame(loop);
  }

  function resizeCanvas() {
    const dpr=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    render();
  }

  function togglePause() {
    if(state.phase==='play'||state.phase==='countdown'||state.phase==='roundEnd') {
      state.phase='paused';state.pauseLocally=true;ui.pause.classList.remove('hidden');
      ui.pauseTitle.textContent='Paused';ui.pauseText.textContent='The arena is frozen.';
      document.getElementById('resumeMatch').textContent='Resume';
      sendData({type:'pause'});
    } else if(state.phase==='paused') {
      state.phase='play';state.pauseLocally=false;ui.pause.classList.add('hidden');
      sendData({type:'resume'});
    }
  }

  window.addEventListener('keydown',e=>{
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault();
    if((e.code==='Escape'||e.code==='KeyP')&&!e.repeat)togglePause();
    keys.add(e.code);
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));

  document.querySelectorAll('.touch-btn').forEach(btn=>{
    const code=btn.dataset.key;
    const down=e=>{e.preventDefault();ensureAudio();keys.add(code);};
    const up=e=>{e.preventDefault();keys.delete(code);};
    btn.addEventListener('pointerdown',down);btn.addEventListener('pointerup',up);
    btn.addEventListener('pointercancel',up);btn.addEventListener('pointerleave',up);
  });

  document.querySelectorAll('.mode-card').forEach(btn=>btn.addEventListener('click',()=>setMode(btn.dataset.mode)));
  document.getElementById('startMatch').addEventListener('click',()=>{
    if(state.mode==='online'&&!state.online) {
      ui.roomCode.textContent='Create or join a room first';
      return;
    }
    if(state.online&&dataChannel?.readyState!=='open') {
      ui.roomCode.textContent=isHost?'Waiting for another player':'Waiting for the host to start';
      return;
    }
    if(state.online&&!isHost)return;
    if(state.online)sendData({type:'start'});
    startMatch();
  });
  document.getElementById('createRoom').addEventListener('click',createRoom);
  document.getElementById('joinRoom').addEventListener('click',joinRoom);
  document.getElementById('difficultySelect').addEventListener('change',e=>state.difficulty=e.target.value);
  function changeMap(map) {
    state.map=map;
    document.getElementById('mapSelect').value=map;
    document.getElementById('homeMapSelect').value=map;
    if(state.phase==='menu')render();
    else resetRound(true);
  }
  document.getElementById('mapSelect').addEventListener('change',e=>changeMap(e.target.value));
  document.getElementById('homeMapSelect').addEventListener('change',e=>changeMap(e.target.value));
  document.getElementById('btnPause').addEventListener('click',togglePause);
  document.getElementById('resumeMatch').addEventListener('click',()=>{
    if(state.phase==='paused')togglePause();
    else if(state.phase==='matchEnd')startMatch();
  });
  document.getElementById('btnMute').addEventListener('click',()=>{
    state.muted=!state.muted;document.getElementById('btnMute').textContent=state.muted?'SFX: Off':'SFX: On';
  });
  document.getElementById('btnHome')?.addEventListener('click',showHome);
  document.getElementById('pauseHome').addEventListener('click',showHome);

  window.addEventListener('resize',resizeCanvas);
  resetRound(false);state.phase='menu';resizeCanvas();
  raf=requestAnimationFrame(loop);
})();
