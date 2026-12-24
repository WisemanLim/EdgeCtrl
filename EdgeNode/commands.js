// EdgeNode가 실행할 수 있는 명령 목록(allowlist)
// 원격에서 받은 값은 셸을 거치지 않도록 execFile의 인자 또는 표준 입력으로만 전달한다.
const { execFile } = require('child_process');
const os = require('os');

const MAX_MESSAGE_LENGTH = 500;

/**
 * 메시지 검증: 문자열만 허용, 제어 문자 제거, 길이 제한
 */
function normalizeMessage(message, fallback) {
  if (message === undefined || message === null || message === '') {
    return fallback;
  }
  if (typeof message !== 'string') {
    throw new Error('message must be a string');
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`message must be at most ${MAX_MESSAGE_LENGTH} characters`);
  }
  return message.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ');
}

/**
 * Hello 명령어 처리 - 플랫폼별 알림 표시
 */
function hello(edgeNodeID, data) {
  const message = normalizeMessage(data?.message, `Hello from ${edgeNodeID}!`);
  console.log(`[${edgeNodeID}] Hello: ${message}`);

  const onError = (error) => {
    if (error) {
      console.error(`[${edgeNodeID}] Notification failed:`, error.message);
    }
  };

  const platform = os.platform();
  if (platform === 'darwin') {
    execFile('osascript', [
      '-e', 'on run argv',
      '-e', 'display dialog (item 2 of argv) buttons {"OK"} default button 1 with title (item 1 of argv)',
      '-e', 'end run',
      `EdgeNode ${edgeNodeID}`,
      message
    ], onError);
  } else if (platform === 'win32') {
    // 메시지를 인자로 주지 않으면 msg는 표준 입력에서 읽는다
    const child = execFile('msg', ['*'], onError);
    child.stdin.on('error', () => {});
    child.stdin.end(message);
  }

  return { message, status: 'success', edgeNodeID };
}

/**
 * Google 명령어 처리 - 기본 브라우저를 실행하고 google.com으로 이동
 */
function google(edgeNodeID) {
  return new Promise((resolve) => {
    console.log(`[${edgeNodeID}] Opening Google in default browser...`);

    const url = 'https://www.google.com';
    const platform = os.platform();
    let file = 'xdg-open';
    let args = [url];
    if (platform === 'darwin') {
      file = 'open';
    } else if (platform === 'win32') {
      file = 'cmd';
      args = ['/c', 'start', '', url];
    }

    execFile(file, args, (error) => {
      if (error) {
        console.error(`[${edgeNodeID}] Error opening browser:`, error.message);
        resolve({
          message: `Failed to open browser: ${error.message}`,
          status: 'error',
          edgeNodeID
        });
        return;
      }
      console.log(`[${edgeNodeID}] Browser opened successfully`);
      resolve({
        message: 'Google opened in default browser',
        status: 'success',
        edgeNodeID
      });
    });
  });
}

const commands = new Map([
  ['hello', hello],
  ['google', google]
]);

/**
 * 허용된 명령만 실행
 */
async function runCommand(edgeNodeID, command, data) {
  const handler = commands.get(command);
  if (!handler) {
    return { message: `Unknown command: ${command}`, status: 'error', edgeNodeID };
  }
  return handler(edgeNodeID, data);
}

module.exports = { runCommand };
