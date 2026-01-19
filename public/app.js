// Конфигурация
// ВАЖНО: Замените ws://localhost:8080 на wss://ваш-сервер.com для продакшена
// WebRTC требует HTTPS, поэтому WS тоже должен быть WSS (Secure WebSocket)

const WS_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'ws://localhost:8080' 
    : 'wss://screensharemvp.onrender.com';

const ICE_SERVERS = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' }, // Публичный STUN от Google
        { urls: 'stun:stun1.l.google.com:19302' }
    ]
};

// DOM элементы
const streamerView = document.getElementById('streamer-view');
const viewerView = document.getElementById('viewer-view');
const startBtn = document.getElementById('start-btn');
const remoteVideo = document.getElementById('remote-video');
const shareLinkInput = document.getElementById('share-link');

// Глобальные переменные
let ws;
let peerConnection;
let localStream;
const urlParams = new URLSearchParams(window.location.search);
const roomId = urlParams.get('room');

// --- ИНИЦИАЛИЗАЦИЯ ---

if (roomId) {
    // Режим Зрителя
    initViewer();
} else {
    // Режим Стримера
    initStreamer();
}

function connectWebSocket() {
    ws = new WebSocket(WS_URL);
    
    ws.onopen = () => {
        console.log('WS Connected');
        if (!roomId) {
            // Если мы стример, генерируем ID и создаем комнату
            const newRoomId = Math.random().toString(36).substring(2, 8);
            setupStreamerUI(newRoomId);
            ws.send(JSON.stringify({ type: 'create', roomId: newRoomId }));
        } else {
            // Если мы зритель, присоединяемся
            ws.send(JSON.stringify({ type: 'join', roomId }));
        }
    };

    ws.onmessage = handleSignalingData;
}

// --- ЛОГИКА СТРИМЕРА ---

function initStreamer() {
    streamerView.classList.remove('hidden');
    connectWebSocket();

    startBtn.addEventListener('click', async () => {
        try {
            // !!! Ключевой момент для iOS !!!
            // getDisplayMedia должен вызываться внутри обработчика события (click)
            localStream = await navigator.mediaDevices.getDisplayMedia({
                video: { cursor: "always" },
                audio: false // Обычно скриншеринг на iOS идет без системного звука в вебе
            });

            document.getElementById('streamer-status').innerText = "Экран транслируется...";
            startBtn.style.display = 'none';

            // Если соединение прервется со стороны iOS (пользователь нажмет "Stop")
            localStream.getVideoTracks()[0].onended = () => {
                alert('Трансляция завершена');
                location.reload();
            };

            // Если зритель уже ждал, начинаем WebRTC
            // В реальной жизни лучше дождаться сигнала 'viewer-joined'
        } catch (err) {
            console.error("Error starting screen share:", err);
            alert("Ошибка: " + err.message);
        }
    });
}

function setupStreamerUI(id) {
    const link = `${window.location.origin}?room=${id}`;
    shareLinkInput.value = link;
    document.getElementById('share-link-container').classList.remove('hidden');
    
    document.getElementById('copy-btn').onclick = () => {
        shareLinkInput.select();
        document.execCommand('copy');
        alert('Ссылка скопирована!');
    };
}

async function startWebRTCConnection() {
    createPeerConnection();
    
    // Добавляем треки экрана в соединение
    localStream.getTracks().forEach(track => {
        peerConnection.addTrack(track, localStream);
    });

    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    
    // Отправляем Offer зрителю
    ws.send(JSON.stringify({
        type: 'offer',
        roomId: ws.roomId,
        sdp: peerConnection.localDescription
    }));
}

// --- ЛОГИКА ЗРИТЕЛЯ ---

function initViewer() {
    viewerView.classList.remove('hidden');
    connectWebSocket();
}

// --- ОБЩАЯ ЛОГИКА WebRTC ---

function createPeerConnection() {
    peerConnection = new RTCPeerConnection(ICE_SERVERS);

    peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
            ws.send(JSON.stringify({
                type: 'candidate',
                roomId: roomId || ws.roomId,
                candidate: event.candidate
            }));
        }
    };

    // Для зрителя: когда приходит поток
    peerConnection.ontrack = (event) => {
        remoteVideo.srcObject = event.streams[0];
        document.getElementById('viewer-status').classList.add('hidden');
    };
}

async function handleSignalingData(event) {
    const data = JSON.parse(event.data);

    if (data.type === 'viewer-joined') {
        // Стример получает сигнал, что зритель зашел -> Начинаем WebRTC
        if (localStream) {
            startWebRTCConnection();
        } else {
            alert('Зритель подключился! Нажмите "НАЧАТЬ ПОКАЗ".');
            // Ждем клика по кнопке startBtn, там запустится стрим
            startBtn.addEventListener('click', () => setTimeout(startWebRTCConnection, 1000));
        }
    }

    if (data.type === 'offer') {
        // Зритель получает Offer
        if (!peerConnection) createPeerConnection();
        
        await peerConnection.setRemoteDescription(new RTCSessionDescription(data.sdp));
        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);
        
        ws.send(JSON.stringify({
            type: 'answer',
            roomId,
            sdp: peerConnection.localDescription
        }));
    }

    if (data.type === 'answer') {
        // Стример получает Answer
        await peerConnection.setRemoteDescription(new RTCSessionDescription(data.sdp));
    }

    if (data.type === 'candidate') {
        if (peerConnection) {
            await peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate));
        }
    }
}