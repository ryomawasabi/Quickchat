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
  rooms.set(roomId, {
    messages: [],
    users: new Map(),
    hostId: null,       // socket.id of the host
    hostNickname: null,
    isActive: false      // chat is disabled until host joins
  });
  res.json({ roomId });
});

app.get('/room/:roomId', (req, res) => {
  const { roomId } = req.params;
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      messages: [],
      users: new Map(),
      hostId: null,
      hostNickname: null,
      isActive: false
    });
  }
  res.sendFile(path.join(__dirname, 'public', 'room.html'));
});

io.on('connection', (socket) => {
  let currentRoom = null;
  let currentNickname = null;

  socket.on('join-room', ({ roomId, nickname, isHost }) => {
    currentRoom = roomId;
    currentNickname = nickname;

    if (!rooms.has(roomId)) {
      rooms.set(roomId, {
        messages: [],
        users: new Map(),
        hostId: null,
        hostNickname: null,
        isActive: false
      });
    }

    const room = rooms.get(roomId);
    room.users.set(socket.id, nickname);
    socket.join(roomId);

    // If joining as host (first person who created the room)
    if (isHost && !room.hostId) {
      room.hostId = socket.id;
      room.hostNickname = nickname;
      room.isActive = true;
    }

    // Send room state
    socket.emit('message-history', room.messages);
    io.to(roomId).emit('room-state', {
      isActive: room.isActive,
      hostNickname: room.hostNickname
    });

    // Notify
    const joinMsg = {
      type: 'system',
      text: isHost && room.hostId === socket.id
        ? `${nickname}（ホスト）が参加しました - チャットが有効になりました`
        : `${nickname} が参加しました`,
      timestamp: Date.now()
    };
    room.messages.push(joinMsg);
    io.to(roomId).emit('message', joinMsg);
    io.to(roomId).emit('user-list', buildUserList(room));
  });

  socket.on('send-message', ({ text }) => {
    if (!currentRoom || !currentNickname) return;
    const room = rooms.get(currentRoom);
    if (!room) return;

    // Only allow messages if chat is active
    if (!room.isActive) {
      socket.emit('message', {
        type: 'system',
        text: 'ホストが不在のため、メッセージを送信できません',
        timestamp: Date.now()
      });
      return;
    }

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

    // If host left, disable chat
    const wasHost = room.hostId === socket.id;
    if (wasHost) {
      room.isActive = false;
      room.hostId = null;
      room.hostNickname = null;

      const hostLeaveMsg = {
        type: 'system',
        text: `${currentNickname}（ホスト）が退出しました - チャットが無効になりました`,
        timestamp: Date.now()
      };
      room.messages.push(hostLeaveMsg);
      io.to(currentRoom).emit('message', hostLeaveMsg);
      io.to(currentRoom).emit('room-state', {
        isActive: false,
        hostNickname: null
      });
    } else {
      const leaveMsg = {
        type: 'system',
        text: `${currentNickname} が退出しました`,
        timestamp: Date.now()
      };
      room.messages.push(leaveMsg);
      io.to(currentRoom).emit('message', leaveMsg);
    }

    io.to(currentRoom).emit('user-list', buildUserList(room));

    if (room.users.size === 0) {
      setTimeout(() => {
        const r = rooms.get(currentRoom);
        if (r && r.users.size === 0) rooms.delete(currentRoom);
      }, 3600000);
    }
  });
});

function buildUserList(room) {
  const users = [];
  for (const [sid, name] of room.users) {
    users.push({
      nickname: name,
      isHost: sid === room.hostId
    });
  }
  return users;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Chat server running at http://localhost:${PORT}`);
});
