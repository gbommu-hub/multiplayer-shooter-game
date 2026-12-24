(() => {
  const WIDTH = 1000;
  const HEIGHT = 650;
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const ui = {
    lobby:document.getElementById('lobby'),
    roomPanel:document.getElementById('roomPanel'),
    roomCode:document.getElementById('roomCodeInput'),
    roomStatus:document.getElementById('roomStatus'),
    roster:document.getElementById('roster'),
    status:document.getElementById('connectionStatus'),
    pause:document.getElementById('pauseScreen'),
    pauseTitle:document.getElementById('pauseTitle'),
    pauseText:document.getElementById('pauseText'),
    upgrade:document.getElementById('upgradeScreen'),
    upgradeFor:document.getElementById('upgradeFor'),
    choices:document.getElementById('upgradeChoices'),
    stage:document.getElementById('stageLabel'),
    wave:document.getElementById('waveLabel'),
    teamLevel:document.getElementById('teamLevel'),
    enemyCount:document.getElementById('enemyCount'),
    teamRoster:document.getElementById('teamRoster'),
    revives:document.getElementById('teamRevives'),
  };

  const ROOMS = [
    {name:'DUSK GARDEN',background:['#101b2d','#183d49'],accent:'#3dd6c6',
      walls:[[160,170,90,85],[390,120,85,110],[710,170,110,85],[235,405,100,90],[535,390,90,100],[820,420,65,75]],
      hazards:[[440,485,120,22]]},
    {name:'GLASS CATACOMB',background:['#18152f','#34244c'],accent:'#c084fc',
      walls:[[125,145,110,80],[330,245,95,110],[605,120,100,90],[790,275,100,100],[160,430,90,90],[600,430,130,80]],
      hazards:[[450,120,90,18],[455,505,90,18]]},
    {name:'SOLAR FOUNDRY',background:['#241627','#4b2b39'],accent:'#fb923c',
      walls:[[135,270,105,90],[350,145,120,80],[535,365,105,105],[780,170,95,110],[815,430,70,70],[315,465,80,65]],
      hazards:[[470,235,58,150]]},
  ];
  const UPGRADES = [
    {id:'power',name:'Nova Rounds',description:'Deal 30% more damage.',apply:p=>p.damage*=1.3},
    {id:'haste',name:'Quickdraw',description:'Fire 22% faster.',apply:p=>p.rate*=1.22},
    {id:'twins',name:'Twin Comets',description:'Fire one extra projectile.',apply:p=>p.shots=Math.min(5,p.shots+1)},
    {id:'pierce',name:'Phase Pierce',description:'Shots pass through one more enemy.',apply:p=>p.pierce++},
    {id:'vitality',name:'Starlight Heart',description:'Restore 35 health and raise max health.',apply:p=>{p.maxHp+=15;p.hp=Math.min(p.maxHp,p.hp+35);}},
    {id:'boots',name:'Meteor Boots',description:'Move 12% faster.',apply:p=>p.speed*=1.12},
    {id:'magnet',name:'Shard Magnet',description:'Collect shards from farther away.',apply:p=>p.magnet+=35},
    {id:'orbit',name:'Orbiting Spark',description:'Add a defensive orbiting spark.',apply:p=>p.orbit++},
    {id:'dash',name:'Afterburner',description:'Dash recharges 25% faster.',apply:p=>p.dashRate*=1.25},
  ];
  const COLORS=['#22d3ee','#fb7185','#a3e635','#fbbf24','#c084fc','#60a5fa'];
  const state={
    mode:'solo',phase:'lobby',online:false,host:true,localId:0,roomCode:'',
    playerIds:[0],players:[],enemies:[],bullets:[],pickups:[],particles:[],
    wave:1,kills:0,revives:4,spawnTimer:0,betweenWaves:0,
    levelIndex:0,paused:false,shake:0,upgradesPending:[],upgradeChoices:{},
  };
  const keys=new Set();
  const touch=new Set();
  const remoteInputs=new Map();
  let socket=null;
  let raf=0;
  let previous=performance.now();
  let snapshotClock=0;

  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const random=(min,max)=>min+Math.random()*(max-min);

  function createPlayer(id) {
    const angle=id*Math.PI*2/6;
    return {
      id,x:WIDTH/2+Math.cos(angle)*90,y:HEIGHT/2+Math.sin(angle)*70,
      vx:0,vy:0,r:14,color:COLORS[id],hp:100,maxHp:100,alive:true,
      invulnerability:1.4,moveTimer:0,fireCooldown:0,dashCooldown:0,dashTime:0,
      xp:0,level:1,xpNeed:4,damage:1,rate:1,shots:1,pierce:0,
      speed:220,magnet:35,orbit:0,dashRate:1,aim:0,downedTime:0,
      upgrades:[],
    };
  }

  function room() { return ROOMS[(state.wave-1)%ROOMS.length]; }

  function setMode(mode) {
    if(mode==='solo'&&state.online) {
      socket?.close();
      state.online=false;state.host=true;state.localId=0;state.roomCode='';
      state.playerIds=[0];state.players=[createPlayer(0)];
      ui.status.textContent='Solo practice';
    }
    state.mode=mode;
    document.querySelectorAll('[data-mode]').forEach(button=>button.classList.toggle('selected',button.dataset.mode===mode));
    ui.roomPanel.classList.toggle('active',mode==='online');
    ui.roomStatus.textContent='';
  }

  function beginRun() {
    state.phase='running';state.paused=false;state.wave=1;state.kills=0;state.revives=4;
    state.players=state.playerIds.map(createPlayer);
    state.enemies=[];state.bullets=[];state.pickups=[];state.particles=[];
    state.upgradesPending=[];state.upgradeChoices={};state.betweenWaves=0;
    ui.lobby.classList.add('hidden');ui.pause.classList.add('hidden');
    spawnWave();updateInterface();
  }

  function spawnWave() {
    const boss=state.wave%4===0;
    const count=Math.min(24,4+state.wave*2);
    state.enemies=[];
    if(boss) {
      state.enemies.push({
        type:'warden',x:WIDTH/2,y:155,r:38,hp:620+state.wave*55,maxHp:620+state.wave*55,
        speed:72,fire:1.2,contact:0,phase:0,
      });
      floatText(WIDTH/2,90,'ROOM GUARDIAN','#fda4af');
    } else {
      const kinds=['stalker','stalker','ranger','charger','splitter'];
      for(let i=0;i<count;i++) {
        const type=kinds[Math.floor(random(0,kinds.length))];
        const maxHp=type==='charger'?82:type==='ranger'?55:type==='splitter'?95:48;
        const point=randomSpawn();
        state.enemies.push({
          type,x:point.x,y:point.y,r:type==='charger'?17:13,
          hp:maxHp+state.wave*5,maxHp:maxHp+state.wave*5,
          speed:type==='charger'?105:type==='ranger'?65:88,
          fire:random(.8,2),contact:0,phase:random(0,Math.PI*2),
        });
      }
      floatText(WIDTH/2,88,`ROOM ${state.wave}`,'#ffffff');
    }
  }

  function randomSpawn() {
    for(let i=0;i<35;i++) {
      const x=random(60,WIDTH-60),y=random(70,HEIGHT-65);
      if(state.players.every(player=>Math.hypot(player.x-x,player.y-y)>210)&&!insideWall(x,y,25))return{x,y};
    }
    return{x:random(80,WIDTH-80),y:90};
  }

  function insideWall(x,y,radius=0) {
    for(const [wx,wy,ww,wh] of room().walls) {
      if(x+radius>wx&&x-radius<wx+ww&&y+radius>wy&&y-radius<wy+wh)return true;
    }
    return false;
  }

  function getLocalInput() {
    const up=keys.has('KeyW')||keys.has('ArrowUp')||touch.has('up');
    const down=keys.has('KeyS')||keys.has('ArrowDown')||touch.has('down');
    const left=keys.has('KeyA')||keys.has('ArrowLeft')||touch.has('left');
    const right=keys.has('KeyD')||keys.has('ArrowRight')||touch.has('right');
    return {x:Number(right)-Number(left),y:Number(down)-Number(up),dash:keys.has('Space')||touch.has('dash')};
  }

  function movementFor(player) {
    if(!state.online)return player.id===0?getLocalInput():{};
    if(state.host)return player.id===state.localId?getLocalInput():(remoteInputs.get(player.id)||{});
    return {};
  }

  function movePlayer(player,dt) {
    if(!player.alive) {
      player.downedTime+=dt;
      return;
    }
    const input=movementFor(player);
    let dx=input.x||0,dy=input.y||0;
    const magnitude=Math.hypot(dx,dy);
    if(magnitude>0) {
      dx/=magnitude;dy/=magnitude;
      player.moveTimer=0;
      player.vx+=dx*player.speed*8*dt;
      player.vy+=dy*player.speed*8*dt;
    } else {
      player.moveTimer+=dt;
      player.vx*=Math.pow(.78,dt*60);
      player.vy*=Math.pow(.78,dt*60);
      if(Math.abs(player.vx)<2)player.vx=0;
      if(Math.abs(player.vy)<2)player.vy=0;
    }
    const velocity=Math.hypot(player.vx,player.vy);
    if(velocity>player.speed){player.vx=player.vx/velocity*player.speed;player.vy=player.vy/velocity*player.speed;}
    if(input.dash&&player.dashCooldown<=0&&magnitude>0) {
      player.vx=dx*620;player.vy=dy*620;player.dashCooldown=.85/player.dashRate;
      player.dashTime=.16;player.invulnerability=Math.max(player.invulnerability,.2);
      state.shake=Math.max(state.shake,2);
      burst(player.x,player.y,player.color,8,130);
    }
    player.dashCooldown=Math.max(0,player.dashCooldown-dt);
    player.dashTime=Math.max(0,player.dashTime-dt);
    player.invulnerability=Math.max(0,player.invulnerability-dt);
    player.fireCooldown=Math.max(0,player.fireCooldown-dt);
    player.x=clamp(player.x+player.vx*dt,player.r,WIDTH-player.r);
    player.y=clamp(player.y+player.vy*dt,player.r,HEIGHT-player.r);
    for(const [x,y,w,h] of room().walls) {
      const nearestX=clamp(player.x,x,x+w),nearestY=clamp(player.y,y,y+h);
      const vx=player.x-nearestX,vy=player.y-nearestY,dist=Math.hypot(vx,vy);
      if(dist>=player.r)continue;
      if(dist>0){player.x+=vx/dist*(player.r-dist);player.y+=vy/dist*(player.r-dist);}
      else if(Math.abs(player.vx)>Math.abs(player.vy))player.x+=player.vx>0?-player.r:player.r;
      else player.y+=player.vy>0?-player.r:player.r;
      player.vx*=.35;player.vy*=.35;
    }
    for(const [x,y,w,h] of room().hazards) {
      if(player.x>x&&player.x<x+w&&player.y>y&&player.y<y+h)hurtPlayer(player,22*dt);
    }
    if(player.moveTimer>.22&&player.fireCooldown<=0&&state.enemies.length>0)fireAtTarget(player);
    updateOrbits(player,dt);
  }

  function fireAtTarget(player) {
    let target=null,best=Infinity;
    for(const enemy of state.enemies) {
      const distance=Math.hypot(enemy.x-player.x,enemy.y-player.y);
      if(distance<best){target=enemy;best=distance;}
    }
    if(!target)return;
    player.aim=Math.atan2(target.y-player.y,target.x-player.x);
    player.fireCooldown=.48/player.rate;
    const spread=player.shots>1?.18:0;
    for(let i=0;i<player.shots;i++) {
      const offset=(i-(player.shots-1)/2)*spread;
      const angle=player.aim+offset;
      const speed=510;
      state.bullets.push({
        side:'squad',owner:player.id,x:player.x+Math.cos(angle)*17,y:player.y+Math.sin(angle)*17,
        vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,damage:24*player.damage,
        r:4,color:player.color,life:1.4,pierce:player.pierce,
      });
    }
    player.vx-=Math.cos(player.aim)*24;
    player.vy-=Math.sin(player.aim)*24;
    burst(player.x+Math.cos(player.aim)*18,player.y+Math.sin(player.aim)*18,player.color,3,45);
  }

  function updateOrbits(player,dt) {
    if(player.orbit<=0)return;
    for(let n=0;n<player.orbit;n++) {
      const angle=performance.now()*.002+n*Math.PI*2/player.orbit;
      const ox=player.x+Math.cos(angle)*25,oy=player.y+Math.sin(angle)*25;
      for(let i=state.enemies.length-1;i>=0;i--) {
        const enemy=state.enemies[i];
        if(Math.hypot(enemy.x-ox,enemy.y-oy)<enemy.r+6)damageEnemy(i,14*dt,player.id);
      }
    }
  }

  function updateEnemies(dt) {
    for(let i=state.enemies.length-1;i>=0;i--) {
      const enemy=state.enemies[i];
      enemy.phase+=dt;enemy.contact=Math.max(0,enemy.contact-dt);enemy.fire-=dt;
      const target=nearestPlayer(enemy.x,enemy.y);
      if(!target)continue;
      const dx=target.x-enemy.x,dy=target.y-enemy.y,distance=Math.hypot(dx,dy)||1;
      if(enemy.type==='warden') {
        enemy.x=WIDTH/2+Math.sin(enemy.phase*.72)*290;
        enemy.y=135+Math.sin(enemy.phase*1.7)*45;
        if(enemy.fire<=0) {
          enemy.fire=enemy.hp<enemy.maxHp*.5?.62:1;
          const number=enemy.hp<enemy.maxHp*.5?12:8;
          for(let n=0;n<number;n++) {
            const angle=enemy.phase*.42+n*Math.PI*2/number;
            state.bullets.push({side:'enemy',x:enemy.x,y:enemy.y,vx:Math.cos(angle)*160,vy:Math.sin(angle)*160,damage:14,r:6,color:'#fb7185',life:4});
          }
          const aim=Math.atan2(dy,dx);
          for(let n=-1;n<=1;n++)state.bullets.push({side:'enemy',x:enemy.x,y:enemy.y,vx:Math.cos(aim+n*.16)*260,vy:Math.sin(aim+n*.16)*260,damage:18,r:6,color:'#fda4af',life:3});
        }
      } else {
        const preferred=enemy.type==='ranger'?230:45;
        if(distance>preferred) {enemy.x+=dx/distance*enemy.speed*dt;enemy.y+=dy/distance*enemy.speed*dt;}
        else if(enemy.type==='ranger') {enemy.x-=dx/distance*enemy.speed*.35*dt;enemy.y-=dy/distance*enemy.speed*.35*dt;}
        if(enemy.type==='charger'&&Math.sin(enemy.phase*4)>.94) {
          enemy.x+=dx/distance*enemy.speed*3*dt;enemy.y+=dy/distance*enemy.speed*3*dt;
        }
        enemy.x=clamp(enemy.x,enemy.r,WIDTH-enemy.r);enemy.y=clamp(enemy.y,enemy.r,HEIGHT-enemy.r);
        for(const [x,y,w,h] of room().walls) {
          const nx=clamp(enemy.x,x,x+w),ny=clamp(enemy.y,y,y+h);
          if(Math.hypot(enemy.x-nx,enemy.y-ny)<enemy.r){enemy.x-=dx/distance*enemy.speed*dt;enemy.y-=dy/distance*enemy.speed*dt;}
        }
        if(enemy.type==='ranger'&&enemy.fire<=0&&distance<430) {
          enemy.fire=random(1.4,2.1);
          const angle=Math.atan2(dy,dx);
          state.bullets.push({side:'enemy',x:enemy.x,y:enemy.y,vx:Math.cos(angle)*220,vy:Math.sin(angle)*220,damage:12,r:5,color:'#fb7185',life:3});
        }
        if(distance<enemy.r+target.r&&enemy.contact<=0) {
          enemy.contact=.8;hurtPlayer(target,enemy.type==='charger'?20:12);
        }
      }
    }
  }

  function nearestPlayer(x,y) {
    const alive=state.players.filter(player=>player.alive);
    if(!alive.length)return null;
    return alive.reduce((best,player)=>Math.hypot(player.x-x,player.y-y)<Math.hypot(best.x-x,best.y-y)?player:best,alive[0]);
  }

  function hurtPlayer(player,damage) {
    if(!player.alive||player.invulnerability>0)return;
    player.hp-=damage;player.invulnerability=.38;
    if(player.hp<=0) {
      player.hp=0;player.alive=false;state.revives--;
      burst(player.x,player.y,'#fb7185',22,210);
      if(state.revives>0) {
        player.downedTime=2.8;
        floatText(player.x,player.y-20,`PILOT ${player.id+1} DOWN`,'#fda4af');
      } else if(state.players.every(p=>!p.alive)) {
        state.phase='gameover';
      }
    }
  }

  function damageEnemy(index,damage,owner) {
    const enemy=state.enemies[index];
    if(!enemy)return;
    enemy.hp-=damage;
    if(enemy.hp>0)return;
    state.enemies.splice(index,1);
    state.kills++;
    burst(enemy.x,enemy.y,enemy.type==='warden'?'#fda4af':'#c084fc',enemy.type==='warden'?36:10,enemy.type==='warden'?250:140);
    state.pickups.push({type:'xp',x:enemy.x,y:enemy.y,vx:random(-25,25),vy:-45,amount:enemy.type==='warden'?5:1,life:18});
    if(Math.random()<.18)state.pickups.push({type:'heart',x:enemy.x+8,y:enemy.y,vx:0,vy:-25,life:12});
  }

  function updateBullets(dt) {
    for(let i=state.bullets.length-1;i>=0;i--) {
      const bullet=state.bullets[i];
      bullet.x+=bullet.vx*dt;bullet.y+=bullet.vy*dt;bullet.life-=dt;
      let remove=bullet.life<=0||bullet.x<0||bullet.x>WIDTH||bullet.y<0||bullet.y>HEIGHT;
      if(!remove&&room().walls.some(([x,y,w,h])=>bullet.x>x&&bullet.x<x+w&&bullet.y>y&&bullet.y<y+h))remove=true;
      if(!remove&&bullet.side==='squad') {
        for(let j=state.enemies.length-1;j>=0;j--) {
          const enemy=state.enemies[j];
          if(Math.hypot(enemy.x-bullet.x,enemy.y-bullet.y)>enemy.r+bullet.r)continue;
          damageEnemy(j,bullet.damage,bullet.owner);
          if(bullet.pierce>0)bullet.pierce--;else{remove=true;break;}
        }
      } else if(!remove) {
        for(const player of state.players) {
          if(player.alive&&player.id!==bullet.owner&&Math.hypot(player.x-bullet.x,player.y-bullet.y)<player.r+bullet.r) {
            hurtPlayer(player,bullet.damage);remove=true;break;
          }
        }
      }
      if(remove)state.bullets.splice(i,1);
    }
  }

  function updatePickups(dt) {
    for(let i=state.pickups.length-1;i>=0;i--) {
      const pickup=state.pickups[i];
      pickup.life-=dt;pickup.x+=pickup.vx*dt;pickup.y+=pickup.vy*dt;
      pickup.vx*=Math.pow(.96,dt*60);pickup.vy+=70*dt;
      let collected=false;
      for(const player of state.players) {
        if(!player.alive)continue;
        const dx=player.x-pickup.x,dy=player.y-pickup.y,distance=Math.hypot(dx,dy);
        if(distance<player.magnet+26) {
          pickup.vx+=dx*dt*3.5;pickup.vy+=dy*dt*3.5;
        }
        if(distance>player.r+pickup.r)continue;
        collected=true;
        if(pickup.type==='xp') {
          player.xp+=pickup.amount;
          while(player.xp>=player.xpNeed) {
            player.xp-=player.xpNeed;player.level++;player.xpNeed+=2;
            if(!state.upgradesPending.includes(player.id)) {
              state.upgradesPending.push(player.id);
              state.upgradeChoices[player.id]=chooseUpgrades();
            }
          }
          if(state.upgradesPending.length)state.phase='upgrade';
        } else player.hp=Math.min(player.maxHp,player.hp+28);
        burst(pickup.x,pickup.y,pickup.type==='xp'?'#fbbf24':'#86efac',6,90);
        break;
      }
      if(collected||pickup.life<=0)state.pickups.splice(i,1);
    }
  }

  function chooseUpgrades() {
    const shuffled=[...UPGRADES].sort(()=>Math.random()-.5);
    return shuffled.slice(0,3).map(upgrade=>upgrade.id);
  }

  function applyUpgrade(playerId,upgradeId) {
    if(!state.upgradesPending.includes(playerId))return;
    const choices=state.upgradeChoices[playerId]||[];
    if(!choices.includes(upgradeId))return;
    const player=state.players.find(item=>item.id===playerId);
    const upgrade=UPGRADES.find(item=>item.id===upgradeId);
    if(!player||!upgrade)return;
    upgrade.apply(player);player.upgrades.push(upgrade.name);
    state.upgradesPending=state.upgradesPending.filter(id=>id!==playerId);
    delete state.upgradeChoices[playerId];
    if(!state.upgradesPending.length)state.phase='running';
  }

  function update(dt) {
    if(state.phase!=='running'||state.paused)return;
    for(const player of state.players) {
      if(!player.alive&&player.downedTime>0) {
        player.downedTime-=dt;
        if(player.downedTime<=0&&state.revives>0) {
          player.alive=true;player.hp=45;player.invulnerability=1.4;
          const spawn=randomSpawn();player.x=spawn.x;player.y=spawn.y;
        }
      }
      movePlayer(player,dt);
    }
    updateEnemies(dt);updateBullets(dt);updatePickups(dt);
    if(state.phase!=='running')return;
    if(state.betweenWaves>0) {
      state.betweenWaves-=dt;
      if(state.betweenWaves<=0){state.wave++;spawnWave();}
    } else if(state.enemies.length===0) {
      state.betweenWaves=2;
      floatText(WIDTH/2,HEIGHT/2,'ROOM CLEAR · GATHER SHARDS','#a5f3fc');
    }
    for(let i=state.particles.length-1;i>=0;i--) {
      const p=state.particles[i];p.x+=p.vx*dt;p.y+=p.vy*dt;p.life-=dt;
      if(p.life<=0)state.particles.splice(i,1);
    }
    state.shake=Math.max(0,state.shake-dt*18);
  }

  function burst(x,y,color,count=8,speed=130) {
    for(let i=0;i<count;i++) {
      const angle=random(0,Math.PI*2),magnitude=random(speed*.2,speed);
      state.particles.push({x,y,vx:Math.cos(angle)*magnitude,vy:Math.sin(angle)*magnitude,life:random(.2,.55),maxLife:.55,color,r:random(2,4)});
    }
  }

  function floatText(x,y,text,color) {
    state.particles.push({kind:'text',x,y,text,color,life:1.1,maxLife:1.1});
  }

  function drawPolygon(x,y,r,sides,rotation,color) {
    ctx.beginPath();
    for(let i=0;i<sides;i++) {
      const angle=rotation+i*Math.PI*2/sides,px=x+Math.cos(angle)*r,py=y+Math.sin(angle)*r;
      if(i===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);
    }
    ctx.closePath();ctx.fillStyle=color;ctx.fill();
  }

  function render() {
    const palette=room();
    ctx.save();
    if(state.shake>0)ctx.translate(random(-state.shake,state.shake),random(-state.shake,state.shake));
    const gradient=ctx.createLinearGradient(0,0,0,HEIGHT);
    gradient.addColorStop(0,palette.background[0]);gradient.addColorStop(1,palette.background[1]);
    ctx.fillStyle=gradient;ctx.fillRect(0,0,WIDTH,HEIGHT);
    ctx.strokeStyle='rgba(205,220,255,.045)';ctx.lineWidth=1;
    for(let x=0;x<WIDTH;x+=50){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,HEIGHT);ctx.stroke();}
    for(let y=0;y<HEIGHT;y+=50){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(WIDTH,y);ctx.stroke();}
    for(const [x,y,w,h] of palette.walls) {
      ctx.fillStyle='rgba(6,10,22,.5)';ctx.fillRect(x+5,y+7,w,h);
      ctx.fillStyle='#27334e';ctx.beginPath();ctx.roundRect(x,y,w,h,9);ctx.fill();
      ctx.fillStyle=palette.accent;ctx.fillRect(x+8,y+5,w-16,3);
    }
    for(const [x,y,w,h] of palette.hazards) {
      const pulse=.35+Math.sin(performance.now()*.005)*.12;
      ctx.fillStyle=`rgba(248,113,113,${pulse})`;ctx.fillRect(x,y,w,h);
      ctx.strokeStyle='rgba(254,202,202,.7)';ctx.strokeRect(x,y,w,h);
    }
    for(const pickup of state.pickups) {
      ctx.save();ctx.shadowColor=pickup.type==='xp'?'#fbbf24':'#86efac';ctx.shadowBlur=14;
      if(pickup.type==='xp')drawPolygon(pickup.x,pickup.y,7,4,Math.PI/4,'#fbbf24');
      else{ctx.fillStyle='#86efac';ctx.beginPath();ctx.arc(pickup.x,pickup.y,9,0,Math.PI*2);ctx.fill();}
      ctx.restore();
    }
    for(const enemy of state.enemies) {
      ctx.save();ctx.shadowColor=enemy.type==='warden'?'#fb7185':'#c084fc';ctx.shadowBlur=enemy.type==='warden'?22:11;
      const sides=enemy.type==='warden'?10:enemy.type==='charger'?3:enemy.type==='ranger'?4:6;
      drawPolygon(enemy.x,enemy.y,enemy.r,sides,enemy.phase,enemy.type==='warden'?'#9f365f':enemy.type==='ranger'?'#ef718a':enemy.type==='charger'?'#f97316':'#c084fc');
      ctx.shadowBlur=0;ctx.fillStyle='#0a1020';ctx.beginPath();ctx.arc(enemy.x,enemy.y,enemy.r*.28,0,Math.PI*2);ctx.fill();
      if(enemy.type==='warden') {
        ctx.fillStyle='#101526';ctx.fillRect(WIDTH/2-170,22,340,10);
        ctx.fillStyle='#fb7185';ctx.fillRect(WIDTH/2-170,22,340*clamp(enemy.hp/enemy.maxHp,0,1),10);
      } else {
        ctx.fillStyle='rgba(5,10,24,.8)';ctx.fillRect(enemy.x-enemy.r,enemy.y-enemy.r-7,enemy.r*2,3);
        ctx.fillStyle='#fb7185';ctx.fillRect(enemy.x-enemy.r,enemy.y-enemy.r-7,enemy.r*2*clamp(enemy.hp/enemy.maxHp,0,1),3);
      }
      ctx.restore();
    }
    for(const bullet of state.bullets) {
      ctx.save();ctx.strokeStyle=bullet.color;ctx.lineWidth=bullet.r*1.5;ctx.globalAlpha=.35;
      ctx.beginPath();ctx.moveTo(bullet.x-bullet.vx*.035,bullet.y-bullet.vy*.035);ctx.lineTo(bullet.x,bullet.y);ctx.stroke();
      ctx.globalAlpha=1;ctx.shadowColor=bullet.color;ctx.shadowBlur=10;ctx.fillStyle=bullet.color;
      ctx.beginPath();ctx.arc(bullet.x,bullet.y,bullet.r,0,Math.PI*2);ctx.fill();ctx.restore();
    }
    for(const player of state.players) {
      if(!player.alive) {
        ctx.globalAlpha=.45;drawPolygon(player.x,player.y,player.r,6,0,player.color);ctx.globalAlpha=1;continue;
      }
      ctx.save();
      if(player.invulnerability>0&&Math.floor(performance.now()/80)%2===0)ctx.globalAlpha=.4;
      for(let n=0;n<player.orbit;n++) {
        const angle=performance.now()*.002+n*Math.PI*2/player.orbit;
        ctx.fillStyle='#fef08a';ctx.beginPath();ctx.arc(player.x+Math.cos(angle)*25,player.y+Math.sin(angle)*25,5,0,Math.PI*2);ctx.fill();
      }
      ctx.shadowColor=player.color;ctx.shadowBlur=14;drawPolygon(player.x,player.y,player.r,6,player.aim,player.color);
      ctx.shadowBlur=0;ctx.fillStyle='#101827';ctx.beginPath();ctx.arc(player.x+Math.cos(player.aim)*6,player.y+Math.sin(player.aim)*6,3,0,Math.PI*2);ctx.fill();
      ctx.restore();
      ctx.fillStyle='#0a1020';ctx.fillRect(player.x-17,player.y-25,34,4);
      ctx.fillStyle=player.color;ctx.fillRect(player.x-17,player.y-25,34*clamp(player.hp/player.maxHp,0,1),4);
      ctx.fillStyle='#fff';ctx.font='9px system-ui';ctx.textAlign='center';ctx.fillText(`${player.id+1} · LV ${player.level}`,player.x,player.y-31);
    }
    for(const particle of state.particles) {
      ctx.globalAlpha=clamp(particle.life/particle.maxLife,0,1);ctx.fillStyle=particle.color;
      if(particle.kind==='text'){ctx.textAlign='center';ctx.font='800 14px system-ui';ctx.fillText(particle.text,particle.x,particle.y);}
      else{ctx.beginPath();ctx.arc(particle.x,particle.y,particle.r,0,Math.PI*2);ctx.fill();}
    }
    ctx.globalAlpha=1;
    ctx.restore();
  }

  function packState() {
    return {
      phase:state.phase,paused:state.paused,playerIds:state.playerIds,
      players:state.players,enemies:state.enemies,bullets:state.bullets,
      pickups:state.pickups,particles:state.particles,wave:state.wave,
      kills:state.kills,revives:state.revives,betweenWaves:state.betweenWaves,
      upgradesPending:state.upgradesPending,upgradeChoices:state.upgradeChoices,
    };
  }

  function applyState(snapshot) {
    Object.assign(state,snapshot);
    ui.lobby.classList.toggle('hidden',state.phase!=='lobby');
    if(state.phase==='gameover') {
      showGameOver();
    } else {
      ui.pause.classList.toggle('hidden',!state.paused);
      document.getElementById('resumeButton').textContent='Resume';
    }
    renderUpgradeScreen();
    updateInterface();
  }

  function showGameOver() {
    ui.pauseTitle.textContent='SQUAD WIPED';
    ui.pauseText.textContent=`Your team cleared ${state.kills} hostiles.`;
    document.getElementById('resumeButton').textContent='Back to Lobby';
    ui.pause.classList.remove('hidden');
  }

  function returnToLobby() {
    if(state.online)socket?.close();
    state.online=false;state.host=true;state.localId=0;state.roomCode='';
    state.mode='solo';state.phase='lobby';state.paused=false;
    state.playerIds=[0];state.players=[createPlayer(0)];
    state.enemies=[];state.bullets=[];state.pickups=[];state.particles=[];
    state.upgradesPending=[];state.upgradeChoices={};
    ui.pause.classList.add('hidden');ui.upgrade.classList.add('hidden');ui.lobby.classList.remove('hidden');
    setMode('solo');ui.status.textContent='Solo practice';updateInterface();
  }

  function renderUpgradeScreen() {
    const pending=state.upgradesPending.includes(state.localId);
    ui.upgrade.classList.toggle('hidden',!pending);
    if(!pending)return;
    const player=state.players.find(item=>item.id===state.localId);
    ui.upgradeFor.textContent=`Pilot ${state.localId+1} · Level ${player?.level||1}`;
    ui.choices.replaceChildren();
    const choices=state.upgradeChoices[state.localId]||[];
    for(const id of choices) {
      const upgrade=UPGRADES.find(item=>item.id===id);
      if(!upgrade)continue;
      const button=document.createElement('button');
      button.className='upgrade-choice';button.type='button';
      const title=document.createElement('strong');title.textContent=upgrade.name;
      const description=document.createElement('span');description.textContent=upgrade.description;
      button.append(title,description);
      button.addEventListener('click',()=>chooseUpgrade(id));
      ui.choices.append(button);
    }
  }

  function updateInterface() {
    const active=state.players.filter(player=>state.playerIds.includes(player.id));
    const connectedIds=new Set(state.playerIds);
    ui.teamRoster.textContent=`${state.playerIds.length} / 6 PLAYERS`;
    ui.stage.textContent=room().name;
    ui.wave.textContent=`ROOM ${state.wave} · ${
      state.wave%4===0?'GUARDIAN':''}`;
    ui.teamLevel.textContent=`SQUAD LV ${Math.max(1,...active.map(player=>player.level||1))}`;
    ui.enemyCount.textContent=`${state.enemies.length} HOSTILES`;
    ui.revives.textContent=`${state.revives} REVIVES · ${state.kills} ELIMS`;
    if(state.phase==='lobby') {
      const slots=Array.from({length:6},(_,id)=>connectedIds.has(id)?`P${id+1} READY`:`P${id+1} OPEN`);
      ui.roster.textContent=slots.join('  ·  ');
    }
  }

  function connectSocket() {
    if(socket&&socket.readyState<=WebSocket.OPEN)return socket;
    const scheme=location.protocol==='https:'?'wss':'ws';
    socket=new WebSocket(`${scheme}://${location.host}/ws`);
    socket.onmessage=event=>{
      let message;
      try{message=JSON.parse(event.data);}
      catch(error){console.error('Invalid squad message',error);return;}
      if(message.type==='squad-assigned') {
        state.roomCode=message.code;state.localId=message.playerId;
        state.playerIds=message.playerIds;state.online=true;
        state.host=state.localId===0;
        ui.roomStatus.textContent=`ROOM ${message.code} · ${state.playerIds.length} / 6`;
        ui.status.textContent=state.host?'Squad host':'Connected to squad';
        if(state.host)syncPlayers();
        updateInterface();
      } else if(message.type==='squad-roster') {
        state.playerIds=message.playerIds;
        if(state.host)syncPlayers();
        ui.roomStatus.textContent=`ROOM ${state.roomCode} · ${state.playerIds.length} / 6`;
        updateInterface();
      } else if(message.type==='squad-player-joined') {
        if(state.host&&!state.players.some(player=>player.id===message.playerId))state.players.push(createPlayer(message.playerId));
      } else if(message.type==='squad-player-left') {
        remoteInputs.delete(message.playerId);
        const player=state.players.find(item=>item.id===message.playerId);
        if(player)player.alive=false;
      } else if(message.type==='squad-input'&&state.host) {
        remoteInputs.set(message.playerId,message.input||{});
      } else if(message.type==='squad-upgrade'&&state.host) {
        applyUpgrade(message.playerId,message.upgradeId);
      } else if(message.type==='squad-start') {
        if(!state.host)beginRun();
      } else if(message.type==='squad-state'&&!state.host) {
        applyState(message.state);
      } else if(message.type==='squad-pause'&&!state.host) {
        state.paused=message.paused;ui.pause.classList.toggle('hidden',!state.paused);
      } else if(message.type==='error') {
        ui.roomStatus.textContent=message.message;
      }
    };
    socket.onopen=()=>{ui.status.textContent='Room service connected';};
    socket.onerror=()=>{ui.roomStatus.textContent='Room server unavailable';};
    return socket;
  }

  function sendMessage(message) {
    if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(message));
  }

  function syncPlayers() {
    for(const id of state.playerIds) {
      if(!state.players.some(player=>player.id===id))state.players.push(createPlayer(id));
    }
    state.players=state.players.filter(player=>state.playerIds.includes(player.id));
  }

  function chooseUpgrade(upgradeId) {
    if(state.host)applyUpgrade(state.localId,upgradeId);
    else sendMessage({type:'squad-upgrade',upgradeId});
  }

  function updateHudAndSync(dt) {
    if(!state.online)return;
    if(state.host) {
      snapshotClock+=dt;
      if(snapshotClock>.055&&state.phase!=='lobby') {
        snapshotClock=0;sendMessage({type:'squad-state',state:packState()});
      }
    } else {
      const input=getLocalInput();
      sendMessage({type:'squad-input',input});
    }
  }

  function resize() {
    const ratio=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.round(WIDTH*ratio);canvas.height=Math.round(HEIGHT*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);render();
  }

  function loop(now) {
    const dt=Math.min(.033,Math.max(.001,(now-previous)/1000||.016));
    previous=now;
    if(!state.online||state.host)update(dt);
    updateHudAndSync(dt);
    if(state.phase==='gameover')showGameOver();
    if(state.phase!=='lobby')updateInterface();
    render();raf=requestAnimationFrame(loop);
  }

  function togglePause() {
    if(state.phase!=='running')return;
    if(state.online&&!state.host) {
      ui.roomStatus.textContent='Only the squad host can pause the run.';
      return;
    }
    state.paused=!state.paused;
    ui.pause.classList.toggle('hidden',!state.paused);
    if(state.online)sendMessage({type:'squad-pause',paused:state.paused});
  }

  document.addEventListener('keydown',event=>{
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space'].includes(event.code))event.preventDefault();
    if((event.code==='Escape'||event.code==='KeyP')&&!event.repeat)togglePause();
    keys.add(event.code);
  });
  document.addEventListener('keyup',event=>keys.delete(event.code));
  window.addEventListener('blur',()=>{keys.clear();touch.clear();});
  document.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',()=>setMode(button.dataset.mode)));
  document.querySelectorAll('[data-move]').forEach(button=>{
    const move=button.dataset.move;
    const down=event=>{event.preventDefault();touch.add(move);};
    const up=event=>{event.preventDefault();touch.delete(move);};
    button.addEventListener('pointerdown',down);button.addEventListener('pointerup',up);
    button.addEventListener('pointercancel',up);button.addEventListener('pointerleave',up);
  });
  document.querySelector('[data-dash]').addEventListener('pointerdown',event=>{event.preventDefault();touch.add('dash');});
  document.querySelector('[data-dash]').addEventListener('pointerup',()=>touch.delete('dash'));
  document.querySelector('[data-dash]').addEventListener('pointercancel',()=>touch.delete('dash'));

  document.getElementById('createRoom').addEventListener('click',()=>{
    setMode('online');state.host=true;state.online=true;
    const ws=connectSocket();
    const create=()=>ws.send(JSON.stringify({type:'squad-create'}));
    if(ws.readyState===WebSocket.OPEN)create();else ws.addEventListener('open',create,{once:true});
  });
  document.getElementById('joinRoom').addEventListener('click',()=>{
    const code=ui.roomCode.value.trim().toUpperCase();
    if(!code){ui.roomStatus.textContent='Enter a room code first.';return;}
    setMode('online');state.host=false;state.online=true;
    const ws=connectSocket();
    const join=()=>ws.send(JSON.stringify({type:'squad-join',code}));
    if(ws.readyState===WebSocket.OPEN)join();else ws.addEventListener('open',join,{once:true});
  });
  document.getElementById('startButton').addEventListener('click',()=>{
    if(state.online&&(!state.host||socket?.readyState!==WebSocket.OPEN)) {
      ui.roomStatus.textContent=state.host?'Connect to the squad server first.':'Wait for your squad host.';
      return;
    }
    if(state.online)sendMessage({type:'squad-start'});
    else state.playerIds=[0];
    beginRun();
  });
  document.getElementById('pauseButton').addEventListener('click',togglePause);
  document.getElementById('resumeButton').addEventListener('click',()=>{
    if(state.phase==='gameover') {
      returnToLobby();
    } else togglePause();
  });

  window.addEventListener('resize',resize);
  state.players=[createPlayer(0)];
  resize();updateInterface();raf=requestAnimationFrame(loop);
})();
