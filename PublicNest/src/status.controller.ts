import { Controller, Get, Logger, UseGuards } from '@nestjs/common';
import { ApiTokenGuard } from './auth';
import { EventsGateway } from './events.gateway';
import { HistoryService } from './history.service';
import { ServerStatus, EdgeNodeStatus } from './interfaces/socket.interface';

@Controller('status')
@UseGuards(ApiTokenGuard) // 명령 히스토리가 포함됨
export class StatusController {
  private readonly logger = new Logger(StatusController.name);

  constructor(
    private readonly eventsGateway: EventsGateway,
    private readonly historyService: HistoryService,
  ) {}

  @Get()
  getServerStatus(): ServerStatus {
    const edgeNodeMap = this.eventsGateway.getEdgeNodeMap();
    const connectedNodes: EdgeNodeStatus[] = Array.from(edgeNodeMap.entries())
      .filter(([_, socket]) => socket.connected)
      .map(([edgeNodeID, socket]) => ({
        edgeNodeID: edgeNodeID,
        socketId: socket.id,
        connected: socket.connected,
        connectedAt: socket.handshake.time || null,
      }));

    const commandHistory = this.historyService.getHistory();

    return {
      publicNode: {
        status: 'running',
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
      },
      edgeNodes: {
        total: edgeNodeMap.size,
        connected: connectedNodes.length,
        disconnected: edgeNodeMap.size - connectedNodes.length,
        list: connectedNodes,
      },
      history: {
        total: commandHistory.length,
        recent: commandHistory.slice(-10), // 최근 10개만
      },
    };
  }
}

