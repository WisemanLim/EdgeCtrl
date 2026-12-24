// PublicNode - Server 프로그램
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { requireToken, requireApiToken, requireNodeToken } = require('./auth');
const app = express();

const apiToken = requireToken('EDGECTRL_API_TOKEN');
const nodeToken = requireToken('EDGECTRL_NODE_TOKEN');

// 상태 조회에도 명령 히스토리가 포함되므로 함께 보호한다
app.use(['/api', '/status'], requireApiToken(apiToken));
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization']
  },
  transports: ['websocket', 'polling'],
  allowEIO3: true
});

// EdgeNode 인증 (토큰이 없으면 연결 자체를 거부)
io.use(requireNodeToken(nodeToken));

// EdgeNode 관리 맵 (edgeNodeID -> socket)
const edgeNodeMap = new Map();

// 명령 히스토리 저장
const commandHistory = [];
const MAX_HISTORY = 100; // 최대 히스토리 개수

/**
 * 히스토리에 명령 추가
 */
function addToHistory(edgeNodeID, command, data, result, timestamp) {
  commandHistory.push({
    edgeNodeID,
    command,
    data,
    result,
    timestamp
  });
  
  // 히스토리 크기 제한
  if (commandHistory.length > MAX_HISTORY) {
    commandHistory.shift();
  }
}

/**
 * EdgeNode 연결 관리
 */
io.on('connection', (socket) => {
  console.log(`New client connected: ${socket.id}`);
  
  socket.on('register', (data) => {
    if (data.type === 'register' && data.edgeNodeID) {
      const edgeNodeID = data.edgeNodeID;
      
      // 이미 등록된 edgeNodeID가 있으면 기존 연결 강제 종료 후 새로 등록
      const existingSocket = edgeNodeMap.get(edgeNodeID);
      if (existingSocket && existingSocket.connected) {
        console.warn(`Duplicate edgeNodeID detected: ${edgeNodeID}, disconnecting existing connection`);
        existingSocket.disconnect(true);
        setTimeout(() => {
          edgeNodeMap.set(edgeNodeID, socket);
          socket.edgeNodeID = edgeNodeID;
          console.log(`Registered EdgeNode: ${edgeNodeID} (socket: ${socket.id})`);
          socket.emit('registered', {
            status: 'success',
            edgeNodeID: edgeNodeID,
            message: 'Successfully registered with PublicNode'
          });
        }, 100);
        return;
      }
      
      // 등록
      edgeNodeMap.set(edgeNodeID, socket);
      socket.edgeNodeID = edgeNodeID;
      console.log(`Registered EdgeNode: ${edgeNodeID} (socket: ${socket.id})`);
      console.log(`Total connected EdgeNodes: ${edgeNodeMap.size}`);
      
      socket.emit('registered', {
        status: 'success',
        edgeNodeID: edgeNodeID,
        message: 'Successfully registered with PublicNode'
      });
    } else {
      console.warn('Invalid registration data:', data);
      socket.emit('registered', {
        status: 'error',
        message: 'Invalid registration data'
      });
    }
  });
  
  socket.on('command_response', (data) => {
    const { edgeNodeID, command, result, timestamp } = data;
    console.log(`Command response from ${edgeNodeID}:`, result);
    
    // 히스토리에 추가
    addToHistory(edgeNodeID, command, null, result, timestamp);
  });
  
  socket.on('disconnect', (reason) => {
    console.log(`Client disconnected: ${socket.id}, reason: ${reason}`);
    if (socket.edgeNodeID) {
      // 현재 등록된 소켓이 disconnect되는 소켓과 동일한 경우에만 삭제
      if (edgeNodeMap.get(socket.edgeNodeID) === socket) {
        edgeNodeMap.delete(socket.edgeNodeID);
        console.log(`Removed EdgeNode: ${socket.edgeNodeID}`);
        console.log(`Total connected EdgeNodes: ${edgeNodeMap.size}`);
      }
    }
  });
  
  socket.on('error', (error) => {
    console.error(`Socket error for ${socket.edgeNodeID || socket.id}:`, error);
  });
  
  // ping 응답
  socket.on('ping', (data, callback) => {
    if (callback) {
      callback({ pong: true, timestamp: new Date().toISOString() });
    }
  });
});

/**
 * HTTP API - EdgeNode에 명령 전달
 * 
 * 요청 형식:
 * POST /api
 * {
 *   "edgeNodeID": "node1",
 *   "method": "hello",
 *   "uri": "hello",
 *   "data": { "message": "Hello World" }
 * }
 */
app.post('/api', async (req, res) => {
  const { edgeNodeID, method, uri, data } = req.body;
  
  // method 또는 uri 중 하나는 필수
  const command = method || uri;
  
  if (!edgeNodeID || !command) {
    return res.status(400).json({
      error: 'edgeNodeID and method/uri are required',
      status: 'error'
    });
  }
  
  const socket = edgeNodeMap.get(edgeNodeID);
  if (!socket || !socket.connected) {
    return res.status(404).json({
      error: `EdgeNode '${edgeNodeID}' is not connected`,
      status: 'error',
      availableEdgeNodes: Array.from(edgeNodeMap.keys())
    });
  }
  
  try {
    const response = await new Promise((resolve, reject) => {
      // 응답을 받기 위한 임시 이벤트 리스너
      const responseHandler = (responseData) => {
        socket.off('command_response', responseHandler);
        resolve(responseData);
      };
      
      // 응답 이벤트 리스너 등록
      socket.on('command_response', responseHandler);
      
      // 명령 전송
      socket.emit('command', {
        command: command,
        data: data || {}
      });
      
      // 타임아웃 설정 (30초)
      setTimeout(() => {
        socket.off('command_response', responseHandler);
        reject(new Error('Request timeout'));
      }, 30000);
    });
    
    // 히스토리에 추가
    addToHistory(edgeNodeID, command, data, response.result, response.timestamp);
    
    res.json({
      status: 'success',
      edgeNodeID: edgeNodeID,
      command: command,
      result: response.result,
      timestamp: response.timestamp
    });
  } catch (error) {
    console.error(`API request failed for ${edgeNodeID}:`, error.message);
    res.status(504).json({
      error: error.message,
      status: 'error',
      edgeNodeID: edgeNodeID,
      command: command
    });
  }
});

/**
 * HTTP API - 모든 연결된 EdgeNode에 명령 전달
 * 
 * POST /api/all
 * {
 *   "method": "hello",
 *   "uri": "hello",
 *   "data": { "message": "Hello All" }
 * }
 */
app.post('/api/all', async (req, res) => {
  const { method, uri, data } = req.body;
  
  const command = method || uri;
  
  if (!command) {
    return res.status(400).json({
      error: 'method/uri is required',
      status: 'error'
    });
  }
  
  // 연결된 모든 EdgeNode 필터링
  const connectedNodes = Array.from(edgeNodeMap.entries())
    .filter(([_, socket]) => socket.connected);
  
  if (connectedNodes.length === 0) {
    return res.status(404).json({
      error: 'No connected EdgeNodes',
      status: 'error'
    });
  }
  
  console.log(`Broadcasting command to ${connectedNodes.length} EdgeNodes: ${command}`);
  
  const results = {
    success: [],
    failed: [],
    total: connectedNodes.length,
    successCount: 0,
    failedCount: 0
  };
  
  // 모든 연결된 EdgeNode에게 동시에 명령 전송
  const promises = connectedNodes.map(async ([edgeNodeID, socket]) => {
    try {
      const response = await new Promise((resolve, reject) => {
        const responseHandler = (responseData) => {
          socket.off('command_response', responseHandler);
          resolve(responseData);
        };
        
        socket.on('command_response', responseHandler);
        socket.emit('command', {
          command: command,
          data: data || {}
        });
        
        setTimeout(() => {
          socket.off('command_response', responseHandler);
          reject(new Error('Request timeout'));
        }, 30000);
      });
      
      addToHistory(edgeNodeID, command, data, response.result, response.timestamp);
      
      return { edgeNodeID, success: true, response };
    } catch (error) {
      return { edgeNodeID, success: false, error: error.message };
    }
  });
  
  // 모든 요청 완료 대기
  const allResults = await Promise.allSettled(promises);
  
  allResults.forEach((result) => {
    if (result.status === 'fulfilled') {
      const { edgeNodeID, success, response, error } = result.value;
      if (success) {
        results.success.push({
          edgeNodeID,
          result: response.result,
          timestamp: response.timestamp
        });
        results.successCount++;
      } else {
        results.failed.push({ edgeNodeID, error });
        results.failedCount++;
      }
    } else {
      results.failed.push({ edgeNodeID: 'unknown', error: 'Promise rejected' });
      results.failedCount++;
    }
  });
  
  console.log(`Broadcast completed: ${results.successCount} success, ${results.failedCount} failed`);
  res.json(results);
});

/**
 * 상태 조회 엔드포인트
 * GET /status/
 */
app.get('/status/', (req, res) => {
  const connectedNodes = Array.from(edgeNodeMap.entries())
    .filter(([_, socket]) => socket.connected)
    .map(([edgeNodeID, socket]) => ({
      edgeNodeID: edgeNodeID,
      socketId: socket.id,
      connected: socket.connected,
      connectedAt: socket.handshake.time || null
    }));
  
  const status = {
    publicNode: {
      status: 'running',
      uptime: process.uptime(),
      timestamp: new Date().toISOString()
    },
    edgeNodes: {
      total: edgeNodeMap.size,
      connected: connectedNodes.length,
      disconnected: edgeNodeMap.size - connectedNodes.length,
      list: connectedNodes
    },
    history: {
      total: commandHistory.length,
      recent: commandHistory.slice(-10) // 최근 10개만
    }
  };
  
  res.json(status);
});

/**
 * 루트 엔드포인트
 */
app.get('/', (req, res) => {
  res.json({
    message: 'PublicNode is running',
    endpoints: {
      status: '/status/',
      api: 'POST /api',
      apiAll: 'POST /api/all'
    }
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`PublicNode listening on port ${PORT}`);
  console.log(`Status endpoint: http://localhost:${PORT}/status/`);
});

