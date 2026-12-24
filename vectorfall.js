(() => {
  const WIDTH = 1000;
  const HEIGHT = 562;
  const GRAVITY = 1050;
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const ui = {
    lobby: document.getElementById('lobby'),
    pause: document.getElementById('pauseScreen'),
    pauseTitle: document.getElementById('pauseTitle'),
    pauseMessage: document.getElementById('pauseMessage'),
    roomPanel: document.getElementById('roomPanel'),
    roomCode: document.getElementById('roomCodeInput'),
    roomStatus: document.getElementById('roomStatus'),
    networkStatus: document.getElementById('networkStatus'),
    lives: document.getElementById('teamLives'),
    level: document.getElementById('levelName'),
    wave: document.getElementById('waveName'),
    kills: document.getElementById('teamKOs'),
    health: [document.getElementById('p1Health'), document.getElementById('p2Health')],
    healthText:[document.getElementById('p1HpText'),document.getElementById('p2HpText')],
    loadout:[document.getElementById('p1Loadout'),document.getElementById('p2Loadout')],
  };

  const LEVELS = [
    {
      name:'CINDERWORKS',
      sky:['#201329','#51263d'], accent:'#fb923c',
      platforms:[[0,520,1000,42],[95,412,200,16],[370,345,235,16],[705,420,190,16],[170,230,180,16],[650,230,170,16],[425,145,150,16]],
      fields:[{x:500,y:430,r:95,type:'pull'},{x:255,y:335,r:75,type:'repel'}],
      pads:[[330,510,72],[820,410,54]],
      hazards:[[470,500,84,20]],
      boss:'Kiln Colossus',
    },
    {
      name:'GLASS TIDAL',
      sky:['#091c35','#144d61'],accent:'#22d3ee',
      platforms:[[0,520,1000,42],[80,390,170,16],[285,300,150,16],[520,390,190,16],[760,300,165,16],[365,190,250,16]],
      fields:[{x:260,y:405,r:90,type:'repel'},{x:750,y:410,r:100,type:'pull'},{x:510,y:255,r:70,type:'slow'}],
      pads:[[445,510,78],[80,380,60]],
      hazards:[[395,500,100,20],[845,280,80,18]],
      boss:'The Undertow',
    },
    {
      name:'ORBITAL GRAVE',
      sky:['#13152f','#30245a'],accent:'#c084fc',
      platforms:[[0,520,1000,42],[95,435,180,16],[360,420,130,16],[650,430,230,16],[225,285,170,16],[590,285,170,16],[405,160,190,16]],
      fields:[{x:500,y:355,r:145,type:'pull'},{x:170,y:205,r:90,type:'repel'},{x:820,y:200,r:90,type:'repel'}],
      pads:[[470,510,72],[315,275,60],[620,275,60]],
      hazards:[[80,510,85,10],[835,510,85,10]],
      boss:'The Null Regent',
    },
  ];

  const WEAPONS = {
    pulse:{name:'Pulse',color:'#fde047',damage:14,speed:680,rate:.19,spread:.025,pellets:1,ammo:90,recoil:115},
    scatter:{name:'Scatter',color:'#fb923c',damage:9,speed:560,rate:.56,spread:.28,pellets:6,ammo:42,recoil:245},
    lance:{name:'Lance',color:'#f472b6',damage:42,speed:1050,rate:.76,spread:.01,pellets:1,ammo:28,recoil:310,pierce:true},
    arc:{name:'Arc',color:'#67e8f9',damage:18,speed:490,rate:.36,spread:.12,pellets:3,ammo:55,recoil:185},
  };

  const state = {
    phase:'lobby',mode:'local',online:false,host:false,paused:false,
    levelIndex:0,wave:1,lives:3,kills:0,clearTimer:0,shake:0,
    players:[],enemies:[],bullets:[],pickups:[],particles:[],floaters:[],
    bossIntro:0,damagePulse:0,
  };
  const input = new Set();
  let remoteInput = {};
  let socket = null;
  let peer = null;
  let channel = null;
  let room = '';
  let raf = 0;
  let previous = performance.now();
  let snapshotClock = 0;
  let queuedCandidates = [];

  const PLAYER_COLORS = ['#22d3ee','#fb7185'];
  const clamp = (n,min,max) => Math.max(min,Math.min(max,n));
  const random = (min,max) => min+Math.random()*(max-min);

  function makePlayer(id) {
    return {
      id,x:id===0?185:815,y:390,vx:0,vy:0,w:26,h:34,
      hp:100,maxHp:100,alive:true,invulnerable:0,respawn:0,
      grounded:false,jumps:2,coyote:0,jumpHeld:false,
      facing:id===0?1:-1,aim:0,dashTime:0,dashCooldown:0,
      weapon:'pulse',weapons:['pulse'],ammo:{pulse:90,scatter:0,lance:0,arc:0},reserve:{pulse:180,scatter:0,lance:0,arc:0},
      fireCooldown:0,reload:0,upgrades:{damage:1,rate:1,bounce:1,shield:0,magnet:0},
      shield:0,color:PLAYER_COLORS[id],trail:[],
    };
  }

  function currentLevel() { return LEVELS[state.levelIndex]; }

  function setMode(mode) {
    state.mode=mode;
    document.querySelectorAll('[data-play]').forEach(button=>{
      button.classList.toggle('selected',button.dataset.play===mode);
    });
    ui.roomPanel.classList.toggle('active',mode==='online');
    ui.roomStatus.textContent='';
  }

  function beginGame() {
    if(state.online&&!state.host)return;
    state.phase='playing';
    state.levelIndex=0;state.wave=1;state.lives=3;state.kills=0;
    state.players=[makePlayer(0),makePlayer(1)];
    for(const player of state.players)player.invulnerable=2;
    state.enemies=[];state.bullets=[];state.pickups=[];state.particles=[];state.floaters=[];
    ui.lobby.classList.add('hidden');ui.pause.classList.add('hidden');
    startWave();
    updateHud();
  }

  function startWave() {
    const bossWave=state.wave===3;
    state.enemies=[];
    state.bossIntro=bossWave?1.5:0;
    if(bossWave) {
      const level=currentLevel();
      state.enemies.push({
        kind:'boss',name:level.boss,x:500,y:115,w:112,h:88,
        hp:440+state.levelIndex*100,maxHp:440+state.levelIndex*100,
        vx:0,vy:0,fire:1.4,phase:0,contact:0,
      });
      addFloater(WIDTH/2,90,level.boss,'#fda4af');
      return;
    }
    const count=3+state.wave*2+state.levelIndex;
    for(let i=0;i<count;i++) {
      const roll=Math.random();
      const kind=roll<.45?'skitter':roll<.76?'sentry':'charger';
      const hp=(kind==='sentry'?34:kind==='charger'?45:26)+state.levelIndex*7+state.wave*3;
      state.enemies.push({
        kind,x:random(90,910),y:random(110,360),w:kind==='charger'?32:26,h:kind==='charger'?30:26,
        hp,maxHp:hp,vx:0,vy:0,fire:random(.5,2),contact:0,phase:random(0,Math.PI*2),
      });
    }
    addFloater(WIDTH/2,85,`WAVE ${state.wave}`,'#ffffff');
  }

  function levelAdvance() {
    if(state.levelIndex===LEVELS.length-1) {
      state.phase='victory';
      ui.pauseTitle.textContent='Sector Secured!';
      ui.pauseMessage.textContent=`You and your partner cleared ${state.kills} enemies together.`;
      document.getElementById('resumeButton').textContent='Play Again';
      ui.pause.classList.remove('hidden');
      return;
    }
    state.levelIndex++;
    state.wave=1;
    for(const p of state.players) {
      p.hp=p.maxHp;
      p.shield=Math.max(p.shield,25);
      p.x=p.id===0?185:815;p.y=370;p.vx=0;p.vy=0;
    }
    state.bullets=[];
    state.clearTimer=1.8;
    addFloater(WIDTH/2,HEIGHT/2,`ENTERING ${currentLevel().name}`,'#a5f3fc');
  }

  function updateHud() {
    ui.lives.textContent=state.lives;
    ui.level.textContent=currentLevel().name;
    ui.wave.textContent=state.wave===3?'BOSS WAVE':`WAVE ${state.wave} / 3`;
    ui.kills.textContent=state.kills;
    for(const player of state.players) {
      const bar=ui.health[player.id];
      if(bar) {
        bar.style.width=`${clamp(player.hp,0,100)}%`;
        ui.healthText[player.id].textContent=`${Math.ceil(player.hp)} HP${player.shield>0?` · ${Math.ceil(player.shield)} SH`:''}`;
        ui.loadout[player.id].textContent=`${WEAPONS[player.weapon].name} · ${player.ammo[player.weapon]} / ${player.reserve[player.weapon]||0}  |  DMG ${player.upgrades.damage.toFixed(1)}× · ROF ${player.upgrades.rate.toFixed(1)}×`;
      }
    }
  }

  function addParticles(x,y,color,count=10,speed=180) {
    for(let i=0;i<count;i++) {
      const angle=random(0,Math.PI*2),magnitude=random(speed*.2,speed);
      state.particles.push({x,y,vx:Math.cos(angle)*magnitude,vy:Math.sin(angle)*magnitude,life:random(.2,.55),maxLife:.55,color,size:random(2,5)});
    }
  }

  function addFloater(x,y,text,color) {
    state.floaters.push({x,y,text,color,life:1.1,maxLife:1.1});
  }

  function getInput(player) {
    if(state.online) {
      if(state.host&&player.id===0)return readKeys(0);
      if(state.host&&player.id===1)return remoteInput;
      if(!state.host&&player.id===1)return readKeys(0);
      return {};
    }
    return readKeys(player.id);
  }

  function readKeys(id) {
    if(id===0)return {
      left:input.has('KeyA'),right:input.has('KeyD'),jump:input.has('KeyW'),
      fire:input.has('KeyF'),switch:input.has('KeyQ'),dash:input.has('ShiftLeft'),
      up:input.has('KeyS'),down:input.has('KeyX'),
    };
    return {
      left:input.has('ArrowLeft'),right:input.has('ArrowRight'),jump:input.has('ArrowUp'),
      fire:input.has('Enter'),switch:input.has('Slash'),dash:input.has('ShiftRight'),
      up:input.has('Period'),down:input.has('ArrowDown'),
    };
  }

  function updatePlayer(player,dt) {
    if(!player.alive) {
      player.respawn-=dt;
      if(player.respawn<=0&&state.lives>0) {
        player.x=player.id===0?185:815;player.y=350;player.vx=0;player.vy=0;
        player.hp=player.maxHp;player.alive=true;player.invulnerable=2;
        addParticles(player.x,player.y,player.color,20,220);
      }
      return;
    }
    const controls=getInput(player);
    player.invulnerable=Math.max(0,player.invulnerable-dt);
    player.fireCooldown=Math.max(0,player.fireCooldown-dt);
    player.dashCooldown=Math.max(0,player.dashCooldown-dt);
    player.dashTime=Math.max(0,player.dashTime-dt);
    player.shield=Math.max(0,player.shield-dt*.45);
    if(player.reload>0) {
      player.reload-=dt;
      if(player.reload<=0) {
        const spec=WEAPONS[player.weapon];
        const need=spec.ammo-player.ammo[player.weapon];
        const load=Math.min(need,player.reserve[player.weapon]||0);
        player.ammo[player.weapon]+=load;
        player.reserve[player.weapon]-=load;
      }
    }
    if(controls.switch&&!player.switchHeld) {
      const index=player.weapons.indexOf(player.weapon);
      player.weapon=player.weapons[(index+1)%player.weapons.length];
    }
    player.switchHeld=controls.switch;
    if(controls.left){player.vx-=1450*dt;player.facing=-1;}
    else if(controls.right){player.vx+=1450*dt;player.facing=1;}
    else player.vx*=Math.pow(player.grounded?.78:.96,dt*60);
    player.vx=clamp(player.vx,-350,350);
    player.aim=controls.up?-.56:controls.down?.44:0;

    if(controls.jump&&!player.jumpHeld) {
      if(player.grounded||player.coyote>0) {
        player.vy=-475*player.upgrades.bounce;
        player.grounded=false;player.coyote=0;player.jumps=1;
        addParticles(player.x+player.w/2,player.y+player.h,player.color,5,90);
      } else if(player.jumps>0) {
        player.vy=-440*player.upgrades.bounce;player.jumps--;
        addParticles(player.x+player.w/2,player.y+player.h,player.color,8,130);
      }
    }
    player.jumpHeld=controls.jump;
    if(controls.dash&&!player.dashHeld&&player.dashCooldown<=0) {
      player.vx=player.facing*590;player.vy*=.35;player.dashTime=.16;player.dashCooldown=.8;
      addParticles(player.x+player.w/2,player.y+player.h/2,player.color,10,150);
    }
    player.dashHeld=controls.dash;
    if(controls.fire)fireWeapon(player);

    player.coyote=player.grounded?.11:Math.max(0,player.coyote-dt);
    player.grounded=false;
    const centerX=player.x+player.w/2,centerY=player.y+player.h/2;
    let gx=0,gy=GRAVITY;
    for(const field of currentLevel().fields) {
      const dx=field.x-centerX,dy=field.y-centerY,distance=Math.hypot(dx,dy);
      if(distance>field.r||distance<1)continue;
      const influence=1-distance/field.r;
      if(field.type==='pull'){gx+=dx/distance*680*influence;gy+=dy/distance*680*influence;}
      if(field.type==='repel'){gx-=dx/distance*850*influence;gy-=dy/distance*850*influence;}
      if(field.type==='slow'){player.vx*=Math.pow(.93,dt*60);player.vy*=Math.pow(.93,dt*60);}
    }
    player.vy=Math.min(680,player.vy+gy*dt);
    player.vx+=gx*dt;
    player.x+=player.vx*dt;
    player.y+=player.vy*dt;

    if(player.x<8){player.x=8;player.vx=Math.abs(player.vx)*.55;}
    if(player.x+player.w>WIDTH-8){player.x=WIDTH-8-player.w;player.vx=-Math.abs(player.vx)*.55;}
    if(player.y<8){player.y=8;player.vy=Math.abs(player.vy)*.65;}
    for(const [x,y,w,h] of currentLevel().platforms) {
      if(player.x+player.w<=x||player.x>=x+w||player.y+player.h<=y||player.y>=y+h)continue;
      const overlapX=Math.min(player.x+player.w-x,x+w-player.x);
      const overlapY=Math.min(player.y+player.h-y,y+h-player.y);
      if(overlapX<overlapY) {
        if(player.x+player.w/2<x+w/2){player.x=x-player.w;player.vx=-Math.abs(player.vx)*.45;}
        else{player.x=x+w;player.vx=Math.abs(player.vx)*.45;}
      } else if(player.y+player.h/2<y+h/2) {
        player.y=y-player.h;
        if(player.vy>100&&currentLevel().pads.some(([px,py,pw])=>player.x+player.w>px&&player.x<px+pw&&Math.abs(py-y)<20)) {
          player.vy=-Math.max(590,Math.abs(player.vy)*1.18)*player.upgrades.bounce;
          addParticles(player.x+player.w/2,y,'#67e8f9',12,190);
        } else player.vy=-Math.abs(player.vy)*.18;
        player.grounded=player.vy===0||Math.abs(player.vy)<65;
        if(player.grounded){player.vy=0;player.jumps=2;}
      } else {player.y=y+h;player.vy=Math.abs(player.vy)*.35;}
    }

    for(const [x,y,w,h] of currentLevel().hazards) {
      if(player.x+player.w>x&&player.x<x+w&&player.y+player.h>y&&player.y<y+h) {
        hurtPlayer(player,18*dt,player.x<x+w/2?-1:1);
        player.vy-=80*dt;
      }
    }
    player.trail.unshift({x:centerX,y:centerY});
    player.trail.length=Math.min(player.trail.length,5);
  }

  function fireWeapon(player) {
    if(player.fireCooldown>0||player.reload>0)return;
    const weapon=WEAPONS[player.weapon];
    if(player.ammo[player.weapon]<=0) {
      if((player.reserve[player.weapon]||0)>0)player.reload=.75;
      else switchWeapon(player);
      return;
    }
    player.ammo[player.weapon]--;
    player.fireCooldown=weapon.rate/player.upgrades.rate;
    const angle=player.aim;
    const direction=player.facing;
    const originX=player.x+player.w/2+direction*18;
    const originY=player.y+player.h*.45;
    for(let i=0;i<weapon.pellets;i++) {
      const shotAngle=angle+random(-weapon.spread,weapon.spread);
      const vx=Math.cos(shotAngle)*direction*weapon.speed;
      const vy=Math.sin(shotAngle)*weapon.speed;
      state.bullets.push({
        x:originX,y:originY,vx,vy,owner:player.id,
        damage:weapon.damage*player.upgrades.damage,
        radius:player.weapon==='lance'?6:4,color:weapon.color,
        life:1.45,pierce:!!weapon.pierce,
      });
    }
    player.vx-=direction*weapon.recoil;
    player.vy-=Math.sin(angle)*weapon.recoil*.34;
    state.shake=Math.max(state.shake,player.weapon==='lance'?3:1.5);
    addParticles(originX,originY,weapon.color,3,90);
  }

  function switchWeapon(player) {
    if(player.weapons.length<2)return;
    player.weapon=player.weapons[(player.weapons.indexOf(player.weapon)+1)%player.weapons.length];
  }

  function hurtPlayer(player,damage,direction) {
    if(!player.alive||player.invulnerable>0)return;
    if(player.shield>0) {
      const absorbed=Math.min(player.shield,damage);
      player.shield-=absorbed;damage-=absorbed;
    }
    if(damage<=0)return;
    player.hp-=damage;player.invulnerable=.18;
    player.vx+=direction*115;player.vy-=115;
    state.shake=Math.max(state.shake,4);
    addParticles(player.x+player.w/2,player.y+player.h/2,'#fb7185',8,130);
    if(player.hp<=0) {
      player.hp=0;player.alive=false;player.respawn=2.2;state.lives--;
      state.shake=10;
      addFloater(player.x,player.y-15,`PILOT ${player.id+1} DOWN`,'#fda4af');
      if(state.lives<=0) {
        state.phase='gameover';
        ui.pauseTitle.textContent='Crew Lost';
        ui.pauseMessage.textContent=`You cleared ${state.kills} enemies together.`;
        document.getElementById('resumeButton').textContent='Try Again';
        ui.pause.classList.remove('hidden');
      }
    }
  }

  function spawnDrop(x,y) {
    const pool=['damage','rate','bounce','shield','magnet','scatter','lance','arc','ammo'];
    const type=pool[Math.floor(Math.random()*pool.length)];
    state.pickups.push({x,y,vy:-100,type,life:16,phase:random(0,6)});
  }

  function updateEnemies(dt) {
    for(let index=state.enemies.length-1;index>=0;index--) {
      const enemy=state.enemies[index];
      enemy.phase=(enemy.phase||0)+dt;
      enemy.fire-=dt;
      enemy.contact=Math.max(0,(enemy.contact||0)-dt);
      const living=state.players.filter(p=>p.alive);
      if(!living.length)continue;
      const target=living.reduce((best,p)=>Math.hypot(p.x-enemy.x,p.y-enemy.y)<Math.hypot(best.x-enemy.x,best.y-enemy.y)?p:best,living[0]);
      const dx=target.x+target.w/2-(enemy.x+enemy.w/2);
      const dy=target.y+target.h/2-(enemy.y+enemy.h/2);
      if(enemy.kind==='boss') {
        enemy.x=WIDTH/2+Math.sin(enemy.phase*.72)*300-enemy.w/2;
        enemy.y=100+Math.sin(enemy.phase*1.5)*45;
        if(enemy.fire<=0) {
          enemy.fire=Math.max(.38,1.05-state.wave*.06);
          const bossId=state.levelIndex;
          if(bossId===0) {
            const count=enemy.hp<enemy.maxHp*.5?9:5;
            for(let n=0;n<count;n++) {
              const angle=(Math.PI*2*n/count)+enemy.phase*.12;
              state.bullets.push({x:enemy.x+enemy.w/2,y:enemy.y+enemy.h/2,vx:Math.cos(angle)*190,vy:Math.sin(angle)*190,owner:-1,damage:13,radius:7,color:'#fb7185',life:4,pierce:false});
            }
          } else if(bossId===1) {
            const aim=Math.atan2(dy,dx);
            for(let n=-1;n<=1;n++) {
              const angle=aim+n*.24+Math.sin(enemy.phase)*.18;
              state.bullets.push({x:enemy.x+enemy.w/2,y:enemy.y+enemy.h/2,vx:Math.cos(angle)*265,vy:Math.sin(angle)*265,owner:-1,damage:15,radius:7,color:'#22d3ee',life:3.6,pierce:false});
            }
          } else {
            for(let n=0;n<7;n++) {
              const angle=enemy.phase+n*Math.PI*2/7;
              state.bullets.push({x:enemy.x+enemy.w/2,y:enemy.y+enemy.h/2,vx:Math.cos(angle)*225,vy:Math.sin(angle)*225,owner:-1,damage:14,radius:6,color:'#c084fc',life:4,pierce:false});
            }
          }
          const angle=Math.atan2(dy,dx);
          state.bullets.push({x:enemy.x+enemy.w/2,y:enemy.y+enemy.h/2,vx:Math.cos(angle)*350,vy:Math.sin(angle)*350,owner:-1,damage:18,radius:8,color:'#fda4af',life:3,pierce:false});
        }
        if(Math.hypot(dx,dy)<55&&enemy.contact<=0){enemy.contact=.7;hurtPlayer(target,20,dx>0?1:-1);}
        continue;
      }
      if(enemy.kind==='skitter'||enemy.kind==='charger') {
        const speed=enemy.kind==='charger'?185:110;
        enemy.vx+=Math.sign(dx)*speed*dt*2.2;
        enemy.vx=clamp(enemy.vx,-speed,speed);
        enemy.vy+=GRAVITY*.7*dt;
        enemy.x=clamp(enemy.x+enemy.vx*dt,10,WIDTH-enemy.w-10);
        enemy.y+=enemy.vy*dt;
        if(enemy.y+enemy.h>520){enemy.y=520-enemy.h;enemy.vy=-Math.max(0,enemy.vy)*.22;}
        for(const [x,y,w,h] of currentLevel().platforms) {
          if(enemy.x+enemy.w>x&&enemy.x<x+w&&enemy.y+enemy.h>y&&enemy.y+enemy.h<y+h+12&&enemy.vy>=0) {
            enemy.y=y-enemy.h;enemy.vy=-Math.min(160,Math.abs(enemy.vy)*.16);
          }
        }
      } else {
        enemy.vx=Math.sin(enemy.phase*2)*35;
        enemy.y=clamp(enemy.y+Math.sin(enemy.phase*1.3)*18*dt,60,430);
      }
      if(enemy.fire<=0&&enemy.kind==='sentry') {
        enemy.fire=random(1.5,2.4);
        const angle=Math.atan2(dy,dx);
        state.bullets.push({x:enemy.x+enemy.w/2,y:enemy.y+enemy.h/2,vx:Math.cos(angle)*280,vy:Math.sin(angle)*280,owner:-1,damage:12,radius:5,color:'#fb7185',life:3,pierce:false});
      }
      if(Math.hypot(dx,dy)<(enemy.kind==='charger'?34:27)&&enemy.contact<=0) {
        enemy.contact=.65;hurtPlayer(target,enemy.kind==='charger'?17:10,dx>0?1:-1);
      }
    }
  }

  function updateBullets(dt) {
    for(let i=state.bullets.length-1;i>=0;i--) {
      const bullet=state.bullets[i];
      bullet.x+=bullet.vx*dt;bullet.y+=bullet.vy*dt;bullet.life-=dt;
      let remove=bullet.life<=0||bullet.x<0||bullet.x>WIDTH||bullet.y<0||bullet.y>HEIGHT;
      if(bullet.owner>=0) {
        for(let j=state.enemies.length-1;j>=0&&!remove;j--) {
          const enemy=state.enemies[j];
          if(bullet.x<enemy.x-8||bullet.x>enemy.x+enemy.w+8||bullet.y<enemy.y-8||bullet.y>enemy.y+enemy.h+8)continue;
          enemy.hp-=bullet.damage;
          addParticles(bullet.x,bullet.y,bullet.color,4,100);
          if(enemy.hp<=0) {
            state.enemies.splice(j,1);state.kills++;
            addParticles(enemy.x+enemy.w/2,enemy.y+enemy.h/2,enemy.kind==='boss'?'#fda4af':'#c084fc',enemy.kind==='boss'?45:14,enemy.kind==='boss'?300:180);
            if(enemy.kind==='boss')addFloater(WIDTH/2,120,'BOSS DOWN','#fef08a');
            else if(Math.random()<.32)spawnDrop(enemy.x+enemy.w/2,enemy.y);
          }
          remove=!bullet.pierce;
        }
      } else {
        for(const player of state.players) {
          if(!player.alive)continue;
          if(bullet.x>player.x-5&&bullet.x<player.x+player.w+5&&bullet.y>player.y-5&&bullet.y<player.y+player.h+5) {
            hurtPlayer(player,bullet.damage,bullet.vx>0?1:-1);remove=true;break;
          }
        }
      }
      if(remove)state.bullets.splice(i,1);
    }
  }

  function applyPickup(player,pickup) {
    const upgrades=player.upgrades;
    if(pickup.type==='damage'){upgrades.damage=Math.min(2.6,upgrades.damage+.25);addFloater(player.x,player.y-10,'DAMAGE UP','#fde047');}
    else if(pickup.type==='rate'){upgrades.rate=Math.min(2.2,upgrades.rate+.18);addFloater(player.x,player.y-10,'FIRE RATE UP','#67e8f9');}
    else if(pickup.type==='bounce'){upgrades.bounce=Math.min(1.8,upgrades.bounce+.15);addFloater(player.x,player.y-10,'BOUNCE UP','#c084fc');}
    else if(pickup.type==='shield'){player.shield=Math.min(100,player.shield+45);addFloater(player.x,player.y-10,'SHIELD +45','#a5f3fc');}
    else if(pickup.type==='magnet'){upgrades.magnet=Math.min(3,upgrades.magnet+1);addFloater(player.x,player.y-10,'FIELD MAGNET','#f0abfc');}
    else if(pickup.type==='ammo') {
      for(const name of player.weapons) {
        player.reserve[name]=(player.reserve[name]||0)+WEAPONS[name].ammo;
      }
      addFloater(player.x,player.y-10,'AMMO CACHE','#86efac');
    } else {
      if(!player.weapons.includes(pickup.type))player.weapons.push(pickup.type);
      player.weapon=pickup.type;
      player.ammo[pickup.type]=(player.ammo[pickup.type]||0)+WEAPONS[pickup.type].ammo;
      player.reserve[pickup.type]=(player.reserve[pickup.type]||0)+Math.floor(WEAPONS[pickup.type].ammo*.6);
      addFloater(player.x,player.y-10,`${WEAPONS[pickup.type].name} ACQUIRED`,WEAPONS[pickup.type].color);
    }
    addParticles(pickup.x,pickup.y,'#ffffff',12,170);
  }

  function updatePickups(dt) {
    for(let i=state.pickups.length-1;i>=0;i--) {
      const pickup=state.pickups[i];
      pickup.life-=dt;pickup.phase+=dt*3;
      pickup.vy=Math.min(300,pickup.vy+360*dt);pickup.y+=pickup.vy*dt;
      for(const [x,y,w] of currentLevel().platforms) {
        if(pickup.x>x&&pickup.x<x+w&&pickup.y+10>=y&&pickup.y<y+12&&pickup.vy>=0) {
          pickup.y=y-10;pickup.vy=-Math.abs(pickup.vy)*.28;
          if(Math.abs(pickup.vy)<45)pickup.vy=0;
        }
      }
      let picked=false;
      for(const player of state.players) {
        if(!player.alive)continue;
        const dx=player.x+player.w/2-pickup.x,dy=player.y+player.h/2-pickup.y;
        const range=35+player.upgrades.magnet*35;
        if(Math.hypot(dx,dy)<range) {
          pickup.x+=dx*dt*player.upgrades.magnet*2;
          pickup.y+=dy*dt*player.upgrades.magnet*2;
        }
        if(Math.hypot(dx,dy)<24){applyPickup(player,pickup);picked=true;break;}
      }
      if(picked||pickup.life<=0)state.pickups.splice(i,1);
    }
  }

  function update(dt) {
    if(state.phase!=='playing'||state.paused)return;
    if(state.clearTimer>0) {
      state.clearTimer-=dt;
      if(state.clearTimer<=0)startWave();
    }
    state.bossIntro=Math.max(0,state.bossIntro-dt);
    for(const player of state.players)updatePlayer(player,dt);
    updateEnemies(dt);updateBullets(dt);updatePickups(dt);
    if(state.enemies.length===0&&state.clearTimer<=0) {
      state.wave++;
      if(state.wave>3)levelAdvance();
      else {state.clearTimer=1.4;addFloater(WIDTH/2,HEIGHT/2,'WAVE CLEAR','#a5f3fc');}
    }
    for(let i=state.particles.length-1;i>=0;i--) {
      const p=state.particles[i];p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=Math.pow(.98,dt*60);p.vy*=Math.pow(.98,dt*60);p.life-=dt;
      if(p.life<=0)state.particles.splice(i,1);
    }
    for(let i=state.floaters.length-1;i>=0;i--) {
      const f=state.floaters[i];f.y-=24*dt;f.life-=dt;if(f.life<=0)state.floaters.splice(i,1);
    }
    state.shake=Math.max(0,state.shake-dt*22);
    updateHud();
  }

  function drawPolygon(x,y,r,sides,rotation,color) {
    ctx.beginPath();
    for(let i=0;i<sides;i++) {
      const a=rotation+Math.PI*2*i/sides;
      const px=x+Math.cos(a)*r,py=y+Math.sin(a)*r;
      if(i===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);
    }
    ctx.closePath();ctx.fillStyle=color;ctx.fill();
  }

  function render() {
    const level=currentLevel();
    ctx.save();
    if(state.shake>0)ctx.translate(random(-state.shake,state.shake),random(-state.shake,state.shake));
    const gradient=ctx.createLinearGradient(0,0,0,HEIGHT);
    gradient.addColorStop(0,level.sky[0]);gradient.addColorStop(1,level.sky[1]);
    ctx.fillStyle=gradient;ctx.fillRect(0,0,WIDTH,HEIGHT);
    for(let i=0;i<68;i++) {
      const x=(i*163+31)%WIDTH,y=(i*97+12)%(HEIGHT-50);
      ctx.fillStyle=`rgba(225,240,255,${.12+(i%5)*.07})`;
      ctx.fillRect(x,y,i%9===0?2:1,i%9===0?2:1);
    }
    for(const field of level.fields) {
      const color=field.type==='pull'?'#c084fc':field.type==='repel'?'#22d3ee':'#fbbf24';
      const pulse=Math.sin(performance.now()*.002+field.x)*5;
      ctx.save();ctx.globalAlpha=.09;ctx.fillStyle=color;ctx.beginPath();ctx.arc(field.x,field.y,field.r+pulse,0,Math.PI*2);ctx.fill();
      ctx.globalAlpha=.5;ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.setLineDash([7,9]);ctx.beginPath();ctx.arc(field.x,field.y,field.r+pulse,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
      ctx.globalAlpha=.68;ctx.beginPath();ctx.arc(field.x,field.y,7,0,Math.PI*2);ctx.fill();ctx.restore();
    }
    for(const [x,y,w,h] of level.platforms) {
      ctx.fillStyle='#1a2441';ctx.fillRect(x,y,w,h);ctx.fillStyle=level.accent;ctx.fillRect(x,y,w,3);
    }
    for(const [x,y,w] of level.pads) {
      ctx.fillStyle='#0f766e';ctx.beginPath();ctx.roundRect(x,y,w,10,5);ctx.fill();
      ctx.fillStyle='#99f6e4';ctx.fillRect(x+9,y+2,w-18,2);
    }
    for(const [x,y,w,h] of level.hazards) {
      ctx.fillStyle='#7f1d1d';ctx.fillRect(x,y,w,h);ctx.fillStyle='#fb7185';ctx.fillRect(x,y,w,3);
      for(let px=x+5;px<x+w;px+=15)drawPolygon(px,y,5,3,Math.PI,'#fda4af');
    }
    for(const pickup of state.pickups) {
      const color=pickup.type==='damage'?'#fde047':pickup.type==='rate'?'#67e8f9':pickup.type==='bounce'?'#c084fc':pickup.type==='shield'?'#a5f3fc':pickup.type==='magnet'?'#f0abfc':pickup.type==='ammo'?'#86efac':WEAPONS[pickup.type].color;
      const labels={damage:'DMG',rate:'ROF',bounce:'JMP',shield:'SHD',magnet:'MAG',ammo:'AMMO',scatter:'SCT',lance:'LNC',arc:'ARC'};
      ctx.save();ctx.shadowColor=color;ctx.shadowBlur=16;ctx.fillStyle='#111827';ctx.strokeStyle=color;ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(pickup.x,pickup.y+Math.sin(pickup.phase)*3,13,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.shadowBlur=0;
      ctx.fillStyle=color;ctx.font='800 7px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(labels[pickup.type],pickup.x,pickup.y+Math.sin(pickup.phase)*3);ctx.restore();
    }
    for(const enemy of state.enemies) {
      ctx.save();ctx.shadowColor=enemy.kind==='boss'?'#fb7185':'#c084fc';ctx.shadowBlur=enemy.kind==='boss'?24:12;
      if(enemy.kind==='boss') {
        const bossColor=['#f97316','#22d3ee','#c084fc'][state.levelIndex];
        const bossSides=[8,10,7][state.levelIndex];
        drawPolygon(enemy.x+enemy.w/2,enemy.y+enemy.h/2,enemy.w*.53,bossSides,enemy.phase*.25,bossColor);
        drawPolygon(enemy.x+enemy.w/2,enemy.y+enemy.h/2,enemy.w*.32,bossSides-2,-enemy.phase*.35,'#f8fafc');
        ctx.fillStyle='#fff';ctx.fillRect(enemy.x+enemy.w*.29,enemy.y+enemy.h*.42,enemy.w*.42,6);
        ctx.shadowBlur=0;ctx.fillStyle='#090d1a';ctx.fillRect(WIDTH/2-150,23,300,10);
        ctx.fillStyle='#fb7185';ctx.fillRect(WIDTH/2-150,23,300*clamp(enemy.hp/enemy.maxHp,0,1),10);
        ctx.strokeStyle='#fff';ctx.strokeRect(WIDTH/2-150,23,300,10);
        ctx.fillStyle='#fff';ctx.font='800 11px system-ui';ctx.textAlign='center';ctx.fillText(enemy.name,WIDTH/2,18);
      } else {
        const sides=enemy.kind==='sentry'?4:enemy.kind==='charger'?3:6;
        drawPolygon(enemy.x+enemy.w/2,enemy.y+enemy.h/2,enemy.w*.62,sides,enemy.phase*1.2,enemy.kind==='sentry'?'#fb7185':enemy.kind==='charger'?'#f97316':'#c084fc');
        ctx.shadowBlur=0;ctx.fillStyle='#f8fafc';ctx.fillRect(enemy.x,enemy.y-7,enemy.w,3);
        ctx.fillStyle='#fb7185';ctx.fillRect(enemy.x,enemy.y-7,enemy.w*clamp(enemy.hp/enemy.maxHp,0,1),3);
      }
      ctx.restore();
    }
    for(const player of state.players) {
      if(!player.alive)continue;
      ctx.save();
      for(let i=player.trail.length-1;i>=0;i--) {
        const point=player.trail[i];ctx.globalAlpha=(player.trail.length-i)/player.trail.length*.12;
        drawPolygon(point.x,point.y,8,6,0,player.color);
      }
      ctx.globalAlpha=1;
      if(player.invulnerable>0&&Math.floor(performance.now()/75)%2===0)ctx.globalAlpha=.45;
      if(player.shield>0) {
        ctx.strokeStyle='#a5f3fc';ctx.lineWidth=2;ctx.beginPath();ctx.arc(player.x+13,player.y+17,25,0,Math.PI*2);ctx.stroke();
      }
      drawPolygon(player.x+13,player.y+17,19,6,Math.PI/6,player.color);
      ctx.fillStyle='#07101d';ctx.beginPath();ctx.arc(player.x+13+player.facing*4,player.y+15,3,0,Math.PI*2);ctx.fill();
      ctx.restore();
    }
    for(const bullet of state.bullets) {
      ctx.save();ctx.shadowColor=bullet.color;ctx.shadowBlur=12;ctx.fillStyle=bullet.color;
      ctx.beginPath();ctx.arc(bullet.x,bullet.y,bullet.radius,0,Math.PI*2);ctx.fill();ctx.restore();
    }
    for(const particle of state.particles) {
      ctx.globalAlpha=clamp(particle.life/particle.maxLife,0,1);ctx.fillStyle=particle.color;
      ctx.fillRect(particle.x-particle.size/2,particle.y-particle.size/2,particle.size,particle.size);
    }
    ctx.globalAlpha=1;ctx.textAlign='center';ctx.font='800 13px system-ui';
    for(const floater of state.floaters) {
      ctx.globalAlpha=clamp(floater.life/floater.maxLife,0,1);ctx.fillStyle=floater.color;ctx.fillText(floater.text,floater.x,floater.y);
    }
    ctx.globalAlpha=1;
    if(state.bossIntro>0) {
      ctx.fillStyle=`rgba(8,10,22,${Math.min(.48,state.bossIntro*.32)})`;ctx.fillRect(0,0,WIDTH,HEIGHT);
    }
    ctx.restore();
  }

  function packState() {
    return {
      phase:state.phase,levelIndex:state.levelIndex,wave:state.wave,lives:state.lives,kills:state.kills,
      clearTimer:state.clearTimer,shake:state.shake,bossIntro:state.bossIntro,paused:state.paused,
      players:state.players,enemies:state.enemies,bullets:state.bullets,pickups:state.pickups,
      particles:state.particles,floaters:state.floaters,
    };
  }

  function applyState(snapshot) {
    if(!snapshot||typeof snapshot!=='object')return;
    Object.assign(state,snapshot);
    if(state.phase!=='lobby')ui.lobby.classList.add('hidden');
    ui.pause.classList.toggle('hidden',!state.paused&&state.phase!=='gameover'&&state.phase!=='victory');
    if(state.phase==='gameover'||state.phase==='victory') {
      ui.pauseTitle.textContent=state.phase==='victory'?'Sector Secured!':'Crew Lost';
      ui.pauseMessage.textContent=state.phase==='victory'?`You cleared ${state.kills} enemies together.`:`You cleared ${state.kills} enemies together.`;
      document.getElementById('resumeButton').textContent='Play Again';
      ui.pause.classList.remove('hidden');
    }
    updateHud();
  }

  function send(payload) {
    if(channel?.readyState==='open')channel.send(JSON.stringify(payload));
  }

  function startPeer() {
    peer=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
    peer.onicecandidate=event=>{
      if(event.candidate)signal({type:'ice',candidate:event.candidate});
    };
    peer.ondatachannel=event=>{channel=event.channel;bindChannel();};
  }

  function bindChannel() {
    channel.onopen=()=>{
      ui.networkStatus.textContent='Partner connected';
      ui.roomStatus.textContent=`CONNECTED · ${room}`;
    };
    channel.onmessage=event=>{
      let message;
      try { message=JSON.parse(event.data); }
      catch(error) { console.error('Invalid co-op network message',error);return; }
      if(message.type==='input')remoteInput=message.input||{};
      if(message.type==='state'&&!state.host)applyState(message.state);
      if(message.type==='pause') {
        state.paused=true;ui.pause.classList.remove('hidden');
      }
      if(message.type==='resume') {
        state.paused=false;ui.pause.classList.add('hidden');
      }
    };
  }

  function connectSignaling() {
    if(socket&&socket.readyState<=WebSocket.OPEN)return socket;
    const protocol=location.protocol==='https:'?'wss':'ws';
    socket=new WebSocket(`${protocol}://${location.host}/ws`);
    socket.onmessage=async event=>{
      let message;
      try { message=JSON.parse(event.data); }
      catch(error) { console.error('Invalid signaling message',error);return; }
      try {
        if(message.type==='room') {
          room=message.code;ui.roomStatus.textContent=`ROOM CODE · ${room}`;
        } else if(message.type==='peer') {
          if(!peer)startPeer();
          if(state.host)await createOffer();
        } else if(message.type==='offer') {
          if(!peer)startPeer();
          await peer.setRemoteDescription(message.offer);
          const answer=await peer.createAnswer();
          await peer.setLocalDescription(answer);
          signal({type:'answer',answer});
          for(const candidate of queuedCandidates)await peer.addIceCandidate(candidate);
          queuedCandidates=[];
        } else if(message.type==='answer') {
          await peer.setRemoteDescription(message.answer);
          for(const candidate of queuedCandidates)await peer.addIceCandidate(candidate);
          queuedCandidates=[];
        } else if(message.type==='ice') {
          if(peer?.remoteDescription)await peer.addIceCandidate(message.candidate);
          else queuedCandidates.push(message.candidate);
        } else if(message.type==='error') {
          ui.roomStatus.textContent=message.message;
          ui.networkStatus.textContent='Connection issue';
        }
      } catch(error) {
        console.error('Peer connection setup failed',error);
        ui.roomStatus.textContent='Connection failed. Please retry.';
      }
    };
    socket.onerror=()=>{ui.roomStatus.textContent='Signaling server unavailable';};
    return socket;
  }

  function signal(payload) {
    if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({...payload,code:room}));
  }

  async function createOffer() {
    channel=peer.createDataChannel('vectorfall');
    bindChannel();
    const offer=await peer.createOffer();
    await peer.setLocalDescription(offer);
    signal({type:'offer',offer});
  }

  function sendRoomCommand(type) {
    if(state.mode!=='online')return;
    if(state.host)send({type});
  }

  function resize() {
    const dpr=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.round(WIDTH*dpr);canvas.height=Math.round(HEIGHT*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    render();
  }

  function loop(now) {
    const dt=Math.min(.033,Math.max(.001,(now-previous)/1000||.016));
    previous=now;
    if(!(state.online&&!state.host))update(dt);
    if(state.online&&channel?.readyState==='open') {
      if(state.host) {
        snapshotClock+=dt;
        if(snapshotClock>=.055&&state.phase!=='lobby') {
          snapshotClock=0;send({type:'state',state:packState()});
        }
      } else {
        send({type:'input',input:readKeys(0)});
      }
    }
    render();
    raf=requestAnimationFrame(loop);
  }

  document.addEventListener('keydown',event=>{
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space'].includes(event.code))event.preventDefault();
    if((event.code==='Escape'||event.code==='KeyP')&&!event.repeat)togglePause();
    input.add(event.code);
  });
  document.addEventListener('keyup',event=>input.delete(event.code));
  window.addEventListener('blur',()=>input.clear());
  document.querySelectorAll('[data-play]').forEach(button=>button.addEventListener('click',()=>setMode(button.dataset.play)));
  document.querySelectorAll('.vector-touch [data-input]').forEach(button=>{
    const keyMap={left:'KeyA',right:'KeyD',jump:'KeyW',fire:'KeyF',dash:'ShiftLeft'};
    const code=keyMap[button.dataset.input];
    const down=event=>{event.preventDefault();input.add(code);};
    const up=event=>{event.preventDefault();input.delete(code);};
    button.addEventListener('pointerdown',down);button.addEventListener('pointerup',up);
    button.addEventListener('pointercancel',up);button.addEventListener('pointerleave',up);
  });
  document.getElementById('createRoom').addEventListener('click',()=>{
    state.mode='online';state.online=true;state.host=true;setMode('online');
    const ws=connectSignaling();
    const create=()=>ws.send(JSON.stringify({type:'create',game:'vectorfall'}));
    if(ws.readyState===WebSocket.OPEN)create();else ws.addEventListener('open',create,{once:true});
    ui.networkStatus.textContent='Waiting for partner';
  });
  document.getElementById('joinRoom').addEventListener('click',()=>{
    room=ui.roomCode.value.trim().toUpperCase();
    if(!room){ui.roomStatus.textContent='Enter a room code first.';return;}
    state.mode='online';state.online=true;state.host=false;setMode('online');
    const ws=connectSignaling();
    const join=()=>ws.send(JSON.stringify({type:'join',code:room,game:'vectorfall'}));
    if(ws.readyState===WebSocket.OPEN)join();else ws.addEventListener('open',join,{once:true});
    ui.networkStatus.textContent='Connecting to partner';
  });
  document.getElementById('startButton').addEventListener('click',()=>{
    if(state.online&&(!state.host||channel?.readyState!=='open')) {
      ui.roomStatus.textContent=state.host?'Waiting for your partner to connect.':'Wait for the room host to start.';
      return;
    }
    beginGame();
  });
  document.getElementById('pauseButton').addEventListener('click',togglePause);
  document.getElementById('resumeButton').addEventListener('click',()=>{
    if(state.phase==='gameover'||state.phase==='victory') {
      state.paused=false;state.phase='lobby';ui.pause.classList.add('hidden');ui.lobby.classList.remove('hidden');
    } else togglePause();
  });
  function togglePause() {
    if(state.phase!=='playing')return;
    if(state.online&&!state.host) {
      ui.roomStatus.textContent='The room host controls the pause.';
      return;
    }
    state.paused=!state.paused;
    ui.pause.classList.toggle('hidden',!state.paused);
    ui.pauseTitle.textContent='Paused';ui.pauseMessage.textContent='The arena is frozen.';
    sendRoomCommand(state.paused?'pause':'resume');
  }

  window.addEventListener('resize',resize);
  state.players=[makePlayer(0),makePlayer(1)];
  resize();
  updateHud();
  raf=requestAnimationFrame(loop);
})();
