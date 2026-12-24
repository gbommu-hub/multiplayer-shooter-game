const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

const root = __dirname;
const port = Number(process.env.PORT || 4173);
const rooms = new Map();
const coopRooms = new Map();
const MAX_COOP_PLAYERS = 6;

const mime = {
  '.html':'text/html; charset=utf-8',
  '.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8',
};

const server = http.createServer((req,res)=>{
  const requestPath=req.url==='/'?'/index.html':req.url.split('?')[0];
  const filePath=path.normalize(path.join(root,decodeURIComponent(requestPath)));
  if(!filePath.startsWith(root)){res.writeHead(403);res.end('Forbidden');return;}
  fs.readFile(filePath,(err,data)=>{
    if(err){res.writeHead(404);res.end('Not found');return;}
    res.writeHead(200,{'Content-Type':mime[path.extname(filePath)]||'application/octet-stream'});
    res.end(data);
  });
});

const wss=new WebSocket.Server({server,path:'/ws'});

function roomCode() {
  let code;
  do code=Math.random().toString(36).slice(2,8).toUpperCase().padEnd(6,'A');
  while(rooms.has(code)||coopRooms.has(code));
  return code;
}

function send(ws,payload) {
  if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify(payload));
}

function broadcastSquad(room,payload,except=null) {
  for(const client of room.clients.values()) {
    if(client!==except)send(client,payload);
  }
}

wss.on('connection',ws=>{
  ws.room=null;
  ws.squadRoom=null;
  ws.squadPlayerId=null;
  ws.send(JSON.stringify({type:'ready'}));

  ws.on('message',raw=>{
    let msg;
    try{msg=JSON.parse(raw.toString());}catch{return;}

    if(msg.type==='squad-create') {
      const code=roomCode();
      const room={host:ws,clients:new Map([[0,ws]]),started:false};
      coopRooms.set(code,room);
      ws.squadRoom=code;ws.squadPlayerId=0;
      send(ws,{type:'squad-assigned',code,playerId:0,maxPlayers:MAX_COOP_PLAYERS,playerIds:[0]});
      return;
    }
    if(msg.type==='squad-join') {
      const code=String(msg.code||'').trim().toUpperCase();
      const room=coopRooms.get(code);
      if(!room){send(ws,{type:'error',message:'Squad room not found'});return;}
      if(room.started){send(ws,{type:'error',message:'That run has already started'});return;}
      if(room.clients.size>=MAX_COOP_PLAYERS){send(ws,{type:'error',message:'Squad is full (6 players max)'});return;}
      let playerId=1;
      while(room.clients.has(playerId))playerId++;
      room.clients.set(playerId,ws);
      ws.squadRoom=code;ws.squadPlayerId=playerId;
      const playerIds=[...room.clients.keys()];
      send(ws,{type:'squad-assigned',code,playerId,maxPlayers:MAX_COOP_PLAYERS,playerIds});
      broadcastSquad(room,{type:'squad-roster',playerIds},ws);
      send(room.host,{type:'squad-player-joined',playerId});
      return;
    }
    if(ws.squadRoom) {
      const room=coopRooms.get(ws.squadRoom);
      if(!room)return;
      if(msg.type==='squad-start'&&ws===room.host&&!room.started) {
        room.started=true;
        broadcastSquad(room,{type:'squad-start'});
      } else if(msg.type==='squad-state'&&ws===room.host) {
        broadcastSquad(room,{type:'squad-state',state:msg.state},ws);
      } else if(msg.type==='squad-input'&&ws!==room.host) {
        send(room.host,{type:'squad-input',playerId:ws.squadPlayerId,input:msg.input});
      } else if(msg.type==='squad-upgrade'&&ws!==room.host) {
        send(room.host,{type:'squad-upgrade',playerId:ws.squadPlayerId,upgradeId:msg.upgradeId});
      } else if(msg.type==='squad-pause'&&ws===room.host) {
        broadcastSquad(room,{type:'squad-pause',paused:!!msg.paused});
      }
      return;
    }

    if(msg.type==='create') {
      const code=roomCode();
      rooms.set(code,{host:ws,guest:null,game:msg.game||'skyduel'});
      ws.room=code;
      send(ws,{type:'room',code});
      return;
    }
    if(msg.type==='join') {
      const code=String(msg.code||'').trim().toUpperCase();
      const room=rooms.get(code);
      if(!room||room.guest||room.host===ws) {
        send(ws,{type:'error',message:'Room unavailable'});
        return;
      }
      if(room.game!==(msg.game||'skyduel')) {
        send(ws,{type:'error',message:'That room belongs to a different game'});
        return;
      }
      room.guest=ws;ws.room=code;
      send(ws,{type:'room',code});
      send(room.host,{type:'peer'});
      send(room.guest,{type:'peer'});
      return;
    }
    if(['offer','answer','ice'].includes(msg.type)&&ws.room) {
      const room=rooms.get(ws.room);
      if(!room)return;
      const target=ws===room.host?room.guest:room.host;
      send(target,msg);
    }
  });

  ws.on('close',()=>{
    if(ws.squadRoom) {
      const room=coopRooms.get(ws.squadRoom);
      if(room) {
        if(ws===room.host) {
          broadcastSquad(room,{type:'error',message:'Squad host disconnected'},ws);
          coopRooms.delete(ws.squadRoom);
        } else {
          room.clients.delete(ws.squadPlayerId);
          const playerIds=[...room.clients.keys()];
          broadcastSquad(room,{type:'squad-roster',playerIds});
          send(room.host,{type:'squad-player-left',playerId:ws.squadPlayerId});
        }
      }
    }
    if(!ws.room)return;
    const room=rooms.get(ws.room);
    if(!room)return;
    send(ws===room.host?room.guest:room.host,{type:'error',message:'Peer disconnected'});
    rooms.delete(ws.room);
  });
});

server.listen(port,'0.0.0.0',()=>{
  console.log(`Sky Duel: http://localhost:${port}`);
});
