const ICE = [{ urls: 'stun:stun.l.google.com:19302' }];

export function createCalls({ toast }) {
  let socket = null;
  let chatId = null;
  let peer = null;
  let localStream = null;
  let startedAt = 0;
  let pendingOffer = null;
  let incoming = false;

  function overlay() {
    let node = document.getElementById('call-layer');
    if (node) return node;
    node = document.createElement('div');
    node.id = 'call-layer';
    node.className = 'call-layer hidden';
    node.innerHTML = `
      <div class="call-card">
        <strong id="call-title">Chamada de voz</strong>
        <p id="call-status">Chamando…</p>
        <audio id="call-remote" autoplay></audio>
        <div class="call-actions">
          <button type="button" class="solid" id="call-accept">Atender</button>
          <button type="button" class="ghost" id="call-hang">Desligar</button>
        </div>
      </div>`;
    document.body.appendChild(node);
    node.querySelector('#call-hang').addEventListener('click', () => {
      if (incoming && !peer) {
        if (socket && chatId) socket.emit('call:signal', { chatId, kind: 'reject' });
        stopMedia();
        hide();
        chatId = null;
        incoming = false;
        return;
      }
      hangup(true);
    });
    node.querySelector('#call-accept').addEventListener('click', () => accept());
    return node;
  }

  function show(title, status, incoming) {
    const node = overlay();
    node.classList.remove('hidden');
    node.querySelector('#call-title').textContent = title;
    node.querySelector('#call-status').textContent = status;
    node.querySelector('#call-accept').classList.toggle('hidden', !incoming);
  }

  function hide() {
    document.getElementById('call-layer')?.classList.add('hidden');
  }

  async function ensurePeer() {
    if (peer) return peer;
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    peer = new RTCPeerConnection({ iceServers: ICE });
    localStream.getTracks().forEach((track) => peer.addTrack(track, localStream));
    peer.onicecandidate = (event) => {
      if (!event.candidate || !socket || !chatId) return;
      socket.emit('call:signal', { chatId, kind: 'ice', candidate: event.candidate });
    };
    peer.ontrack = (event) => {
      const audio = document.getElementById('call-remote');
      if (audio) audio.srcObject = event.streams[0];
    };
    peer.onconnectionstatechange = () => {
      const status = document.getElementById('call-status');
      if (status && peer && peer.connectionState === 'connected') status.textContent = 'Em chamada';
    };
    return peer;
  }

  function stopMedia() {
    if (peer) peer.close();
    peer = null;
    if (localStream) localStream.getTracks().forEach((track) => track.stop());
    localStream = null;
    pendingOffer = null;
  }

  function hangup(notify) {
    const seconds = startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0;
    if (notify && socket && chatId) socket.emit('call:signal', { chatId, kind: 'hangup', seconds });
    stopMedia();
    hide();
    chatId = null;
    startedAt = 0;
    incoming = false;
  }

  async function start(nextSocket, nextChatId, name) {
    if (!nextSocket || !nextChatId) return;
    if (chatId) {
      toast('Já existe uma chamada em andamento.', 'error');
      return;
    }
    socket = nextSocket;
    chatId = nextChatId;
    startedAt = Date.now();
    incoming = false;
    show(name || 'Chamada de voz', 'Chamando…', false);
    try {
      const connection = await ensurePeer();
      socket.emit('call:signal', { chatId, kind: 'invite' });
      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      socket.emit('call:signal', { chatId, kind: 'offer', sdp: offer });
    } catch {
      toast('Não deu para abrir o microfone da chamada.', 'error');
      hangup(true);
    }
  }

  async function accept() {
    if (!pendingOffer || !socket || !chatId) return;
    show(document.getElementById('call-title')?.textContent || 'Chamada de voz', 'Conectando…', false);
    try {
      const connection = await ensurePeer();
      await connection.setRemoteDescription(pendingOffer);
      const answer = await connection.createAnswer();
      await connection.setLocalDescription(answer);
      socket.emit('call:signal', { chatId, kind: 'accept' });
      socket.emit('call:signal', { chatId, kind: 'answer', sdp: answer });
      startedAt = Date.now();
      pendingOffer = null;
      incoming = false;
    } catch {
      toast('Não deu para atender a chamada.', 'error');
      hangup(true);
    }
  }

  async function onSignal(payload) {
    if (!payload || !payload.chatId) return;
    socket = socket || null;
    if (payload.kind === 'invite') {
      if (chatId && chatId !== payload.chatId) {
        socket?.emit('call:signal', { chatId: payload.chatId, kind: 'reject' });
        return;
      }
      chatId = payload.chatId;
      incoming = true;
      show(payload.fromName || 'Chamada de voz', 'Chamada de voz recebida', true);
      return;
    }
    if (payload.kind === 'offer') {
      pendingOffer = payload.sdp;
      if (!chatId) chatId = payload.chatId;
      return;
    }
    if (payload.kind === 'answer' && peer) {
      await peer.setRemoteDescription(payload.sdp);
      const status = document.getElementById('call-status');
      if (status) status.textContent = 'Em chamada';
      return;
    }
    if (payload.kind === 'ice' && peer && payload.candidate) {
      try { await peer.addIceCandidate(payload.candidate); } catch { /* candidato atrasado */ }
      return;
    }
    if (payload.kind === 'reject' || payload.kind === 'hangup') {
      stopMedia();
      hide();
      chatId = null;
      startedAt = 0;
      incoming = false;
      toast(payload.kind === 'reject' ? 'Chamada recusada.' : 'Chamada encerrada.');
    }
  }

  function bind(nextSocket) {
    socket = nextSocket;
  }

  function active() {
    return Boolean(chatId);
  }

  return { start, onSignal, bind, hangup, active };
}
