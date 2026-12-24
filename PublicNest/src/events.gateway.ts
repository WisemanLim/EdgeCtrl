import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import { requireNodeToken, requireToken } from './auth';
import { RegisterData, RegisterResponse, CommandResponse } from './interfaces/socket.interface';

@WebSocketGateway({
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization'],
  },
  transports: ['websocket', 'polling'],
  allowEIO3: true,
})
export class EventsGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(EventsGateway.name);
  private edgeNodeMap = new Map<string, Socket>();

  afterInit(server: Server) {
    // EdgeNode 인증 (토큰이 없으면 연결 자체를 거부)
    server.use(requireNodeToken(requireToken('EDGECTRL_NODE_TOKEN')));
    this.logger.log('WebSocket Gateway initialized');
  }

  handleConnection(client: Socket) {
    this.logger.log(`New client connected: ${client.id}`);
    
    try {
      const connectedClients = this.server.sockets.sockets.size;
      this.logger.log(`Total connected clients: ${connectedClients}`);
    } catch (error) {
      this.logger.warn(`Failed to get clients count: ${error.message}`);
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}, reason: ${client.disconnect ? 'disconnected' : 'unknown'}`);
    
    if (client.edgeNodeID) {
      // 현재 등록된 소켓이 disconnect되는 소켓과 동일한 경우에만 삭제
      if (this.edgeNodeMap.get(client.edgeNodeID) === client) {
        this.edgeNodeMap.delete(client.edgeNodeID);
        this.logger.log(`Removed EdgeNode: ${client.edgeNodeID}`);
        this.logger.log(`Total connected EdgeNodes: ${this.edgeNodeMap.size}`);
      } else {
        this.logger.log(`Disconnect된 소켓이 현재 등록된 소켓과 다름: ${client.edgeNodeID}`);
      }
    }
    
    try {
      const connectedClients = this.server.sockets.sockets.size;
      this.logger.log(`Total connected clients: ${connectedClients}`);
    } catch (error) {
      this.logger.warn(`Failed to get clients count: ${error.message}`);
    }
  }

  @SubscribeMessage('register')
  handleRegister(client: Socket, data: RegisterData) {
    if (data.type === 'register' && data.edgeNodeID) {
      // 이미 등록된 edgeNodeID가 있으면 기존 연결 강제 종료 후 새로 등록
      const existingSocket = this.edgeNodeMap.get(data.edgeNodeID);
      if (existingSocket && existingSocket.connected) {
        this.logger.warn(`Duplicate edgeNodeID detected: ${data.edgeNodeID}, disconnecting existing connection`);
        existingSocket.disconnect(true);
        // 잠시 대기 후 새 연결 허용
        setTimeout(() => {
          this.edgeNodeMap.set(data.edgeNodeID, client);
          client.edgeNodeID = data.edgeNodeID;
          this.logger.log(
            `Registered EdgeNode: ${data.edgeNodeID} (socket: ${client.id})`,
          );
          client.emit('registered', {
            status: 'success',
            edgeNodeID: data.edgeNodeID,
            message: 'Successfully registered with PublicNest',
          } as RegisterResponse);
        }, 100);
        return;
      }
      
      this.edgeNodeMap.set(data.edgeNodeID, client);
      client.edgeNodeID = data.edgeNodeID;
      this.logger.log(
        `Registered EdgeNode: ${data.edgeNodeID} (socket: ${client.id})`,
      );
      this.logger.log(`Total connected EdgeNodes: ${this.edgeNodeMap.size}`);
      
      client.emit('registered', {
        status: 'success',
        edgeNodeID: data.edgeNodeID,
        message: 'Successfully registered with PublicNest',
      } as RegisterResponse);
    } else {
      this.logger.warn('Invalid registration data:', data);
      client.emit('registered', {
        status: 'error',
        message: 'Invalid registration data',
      } as RegisterResponse);
    }
  }

  @SubscribeMessage('command_response')
  handleCommandResponse(client: Socket, data: CommandResponse) {
    const { edgeNodeID, command, result, timestamp } = data;
    this.logger.log(`Command response from ${edgeNodeID}:`, result);
    // 히스토리는 ApiController에서 관리
  }

  @SubscribeMessage('ping')
  handlePing(client: Socket, data: any, callback: Function) {
    if (callback) {
      callback({ pong: true, timestamp: new Date().toISOString() });
    }
  }

  // HTTP API에서 사용할 메서드들
  getEdgeNodeMap() {
    return this.edgeNodeMap;
  }

  getEdgeNodeSocket(edgeNodeID: string): Socket | undefined {
    return this.edgeNodeMap.get(edgeNodeID);
  }

  isEdgeNodeConnected(edgeNodeID: string): boolean {
    const socket = this.edgeNodeMap.get(edgeNodeID);
    return socket ? socket.connected : false;
  }
}

