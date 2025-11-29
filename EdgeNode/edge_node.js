// EdgeNode - Client 프로그램
const io = require('socket.io-client');
const { exec } = require('child_process');
const os = require('os');

// EdgeNodeID는 환경변수 또는 커맨드라인 인자로 받음
const edgeNodeID = process.env.EDGE_NODE_ID || process.argv[2] || 'default';
const publicNodeUrl = process.env.PUBLIC_NODE_URL || 'http://localhost:3001';

console.log(`[${edgeNodeID}] EdgeNode starting...`);
console.log(`[${edgeNodeID}] Connecting to PublicNode: ${publicNodeUrl}`);

let currentSocket = null;
let reconnectAttempts = 0;
let reconnectPhase = 0; // 0: 1초, 1: 3초, 2: 10초, 3: 30초
const reconnectPhases = [
  { interval: 1000, maxAttempts: 5 },  // 1초 주기 5번
  { interval: 3000, maxAttempts: 5 },   // 3초 주기 5번
  { interval: 10000, maxAttempts: 5 },  // 10초 주기 5번
  { interval: 30000, maxAttempts: 5 }   // 30초 주기 5번
];

/**
 * Hello 명령어 처리
 */
function handleHello(data) {
  const message = data?.message || `Hello from ${edgeNodeID}!`;
  console.log(`[${edgeNodeID}] Hello: ${message}`);
  
  // 플랫폼별 알림 표시
  const platform = os.platform();
  if (platform === 'darwin') {
    exec(`osascript -e 'display dialog "${message}" buttons {"OK"} default button 1 with title "EdgeNode ${edgeNodeID}"'`);
  } else if (platform === 'win32') {
    exec(`msg * "${message}"`);
  } else {
    console.log(`[${edgeNodeID}] ${message}`);
  }
  
  return {
    message: message,
    status: 'success',
    edgeNodeID: edgeNodeID
  };
}

/**
 * Google 명령어 처리 - 기본 브라우저를 실행하고 google.com으로 이동
 */
function handleGoogle(data) {
  return new Promise((resolve) => {
    console.log(`[${edgeNodeID}] Opening Google in default browser...`);
    
    const platform = os.platform();
    let command;
    
    if (platform === 'darwin') {
      command = 'open https://www.google.com';
    } else if (platform === 'win32') {
      command = 'start https://www.google.com';
    } else {
      // Linux
      command = 'xdg-open https://www.google.com';
    }
    
    exec(command, (error, stdout, stderr) => {
      if (error) {
        console.error(`[${edgeNodeID}] Error opening browser:`, error.message);
        resolve({
          message: `Failed to open browser: ${error.message}`,
          status: 'error',
          edgeNodeID: edgeNodeID
        });
        return;
      }
      console.log(`[${edgeNodeID}] Browser opened successfully`);
      resolve({
        message: 'Google opened in default browser',
        status: 'success',
        edgeNodeID: edgeNodeID
      });
    });
  });
}

/**
 * PublicNode 상태 확인
 */
function checkPublicNodeStatus() {
  return new Promise((resolve) => {
    if (!currentSocket || !currentSocket.connected) {
      resolve({ connected: false, status: 'disconnected' });
      return;
    }
    
    // 간단한 ping을 통해 연결 상태 확인
    const timeout = setTimeout(() => {
      resolve({ connected: false, status: 'timeout' });
    }, 2000);
    
    currentSocket.emit('ping', { edgeNodeID }, () => {
      clearTimeout(timeout);
      resolve({ connected: true, status: 'connected' });
    });
  });
}

/**
 * 재연결 로직
 */
function reconnect() {
  if (currentSocket) {
    console.log(`[${edgeNodeID}] Cleaning up previous connection...`);
    currentSocket.removeAllListeners();
    currentSocket.disconnect();
    currentSocket = null;
  }
  
  const phase = reconnectPhases[reconnectPhase];
  reconnectAttempts++;
  
  if (reconnectAttempts > phase.maxAttempts) {
    reconnectAttempts = 0;
    reconnectPhase++;
    
    if (reconnectPhase >= reconnectPhases.length) {
      reconnectPhase = reconnectPhases.length - 1; // 마지막 단계 유지
    }
    
    const nextPhase = reconnectPhases[reconnectPhase];
    console.log(`[${edgeNodeID}] Moving to next reconnect phase: ${nextPhase.interval}ms interval`);
  }
  
  const currentPhase = reconnectPhases[reconnectPhase];
  console.log(`[${edgeNodeID}] Reconnecting in ${currentPhase.interval}ms... (attempt ${reconnectAttempts}/${currentPhase.maxAttempts}, phase ${reconnectPhase + 1})`);
  
  setTimeout(() => {
    connect();
  }, currentPhase.interval);
}

/**
 * PublicNode에 연결
 */
function connect() {
  // 기존 연결이 있으면 정리
  if (currentSocket) {
    currentSocket.removeAllListeners();
    currentSocket.disconnect();
    currentSocket = null;
  }
  
  currentSocket = io(publicNodeUrl, {
    reconnection: false, // 수동 재연결 관리
    timeout: 20000,
    transports: ['websocket', 'polling']
  });
  
  currentSocket.on('connect', () => {
    console.log(`[${edgeNodeID}] Connected to PublicNode (socket id: ${currentSocket.id})`);
    reconnectAttempts = 0;
    reconnectPhase = 0;
    
    // EdgeNode 등록
    currentSocket.emit('register', {
      type: 'register',
      edgeNodeID: edgeNodeID
    });
  });
  
  currentSocket.on('registered', (data) => {
    if (data.status === 'success') {
      console.log(`[${edgeNodeID}] Successfully registered: ${data.message}`);
    } else {
      console.error(`[${edgeNodeID}] Registration failed: ${data.message}`);
    }
  });
  
  currentSocket.on('connect_error', (err) => {
    console.error(`[${edgeNodeID}] Connection error:`, err.message);
    reconnect();
  });
  
  currentSocket.on('disconnect', (reason) => {
    console.warn(`[${edgeNodeID}] Disconnected: ${reason}`);
    reconnect();
  });
  
  // PublicNode로부터 명령 수신
  currentSocket.on('command', async (request) => {
    const { command, data } = request;
    console.log(`[${edgeNodeID}] Received command: ${command}`, data);
    
    let result;
    try {
      switch (command) {
        case 'hello':
          result = handleHello(data);
          break;
        case 'google':
          result = await handleGoogle(data);
          break;
        default:
          result = {
            message: `Unknown command: ${command}`,
            status: 'error',
            edgeNodeID: edgeNodeID
          };
      }
    } catch (error) {
      console.error(`[${edgeNodeID}] Command processing error:`, error.message);
      result = {
        message: `Command processing error: ${error.message}`,
        status: 'error',
        edgeNodeID: edgeNodeID
      };
    }
    
    // 결과를 PublicNode에 전송
    currentSocket.emit('command_response', {
      edgeNodeID: edgeNodeID,
      command: command,
      result: result,
      timestamp: new Date().toISOString()
    });
  });
  
  // ping 응답
  currentSocket.on('pong', (data) => {
    // ping에 대한 응답 처리
  });
}

// 프로세스 종료 핸들러
process.on('SIGTERM', () => {
  console.log(`[${edgeNodeID}] SIGTERM received, shutting down gracefully...`);
  if (currentSocket) {
    currentSocket.disconnect();
  }
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log(`[${edgeNodeID}] SIGINT received, shutting down gracefully...`);
  if (currentSocket) {
    currentSocket.disconnect();
  }
  process.exit(0);
});

// 초기 연결
connect();

// 주기적으로 PublicNode 상태 확인 (선택사항)
setInterval(async () => {
  const status = await checkPublicNodeStatus();
  if (!status.connected) {
    console.log(`[${edgeNodeID}] PublicNode status check: ${status.status}`);
  }
}, 60000); // 1분마다 확인

