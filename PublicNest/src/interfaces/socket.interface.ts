export interface RegisterData {
  type: 'register';
  edgeNodeID: string;
}

export interface RegisterResponse {
  status: 'success' | 'error';
  edgeNodeID?: string;
  message: string;
}

export interface CommandRequest {
  command: string;
  data?: any;
}

export interface CommandResponse {
  edgeNodeID: string;
  command: string;
  result: {
    message: string;
    status: 'success' | 'error';
    edgeNodeID?: string;
  };
  timestamp: string;
}

export interface CommandHistory {
  edgeNodeID: string;
  command: string;
  data?: any;
  result?: any;
  timestamp: string;
}

export interface EdgeNodeStatus {
  edgeNodeID: string;
  socketId: string;
  connected: boolean;
  connectedAt?: number;
}

export interface ServerStatus {
  publicNode: {
    status: string;
    uptime: number;
    timestamp: string;
  };
  edgeNodes: {
    total: number;
    connected: number;
    disconnected: number;
    list: EdgeNodeStatus[];
  };
  history: {
    total: number;
    recent: CommandHistory[];
  };
}

// Socket 확장 타입
declare module 'socket.io' {
  interface Socket {
    edgeNodeID?: string;
  }
}

