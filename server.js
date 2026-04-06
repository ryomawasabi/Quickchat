const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const rooms = new Map();

app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.post('/create-room', (req, res) => {
  const roomId = uuidv4().slice(0, 8);
  rooms.set(roomId, { messages: [], users: new Map() });
  res.json({ roomId });
});

app.get('/room/:roomId', (req, res) => {
  const { roomId } = req.params;
  if (!rooms.has(roomId)) {
    rooms.set(roomId, { messages: [], users: new Map() });
  }
  res.sendFile(path.join(__dirname, 'public', 'room.html'));
});

io.on('connection', (socket) => {
  let currentRoom = null;
  let currentNickname = null;

  socket.on('join-room', ({ roomId, nickname }) => {
    currentRoom = roomId;
    currentNickname = nickname;

    if (!rooms.has(roomId)) {
      rooms.set(roomId, { messages: [], users: new Map() });
    }

    const room = rooms.get(roomId);
    room.users.set(socket.id, nickname);
    socket.join(roomId);

    socket.emit('message-history', room.messages);

    const joinMsg = {
      type: 'system',
      text: `${nickname} が参加しました`,
      timestamp: Date.now()
    };
    room.messages.push(joinMsg);
    io.to(roomId).emit('message', joinMsg);
    io.to(roomId).emit('user-list', Array.from(room.users.values()));
  });

  socket.on('send-message', ({ text }) => {
    if (!currentRoom || !currentNickname) return;
    const room = rooms.get(currentRoom);
    if (!room) return;

    const msg = {
      type: 'chat',
      nickname: currentNickname,
      text,
      timestamp: Date.now()
    };
    room.messages.push(msg);
    if (room.messages.length > 200) {
      room.messages = room.messages.slice(-200);
    }
    io.to(currentRoom).emit('message', msg);
  });

  socket.on('disconnect', () => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room) return;

    room.users.delete(socket.id);
    const leaveMsg = {
      type: 'system',
      text: `${currentNickname} が退出しました`,
      timestamp: Date.now()
    };
    room.messages.push(leaveMsg);
    io.to(currentRoom).emit('message', leaveMsg);
    io.to(currentRoom).emit('user-list', Array.from(room.users.values()));

    if (room.users.size === 0) {
      setTimeout(() => {
        const r = rooms.get(currentRoom);
        if (r && r.users.size === 0) rooms.delete(currentRoom);
      }, 3600000);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Chat server running at http://localhost:${PORT}`);
});
