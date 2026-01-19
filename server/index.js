const WebSocket = require('ws');

// Запускаем WS сервер на порту 8080 (или процесс окружения)
const wss = new WebSocket.Server({ port: process.env.PORT || 8080 });

console.log('Signaling server started on port 8080');

// Хранилище комнат: { roomId: { streamer: ws, viewer: ws } }
const rooms = {};

wss.on('connection', (ws) => {
    ws.on('message', (message) => {
        const data = JSON.parse(message);
        const { type, roomId } = data;

        // Создаем комнату (Стример)
        if (type === 'create') {
            rooms[roomId] = { streamer: ws, viewer: null };
            ws.roomId = roomId;
            ws.role = 'streamer';
            console.log(`Room created: ${roomId}`);
        }
        
        // Присоединяемся (Зритель)
        else if (type === 'join') {
            if (rooms[roomId] && rooms[roomId].streamer) {
                rooms[roomId].viewer = ws;
                ws.roomId = roomId;
                ws.role = 'viewer';
                
                // Сообщаем стримеру, что зритель готов
                rooms[roomId].streamer.send(JSON.stringify({ type: 'viewer-joined' }));
                console.log(`Viewer joined room: ${roomId}`);
            } else {
                ws.send(JSON.stringify({ type: 'error', message: 'Room not found' }));
            }
        }
        
        // Пересылка WebRTC данных (Offer, Answer, ICE Candidates)
        else if (['offer', 'answer', 'candidate'].includes(type)) {
            const room = rooms[roomId];
            if (!room) return;

            const target = ws.role === 'streamer' ? room.viewer : room.streamer;
            if (target && target.readyState === WebSocket.OPEN) {
                target.send(JSON.stringify(data));
            }
        }
    });

    ws.on('close', () => {
        // Очистка памяти при разрыве соединения
        if (ws.roomId && rooms[ws.roomId]) {
            delete rooms[ws.roomId]; 
            // В реальном проде стоило бы уведомлять второго участника
        }
    });
});