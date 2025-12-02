import React, { useEffect, useRef, useState } from 'react';

const Terminal = () => {
  const terminalRef = useRef(null);
  const wsRef = useRef(null);
  const inputBufferRef = useRef('');
  const cursorPosRef = useRef(0);
  const [status, setStatus] = useState('connecting');
  const [output, setOutput] = useState([]);
  const [currentLine, setCurrentLine] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const reconnectTimeoutRef = useRef(null);
  const isUnmountedRef = useRef(false);

  const connect = () => {
    if (isUnmountedRef.current) return;

    setStatus('connecting');
    console.log('Attempting to connect to WebSocket...');

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/terminal`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      // Set a timeout to detect if connection never opens
      const connectionTimeout = setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) {
          console.error('WebSocket connection timeout');
          ws.close();
          setStatus('disconnected');
          setOutput(prev => [...prev, { type: 'error', text: 'Connection timeout. Is the backend running on port 3001?' }]);
        }
      }, 10000); // 10 second timeout

      ws.onopen = () => {
        clearTimeout(connectionTimeout);
        console.log('WebSocket connection opened');
        if (isUnmountedRef.current) return;
        setStatus('connected');
        setOutput(prev => [...prev, { type: 'system', text: 'Connected to remote shell...' }]);
      };

      ws.onmessage = (event) => {
        console.log('WebSocket message received:', event.data?.substring(0, 50));
        if (event.data) {
          setOutput(prev => [...prev, { type: 'output', text: event.data }]);
        }
      };

      ws.onerror = (error) => {
        console.error('WebSocket error:', error);
        console.error('WebSocket readyState:', ws.readyState);
        // Show error to user
        setStatus('disconnected');
        setOutput(prev => [...prev, { type: 'error', text: 'Connection error. Check console for details.' }]);
      };

      ws.onclose = (event) => {
        clearTimeout(connectionTimeout);
        console.log('WebSocket closed:', event.code, event.reason);
        if (isUnmountedRef.current) return;

        setStatus('disconnected');
        setOutput(prev => [...prev, { type: 'error', text: `Connection lost (code: ${event.code}). Reconnecting in 5 seconds...` }]);

        reconnectTimeoutRef.current = setTimeout(() => {
          connect();
        }, 5000);
      };

    } catch (error) {
      console.error('Failed to create WebSocket:', error);
      setStatus('disconnected');
      setOutput(prev => [...prev, { type: 'error', text: `Failed to create WebSocket: ${error.message}` }]);

      reconnectTimeoutRef.current = setTimeout(() => {
        connect();
      }, 5000);
    }
  };

  const handleKeyDown = (e) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

    let char = '';
    let shouldPreventDefault = true;

    switch (e.key) {
      case 'Enter':
        char = '\r';
        setCurrentLine('');
        setCursorPos(0);
        inputBufferRef.current = '';
        cursorPosRef.current = 0;
        break;

      case 'Backspace':
        if (cursorPos > 0) {
          const newLine = currentLine.slice(0, cursorPos - 1) + currentLine.slice(cursorPos);
          setCurrentLine(newLine);
          setCursorPos(cursorPos - 1);
          inputBufferRef.current = newLine;
          cursorPosRef.current = cursorPos - 1;
          char = '\x7f';
        }
        break;

      case 'Delete':
        if (cursorPos < currentLine.length) {
          const newLine = currentLine.slice(0, cursorPos) + currentLine.slice(cursorPos + 1);
          setCurrentLine(newLine);
          inputBufferRef.current = newLine;
          char = '\x1b[3~';
        }
        break;

      case 'ArrowLeft':
        if (cursorPos > 0) {
          setCursorPos(cursorPos - 1);
          cursorPosRef.current = cursorPos - 1;
          char = '\x1b[D';
        }
        break;

      case 'ArrowRight':
        if (cursorPos < currentLine.length) {
          setCursorPos(cursorPos + 1);
          cursorPosRef.current = cursorPos + 1;
          char = '\x1b[C';
        }
        break;

      case 'ArrowUp':
        char = '\x1b[A';
        break;

      case 'ArrowDown':
        char = '\x1b[B';
        break;

      case 'Tab':
        char = '\t';
        break;

      case 'Home':
        setCursorPos(0);
        cursorPosRef.current = 0;
        char = '\x1b[H';
        break;

      case 'End':
        setCursorPos(currentLine.length);
        cursorPosRef.current = currentLine.length;
        char = '\x1b[F';
        break;

      case 'c':
        if (e.ctrlKey) {
          char = '\x03';
        } else {
          shouldPreventDefault = false;
        }
        break;

      case 'd':
        if (e.ctrlKey) {
          char = '\x04';
        } else {
          shouldPreventDefault = false;
        }
        break;

      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
          const newLine = currentLine.slice(0, cursorPos) + e.key + currentLine.slice(cursorPos);
          setCurrentLine(newLine);
          setCursorPos(cursorPos + 1);
          inputBufferRef.current = newLine;
          cursorPosRef.current = cursorPos + 1;
          char = e.key;
        } else {
          shouldPreventDefault = false;
        }
    }

    if (char) {
      wsRef.current.send(char);
    }

    if (shouldPreventDefault) {
      e.preventDefault();
    }
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text');
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && text) {
      wsRef.current.send(text);
      const newLine = currentLine.slice(0, cursorPos) + text + currentLine.slice(cursorPos);
      setCurrentLine(newLine);
      setCursorPos(cursorPos + text.length);
      inputBufferRef.current = newLine;
      cursorPosRef.current = cursorPos + text.length;
    }
  };

  useEffect(() => {
    connect();

    return () => {
      isUnmountedRef.current = true;

      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }

      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [output]);

  // Handle terminal resize
  useEffect(() => {
    const sendResize = () => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && terminalRef.current) {
        // Calculate terminal dimensions (approximate)
        const rect = terminalRef.current.getBoundingClientRect();
        const cols = Math.floor((rect.width - 32) / 8.4); // Approximate character width
        const rows = Math.floor((rect.height - 32) / 20); // Approximate line height

        if (cols > 0 && rows > 0) {
          wsRef.current.send(JSON.stringify({
            type: 'resize',
            rows: rows,
            cols: cols
          }));
        }
      }
    };

    // Send resize on mount and window resize
    if (status === 'connected') {
      sendResize();

      const resizeObserver = new ResizeObserver(() => {
        sendResize();
      });

      if (terminalRef.current) {
        resizeObserver.observe(terminalRef.current);
      }

      window.addEventListener('resize', sendResize);

      return () => {
        resizeObserver.disconnect();
        window.removeEventListener('resize', sendResize);
      };
    }
  }, [status]);

  const formatText = (text) => {
    if (typeof text !== 'string') {
      return <span>[Invalid Output Data]</span>;
    }
    return text
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((line, i, arr) => (
        <React.Fragment key={i}>
          {line}
          {i < arr.length - 1 && <br />}
        </React.Fragment>
      ));
  };

  return (
    <div className="w-full h-screen bg-gray-900 flex flex-col">
      <div className="bg-gray-800 border-b border-gray-700 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex gap-2">
            <div className="w-3 h-3 rounded-full bg-red-500"></div>
            <div className="w-3 h-3 rounded-full bg-yellow-500"></div>
            <div className="w-3 h-3 rounded-full bg-green-500"></div>
          </div>
          <span className="text-gray-300 text-sm font-medium">Docker Terminal</span>
        </div>
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${status === 'connected' ? 'bg-green-400' :
            status === 'connecting' ? 'bg-yellow-400 animate-pulse' :
              'bg-red-400'
            }`}></div>
          <span className="text-gray-400 text-xs">
            {status === 'connected' ? 'Connected' :
              status === 'connecting' ? 'Connecting...' :
                'Disconnected'}
          </span>
        </div>
      </div>

      {status === 'connecting' && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-900 bg-opacity-90 z-10">
          <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-gray-300 text-sm">Connecting to terminal...</p>
          </div>
        </div>
      )}

      <div
        ref={terminalRef}
        className="flex-1 overflow-y-auto p-4 font-mono text-sm text-green-400 bg-gray-950 focus:outline-none"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        style={{ caretColor: 'transparent' }}
      >
        {output.map((item, idx) => (
          <div
            key={idx}
            className={
              item.type === 'error' ? 'text-red-400' :
                item.type === 'system' ? 'text-blue-400' :
                  'text-green-400'
            }
          >
            {formatText(item.text)}
          </div>
        ))}
        {currentLine && (
          <div className="flex">
            <span>{currentLine.slice(0, cursorPos)}</span>
            <span className="bg-green-400 text-gray-950 animate-pulse">█</span>
            <span>{currentLine.slice(cursorPos)}</span>
          </div>
        )}
      </div>

      {/* Debug Section */}
      <div className="bg-gray-800 p-2 text-xs text-gray-500 border-t border-gray-700 font-mono">
        <div>Debug Info:</div>
        <div>Status: {status}</div>
        <div>Output Count: {output.length}</div>
        <div>Last Output: {output.length > 0 ? JSON.stringify(output[output.length - 1].text.substring(0, 100)) : 'None'}</div>
      </div>
    </div>
  );
};

export default function App() {
  return <Terminal />;
}
