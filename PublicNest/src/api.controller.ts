import {
  Controller,
  Post,
  Body,
  HttpStatus,
  HttpException,
  Logger,
  UseGuards,
} from '@nestjs/common';
import { ApiTokenGuard } from './auth';
import { EventsGateway } from './events.gateway';
import { HistoryService } from './history.service';
import { CommandResponse } from './interfaces/socket.interface';

interface ApiRequestDto {
  edgeNodeID: string;
  method?: string;
  uri?: string;
  data?: any;
}

interface ApiAllRequestDto {
  method?: string;
  uri?: string;
  data?: any;
}

interface ApiResponseDto {
  status: string;
  edgeNodeID: string;
  command: string;
  result: any;
  timestamp: string;
}

interface ApiAllResponseDto {
  success: Array<{
    edgeNodeID: string;
    result: any;
    timestamp: string;
  }>;
  failed: Array<{
    edgeNodeID: string;
    error: string;
  }>;
  total: number;
  successCount: number;
  failedCount: number;
}

@Controller()
@UseGuards(ApiTokenGuard)
export class ApiController {
  private readonly logger = new Logger(ApiController.name);

  constructor(
    private readonly eventsGateway: EventsGateway,
    private readonly historyService: HistoryService,
  ) {}

  @Post('api')
  async handleApiRequest(@Body() request: ApiRequestDto): Promise<ApiResponseDto> {
    const { edgeNodeID, method, uri, data } = request;

    // method 또는 uri 중 하나는 필수
    const command = method || uri;

    if (!edgeNodeID || !command) {
      throw new HttpException(
        { error: 'edgeNodeID and method/uri are required', status: 'error' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const socket = this.eventsGateway.getEdgeNodeSocket(edgeNodeID);
    if (!socket || !socket.connected) {
      throw new HttpException(
        {
          error: `EdgeNode '${edgeNodeID}' is not connected`,
          status: 'error',
          availableEdgeNodes: Array.from(this.eventsGateway.getEdgeNodeMap().keys()),
        },
        HttpStatus.NOT_FOUND,
      );
    }

    try {
      const response = await new Promise<CommandResponse>((resolve, reject) => {
        // 응답을 받기 위한 임시 이벤트 리스너
        const responseHandler = (responseData: CommandResponse) => {
          socket.off('command_response', responseHandler);
          resolve(responseData);
        };

        // 응답 이벤트 리스너 등록
        socket.on('command_response', responseHandler);

        // 명령 전송
        socket.emit('command', {
          command: command,
          data: data || {},
        });

        // 타임아웃 설정 (30초)
        setTimeout(() => {
          socket.off('command_response', responseHandler);
          reject(new Error('Request timeout'));
        }, 30000);
      });

      // 히스토리에 추가
      this.historyService.addToHistory(
        edgeNodeID,
        command,
        data,
        response.result,
        response.timestamp,
      );

      this.logger.log(`API request successful for ${edgeNodeID}: ${command}`);
      return {
        status: 'success',
        edgeNodeID: edgeNodeID,
        command: command,
        result: response.result,
        timestamp: response.timestamp,
      };
    } catch (error) {
      this.logger.error(`API request failed for ${edgeNodeID}:`, error.message);
      throw new HttpException(
        {
          error: error.message,
          status: 'error',
          edgeNodeID: edgeNodeID,
          command: command,
        },
        HttpStatus.GATEWAY_TIMEOUT,
      );
    }
  }

  @Post('api/all')
  async handleApiAllRequest(@Body() request: ApiAllRequestDto): Promise<ApiAllResponseDto> {
    const { method, uri, data } = request;

    const command = method || uri;

    if (!command) {
      throw new HttpException(
        { error: 'method/uri is required', status: 'error' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const edgeNodeMap = this.eventsGateway.getEdgeNodeMap();
    const connectedNodes = Array.from(edgeNodeMap.entries()).filter(
      ([_, socket]) => socket.connected,
    );

    if (connectedNodes.length === 0) {
      throw new HttpException(
        { error: 'No connected EdgeNodes', status: 'error' },
        HttpStatus.NOT_FOUND,
      );
    }

    this.logger.log(`Broadcasting command to ${connectedNodes.length} EdgeNodes: ${command}`);

    const results: ApiAllResponseDto = {
      success: [],
      failed: [],
      total: connectedNodes.length,
      successCount: 0,
      failedCount: 0,
    };

    // 모든 연결된 EdgeNode에게 동시에 명령 전송
    const promises = connectedNodes.map(async ([edgeNodeID, socket]) => {
      try {
        const response = await new Promise<CommandResponse>((resolve, reject) => {
          const responseHandler = (responseData: CommandResponse) => {
            socket.off('command_response', responseHandler);
            resolve(responseData);
          };

          socket.on('command_response', responseHandler);
          socket.emit('command', {
            command: command,
            data: data || {},
          });

          setTimeout(() => {
            socket.off('command_response', responseHandler);
            reject(new Error('Request timeout'));
          }, 30000);
        });

        this.historyService.addToHistory(
          edgeNodeID,
          command,
          data,
          response.result,
          response.timestamp,
        );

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
            timestamp: response.timestamp,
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

    this.logger.log(`Broadcast completed: ${results.successCount} success, ${results.failedCount} failed`);
    return results;
  }
}

