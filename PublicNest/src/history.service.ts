import { Injectable } from '@nestjs/common';
import { CommandHistory } from './interfaces/socket.interface';

@Injectable()
export class HistoryService {
  private commandHistory: CommandHistory[] = [];
  private readonly MAX_HISTORY = 100;

  addToHistory(
    edgeNodeID: string,
    command: string,
    data: any,
    result: any,
    timestamp: string,
  ): void {
    this.commandHistory.push({
      edgeNodeID,
      command,
      data,
      result,
      timestamp,
    });

    // 히스토리 크기 제한
    if (this.commandHistory.length > this.MAX_HISTORY) {
      this.commandHistory.shift();
    }
  }

  getHistory(): CommandHistory[] {
    return this.commandHistory;
  }

  getRecent(count: number = 10): CommandHistory[] {
    return this.commandHistory.slice(-count);
  }
}

